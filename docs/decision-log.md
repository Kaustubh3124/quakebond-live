# Decision log

Every choice in the model that someone could reasonably have made differently: what was chosen, why, what would change with another choice, and whether the author has checked it.

**How to read the last column.** The choices were proposed by the AI assistant and tested by the programs named here. An empty box means that no person has checked the choice independently yet. The author ticks a box only after repeating the check by hand or with their own code, and writes the date and one line on what they did under [Checks by the author](#checks-by-the-author).

Prices are given as the average long-run spread of the nine bonds, which is 113 basis points (bp) with the choices below. S1 to S8 are sections of the [supplement](https://kaustubh3124.github.io/quakebond-live/supplement.html).

## Earthquake catalogue and rates

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 1 | USGS ComCat, 5–40°N, 60–100°E | Open, updated live, magnitudes of one agency | Other catalogues add old earthquakes; adding 1819, 1833 and 1897 changes the hazard by at most 5% (S3) | ☐ |
| 2 | mb converted with a line fitted to 722 regional earthquakes; Ms with Scordilis (2006) | mb and moment magnitude differ; the fit is regional and orthogonal | 111–113 bp with the relation of Scordilis or with fewer regional pairs (S4) | ☐ |
| 3 | Aftershocks removed with the windows of Gardner and Knopoff (1974) | Standard, simple, easy to repeat | 109–114 bp with windows that remove fewer (Uhrhammer) or more (Grünthal) earthquakes (S4) | ☐ |
| 4 | Rates fitted from M 5.5, not from M 5 | A line from M 5 gives only 0.33 earthquakes of M ≥ 7 a year; 0.57 were seen | b would be 1.05 instead of 0.90 (S3) | ☐ |
| 5 | Counting periods: M 5.5 from 1975, 6.0 from 1950, 6.5 from 1925, 7.0 from 1900 | Older small earthquakes are missing from the lists | 107–110 bp from the earthquakes since 1975 or 1990 only; Delhi falls from 31 to 9–10 bp (S4) | ☐ |
| 6 | One b-value for the whole region | Five sub-regions do not differ significantly (statistic 8.97, limit 9.49), though not by much (S3) | 107–117 bp for ± two standard errors (S4) | ☐ |
| 7 | Largest magnitudes 8.6 (Himalaya and other active crust), 7.8 (peninsula), 8.0 (deep) | Past earthquakes plus a margin; a judgement | 111–115 bp (S4) | ☐ |
| 8 | Region counts as active crust north of 26°N, east of 89°E or west of 67.5°E | Separates the Himalaya, Burma and the western mountains from the stable peninsula; a judgement | Changes the formula used for Ahmedabad and Mumbai sources near the border | ☐ |
| 9 | Adaptive map of past earthquakes, not a fixed smoothing distance | Compared in six forecasts of 15 years. It is among the best for M ≥ 6 and right about the total number of earthquakes near cities, though it expects too many near quiet ones | Fixed distances forecast M ≥ 5.5 worse and expect about 20% too many near cities (S3) | ☐ |
| 10 | 5% of the rate spread evenly | Leaves room for earthquakes in quiet places | 111–118 bp (S4) | ☐ |

## Depth and geometry

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 11 | Two layers, split at 50 km | Deep earthquakes shake differently; near Imphal they are half of the total | One layer at 15 km was an error of version 1 | ☐ |
| 12 | Shallow depth from a map of measured depths; listed depths of 10, 15, 20 … and 33 km left out | Those values are often defaults, not measurements | 86–122 bp for 10 or 25 km everywhere: the largest uncertainty of the price (S4) | ☐ |
| 13 | Prices average three depths, ± 12 km around the map (± 20 km for deep earthquakes) | The simulation draws depths in the same range, so price and simulation agree | — | ☐ |
| 14 | Rupture size from Wells and Coppersmith (1994), dip 45°, four strikes averaged | Fault directions are not modelled | Shaking above a dipping fault can be stronger; this is ignored | ☐ |

## Ground motion

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 15 | Models are compared by how well they predict earthquakes left out of the estimate (Scherbaum et al. 2009) | Rewards the right average and an honest scatter | Other scoring rules keep the same two models on top (S2) | ☐ |
| 16 | Shallow earthquakes: Abrahamson, Silva and Kamai (2014) | Ties for first of 13 models on instruments; best for M 5–7 within 100 km | Chiou and Youngs (2014) is equally good overall (S2) | ☐ |
| 17 | Deep earthquakes: Parker et al. (2022) | First of 9 models on instruments | Atkinson and Boore (2003) is within the uncertainty; felt reports prefer Abrahamson et al. (2016) (S2) | ☐ |
| 18 | Peninsula: Atkinson and Adams (2013), made for eastern Canada | Second of 15 models on felt reports, and right on average for Bhuj 2001. The first fails for Bhuj | Rests on one instrumented earthquake (S2) | ☐ |
| 19 | No local correction of the models | No correction predicts new earthquakes better than the unchanged model | Version 1 used one, and it was wrong close to the source | ☐ |
| 20 | Station records of the Indian accelerographs are used only where the expected shaking is at least 0.005 g | These instruments start only when shaken, so weak shaking is missing from the data | 18 records are left out (S1) | ☐ |
| 21 | Three complete sets of models in every study: best-tested, second, published Indian | Shows how much depends on this choice | 113, 83 and 141 bp | ☐ |
| 22 | The formula of Sharma et al. (2009) is applied for reverse faulting everywhere | It is the mechanism of the great Himalayan earthquakes and the most common one among the recorded earthquakes | With half of its faulting term a bond set for 2% a year would pay in 1.4% of years instead of 1.0% (S4) | ☐ |

## Bond and price

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 23 | Index: peak ground acceleration on rock at the city centre, computed from the first published source data | Simple, and the same for every city | Indices from instruments and shaking maps are compared in S5 | ☐ |
| 24 | Attachment at 2% a year, exhaustion at 0.5% | Frequent enough to matter for a sponsor, rare enough for a bond; a judgement | A rarer layer is tested in S5 | ☐ |
| 25 | No trigger below 0.05 g | The damage curves of the buildings start there | 80–143 bp for 0.07 or 0.03 g. It decides the terms of seven of the nine bonds (S4) | ☐ |
| 26 | Spread = 3 × expected loss | Average of new catastrophe bonds in 2025, as reported by Artemis | Scales every price; no effect on the results about triggers | ☐ |
| 27 | The first published index is uncertain by 25% | Magnitudes and locations are revised in the first days; a judgement | 111–115 bp (S4) | ☐ |

## Aftershocks

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 28 | ETAS model fitted to 1975–2015 and tested on 2016–2026 | Tested on years it had not seen; passes the number test, the generic model does not | The generic Reasenberg–Jones values can be chosen in the app (S6) | ☐ |
| 29 | Aftershock sizes follow the same b-value as other earthquakes | Simple | 17.5% of aftershocks reach M 5.5, the price assumes 23.1%: prices fall slightly too much after an earthquake (S6) | ☐ |

## Losses and triggers

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 30 | Building mix and damage curves of the Global Earthquake Model | Published and open; version 1 had curves without a source | Twelve classes cover 64% of the value of Indian homes | ☐ |
| 31 | 150 homes within 10 km, 30% on rock, 45% on stiff and 25% on soft soil | Assumed; no survey was available | Real portfolios differ from city to city | ☐ |
| 32 | Triggers are designed on one simulated history of 20,000 years and scored on another | Nobody should mark their own exam | — | ☐ |
| 33 | Two experiments with a wrong model: in the trigger only, and in the trigger and the loss layer | They answer different questions, and version 1 mixed them up | A computed index removes 20% in the first, and adds risk in the second (S5) | ☐ |
| 34 | Settings of the machine-learning triggers chosen once, on data the study does not use | Avoids tuning towards the answer | — | ☐ |
| 35 | The limit of triggers without recordings is estimated by a flexible learned payout | Shows what no circle or computed index can beat | — | ☐ |

## Strengthening buildings

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 36 | 50 years, 8% interest | Usual for public projects; a judgement | 4% and 12% are in S7 | ☐ |
| 37 | US$420,000 for a life saved, 65% of residents at home | Scaled from Viscusi and Masterman (2017); the share at home is assumed | Results are given with and without lives (S7) | ☐ |
| 38 | Strengthened homes behave like new homes of a higher code level | The only published curves of that kind for the same building type | Real retrofits may do less | ☐ |

## Tests that failed or are unclear

| Finding | What it means |
|---|---|
| Levels meant to be passed in 5% of years were passed 67 times instead of 113 | The model puts too many earthquakes of M 5.5–6.5 near quiet cities: within 400 km of the quietest third there was one in 25 city-years, and it expects 46. Spreading 1% of the rate evenly instead of 5% closes part of the gap (65 against 104). Do not use the model for such frequent payouts |
| Earthquakes of M ≥ 7.5 have been more frequent since 1900 than the line says (31 against 19) | The rarest events may be underestimated |
| Felt reports beyond 100 km are stronger than every model predicts | Unclear; people who feel nothing often do not report |

## Checks by the author

| Date | Decision | What was done | Result |
|---|---|---|---|
| | | | |
