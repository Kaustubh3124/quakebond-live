# Research notes

The final results are written up in the research paper (`paper.html`, `paper.pdf`). Sections 1–6 below are the phase-2 notes; sections 7–10 summarise the final phase.

## Phase 2: four extensions for the SOP

These notes cover the four extensions listed in the README: an ETAS fit, published Indian GMPEs, a building-portfolio loss model and a backtest of every replay. Each result can be regenerated from the bundled USGS snapshot:

```bash
npm run research             # GMPE comparison, ETAS fit + recovery study, sensitivity, replay backtest (needs earthquake.usgs.gov)
node scripts/basis_study.mjs 5 # basis risk, 9 bonds × 2 GMPEs × 2 loss models × 5 seeds (about 3 min)
```

Outputs are in `data/gmpe_compare.json`, `data/etas_fit.json`, `data/backtest.json` and `data/basis_study.json`. The app's **Risk lab → Research findings** tab reads them.

The bonds are hypothetical, and the catalogue is USGS ComCat with mixed magnitude types. Treat the numbers as a method demonstration and a starting point for the thesis, not as estimates to quote.

---

## 1. Published Indian GMPEs

**What changed.** `js/hazard.js` now has two ground-motion models, switchable in the app (*Model and pricing settings*):

| Source region | Model | Form | Distance |
|---|---|---|---|
| Himalaya, Indo-Burman arc, Tibet (lat ≥ 26° or lon ≥ 89°) | Sharma, Douglas, Bungum & Kotadia (2009), *J. Earthq. Eng.* 13:1191 | log₁₀ y = b₁ + b₂M + b₃ log₁₀√(R²+b₄²), reverse faulting, S = 0 | Joyner–Boore, approximated from the epicentre and a Wells–Coppersmith rupture of random strike |
| Peninsular India | Raghukanth & Iyengar (2007), *J. Earth Syst. Sci.* 116:199. Regional tables: western-central, southern, Koyna–Warna | ln y = c₁ + c₂(M−6) + c₃(M−6)² − ln R − c₄R, plus NEHRP-B site term | Hypocentral |

The PGA coefficients are copied from the OpenQuake hazardlib implementations (`sharma_2009.py`, `raghukanth_iyengar_2007.py`, engine 3.26). Both models are evaluated at a reference Vs30 of 760 m/s. The tests check both against hand-computed values. Sources deeper than 50 km (Hindu Kush, Burma slab) lie outside Sharma et al.'s data, so they use hypocentral distance instead.

**Check against recorded motions** (median PGA, g):

| Event at site | Observed | Generic | Indian |
|---|---|---|---|
| Gorkha 2015 at Kathmandu, KATNP (soil) | 0.16 | 0.147 | 0.124 |
| Gorkha 2015 at Kathmandu, KTP (rock) | 0.25 | 0.150 | 0.127 |
| Bhuj 2001 at Ahmedabad (Passport Office) | 0.11 | 0.040 | 0.032 |

Sources: USGS NetQuakes station NQ.KATNP (pubs.usgs.gov/publication/70160353); Takai et al. (2016), *Earth Planets Space* (241 cm/s² EW at KTP); the Ahmedabad record is the only strong-motion record of the Bhuj event (EERI/NICEE reconnaissance). Both models under-predict Ahmedabad by about 3×. The site is on deep alluvium and the models are evaluated at a rock-like reference, so the single-record check cannot separate model error from site response.

**How trigger levels and spreads move** (2%/yr attachment, 0.5%/yr exhaustion, 3× expected-loss spread):

| Bond | Region | Attach, generic | Attach, Indian | Spread, generic | Spread, Indian |
|---|---|---|---|---|---|
| Delhi | active | 0.020 g (floor) | 0.038 g | 249 bp | 316 bp |
| Guwahati | active | 0.057 g | 0.128 g | 257 bp | 242 bp |
| Imphal | active | 0.078 g | 0.171 g | 245 bp | 187 bp |
| Gangtok | active | 0.068 g | 0.166 g | 254 bp | 208 bp |
| Dehradun | active | 0.039 g | 0.089 g | 273 bp | 256 bp |
| Srinagar | active | 0.040 g | 0.078 g | 261 bp | 243 bp |
| Patna | western-central | 0.020 g (floor) | 0.027 g | 105 bp | 176 bp |
| Ahmedabad | western-central | 0.020 g (floor) | 0.020 g (floor) | 66 bp | 178 bp |
| Mumbai | southern | 0.020 g (floor) | 0.020 g (floor) | 64 bp | 212 bp |

