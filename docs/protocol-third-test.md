# A third test: is the Himalayan formula too high in Iran as well, or only in India? The rules, written before the data are public

29 December 2026. The data for this test are closed until 31 December 2026. This file and the program `scripts/third_test.py` were published before that date, so anybody can check that both came first.

## Why

Two tests say that the formula of Sharma et al. (2009) for the Himalaya and the Zagros predicts more shaking than Indian records show (paper, section 4.1; [rules of the second test](protocol-indian-records.md)). They cannot say why. The formula was fitted to 201 records, and **143 of them came from Iran**, only 58 from the Himalaya. So there are two explanations:

- the formula is too high in both of its regions, for instance because it grows too slowly with magnitude and has hardly any data from small earthquakes, or
- it fits Iran, and shaking in the Indian Himalaya, or the way it was recorded, is different.

Iranian records can separate the two. The Global Earthquake Model (GEM) Foundation has announced version 2027 of its Global Flatfile ([zenodo.org/records/25425903](https://zenodo.org/records/25425903), licence CC BY-SA 4.0) for 31 December 2026. According to its public description it contains the strong-motion databank of Iran of Shokouhirad, Ansari and Ghafory-Ashtiany (2025, Bulletin of Earthquake Engineering 23:1–24), which the authors gave to GEM.

The same file also contains the Indian flat-file of our second test. **For India it is therefore not a new, independent test.**

## What was known when these rules were written

- The results of the first and the second test. In the central range, records average 25% of what the formula predicts for reverse faulting (95% range 16–37%, 117 records of 33 earthquakes), 32% (21–49%) with its term for the type of faulting, and 57% (44–72%) of what Abrahamson et al. (2014) predicts. These are the values after an error was corrected on 29 December 2026: until then the formula had been used with its constant for soil instead of rock, which gave 21% instead of 25%.
- The public description of the file, and the format of its columns from a sample of 52 Chilean records in GEM's toolkit.
- From the abstract of the Iranian databank: 7,196 records of 3,180 earthquakes from 1973 to 2018.
- **Not known:** any single record of the Iranian databank, how many records pass the rules below, and how any model compares with them.

What we expect: the formula fits Iran better than India, because most of its data came from there. It may still be too high for M5 to 5.7.

## Part A: Iran

### Which records are used

Records with `orig_db` = `iran_2024` that have a moment magnitude, a depth, a Joyner–Boore distance, a rupture distance, a Vs30 and a peak ground acceleration (RotD50; if it is missing, the geometric mean of both horizontal components). Then:

1. **Shallow earthquakes in Iran:** depth 50 km or less, epicentre between 24 and 40° N and 44 and 63.5° E.
2. **Independent earthquakes:** from 1 January 2008 on. The formula was published in 2009, and the latest earthquake that its authors mention is of November 2007.
3. **Central range:** Mw 5 to 7, within 100 km (Joyner–Boore), as in the first two tests. For this range the authors call their data adequate.
4. **Weak shaking:** instruments of the Iranian network record only when they are triggered; for an earthquake of 2017 the threshold is reported as 0.01 g. A record counts only where Abrahamson et al. (2014) expects at least 0.01 g on the soil of the station.
5. Records more than a factor of 100 below both models are treated as instrument failures, as before.

Magnitudes, depths, distances and types of faulting are used as GEM gives them.

### How the comparison works

As in the first two tests, each peak is corrected to rock (Vs30 = 760 m/s) with the soil term of Boore et al. (2014), and the result is the mean of ln(recorded / predicted) over the records, with a 95% interval from 2,000 samples of whole earthquakes.

One thing is different. For India the main version applies the formula for reverse faulting everywhere, because the type is unknown for most small earthquakes and reverse faulting is the most common one. In Iran many earthquakes are strike-slip and the type is mostly known. **The main version for Iran therefore uses the formula's own term for the type of faulting** (half of it where the type is unknown). It lowers the predictions for strike-slip earthquakes, so it is the cautious choice for the claim that the formula is too high. Comparisons with India use the same version for both countries.

### The questions

**Primary question.** Is the mean of ln(recorded / predicted) for Sharma et al. (2009) in Iran below zero?

- *Too high in Iran as well*, if the whole interval is below zero.
- *Fits Iran*, if the interval contains zero.
- *Too low in Iran*, if the whole interval is above zero.

**Secondary questions.**

1. Is the mean in Iran different from the mean in India? Asked separately for Mw 5.0–5.7 and Mw 5.8–7.0, because the error of the formula depends on magnitude and the two countries may have different mixtures. Answer: yes, if the 95% interval of the difference excludes zero.
2. Does Abrahamson et al. (2014) predict Iranian earthquakes better than Sharma et al. (2009)? Measured by the score LLH with every earthquake predicted from the others, for Mw 5 or more within 300 km. Answer: yes, if the 95% interval of the paired difference excludes zero.
3. In India the error of Abrahamson et al. (2014) seems to shrink with magnitude: the slope b in ln(recorded / predicted) = a + b (M − 6) is 0.24 in the central range, with a 95% range of −0.05 to 0.77. Is b above zero in Iran? Answer: yes, if its 95% interval is above zero.

**Sensitivity runs,** reported whatever they show: (a) the formula for reverse faulting everywhere; (b) epicentres in the Zagros only, south-west of the line through 36.5° N 45° E, 33.3° N 49° E, 30.9° N 51.5° E, 28.5° N 55.5° E and 27.2° N 57° E; (c) all years, and from 2010 on; (d) stations with a measured Vs30 only; (e) without the screen for weak shaking, and with 0.02 g; (f) Mw 5.0–5.7 and Mw 5.8–7.0 separately; (g) every earthquake counted once. The means of the other eleven crustal models are listed as well, without conclusions.

**A verdict needs at least 10 earthquakes and 50 records** in the main group. With fewer, the numbers are reported without a verdict.

## Part B: the Indian records with GEM's values

GEM revises magnitudes, depths and distances of the Indian records. The central comparison of the second set is repeated with these values, for the same records and peaks. This is a sensitivity run, not a new test.

## Part C: other records from the region

Any shallow record from 5–40° N and 60–100° E, outside the peninsula, that is in neither of our two sets is compared in the same way. The Iranian databank (Part A) and the Indian flat-file (judged under the rules of the second test) do not count here. A record is one of ours if the earthquake has the same date and lies within 100 km, and the station within 3 km. The screen for weak shaking is 0.005 g, as in the first two tests. If the central range then holds at least 5 earthquakes and 15 records, this counts as a new test of the primary question of the second test. With fewer, the numbers are only reported.

## The program was tested before the data came

- On our own two Indian sets it repeats the published numbers of `data/gmpe_test.json`, which another program in another language calculated: 117 records of 33 earthquakes, the same means and scores to three decimals. Anybody can repeat this with `python3 scripts/third_test.py --check`, as soon as the corrected numbers of 29 December are in the repository.
- On an invented file in GEM's format, in which records lie 10% above Abrahamson et al. (2014) on average, it finds 13% (0 to 27%).

## What happens next

- The answer to the primary question goes into the discussion of the paper, whatever it is. It decides one sentence: whether the formula is too high in general, or only in India.
- The headline numbers for India stay those of the first two sets. Iranian records do not enter them.
- The default model does not change because of Iran.
- If Part C counts as a new test, its result is shown next to the first two, and the headline numbers become those of all three sets.
- If the format of the file differs from the sample, the function that reads it is adapted. This and any other change after 31 December 2026 is listed at the end of this file with a date and a reason.

## What this test cannot show

It says nothing new about shaking in the Himalaya. Good agreement in Iran would not make the formula right for India, and bad agreement there would not explain what is special about Indian records.

## Addition of 29 December 2026: does the reference model expect too many strong records?

Everything above is as it was first published on 29 December 2026. This section was added later the same day, two days before the data are public. It asks one more question and changes none of the rules above. Its program is `scripts/third_test_strong.py`; the program of the main test is unchanged.

### Why

A bond pays when shaking passes a level. The first two tests compare averages. A count of our own records above a level showed something that the averages hide (supplement, section S2.8). In the central range 11 of the 117 Indian records pass 0.1 g on rock. Our reference, Abrahamson et al. (2014), expects 18.8. If it were exactly right, a number as low as 11 would come up in 3% of simulations. That is a hint and not a proof, and we found it while looking at the data. It needs records that nobody here has seen.

### Which records, and what is counted

The records of Part A in the central range, with all of its rules (shallow, 2008 or later, Mw 5 to 7, within 100 km, screen at 0.01 g). Each peak is corrected to rock as above. Then we count the records above 0.05 g and above 0.1 g. A model expects, at each record, a certain probability that the shaking passes the level: it follows from its median and its published scatter. The sum of these probabilities is the number it expects.

Stations that stayed silent are not in the file. They did not see such shaking, so with them the model would expect still more records than were seen. The count is therefore cautious for the claim that a model expects too many.

### The question

**Does Abrahamson et al. (2014) expect too many records above 0.1 g in Iran?** The Indian records suggest a direction, so the question is one-sided. In 20,000 simulations the model is taken as exactly right; every earthquake and every record draws its own deviation, with the shares of the scatter that the model gives them.

- *Expects too many*, if fewer than 5% of the simulations give as few records as were seen, or fewer.
- *Expects too few*, if fewer than 5% give as many or more.
- *In line with the records*, otherwise.

A verdict needs at least 10 earthquakes and 50 records in the group, and at least 10 expected records above 0.1 g.

**Reported as well, without a verdict:** the count above 0.05 g; the ratio of seen to expected with its 95% range from resampled earthquakes; the same for Sharma et al. (2009) with and without its term for faulting, for Kanno et al. (2006), and for the reference with the correction found in India, ln(recorded / predicted) = −0.531 + 0.250 (M − 6); all of it also for Mw 5.0–5.7, for Mw 5.8–7.0 and without the screen. In India the corrected reference and Kanno et al. (2006) expect the right number above 0.1 g and too few above 0.05 g.

What we expect: we do not know.

### What happens next

The answer goes into the paper, whatever it is. It decides one sentence: whether the reference expects too many strong records in general, or whether the Indian count may be chance or a feature of the region. The reference model does not change because of it.

### The program was tested before the data came

- On our own two Indian sets it repeats the numbers of `data/gmpe_test.json`, which another program in another language calculated (`python3 scripts/third_test_strong.py --check`).
- On an invented file in GEM's format, whose records follow the reference model, it finds 57 records above 0.1 g where 53.7 are expected, and answers "in line with the records".

## Addition of 30 December 2026: one input was corrected

The data of this test are not public yet. No rule, group, limit or program above has changed.

On 30 December we traced sixteen of our own records to their sources and compared every station with a list of towns. Two stations of the first set stood at the wrong place in the U.S. list, and our program had used the first of two instruments at one place instead of their mean (decisions 77 and 78 in the [decision log](decision-log.md)). Both are corrected in `data/strong_motion.json`, and everything that uses these records was computed again.

For this test one input changes: `data/gmpe_test.json`, from which the second program takes the correction found in India. It is now ln(recorded / predicted) = −0.560 + 0.222 (M − 6), and was −0.531 + 0.250 (M − 6). It is one of the results reported without a verdict. The slope of question 3, for comparison, is now 0.20 (−0.10 to 0.77) in our own two sets, and was 0.24 (−0.05 to 0.77); the question to Iran is the same.

The numbers quoted above were written before. The central range of our two sets now holds 118 records of 33 earthquakes and not 117. They still average 25% of what the formula of Sharma et al. predicts for reverse faulting (95% range 16–37%). Of them 11 pass 0.1 g on rock, as before, and the reference expects 19.8 and not 18.8. As few as 11 would now come up in 1.5% of simulations and not in 3%. Both programs were run again with `--check` and repeat the new numbers of `data/gmpe_test.json`.

## Changes

None.
