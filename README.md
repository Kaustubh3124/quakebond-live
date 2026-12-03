# QuakeBond Live

A live trading-desk view of a book of **hypothetical parametric earthquake catastrophe bonds** on nine Indian cities. Prices update from the **USGS real-time earthquake feed**: when a quake strikes, the app recomputes trigger indices, realised payouts and the short-term aftershock risk, and marks every bond to market.

It is a static website: all modelling runs in the browser, and the USGS feeds allow cross-origin requests, so it needs no server and can be hosted free on GitHub Pages.

## What it does

| Feature | What happens |
|---|---|
| **Live feed** | Polls the USGS real-time feed every 60 s and tops up the catalogue from the FDSN API on load. New events in 5–40°N, 60–100°E are merged and the book is revalued. |
| **Data-driven hazard** | 50 years of M≥5 USGS events → Gardner–Knopoff declustering → Aki–Utsu b-value → Frankel-style smoothed seismicity (0.2° grid) → truncated Gutenberg–Richter per cell → hazard curve per city. |
| **Trigger structuring** | Each bond's parametric index (modelled PGA at the city centre) is given an attachment and exhaustion level so it attaches with 2%/yr and exhausts with 0.5%/yr probability. |
| **Time-dependent pricing** | Reasenberg–Jones aftershock intensity from every recent M≥5 event raises short-term payout risk, so prices drop after a nearby quake and recover as aftershock rates decay (Omori law). |
| **Valuation** | Quarterly coupons and principal discounted at the collateral yield, weighted by risk-neutral survival exp(−θ∫λ). θ comes from an EL multiple or from Lane (2000). Bonds are priced at par on issue. |
| **Stress tests** | Click **Drop a quake**, then click the map: a hypothetical event of any magnitude is injected at that point and the whole book reprices. |
| **Historical replay** | Re-issues the book on the eve of a real sequence (Gorkha 2015, Bhuj 2001, Kashmir 2005, Sikkim 2011, Manipur 2016, Assam 2021, Dingri 2025) using only the data known then, and plays the real USGS events forward. |
| **Live-cat event response** | For the most consequential recent quake (or any row you pick), 3,000 Monte Carlo draws over USGS magnitude (±0.2) and location (±10 km) revisions give the chance of a payout, the expected payout and the event-adjusted price, the way live-cat traders price an event in progress. |
| **Risk lab: basis risk** | Simulates 20,000 years of synthetic quakes around a city and compares three trigger designs calibrated to the same attachment probability: point PGA, a **station-network** index (mean recorded PGA at four city stations) and cat-in-a-box. It reports hedge effectiveness, correlation, missed payouts and payouts with no loss against a simulated city loss (nine exposure points, ground-motion scatter, vulnerability curve). |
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
npm test
```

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
js/risk.js            stochastic event sets, book VaR/TVaR, basis risk, event response (pure, tested)
js/lab.js             risk lab UI: basis risk, book risk, bond designer
js/main.js            app controller: live polling, replay, live-cat, alerts, UI
data/catalogue.csv    USGS snapshot (M≥5 since 1975, M≥4.5 for the last six years)
data/land.json        simplified Natural Earth coastline
scripts/build_data.py rebuilds the catalogue snapshot
tests/                node:test suite
```

## Model limits (read before citing results)

- **The bonds are hypothetical.** Notional amounts, terms and trigger targets are illustrative.
- **The ground-motion model is a placeholder:** `ln PGA = −3.5 + 0.9M − 1.2 ln(R + 10)` with hypocentral R. For research, replace it in `js/hazard.js` (`GMPE`, `lnPGA`) with a published model for Indian or Himalayan crust.
- **The catalogue is USGS ComCat.** For India-specific work, compare it with the National Center for Seismology catalogue; magnitude types are mixed and not homogenised.
- **Clustering uses the generic Reasenberg–Jones parameters** (a = −1.67, b = 0.91, c = 0.05, p = 1.08), not a fitted ETAS model. Fitting ETAS to the regional catalogue is a natural extension.
- **The 0.02 g trigger floor** makes low-hazard cities (Patna, Ahmedabad, Mumbai) pay on distant large quakes. That is a useful way to discuss basis risk, but not a realistic design.
- **Payouts are on the modelled index, not the actual damage,** which is exactly where basis risk comes from.

## Headline research result

On Guwahati, with every trigger calibrated to a 2% annual attachment probability, the **station-network trigger hedges about 80% of the simulated loss layer**, against about 33% for a modelled point-PGA trigger and a negative hedge for cat-in-a-box. Indices built only from magnitude and distance cannot see ground-motion variability, and that variability drives most of the basis risk. This agrees with Goda (2013, 2021) on station-intensity triggers. The numbers depend on the placeholder GMPE and vulnerability, so treat them as a method demonstration.

## Ideas to extend it for the SOP

1. Fit ETAS parameters to the declustered catalogue and compare forecasts with Reasenberg–Jones.
2. Swap in a published Indian GMPE and see how the trigger levels and spreads move.
3. Add a building-portfolio loss model (see the companion Seismic Risk Lab) and measure the basis risk of each trigger.
4. Backtest all replay sequences and report how the price path compares with secondary-market behaviour after real events.

## Data and credits

Earthquake data: U.S. Geological Survey, Earthquake Hazards Program (ComCat, FDSN event service, real-time GeoJSON feeds). Coastlines: Natural Earth via `world-atlas`. Method references: Gardner & Knopoff (1974), Aki (1965), Frankel (1995), Reasenberg & Jones (1989), Wells & Coppersmith (1994), Lane (2000), Goda (2013).