**Findings.**

1. **Himalayan attachment levels roughly double.** Sharma et al. have weak magnitude scaling (b₂ = 0.10 in log₁₀ units, fitted on M 5.2–6.9 data), so frequent moderate events close to a city produce more shaking than the placeholder predicts. Calibrating to the same 2% probability therefore needs a higher trigger level. Where the 0.02 g floor no longer binds (Delhi), the spread rises. Elsewhere the spread falls slightly, because the extra hazard sits in frequent small events that rarely reach exhaustion.
2. **Peninsular spreads roughly triple** (Ahmedabad 66 → 178 bp, Mumbai 64 → 212 bp). Raghukanth–Iyengar predict more near-field shaking from M5–6 intraplate events, and the trigger floor keeps attachment fixed.
3. **The model's magnitude range matters for trigger wording.** Applied below its data range, the Indian model would have paid out on the Delhi bond for the M4.5 Jhajjar event of 10 July 2025 (index 1.5× attachment), and on the Srinagar bond for an M4.8 in February 2026. The engine now pays only for M ≥ 5 events, which matches the sources used to calibrate the trigger. This is a concrete reason why real parametric bonds state a minimum magnitude.

---

## 2. ETAS against Reasenberg–Jones

**Model.** Space-time ETAS (Ogata 1998), fitted by maximum likelihood (`js/etas.js`):

λ(t, x) = ν·u(x) + Σⱼ K·e^{α(Mⱼ−5)}·(t−tⱼ+c)^−p·f(x−xⱼ; σⱼ)

- u(x) is the background density from Frankel-smoothed declustered seismicity.
- f is a Gaussian with σ = max(10 km, L/2), the same spatial kernel the pricing engine uses.
- The Omori kernel is truncated at 10 years.
- The model is fitted on the **raw catalogue** (ETAS models the aftershocks that declustering removes). The README said "declustered catalogue", which was wrong for ETAS.
- Training data: 3,055 M≥5 events, 1975–2015. Test data: 710 events, 2016 to November 2026. The test events are scored conditionally on all earlier history and were never used in the fit.

| Model | Free parameters | Test log-likelihood | Information gain per event vs Poisson | Expected events (observed 710) | AIC (train) |
|---|---|---|---|---|---|
| Poisson (background only) | 1 | −12,652 | 0 | 814 | 105,548 |
| Reasenberg–Jones, generic | 1 (ν) | −11,311 | 1.89 | 924 | 92,497 |
| **ETAS, fitted** | 5 | **−11,189** | **2.06** | **745** | **91,228** |

| Parameter | Generic RJ (as ETAS) | Fitted ETAS (± 1 s.e.) |
|---|---|---|
| K (per day) | 0.0214 | 0.0228 ± 0.0011 |
| α | 2.10 | 1.15 ± 0.05 |
| c (days) | 0.05 | 0.0071 ± 0.0014 |
| p | 1.08 | 0.997 ± 0.010 |
| Branching ratio n (10-year kernel) | – | 0.61 |
| Background rate | 36.4 / yr | 36.7 / yr |

**Findings.**

1. **ETAS out-forecasts generic RJ on unseen data** by 122 log-likelihood units (0.17 nats per event), and both far outperform Poisson. RJ over-forecasts the test period by 30%, while ETAS is within 5%.
2. **The key difference is α.** The fitted α ≈ 1.15 against RJ's 2.10 means large mainshocks in this region trigger far fewer M≥5 aftershocks than the California-derived generic model assumes. Isotropic spatial kernels are known to bias α downwards (Hainzl, Christophersen & Enescu 2008), so the true gap is probably smaller. A next step is an anisotropic, rupture-aligned kernel.
3. **p is close to 1** (0.997 ± 0.010, estimated freely; an earlier version constrained p > 1 and the fit sat on that bound). Aftershock rates decay slowly. The fitted c is small, so early aftershock rates are high but short-lived.
4. Standard errors come from the observed information matrix. Section 5 shows that they slightly understate the spread of α, so the simulation spread (±0.04–0.05) is the safer uncertainty to quote. Even then, α = 1.15 is about 19 standard errors below the generic 2.10.

