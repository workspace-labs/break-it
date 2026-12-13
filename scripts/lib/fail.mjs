import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { checkUrl } from './target.mjs';
import { resolveLogin, sendRequest } from './send.mjs';
import { safeLabel } from './leaks.mjs';
import { withPartControl } from './part-control.mjs';

const kinds = ['stop', 'hang', 'recreate'];
const ranges = { for: [1, 30], wait: [1, 30], recover: [1, 60], queue: [0, 20] };
const actions = { stop: 'stopped', hang: 'paused', recreate: 'recreated' };
const probeLimit = 120;
const limitNote = " (break-it's limit; not proof the app never answers)";
const elapsedText = ms => (ms / 1000).toFixed(3);

export function failOptions(id, kind, args) {
  if (!kinds.includes(kind)) throw new Error('Refused: fail needs stop, hang or recreate.');
  const seen = new Set();
  const options = { for: 5, wait: 5, recover: 15, queue: 0 };
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].startsWith('--') ? args[i].slice(2) : '';
    const value = args[i + 1];
    if ((!Object.hasOwn(ranges, key) && key !== 'probe' && key !== 'jar') || seen.has(key) || value === undefined) {
      throw new Error('Refused: fail accepts one each of --probe, --for, --wait, --recover, --queue and --jar.');
    }
    seen.add(key);
    if (Object.hasOwn(ranges, key)) {
      const [min, max] = ranges[key];
      if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
        throw new Error(`Refused: --${key} needs an integer from ${min} to ${max}.`);
      }
      options[key] = Number(value);
    } else options[key] = value;
  }
  if (kind !== 'hang' && seen.has('queue')) throw new Error('Refused: --queue is only available for hang.');
  if (!options.probe) throw new Error('Refused: fail requires --probe <URL>.');
  if (options.jar !== undefined && options.jar !== id) throw new Error('Refused: fail needs a login jar from this run.');
  options.probe = checkUrl(options.probe);
  return options;
}

function probeFailure(error, deadline) {
  if (error.code === 'BREAK_IT_DEADLINE') return `no answer within ${deadline / 1000} s`;
  if (error.code === 'ECONNREFUSED') return 'connection refused';
  if (error.code === 'ECONNRESET' || error.message === 'Refused: response ended before completion.') return 'connection reset';
  throw error;
}

function queueCounts(results, resumedAt) {
  const answered = results.filter(result => result.response && result.finished >= resumedAt);
  const early = results.filter(result => result.response && result.finished < resumedAt).length;
  const hits = group => answered.filter(result => Math.floor(result.response.status / 100) === group).length;
  return `queued: ${results.length} sent · ${answered.length} answered after resume (2xx ${hits(2)}, 4xx ${hits(4)}, 5xx ${hits(5)}) · ` +
    (early ? `${early} answered before resume · ` : '') + `${results.length - answered.length - early} failed`;
}

