import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { checkUrl } from './target.mjs';
import { sendRequest } from './send.mjs';
import { safeLabel } from './leaks.mjs';
import { withParts, startProcess, processInfo, stopProcess, signalProcess, restartProcess,
  processLog, stopAllProcesses } from './parts.mjs';
import { startCompose, containerStatuses, changeContainer, stopCompose, hasContainer,
  composeProbePorts, containerLog } from './compose-parts.mjs';

function startOptions(args) {
  const split = args.indexOf('--');
  if (split < 2 || split % 2 !== 0 || !args[split + 1]) {
    throw new Error('Refused: part start needs --dir <folder> and -- <program> [args...].');
  }
  const options = { program: args[split + 1], args: args.slice(split + 2), env: Object.create(null) };
  for (let i = 0; i < split; i += 2) {
    const value = args[i + 1];
    if (args[i] === '--env') {
      const equals = value.indexOf('=');
      const key = value.slice(0, equals);
      if (equals < 0 || !/^[A-Z_][A-Z0-9_]{0,63}$/.test(key) ||
          Object.hasOwn(options.env, key) || Object.keys(options.env).length === 20) {
        throw new Error('Refused: part start permits at most 20 unique --env KEY=VALUE assignments.');
      }
      options.env[key] = value.slice(equals + 1);
    } else if (args[i] === '--dir' && options.dir === undefined) options.dir = value;
    else if (args[i] === '--ready' && options.ready === undefined) options.ready = checkUrl(value).href;
    else throw new Error('Refused: part start accepts one --dir, one --ready and repeated --env.');
  }
  if (!options.dir) throw new Error('Refused: part start needs --dir <folder in copy>.');
  return options;
}

async function ready(url) {
  const start = performance.now();
  const end = start + 30000;
  const signal = AbortSignal.timeout(30000);
  while (performance.now() < end && !signal.aborted) {
    const began = performance.now();
    try {
      await sendRequest('GET', url, { signal, readOnlyJar: true, headersOnly: true });
      return `ready after ${((performance.now() - start) / 1000).toFixed(3)} s`;
    } catch { /* A socket can be unavailable while the new process starts. */ }
    const remaining = Math.min(end, began + 1000) - performance.now();
    if (remaining > 0) await delay(remaining);
  }
  return 'not ready within 30 s';
}

async function statuses(context) {
  const entries = [];
  for (const name of Object.keys(context.state.processes)) {
    entries.push({ ...await processInfo(context, name), name, kind: 'process' });
  }
  if (context.state.compose) entries.push(...await containerStatuses(context));
  return entries;
}

export async function stopParts(context) {
  const problems = await stopAllProcesses(context);
  if (context.state.compose) {
    try { await stopCompose(context); } catch (error) { problems.push(error.message); }
  }
  if (problems.length) throw new Error('Refused: could not stop parts. ' + problems.join(' · '));
}

function validName(name) {
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(name ?? '')) throw new Error('Refused: invalid part name.');
  return name;
}

export async function runPart(id, [verb, name, ...args]) {
  return withParts(id, async context => {
    if (verb === 'start') {
      const options = startOptions(args);
      if (name === 'all') throw new Error('Refused: all is reserved for stopping the run.');
      const part = await startProcess(context, validName(name), options);
      if (part.status === 'exited') console.log(`part ${name} exited at start (code ${part.code ?? 'unknown'}); see part log`);
      else {
        console.log(`part ${name} started (pid ${part.pid})`);
        console.log(`program: ${safeLabel(part.program)} (${part.argCount} args)`);
        if (options.ready) console.log(await ready(options.ready));
      }
      return;
    }
    if (verb === 'compose' && name === '--file' && args.length === 1) {
      for (const line of await startCompose(context, args[0])) console.log(line);
      return;
    }
    if (verb === 'list' && name === undefined) {
      for (const item of await statuses(context)) {
        const status = item.status === 'exited' ? `exited (code ${item.code ?? 'unknown'})` : item.status;
        console.log(`${item.name} ${item.kind} ${status} ${item.pid ?? item.id?.slice(0, 12) ?? 'unknown'}`);
      }
      return;
    }
    if (verb === 'log' && name && !args.length) {
      validName(name);
      const output = hasContainer(context, name) ? await containerLog(context, name) : await processLog(context, name);
      if (output) console.log(output);
      return;
    }
    if (verb === 'stop' && name && !args.length) {
      validName(name);
      if (name === 'all') await stopParts(context);
      else if (hasContainer(context, name)) await changeContainer(context, name, 'stop');
      else await stopProcess(context, name);
      console.log(`stopped: ${name}`);
      return;
    }
    throw new Error('Refused: part needs start, compose, list, log or stop.');
  });
}

export async function withPartControl(id, name, kind, probe, use) {
  validName(name);
  return withParts(id, async context => {
    const container = hasContainer(context, name);
    if (!container && !Object.hasOwn(context.state.processes, name)) {
      throw new Error('Refused: no part by that name in this run.');
    }
    if ((kind === 'recreate' && !container) || (kind === 'hang' && !container && process.platform === 'win32')) {
      throw new Error(kind === 'recreate' ? 'Refused: recreate is only available for container parts.' :
        'Refused: pausing a process is unavailable on Windows.');
    }
    const hasReady = Object.values(context.state.processes)
      .some(part => part.ready && checkUrl(part.ready).origin === probe.origin);
    if (!hasReady) {
      const ports = context.state.compose ? await composeProbePorts(context, { ipv6: probe.hostname === '[::1]' }) : new Set();
      if (probe.protocol !== 'http:' || !ports.has(Number(probe.port || 80))) {
        throw new Error('Refused: the probe origin must match this run’s --ready URL or a published container port.');
      }
    }

    const info = async () => container ? (await containerStatuses(context)).find(part => part.name === name) :
      processInfo(context, name);
    const change = action => changeContainer(context, name, action);
    await use({
      statuses: () => statuses(context),
      preflight: async () => {
        if ((await info())?.status !== 'running') throw new Error('Refused: part is not running.');
      },
      apply: async () => {
        if (container) await change({ hang: 'pause', stop: 'stop', recreate: 'recreate' }[kind]);
        else if (kind === 'hang') await signalProcess(context, name, 'SIGSTOP');
        else await stopProcess(context, name);
      },
      restore: async () => {
        if (container && kind === 'recreate' && context.state.compose.pending) {
          throw new Error('the container replacement could not be verified');
        }
        let current = await info();
        if (kind === 'hang') {
          if (container) {
            if (current?.status === 'paused') await change('unpause');
          } else if (context.state.processes[name].paused) {
            await signalProcess(context, name, 'SIGCONT');
          }
        } else if (current?.status === 'exited') {
          if (container) await change('start');
          else await restartProcess(context, name);
        }
        current = await info();
        if (current?.status !== 'running') throw new Error('part did not return to running state');
        if (kind === 'hang') return 'resumed';
        if (kind === 'recreate') return `recreated (container ${current.id.slice(0, 12)})`;
        return container ? `started again (container ${current.id.slice(0, 12)})` : `started again (pid ${current.pid})`;
      },
    });
  });
}
