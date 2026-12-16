# Crop model evaluation

## Scope and reproduction

The classifier estimates labels within the 22-class educational benchmark. **Production eligibility is false.** Wheat, mustard, potato and sugarcane have separate agronomic references and have no classifier class. The data provenance and feature contract remain the release gate. [Crop dataset and feature contract](CROP_DATASET.md)

From `backend/` use the retained CSV or the checksum-equivalent Kaggle v1 file described in the dataset document. Python 3.11.17, pandas 2.3.3, NumPy 2.4.6, scikit-learn 1.9.1, SciPy 1.17.1 and joblib 1.6.0 were verified with the locked offline group.

```sh
uv sync --locked --group crop-data
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 \
  uv run --locked --group crop-data python -m offline.crop_train ../backendCrop/Crop_recommendation.csv
uv run --locked --group crop-data pytest -q tests offline/tests
```

The trainer checks the dataset digest and rebuilds split v1 with seed 42. It uses the existing 1,540/330/330 grouped train, validation and test assignment. Three stratified group folds on training data select each family's hyperparameters by macro F1. The validation set selects the model family by macro F1, then top-3 accuracy, then training CV macro F1. Logistic Regression fits its scaler inside each training fold. Tree models use the same features without scaling. Test metrics are computed after freezing configuration, probability scaling and coverage limits. A repeated run with the same environment reproduced the metrics and byte-identical model, excluding timing from reproducibility comparisons.

The ignored directory `backend/offline/crop_data/` holds the self-generated `crop-benchmark-v1.joblib` and `crop-benchmark-v1-evaluation.json`. The JSON contains the full confusion matrix, model configuration, dataset checksum, feature order, label mapping, script version and source hashes, dependency versions, and release status. The compressed artifact is **688,720 bytes (672.6 KiB)** with SHA-256 `5ef0de28e4eed8d5a3e4198f405277c911f99748fc0031dc2db4f1ec7b414625`. It contains a neighbor index derived from training records and remains excluded. The offline code fits in memory and writes the new artifact directly. FastAPI has no model-loading or prediction integration.

## Model selection

| Family and chosen configuration | CV macro F1 | Validation accuracy | Macro precision | Macro recall | Macro F1 | Weighted F1 | Top-3 | Fit seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Dummy, most frequent | 0.0039 | 0.0455 | 0.0021 | 0.0455 | 0.0040 | 0.0040 | 0.1364 | 0.0007 |
| Logistic Regression, C = 10 | 0.9799 | 0.9848 | 0.9858 | 0.9848 | 0.9848 | 0.9848 | 1.0000 | 0.0214 |
| **Random Forest, 120 trees, unrestricted depth** | **0.9929** | **0.9970** | **0.9972** | **0.9970** | **0.9970** | **0.9970** | **1.0000** | **0.1265** |
| Extra Trees, 120 trees, min leaf size 1 | 0.9909 | 0.9970 | 0.9972 | 0.9970 | 0.9970 | 0.9970 | 1.0000 | 0.1025 |
| Gradient Boosting, 60 stages, depth 2 | 0.9837 | 0.9848 | 0.9863 | 0.9848 | 0.9849 | 0.9849 | 0.9939 | 1.2424 |

Searched C = 1 and 10, Random Forest depths 8 and unrestricted, Extra Trees leaf sizes 1 and 3, and Gradient Boosting depths 2 and 3. Random Forest and Extra Trees tied on validation. Random Forest won the training-CV tiebreak. XGBoost was omitted because these results did not justify another runtime dependency for this experiment. Tied probabilities follow model class order. This explains the dummy baseline's three reported ranks even though its classifier gives positive mass to one class.

The full evaluation took 10.85 s on local macOS arm64 with one model worker. Median single-row prediction latency was 2.96 ms and p95 was 3.81 ms over 100 covered validation records, including feature validation, coverage screening, classification and ranking. These timings describe this local run.

## Frozen held-out test

| Rows | Accuracy | Macro precision | Macro recall | Macro F1 | Weighted F1 | Top-3 accuracy |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 330 | 0.9970 | 0.9972 | 0.9970 | 0.9970 | 0.9970 | 1.0000 |

The classifier matched **329 of 330** held-out labels. The single error was rice classified as jute. The following table gives every nonzero cell of the confusion matrix using the diagonal column and that single off-diagonal entry. Rows are actual labels, and columns are predicted labels. Each class has 15 test rows. Macro recall is also balanced accuracy here. The locked evaluation JSON contains the dense matrix and its label order.

| Crop | Precision | Recall | F1 | Support | Confusion diagonal |
| --- | ---: | ---: | ---: | ---: | ---: |
| apple | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| banana | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| blackgram | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| chickpea | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| coconut | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| coffee | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| cotton | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| grapes | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| jute | 0.9375 | 1.0000 | 0.9677 | 15 | 15 |
| kidneybeans | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| lentil | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| maize | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| mango | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| mothbeans | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| mungbean | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| muskmelon | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| orange | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| papaya | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| pigeonpeas | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| pomegranate | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |
| rice | 1.0000 | 0.9333 | 0.9655 | 15 | 14 |
| watermelon | 1.0000 | 1.0000 | 1.0000 | 15 | 15 |