**In pricing.** The fit is converted to the Reasenberg–Jones form the engine uses: a = log₁₀(K/(1−n)) to include secondary aftershocks, b = α/ln 10, and c, p as fitted. The aftershock magnitude distribution keeps the catalogue b-value (1.00). Choose *Aftershocks: ETAS fitted to this catalogue* in the app; this is now the default.

---

## 3. Building-portfolio loss model and basis risk per trigger

**What changed.** `js/risk.js` can now measure basis risk against two loss models:

- **City vulnerability curve:** nine exposure points and one composite curve, as before.
- **RC building portfolio:** the companion Seismic Risk Lab's model. It has 150 buildings within 10 km. Fragility is lognormal with β 0.6 and medians 0.09/0.17/0.32/0.55 g, scaled by code era (×1, ×1.35, ×1.6), height (×0.9 or ×0.85) and irregularity (×0.8). Damage ratios are 2/10/45/100%, soil amplification is 1/1.25/1.5, and replacement cost is ₹28,000/m². Shaking at each building shares the event term and has its own within-event residual, with the GMPE's σ split 0.54 / 0.84 between the two.

A fourth trigger was added: an **ML station index**. It regresses log loss on the four station PGAs, magnitude and distance, a simple stand-in for the SOP's ML trigger. It is fitted on the first half of the simulated years, and every trigger is scored on the **held-out** second half. All triggers are calibrated to the same 2% attachment probability.

Mean held-out hedge effectiveness over the nine bonds (20,000 simulated years per run, averaged over 5 random seeds; `data/basis_study.json`):

| GMPE | Loss model | Point PGA | Station network | ML station index | Cat-in-a-box | ML best |
|---|---|---|---|---|---|---|
| Generic | City curve | 34% | 76% | 76% | −4% | 5 of 9 |
| Generic | **Portfolio** | 45% | 62% | **76%** | 2% | **9 of 9** |
| Indian | City curve | 25% | 74% | 76% | −32% | 6 of 9 |
| Indian | **Portfolio** | 40% | 55% | **69%** | −30% | **9 of 9** |

**Findings.**

1. **A realistic portfolio rewards the learned trigger.** With one smooth city curve, a plain average of station PGAs is almost as good as the regression. With a heterogeneous portfolio (soft-soil pre-2002 buildings fail first), the ML index wins at every one of the nine cities. On average it adds 14 points of hedge effectiveness over the station average, out of sample. At every city and under both GMPEs the gap exceeds two standard errors across the 5 seeds. This is direct support for Topic A's ML trigger.
2. **Station triggers lose 14–19 points when the loss model becomes a portfolio.** The city-curve model understated their basis risk.
3. **Cat-in-a-box is the worst design under the Indian GMPEs** for Guwahati, Imphal, Gangtok, Dehradun and Srinagar (seed-averaged held-out −52% to −78%). This is likely because Sharma et al.'s flat magnitude scaling makes distance matter more than magnitude, which a magnitude-only box cannot see. Delhi is the exception (+16% to +19%).
4. Under the Indian GMPEs, Ahmedabad and Mumbai reach 91–95% held-out hedge effectiveness with the station and ML triggers, and 82–91% even with point PGA. Their losses come from a few nearby events, which every ground-motion index ranks correctly.

---

## 4. Backtest of every replay, and real secondary markets

`scripts/backtest.mjs` re-issues the book on the eve of each sequence, using only the catalogue known then. It plays the real USGS events (FDSN, M ≥ 4.5) forward, and records daily prices under four model combinations. Focus-bond results (clean price per 100):

