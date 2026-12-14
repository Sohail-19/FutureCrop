# Market price forecasting evaluation

Phase 9.2 evaluated 21 combinations of seven exact market series and 1-, 3-, and 7-calendar-day horizons. The snapshot contained 29,464 canonical observations. The training and evaluation cohorts used the reviewed 2023–2025 Khandelwal data in INR per quintal. The retained legacy week, the OGD daily snapshots with unknown denominators, and 48,076 synthetic legacy rows stayed outside these forecasting cohorts. [Historical source and measurement review](MARKET_DATA.md#phase-91-historical-resolution)

The chronological holdout contained 1,506 targets across the 21 combinations. Target dates can repeat across horizons, so the combined count is a count of scored forecasts. Naive models were selected in 17 combinations. All three selected tree models performed worse than their frozen naive reference on holdout. Seven-day exponential smoothing for Pune (Khadiki) onion was the only selected method to beat the strongest realized naive comparator. Its holdout contained 20 dates, which merits another independent evaluation before a model promotion decision.

## Dataset and experiment design

| Market and crop | Reported variety / grade | Actual observations | Reporting dates | Reporting fraction | Longest gap |
| --- | --- | ---: | --- | ---: | ---: |
| Agra Potato | Desi / FAQ | 904 | 2023-01-02 to 2025-11-04 | 87.1% | 6 days |
| Pune (Pimpri) Onion | Local / FAQ | 655 | 2023-01-07 to 2025-01-26 | 87.2% | 8 days |
| Samsabad Potato | Potato / FAQ | 858 | 2023-01-05 to 2025-11-05 | 82.8% | 10 days |
| Pune (Khadiki) Onion | Local / FAQ | 632 | 2023-01-01 to 2025-01-24 | 83.7% | 5 days |
| Pune (Pimpri) Tomato | Local / FAQ | 710 | 2023-01-01 to 2025-01-26 | 93.8% | 3 days |
| Junnar (Narayangaon) Tomato | Local / FAQ | 598 | 2023-01-01 to 2025-01-25 | 79.1% | 6 days |
| Kanpur (Grain) Potato | Desi / FAQ | 835 | 2023-01-02 to 2025-11-04 | 80.4% | 5 days |

The Phase 9.1 60/20/20 calendar boundaries and fixed non-overlapping validation and test origins were reused for each horizon. The earlier half of the validation origins was used for tuning. Its later half was reserved for interval calibration. A calibration origin must be strictly later than the last tuning target. Origins on that boundary were excluded while keeping the original fit cutoff. Expanding fits were refreshed every five tuning origins and used only labels dated strictly before the first origin of the block. All candidates for a series and horizon used the same tuning targets. Final fits used the original training data and the matured early-validation labels before the first calibration origin. Test labels were excluded from all fits, preprocessing, selection, and calibration.

The lowest tuning MAE defined the competitive set. Among candidates within 2% of that minimum, selection favored the simplest model family. Ties within a family favored lower tuning MAE. The comparator was the naive baseline with the lowest tuning MAE. The runner wrote all 21 selected configurations, fitted artifacts, artifact hashes, and calibration parameters before scoring the holdout. It evaluated the selected model and all frozen naive comparators on each holdout. Later test reports can be used as features at later origins if they predate those origins. The historical source records observation dates without verified publication or revision timestamps, so this is a retrospective evaluation.

Tree models use direct, separately fitted predictions for each calendar horizon. They reuse calendar lags, previous-report lags, prior rolling mean, median and standard deviation, report counts and ages, price changes, weekday, month, and calendar quarter. The duplicate first report lag was dropped because the last-observed feature already carries it. Random Forest and Gradient Boosting use a training-only median imputer with missingness indicators. HistGradientBoosting uses its native missing-value handling. The pilot supplies no compatible arrival history. The models use only prices dated strictly before the origin.

| Candidate | Frozen search |
| --- | --- |
| Last observed | Most recent reported price before the origin |
| Trailing seven-day mean | At least four prior reports inside seven calendar days, with last-observed fallback |
| Seasonal naive | Exact target calendar date a year earlier when available before the origin, with last-observed fallback. Training eligibility requires the seasonal screen and lookup availability on at least half of tuning origins. |
| Simple exponential smoothing | Level only, alpha 0.25 or 0.65. For a gap of g days, the update weight is one minus (one minus alpha) to the power g. Missing days contribute no prices. |
| ARIMA(1,1,0) with drift | Conditional least squares on adjacent observed daily differences. Candidate screen requires at least 260 training reports, 85% training density, and 60 usable adjacent difference pairs. The coefficient is bounded to ±0.98. Recursive steps use the last observed price and advance through each calendar day without realized intermediate prices. |
| Random Forest | 36 trees, depth 4 or 8, leaf size 5 |
| Gradient Boosting | 45 trees, depth 2 or 3, leaf size 6, learning rate 0.07 |
| HistGradientBoosting | 60 iterations, 15 leaves, leaf size 12, learning rate 0.07, early stopping disabled |

The fixed search scored 219 configurations across the 21 cohorts, including nine ARIMA evaluations. Trees used seed 917 and single-threaded fitting. The observed dataset sizes supported this search using the existing offline environment.

## Tuning comparison

The table shows validation MAE in INR per quintal. For families with a grid, the displayed MAE is their best result on the same earlier validation cohort. The final column gives the configuration selected by the simplicity rule.

| Series | Days | Targets | Last | 7-day mean | Seasonal | SES | ARIMA | RF | GB | HistGB | Selected |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Agra Potato | 1 | 98 | 24.64 | 38.85 | 982.45 | 26.93 | — | 35.81 | 35.48 | 30.45 | Last observed |
| Agra Potato | 3 | 34 | 37.94 | 49.93 | 989.85 | 39.16 | — | 60.87 | 58.47 | 50.13 | Last observed |
| Agra Potato | 7 | 14 | 62.86 | 65.14 | 1,102.86 | 64.31 | — | 90.78 | 67.42 | 78.04 | Last observed |
| Pune (Pimpri) Onion | 1 | 67 | 235.07 | 193.53 | 830.60 | 197.99 | — | 196.47 | 199.54 | 199.18 | 7-day mean |
| Pune (Pimpri) Onion | 3 | 23 | 221.74 | 201.25 | 769.57 | 187.40 | — | 206.60 | 182.27 | 181.85 | GB depth 2 |
| Pune (Pimpri) Onion | 7 | 10 | 335.00 | 356.08 | 950.00 | 348.72 | — | 405.76 | 407.92 | 369.68 | Last observed |
| Samsabad Potato | 1 | 73 | 10.96 | 22.19 | 828.77 | 13.39 | 15.18 | 41.87 | 43.96 | 41.14 | Last observed |
| Samsabad Potato | 3 | 27 | 22.22 | 30.48 | 822.22 | 24.55 | 29.43 | 77.88 | 72.10 | 67.74 | Last observed |
| Samsabad Potato | 7 | 13 | 38.46 | 42.42 | 876.92 | 39.43 | 49.45 | 110.44 | 97.74 | 109.54 | Last observed |
| Pune (Khadiki) Onion | 1 | 52 | 83.65 | 70.74 | 463.46 | 71.56 | 81.99 | 80.97 | 79.06 | 79.51 | 7-day mean |
| Pune (Khadiki) Onion | 3 | 21 | 90.48 | 73.00 | 438.10 | 74.16 | 88.63 | 89.35 | 90.00 | 97.54 | 7-day mean |
| Pune (Khadiki) Onion | 7 | 10 | 115.00 | 103.25 | 345.00 | 99.77 | 125.76 | 136.19 | 137.22 | 177.91 | SES 0.65 |
| Pune (Pimpri) Tomato | 1 | 68 | 129.41 | 158.23 | 280.15 | 130.14 | 130.07 | 124.99 | 128.44 | 128.58 | RF depth 8 |
| Pune (Pimpri) Tomato | 3 | 24 | 164.58 | 184.89 | 266.67 | 167.51 | 172.18 | 172.80 | 172.25 | 185.06 | Last observed |
| Pune (Pimpri) Tomato | 7 | 10 | 205.00 | 223.42 | 310.00 | 215.14 | 223.04 | 233.82 | 227.85 | 327.79 | Last observed |
| Junnar (Narayangaon) Tomato | 1 | 47 | 159.57 | 173.67 | 465.96 | 160.87 | — | 179.90 | 172.85 | 191.57 | Last observed |
| Junnar (Narayangaon) Tomato | 3 | 20 | 210.00 | 234.35 | 430.00 | 219.12 | — | 240.45 | 211.50 | 231.06 | Last observed |
| Junnar (Narayangaon) Tomato | 7 | 10 | 250.00 | 291.37 | 465.00 | 267.58 | — | 269.93 | 283.67 | 340.83 | Last observed |
| Kanpur (Grain) Potato | 1 | 81 | 78.77 | 90.66 | 845.12 | 77.31 | — | 72.97 | 73.03 | 73.60 | RF depth 8 |
| Kanpur (Grain) Potato | 3 | 29 | 35.69 | 67.70 | 961.38 | 55.41 | — | 64.72 | 47.85 | 60.55 | Last observed |
| Kanpur (Grain) Potato | 7 | 14 | 61.43 | 85.92 | 982.50 | 64.25 | — | 151.35 | 80.05 | 123.61 | Last observed |

## Frozen held-out results

MAE, RMSE and signed bias are in INR per quintal. Positive bias indicates overprediction. MASE uses the original training period's adjacent-day naive scale. Direction measures agreement relative to the last known price on dates with actual price changes. A flat prediction counts as a miss on those dates. The denominator appears in parentheses. A positive MAE gain favors the selected method against its tuning-selected naive reference.

| Series | Days | Targets | Selected | Reference MAE | MAE | RMSE | MASE | MAPE | Direction | Bias | MAE gain |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Agra Potato | 1 | 191 | Last observed | 17.88 | 17.88 | 25.87 | 0.78 | 1.6% | 0.0% (147) | -1.34 | 0.0% |
| Agra Potato | 3 | 67 | Last observed | 25.97 | 25.97 | 36.32 | 1.13 | 2.4% | 0.0% (57) | -3.58 | 0.0% |
| Agra Potato | 7 | 29 | Last observed | 37.76 | 37.76 | 52.65 | 1.65 | 3.4% | 0.0% (27) | -12.59 | 0.0% |
| Pune (Pimpri) Onion | 1 | 140 | 7-day mean | 511.45 | 511.45 | 638.49 | 2.67 | 16.5% | 62.4% (125) | 54.30 | 0.0% |
| Pune (Pimpri) Onion | 3 | 49 | GB depth 2 | 559.83 | 911.04 | 1,183.01 | 4.76 | 24.9% | 50.0% (46) | -645.04 | -62.7% |
| Pune (Pimpri) Onion | 7 | 21 | Last observed | 805.24 | 805.24 | 1,100.05 | 4.21 | 26.7% | 0.0% (19) | 62.38 | 0.0% |
| Samsabad Potato | 1 | 127 | Last observed | 25.20 | 25.20 | 53.61 | 1.27 | 3.0% | 0.0% (32) | -3.94 | 0.0% |
| Samsabad Potato | 3 | 54 | Last observed | 34.26 | 34.26 | 64.19 | 1.72 | 4.1% | 0.0% (17) | -4.63 | 0.0% |
| Samsabad Potato | 7 | 27 | Last observed | 50.00 | 50.00 | 79.93 | 2.51 | 5.5% | 0.0% (12) | -16.67 | 0.0% |
| Pune (Khadiki) Onion | 1 | 118 | 7-day mean | 253.32 | 253.32 | 345.29 | 1.80 | 9.6% | 60.6% (109) | 17.56 | 0.0% |
| Pune (Khadiki) Onion | 3 | 44 | 7-day mean | 299.33 | 299.33 | 384.26 | 2.13 | 11.6% | 64.1% (39) | 31.67 | 0.0% |
| Pune (Khadiki) Onion | 7 | 20 | SES 0.65 | 298.51 | 255.84 | 332.60 | 1.82 | 9.7% | 60.0% (20) | -0.31 | 14.3% |
| Pune (Pimpri) Tomato | 1 | 143 | RF depth 8 | 289.86 | 342.91 | 467.42 | 2.06 | 16.6% | 44.7% (114) | -8.46 | -18.3% |
| Pune (Pimpri) Tomato | 3 | 49 | Last observed | 332.65 | 332.65 | 442.40 | 1.99 | 15.6% | 0.0% (39) | 69.39 | 0.0% |
| Pune (Pimpri) Tomato | 7 | 21 | Last observed | 464.29 | 464.29 | 681.82 | 2.78 | 20.9% | 0.0% (18) | -88.10 | 0.0% |
| Junnar (Narayangaon) Tomato | 1 | 107 | Last observed | 275.70 | 275.70 | 516.10 | 1.67 | 12.4% | 0.0% (42) | 4.67 | 0.0% |
| Junnar (Narayangaon) Tomato | 3 | 43 | Last observed | 348.84 | 348.84 | 575.67 | 2.11 | 16.4% | 0.0% (21) | -58.14 | 0.0% |
| Junnar (Narayangaon) Tomato | 7 | 20 | Last observed | 537.50 | 537.50 | 788.59 | 3.26 | 25.3% | 0.0% (12) | -137.50 | 0.0% |
| Kanpur (Grain) Potato | 1 | 151 | RF depth 8 | 32.19 | 52.32 | 77.05 | 2.84 | 4.7% | 51.6% (128) | 23.08 | -62.5% |
| Kanpur (Grain) Potato | 3 | 57 | Last observed | 40.96 | 40.96 | 69.41 | 2.23 | 3.7% | 0.0% (53) | 1.84 | 0.0% |
| Kanpur (Grain) Potato | 7 | 28 | Last observed | 52.32 | 52.32 | 64.79 | 2.85 | 4.7% | 0.0% (28) | 4.82 | 0.0% |

For Pune (Khadiki) onion at seven days, smoothing achieved ₹255.84 MAE per quintal, compared with ₹298.51 for the frozen trailing-mean reference and ₹277.50 for the strongest realized naive comparator. In the three tree selections, holdout MAE deteriorated by 18.3% to 62.7% relative to their respective frozen naive references. Several other naive choices lost to another naive variant in hindsight. The run preserved the original choices for audit and leaves naive methods as the primary comparison standard.

Twelve of 21 holdouts had a target-price median more than 20% away from the fitted history's observed median. Five had absolute bias above 5% of that fitted median. Those are descriptive diagnostics and can reflect changes in seasonal mix, reporting or the price environment. Pune (Pimpri) onion at three days had a holdout median 185% above the fitted median, with bias of −₹645.04 per quintal. This comparison does not establish the cause of the shift.

## Preliminary intervals

The experiment used the ceiling rank of 0.8 times one plus the number of calibration scores, drawn from absolute residuals in the later chronological validation block. It centered each band on the frozen model's prediction and applied a zero floor to its lower bound. Each eligible cohort required at least 20 tuning, 30 calibration and 30 test origins. Chronological market residuals can be dependent and subject to distribution drift, so the nominal 80% level is a benchmark for empirical evaluation. [Conformal prediction beyond exchangeability](https://arxiv.org/abs/2202.13415)

| Series | Horizon | Calibration | Test | Observed coverage | Mean width, INR/quintal |
| --- | ---: | ---: | ---: | ---: | ---: |
| Agra Potato | 1 days | 98 | 191 | 90.1% | 80.00 |
| Agra Potato | 3 days | 33 | 67 | 97.0% | 160.00 |
| Pune (Pimpri) Onion | 1 days | 66 | 140 | 55.7% | 1,028.57 |
| Samsabad Potato | 1 days | 73 | 127 | 74.8% | 0.00 |
| Pune (Khadiki) Onion | 1 days | 53 | 118 | 57.6% | 400.00 |
| Pune (Pimpri) Tomato | 1 days | 67 | 143 | 93.7% | 1,901.71 |
| Junnar (Narayangaon) Tomato | 1 days | 46 | 107 | 87.9% | 1,000.00 |
| Kanpur (Grain) Potato | 1 days | 81 | 151 | 86.1% | 249.49 |

Thirteen combinations had inadequate cohort sizes and received no band. Three of the eight tested bands covered under 80% of holdout outcomes. Samsabad's one-day residual quantile was zero, giving a degenerate band with 74.8% coverage. Pune onion undercoverage and the wide tomato band warrant further calibration and testing. All bands remain preliminary research outputs.

The strict tuning-to-calibration boundary excluded 18 origins across the 21 experiments. The boundary correction preserved all selected configurations, all 21 fitted artifact checksums, and all 1,506 held-out point predictions.

## Seasonal evidence

The seasonal-data screen enables descriptive analysis for all seven series. Monthly and calendar-quarter distributions use observed prices only and record report counts, calendar coverage, quartiles, medians, and ranges. Matched-month comparisons require at least three reports and 50% reporting in every month of a comparison year. They compare each month with its own year's median of monthly medians. Calendar quarters are descriptive bins. The 2025 series end early or during November, so the displayed annual medians for 2025 are partial-period summaries.

| Series | 2023 median | 2024 median | 2025 partial median | Comparable years | Months above the year reference in each year | Months below |
| --- | ---: | ---: | ---: | --- | --- | --- |
| Agra Potato | 820.00 | 1,780.00 | 1,100.00 | 2023, 2024 | Jul, Aug, Sep, Oct | Jan, Feb, Mar, Apr |
| Pune (Pimpri) Onion | 1,200.00 | 2,525.00 | 2,050.00 | — | — | — |
| Samsabad Potato | 800.00 | 1,400.00 | 800.00 | 2023, 2024 | Jul, Aug, Sep, Oct | Mar |
| Pune (Khadiki) Onion | 1,200.00 | 2,000.00 | 1,950.00 | 2023, 2024 | Aug, Sep, Oct, Nov, Dec | Feb, Mar, Apr, May, Jun |
| Pune (Pimpri) Tomato | 1,000.00 | 1,900.00 | 1,250.00 | 2023, 2024 | Jun, Jul, Nov | Sep |
| Junnar (Narayangaon) Tomato | 1,000.00 | 2,000.00 | 1,000.00 | 2023, 2024 | Jun, Jul | Jan, Apr, May |
| Kanpur (Grain) Potato | 935.00 | 1,845.00 | 1,130.00 | 2023, 2024 | Jul, Aug, Sep, Oct | Jan, Feb, Mar, Apr |

Agra, Samsabad and Kanpur potatoes all had higher relative values in July through October in their matched years. Both tomato series were above their year reference in June and July. These are two-year descriptive comparisons. Pune (Pimpri) onion lacked two comparable years under the matched-month coverage rule, and no series has a statistically established recurring pattern in this evaluation.

## Reproduction and artifact review

Run the offline study from `backend/` using the reviewed local snapshot and its Phase 9.1 assessment. The commands use the existing locked runtime for scikit-learn and prepare the figure renderer separately in a disposable offline environment.

```sh
uv sync --locked --group crop-data
uv run --locked --offline --no-sync python -m offline.market_forecasting.train \
  --snapshot offline/market_store/15fff95b8cfa7d397655fa46ad041f86dd3a42beefd177ba4e2130add7662569.sqlite3 \
  --assessment offline/market_store/forecast_datasets/assessment-15fff95b8cfa7d397655fa46ad041f86dd3a42beefd177ba4e2130add7662569.json \
  --as-of 2026-12-14
```

The run contains `selection.json` with the frozen comparisons and artifact contracts, `report.json` with complete held-out metrics and diagnostics, `holdout_predictions.csv` with the actual evaluation rows, `seasonality.json` with monthly and quarterly distributions, and a checksum manifest. It stores 21 selected artifacts. Each includes or is linked to the exact series ID, horizon, input feature order, training dates, dataset checksum, versions, and offline release eligibility. The fitted tree objects are self-generated, and inspection verifies their file bytes without deserializing them. An identical command verifies and reuses the sealed run.

| Selected family | Artifacts | Size per artifact | Final fitting time | Median single-origin inference |
| --- | ---: | --- | --- | --- |
| Last Observed | 14 | 682 B | 0.003–0.004 ms | 0.030–0.033 ms |
| Moving Average | 3 | 719 B | 0.003–0.004 ms | 0.079–0.080 ms |
| Gradient Boosting | 1 | 14,839 B | 25.893 ms | 0.190 ms |
| Exponential Smoothing | 1 | 698 B | 0.004 ms | 0.120 ms |
| Random Forest | 2 | 58,212–83,303 B | 42.720–55.922 ms | 0.805–0.818 ms |

Fitting and inference timings are local single-process measurements. The recorded environment is Python 3.11.17, pandas 2.3.3, NumPy 2.4.6, scikit-learn 1.9.1, SciPy 1.17.1, joblib 1.6.0, and threadpoolctl 3.8.0. Matplotlib 3.11.2 was used only for artifact rendering. The production dependency manifest and lockfile are unchanged.

For a new rendering environment, activate the offline training dependencies, then install the renderer in that disposable environment and generate the seven files from the verified holdout CSV. This step does not fit or score models.

```sh
uv pip install matplotlib==3.11.2
python -m offline.market_forecasting.plots \
  offline/market_store/model_evaluation/29ed2e465dfc9c4da976f97a24480717142a31eadcbc59fef8f4b85be3b2e4d5
```

The run directory, artifacts, and seven actual-versus-predicted plots remain Git-ignored. Open `plots/` and check the horizon, observed points, target-date axis, INR/quintal labels, and the nominal interval legend. Each plot has a checksum in the render manifest.

The full backend and offline suites passed 410 tests. The ordinary backend environment started and served readiness and Market Intelligence status without loading scientific or forecasting packages.

## Release limitations

As of 14 December 2026 IST, the last reports in the evaluated series were 404–689 days old. All 21 combinations remain ineligible for current public forecasts. Release needs fresh comparable observations, publication and revision timing evidence, independent confirmation of baseline-relative performance and interval behavior, operational validation, and owner authorization for the source and artifact. Market Intelligence remains Planned.

## Phase 9.3 registry and release

The registry records each exact series and 1-, 3- or 7-calendar-day horizon, per-series evaluation dataset version, SHA-256 of its observation snapshot, artifact SHA-256, model identity and training dates, latest evaluated observation, held-out MAE/RMSE and naive reference, calibration and drift indicators, source status, approval and current availability. The sealed Phase 9.2 run exports 21 historically evaluated records. It grants zero releases. All 21 current prices and intervals are withheld. The sole strongest-baseline improvement at Pune (Khadiki) onion remains historical. Current registry schema 1 can serve the last observed report or a seven-calendar-day trailing mean using at least four observed reports. Tree and other offline model artifacts are never deserialized by this service.

### Release checks

- Use a verified public snapshot with matching series identity, market and commodity identifiers, source policy, price definition and INR/quintal unit. Require the pinned snapshot digest and a pinned JSON registry containing a review and matching safe inference artifact. The current production source policy is limited to qualifying official Data.gov.in data.
- Confirm original publication and exact-version availability for the previous seven-day input window. Forecast origin is midnight in India. Require each used report's publication and version to predate the origin. An approval signed after midnight is eligible from the next origin, subject to freshness. Maximum age of the most recent report is 3, 4 or 7 calendar days for 1-, 3- or 7-day forecasts, respectively.
- Require fresh independent held-out performance, including at least 20, 15 or 12 observations, respectively. The last held-out target must be within 90 calendar days and MAE must match or improve on the strongest observed naive comparison. Include an explicit source, evaluation, timing and rights review. The historical holdout cannot serve as independent evidence after using it to choose a candidate.
- Approve intervals separately. Require at least 30 chronological calibration observations after tuning and 30 independent test observations after calibration. Nominal coverage is 80% and measured independent coverage must be at least 75%. The calibrated radius and measured interval width must be positive. The implied width cannot exceed the training-period median. Withhold bounds if study or available recent-price medians move more than 20% from the training median, or if fewer than three current input reports support that check. The existing study estimates an absolute-error radius. A released interval applies that verified radius, clips its lower bound at zero and describes empirical uncertainty. Outcomes can fall outside that interval.
- Missing, invalid, stale or unapproved evidence produces an explicit unavailable response. An approved point can remain available while bounds are withheld. A research release never activates by default.

### Seasonal and decision methodology

Seasonal analysis aggregates observed daily modal prices into month medians, quartiles and extrema, with counts relative to calendar days. Matched-year comparison requires at least 730 calendar days, at least 60% overall reporting, the existing whole-series seasonal screen, and at least two years with all twelve months meeting three observations and 50% month coverage. Each matched year uses its twelve monthly medians to calculate its own reference median. A relative high or low requires the same strict direction in every comparable year. The analysis describes reported prices from those years. No recurrence has been validated. [Observed Agra potato example](MARKET_DATA.md#phase-93-recent-data-verification)

Sell Now or Wait calculates current gross as current price × quantity. The wait scenario applies the supplied physical loss percentage to quantity, multiplies the sellable quantity by the forecast price, then deducts storage and incremental transport and handling expenses. Break-even future price is (current gross + additional expenses) ÷ remaining sellable quantity. Net difference subtracts current gross from future proceeds after costs. The same calculation with the lower and upper uncertainty bounds gives downside and upside. Waiting is only potentially preferable when even the lower-bound case is positive. Selling now is preferable under the supplied assumptions when even the upper-bound case is negative. Equality and mixed signs yield `inconclusive`. Point-only evidence also yields `inconclusive`. Entered quotes can support gross and break-even calculations separately. All comparative outcomes depend on the actual market report, released uncertainty, and supplied costs and losses. [Farm storage revenue comparison](https://www.extension.iastate.edu/AGDM/crops/html/a2-33.html)

### Manual refresh

1. From `backend/`, reuse the [official acquisition and build commands](MARKET_DATA.md#phase-83-market-api). Record reporting dates, original publication and revision timestamps with time zones, price measurement, and public-use rights, and reconcile exact series identities. Build a new immutable SQLite version using eligible sources. The public source policy is independent of local acquisition eligibility.
2. In the [locked offline training environment](#reproduction-and-artifact-review), assess each chosen series against the new snapshot. The snippets assume shell variables hold actual local paths, the exact series ID and the evaluation date. For one series, create the trainer's assessment input as follows. For multiple series, collect the corresponding assessment objects into its `series` array and use their shared snapshot ID.

```sh
python -m offline.market_forecasting assess --snapshot "$SNAPSHOT" --series-id "$SERIES_ID" > "$SERIES_ASSESSMENT"
python -c 'import json,sys; r=json.load(open(sys.argv[1])); print(json.dumps({"snapshot":{"dataset_id":r["snapshot_version"]},"series":[r]}))' \
  "$SERIES_ASSESSMENT" > "$ASSESSMENT"
python -m offline.market_forecasting.train --snapshot "$SNAPSHOT" --assessment "$ASSESSMENT" --as-of "$EVALUATION_DATE"
python -m offline.market_forecasting.model_registry export \
  --run "$SEALED_RUN" --snapshot "$SNAPSHOT" --output "$RESEARCH_REGISTRY"
```

3. Freeze candidate choice before evaluating a new chronological holdout beyond previously exposed test outcomes. Review holdout origin-to-target dates, baseline-relative error, interval count/coverage/width, drift, and source timing. The current offline split is based on reporting dates. Establish actual feature and label availability for the independent evaluation from a separate publication and revision evidence record before attesting. Inspect the sealed run without deserializing a fitted artifact. Export verifies recorded checksums and can reproduce an identical registry byte for byte.
4. Keep an approval JSON and its source-evidence record outside Git. Supply `model_id`, a unique `approval_id`, timezone-aware `approved_at`, `snapshot_version`, `snapshot_sha256`, `publication_evidence_sha256`, `independent_evaluation_reviewed: true`, `public_data_and_model_rights_confirmed: true`, explicit `interval_approved`, and `timings`. Each timing row has `date`, `first_published_at`, and `version_published_at`. The evidence record must substantiate these claimed times, the version actually used, and the availability of evaluation inputs. Use the already-reviewed registry as the input when staging additional approvals.

```sh
python -m offline.market_forecasting.model_registry stage-release \
  --registry "$RESEARCH_REGISTRY" --registry-sha256 "$RESEARCH_REGISTRY_SHA256" \
  --snapshot "$PUBLIC_SNAPSHOT" --approval "$APPROVAL_JSON" --output "$REVIEWED_REGISTRY"
```

5. Staging checks the candidate with the production source policy and current forecast/interval eligibility. It writes the result atomically and emits a digest. Deploy versioned files and update the paired registry and snapshot path/digest settings in a single rollout. The optional `--replace` flag atomically replaces a reviewed file in place. Existing app processes retain their loaded registry. Restart with the corresponding pins. A mismatched pair fails closed. Keep private review files and the research snapshot outside the public deployment. Verify the four endpoints and resource use on the target host before exposing any approved prices. [Runtime configuration](CONFIGURATION.md#market-data)
