import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

export const requestBodyLimit = 64 * 1024;

export function validateBodyOptions({ json, jsonFile }) {
  if (json !== undefined && jsonFile !== undefined) {
    throw new Error('Refused: --json and --json-file cannot be combined.');
  }
  if (jsonFile !== undefined && (typeof jsonFile !== 'string' || !jsonFile.length)) {
    throw new Error('Refused: --json-file requires a readable UTF-8 file.');
  }
}

// Read once before any request or probe. Limit allocation and reads even if
// the file grows after stat; repeated requests reuse the same bounded text.
export async function readRequestBody(options) {
  validateBodyOptions(options);
  if (options.jsonFile === undefined) return options;
  let handle;
  try {
    handle = await open(options.jsonFile, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const info = await handle.stat();
    if (!info.isFile()) throw new Error('Refused: --json-file requires a readable UTF-8 file.');
    if (info.size > requestBodyLimit) throw new Error('Refused: request body must be at most 64 KiB.');
    const bytes = Buffer.alloc(requestBodyLimit + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > requestBodyLimit) throw new Error('Refused: request body must be at most 64 KiB.');
    let json;
    try { json = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length)); }
    catch { throw new Error('Refused: --json-file must contain UTF-8 text.'); }
    const { jsonFile, ...rest } = options;
    return { ...rest, json };
  } catch (error) {
    if (error.message.startsWith('Refused:')) throw error;
    throw new Error('Refused: --json-file could not be read; choose a readable UTF-8 file.');
  } finally {
    await handle?.close();
  }
}