| Sequence | Bond | Model | Day before | Day after | Low | End | Written down |
|---|---|---|---|---|---|---|---|
| Gorkha 2015 M7.8 | Patna | Generic · RJ | 99.9 | 11.8 | 0.0 | 0.0 | 100% |
| | | Generic · ETAS | 99.9 | 21.6 | 0.0 | 0.0 | 100% |
| | | Indian · RJ | 99.9 | 44.6 | 42.7 | 74.8 | 0% |
| | | Indian · ETAS | 99.9 | 80.5 | 79.7 | 89.5 | 0% |
| Bhuj 2001 M7.7 | Ahmedabad | Generic · RJ / ETAS | 99.9 | 0.0 | 0.0 | 0.0 | 100% |
| | | Indian · RJ | 99.9 | 4.4 | 4.2 | 21.5 | 60% |
| | | Indian · ETAS | 99.9 | 24.2 | 23.9 | 33.7 | 60% |
| Kashmir 2005 M7.6 | Srinagar | Generic · RJ / ETAS | 99.8 | 0.0 | 0.0 | 0.0 | 100% |
| | | Indian · RJ | 99.9 | 0.3 | 0.2 | 19.4 | 15% |
| | | Indian · ETAS | 99.9 | 16.5 | 15.8 | 47.0 | 15% |
| Sikkim 2011 M6.9 | Gangtok | Generic · RJ | 99.8 | 93.6 | 92.8 | 98.0 | 0% |
| | | Indian · ETAS | 99.9 | 98.6 | 98.5 | 99.4 | 0% |
| Manipur 2016 M6.7 | Imphal | Generic · RJ | 99.8 | 93.0 | 89.6 | 97.8 | 0% |
| | | Indian · ETAS | 99.9 | 99.8 | 99.8 | 99.9 | 0% |
| Assam 2021 M6.0 and Dingri 2025 M7.1 | Guwahati, Gangtok | all | ≈99.8 | ≈99.8 | ≥99.7 | ≈99.8 | 0% |

**What real cat bonds did after real earthquakes** (sourced, qualitative):

