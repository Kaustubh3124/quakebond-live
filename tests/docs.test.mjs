// The written documents must say what the result files say, and point to things that exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { check, DATA } from '../scripts/build_docs.mjs';
import { TABLES } from '../js/tables.js';

const root = path.resolve(new URL('..', import.meta.url).pathname), read = (p) => fs.readFileSync(path.join(root, p), 'utf8'), PAGES = ['paper', 'supplement', 'guide', 'journey'];

test('paper, supplement, guide, build history and README are built from the current results', () => {
  assert.deepEqual(check(), [], 'run: node scripts/build_docs.mjs');
});

test('every table can be built and has no holes', () => {
  for (const [name, f] of Object.entries(TABLES)) {
    const t = f(DATA); assert.ok(t.rows.length && t.head.length, name);
    if (t.align) assert.equal(t.align.length, t.head.length, `${name}: one alignment letter for each column`); // LaTeX stops at a missing one
    for (const r of t.rows) { if (r.group) continue; assert.equal(r.length, t.head.length, `${name}: ${r[0]}`); assert.doesNotMatch(r.join('|'), /undefined|NaN|Infinity/, `${name}: ${r[0]}`); }
  }
});

test('links between pages, sections and files lead somewhere', () => {
  const ids = Object.fromEntries(PAGES.map((p) => [p, new Set([...read(`${p}.html`).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));
  for (const p of [...PAGES, 'index']) for (const [, href] of read(`${p}.html`).matchAll(/href="([^"]+)"/g)) {
    if (/^(https?:|mailto:)/.test(href)) continue;
    const [file, hash] = href.replace(/&amp;/g, '&').split('#'), target = file ? file.replace(/\.html$/, '') : p;
    if (file) assert.ok(fs.existsSync(path.join(root, file)), `${p}.html links to ${href}`);
    if (hash && ids[target]) assert.ok(ids[target].has(hash), `${p}.html links to ${href}`);
  }
  for (const [, f] of read('README.md').matchAll(/\]\((?!https?:)([^)#]+)/g)) assert.ok(fs.existsSync(path.join(root, f)), `README links to ${f}`);
  // code named in the texts still exists
  for (const p of ['guide', 'journey']) for (const [, f] of read(`${p}.html`).matchAll(/<code>((?:js|scripts|data)\/[\w./]+)<\/code>/g)) assert.ok(fs.existsSync(path.join(root, f)), `${p}.html names ${f}`);
  for (const [, f] of JSON.stringify(JSON.parse(read('package.json')).scripts).matchAll(/((?:scripts|tests)\/[\w/]+\.(?:mjs|py|sh))/g)) assert.ok(fs.existsSync(path.join(root, f)), `package.json runs ${f}`);
});

test('no LaTeX command has lost its backslash', () => { // one table of the supplement had the word scriptsize next to it until 29 December 2026
  for (const p of ['paper', 'supplement']) assert.doesNotMatch(read(`latex/${p}.tex`), /(?<![\\a-z])(?:scriptsize|footnotesize|centering|toprule|bottomrule|citet|citep)\b/, p);
});

test('the disclosure of AI use stays in the paper, the README and the build history', () => {
  for (const f of ['paper.html', 'README.md', 'journey.html']) assert.match(read(f), /Claude Code/, f);
});