## Shortcuts, calibration and coverage

| Validation intervention | Accuracy | Macro F1 | Top-3 |
| --- | ---: | ---: | ---: |
| All features | 0.9970 | 0.9970 | 1.0000 |
| Refit without K | 0.9879 | 0.9878 | 1.0000 |
| Refit without N, P or K | 0.9758 | 0.9759 | 0.9970 |
| Refit with K only | 0.3182 | 0.3134 | 0.6667 |

K has a strong dataset shortcut: the 200 rows in the high K band are all apple and grapes. Those two classes share the same K range. Their humidity bands separate within this file. Replacing K with the training median of 32 for the 30 apple/grapes validation rows changed zero top labels, and all 30 remained correct. This is a single-feature diagnostic on modified validation inputs. The other fields retain their original class patterns. The high result without all three nutrients reinforces the possibility of source or augmentation structure. Field metadata and independent test data are needed to check generalization.

A single temperature was fitted using only training out-of-fold probabilities. The validation log loss improved, so temperature **0.30** was frozen. This is the lower edge of the searched range, and it sharpens already strong benchmark probabilities. The same scale applied to the held-out set reduced all three recorded calibration errors. Multiclass Brier uses the sum of squared errors over classes. ECE uses ten equal-width bins of top-label confidence and is sensitive to the small and highly accurate test set.

| Split | Raw log loss | Scaled log loss | Raw Brier | Scaled Brier | Raw ECE | Scaled ECE |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Validation | 0.05056 | 0.00820 | 0.01374 | 0.00482 | 0.04063 | 0.00297 |
| Held-out test | 0.04895 | 0.00545 | 0.01282 | 0.00314 | 0.04149 | 0.00393 |

Input validation rejects malformed or physically invalid values. Screening uses every training marginal range and the fifth-nearest-neighbor distance in the seven features standardized on training rows. The limit of 1.3134 is the training 99th percentile of the leave-one-out distance. Any range or joint coverage flag withholds all ranks. Two of 330 validation rows were withheld by the joint check while inside all marginal ranges. The held-out metrics above describe the classifier on the complete benchmark split. This screen guards numerical coverage. It cannot verify the user's measurement method, geography, climate period or crop suitability.

Actual covered validation examples follow. Probabilities express benchmark label confidence conditional on the 22 classes. Extremely small alternate probabilities provide little support for those alternatives.

| Validation reference label | Model's three ordered labels with probabilities |
| --- | --- |
| Rice | rice 0.99993983, jute 0.00005971, banana 0.00000015 |
| Maize | maize 0.99995721, cotton 0.00003563, jute 0.00000649 |
| Apple | apple 0.99990297, grapes 0.00009688, papaya 0.00000015 |

## Offline SHAP explanations

Use the separate `crop-explain` group from `backend/`. This adds SHAP and its four required packages to local explanation runs only. The script checks the Phase 6.2 digest before deserializing its own byte-matched benchmark artifact. It loads no legacy artifacts. Recreate a missing artifact with the locked training command above on the verified platform. The explainer refuses a different digest. SHAP 0.51.0 was verified on Python 3.11.17, macOS arm64. The lock has a separate SHAP selection for Python 3.12 and later. The SHAP group omits Intel macOS on Python 3.11 because the upstream LLVM/NumPy wheel constraints did not resolve to a compatible setup there.

```sh
uv sync --locked --group crop-explain
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 \
  uv run --locked --group crop-explain python -m offline.crop_shap ../backendCrop/Crop_recommendation.csv
uv run --locked --group crop-explain pytest -q tests offline/tests offline/shap_tests
```

TreeExplainer uses `tree_path_dependent` and `model_output="raw"` against the Random Forest. In this classifier that output is the **uncalibrated class probability**. The report shows signed contributions, input values, and the per-class baseline for all three displayed ranks alongside the separate calibrated benchmark probabilities. Baseline plus all seven terms must reconstruct each forest probability within **1e-6 absolute error**. Explanations are withheld for rows that fail the prediction coverage check. SHAP describes the model's learned associations. The terms provide no evidence of agricultural causation or field suitability. [Official TreeExplainer contract](https://shap.readthedocs.io/en/stable/generated/shap.TreeExplainer.html)

On 330 validation rows, contribution shape was **330 × 7 × 22** and maximum reconstruction error was **8.88e-16**. Global mean absolute SHAP values average across all those rows and all model classes, in probability units.

| Feature | Mean absolute contribution |
| --- | ---: |
| humidity | 0.03231 |
| K | 0.02679 |
| rainfall | 0.02654 |
| N | 0.02571 |
| P | 0.02479 |
| temperature | 0.00952 |
| ph | 0.00501 |

For validation group 1386, the rice forest probability was **0.925**, reconstructed from a **0.04523** baseline and seven signed terms. Rainfall input **287.57669 mm (unknown period)** contributed **+0.24554** to rice and **−0.04823** to the jute alternative. The separately scaled benchmark probabilities were **0.99993983** for rice and **0.00005971** for jute. This observation illustrates class-conditional attribution and cannot set a rainfall requirement.

