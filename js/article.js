// Draws the figures of the paper, the supplement, the guide and the app's research tab from the published result files.
import { FILES } from './tables.js';
import { FIGS, NEEDS, tips } from './figures.js';

const cache = new Map(), base = new URL('../data/', import.meta.url);
const get = (k) => { if (!cache.has(k)) cache.set(k, fetch(new URL(`${FILES[k] || k}.json`, base)).then((r) => { if (!r.ok) throw new Error(`${k}: ${r.status}`); return r.json(); })); return cache.get(k); };
export const load = async (keys) => Object.fromEntries(await Promise.all([...new Set(keys)].map(async (k) => [k, await get(k)])));

// Fills every <figure data-fig="name"> above its caption, and redraws it when its width changes.
export async function drawFigures(root = document) {
  const figs = [...root.querySelectorAll('figure[data-fig]')]; if (!figs.length) return;
  const draw = (f, D) => { const W = Math.round(f.clientWidth); if (!W || W === f.drawn) return; f.drawn = W; const r = FIGS[f.dataset.fig](D, W); f.querySelector('.plot').innerHTML = r.legend + r.svg; };
  for (const f of figs) {
    if (!f.querySelector('.plot')) f.insertAdjacentHTML('afterbegin', '<div class="plot"></div>');
    try { const D = await load(NEEDS[f.dataset.fig]); draw(f, D); new ResizeObserver(() => draw(f, D)).observe(f); } catch (e) { f.querySelector('.plot').innerHTML = '<p class="muted">This figure could not be loaded. Reload the page to try again.</p>'; }
  }
  tips(root);
}
if (document.body.classList.contains('article')) drawFigures();
