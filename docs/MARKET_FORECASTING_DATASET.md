# Market forecasting dataset

Phase 9.1 prepares observed mandi series for offline evaluation. Market Intelligence remains Planned. No model, forecast, interval, seasonal advisory or selling recommendation is served. The runtime API keeps its existing source restrictions.

Phase 9.2 reused these partitions for model comparison. The [market model evaluation](MARKET_MODEL_EVALUATION.md) records the frozen selections, held-out results, and unpublished artifacts.

## Preparation and provenance

Select the exact 64-character series ID from a versioned market snapshot. A series retains marketplace and locality, commodity, variety, grade, currency, denominator and reported price definition. Paddy and rice stay separate. The target is the reported modal wholesale price in INR per quintal for measurements with that definition. The original source rows, prices, source positions and checksums remain in the snapshot. Prepared observations preserve the snapshot's canonical decimal strings. Features use numeric values internally.

The forecasting loader checks SQLite integrity, the snapshot digest, provenance and dates. It uses the already deduplicated canonical rows, leaves conflicting dates out, checks finite positive price triplets and fails on missing provenance or an unexpected source. The legacy loader accepts only the genuine original CSV. The old database and its 48,076 synthetic rows stay outside preparation. The research capture pins both the reviewed original file hashes and the exact excerpt hashes. A changed source or excerpt requires a separate review.

The ignored preparation folder under `backend/offline/market_store/forecast_datasets/` contains:

| Artifact | Contents |
|---|---|
| `observations.csv` | Chronological canonical observations with original gaps and decimal values preserved |
| `features.csv` | Causal predictors by forecast origin, including missing features where evidence is absent |
| `targets.csv` | Observed labels by origin, exact target date, data partition and fixed evaluation-origin selection |
| `manifest.json` | Dataset and recipe versions, snapshot digest, source file hashes, feature configuration, coverage and eligibility, and output checksums |

The dataset version covers the recipe, snapshot content, exact series and feature parameters. Preparing the same horizon twice reuses the prior output after verifying its checksums. Restricted artifacts remain local.

## Features and forecast dates

The origin is the **start of the local reporting date**. A feature can use only records dated strictly before the origin. Historical files do not supply publication or revision timestamps. Backtesting therefore uses the reported date as a proxy for historical availability. Verify publication latency and revision handling before deployment.

- Calendar lags default to 1, 3, 7, 14 and 28 days. Missing reports remain missing at their original dates. Previous-report lags default to the prior one, two and three observed prices, and the age of the most recent report is explicit.
- Trailing 7-, 14- and 28-calendar-day windows calculate means, medians, standard deviations and reporting counts using prior observations. A window requires at least half of its days observed by default. Variability requires at least two reports. The price-change feature uses the last two prior reports.
- Weekday, month and calendar quarter are known at the forecast origin. They provide calendar context without assuming an agronomic season. Optional arrivals use prior-calendar-day lags only when the reviewed source reports finite, nonnegative quantities with one compatible unit. Genuine zero arrivals stay zero. The pilot compilation supplies no arrivals.
- A target exists only when an actual observation was reported on the exact origin plus 1, 3 or 7 calendar days. Preparation keeps missing targets out of the evaluation set. An earlier or later market report cannot replace the exact date. There is no interpolation, zero filling, centered window or weather join.

## Eligibility and chronological evaluation

Local inspection, chartable history, horizon evaluation, seasonal analysis, interval estimation, public prediction and redistribution have separate decisions. The snapshot's Phase 8 multi-year screen remains an inventory check. The Phase 9.1 criteria below apply separately to each horizon. The thresholds are starting requirements for a pilot, with final modeling and release decisions still subject to evidence.

| Horizon | Calendar span | Reporting fraction | Maximum gap | Maximum age of last report at origin | Training pairs | Non-overlapping validation / test origins |
|---|---:|---:|---:|---:|---:|---:|
| 1 day | 270 days | 55% | 30 days | 3 days | 90 | 20 / 20 |
| 3 days | 365 days | 60% | 30 days | 4 days | 120 | 15 / 15 |
| 7 days | 540 days | 65% | 45 days | 7 days | 180 | 12 / 12 |