The measured local run took **16.8 ms** to load the digest-verified artifact and initialize the explainer after imports, **248.6 ms** for the validation batch, and **6.3–8.6 ms** per shown example including coverage and ranking. Five additional packages totaled **138.5 MiB** of installed files excluding bytecode on this arm64 environment, mainly llvmlite. The default FastAPI dependency export excludes SHAP and the offline ML stack. The detailed SHAP output stays in the ignored `backend/offline/crop_data/crop-benchmark-v1-shap.json`.

## Agronomic reference screen

The catalog now runs in the lightweight Crop Intelligence module and remains independent of the offline classifier. It scores source-backed season, planting window, pH, soil type and drainage only when all applicable weighted factors have evidence within the reviewed region. Temperature and water guidance are separate contextual checks. Suitability and classification each retain their own scale. [Scoring rules and API contract](API_CONTRACTS.md#crop-suitability-and-model-eligibility)

| Crop | Reviewed regional scope | Example screening boundary |
| --- | --- | --- |
| Rice | Tamil Nadu | Multiple establishment methods. Soil water retention and crop water guidance remain qualitative. |
| Wheat | Punjab | Rabi guidance, pH 6.5–7.5 and drainage check. |
| Maize | Tamil Nadu | District-specific calendars and drainage check. |
| Mustard | Haryana | Reference October sowing window and drainage check. |
| Potato | Tamil Nadu plains | October–November window, pH 4.8–5.4 and drainage check. |
| Cotton | Tamil Nadu | District and production-system calendars. Soil and water guidance remain qualitative. |
| Sugarcane | Tamil Nadu | Main December–May window, pH 6.5–7.5 and drainage check. |

For example, a Punjab wheat record with measured pH 7.2 and poor drainage matches the pH band and flags drainage. A Haryana mustard or Tamil Nadu plains potato assessment uses the local reference scope. Regional GAEZ ratings and climatic context remain distinct from measured farm inputs. [Catalog and per-crop sources](../backend/app/modules/crop/references.py)

Keep the trained classifier offline. A future release requires traceable and redistributable inputs, compatible measurement units and aggregation periods, a representative wheat and rice label set, and independent farm or region/season holdouts. Only a reviewed artifact should later enter an allowlisted release process. Source-backed agronomic rules can be evaluated separately.

### Independent evaluation design following Phase 13.5.1

The Rajasthan and Mizoram trials have measured outcomes for one crop each and a narrow source and geographic scope. Their report keeps treatment and collection IDs and emits no training or evaluation partition. A rabi-year split within the wheat trial would evaluate a new year at one site. A fallow split within the rice trial would evaluate a nearby plot group in the same locality. Neither supplies independent field-level crop recommendation validation. [Evidence audit and source limitations](CROP_DATASET.md#phase-1351-evidence-acquisition)

1. Before fitting, agree on the target and deployment scope with an agronomist. Acquire compatible **predecision** field and season readings joined to independently reviewed suitable alternatives, or comparative outcomes with a predeclared suitability adjudication rule. Retain records of the alternatives that were evaluated, management and irrigation conditions, cultivar, collection group, and geography. Keep unobserved alternatives unknown. Avoid using crop identity, treatment outcomes, post-harvest variables, or source proxies as prediction inputs.
2. Freeze and hash source manifests, transformation code, group definitions and partition assignments. Group all records from the same field/farm and connected duplicates or near-duplicates before splitting. Reuse the benchmark's group-disjoint approach, while setting new numerical tolerances only from the reviewed source precision and units. When sources reuse field IDs or records, reconcile identity across sources before assigning groups. Set aside spatial and forward-season holdouts, with crop support checked in each split. Prefer an independently collected site or source holdout when each scoped crop has coverage there. If a crop has no independent holdout, withhold performance claims and scope it out of release.
3. Fit preprocessing, baselines, candidate models and any class reweighting on training folds only. Preserve natural prevalence on the held-out partitions. Use separate grouped validation for tuning, calibration and abstention thresholds. Freeze those decisions before the final independent test. Compare with approved simpler baselines and report grouped uncertainty intervals, support counts and slices by crop, region, season and supported management conditions.
4. For a **single independently adjudicated label**, report top-1 accuracy, top-3 recall, confusion counts, per-class precision/recall/F1, macro F1 and balanced accuracy. If several alternatives are adjudicated, define the top-1 acceptable-match rate and the fraction of known acceptable crops retrieved in the first three for each field. Evaluate errors only where labels are known and report the fraction of rankings that lack full adjudication. Reuse log loss, multiclass Brier score and reliability plots/ECE when probabilities have a compatible adjudicated target. Report accuracy and error severity conditional on coverage, alongside abstention rate and unsupported-input detection on held-out regions, units and seasons. Keep classifier confidence separate from agronomic suitability.

Internal benchmark scores remain reproducibility evidence for the educational pipeline. There is still no independent test set to apply these release criteria to, and no production model or SHAP release is authorized by this acquisition.
