import { constants, closeSync, fstatSync, openSync, writeSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
import { redactSecrets, sensitiveName } from './leaks.mjs';
import { maskLoginValues } from './login-values.mjs';

const logLimit = 5 * 1024 * 1024;
const displayLimit = 4096;

function uniqueValues(args, env) {
  const values = new Map();
  function add(value, sensitive = false) {
    if (!value) return;
    const wholeToken = Array.from(value).length < 8;
    if (!wholeToken || sensitive) values.set(value, { value, wholeToken });
  }
  for (const [name, value] of Object.entries(env)) {
    add(value, sensitiveName(name));
  }
  for (const arg of args) {
    add(arg);
    const assigned = /^--?[^=]+=(.+)$/s.exec(arg);
    if (assigned) add(assigned[1]);
  }
  return [...values.values()].sort((a, b) => b.value.length - a.value.length);
}

// Literal matching avoids treating command arguments as regular expressions.
// At a stream boundary retain the previous character and one lookahead.
const endsWord = /[\p{L}\p{N}\p{M}_]$/u;
const startsWord = /^[\p{L}\p{N}\p{M}_]/u;
function maskTokens(text, values, end = text.length, previous = '') {
  let position = 0;
  let output = '';
  while (position < end) {
    let at = end;
    let length = 0;
    for (const { value, wholeToken } of values) {
      for (let i = text.indexOf(value, position); i >= 0 && i < at; i = text.indexOf(value, i + 1)) {
        if (wholeToken) {
          const left = i ? text.slice(Math.max(0, i - 2), i) : previous;
          if (endsWord.test(left) || startsWord.test(text.slice(i + value.length, i + value.length + 2))) continue;
        }
        at = i;
        length = value.length;
        break;
      }
    }
    output += text.slice(position, at);
    if (length) output += '••••';
    position = at + length;
  }
  return { output, position };
}

export function openPartLog(file, { args, env }) {
  const handle = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NONBLOCK |
    (constants.O_NOFOLLOW || 0), 0o600);
  const info = fstatSync(handle);
  if (!info.isFile() || info.nlink !== 1 || info.size > logLimit) {
    closeSync(handle);
    throw new Error('Refused: invalid part log.');
  }
  let bytes = info.size;
  let unavailable = false;
  const values = uniqueValues(args, env);
  const longest = values[0]?.value.length ?? 0;
  const multiline = values.some(({ value }) => value.includes('\n'));

  function write(text) {
    const buffer = Buffer.from(text);
    const toWrite = Math.min(buffer.length, logLimit - bytes);
    let sent = 0;
    try {
      while (sent < toWrite) sent += writeSync(handle, buffer, sent, toWrite - sent);
    } catch {
      // A full or disconnected disk must not end the process supervisor.
      unavailable = true;
    }
    bytes += sent;
  }

  function capture(stream) {
    const decoder = new StringDecoder('utf8');
    let pending = '';
    let previous = '';
    // Preserve enough context to match a known value split across chunks.
    function drain(final) {
      // Complete lines can be read while the process is still running.
      let safeEnd = final ? pending.length :
        Math.max(pending.length - longest, multiline ? 0 : pending.lastIndexOf('\n') + 1);
      if (safeEnd > 0 && /[\uD800-\uDBFF]/.test(pending[safeEnd - 1])) safeEnd--;
      if (safeEnd <= 0) return;
      const { output, position } = maskTokens(pending, values, safeEnd, previous);
      previous = pending.slice(Math.max(0, position - 2), position);
      pending = pending.slice(position);
      write(output);
    }
    stream.on('data', chunk => {
      if (unavailable || bytes === logLimit) return;
      pending += decoder.write(chunk);
      drain(false);
    });
    stream.on('end', () => {
      if (unavailable || bytes === logLimit) return;
      pending += decoder.end();
      drain(true);
    });
  }

  return { capture, close: () => closeSync(handle) };
}

export async function readPartLog(file, record) {
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW || 0));
    const info = await handle.stat();
    if (!info.isFile() || info.nlink !== 1 || info.size > logLimit) throw new Error('Refused: invalid part log.');
    const start = Math.max(0, info.size - displayLimit);
    const buffer = Buffer.alloc(info.size - start);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    let text = new StringDecoder('utf8').write(buffer.subarray(0, bytesRead));
    // Do not report a leading partial value without its context.
    if (start) text = text.includes('\n') ? text.slice(text.indexOf('\n') + 1) : '';
    text = maskTokens(text, uniqueValues(record.args, record.env)).output;
    text = redactSecrets(maskLoginValues(text), { minimumLength: 1 })
      .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
    const note = info.size === logLimit ? '(log capped)' : '';
    const lines = text.trimEnd().split('\n').slice(-40);
    if (note) lines.push(note);
    const masked = Buffer.from(lines.join('\n'));
    let offset = Math.max(0, masked.length - displayLimit);
    while (offset < masked.length && (masked[offset] & 0xc0) === 0x80) offset++;
    return masked.subarray(offset).toString('utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw new Error('Refused: invalid part log.');
  } finally {
    await handle?.close();
  }
}