All horizons require a verified, comparable modal-price definition, resolved reported variety and grade, reviewed local evaluation rights, and no unresolved price conflicts. The local historical chart screen requires at least 30 comparable reports. Seasonal analysis requires at least 730 days, 60% reporting, and at least three reports in each calendar month in two different years. An interval pilot also requires at least 20 earlier validation origins for tuning, 30 later validation origins for calibration, and 30 held-out origins for evaluating achieved coverage and width. Eligible data supports evaluation. Public prediction still requires eligible recent data, documented publication timing, independent model and interval evaluation, operational validation and release approval.

The pipeline reserves the earliest 60% of calendar days for training, the next 20% for validation and the final 20% as held-out test. Both origin and target must lie inside the same partition. It selects evaluation origins deterministically at least one horizon apart so their forecast windows do not overlap. Validation walk-forward evaluation expands with outcomes already available before each origin. Final test folds use earlier training and validation outcomes for fitted transformations. They exclude held-out test labels from fitting. A forecasting method can use earlier reports observed by each test origin as input features. This phase ran baselines on validation only.

Baseline contracts cover the last observed price, the mean of the trailing seven calendar days with at least four actual reports, and the same target calendar date a year earlier when seasonal coverage supports it. Baselines require predictions on the entire predetermined evaluation cohort. The pipeline reports MAE and RMSE in the price unit, MASE against the mean absolute adjacent-day training change if positive, and MAPE only for positive measured prices. Future interval evaluation validates aligned dates and ordered bounds and reports empirical coverage and mean width. Unsupported metrics or baselines remain unavailable.

## Reproduction

From `backend/`, activate the existing locked `crop-data` group for pandas and NumPy. Use a snapshot identified in the [market data findings](MARKET_DATA.md#phase-91-historical-resolution).

```sh
uv sync --locked --group crop-data
uv run --locked --offline --no-sync python -m offline.market_forecasting assess \
  --snapshot "$SNAPSHOT" --series-id "$SERIES_ID"
uv run --locked --offline --no-sync python -m offline.market_forecasting prepare \
  --snapshot "$SNAPSHOT" --series-id "$SERIES_ID" --horizon 1
uv run --locked --offline --no-sync python -m offline.market_forecasting baseline \
  --snapshot "$SNAPSHOT" --series-id "$SERIES_ID" --horizon 1
```

Preparation and baseline commands refuse an ineligible horizon. Use `--calendar-lags`, `--report-lags`, `--rolling-windows`, `--rolling-min-fraction` or `--no-arrivals` to evaluate a different feature configuration. Feature options change the dataset version. The standard automated tests use synthetic infrastructure fixtures.

## Point-in-time readiness

Phase 13.5.3 adds `readiness` to audit an explicit midnight-in-India forecast origin without training. It reuses the established 1-, 3- and 7-day thresholds, validates the snapshot and exact series, and reports calendar coverage, split bounds, origin counts, staleness, and blockers for each horizon. The research cohorts are retrospective and use the complete selected snapshot. They are separate from point-in-time eligibility, which is withheld for current inputs. No forecast or training split is emitted by this command.

```sh
uv run --locked --offline --no-sync python -m offline.market_forecasting readiness \
  --snapshot "$SNAPSHOT" --as-of 2026-12-17 \
  --series-id 0db9659fa9d045f1eb6aa708f32179ae25c4a2c95250c338e85c1ee41692e831
```

The provenance audit uses the earliest successful Data.gov.in capture attached to each surviving canonical observation, by exact raw file and source record. A capture at or after the chosen midnight is unavailable to that origin. Conflicting versions remain quarantined with their source records. Local capture time gives a conservative time at which FutureCrop saw that version. It cannot establish when the exchange first published it or when a revision occurred. A historical file learned about today cannot establish point-in-time availability for earlier origins. The capture-derived times are diagnostic and are never added as feature or label availability timestamps by the existing research commands.

Before an independent release evaluation, obtain version-level source evidence for the exact values or build an explicitly reviewed prospective archive with a point-in-time replay protocol. Train on labels whose selected versions were published strictly before the fit cutoff. Build each origin's features only from values and revisions available before that origin. Freeze an outcome-vintage policy, such as the first verified publication of each target, and apply it to baselines and candidates on the same exact target dates. Keep the occurrence, first publication, version publication, retrieval and first locally observed times distinct. Full history, calibration and freshness thresholds remain in force. [Acquisition and current pilot readiness](MARKET_DATA.md#phase-1353-historical-resolution-and-readiness)
