// Builds the written documents from the templates in docs/src, so that every number in them comes from the result files.
//   paper.tex, supplement.tex  ->  latex/*.tex (plain LaTeX, no placeholders) and paper.html, supplement.html (by pandoc)
//   guide.html, journey.html   ->  the pages of the same name
//   README.md                  ->  README.md in the main folder
// In a template, <<expression>> is JavaScript that sees the result files (gt, gc, bs, … as in js/tables.js), the number
// formats of js/tables.js and T('name'), which inserts a table. Figures are drawn by js/figures.js.
// Run: node scripts/build_docs.mjs            build everything
//      node scripts/build_docs.mjs --check    only compare what is on disk with what would be built (used by the tests)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as TB from '../js/tables.js';

const root = path.resolve(new URL('..', import.meta.url).pathname), at = (p) => path.join(root, p), read = (p) => fs.readFileSync(at(p), 'utf8');
export const DATA = Object.fromEntries(Object.entries(TB.FILES).map(([k, f]) => [k, JSON.parse(read(`data/${f}.json`))]));
const { TABLES, FILES, tableHtml, tableTex, texEscape, ...FORMATS } = TB, NAMES = [...Object.keys(DATA), ...Object.keys(FORMATS)], VALUES = [...Object.values(DATA), ...Object.values(FORMATS)];
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;

// Replaces every <<expression>>; `out` turns a value into the target language, `T` inserts a table.
function fill(text, out, T, name) {
  return text.replace(/<<([\s\S]+?)>>/g, (_, code) => {
    let v; try { v = new Function(...NAMES, 'avg', 'T', `return (${code});`)(...VALUES, avg, T); } catch (e) { throw new Error(`${name}: ${code}: ${e.message}`); }
    if (v == null || Number.isNaN(v) || /undefined|NaN/.test(String(v))) throw new Error(`${name}: no value for ${code}`);
    return v.raw ?? out(String(v));
  });
}
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);

// ---------- LaTeX ----------
const NOTE = (name) => `% Written by scripts/build_docs.mjs from docs/src/${name}.tex: change the text there, not here.\n`;
const latex = (name) => NOTE(name) + fill(read(`docs/src/${name}.tex`), texEscape, (t, { note = true, ...o } = {}) => { const x = TABLES[t](DATA, o); return { raw: `${tableTex(x, o)}${note ? `\n\\par\\smallskip\\begin{minipage}{0.97\\linewidth}\\footnotesize ${texEscape(x.note)}\\end{minipage}` : ''}` }; }, name);