- **Tohoku 2011, Muteki Ltd** (US$300m, parametric). The notes fell sharply in secondary trading. Moody's cut them from Ba2 to C at the end of March, and the total loss was confirmed in May (index 1,815 against attachment 984 and exhaustion 1,400). Of ten cat bonds worth US$1.7bn exposed to the earthquake, Muteki was the only total loss. Source: [Artemis](https://www.artemis.bm/blog/2011/05/07/muteki-ltd-catastrophe-bond-triggered-by-japan-earthquake-confirmed-as-total-loss/).
- **Chiapas M8.1, September 2017, IBRD FONDEN 2017 Class A** (US$150m, parametric). Secondary pricing sheets showed bids as low as 5 within days, before the calculation agent reported. The 100% payout was confirmed about five weeks after the quake. Sources: [Artemis, 12 Sep 2017](https://www.artemis.bm/blog/2017/09/12/private-ils-maybe-exposed-to-mexico-quake-fonden-cat-bond-loss-expected/), [Artemis, Oct 2017](https://www.artemis.bm/news/mexico-confirms-150m-cat-bond-payout-for-quake/).

**Findings.**

1. **Clear triggers behave like the market.** When the index is well past exhaustion, the model marks the bond near zero the day after the quake. Bids for Muteki and FONDEN Class A did the same within days. The model has no lag for calculation-agent uncertainty, because its index is known as soon as USGS reports. The app's *live-cat event response* panel is where that uncertainty is priced.
2. **Near misses are where the clustering model matters most.** Generic RJ priced at 3× expected loss can mark an untriggered bond down by more than half (Patna after Gorkha under the Indian GMPEs: 99.9 → 42.7). The fitted ETAS gives a much smaller markdown (→ 79.7) that heals faster. The 2011 pattern, where nine of ten exposed bonds kept their principal, is the benchmark for these near-miss markdowns.
3. **The GMPE decides whether the bond triggers at all.** The same Gorkha sequence exhausts Patna under the placeholder (via the M7.3 aftershock on 12 May) but leaves it intact under Raghukanth–Iyengar. At 250+ km from a great Himalayan earthquake, the choice of model is the trigger decision.
4. **What is missing.** A quantitative comparison needs bond-level secondary prices (broker pricing sheets, Swiss Re cat bond indices or TRACE-style marks). None are bundled here, and no price numbers have been invented.

---

## 5. Does the ETAS estimator work? A parameter-recovery study

`scripts/etas_recovery.mjs` simulates 20 synthetic 41-year catalogues for each of two known parameter sets (`simulate()` in `js/etas.js`, a branching process with the same kernels as the likelihood). It refits each one and compares the estimates with the truth.

| Scenario | Parameter | True | Mean estimate | Bias | Spread across fits | Mean Hessian s.e. | 95% CI coverage |
|---|---|---|---|---|---|---|---|
| Real-data fit (about 3,500 events) | ν | 0.100 | 0.102 | +1.3% | 0.0026 | 0.0028 | 0.95 |
| | K | 0.0228 | 0.0229 | +0.4% | 0.0010 | 0.0010 | 0.90 |
| | α | 1.154 | 1.123 | −2.7% | 0.041 | 0.036 | 0.80 |
| | c | 0.0071 | 0.0070 | −1.3% | 0.0010 | 0.0012 | 1.00 |
| | p | 0.997 | 0.995 | −0.2% | 0.0073 | 0.0084 | 1.00 |
| RJ-like α = 1.8 | α | 1.800 | 1.766 | −1.9% | 0.048 | 0.035 | 0.70 |
| | K | 0.0099 | 0.0103 | +3.3% | 0.0006 | 0.0006 | 0.85 |

(`data/etas_recovery.json` holds every row.)

**Findings.**

1. **The estimator is close to unbiased** (within 3% on every parameter) when the model is correctly specified.
2. **It does not pull α down.** A true α of 1.8 is recovered as 1.77. The low α in the real catalogue is therefore a property of the data, or of the isotropic kernel being the wrong shape, not of the fitting code.
3. **Hessian standard errors understate the uncertainty in α** by roughly 10–30% (coverage 0.7–0.8 rather than 0.95). Quote the simulation spread, or use a profile likelihood.

## 6. Which assumptions move the price? Sensitivity analysis

`scripts/sensitivity.mjs` re-structures the whole book around the default model (Indian GMPEs, fitted ETAS), changing one assumption at a time. Long-run spread in bp at a 3× expected-loss multiple:

| Assumption (low / high) | Book, notional-weighted | Guwahati | Mumbai |
|---|---|---|---|
| Baseline | 229 | 242 | 212 |
| Ground motion: generic placeholder | 176 | 257 | 64 |
| Background-rate floor 1% / 15% | 185 / 270 | 243 / 240 | 77 / 299 |
| Trigger floor 0.01 g / 0.03 g | 260 / 191 | 242 / 242 | 294 / 114 |
| Smoothing kernel 30 / 75 km | 223 / 247 | 253 / 237 | 197 / 263 |
| b-value −0.1 / +0.1 | 238 / 222 | 243 / 241 | 235 / 194 |
| Catalogue from 1990 / 2000 | 240 / 234 | 251 / 242 | 236 / 202 |
| Index revision σ 0.15 / 0.35 | 224 / 236 | 236 / 248 | 203 / 227 |
| Mmax −0.3 / +0.3 | 228 / 230 | 242 / 242 | 209 / 214 |

**Findings.**

1. **High-hazard cities are priced by data; low-hazard cities are priced by assumptions.** Guwahati's spread stays within ±6% under every change. Mumbai's moves by a factor of four with the background-rate floor alone, an assumption about earthquakes the 50-year catalogue has never recorded nearby. For Mumbai, Ahmedabad and Patna, the floor and smoothing choices need their own justification, for example from the BIS IS 1893 zone map or the NDMA probabilistic hazard map.
2. **Mmax barely matters** (±1%) for 2%/yr triggers. The attachment layer is driven by frequent M5–7 events, not the rare largest ones.
3. **The trigger floor is a design choice that acts like a pricing assumption.** For Mumbai, moving it from 0.01 g to 0.03 g cuts the spread from 294 to 114 bp. It should be set from the damage threshold of the exposed buildings, not chosen for convenience.

## 7. Ground-motion models against recorded PGA

`scripts/fetch_strong_motion.mjs` downloads USGS ShakeMap station lists for every M ≥ 5.5 event since 2000 in 6–38°N, 66–98°E (311 events) and keeps instrumental, unflagged PGA within 300 km rupture distance: **86 records from 38 earthquakes** (`data/strong_motion.json`). `scripts/gmpe_residuals.mjs` corrects records to Vs30 760 m/s (Boore et al. 2014 linear term), splits residuals into bias, τ and φ (Abrahamson & Youngs 1992) and scores models with LLH (Scherbaum et al. 2009).

| Records | Model | Bias (ln) | φ | LLH (bits) |
|---|---|---|---|---|
| All (86) | Generic | −1.13 ± 0.15 | 0.70 | 3.95 |
| All (86) | Indian GMPEs | −1.87 ± 0.19 | 0.75 | 6.28 |
| All, leave-one-event-out | Indian, recalibrated | −0.03 | – | 2.35 |
| M ≥ 6.5 (30) | Generic | −0.19 ± 0.17 | 0.63 | 1.62 |
| M ≥ 6.5 (30) | Indian GMPEs | −0.10 ± 0.14 | 0.75 | 2.12 |
| M ≥ 6.5 (30) | Indian, rupture distance | −0.39 ± 0.11 | 0.52 | 1.81 |

Recalibration: δ = −1.94 + 1.16 (M − 6) + 0.09 ln(R/100), M clamped to 5.5–7.8. It is available in the app as "Indian GMPEs recalibrated to recorded PGA" (σ = 0.94, measured).

## 8. Logic tree for the issued contracts

`scripts/logic_tree.mjs` holds A, E and the index formula fixed and re-prices them under 729 hazard branches (background floor, smoothing, b, Mmax, catalogue window, index revision σ). Book spread: 229 bp at issue, mean 279 bp, 5–95% 166–445 bp. Variance shares: floor 79%, index σ 8%, smoothing 6%, catalogue window 4%, b 2%, Mmax 0%. Delhi, Srinagar and Ahmedabad are underpriced under 64–73% of the weight.

The same script measures index-vs-shaking disagreement with the residual σ: an epicentral index misses 76% of true exceedances of the attachment and 40% of its payouts coincide with sub-attachment shaking; a rupture-distance index misses 63%.

## 9. Basis risk with a mis-specified index

`scripts/basis_study.mjs` adds a configuration with the index from the published Indian GMPEs and shaking from the recalibrated model. Mean held-out hedge effectiveness (city curve / RC portfolio): point −38% / −27%, station 55% / 46%, ML 51% / 59%, box −13% / −7%. In Ahmedabad and Mumbai the ML index has very few training events: it degenerates to zero in Mumbai and is unstable across seeds in Ahmedabad (24% ± 32%).

## 10. Retrofit versus risk transfer (Topic B)

`scripts/retrofit_study.mjs` retrofits every pre-2016 building to post-2016 fragility and simulates both states on the same shaking (20,000 years). With recalibrated ground motion: EAL 0.03–2.78‰ of value per year, cut 35–48% by retrofit; median break-even retrofit cost 0.02–1.77% of value (8%, 50 years, direct losses only; maximum 4.9%, Imphal); layer expected loss down 29–44%. With the published GMPEs the median break-even is 8–41% in the north-eastern and Himalayan cities. Retrofit there must be justified by life safety, not direct losses.

## Limits

- Hypothetical bonds and a USGS catalogue with mixed magnitude types. For the thesis, homogenise to Mw and compare with the NCS catalogue.
- The Indian GMPEs are evaluated at Vs30 760 m/s with an approximate Joyner–Boore distance. Site response is not modelled in the index, and only in the portfolio loss.
- The ETAS spatial kernel is isotropic, and edge effects at the region boundary are ignored.
- The portfolio is synthetic (same generator as the Seismic Risk Lab). The ML index is a linear regression, so a stronger learner and real exposure data would sharpen finding 3.1.
- Risk-neutral loading is a fixed multiple of expected loss. Market spreads after events also reflect capital and liquidity, which this model does not capture.

## References

Gardner & Knopoff (1974); Aki (1965); Frankel (1995); Reasenberg & Jones (1989); Ogata (1998); Hainzl, Christophersen & Enescu (2008); Wells & Coppersmith (1994); Sharma, Douglas, Bungum & Kotadia (2009); Raghukanth & Iyengar (2007); Lane (2000); Goda (2013); GEM OpenQuake hazardlib (2026).
