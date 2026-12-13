import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cli, newRun, project } from './helpers.mjs';
import { findPublicSettings } from '../scripts/lib/settings-evidence.mjs';

async function scan(t, files) {
  const folder = await project(t);
  for (const [relative, contents] of Object.entries(files)) {
    const destination = path.join(folder, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, contents);
  }
  const run = newRun(t, folder);
  const result = cli('scan', run.id);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trimEnd();
}

test('C06 appends exact legacy hit lines for every browser folder at any depth', async t => {
  const folders = ['dist', 'build', 'out', '.next/static', 'public', 'static', 'www'];
  const asset = 'const TOKEN = "synthetic-token-E5!9";';
  const files = Object.fromEntries(folders.map(folder => [`nested/${folder}/app.js`, asset]));
  files['nested/.next/server/app.js'] = asset;
  files['nested/distinct/app.js'] = asset;
  const output = await scan(t, files);
  assert.ok(!output.includes('synthetic-token-E5!9'));
  const [earlier, browser] = output.split('Sent to the browser (C06):\n');
  assert.equal(earlier.trim().split('\n').length, folders.length + 2);
  assert.equal(browser.split('\n').length, folders.length);
  for (const folder of folders) {
    const expected = `nested/${folder}/app.js:1  generic token  syn…E5!9 (20 chars)`;
    assert.ok(earlier.split('\n').includes(expected), expected);
    assert.ok(browser.split('\n').includes(expected), expected);
  }
  assert.doesNotMatch(browser, /\.next\/server|distinct/);
});

test('C06 marks each sensitive public prefix and shares the static parser with served scanning', async t => {
  const prefixes = ['VITE_', 'NEXT_PUBLIC_', 'REACT_APP_', 'EXPO_PUBLIC_', 'NUXT_PUBLIC_', 'PUBLIC_', 'GATSBY_'];
  const names = prefixes.map(prefix => prefix + 'API_KEY');
  const value = 'dummy-synthetic-E5!9';
  const source = [...names.map(name => `const ${name}="${value}";`),
    'const VITE_PUBLIC_STYLE = "normal";', 'const PRIVATE_TOKEN = "strong-82-A?";'].join('\n');
  assert.deepEqual(findPublicSettings(source).map(({ name, line }) => [name, line]),
    names.map((name, index) => [name, index + 1]));
  const output = await scan(t, {
    'bundle.js': source,
    'settings.txt': `VITE_SECRET=${value}\nPUBLIC_TOKEN.production=${value}`
  });
  const browser = output.split('Sent to the browser (C06):\n')[1].split('Weak or default values (C07):\n')[0];
  for (const [index, name] of names.entries()) {
    assert.ok(browser.includes(`bundle.js:${index + 1}  ${name}  dum…E5!9 (${value.length} chars)  (public prefix)`));
  }
  assert.ok(browser.includes(`settings.txt:1  VITE_SECRET  dum…E5!9 (${value.length} chars)  (public prefix)`));
  assert.ok(browser.includes(`settings.txt:2  PUBLIC_TOKEN.production  dum…E5!9 (${value.length} chars)  (public prefix)`));
  assert.doesNotMatch(browser, /VITE_PUBLIC_STYLE|PRIVATE_TOKEN/);
  assert.ok(!output.includes(value));
});

test('C07 adds every weak reason in the fixed order and only length-masks its output', async t => {
  const cases = [
    ['STOCK_DB_PASSWORD=AdMiN123', 'STOCK_DB_PASSWORD', 'AdMiN123', 'common default, shorter than 12 characters'],
    ['JWT_SECRET=r-5', 'JWT_SECRET', 'r-5', 'shorter than 12 characters'],
    ['API_KEY=moderatelyLongWord', 'API_KEY', 'moderatelyLongWord', 'letters only'],
    ['AUTH_TOKEN=qqqqqqqqqqqqqqqqqqqq', 'AUTH_TOKEN', 'qqqqqqqqqqqqqqqqqqqq', 'one repeated character'],
    ['PRIVATE_KEY=abCDefg', 'PRIVATE_KEY', 'abCDefg', 'shorter than 12 characters, letters only, simple sequence'],
    ['APP_PASSWORD=87654321', 'APP_PASSWORD', '87654321', 'shorter than 12 characters, simple sequence'],
    ['APP_SECRET="my safe 72!x"', 'APP_SECRET', 'my safe 72!x', null]
  ];
  const output = await scan(t, { '.env.production': cases.map(entry => entry[0]).join('\n') });
  const weak = output.split('Weak or default values (C07):\n')[1].split('\n');
  assert.equal(weak.length, cases.length - 1);
  for (const [index, [, name, raw, reasons]] of cases.entries()) {
    if (reasons) assert.equal(weak[index], `.env.production:${index + 1}  ${name}  •••• (${raw.length} chars)  ${reasons}`);
    assert.ok(!output.includes(raw), 'raw value stays absent even on legacy lines');
  }
});

