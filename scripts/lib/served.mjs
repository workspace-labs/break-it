import { readSeal } from './runs.mjs';
import { checkUrl } from './target.mjs';
import { readServedAsset } from './send.mjs';
import { findLeakEvidence, maskValue, safeLabel } from './leaks.mjs';
import { findPublicSettings } from './settings-evidence.mjs';
import { maskLoginValues } from './login-values.mjs';

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeAttribute(input) {
  return input.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, entity) => {
    if (entity[0] !== '#') return entities[entity.toLowerCase()];
    const point = /^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '\ufffd';
  });
}

function attributes(input) {
  const values = new Map();
  for (const match of input.matchAll(/([^\s/"'=<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    const name = match[1].toLowerCase();
    if (!values.has(name)) values.set(name, decodeAttribute(match[2] ?? match[3] ?? match[4] ?? ''));
  }
  return values;
}

export function servedLinks(html, url, report = () => {}) {
  const tags = /<!--|<([a-z][a-z0-9:-]*)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  const sources = [];
  let base;
  let match;
  while ((match = tags.exec(html)) !== null) {
    if (match[0] === '<!--') {
      const end = html.indexOf('-->', tags.lastIndex);
      if (end < 0) break;
      tags.lastIndex = end + 3;
      continue;
    }
    const name = match[1].toLowerCase();
    if (name === 'plaintext') break;
    if (['script', 'link', 'base'].includes(name)) {
      const attrs = attributes(match[2]);
      if (name === 'script') {
        if (!attrs.has('src')) report('inline');
        else if (attrs.get('src').trim()) sources.push(attrs.get('src'));
        else report('empty source');
      }
      if (name === 'link' && attrs.get('rel')?.toLowerCase().split(/\s+/).includes('modulepreload') && attrs.get('href')) {
        sources.push(attrs.get('href'));
      }
      if (name === 'base' && base === undefined && attrs.has('href')) {
        try { base = new URL(attrs.get('href'), url); }
        catch { base = url; }
      }
    }
    if (['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript'].includes(name)) {
      const closing = new RegExp(`</${name}(?=[\\s>])[^>]*>`, 'ig');
      closing.lastIndex = tags.lastIndex;
      if (!closing.exec(html)) break;
      tags.lastIndex = closing.lastIndex;
    }
  }

  const links = new Set();
  for (const source of sources) {
    try {
      const link = new URL(source, base ?? url);
      if (link.origin !== url.origin || link.username || link.password) {
        report('outside same-origin scope or contains credentials');
        continue;
      }
      link.hash = '';
      links.add(link.href);
    } catch { report('invalid URL'); }
  }
  return links;
}

function assetText(asset) {
  if (asset.status < 200 || asset.status >= 300) return { skip: asset.status };
  if (asset.cut) return { skip: 'over 10 MiB' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(asset.bytes) }; }
  catch { return { skip: 'not UTF-8' }; }
}

export async function scanServed(id, input, args) {
  if (args.length && (args.length !== 2 || args[0] !== '--jar')) {
    throw new Error('Refused: served accepts only --jar <run-id>.');
  }
  const url = checkUrl(input);
  await readSeal(id);
  const jar = args[1];
  if (jar !== undefined && jar !== id) throw new Error('Refused: served needs a login jar from this run.');
  const page = await readServedAsset(url.href, { jar });
  const { text: html } = assetText(page);
  if (html === undefined) throw new Error('Refused: served needs a successful UTF-8 page of at most 10 MiB.');
  const lines = [];
  const byEye = [];
  let files = 0;
  let bytes = 0;
  const pathLabel = target => safeLabel(maskLoginValues(target.pathname));
  function scan(text, label) {
    for (const hit of findLeakEvidence(text)) {
      if (!hit.byEye) lines.push(`${label}:${hit.line}  ${hit.pattern}  ${maskValue(hit.value)}`);
    }
    for (const hit of findPublicSettings(text)) byEye.push(`${label}:${hit.line}  ${safeLabel(hit.name)}`);
  }
  // The page includes the inline bodies. Scan it once to preserve line numbers.
  scan(html, pathLabel(url));
  let inline = 0;
  let excluded = 0;
  const links = servedLinks(html, url, reason => {
    if (reason === 'inline') lines.push(`inline script ${++inline}: checked`);
    else lines.push(`excluded script ${++excluded}: skipped: ${reason}`);
  });
  let attempted = 0;
  for (const link of links) {
    const label = pathLabel(new URL(link));
    if (++attempted > 30) {
      lines.push(`${label}: skipped: over the 30-file cap`);
      continue;
    }
    let asset;
    try { asset = await readServedAsset(link, { jar }); }
    catch (error) {
      const reason = error.code === 'BREAK_IT_DEADLINE' ? 'no answer within 5 s' : 'request failed';
      lines.push(`${label}: skipped: ${reason}`);
      continue;
    }
    const { text, skip } = assetText(asset);
    if (skip !== undefined) {
      lines.push(`${label}: skipped: ${skip}`);
      continue;
    }
    scan(text, label);
    lines.push(`${label}: checked`);
    files++;
    bytes += asset.size;
  }
  if (byEye.length) {
    lines.push('Check by eye — public-prefix settings:');
    for (const line of byEye) lines.push(line);
  }
  lines.push(`Checked ${files} files (${bytes} bytes); not followed: imports inside scripts, files over 10 MiB, other hosts.`);
  const found = inline + excluded + links.size;
  const checked = inline + files;
  lines.push(`${checked < found ? 'coverage is incomplete — ' : ''}found ${found}, checked ${checked}`);
  return lines.join('\n');
}
