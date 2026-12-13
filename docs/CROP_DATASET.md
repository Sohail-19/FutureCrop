# Crop recommendation dataset and feature contract

## Selection and provenance

FutureCrop uses Atharva Ingle's **Crop Recommendation Dataset v1** as a local educational benchmark for validating preprocessing and split reproducibility. Its seven fields fit the legacy input interface. A production training dataset remains unselected. The Kaggle uploader describes an augmentation of rainfall, climate, and fertilizer datasets for India. The underlying sources, sampling and measurement protocols, augmentation method, and basis for assigning crop labels could not be verified. Individual rows cannot be classified as measured or simulated. Kaggle's version date of 19 December 2020 is the upload date. The underlying observation dates are unknown. [Kaggle listing](https://www.kaggle.com/datasets/atharvaingle/crop-recommendation-dataset) · [Kaggle v1 metadata](https://www.kaggle.com/api/v1/datasets/view/atharvaingle/crop-recommendation-dataset)

The retained `backendCrop/Crop_recommendation.csv` has 147,833 bytes. The official v1 download contains a 150,034-byte CSV. Converting its 2,201 CRLF line endings to LF makes the files byte-for-byte identical. Kaggle's version metadata declares **Apache 2.0**, whose redistribution terms apply to material the uploader can license. Upstream data rights and attribution remain unresolved. The publication hold covers both the CSV and derived splits. [Kaggle v1 download](https://www.kaggle.com/api/v1/datasets/download/atharvaingle/crop-recommendation-dataset?datasetVersionNumber=1) · [Apache 2.0 terms](https://www.apache.org/licenses/LICENSE-2.0) · [FutureCrop publication review](publication-review.md)

| Version and digest | SHA-256 |
| --- | --- |
| `ingle-crop-recommendation-v1`, normalized LF and retained copy | `808e1d84a544647f1ab2fdae04f434b1842692d6be09eee18a5c2d43eb78d77c` |
| Kaggle v1 CSV as downloaded, CRLF | `54a5a6e5408668e668667efc50de2fc867c1b875e0431b4f54dd331b0a109a4e` |

## Candidate comparison

| Source | Evidence and coverage | Fit for FutureCrop |
| --- | --- | --- |
| Kaggle v1, Atharva Ingle | 2,200 rows across 22 crops, with seven numerical inputs. Rice has 100 rows. Wheat is absent. Uploader lists Apache 2.0. | Small, exact-version educational benchmark. Limited by unknown lineage, units, and label construction. [Dataset](https://www.kaggle.com/datasets/atharvaingle/crop-recommendation-dataset) |
| FAO and IIASA GAEZ v5 | Reproducible modeled crop suitability and attainable yield by climate, land, water and management scenario. Key outputs reach about 1 km. Rice and wheat are covered. FAO's crop summary tables list CC BY 4.0. Check terms on each input or raster used. | Strongest candidate for regional suitability context and external comparison. Grid outputs and scenario assumptions differ from farm-level soil tests and the benchmark's target. [GAEZ](https://www.fao.org/gaez/en/) · [FAO crop summary catalog](https://data.fao.org/catalog/dataset/crop-summary-gaez) |
| ICAR-NBSS&LUP Bhoomi | Official Indian soil fertility and land suitability layers with S1, S2, S3 and N classes. A row count, standardized export spanning both staples, and layer-specific redistribution terms were unverified. | Promising for region-specific rules or validation. The geoportal layers require a documented version, accessible data and verified terms before adoption. [Bhoomi](https://bhoomigeoportal-nbsslup.in/BHOOMI_StateWise/) |
| Government of India DES | District, year, crop and season records of area and production. Has rice and wheat coverage. Data.gov.in publishes under the Government Open Data License–India framework. | Useful for regional crop presence and calendar context. Area and yield reflect existing farming decisions and cannot serve as optimal-suitability labels. No soil/climate feature contract. [DES resource](https://data.gov.in/resource/district-wise-season-wise-crop-production-statistics-1997) · [Government license](https://data.gov.in/sites/default/files/NDSAP_OpenDataLicense.pdf) |
| Wang and Dong, Zenodo v1 | CC BY 4.0 in the DOI metadata. Global 1 km modeled suitability for 17 crops, including rice and wheat. Present-day raster archive is 3.3 GB, with a separate 7.7 MB training sample archive. Remote-sensing and occurrence data inform the models. | Traceable research comparator. Different predictors and modeled targets require a separate workflow. [Dataset](https://zenodo.org/records/17666722) · [License metadata](https://api.datacite.org/dois/10.5281/zenodo.17666722) · [Methodology](https://doi.org/10.1038/s41597-026-06688-4) |
| AgriNet v1, Mendeley Data | CC BY 4.0. Laboratory soil tests from Bareilly, Uttar Pradesh. The targets are computed fertilizer doses for rice. | Relevant evidence for evaluating future fertilizer workflows. Scope is one crop and one district, and the targets answer a different question. [AgriNet](https://data.mendeley.com/datasets/c7tr9j78td/1) |

## Local audit

- **2,200 rows, seven predictors, one target and 22 classes.** Each class has exactly 100 rows, stored in consecutive class blocks. The balance and order are properties of the file and do not describe crop prevalence.
- **Zero missing, invalid, exact duplicate, conflicting-feature or flagged near-duplicate rows** under the checks below. These checks measure internal consistency. The table still has no field IDs, geography, dates, season, cultivar, management practices, or independent suitability observations.
- **Potential shortcuts.** The strongest absolute Pearson feature correlation is P/K at **+0.7362**. All 200 rows with K values of 195 or more are apple or grapes. Within those two classes, humidity ranges also separate the labels. These patterns make apparent performance on an internal split vulnerable to crop-specific source or augmentation patterns. The schema contains no direct target column among the predictors. The missing source records prevent a stronger leakage check across farms, places, or dates.
- **Suspicious or difficult-to-interpret values.** There are 27 zero N values with no documentation of whether zero means a measurement, a reporting floor, or another convention. The extremes of pH and humidity pass numeric checks but lack collection metadata. Many climate and pH values have more decimal places than their measurement methods can substantiate. The pipeline preserves them as recorded.

**Benchmark labels** are apple, banana, blackgram, chickpea, coconut, coffee, cotton, grapes, jute, kidneybeans, lentil, maize, mango, mothbeans, mungbean, muskmelon, orange, papaya, pigeonpeas, pomegranate, rice, and watermelon. Rice covers benchmark classification only. The sample cannot establish rice suitability across Indian farm conditions. There is no wheat class.

## Feature contract

The retrievable source documents Celsius, relative humidity percent, soil pH, and rainfall depth in mm. Observed ranges below are coverage summaries. Acceptance bounds are basic data checks and do not define agronomic suitability. All seven predictors must parse to finite real numbers. The target `label` must be one of the 22 benchmark labels after case, whitespace and hyphen normalization. Missing cells and invalid inputs are counted by column and block preparation. No values are imputed, clipped, or converted between physical units.

| CSV feature | Physical meaning and unit | Validation bound | Observed range |
| --- | --- | --- | --- |
| `N` | Soil nitrogen attribute, described as a ratio. Unit, analyte, extraction method and depth unknown. | ≥ 0 | 0–140 |
| `P` | Soil phosphorus attribute, described as a ratio. Unit, available versus total content, chemical basis and depth unknown. | ≥ 0 | 5–145 |
| `K` | Soil potassium attribute, described as a ratio. Unit, available versus total content, chemical basis and depth unknown. | ≥ 0 | 5–205 |
| `temperature` | Temperature in °C. Aggregation window, measurement height and source unknown. | ≥ −273.15 °C | 8.826–43.675 |
| `humidity` | Relative humidity in percent. Aggregation window and source unknown. | 0–100% | 14.258–99.982 |
| `ph` | Soil pH, dimensionless. Depth and laboratory method unknown. | 0–14 | 3.505–9.935 |
| `rainfall` | Rainfall depth in mm. Accumulation period and source unknown. | ≥ 0 mm | 20.211–298.560 |

The old form's kg/ha and annual rainfall labels do not establish training definitions. C5 automatic weather input stays gated until observation periods, variable definitions and units can be matched and disclosed. Current readings and a seven-day forecast cannot establish an unidentified training period. Farm soil-test values in mg/kg and modeled weather/soil variables cannot substitute for undocumented benchmark soil attributes. Preserve C1–C10. Supply season and geography through separately sourced, versioned rules when supported, and keep suitability, soil health, fertilizer guidance and crop comparisons independent of classifier confidence. [Approved scope](FEATURE_SPEC.md)

## Reproduce and evaluate

Use the retained CSV or download version 1 via the Kaggle link above and extract only `Crop_recommendation.csv` into the Git-ignored `backend/offline/crop_data/` directory. Keep the supplied line endings. From `backend/` use the project Python 3.11 and the locked `crop-data` dependency group, which is separate from FastAPI's runtime dependencies.

```sh
uv sync --locked --group crop-data
uv run --locked --group crop-data python -m offline.crop_dataset ../backendCrop/Crop_recommendation.csv
uv run --locked --group crop-data python -m offline.crop_dataset ../backendCrop/Crop_recommendation.csv --prepare
uv run --locked --group crop-data pytest -q tests offline/tests
```

The audit command prints aggregate checks, including both input hashes and the Pearson matrix. `--prepare` requires the recorded LF hash and writes `backend/offline/crop_data/ingle-crop-recommendation-v1-split1.json` with normalized values, feature order, group IDs and split assignments. The command writes atomically and marks the artifact as local and unapproved for release. Neither command calls a provider, deserializes model artifacts, or trains a model.

The pipeline removes exact normalized duplicates before splitting. Near-duplicate groups join rows with identical N/P/K and absolute differences of at most 0.1 °C, 0.1 humidity percentage points, 0.02 pH and 0.5 mm rain, transitively. These are numerical screening tolerances. Mixed-label groups stop preparation for review. Within each crop, seed 42 deterministically assigns whole groups to roughly 70% training, 15% validation and 15% test. For v1 this produces **1,540 / 330 / 330 rows**, or **70 / 15 / 15 per crop**. The procedure cannot identify source duplicates whose measured values fall outside these tolerances or establish independence between farms, regions and seasons.

If rights permit a later benchmark experiment, compare a majority-class baseline and simple candidate classifiers. Fit scaling, feature selection and resampling only inside training folds. If probabilities are proposed, fit calibration on a dedicated validation set or out-of-fold predictions. Report macro-F1, balanced accuracy, per-crop support and recall, top-three accuracy, and calibration with log loss and reliability plots. Hold the test split for one final internal estimate after selection. Release requires verified feature definitions, region/season/site-aware held-outs, independent field-relevant suitability labels and representative wheat and rice coverage. There are no model metrics in this phase.
