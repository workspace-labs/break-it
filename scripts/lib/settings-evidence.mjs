import path from 'node:path';
import { sensitiveName } from './leaks.mjs';

const publicPrefix = /^(?:VITE_|NEXT_PUBLIC_|REACT_APP_|EXPO_PUBLIC_|NUXT_PUBLIC_|PUBLIC_|GATSBY_)/;
const anyPublicPrefix = /VITE_|NEXT_PUBLIC_|REACT_APP_|EXPO_PUBLIC_|NUXT_PUBLIC_|PUBLIC_|GATSBY_/;
const browserFolder = /(?:^|\/)(?:dist|build|out|\.next\/static|public|static|www)\//;
const envFile = /^\.env(?:\.|$)/i;
const textSettings = /\.(?:yaml|yml|toml|ini|properties)$/i;
const codeFile = /\.(?:[jt]sx?|[cm][jt]s|py|rb|go|java|cs|php|rs|swift|kts?|scala|c|cpp|h|hpp|sh|bash|zsh|ps1|lua|dart|vue|svelte)$/i;
const templateFile = /example|sample|\.(?:template|dist)$/i;
const commonDefaults = new Set([
  'password', 'password1', 'password123', 'passw0rd', 'admin', 'admin123', 'administrator',
  'root', 'toor', 'changeme', 'change_me', 'changeit', 'secret', 'secret123', 'mysecret',
  'supersecret', 'default', 'test', 'test123', 'testing', '123456', '12345678', '123456789',
  'qwerty', 'letmein', 'welcome', 'guest', 'pass', 'demo', 'postgres', 'mysql', 'user', 'example'
]);

export function isBrowserBound(relative) {
  return browserFolder.test(relative);
}

