# A second test of the ground-motion models: the rules, written before the comparison

24 December 2026. The commit that adds this file is older than the commit that adds the results, so anybody can check that the rules came first.

## Why

The first test (paper, section 4.1) says that the formula of Sharma et al. (2009) predicts too much shaking near Himalayan earthquakes, and that Abrahamson, Silva and Kamai (2014) predicts it best among 13 published crustal models. Its central comparison rests on 56 records of 13 earthquakes. In 2025 Sharma, Mannu and Bora published a flat-file of peaks from Indian networks (Seismica 4(2), doi 10.26443/seismica.v4i2.1620; data doi 10.6084/m9.figshare.29530823, version 1, MD5 `a725aeb84ddbc3f9fcbfdeea0b13f036`). Most of these records played no part in the first test, so they can confirm or contradict it.

## What was known when these rules were written

- The results of the first test, in full. The people and the AI assistant who wrote these rules therefore had an expectation: the claim under test is theirs.
- The structure of the flat-file, its earthquakes, stations and peaks, and how its peaks compare with the 41 records that both sets contain.
- **Not known:** how any ground-motion model compares with any record that is new. No such number had been calculated.

## Which records are used

`scripts/indian_records.py` applies these rules and writes `data/indian_records.json`. The file lists 842 records.

| Rule | Records |
|---|---|
| Left out: the older records from COSMOS (1986 to 1999). The first set already holds these records from the USGS. In version 1 of the flat-file their computed peaks belong to other stations, and their coordinates are degrees and minutes read as decimals (evidence below). | 114 |
| Left out: a station code listed at two places 2 to 50 km apart, at the less common place | 10 |
| Left out: two stations of one earthquake at exactly the same place | 4 |
| Left out: the same record listed twice | 11 |
| Left out: the same peak at two places or in two earthquakes | 6 |
| Left out: earthquake not in the USGS catalogue (within two to three minutes and 200 km) | 129 |
| Left out: smaller than M4.5 in the USGS catalogue, the lower limit of the first set | 95 |
| Left out: farther than 400 km, the limit of the first set | 45 |
| Left out: already in the first set (same earthquake, station within 3 km) | 41 |
| Merged: two instruments within 1 km count as one observation | 1 |
| **New records, from 91 earthquakes** | **386** |
| Of these marked doubtful: the peak reported by the network and the peak computed by the authors differ by more than a factor of two. Not used in the main comparison. | 12 |

Evidence on the COSMOS part: within each earthquake the rank correlation between the computed and the reported peaks lies between -0.47 and 0.30, and 50 of 114 pairs differ by more than a factor of two. Read as decimals, the listed coordinates lie a median of 20 km from the nearest USGS station of the same earthquake; read as degrees and minutes, 0.8 km. At the 61 stations that then agree within 3 km, the scatter against the USGS peaks is 0.46 for the reported peaks and 1.02 for the computed ones (natural logarithm).

## How each record is treated

1. **Peak.** The peak that the network reports, used as it is. In the 41 shared records it is 6% lower on average than the geometric mean of both horizontal components in the first set. The authors' own peaks, computed after filtering, are 25% lower. The reported peaks are the cautious choice for the claim under test, because lower peaks would make any over-prediction look worse.
2. **Earthquake.** Epicentre, depth, magnitude and rake from the USGS, as in the first set.
3. **Magnitude.** Body-wave magnitudes become moment magnitudes with the relation used in the rest of the project. **This also changes the first set**, where 14 of 93 earthquakes had been used with their body-wave magnitude, against the project's own rule.
4. **Distance.** From the fault plane where the USGS gives one (one earthquake); otherwise from the epicentre with the average correction for the unknown fault direction (`rjbApprox`, `topOfRupture`). In the first set the distance to the surface projection of the fault from this correction differs from the USGS value by about 1 km or less (median) up to M6.5.
5. **Soil.** Vs30 from USGS ShakeMap grids. **This also changes the first set:** 154 of its 349 records, all beyond 100 km, carried the default of 760 m/s because their stations lie outside the area of the map. They now get the value of the grid (`scripts/station_vs30.py`). The same holds for the felt reports.
6. **Weak shaking.** PESMOS instruments save a record only when they are triggered. As in the first set, their records count only where the best-tested model expects at least 0.005 g on the soil of the station. NCS and Kathmandu instruments are not screened.
7. **Faulting.** The main version of Sharma et al. is applied for reverse faulting to every earthquake, as in the first set. A second version uses its faulting-type term; where the type is unknown (14 of the 20 new earthquakes in the central range) it takes half of the term. The ranking of the 13 models treats an unknown type as reverse faulting.

## The groups

- **First set:** 56 central records of 13 earthquakes.
- **New set:** PESMOS and NCS. 62 central records of 20 earthquakes, before the screen for weak shaking.
- **Kathmandu:** 95 central records of 17 earthquakes, nearly all from the 2015 Gorkha sequence. Eight stations in one deep basin are close to one observation of the soil, so this group is reported on its own and never enters a headline number.

Central means: crustal (depth 50 km or less, outside the peninsula), Mw 5 to 7, within 100 km of the fault.

## The questions

**Primary question.** In the central range of the new set, is the mean of ln(recorded / predicted) for Sharma et al. (2009) below zero? The interval comes from 2,000 samples of whole earthquakes, as in the first test.

- *Confirmed* if the whole 95% interval is below zero.
- *Not confirmed* if it contains zero.
- *Contradicted* if it is above zero.

**Secondary questions.**

1. Does Abrahamson et al. (2014), which was chosen on the first set, also predict the new set better than Sharma et al. (2009)? Measured by the score LLH on crustal records of Mw 5 or more within 300 km, with the spread of each model learned on the first set only. The answer is yes if the 95% interval of the paired difference excludes zero.
2. Where does Abrahamson et al. (2014) rank among the 13 crustal models on the new set, and how similar are the two rankings (Spearman's rank correlation)?
3. How large is the mean residual of the second set of models (Boore et al., 2014, China and Turkey) and of Abrahamson et al. (2014)?

**What happens next.**

- The headline numbers of the paper become those of the first and the new set together, with both shown separately.
- The default model changes only if another crustal model scores better on both sets together **and** the 95% interval of the paired difference excludes zero. The same holds for deep earthquakes and Parker et al. (2022).
- The logic-tree weights are calculated again with the same formula from both sets together.
- If the primary question is *not confirmed* or *contradicted*, the abstract and the conclusions say so.

**Sensitivity runs,** reported whatever they show: (a) the authors' filtered peaks; (b) with the doubtful records; (c) with the epicentral distances, depths and magnitudes of the flat-file; (d) grid Vs30 for every station of the first set; (e) without the screen for weak shaking; (f) with Kathmandu; (g) without the two changes to the first set.

## What this test cannot show

Only one new earthquake in the central range is larger than Mw 5.75 (Sikkim 2011), with one record. The new set therefore tests the models for small earthquakes. Trigger levels of cat bonds depend mostly on larger ones, and for those the evidence remains the first set: 34 records of six earthquakes, plus the felt reports.