test('C07 sees supported configuration shapes and four fallback forms', async t => {
  const strong = 'strong-fallback=8!!A';
  const fallbackFiles = {
    'backend.mjs': [
      `const a = process.env.JWT_SECRET || '${strong}';`,
      `const b = process.env.JWT_SECRET ?? '${strong}';`
    ].join('\n'),
    'backend.py': [
      `a = os.environ.get("JWT_SECRET", "${strong}")`,
      `b = os.getenv("JWT_SECRET", "${strong}")`
    ].join('\n')
  };
  const settingsFiles = {
    '.env': 'PASSWORD=letmein',
    'compose.yaml': 'environment:\n  - PASSWORD=letmein',
    'config.json': '{"PASSWORD":"letmein"}',
    'config.toml': 'PASSWORD="letmein"',
    'config.ini': 'PASSWORD=letmein',
    'config.properties': 'PASSWORD=letmein',
    'config.ts': 'const PASSWORD = "letmein";'
  };
  const output = await scan(t, { ...fallbackFiles, ...settingsFiles });
  assert.ok(!output.includes(strong) && !output.includes('letmein'));
  const weak = output.split('Weak or default values (C07):\n')[1].split('\n').filter(line => !line.startsWith('No '));
  for (const file of Object.keys(fallbackFiles)) {
    for (const line of [1, 2]) {
      assert.ok(weak.includes(`${file}:${line}  JWT_SECRET  •••• (${strong.length} chars)  fallback in code`));
    }
  }
  for (const file of Object.keys(settingsFiles)) {
    const line = file === 'compose.yaml' ? 2 : 1;
    assert.ok(weak.includes(`${file}:${line}  PASSWORD  •••• (7 chars)  common default, shorter than 12 characters, letters only`));
  }
});

test('C07 skips empty entries, references, placeholders and all template names', async t => {
  const output = await scan(t, {
    '.env': 'TOKEN=\nDB_PASSWORD=${PASSWORD}\nDB_SECRET=$SECRET\nAPI_KEY=your-key-here\nPRIVATE_KEY=XxXxX\nUSERNAME=admin # DB_PASSWORD=root\n# TOKEN=qwerty',
    '.env.example': 'DB_PASSWORD=changeme',
    '.env.sample': 'DB_PASSWORD=changeme',
    '.env.template': 'DB_PASSWORD=changeme',
    '.env.dist': 'DB_PASSWORD=changeme',
    'SettingsExample.json': '{"DB_PASSWORD":"secret"}',
    'SampleSettings.py': 'password = "secret"',
    'fallbacks.js': 'const a=process.env.JWT_SECRET || ""; const b=process.env.JWT_SECRET ?? "your-token-here";',
    'fallbacks.py': 'a = os.getenv("JWT_SECRET", "xxxxx")\nb = os.environ.get("JWT_SECRET", "$TOKEN")'
  });
  assert.equal(output, 'No secrets found');
});

test('a weak setting stays fully masked in C01 and C06, nearby strong values keep their exact masks', async t => {
  const output = await scan(t, {
    '.env': 'DB_PASSWORD=password123\nAPI_KEY=synthetic-token-E5!9',
    'public/env.js': 'const VITE_PASSWORD = "password123";',
  });
  assert.match(output, /^\.env:1  generic db_password  •••• \(11 chars\)\n\.env:2  generic api_key  syn…E5!9 \(20 chars\)/);
  assert.equal(output.match(/•••• \(11 chars\)/g)?.length, 6);
  assert.doesNotMatch(output, /pas…|d123|password123/);
});

test('C07-only findings preserve the final legacy summary line', async t => {
  assert.equal(await scan(t, { '.env': 'DB_PASSWORD=changeme' }),
    'Weak or default values (C07):\n.env:1  DB_PASSWORD  •••• (8 chars)  common default, shorter than 12 characters, letters only\nNo secrets found');
});

test('C06 and C07 retain line numbers and avoid cut or duplicate evidence at one MiB', async t => {
  const first = 'const VITE_SECRET="abcd";\n';
  const second = 'const NEXT_PUBLIC_API_KEY="a-b";\n';
  const padding = ' '.repeat(1024 * 1024 - first.length - 29);
  const output = await scan(t, { 'app.js': '\n' + padding + first + second });
  for (const [line, name, length] of [[2, 'VITE_SECRET', 4], [3, 'NEXT_PUBLIC_API_KEY', 3]]) {
    const starts = output.split('\n').filter(item => item.startsWith(`app.js:${line}  ${name}  •••• (${length} chars)`));
    assert.equal(starts.length, 2, 'one C06 line and one C07 line');
  }
});