function quotedLiteral(text, start) {
  const quote = text[start];
  if (quote !== '"' && quote !== "'" && quote !== '`') return;
  for (let cursor = start + 1; cursor < text.length; cursor++) {
    if (text[cursor] === '\r' || text[cursor] === '\n') return;
    if (text[cursor] === '\\') {
      cursor++;
    } else if (text[cursor] === quote) {
      const value = text.slice(start + 1, cursor);
      if (quote === '`' && /\$\{/.test(value)) return;
      return { value, index: start + 1, end: cursor + 1, quoted: true };
    }
  }
}

function unquotedLiteral(text, start, mode) {
  const scalar = mode === 'env' ? /[^#\r\n]*/y
    : mode === 'settings' ? /\$\{[A-Za-z_]\w*\}|[^\s#;,{}()[\]"'`]+/y : /\d+(?![\w.$])/y;
  scalar.lastIndex = start;
  const match = scalar.exec(text);
  if (match && text[scalar.lastIndex] !== '(') {
    return { value: match[0].trimEnd(), index: start, end: scalar.lastIndex, quoted: false };
  }
}

function* assignments(text, mode = 'code') {
  const dotenv = mode === 'env';
  const heads = dotenv ? /^[ \t]*(?:export[ \t]+)?([A-Za-z_$][\w$.-]{0,127})[ \t]*=(?!=|>)[ \t]*/gm
    : /(?<![\w$.-])(?:(["'])([A-Za-z_$][\w$.-]{0,127})\1|([A-Za-z_$][\w$.-]{0,127})(?![\w$.-]))[ \t]*[:=](?!=|>)[ \t]*/g;
  const nextLine = /\r?\n[ \t]*/y;
  for (let head; (head = heads.exec(text));) {
    const name = dotenv ? head[1] : head[2] ?? head[3];
    if (!sensitiveName(name)) continue;
    const start = heads.lastIndex;
    nextLine.lastIndex = start;
    const afterNewline = !dotenv && nextLine.exec(text) ? nextLine.lastIndex : start;
    const quoted = /["'`]/.test(text[afterNewline] ?? '');
    const literal = quoted ? quotedLiteral(text, afterNewline) : unquotedLiteral(text, start, mode);
    if (!literal) continue;
    heads.lastIndex = literal.end;
    yield { ...literal, name, nameIndex: head.index };
  }
}

function* fallbacks(text) {
  const js = /\bprocess\.env\.([A-Za-z_$][\w$]{0,127})(?![\w$])\s*(?:\|\||\?\?)\s*/g;
  const python = /\bos\.(?:environ\.get|getenv)\(\s*(["'])([A-Za-z_][\w]{0,127})\1\s*,\s*/g;
  for (const expression of [js, python]) {
    for (let match; (match = expression.exec(text));) {
      const name = match.at(-1);
      if (!sensitiveName(name)) continue;
      const literal = quotedLiteral(text, expression.lastIndex);
      if (literal) yield { ...literal, name, nameIndex: match.index, fallback: true };
    }
  }
}

function simpleSequence(value) {
  if (!/^(?:[a-z]{4,}|[0-9]{4,})$/i.test(value)) return false;
  const lower = value.toLowerCase();
  const step = lower.charCodeAt(1) - lower.charCodeAt(0);
  if (Math.abs(step) !== 1) return false;
  for (let i = 2; i < lower.length; i++) {
    if (lower.charCodeAt(i) - lower.charCodeAt(i - 1) !== step) return false;
  }
  return true;
}

function weakReasons(value, fallback) {
  if (!value.trim() || /^(?:\$\{[A-Za-z_]\w*\}|\$[A-Za-z_]\w*|your[-_].*[-_]here|x+)$/i.test(value)) return [];
  const size = Array.from(value).length;
  const reasons = [];
  if (commonDefaults.has(value.toLowerCase())) reasons.push('common default');
  if (size < 12) reasons.push('shorter than 12 characters');
  if (size < 20 && /^\p{L}+$/u.test(value)) reasons.push('letters only');
  if (/^(.)(?:\1)+$/su.test(value)) reasons.push('one repeated character');
  if (simpleSequence(value)) reasons.push('simple sequence');
  if (fallback) reasons.push('fallback in code');
  return reasons;
}

function numberLines(text, hits) {
  let cursor = 0;
  let line = 1;
  for (const hit of hits) {
    for (; cursor < hit.nameIndex; cursor++) if (text[cursor] === '\n') line++;
    hit.line = line;
  }
  return hits;
}

function publicSettings(hits) {
  return hits.flatMap(hit => {
    const name = publicPrefix.test(hit.name) ? hit.name : hit.name.split('.').at(-1);
    return publicPrefix.test(name) && sensitiveName(name) ? [{ ...hit, name }] : [];
  });
}

export function findPublicSettings(text) {
  return anyPublicPrefix.test(text) ? numberLines(text, publicSettings([...assignments(text, 'settings')])) : [];
}

export function findSettingEvidence(text, relative) {
  const name = path.posix.basename(relative);
  const mode = envFile.test(name) ? 'env' : textSettings.test(name) ? 'settings' : 'code';
  const code = codeFile.test(name);
  const checkWeak = !templateFile.test(name) && (mode !== 'code' || code || /\.json$/i.test(name));
  const checkPublic = anyPublicPrefix.test(text);
  const hits = checkWeak || (checkPublic && mode !== 'code') ? [...assignments(text, mode)] : [];
  let browser = [];
  if (checkPublic) browser = mode === 'code' ? findPublicSettings(text) : numberLines(text, publicSettings(hits));
  if (!checkWeak) return { browser, weak: [] };
  if (code) hits.push(...fallbacks(text));
  const weak = hits.flatMap(hit => {
    const reasons = weakReasons(hit.value, hit.fallback);
    return reasons.length ? [{ ...hit, reasons }] : [];
  }).sort((a, b) => a.nameIndex - b.nameIndex);
  return { browser, weak: numberLines(text, weak) };
}