// ---------- web version of a LaTeX document ----------
// Numbers sections, figures, tables and equations as LaTeX would, takes floats out of pandoc's hands and puts them back.
function web(name) {
  const plain = (s) => s.replace(/[&%$#_{}]/g, (c) => '\\' + c).replace(/\*\*(.+?)\*\*/g, '\\textbf{$1}'), tables = {};
  let s = fill(read(`docs/src/${name}.tex`), plain, (t, { note = true, ...o } = {}) => { const k = `${t}${Object.keys(tables).length}`; const x = TABLES[t](DATA, o); tables[k] = tableHtml(x) + (note ? `<p class="cap">${x.note.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` : ''); return { raw: `QBT:${k}:` }; }, name);
  const pick = (re) => (s.match(re) || ['', ''])[1].trim(), title = pick(/\\title\{([\s\S]*?)\}\s*\\author/).replace(/\\\\/g, ' ').replace(/``/g, '“').replace(/''/g, '”'), num = {}, count = { section: 0, subsection: 0, figure: 0, table: 0, equation: 0 }, P = /supplement/.test(name) ? 'S' : '';
  s = s.slice(s.indexOf('\\begin{document}') + 16, s.indexOf('\\end{document}')).replace(/\\maketitle|\\tableofcontents|\\clearpage|\\newpage|\\FloatBarrier|\\appendix/g, '');
  // numbers
  for (const m of s.matchAll(/\\(section|subsection)(\*?)\{|\\begin\{(figure|table|equation)\}|\\label\{([^}]+)\}/g)) {
    const kind = m[1] || m[3]; if (kind) { if (m[2]) continue; if (kind === 'section') count.subsection = 0; count[kind]++; num.last = kind === 'subsection' ? `${P}${count.section}.${count.subsection}` : `${P}${count[kind]}`; } else num[m[4]] = num.last;
  }
  s = s.replace(/\\textdegree(\{\}|\s)?/g, '°').replace(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/, '\\section*{Abstract}\n$1').replace(/\\paragraph\{([^}]*)\}/g, '\n\n\\textbf{$1}').replace(/\\bibliographystyle\{[^}]*\}/, '').replace(/\\bibliography\{[^}]*\}/, '\\section*{References}');
  let nf = 0, nt = 0;
  s = s.replace(/\\begin\{(figure|table)\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{\1\}/g, (_, kind, b) => {
    const label = (b.match(/\\label\{([^}]+)\}/) || [])[1] || '', k = b.indexOf('\\caption{'); let d = 0, e = k + 8; do { if (b[e] === '{') d++; else if (b[e] === '}') d--; e++; } while (d); // matching brace
    const cap = b.slice(k + 9, e - 1).replace(/\\label\{[^}]*\}/, ''), what = kind === 'figure' ? b.match(/figures\/(\w+)/)[1] : b.match(/QBT:(\w+):/)[1], n = P + (kind === 'figure' ? ++nf : ++nt);
    return `\n\nQBSTART:${kind}:${what}:${n}:${label}:\n\n${cap}\n\nQBEND\n\n`;
  });
  s = s.replace(/\\begin\{equation\}([\s\S]*?)\\end\{equation\}/g, (_, b) => { const l = b.match(/\\label\{([^}]+)\}/); return `${l ? `QBEQ:${l[1]}:` : ''}\\[${b.replace(/\\label\{[^}]+\}/, '').trim()}${l ? ` \\qquad \\text{(${num[l[1]]})}` : ''}\\]`; });
  s = s.replace(/\\ref\{([^}]+)\}/g, (_, l) => { if (!num[l]) throw new Error(`${name}: no label ${l}`); return `\\href{\\#${l}}{${num[l]}}`; });
  const macros = read(`docs/src/${name}.tex`).split('\\begin{document}')[0].match(/\\newcommand\{\\\w+\}(?:\[\d\])?\{.*\}/g) || [];
  const tmp = at('latex/.web.tex'), csl = at('latex/.web.csl'); fs.writeFileSync(tmp, macros.join('\n') + '\n' + s);
  // pandoc's own author-date style, but with "et al." from three authors on, as natbib prints it, and without initials in the text
  fs.writeFileSync(csl, execFileSync('pandoc', ['--print-default-data-file', 'default.csl'], { encoding: 'utf8' }).replace(/<citation [^>]*>/, '<citation et-al-min="3" et-al-use-first="1" disambiguate-add-year-suffix="true" collapse="year">').replace(/ subsequent-author-substitute="[^"]*"/, ''));
  let h = execFileSync('pandoc', [tmp, '-f', 'latex', '-t', 'html5', '--mathml', '--number-sections', '--citeproc', '--bibliography', at('latex/references.bib'), '--csl', csl, '--metadata', 'link-citations=true', '--wrap=none'], { encoding: 'utf8', maxBuffer: 1e8 }); fs.unlinkSync(tmp); fs.unlinkSync(csl);
  h = h.replace(/<(\/?)h2/g, '<$1h3').replace(/<(\/?)h1/g, '<$1h2'); // the page title is the only h1
  h = h.replace(/<p>QBSTART:(\w+):(\w+):(\w+):([^<]*?):<\/p>([\s\S]*?)<p>QBEND<\/p>/g, (_, kind, what, n, label, cap) => { const c = cap.trim().replace(/^<p>/, '').replace(/<\/p>$/, ''), id = label ? ` id="${label}"` : ''; return kind === 'figure' ? `<figure${id} data-fig="${what}"><figcaption class="cap"><b>Figure ${n}.</b> ${c}</figcaption></figure>` : `<figure class="tab"${id}><figcaption class="cap"><b>Table ${n}.</b> ${c}</figcaption>${tables[what]}</figure>`; });
  h = h.replace(/QBEQ:([\w:]+?):(\s*(?:<br\s*\/?>\s*)?)(?=<math)/g, '$2<span id="$1"></span>').replace(/(?<!<div class="tbl">)<table>([\s\S]*?)<\/table>/g, '<div class="tbl"><table>$1</table></div>');
  h = h.replace(/QBT:(\w+):/g, (_, k) => tables[k]).replace(/<p>(<div class="tbl[\s\S]*?)<\/p>(?=\s*<)/g, '$1');
  if (P) h = h.replace(/(<h[23][^>]*data-number="|<span class="header-section-number">)(\d)/g, `$1${P}$2`);
  if (/\\tableofcontents/.test(read(`docs/src/${name}.tex`))) { // list of sections before the first one
    const li = [...h.matchAll(/<h2([^>]*)>([\s\S]*?)<\/h2>/g)].map(([, at1, t]) => `<li><a href="#${at1.match(/id="([^"]+)"/)[1]}">${t.replace(/<span class="header-section-number">(\w+)<\/span>/, '$1').replace(/<\/?a[^>]*>/g, '')}</a></li>`);
    h = h.replace(/<h2/, `<nav class="toc" aria-label="Contents"><ul>${li.join('')}</ul></nav>\n<h2`);
  }
  if (/QB(START|END|T:|EQ)|<<|>>|\\ref|\\cite/.test(h)) throw new Error(`${name}: something was left unconverted: ${h.match(/.{60}(QBSTART|QBEND|QBT:|QBEQ|<<|>>|\\ref|\\cite).{60}/)?.[0]}`);
  return { title, body: h };
}

// ---------- pages ----------
const NAV = [['paper.html', 'Paper'], ['supplement.html', 'Supplement'], ['guide.html', 'Guide'], ['journey.html', 'How it was built']];
const page = ({ file, title, description, lead = '', body, stamp = '' }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title.replace(/<[^>]+>/g, '')} · QuakeBond Live</title>
<meta name="description" content="${description}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&amp;family=IBM+Plex+Serif:ital,wght@0,400;0,600;1,400&amp;display=swap" rel="stylesheet">
<link rel="stylesheet" href="css/article.css">
</head>
<body class="article">${stamp}
<header class="top"><div class="top-in"><a class="brand" href="index.html"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 13h5l2-6 4 12 3-9 2 3h6"/></svg>QuakeBond Live</a>${NAV.map(([f, n]) => `<a href="${f}"${f === file ? ' aria-current="page"' : ''}>${n}</a>`).join('')}<a href="https://github.com/Kaustubh3124/quakebond-live">Code</a></div></header>
<main class="doc">
<h1>${title}</h1>
${lead}${body}
</main>
<script type="module" src="js/article.js"></script>
</body>
</html>
`;
const PAPERS = {
  paper: { description: 'Testing ground-motion models for parametric earthquake cat bonds in India: trigger calibration, basis risk and retrofit value.', lead: '<p class="meta">Draft for supervisor review, December 2026. <a href="paper.pdf">PDF</a> · <a href="latex/quakebond-paper-latex.zip">LaTeX source</a> · <a href="supplement.html">Supplement</a>. This is a student manuscript that has not been peer reviewed.</p>' },
  supplement: { description: 'Every result, method detail and check behind the QuakeBond paper.', lead: '<p class="meta">Supplement to the <a href="paper.html">paper</a>. <a href="supplement.pdf">PDF</a>. Every table is built from the files in <a href="https://github.com/Kaustubh3124/quakebond-live/tree/main/data">data/</a>.</p>' },
};
const html = (name) => { // guide and journey: HTML templates that start with <!-- title | description -->
  const s = read(`docs/src/${name}.html`), [, title, description] = s.match(/^<!--\s*(.+?)\s*\|\s*(.+?)\s*-->/);
  return page({ file: `${name}.html`, title, description, body: fill(s.replace(/^<!--.*?-->\s*/, ''), (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;'), (t, { note = true, ...o } = {}) => { const x = TABLES[t](DATA, o); return { raw: tableHtml(x) + (note ? `<p class="cap">${x.note.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` : '') }; }, name) });
};

const readme = () => '<!-- Written by scripts/build_docs.mjs from docs/src/README.md: change the text there, not here. -->\n' + fill(read('docs/src/README.md'), String, null, 'README');

const stampOf = (tex) => `<!-- built from LaTeX ${hash(tex)} -->`;
// What the repository should hold, without pandoc: used by the tests.
export function check() {
  const bad = [], same = (f, want) => { if (!fs.existsSync(at(f)) || read(f) !== want) bad.push(f); };
  for (const n of Object.keys(PAPERS)) { const t = latex(n); same(`latex/${n}.tex`, t); if (!read(`${n}.html`).includes(stampOf(t))) bad.push(`${n}.html`); }
  for (const n of ['guide', 'journey']) same(`${n}.html`, html(n));
  same('README.md', readme());
  return bad;
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  if (process.argv.includes('--check')) { const bad = check(); console.log(bad.length ? `out of date: ${bad.join(', ')}` : 'documents match the data'); process.exitCode = bad.length ? 1 : 0; } else {
    for (const [n, o] of Object.entries(PAPERS)) { if (!fs.existsSync(at(`docs/src/${n}.tex`))) continue; const t = latex(n); fs.writeFileSync(at(`latex/${n}.tex`), t); const w = web(n); fs.writeFileSync(at(`${n}.html`), page({ file: `${n}.html`, ...o, title: w.title, body: w.body, stamp: stampOf(t) })); console.log('wrote', `latex/${n}.tex, ${n}.html`); }
    for (const n of ['guide', 'journey']) if (fs.existsSync(at(`docs/src/${n}.html`))) { fs.writeFileSync(at(`${n}.html`), html(n)); console.log('wrote', `${n}.html`); }
    fs.writeFileSync(at('README.md'), readme()); console.log('wrote README.md');
  }
}
