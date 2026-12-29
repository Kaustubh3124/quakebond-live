# QuakeBond Live

A tested model of **hypothetical parametric earthquake catastrophe bonds** for nine Indian cities, and a website that prices them on the live U.S. Geological Survey (USGS) earthquake feed.

**[Open the app](https://kaustubh3124.github.io/quakebond-live/)** · [Paper](https://kaustubh3124.github.io/quakebond-live/paper.html) ([PDF](https://kaustubh3124.github.io/quakebond-live/paper.pdf)) · [Supplement](https://kaustubh3124.github.io/quakebond-live/supplement.html) ([PDF](https://kaustubh3124.github.io/quakebond-live/supplement.pdf)) · [Guide: every step, with numbers you can redo](https://kaustubh3124.github.io/quakebond-live/guide.html) · [How it was built, and what version 1 got wrong](https://kaustubh3124.github.io/quakebond-live/journey.html)

The paper is a student manuscript. It has not been peer reviewed.

## Main results

1. **Published ground-motion models differ greatly.** <<published(gt).length>> models were tested on <<gt.data.used>> instrument records and <<big(gt.data.intensities)>> felt reports from India and its neighbours. For M5–7 within 100 km, records average <<pct(Math.exp(gt.sets.range.models.india.mean))>> of what the Himalayan model of Sharma et al. (2009) predicts, and <<pct(Math.exp(gt.sets.range.models.tested.mean))>> for the best-tested one. From M<<num(gt.headline.bySize.large.from, 1)>> up the shares are <<pct(Math.exp(gt.headline.bySize.large.india.mean))>> and <<pct(Math.exp(gt.headline.bySize.large.tested.mean))>>. The main result was confirmed on new Indian records under [rules published beforehand](docs/protocol-indian-records.md). Of twelve other equations made from Himalayan or north-eastern records, <<words(holdNear(gt).length)>> match the best global model within 100 km and none beyond. Most models, the best one included, predict too much for earthquakes below M5.8, on instruments and on felt reports alike. Above 0.1 g, in the range where bonds pay, <<gt.strong.seen[1].n>> records were seen within 100 km; the Himalayan model expects <<num(gt.strong.models.indiaMech[1].expected, 0)>>–<<num(gt.strong.models.india[1].expected, 0)>> and the best-tested one <<num(gt.strong.models.tested[1].expected, 0)>>, so it too may expect too many. Which of the better models is best is not settled. The records are in [data/central_records.csv](data/central_records.csv).
2. **An untested model can take away a quarter to half of the promised payouts.** A bond on recorded shaking, set with the published Indian models to pay in 2% of years, would pay in <<num(Math.min(...others(gc).map((q) => q.india)) * 100, 1)>>–<<pct(Math.max(...others(gc).map((q) => q.india)), 1)>> if any of the other twelve models is right. The data behind the Himalayan model in this set are adequate only up to about 100 km. If it is used only up to there, the bond would pay in <<num(Math.min(...others(gc).map((q) => q.careful)) * 100, 1)>>–<<pct(Math.max(...others(gc).map((q) => q.careful)), 1)>>. These are averages of nine cities. In the five where such a bond makes sense, the ranges are <<spanOf(coreOf(gc, 'india'))>> and <<spanOf(coreOf(gc, 'careful'))>>.
3. **Instruments matter more than statistics.** In these five cities, triggers computed from magnitude, location and depth remove at most about <<pct(bs.cases.base.avg.best_src.he)>> of the variance of a city's simulated loss. Four strong-motion stations raise this to <<pct(bs.cases.base.avg.station.he)>>–<<pct(bs.cases.base.avg.best_all.he)>>, and they still work when the model used in the design is wrong. Machine learning adds nothing to a good shaking map.
4. **The probabilities were tested on real earthquakes since 1990.** They pass at 1% and 2% a year and fail at 5%.
5. **A map of past earthquakes misses great Himalayan ones.** With the front as a fault that releases the strain measured by GPS, trigger levels near it rise by about <<pct(frontCase(fr, 'm9').level.tested.A - 1)>>. This is a separate case; the main results do not contain the fault.
6. **Strengthening ordinary concrete homes** pays for itself through avoided damage and saved lives only if it costs less than <<pct(rs.models.tested.find((q) => q.id === 'IMF').levels.high.breakEven[0.08][1], 1)>> of the building's value in Imphal, and less than <<pct(Math.max(...rs.models.tested.filter((q) => q.id !== 'IMF').map((q) => q.levels.high.breakEven[0.08][1])), 1)>> elsewhere (<<pct(Math.max(...fr.rows.filter((r) => r.city !== 'Imphal').map((r) => r.retrofit.front[1])), 1)>> with the fault).

## The app

It is a static page: all modelling runs in the browser.

- **Live prices.** New earthquakes from the USGS feed move the index, the payouts and the aftershock risk of every bond.
- **Replays.** Issue the bonds a week before a real sequence (Gorkha 2015, Bhuj 2001, Kashmir 2005, Sikkim 2011, Manipur 2016, Sonitpur 2021, Dingri 2025) and play the events forward.
- **What if.** Drop an earthquake anywhere on the map, or design a bond for any point.
- **Risk lab.** Compare trigger designs against simulated building losses, see the risk of the whole book, and browse the research results.
- **Settings.** Switch between the three sets of ground-motion models and between aftershock models.

## Run it

```bash
git clone https://github.com/Kaustubh3124/quakebond-live
cd quakebond-live
npm start          # the app at http://localhost:8000 (needs Python)
npm test           # unit tests (Node.js 22, nothing to install)
npm run e2e        # browser tests (needs Playwright)
```

## Reproduce the results

Every result file in `data/` is written by one program in `scripts/`, and the documents take their numbers from those files. Section S8 of the supplement lists which program writes which file.

| Command | What it does | Needs |
|---|---|---|
| `npm run studies` | runs all studies from the stored input data, about 15 minutes on 4 cores | Python for the machine-learning triggers |
| `npm run models` | evaluates the candidate ground-motion models and the reference values of the tests | Python with OpenQuake, internet the first time |
| `npm run data` | downloads the catalogue, station records, felt reports and building data again | internet |
| `npm run docs` | draws the figures and builds the paper, supplement, guide and this file | pandoc, TeX Live, Playwright |

The Python packages and their versions are listed in `scripts/requirements.txt` (Python 3.13):

```bash
python3 -m venv venv && . venv/bin/activate && pip install -r scripts/requirements.txt
```

On 29 December 2026 the programs of `npm run models` were run this way from a fresh copy of the repository. They wrote the same files as before, without any difference.

The numbers in the paper come from the data files at commit [`cfe804e`](https://github.com/Kaustubh3124/quakebond-live/tree/cfe804e30f0eb115541fd93d69a8adc0df4df05a). An automatic job adds new earthquakes to `data/catalogue.csv` every week, so a later run of the studies can differ slightly.

## Layout

```
index.html, css/, js/     the app
  js/hazard.js            catalogue, earthquake rates and map, hazard at a site
  js/gmm.js               ground-motion models, tested against OpenQuake
  js/indian.js            twelve more equations for the Himalaya and the north-east
  js/pricing.js           trigger levels, spread, value of a bond over time
  js/etas.js              aftershock model: likelihood, fit, simulation
  js/risk.js              simulated earthquakes and losses, trigger designs
  js/tables.js, figures.js  every table and figure, shared by the app, the paper and the supplement
scripts/                  the studies; each writes a file in data/
docs/src/                 the text of the paper, supplement, guide, build history and this file
docs/decision-log.md      every modelling choice, its evidence, and whether the author has checked it
docs/protocol-indian-records.md  the rules of the second test, written before the comparison
docs/protocol-third-test.md  the rules of a third test, written before its data open
latex/                    the LaTeX sources built from docs/src/, ready for Overleaf (zip)
tests/                    unit tests and browser tests
```

## Limits

- The bonds, the building portfolio and the soils are hypothetical. Do not use the prices for decisions.
- Records near larger Indian earthquakes are few, and the standard hazard model has no fault sources, so it is too low near the Himalayan front.
- The best-tested models are a reference, not the truth: the one for shallow crust predicts too much shaking from small earthquakes. The [paper](https://kaustubh3124.github.io/quakebond-live/paper.html) discusses this in full.

## Use of AI

The project was made with an AI coding assistant, Claude Code (Anthropic), working under the author's direction: it wrote the code, ran the analyses and drafted the texts. [How it was built](https://kaustubh3124.github.io/quakebond-live/journey.html) says who did what and which results of the first version were wrong.

## Data and credits

Earthquakes, station records and felt reports: U.S. Geological Survey (ComCat, ShakeMap). Records of Indian networks: Sharma, Mannu and Bora (2025), [Seismica 4(2)](https://doi.org/10.26443/seismica.v4i2.1620), [data](https://doi.org/10.6084/m9.figshare.29530823). Buildings: Global Earthquake Model Foundation, [CC BY-NC-SA 4.0](data/gem/README.md). Published hazard values: machine-readable files by N. Ackerley for Nath and Thingbaijam (2012). Trace of the Himalayan front: GEM Global Active Faults Database (Styron and Pagani 2020), after HimaTibetMap (Taylor and Yin 2009), CC BY-SA 4.0. Coastlines: Natural Earth. All methods are cited in the paper.
