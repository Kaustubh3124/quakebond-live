# Decision log

Every choice in the model that someone could reasonably have made differently: what was chosen, why, what would change with another choice, and whether the author has checked it.

**How to read the last column.** The choices were proposed by the AI assistant and tested by the programs named here. An empty box means that no person has checked the choice independently yet. The author ticks a box only after repeating the check by hand or with their own code, and writes the date and one line on what they did under [Checks by the author](#checks-by-the-author).

Prices are given as the average long-run spread of the nine bonds, which is 113 basis points (bp) with the choices below. S1 to S8 are sections of the [supplement](https://kaustubh3124.github.io/quakebond-live/supplement.html).

## Earthquake catalogue and rates

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 1 | USGS ComCat, 5–40°N, 60–100°E | Open, updated live, magnitudes of one agency | Other catalogues add old earthquakes; adding 1819, 1833 and 1897 changes the hazard by at most 5% (S3) | ☐ |
| 2 | mb converted with a line fitted to 722 regional earthquakes; Ms with Scordilis (2006) | mb and moment magnitude differ; the fit is regional and orthogonal. Most of its moment magnitudes come from the ISC-GEM catalogue, which converts some of them itself (S1) | 111 bp with the relation of Scordilis, 107 bp with the 93 pairs whose moment magnitude was measured (S4) | ☐ |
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
| 14 | Rupture size from Wells and Coppersmith (1994), dip 45°, four strikes averaged | Fault directions are not modelled | With the usual rupture shapes of the OpenQuake engine and stronger shaking above a dipping fault the 2% levels fall by up to 6% and the 0.5% levels by up to 10% (S3) | ☐ |

## Ground motion

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 15 | Models are compared by how well they predict earthquakes left out of the estimate (Scherbaum et al. 2009) | Rewards the right average and an honest scatter | The winner depends on the rule: Kanno et al. (2006) comes first when every earthquake counts once or only near records count (S2) | ☐ |
| 16 | Shallow earthquakes: Abrahamson, Silva and Kamai (2014) | First of 13 models on both sets of records together, though only eighth on the new set alone | Chiou and Youngs (2014), Boore et al. (2014) and Kanno et al. (2006) are within the uncertainty (S2). With any of the twelve models other than that of Sharma et al. as the truth, a bond set with this one for 2% a year pays in 1.5–2.6% (S4) | ☐ |
| 17 | Deep earthquakes: Parker et al. (2022) | First of 9 models on instruments, by a small margin that is beyond chance | On the nine new records Abrahamson et al. (2016) is better by more than chance. Felt reports do not decide (S2) | ☐ |
| 18 | Peninsula: Atkinson and Adams (2013), made for eastern Canada | Right on average for Bhuj 2001, the only recorded earthquake, and second of 15 models on felt reports | On felt reports within 100 km it predicts 0.6 units too much, and Somerville et al. (2009) from the second set is better by more than chance. That one gives only 70% of the shaking recorded at Bhuj. With it the 2% levels of Ahmedabad and Mumbai would be 36% and 41% lower (S2) | ☐ |
| 19 | No local correction of the models | No correction predicts new earthquakes better than the unchanged model by more than chance | Version 1 used one, and it was wrong close to the source | ☐ |
| 20 | Station records of the Indian accelerographs are used only where the expected shaking is at least 0.005 g | These instruments start only when shaken, so weak shaking is missing from the data | 119 records are left out, 111 of them from the new set (S1). Without this rule the main result is the same (S2) | ☐ |
| 21 | Three complete sets of models in every study: best-tested, second, published Indian | Shows how much depends on this choice | 113, 83 and 137 bp | ☐ |
| 22 | The formula of Sharma et al. (2009) is applied for reverse faulting everywhere | It is the mechanism of the great Himalayan earthquakes and the most common one among the recorded earthquakes whose faulting is known | With half of its faulting term a bond set for 2% a year would pay in 1.3% of years instead of 1.0%, and in 1.7% if the formula is also kept within its range (S4) | ☐ |

## Second set of records

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 39 | New records from the flat-file of Sharma, Mannu and Bora (2025), networks PESMOS and NCS | Published and citable; these records played no part in the first test | The first set alone gives 45% and 75% for the two shallow models, the new set 14% and 43%, both together 25% and 56% (S2) | ☐ |
| 40 | The rules were written and published before the comparison ([protocol](protocol-indian-records.md)) | Nobody can fit the rules to the answer | — | ☐ |
| 41 | The oldest part of the flat-file (COSMOS, 1986–1999) left out | The first set holds these records already, and their computed peaks and coordinates appear to be wrong (S1) | — | ☐ |
| 42 | Kathmandu valley kept apart | Eight stations in one deep basin are close to one observation | With it, 16% and 42% instead of 25% and 56% (S2) | ☐ |
| 43 | The peak that the network reports, not the one computed by the authors | At 41 shared records it is closer to the USGS value, and it is the cautious choice for the claim under test | 22% and 51% with the computed peaks (S2) | ☐ |
| 44 | Distances from a rupture of average size and unknown direction | Only one of the new earthquakes has a published fault plane | 30% and 62% with the distances, depths and magnitudes of the flat-file (S2) | ☐ |
| 45 | Soil at each station from the USGS map where the station list has only a default value | All records are then treated alike | No change with the map for every station; 30% and 69% without any correction for soil; new records from rock stations alone 18% and 51% (S2) | ☐ |
| 46 | The central comparison is the mean over records, with ranges from resampling whole earthquakes | It is simple, and it is the cautious choice for the claim under test | Mixed-effects mean 20% and 51%, mean of the earthquakes 20% and 49% (S2) | ☐ |

## Added in the review of 28 and 29 December 2026

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 47 | Rock constant for the model of Sharma et al. (2009) | **This corrects a mistake.** The engine counts ground of exactly 760 m/s as soil for this model, and we had copied that. The rock value is 15.6% lower | With the soil constant 21% instead of 25% (both sets) and 12% instead of 14% (new set): the claim was slightly too strong. The answers of the protocol do not change (S2) | ☐ |
| 48 | Peak ground acceleration in the same model = its value at 0.04 s | The authors publish no other value for it, and the engine does the same. Earlier versions did not say so | At 0.04 s itself the new records average 20% of the prediction, at 0.3 s 5% (S2) | ☐ |
| 49 | Gupta (2010) for deep earthquakes in the published Indian set | It was made for them. Until 28 December the set used Sharma et al. (2009) there, which was unfair to it | Imphal: the level of the priced bond is 0.22 g instead of 0.08 g; average of the nine bonds 137 instead of 141 bp | ☐ |
| 50 | Twelve more Indian equations tested, taken from the compendium of Douglas (2024) | A reader could ask why only one Himalayan model was judged. Rule: recorded data, up to at least M 6, all numbers printed | Four could be compared with the original paper or its abstract, eight could not (69). Six match the best global model within 100 km, none beyond (S2) | ☐ |
| 51 | The logic tree of the national hazard map as another way to set a bond | A designer would rather use several models than one | Its bonds pay in 1.7% of years instead of 2%, those with one local equation in 0.2–3.3% (S4) | ☐ |
| 52 | Our hazard program checked against the OpenQuake engine with the same sources | Nobody had checked it against a standard program | −5% to +0.4% for equal rupture shapes. Since 30 December the main result is computed there too: bonds set with the published Indian models pay in 0.96% of years in the engine and in 0.98% in our program, and in 1.48% in both with the formula of Sharma et al. within its range (S3) | ☐ |
| 53 | The Himalayan front is a separate case and not part of the main results | It was found last. Changing the main model after seeing the results would mix both | With it, 2% levels near the front are 43% higher, the fair average spread is 144 bp instead of 113, and a bond set without it pays in 2.65% of years instead of 2% (S3) | ☐ |
| 54 | Front: one plane, 10° dip, 100 km wide, M 7.5–9.0, two thirds of the strain measured by GPS | Stevens and Avouac (2015, 2016); the dip is our choice | Up to M 8.6 or with all of the strain: 3.1% and 3.0% instead of 2.65% (S3) | ☐ |
| 55 | Damage uncertain by 30% or 60%, station ground by 35%, area of 50 km | Assumed, because no published value could be checked. They test results that looked too good | Triggers lose up to 2 points at 30% and up to 9 at 60%, and the order stays nearly the same (S5) | ☐ |
| 56 | The rules of a [third test](protocol-third-test.md) were published on 29 December, before its data open on 31 December | Iranian records are independent of everything used so far | — | ☐ |
| 57 | A contract on recorded shaking must exclude earthquakes below M 5.5 | The hazard model starts there | If M 5.0–5.5 could trigger it too, a bond set without them would pay in 3.4% of years near the front. Counted on both sides, bonds set with the Indian models pay in 0.65% instead of 0.98% (S3) | ☐ |
| 58 | Felt intensity is computed from the predicted acceleration with the worldwide relation of Caprio et al. (2015) | **This corrects a weak point.** Until 29 December the relation of Worden et al. (2012) for California was used without a test. At 61 places where a record and a felt report lie within 5 km of each other the new one is right on average (0.06 units, range −0.24 to 0.35) and the old one 0.6 units too low | Changed after the first results were known. With the old relation the best-tested model seemed right for small earthquakes on felt reports; with the new one it predicts 0.6 units too much, as on instruments. The published Indian set predicts too much with either (S1) | ☐ |
| 59 | Local equations are judged within 100 km and beyond separately | **This corrects a claim.** The text said that all of them predict worse than the best global model. That is true of all records up to 300 km, but not of those within 100 km | Within 100 km six of the twelve match the best global model. If one of them is right, a bond set with the published Indian models for 2% a year pays in 0.6–1.1%, or in 1.0–2.2% with the formula of Sharma et al. within its range (S2, S4) | ☐ |
| 60 | The published Indian set is shown twice: with the formula of Sharma et al. (2009) at all distances up to 300 km, and only for M 5–7 within 100 km | **This corrects a serious omission.** The authors call the data of this formula adequate for M 5–7 below 100 km. We tested it inside that range but used it beyond, and did not say so | At all distances the bonds pay in 1.0% of years instead of 2%, within the range in 1.5%. On this average of nine cities about half of the error came from use beyond the range. The first version stays the main case because software applies the formula at any distance; which one should lead is a decision for the author and the supervisor (S4) | ☐ |
| 61 | The faulting term of Sharma et al. is halved for shallow earthquakes only | **This corrects a mistake in the program.** The change had also been applied to deep earthquakes, whose formula has no such term | 1.26% of years instead of 1.33% (S4) | ☐ |
| 66 | The main result is given for all nine cities and for the five of choice 65 | In the other four, 2% a year means shaking of 1% of g or less. Nobody would insure that, so the average of nine hides how strong the effect is where a bond makes sense | Five cities: 0.9% of years at all distances and 1.2% within the range. There use beyond the range explains only 28% of the error (S4) | ☐ |
| 67 | A contract on recorded shaking counts earthquakes within 300 km | The hazard model counts no others | If those up to 500 km away could trigger it too, 2% a year would become at most 2.1% in the five cities, but 3.1% in Delhi (S4) | ☐ |

## Added on 30 December 2026: single records checked

Sixteen records, drawn at random, were traced to their sources, and the place of every station was compared with a list of towns.

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 77 | Two stations of the first set stand at their own places: Bhatwari (1991) and Utraula (2015) | **This corrects a mistake in the source.** The U.S. list gives both the coordinates and distances of a neighbour (Barkot, Maharajganj), and our program had therefore merged each with that neighbour. Bhatwari stood above the rupture (Yu et al. 1995; the Indian flat-file gives 30°48′ N, 78°36′ E). The place of Utraula follows from its name | Both choices together: 498 records instead of 496. The central comparison becomes 24.6% instead of 24.7% for the model of Sharma et al. and 56.2% instead of 56.9% for the best-tested model. Above 0.1 g the best-tested model expects 20 records and not 19, and 11 are seen (S1) | ☐ |
| 78 | Where two instruments stand at one place, their mean counts | **This corrects a mistake in the program.** It formed the mean of the larger components but went on with the first instrument's mean of both components | Included in 77. One record of the central range is affected (Kathmandu 2015) | ☐ |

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
| 33 | Two experiments with a wrong model: in the trigger only, and in the trigger and the loss layer | They answer different questions, and version 1 mixed them up | A computed shaking index removes 18% in the first, and adds risk in the second. With the formula of Sharma et al. within its range it removes 30% in the first and still adds risk on average in the second (S5) | ☐ |
| 34 | Settings of the machine-learning triggers chosen once, on data the study does not use | Avoids tuning towards the answer | — | ☐ |
| 35 | The limit of triggers without recordings is estimated by a flexible learned payout | Shows what no circle or computed index can beat by more than about one point | — | ☐ |
| 62 | The learned triggers learn until they stop improving | **This corrects a mistake in the program.** They had been cut off after 400 rounds, too early in quiet cities, above all for the neural network | The network gains about two points on average, the trees nothing (S5) | ☐ |
| 63 | All triggers face the same earthquakes, the same loss layer and the same losses | **This corrects a serious mistake in the program.** The learned triggers ignored earthquakes with less than 0.01 g, and the losses of these were missing from their score. In Delhi, Patna and Mumbai a quarter to a half of the loss years had disappeared | The random forest removes 85% of the variance instead of 87%, and the limit without recordings is 63% instead of 67%. The regression, which had the right losses but never paid for such earthquakes, rises from 83% to 85%. The gain over the shaking map is gone, except in Delhi; choice 64 removes it there too (averages of nine cities) | ☐ |
| 64 | Every earthquake within 300 km counts in the simulation, however weak, and the shaking map is computed for each | **This corrects a mistake in the program.** Earthquakes too weak to do damage had been dropped, and the map was not computed below 0.005 g. In quiet cities such shaking reaches the trigger levels | In Patna the station average falls from 76% to 74%. In Delhi the map rises from 85% to 88%, ahead of every learned trigger. For the average of the five cities of choice 65 no trigger with recordings changes by more than one point (S5) | ☐ |
| 65 | Triggers are compared in Guwahati, Imphal, Gangtok, Dehradun and Srinagar; the supplement lists all nine cities | **This corrects a misleading average.** In Delhi, Patna, Ahmedabad and Mumbai even the 1-in-200-year loss lies below the first value of the damage curves, and about half of the insured loss came from our straight line to zero | Without recordings at most 54% of the variance can be removed, not 63%. With wrong models in the trigger and the layer, triggers with recordings keep 76–83%, not 65–74%. Without any loss below 0.05 g no trigger changes by more than 1.3 points in the five cities (S5) | ☐ |

## Strengthening buildings

| # | Choice | Why | With another choice | Author checked? |
|---|---|---|---|---|
| 36 | 50 years, 8% interest | Usual for public projects; a judgement | 4% and 12% are in S7 | ☐ |
| 37 | US$420,000 for a life saved, 65% of residents at home | Scaled from Viscusi and Masterman (2017); the share at home is assumed | Results are given with and without lives (S7) | ☐ |
| 68 | Damage avoided by strengthening counts from 0.05 g up | The damage curves start there | If damage fell linearly from there to zero, the highest cost that pays for itself would rise by 0.34 points in Imphal and by at most 0.14 elsewhere (S7) | ☐ |
| 38 | Strengthened homes behave like new homes of a higher code level | The only published curves of that kind for the same building type. They are the curves for Turkey, because the file for India holds only the lowest level | Real retrofits may do less | ☐ |
| 69 | Kumar et al. (2017) and (2021): the near-distance term is e^(0.2876 M) and e^(0.4561 M) | **This corrects a mistake.** The compendium prints both without the magnitude, and we had copied it. Found on 29 December in the original paper of 2017 and the abstract of 2021 | Records within 100 km average 63% instead of 58% of the first and 42% instead of 34% of the second. The groups of decision 59 stay; the first now scores better than the best global model on felt reports within 100 km (S2) | ☐ |
| 70 | The trigger of the instruments is also put into the likelihood, as a check of the screen at 0.005 g | A screen cannot repair cases near the trigger level. Kumar et al. (2017) give 0.01 g for the old arrays; the newer network saved much weaker shaking | Recorded shaking within 100 km averages 19–23% of the model of Sharma et al. instead of 25%, and 50–55% of the best-tested model instead of 56%. Kanno et al. (2006) then ties with the best-tested model (S2) | ☐ |
| 71 | The low mark that Selvan and Sinha (2024) give our reference model is reported and explained | **This corrects an omission.** We had cited the study only for the models that it favours | In their selection, rebuilt from public records, 65% of the records come from places where less than 0.005 g is expected. Because of the trigger, even a perfect model would have a mean of +0.65 scatters; we find +0.66. Only the means agree, not the pattern: the weakest records are stronger than the trigger explains (by 0.2–0.5 scatters) and the strongest weaker than predicted (by 1.0) (S2) | ☐ |
| 72 | The model for deep earthquakes is checked in Indo-Burma and in the Hindu Kush separately | Sinha and Selvan (2022) prefer Gupta (2010) for Indo-Burma, most likely on the three earthquakes it was fitted to | Parker et al. come first in both regions, also without the earthquake of 1988. Gupta is sixth to eighth of nine (S2) | ☐ |
| 73 | Zhao et al. (2006) and Kanno et al. (2006) added to the models tested for the peninsula | A study of small earthquakes at Koyna (Sinha et al. 2026) finds them best | The first is second on felt reports, but the shaking at Bhuj was 1.8 and 2.4 times their predictions. The choice stays (S2) | ☐ |
| 74 | Strong records are counted: how many pass 0.05 and 0.1 g within 100 km, and how many does each model expect? | **This closes a gap.** The tests compared averages, but a bond pays at strong shaking. The count was made on 29 December, after the results were known, so it has no fixed rule for India | 32 and 11 seen. The model of Sharma et al. expects 73 and 39, the best-tested model 39 and 20, Kanno et al. (2006) 22 and 12. If the best-tested model were exactly right, as few as 11 would come up in 1.5% of simulations (S2) | ☐ |
| 75 | The same question is asked of Iranian records in the third test | The Indian count is a hint found by looking. New data can test it | The rule was published on 29 December, before the data open. No earlier rule was changed | ☐ |
| 76 | Abrahamson et al. (2014) stays the reference | It still has the best score over all records, and the result about the Indian models does not depend on it | With Kanno et al. (2006) as the truth, or with the reference corrected for its average error, bonds set with the best-tested models attach in about 1.3% of years in the five cities and those set with the Indian ones in about 0.6%. The choice is one for the author and the supervisor | ☐ |

## Tests that failed or are unclear

| Finding | What it means |
|---|---|
| Levels meant to be passed in 5% of years were passed 67 times instead of 113 | The model puts too many earthquakes of M 5.5–6.5 near quiet cities: within 400 km of the quietest third there was one in 25 city-years, and it expects 46. Spreading 1% of the rate evenly instead of 5% closes part of the gap (65 against 104). Do not use the model for such frequent payouts |
| Earthquakes of M ≥ 7.5 have been more frequent since 1900 than the line says (31 against 19) | The rarest events may be underestimated |
| Above the locked Himalayan fault the map expects 0.7 earthquakes of M ≥ 7.5 since 1900, and three happened (chance of this: 3%) | The map is too low for great Himalayan earthquakes. The fault of decision 53 mends this. Whether it becomes the standard model is a decision for the author and the supervisor |
| With the faulting term of its authors, the model of Sharma et al. fits the seven earthquakes from M 5.8 up (87%, range 55–154%) | The case against this model rests on earthquakes below M 5.8. For larger ones there is no proof of an error |
| Instruments recorded about half of what the best-tested shallow model predicts for M 5.0–5.7. Felt reports are 0.6 units lower than it predicts. Eleven of the 13 models have the same error on both | Most models predict too much for small earthquakes here. Converted magnitudes may explain a part (74% with measured ones only, all sizes together). If the records are right, a bond set for 2% a year pays in about 1.45% (S4) |
| Within 100 km 11 records pass 0.1 g on rock, and the best-tested shallow model expects 20 (chance of so few: 1.5%). It expects 39 above 0.05 g, where 32 were seen | It probably expects too much at the levels where bonds pay, so its own trigger levels may be too high. The 11 records come from five earthquakes. The third test asks again |
| The order of the 13 shallow models does not repeat on the new records (rank correlation 0.01) | The records show which model to avoid, not which of the good ones is best |
| Felt reports at 100–400 km are a little stronger than the best-tested shallow model predicts (0.25 units) | Unclear; people who feel nothing often do not report |
| The relation between recorded peaks and felt intensity is known only to about 0.3 units, and only two of its 61 test pairs belong to deep earthquakes | Felt reports cannot fix the level of a model more closely than that, and they say little about deep earthquakes |

## Checks by the author

| Date | Decision | What was done | Result |
|---|---|---|---|
| | | | |
