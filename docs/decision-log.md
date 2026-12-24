# Decision log

Every modelling choice that changes a number, why it was made, and what evidence decided it.
The last column is for the author: tick it only after checking the evidence yourself
(`docs/own-work-kit.md` says how).

| # | Decision | Alternatives considered | Evidence that decided it | Author checked? |
|---|---|---|---|---|
| 1 | Test ground-motion models on **all** ShakeMap records since 1960, not only those since 2000 | Keep the first dataset (86 records, 2001–2026) | The first dataset had 6 records inside the published range of Sharma et al. (2009). The full set has 349 records from 93 earthquakes, including Dharamsala 1986, Uttarkashi 1991 and Chamoli 1999 | ☐ |
| 2 | **Withdraw the version 1 recalibration** of the Indian ground-motion models | Keep it; refit it on the new data | It was fitted to records mostly 100–300 km away. Within 100 km it under-predicts recorded PGA about 3-fold and felt intensity by 1.5 units. It loses to unmodified published models in leave-one-earthquake-out scoring | ☐ |
| 3 | Use unmodified published models for the "tested" set: BSSA14 (shallow), BC Hydro in-slab (deeper than 50 km), Raghukanth & Iyengar 2007 (peninsula) | Regional refits with 1–3 free coefficients | Every refit scored worse on unseen shallow earthquakes than BSSA14 as published | ☐ |
| 4 | Use the China/Turkey attenuation term of BSSA14 | Default (California) term | A free fit gives the regional term at 0.003–0.005, against 0.0029 published for China/Turkey; the two variants tie on cross-validated score, and this one matches felt intensities best | ☐ |
| 5 | Convert all magnitudes to Mw with a regional relation, Mw = 1.024 mb + 0.05 | Leave magnitudes mixed; Scordilis (2006) | 1,328 regional earthquakes with both magnitudes. Mixed magnitudes predicted 0.30 M≥7 mainshocks a year against 0.57 observed since 1900 | ☐ |
| 6 | Fit the magnitude–frequency law to the 1975+ and 1900+ records together (Weichert 1980) | 1975+ only | The 1975 start misses Kangra 1905, Bihar–Nepal 1934 and Assam 1950 | ☐ |
| 7 | Two source layers: shallow (≤ 50 km) and deep (> 50 km) | One layer at 15 km depth | 76 of the 93 M≥5 earthquakes within 150 km of Imphal are deeper than 50 km | ☐ |
| 8 | HAZUS fragility curves for reinforced-concrete frames, by code era and height | The version 1 curves, which had no published source | A referee must be able to look the numbers up | ☐ |
