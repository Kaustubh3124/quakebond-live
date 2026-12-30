import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as H from '../js/hazard.js';
import * as R from '../js/risk.js';
import { Engine } from '../js/engine.js';
export const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tolerance ${tol})`);
export const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
export const json = (p) => JSON.parse(read(p));
export const events = H.parseCatalogue(read('data/catalogue_study.csv')), weekly = H.parseCatalogue(read('data/catalogue.csv')); // frozen for the studies; renewed every week for the app
R.setBuildings(json('data/gem/buildings.json'));
export const build = (opts) => new Engine(events, opts).build();
export const bondOf = (E, id) => E.book.find((x) => x.bond.id === id);
