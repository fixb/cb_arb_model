// Engine tests. Run from the repo root:  node --test
// The engine is read straight from index.html (the <script id="engine"> block), so the page and the tests never drift apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1];
const E = new Function('module', `${src}\nreturn module.exports;`)({ exports: {} });
const base = E.clean(E.DEFAULTS);
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tolerance ${tol})`);

test('vol edge is zero when realised = implied and there is no re-rating', () => {
  const er = E.expectedReturn(E.clean({ ...base, rv: 36, iv: 36, fv: 36, rerateHL: 0 }));
  close(er.c.vol, 0, 1e-15, 'gamma − theta');
  close(er.c.rerate, 0, 1e-15, 're-rating');
});

test('coupon, dividends and the cash rate change the desk split, not the total', () => {
  const a = base, b = E.clean({ ...base, cash: 0.5, cy: 4, divy: 3 });
  close(E.expectedReturn(a).unlev, E.expectedReturn(b).unlev, 1e-15, 'economic total');
  for (const p of [a, b]) close(E.deskView(p).gap, 0, 1e-12, 'desk view reconciles with the economic view');
  assert.notEqual(E.deskView(a).rows[1][2], E.deskView(b).rows[1][2], 'theta absorbs the change');
});

test('funding is charged once: levered ER = L × unlevered − PB spread × net debit', () => {
  const D = E.derive(base);
  for (const L of [1, 2, 3, 5]) {
    const er = E.expectedReturn(base, D, L);
    close(er.nav, L * er.unlev - (base.pb / 1e4) * Math.max(L * (1 - D.h) - 1, 0), 1e-15, `L = ${L}`);
  }
  assert.equal(E.expectedReturn(base, D, 1).fin, -0, 'no debit at 1×: NAV and short proceeds fund the long');
});

test('credit carry net of defaults = spread × debt share × (1 − default loss); a full CDS hedge removes it', () => {
  const er = E.expectedReturn(base), D = E.derive(base);
  close(er.c.carry + er.c.defaults, D.cs * D.d * (1 - base.dl / 100), 1e-15, 'credit carry');
  const eh = E.expectedReturn(E.clean({ ...base, cdsHedge: 100 }));
  close(eh.c.carry + eh.c.defaults, 0, 1e-15, 'fully hedged');
});

test('Leland rehedging cost scales with 1/√interval and with realised vol', () => {
  const c1 = E.expectedReturn(E.clean({ ...base, rehedge: 1 })).c.rehedge;
  const c4 = E.expectedReturn(E.clean({ ...base, rehedge: 4 })).c.rehedge;
  close(c1 / c4, 2, 1e-12, 'daily vs every 4 days');
  const c2v = E.expectedReturn(E.clean({ ...base, rv: 2 * base.rv })).c.rehedge;
  close(c2v / c1, 2, 1e-12, 'double the realised vol');
});

test('breakeven realised vol zeroes the levered carry-model return', () => {
  const D = E.derive(base), be = E.breakevenVol(base, D);
  assert.ok(be > 0.05 && be < 1, `breakeven ${be}`);
  const p = { ...base, rv: be * 100 };
  close(E.expectedReturn(p, E.derive(p), D.L0).nav, 0, 1e-12, 'return at breakeven');
});

test('Monte Carlo mean matches the carry model when crises, defaults and noise are off', () => {
  const p = E.clean({ ...base, pCrisis: 0, dl: 0, idio: 0, ivNoise: 0, csVol: 0, rerateHL: 0, paths: 4000 });
  const sim = E.simulate(p), st = E.summarize(sim), er = E.expectedReturn(p);
  close(st.annMean, er.nav, 0.0015, 'mean return');          // left: vol-of-vol sampling and monthly compounding
  close(sim.acc.carry / (er.c.carry * er.L), 1, 0.03, 'carry (relative)');
  assert.equal(st.pMargin, 0);
});

test('attribution sums exactly to the mean horizon return', () => {
  const sim = E.simulate(E.clean({ ...base, paths: 2000 })), st = E.summarize(sim);
  close(Object.values(sim.acc).reduce((a, b) => a + b, 0), st.mean, 1e-12, 'sum of sources');
});

test('seeded runs are reproducible and each path stream is independent of the path count', () => {
  const a = E.simulate(E.clean({ ...base, paths: 1000 })), b = E.simulate(E.clean({ ...base, paths: 1000 }));
  assert.deepEqual(Array.from(a.R), Array.from(b.R));
  const c = E.simulate(E.clean({ ...base, paths: 2000 }));
  assert.deepEqual(Array.from(c.R.slice(0, 1000)), Array.from(a.R));
  const d = E.simulate(E.clean({ ...base, paths: 1000, seed: 7 }));
  assert.notDeepEqual(Array.from(d.R), Array.from(a.R));
});

test('drawdowns are per path and bounded; tail risk and margin calls rise with leverage', () => {
  const sw = E.leverageSweep(E.clean({ ...base, paths: 2000 }));
  for (const r of sw.rows) assert.ok(r.mddMed >= 0 && r.mddMed <= r.mddP95 && r.mddP95 <= 1);
  const lo = sw.rows[0], hi = sw.rows[sw.rows.length - 1];
  assert.ok(hi.es99 > lo.es99, 'ES 99% grows with leverage');
  assert.ok(hi.pMargin >= lo.pMargin, 'margin calls grow with leverage');
  assert.ok(sw.rows.every(r => r.L <= sw.cap + 1e-9), 'sweep stays within PB capacity');
});

test('scenario shocks apply to the forced crisis only', () => {
  const s = Object.fromEntries(E.runScenarios(E.clean({ ...base, paths: 1500 })).map(x => [x.id, x]));
  assert.ok(s.gfc.mean < s.tech.mean && s.tech.mean < s.base.mean, 'GFC < technical cheapening < base');
  assert.equal(s.calm.pMargin, 0); assert.equal(s.busy.pMargin, 0);
  assert.ok(s.credit.es99 < 0.6, `credit wave ES 99% ${s.credit.es99}: its ×1.8 widening must not leak into later crises`);
});

test('clean() clamps, rounds and fills blanks with defaults', () => {
  const p = E.clean({ lev: '99', n: '12.6', iv: '', paths: 10 });
  assert.equal(p.lev, E.LIMITS.lev[1]);
  assert.equal(p.n, 13);
  assert.equal(p.iv, E.DEFAULTS.iv);
  assert.equal(p.paths, E.LIMITS.paths[0]);
});