// The before/after control and recovery are separate from the process/Docker
// boundary. Every action uses the already locked run and its saved identity.
export async function exerciseFailure(name, kind, options, { control, probe, write, showReply, signal,
  now = () => performance.now(), sleep = delay }) {
  const start = now();
  const last = new Map();
  let probes = 0;
  let limitShown = false;
  let restoredAt;
  const limit = () => {
    if (limitShown) return '';
    limitShown = true;
    return limitNote;
  };
  const inspect = async (stamp, baseline) => {
    const current = await control.statuses();
    for (const part of current) {
      if (part.name === name) continue;
      if (last.get(part.name)?.status === 'exited') continue;
      last.set(part.name, { ...part, stamp, baseline });
    }
  };
  const attempt = async (deadline, requestSignal = signal) => {
    if (++probes > probeLimit) throw new Error('Refused: fail reached its 120-probe limit.');
    const began = now();
    let response;
    let failure;
    try {
      response = await probe(deadline, requestSignal);
    } catch (error) {
      requestSignal?.throwIfAborted();
      failure = probeFailure(error, deadline);
    }
    const finished = now();
    // The first probe finishes (including this snapshot) before apply().
    await inspect(finished - start, probes === 1);
    requestSignal?.throwIfAborted();
    return { response, failure, began, finished };
  };

  await control.preflight();
  const before = await attempt(options.wait * 1000);
  if (!before.response || before.response.status >= 500) {
    throw new Error('Refused: app not healthy before the try; nothing was stopped');
  }
  write(`before: ${before.response.status} (${elapsedText(before.finished - before.began)} s)`);
  const queued = [];
  const queueStop = new AbortController();
  let duringFinished = false;
  let resumeStartedAt;
  let replyShown = false;
  signal?.throwIfAborted();
  try {
    await control.apply();
    const applied = now();
    write(`failure: ${actions[kind]} part ${name} at ${elapsedText(applied - start)} s`);
    if (kind === 'hang') {
      for (let index = 0; index < options.queue; index++) {
        // Catch immediately so a disconnect before resume can never interrupt restoration.
        queued.push(attempt(30000, queueStop.signal).catch(error => ({ error })));
      }
    }
    const until = applied + options.for * 1000;
    while (now() < until) {
      const result = await attempt(options.wait * 1000);
      const suffix = result.failure?.startsWith('no answer') ? limit() : '';
      write(`during: t+${elapsedText(result.began - applied)} s ${result.response?.status ?? result.failure} ` +
        `(${elapsedText(result.finished - result.began)} s)${suffix}`);
      if (result.response && !replyShown) {
        replyShown = true;
        write('first reply during the failure:');
        showReply(result.response);
      }
      const remaining = Math.min(result.began + 1000, until) - now();
      if (remaining > 0) await sleep(remaining, undefined, { signal });
    }
    duringFinished = true;
  } finally {
    resumeStartedAt = now();
    try {
      const restored = await control.restore();
      restoredAt = now();
      write(`restored: ${restored} at ${elapsedText(restoredAt - start)} s`);
    } catch (error) {
      duringFinished = false;
      throw Object.assign(new Error(`PART NOT RESTORED: ${name} — ${safeLabel(error.message)}`), { exitCode: 4 });
    } finally {
      if (!duringFinished) {
        queueStop.abort();
        await Promise.all(queued);
      }
    }
  }

  const recoverBy = restoredAt + options.recover * 1000;
  let recovered;
  let next = Math.min(options.wait, options.recover) * 1000;
  try {
    while (true) {
      const result = await attempt(next);
      if (result.response?.status < 500) {
        recovered = result;
        break;
      }
      const remaining = Math.min(result.began + 1000, recoverBy) - now();
      if (remaining > 0) await sleep(remaining, undefined, { signal });
      const budget = recoverBy - now();
      next = Math.min(options.wait * 1000, Math.floor(budget));
      if (next < 1000) {
        if (budget > 0) await sleep(budget, undefined, { signal });
        break;
      }
    }
    write(recovered ? `after: answered ${recovered.response.status} after ${elapsedText(recovered.finished - restoredAt)} s` :
      `after: did not answer within ${options.recover} s${limit() || " (break-it's limit)"}`);
    if (queued.length) {
      const results = await Promise.all(queued);
      const error = results.find(result => result.error)?.error;
      if (error) throw error;
      write(queueCounts(results, resumeStartedAt));
    }
  } finally {
    queueStop.abort();
    await Promise.all(queued);
  }
  if (last.size) {
    write('other parts: ' + [...last].map(([part, evidence]) => {
      if (evidence.status !== 'exited') return `${part} ${evidence.status}`;
      if (evidence.baseline) return `${part} already exited before the try`;
      return `${part} EXITED (code ${evidence.code ?? 'unknown'}) at t+${elapsedText(evidence.stamp)} s`;
    }).join(' · '));
  }
}

export async function runFailure(id, name, kind, args, showReply) {
  const options = failOptions(id, kind, args);
  const url = options.probe.href;
  await resolveLogin('GET', url, { jar: options.jar });
  const controller = new AbortController();
  const interrupt = () => controller.abort(new Error('Refused: fail interrupted.'));
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    await withPartControl(id, name, kind, options.probe, control => exerciseFailure(name, kind, options, {
      control, showReply, write: console.log, signal: controller.signal,
      probe: (deadline, signal) => sendRequest('GET', url, { deadline, signal, jar: options.jar, readOnlyJar: true }),
    }));
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}
