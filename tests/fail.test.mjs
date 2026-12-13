import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { exerciseFailure, failOptions } from '../scripts/lib/fail.mjs';
import { sendRequest, sendOptions } from '../scripts/lib/send.mjs';

const url = 'http://127.0.0.1:4000/health';

function trial(options = {}) {
  const lines = [];
  const actions = [];
  let time = 0;
  let count = 0;
  const h = {
    name: 'backend',
    kind: options.kind ?? 'stop',
    options: { wait: 1, for: 2, recover: 2, queue: 0, ...options.settings },
    deps: {
      control: {
        preflight: async () => {},
        apply: async () => { actions.push('apply'); },
        restore: async () => {
          actions.push('restore');
          if (options.restoreError) throw new Error('recorded process exited');
          return 'started again (pid 123)';
        },
        statuses: async () => [{ name: 'front', status: count >= 2 ? 'exited' : 'running', code: 7 },
          ...options.earlier ?? []],
      },
      probe: async deadline => {
        count++;
        const result = options.respond?.(count, deadline) ?? { status: 200 };
        if (result instanceof Error) throw result;
        return result;
      },
      now: () => time,
      sleep: async milliseconds => { time += milliseconds; },
      write: line => lines.push(line),
      showReply: response => lines.push(`Status: ${response.status}`),
    },
  };
  return { run: () => exerciseFailure(h.name, h.kind, h.options, h.deps), lines, actions, probes: () => count };
}

test('fail validates exact numeric bounds and keeps the jar within the run', () => {
  assert.equal(failOptions('id', 'hang', ['--probe', url, '--queue', '20']).queue, 20);
  for (const [flag, value] of [['for', '0'], ['for', '31'], ['for', '1e1'], ['wait', '0'],
    ['wait', '31'], ['recover', '0'], ['recover', '61'], ['queue', '21'], ['queue', '-1']]) {
    assert.throws(() => failOptions('id', 'hang', ['--probe', url, '--' + flag, value]), /needs an integer/);
  }
  assert.throws(() => failOptions('id', 'stop', ['--probe', url, '--queue', '0']), /only available for hang/);
  assert.throws(() => failOptions('id', 'stop', ['--probe', url, '--jar', 'other']), /from this run/);
  assert.throws(() => sendOptions(['--deadline', '1000']), /Refused/);
});

test('fail does not apply a fault before a healthy response', async () => {
  const h = trial({ respond: () => ({ status: 503 }) });
  await assert.rejects(h.run, /app not healthy before the try; nothing was stopped/);
  assert.deepEqual(h.actions, []);
});

test('fail restores in finally when a probe throws, and surfaces failed recovery as exit 4', async () => {
  const respond = count => count === 2 ? new Error('probe went away') : { status: 200 };
  const ok = trial({ respond });
  await assert.rejects(ok.run, /probe went away/);
  assert.deepEqual(ok.actions, ['apply', 'restore']);
  const broken = trial({ respond, restoreError: true });
  await assert.rejects(broken.run, { message: 'PART NOT RESTORED: backend — recorded process exited', exitCode: 4 });
  assert.deepEqual(broken.actions, ['apply', 'restore']);
});

test('fail reports elapsed times, the first during reply, recovery and another part exiting', async () => {
  const h = trial({ respond: count => ({ status: count === 2 ? 503 : 200 }) });
  await h.run();
  assert.equal(h.probes(), 4);
  assert.deepEqual(h.lines, [
    'before: 200 (0.000 s)',
    'failure: stopped part backend at 0.000 s',
    'during: t+0.000 s 503 (0.000 s)',
    'first reply during the failure:',
    'Status: 503',
    'during: t+1.000 s 200 (0.000 s)',
    'restored: started again (pid 123) at 2.000 s',
    'after: answered 200 after 0.000 s',
    'other parts: front EXITED (code 7) at t+0.000 s',
  ]);
});

test('only new exits are timed, even when the earlier failure has the same code', async () => {
  const h = trial({ earlier: [{ name: 'old', status: 'exited', code: 7 }] });
  await h.run();
  const lines = h.lines.join('\n');
  assert.match(lines, /front EXITED \(code 7\) at t\+\d+\.\d+ s/);
  assert.equal(lines.match(/old already exited before the try/g)?.length, 1);
  assert.doesNotMatch(lines, /old EXITED/);
});

test('the first limit can be the recovery limit and is explained only once', async () => {
  const h = trial({ respond: count => ({ status: count === 1 ? 200 : 503 }) });
  await h.run();
  const after = h.lines.find(line => line.startsWith('after:'));
  assert.match(after, /did not answer within 2 s .*not proof the app never answers/);
  assert.equal(after.match(/break-it's limit/g)?.length, 1);
});

test('fail states probe limits and remains within 120 probes with a full queue', async () => {
  const h = trial({ kind: 'hang', settings: { for: 30, wait: 1, recover: 60, queue: 20 },
    respond: count => count === 1 ? { status: 200 } :
      Object.assign(new Error('test timeout'), { code: 'BREAK_IT_DEADLINE' }) });
  await h.run();
  assert.equal(h.probes(), 111);
  assert.equal(h.lines.filter(line => line.includes('not proof the app never answers')).length, 1);
  assert.match(h.lines.find(line => line.startsWith('after:')), /within 60 s \(break-it's limit\)/);
  assert.match(h.lines.find(line => line.startsWith('queued:')), /20 failed/);
});

test('internal GET deadline reports actual seconds', async t => {
  const app = http.createServer(() => {});
  await new Promise((resolve, reject) => { app.on('error', reject); app.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise(resolve => app.close(resolve)));
  await assert.rejects(sendRequest('GET', `http://127.0.0.1:${app.address().port}/`, { deadline: 1000 }),
    { code: 'BREAK_IT_DEADLINE', message: 'Refused: request exceeded 1 seconds.' });
});
