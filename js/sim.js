// Trigger simulations for the risk lab. They take a few seconds, so the page runs them in a web worker; the same function
// can be called directly (tests, or browsers without module workers).
//   gmpe      model set that produces the real shaking and the losses
//   contract  model set written into the bond; if it differs, every trigger was designed in the contract model's world
//             and is scored in the real one, while the sponsor's own loss layer is right in both
import * as H from './hazard.js';
import * as R from './risk.js';

export function simulateTriggers({ grid, b, site, gmpe, contract = gmpe, years = 20000, pa, pe, seed = 1, buildings }) {
  if (buildings) R.setBuildings(buildings);
  const before = H.getGMPE(); H.setGMPE(gmpe);
  const pf = R.portfolio(site, { seed }), run = (k, truth) => R.siteEvents(R.stochasticSet(grid, [site], b, years, seed + k), site, { seed: seed + k + 1, pf, truth, contract });
  const design = run(1, contract), test = run(3, gmpe), s = R.basisStudy(design, test, years, pa, pe, { trueLayer: contract !== gmpe });
  H.setGMPE(before);
  return { ...s, years };
}

let worker = null, busy = Promise.resolve();
// Runs one simulation at a time, off the main thread where possible.
export function simulate(job) {
  const next = busy.then(() => new Promise((done, fail) => {
    const here = () => { try { done(simulateTriggers(job)); } catch (e) { fail(e); } };
    try { worker ||= new Worker(new URL('./sim.js', import.meta.url), { type: 'module' }); } catch { here(); return; }
    worker.onmessage = (e) => (e.data.error ? fail(new Error(e.data.error)) : done(e.data.result));
    worker.onerror = () => { worker.terminate(); worker = null; here(); };
    worker.postMessage(job);
  }));
  busy = next.catch(() => {});
  return next;
}
if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  globalThis.onmessage = (e) => { try { globalThis.postMessage({ result: simulateTriggers(e.data) }); } catch (err) { globalThis.postMessage({ error: String(err.message || err) }); } };
}
