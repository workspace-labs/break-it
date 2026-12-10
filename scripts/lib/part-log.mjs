import { constants, closeSync, fstatSync, openSync, writeSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
import { redactSecrets } from './leaks.mjs';
import { maskLoginValues } from './login-values.mjs';

const logLimit = 5 * 1024 * 1024;
const displayLimit = 4096;

function uniqueValues(args, env) {
  return [...new Set([...args, ...Object.values(env)].filter(Boolean))];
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
  const longest = values.reduce((length, value) => Math.max(length, value.length), 1);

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
    // Preserve enough context to match a known value split across chunks.
    function drain(final) {
      const safeEnd = final ? pending.length : Math.max(0, pending.length - longest + 1);
      let position = 0;
      let output = '';
      while (position < safeEnd) {
        let at = safeEnd;
        let length = 0;
        for (const value of values) {
          const index = pending.indexOf(value, position);
          if (index >= 0 && (index < at || index === at && length && value.length > length)) {
            at = index;
            length = value.length;
          }
        }
        output += pending.slice(position, at);
        if (length) output += '••••';
        position = at + length;
      }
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
    for (const value of uniqueValues(record.args, record.env)) text = text.replaceAll(value, '••••');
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
