# QuakeBond Live

A live trading-desk view of a book of **hypothetical parametric earthquake catastrophe bonds** on nine Indian cities. Prices update from the **USGS real-time earthquake feed**: when a quake strikes, the app recomputes trigger indices, realised payouts and the short-term aftershock risk, and marks every bond to market.

It is a static website: all modelling runs in the browser, and the USGS feeds allow cross-origin requests, so it needs no server and can be hosted free on GitHub Pages.

**Write-ups:** [research paper](https://kaustubh3124.github.io/quakebond-live/paper.html) ([PDF](https://kaustubh3124.github.io/quakebond-live/paper.pdf)) · [technical report](https://kaustubh3124.github.io/quakebond-live/report.html) ([PDF](https://kaustubh3124.github.io/quakebond-live/report.pdf)) · [project journey](https://kaustubh3124.github.io/quakebond-live/journey.html) · [LaTeX manuscript](https://kaustubh3124.github.io/quakebond-live/latex/paper.pdf) ([Overleaf source zip](https://kaustubh3124.github.io/quakebond-live/latex/quakebond-paper-latex.zip)) · [model guide, step by step](https://kaustubh3124.github.io/quakebond-live/guide.html) · detailed numbers in [RESEARCH.md](RESEARCH.md).

## What it does

| Feature | What happens |
|---|---|
| **Live feed** | Polls the USGS real-time feed every 60 s and tops up the catalogue from the FDSN API on load. New events in 5–40°N, 60–100°E are merged and the book is revalued. |
| **Indian GMPEs** | Sharma et al. (2009) for Himalayan sources and Raghukanth & Iyengar (2007) for the peninsula (OpenQuake coefficients) are the default; the generic placeholder stays available for comparison. |
| **Fitted ETAS clustering** | Space-time ETAS fitted by maximum likelihood on 1975–2015 and tested on 2016–2026 (it beats generic Reasenberg–Jones and Poisson). Its parameters drive aftershock pricing by default. |
| **Data-driven hazard** | 50 years of M≥5 USGS events → Gardner–Knopoff declustering → Aki–Utsu b-value → Frankel-style smoothed seismicity (0.2° grid) → truncated Gutenberg–Richter per cell → hazard curve per city. |
| **Trigger structuring** | Each bond's parametric index (modelled PGA at the city centre) is given an attachment and exhaustion level so it attaches with 2%/yr and exhausts with 0.5%/yr probability. |
| **Time-dependent pricing** | Reasenberg–Jones aftershock intensity from every recent M≥5 event raises short-term payout risk, so prices drop after a nearby quake and recover as aftershock rates decay (Omori law). |
| **Valuation** | Quarterly coupons and principal discounted at the collateral yield, weighted by risk-neutral survival exp(−θ∫λ). θ comes from an EL multiple or from Lane (2000). Bonds are priced at par on issue. |
| **Stress tests** | Click **Drop a quake**, then click the map: a hypothetical event of any magnitude is injected at that point and the whole book reprices. |
| **Historical replay** | Re-issues the book on the eve of a real sequence (Gorkha 2015, Bhuj 2001, Kashmir 2005, Sikkim 2011, Manipur 2016, Assam 2021, Dingri 2025) using only the data known then, and plays the real USGS events forward. |
| **Live-cat event response** | For the most consequential recent quake (or any row you pick), 3,000 Monte Carlo draws over USGS magnitude (±0.2) and location (±10 km) revisions give the chance of a payout, the expected payout and the event-adjusted price, the way live-cat traders price an event in progress. |
| **Risk lab: basis risk** | Simulates 20,000 years of synthetic quakes around a city and compares three trigger designs calibrated to the same attachment probability: point PGA, a **station-network** index (mean recorded PGA at four city stations) and cat-in-a-box. It reports hedge effectiveness, correlation, missed payouts and payouts with no loss against a simulated city loss (nine exposure points, ground-motion scatter, vulnerability curve). |
| **Risk lab: building portfolio and ML trigger** | Basis risk measured against a 150-building RC portfolio (the Seismic Risk Lab's fragility model) as well as a city curve, with a fourth **ML station index** trigger fitted on half the simulated years and scored on the rest. |
| **Research findings** | GMPE comparison, ETAS forecast test, a backtest of every replay under four model choices, and how real cat bonds (Muteki 2011, FONDEN 2017) traded after earthquakes. Details in [RESEARCH.md](RESEARCH.md). |
| **Risk lab: book risk** | 10,000-year regional event set gives the book's annual payout distribution: VaR and TVaR 99%, frequency of payout years, diversification benefit, the pairwise correlation of bond payouts, and a check of simulated against analytic attachment probabilities. |
| **Bond designer** | Pick any point on the map (or type coordinates), set notional and attach/exhaust probabilities, and price all three trigger designs side by side; add the point-PGA version to the live book. |
| **Quake alerts** | Optional browser notifications for M≥5 quakes within 600 km of a bond while the tab is open. |
| **Export** | Download the daily price history of every bond as CSV for analysis in Python or Excel. |

## Run locally

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>. A local server is needed because browsers block `fetch()` from `file://` pages.

## Tests

```bash
npm test        # 29 unit and model tests
npm run e2e     # 8 browser tests (Playwright, headless Chromium)
```

`npm run research` regenerates the GMPE comparison, the ETAS fit (with standard errors), the ETAS recovery study, the sensitivity study and the replay backtest (the backtest needs network access to earthquake.usgs.gov); `node scripts/basis_study.mjs` reruns the basis-risk study (averaged over 5 seeds); `npm run research:final` reruns the final-phase studies (strong-motion download and GMPE test, logic tree, basis risk, retrofit; about 10 minutes); `node scripts/make_pdf.cjs` rebuilds paper.pdf and report.pdf from a local server on port 8765; `npm run latex` regenerates the LaTeX tables and figures from data/*.json, compiles latex/paper.pdf (needs TeX Live) and packs the Overleaf zip.

The tests check the maths (normal CDF, distances, b-value recovery, declustering, the Reasenberg–Jones integral, payout bounds, the Lane formula) and the model's behaviour: triggers hit their target probability, bonds price at par on issue, a nearby quake lowers the price and it recovers, and a direct hit writes the bond down.

## Deploy on GitHub Pages

1. Push this folder to a GitHub repository.
2. Go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The `pages.yml` workflow publishes the site on every push to `main`.
4. The `refresh-data.yml` workflow rebuilds `data/catalogue.csv` weekly, so the bundled snapshot stays current. The browser fills in the rest live.

## Project layout

```
index.html            page shell
css/app.css           styles, light and dark
js/hazard.js          catalogue tools, GMPE, declustering, smoothing, clustering (pure, tested)
js/pricing.js         structuring, Lane spread, mark-to-market (pure, tested)
js/engine.js          bond book, hazard build, valuation through time, scenarios
js/feed.js            USGS FDSN and real-time feed access
js/charts.js          canvas map and SVG charts
js/risk.js            event sets, book VaR/TVaR, basis risk, RC portfolio, ML trigger, event response (pure, tested)
js/etas.js            space-time ETAS likelihood, Nelder-Mead fit, conversion for pricing (pure, tested)
js/replays.js         historical sequences shared by replay mode and the backtest
js/lab.js             risk lab UI: basis risk, book risk, bond designer, research findings
js/main.js            app controller: live polling, replay, live-cat, alerts, UI
data/catalogue.csv    USGS snapshot (M≥5 since 1975, M≥4.5 for the last six years)
data/land.json        simplified Natural Earth coastline
data/*.json           research outputs (gmpe_compare, etas_fit, backtest, basis_study)
scripts/build_data.py rebuilds the catalogue snapshot
scripts/*.mjs         research scripts: compare_gmpe, fit_etas, backtest, basis_study
tests/                node:test suite
```

## Model limits (read before citing results)

- **The bonds are hypothetical.** Notional amounts, terms and trigger targets are illustrative.
- **Ground motion** uses published Indian GMPEs at a Vs30 760 m/s reference with an approximate Joyner–Boore distance; site response is not in the index. Both they and the placeholder under-predict the single Ahmedabad record of Bhuj 2001 by about 3×.
- **The catalogue is USGS ComCat.** For India-specific work, compare it with the National Center for Seismology catalogue; magnitude types are mixed and not homogenised.
- **The ETAS fit uses an isotropic spatial kernel,** which is known to bias α low, so it may understate how productive large mainshocks are.
- **The 0.02 g trigger floor** makes low-hazard cities (Patna, Ahmedabad, Mumbai) pay on distant large quakes. That is a useful way to discuss basis risk, but not a realistic design.
- **Payouts are on the modelled index, not the actual damage,** which is exactly where basis risk comes from.

## Headline research results

From the [research paper](https://kaustubh3124.github.io/quakebond-live/paper.html):

1. **Ground motion tested on 86 recorded PGAs (38 earthquakes, USGS ShakeMap).** The published Indian GMPEs are unbiased for the M ≥ 6.5 events that trigger bonds (−0.10 ± 0.14 ln units) but over-predict M5.5–6.4 shaking about 6.5-fold. A two-parameter recalibration cuts the out-of-sample log-likelihood score from 6.3 to 2.3 bits per record; it is selectable in the app's settings.
2. **Fitted ETAS beats generic Reasenberg–Jones** on 2016–2026 data by 122 log-likelihood units (α = 1.15 ± 0.05 against 2.10).
3. **Price uncertainty.** A 729-branch logic tree on the issued contracts puts the book's fair spread at 166–445 bp (5–95%) against 229 bp at issue; the background-rate floor explains 79% of the variance.
4. **Basis risk.** An ML station index hedges a simulated RC portfolio best in every city. If the contract's GMPE is biased the way the records show, a point-PGA trigger hedges worse than nothing (−27% to −38%) while station triggers keep 46–59%.
5. **Retrofit (Topic B).** Retrofitting pre-2016 RC buildings cuts expected annual loss by about 40%, but on direct building losses it breaks even only below 0.02–1.8% of building value. The published GMPEs would make it look about 20 times more valuable.

Treat the numbers as a method demonstration on hypothetical bonds and a synthetic portfolio (see the paper's limitations).

## Extensions for the SOP (done)

All four ideas from the earlier version of this README are now implemented. Results and limits are in [RESEARCH.md](RESEARCH.md):

1. **ETAS vs Reasenberg–Jones.** ETAS is fitted on the raw catalogue (ETAS models aftershocks, so it must not be declustered). On 2016–2026 it gains 0.17 nats per event over generic RJ; RJ over-forecasts the test period by 30%.
2. **Indian GMPEs.** Himalayan attachment levels roughly double, and peninsular spreads roughly triple. Applied below M5, the models would have triggered Delhi on an M4.5, so payouts now need M ≥ 5.
3. **Building portfolio.** Against a heterogeneous RC portfolio, the ML station index has the best held-out hedge effectiveness at all nine cities: 71–77% on average, against 56–63% for a station average and 42–44% for point PGA.
4. **Backtest.** Clear triggers are marked near zero the next day, as Muteki (2011) and FONDEN 2017 Class A were in secondary trading. Near-miss markdowns depend strongly on the clustering model: a near miss can fall to 43 under RJ but only to 80 under ETAS.

Next steps: homogenise magnitudes with the NCS catalogue; use an anisotropic, rupture-aligned ETAS kernel; add site response to the index; use a stronger learner and real exposure for the ML trigger; and get bond-level secondary prices for a quantitative backtest.

## Data and credits

Earthquake data: U.S. Geological Survey, Earthquake Hazards Program (ComCat, FDSN event service, real-time GeoJSON feeds). Coastlines: Natural Earth via `world-atlas`. Method references: Gardner & Knopoff (1974), Aki (1965), Frankel (1995), Reasenberg & Jones (1989), Ogata (1998), Wells & Coppersmith (1994), Sharma et al. (2009), Raghukanth & Iyengar (2007), Lane (2000), Goda (2013). GMPE coefficients as implemented in GEM's OpenQuake hazardlib.
