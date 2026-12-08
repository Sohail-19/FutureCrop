# FutureCrop feature specification

This document defines the approved product scope of **64 module-specific features** and **11 shared platform requirements**. Acceptance criteria are minimum implementation checks, with domain-specific release gates in the [roadmap](ROADMAP.md).

**Planned** means the target capability has no applicable implementation in the modernization. **Requires migration** means legacy source contains related behavior or UI. Both statuses require implementation and acceptance verification. Neither status establishes that a legacy capability works.

| Module | Approved features |
|---|---:|
| Crop Intelligence | 10 |
| AgriWeather Intelligence | 23 |
| Market Intelligence | 8 |
| AI Farming Assistant | 11 |
| Government Schemes Advisor | 12 |
| **Total** | **64** |

## Module 1 — Crop Intelligence

Help farmers select suitable crops using validated soil, climate, location, and season information.

| ID | Feature | Functional description | Inputs → outputs | Dependencies | Minimum acceptance criteria | Initial status |
|---|---|---|---|---|---|---|
| C1 | Smart Crop Recommendation | Recommend a crop from a supported set using a trusted classifier. | Validated soil and climate measurements → crop and result context. | Phase 6 crop pipeline, P8, P11. | A supported fixture returns a crop from the model's approved class set. Missing, invalid, or unsupported inputs produce a clear unavailable result. | Requires migration |
| C2 | Top 3 Crop Recommendations | Present the leading alternatives in ranked order. | Valid recommendation request → up to three ranked crops. | C1, evaluated ranking; calibration for percentages. | Eligible crops are unique and ordered. Fewer candidates are explained. Percentage confidence appears only after calibration is validated. | Requires migration |
| C3 | Explainable AI (XAI) | Explain the principal inputs influencing a model recommendation. | Trusted inference and feature values → model explanation with feature units. | C1, trusted explanation method and evaluation. | Explanations correspond to the displayed result and distinguish model drivers from agronomic evidence. The UI reports when an explanation is unavailable. | Planned |
| C4 | Crop Suitability Score | Summarize agronomic fit using sourced criteria and known conditions. | Crop, soil, climate, and available context → suitability score, factors, and missing information. | C6–C8, verified crop requirements. | The score is reproducible for the same inputs and rule version. Missing criteria are visible. Classifier probability is labeled separately. | Requires migration |
| C5 | Automatic Weather Input | Offer compatible weather-derived inputs with farmer review. | Selected farm/location and a supported aggregation window → sourced weather fields for confirmation. | W2, W23, approved model feature definitions. | Only compatible units and aggregation windows autofill. The UI shows their source and time window and permits manual input when data is unavailable. | Planned |
| C6 | Season-Based Recommendation | Filter or qualify candidate crops for a relevant growing season. | Season and candidate crops → compatible candidates and reasons. | C1, sourced seasonal rules. | A sourced rule changes the result for an incompatible season. Missing season coverage is explicit. | Planned |
| C7 | Location-Based Recommendation | Apply region-specific rules to crop candidates. | Confirmed location and candidates → locally relevant recommendations and limitations. | W2, C1, verified regional data. | Ambiguous locations require selection. Unsupported locations show the limits of the available advice. | Planned |
| C8 | Soil Health Analysis | Interpret provided soil test measurements using appropriate reference ranges. | Soil test values with units and crop or regional context → findings and missing measurements. | Verified soil references, P11. | Findings cite relevant ranges or sources. Missing readings stay unknown, and the output identifies conditions outside the applicable range. | Requires migration |
| C9 | Fertilizer Advisor | Provide source-backed fertilizer guidance within applicable conditions. | Crop, growth stage, soil test and field context → advice, supporting source, and limitations. | C8, verified agricultural and applicable product-label sources. | Advice is withheld when required inputs or sources are missing. Any recommendation identifies its relevant conditions and source. | Planned |
| C10 | Crop Comparison | Compare candidate crops on the same supported suitability factors. | Selected crops and common farm conditions → side-by-side factors and suitability. | C2, C4, reviewed crop reference data. | Compared crops use the same conditions and units. Missing fields and explanations remain visible for each crop. | Planned |

Verify dataset provenance, licensing, and feature units before training. Rebuild with reproducible scripts and held-out evaluation. Validate calibration before displaying percentages. Use seasonal climate only where the aggregation matches the model's feature definitions. Base location, season, soil, and fertilizer guidance on sourced rules.

## Module 2 — AgriWeather Intelligence

Convert weather information into actionable agricultural decision support.

| ID | Feature | Functional description | Inputs → outputs | Dependencies | Minimum acceptance criteria | Initial status |
|---|---|---|---|---|---|---|
| W1 | Agricultural Weather Dashboard | Show current and forecast conditions relevant to farming. | Confirmed location → current conditions and forecast summaries. | Phase 3 weather adapter, W2–W6, W23. | A supported location shows time, units, and source. Provider failure and partial data have readable states. | Requires migration |
| W2 | GPS and Village-Based Location Search | Resolve a location through consented browser GPS or village search. | Coordinates or village query → selectable location with coordinates and region. | Geocoding adapter, browser permission. | Ambiguous names display distinguishable candidates. Denied GPS leaves manual search usable. | Requires migration |
| W3 | 24–48 Hour Hourly Forecast | Show near-term conditions at hourly resolution. | Selected location and available window → timestamped hourly forecasts. | W2, weather provider, W23. | A fixture displays the requested supported hours in the location's timezone. Any gaps or shorter coverage are labeled. | Requires migration |
| W4 | 7-Day Weather Forecast | Show daily conditions over a seven-day window. | Selected location → seven dated forecast summaries, subject to coverage. | W2, weather provider, W23. | The normal fixture shows seven distinct local dates. Daily units, ranges, and missing days are clear. | Planned |
| W5 | Rainfall Analysis | Summarize rain probability, accumulation, and timing when available. | Hourly and daily rain data → rainfall summaries by window. | W3, W4, W23. | Probability and accumulation are labeled separately. Missing rainfall remains distinct from measured or forecast zero. | Requires migration |
| W6 | Wind Speed and Direction Analysis | Show wind speed, direction, and gusts where available. | Wind series → speed, direction, and gust summaries. | W3, W4, W23. | The display uses correct units and direction conventions. Gusts and sustained wind are distinct. | Requires migration |
| W7 | Soil Moisture and Temperature Estimates | Show gridded soil estimates for supported depths. | Location, forecast period, and depth → soil moisture and temperature estimates. | Weather provider, W2, W23. | Each available estimate shows depth, units, and modeled status. Unavailable variables are explicit. | Planned |
| W8 | Evapotranspiration Data | Display available evapotranspiration and reference ET₀. | Location and supported time window → evapotranspiration values with type and units. | Weather provider, W23. | Reference ET₀ is labeled with its units and time window. It is distinguished from crop-specific water demand. | Planned |
| W9 | Smart Farming Advisory Engine | Evaluate reviewed rules against weather and farm conditions. | Forecast, activity, crop, growth stage, and relevant context → recommendation and evidence. | W3–W8 as needed, reviewed rules. | Versioned rules reproduce fixture outcomes and emit the evidence used. Stale or insufficient inputs prevent unsupported advice. | Planned |
| W10 | Irrigation Advisory | Assess irrigation timing from weather and field context. | Forecast rain, ET₀, crop stage, and available soil information → irrigation timing guidance. | W5, W7–W9, verified irrigation rules. | The reason identifies the key inputs. Missing essential field information limits or withholds the advice. | Planned |
| W11 | Sowing Suitability | Evaluate near-term sowing conditions for a selected crop. | Crop, location, forecast, and relevant soil conditions → suitable or unsuitable windows with reasons. | W3, W5, W7, W9, sourced crop rules. | A fixture crosses a documented rule threshold and changes the result. Unknown conditions remain visible. | Planned |
| W12 | Harvesting Suitability | Evaluate harvest windows for a crop at the relevant stage. | Crop stage, rain, wind, and conditions → harvest windows and constraints. | W3–W6, W9, verified harvest rules. | Rain or wind constraints are traceable to the rule, and unsuitable or unsupported periods are labeled. | Planned |
| W13 | Pesticide Spraying Suitability | Screen weather windows against applicable spray restrictions. | Wind, rain, crop stage, and applicable label limits → weather suitability and reasons. | W5, W6, W9, verified applicable label constraints. | A fixture beyond a relevant wind or rain constraint is flagged. Missing label constraints prevent a suitability recommendation. | Planned |
| W14 | Fertilizer Application Suitability | Screen timing for fertilizer application against weather and applicable rules. | Forecast, soil context, and relevant application constraints → timing guidance and limitations. | W5, W7, W9, verified guidance. | A fixture with high runoff risk is flagged by a sourced rule. Missing inputs or restrictions produce an unavailable or qualified result. | Planned |
| W15 | Farming Activity Time Planner | Present suitable time windows for the selected farming activity. | Activity, date range, location, and relevant advisory context → ordered windows and reasons. | W3, W4, W9–W14 as applicable. | A farmer can compare windows in local time. Conflicting or unavailable conditions remain visible. | Planned |
| W16 | Crop-Specific Weather Advisory | Tailor weather advice to crop and growth stage. | Crop, stage, location, and forecast → applicable advice and source. | W9, W22, reviewed crop-specific rules. | A documented crop or stage difference changes the outcome. Unsupported crops receive a clear coverage message. | Planned |
| W17 | Weather-Based Disease Risk Indicators | Flag weather conditions associated with elevated disease risk. | Crop, stage and relevant forecast values → risk indicators with evidence and limitations. | W9, W22, verified local crop guidance. | The output identifies favorable conditions, source, and validity window. It clearly states that only risk was assessed. | Planned |
| W18 | Extreme Weather Risk Alerts | Flag threshold-based forecast extremes in the dashboard. | Forecast, location, and reviewed thresholds → risk indicator, timing, and source. | W3, W4, W22, W23. | A threshold fixture shows its location and validity window. Forecast indicators and official warnings have distinct labels and attribution. | Planned |
| W19 | Saved Farm Location | Persist and reuse a private farm location for weather. | Authenticated farmer and confirmed location → saved selection and later retrieval. | P1, P3, P9, P10, W2. | The owner can save and reload a location. Other users cannot access it. | Planned |
| W20 | Hindi and English Language Support | Localize weather UI, advisories, and explanations. | Language selection → Hindi or English presentation with consistent units and meaning. | P7, W22, reviewed translations. | Critical weather and advisory states appear in both languages, including stale and unavailable states. | Planned |
| W21 | Mobile-Friendly Dashboard | Make weather tasks usable on mobile screens. | Narrow viewport and touch or keyboard navigation → readable controls, charts, and data alternatives. | P6, P8, W1. | A narrow viewport supports search and forecast reading without horizontal page scrolling. Chart data is readable without the chart. | Requires migration |
| W22 | Explainable Recommendations | Show the evidence and rule behind each advisory decision. | Advisory outcome and rule evidence → plain-language rationale and limitations. | W9, W23, verified sources. | Users can identify the input values, rule trigger, source, and conditions that could change or invalidate the advice. | Planned |
| W23 | Data Freshness and Source Information | Surface provider identity, issue/fetch time, forecast window, units, and freshness. | Provider metadata and current time → attributed freshness state. | Weather adapter, P11. | Fresh, stale, partial, and unavailable fixtures display distinct states. Last known values retain their original timestamps. | Planned |

Open-Meteo is the proposed forecast provider. Legacy weather ML is excluded from the target. Preserve units, timestamps, forecast windows, and provider attribution. Handle ambiguous places and missing readings explicitly. Label gridded soil estimates and reference ET₀. Validate advisory rules using reliable agricultural sources before enabling them.

## Module 3 — Market Intelligence

Help farmers understand agricultural prices and evaluate selling decisions.

| ID | Feature | Functional description | Inputs → outputs | Dependencies | Minimum acceptance criteria | Initial status |
|---|---|---|---|---|---|---|
| M1 | Latest Mandi Prices | Show the latest available verified observations for a selected series. | Commodity, market, variety, and grade → latest price, unit, date, source, and freshness. | Phase 8 market ingestion, P11. | The latest observed row is correct for the selected series. Stale, missing, and unknown metadata are labeled. | Planned |
| M2 | Crop Price Forecasting | Estimate a price at a horizon supported by validated real history. | Selected series and supported horizon → dated forecast and coverage information. | M3, Phase 9 chronological evaluation and baseline. | The forecast has the evaluated horizon and issue date. A series with insufficient or stale data produces no forecast. | Requires migration |
| M3 | Historical Price Analysis | Show historical observations for a comparable market series. | Series and date range → observed chart, data table, and coverage. | Phase 8 market read model, P11. | Returned observations respect the series and date range. Gaps are visible and no synthetic legacy rows appear. | Requires migration |
| M6 | Sell Now or Wait Advisor | Compare selling now and waiting under traceable assumptions. | Current price, supported forecast, intended quantity, storage costs and expected losses → scenario comparison and uncertainty. | M1, M2, M7, M11. | The comparison includes storage costs and losses. It withholds forward guidance when evidence is insufficient and shows the assumptions used. | Planned |
| M7 | Price Forecast Range | Show an uncertainty interval around a supported forecast. | Forecast and evaluated horizon → lower and upper bounds with coverage level. | M2, Phase 9 interval validation. | Bounds are ordered, use the forecast unit and date, and report the evaluated coverage level. Unvalidated intervals stay unavailable. | Planned |
| M11 | Profit & Expense Calculator | Calculate an estimate from farmer-entered quantities, prices, and expenses. | Quantity, unit price, and expense entries → revenue, total expenses, and estimated profit or loss. | Typed numeric validation and consistent currency/units. | A hand-calculated fixture agrees with the displayed estimate. Valid costs and an actual loss are handled correctly. | Planned |
| M14 | Seasonal Price Patterns | Summarize recurring price patterns using comparable observations across seasons. | Series, seasonal grouping, and historical window → seasonal aggregates and observation coverage. | M3, enough real multi-season data. | Aggregates reconcile with the underlying series. Sparse windows show insufficient coverage. | Planned |
| M18 | AI Market Insights | Explain supported historical changes and available forecast signals. | Verified observations and any validated forecast → attributed market summary and limitations. | M1, M3, M2 and M7 when available; grounded generation. | Every material numerical claim matches source data and a time window. Forecasts and observations are labeled distinctly. | Requires migration |

Use real observations from approved sources and exclude synthetic legacy history. Identify commodity, market, variety, grade, units, and observation date. Replace the incompatible legacy models. Enable forecasts only after real historical coverage, horizons, and uncertainty are validated. Include storage costs and losses in selling scenarios and ground AI outputs in approved data.

## Module 4 — AI Farming Assistant

Provide agriculture-focused, contextual, multilingual AI assistance.

| ID | Feature | Functional description | Inputs → outputs | Dependencies | Minimum acceptance criteria | Initial status |
|---|---|---|---|---|---|---|
| A1 | Hindi, English and Hinglish Chatbot | Answer agricultural questions through server-side Gemini. | Authenticated user question and language preference → answer in the requested language. | P1, P10, A2, Gemini backend adapter. | Representative questions in all three languages receive understandable grounded answers. Unsupported questions state the uncertainty. | Planned |
| A2 | RAG-Based Agricultural Knowledge Base | Retrieve relevant passages from a curated agricultural corpus. | User query and optional domain filter → source-backed passages. | Phase 12 curated corpus and retrieval evaluation. | A reviewed query set retrieves relevant evidence. No-evidence queries report that outcome. | Planned |
| A3 | Source Citations | Attach verifiable citations to material claims. | Answer and actual retrieved records or tool results → source citations with relevant dates where available. | A2, P11, typed module evidence. | Displayed citations resolve to approved evidence and support the linked claims. Unsupported citations are absent. | Planned |
| A4 | Conversation Context | Use relevant turns to understand follow-up questions. | Current question and permitted conversation context → context-aware response. | A1, P10. | A follow-up resolves its intended subject. Separate conversations and users remain isolated. | Planned |
| A5 | Chat History | Save and reopen an authenticated user's conversations. | User and conversation selection → private history or empty state. | P1, P9, P10. | The owner can reopen an earlier conversation. Unauthorized reads and writes are denied. | Planned |
| A6 | Weather Module Integration | Incorporate sourced conditions or advisories through internal weather services. | Validated location and requested window → weather facts and timestamps for an answer. | W1, W23, validated service boundary. | A test returns sourced weather evidence. The assistant handles unavailable provider data without inventing conditions. | Planned |
| A7 | Crop Recommendation Integration | Retrieve a supported crop result for a request with adequate inputs. | Confirmed inputs → crop recommendation and available explanation. | C1, C2, C3 where available, validated service boundary. | The assistant requests missing required inputs. Any stated recommendation matches the crop service result. | Planned |
| A8 | Market Intelligence Integration | Use verified market observations and supported insights in chat. | Validated series and date context → market evidence and freshness for the response. | M1, M3, M2 when available, validated service boundary. | Price claims match the selected series and date. The answer identifies stale or insufficient data. | Planned |
| A9 | Government Schemes Integration | Return scheme details and deterministic screening results through internal services. | Scheme or eligibility request and permitted facts → cited details or screening outcome. | G3, G4, G8, G12, validated service boundary. | The response matches authoritative scheme records and the screening result. Potential eligibility carries no approval guarantee. | Planned |
| A10 | Farm Profile Personalization | Use relevant farm profile fields within the authenticated user's scope. | Owner-scoped profile and current request → contextualized response. | P1, P2, P3, P9, P10, provider data-use review. | Permitted context affects the response. Unrelated private fields and other users' data are excluded. Missing profile data permits a generic answer. | Planned |
| A11 | Voice Input and Output | Provide browser speech input and spoken answers where supported. | Consented speech or an answer selected for playback → editable transcript or audio. | A1, Web Speech API, browser permissions. | A supported browser can transcribe or read an answer. Denied permissions and unsupported browsers retain working text input and text output. | Planned |

Use server-side Gemini with curated retrieval, verifiable citations, and validated internal service functions. Minimize private data and review provider data-use terms. Keep text usable without speech. Evaluate lightweight retrieval before adding embeddings or FAISS.

## Module 5 — Government Schemes Advisor

Help farmers discover relevant agricultural government schemes.

| ID | Feature | Functional description | Inputs → outputs | Dependencies | Minimum acceptance criteria | Initial status |
|---|---|---|---|---|---|---|
| G1 | Central Government Schemes Directory | List verified national agricultural schemes. | Approved catalog and optional filters → national scheme results. | Verified central administering agencies, G12. | Listed entries show authority and verification date. An empty result is explicit. | Planned |
| G2 | Selected State Government Schemes | List verified schemes for approved states. | Selected state → applicable state schemes and coverage boundaries. | Verified state agencies, G12. | A supported state shows the correct entries. Unsupported states are identified. | Planned |
| G3 | Personalized Scheme Recommendations | Suggest schemes from relevant farmer or farm information. | Optional profile or manually supplied facts → relevant scheme candidates and reasons. | G1, G2, G4, P10 for stored data. | The same criteria yield consistent results. Missing data leaves an explainable potential match or insufficient-information outcome. | Planned |
| G4 | Rule-Based Eligibility Checker | Evaluate documented criteria with deterministic rules. | Scheme and minimum non-sensitive farmer facts → screening outcome and rule-level reasons. | Versioned rules verified against official criteria. | Fixtures cover eligible, potentially eligible, criteria not met, and insufficient information where supported. Results explain the governing evidence and final approval authority. | Planned |
| G5 | Scheme Details and Benefits | Show sourced scheme purpose, benefits, and applicable conditions. | Selected verified scheme → details, benefits, conditions, and source. | G1 or G2, G12. | Values and conditions match the approved record and are visibly dated. Unknown details remain unknown. | Planned |
| G6 | Required Documents Checklist | List documents officially required for an application without collecting them. | Selected scheme and relevant scenario where documented → checklist. | G5, verified application guidance. | The checklist distinguishes mandatory and conditional items. No upload or credential input is offered. | Planned |
| G7 | Application Guidance | Explain the official steps and the responsible agency. | Selected scheme → ordered steps, authority, and relevant caveats. | G5, G6, G8, official guidance. | Steps match the official process and end at the appropriate official channel. | Planned |
| G8 | Official Application Links | Present current, reviewed official destinations. | Verified scheme record → official application or information link and check date. | Agency verification, G12. | Approved records use an independently confirmed official destination. An unavailable application link is labeled. | Planned |
| G9 | Search and Filters | Find schemes by text query and relevant catalog attributes. | Query, jurisdiction, and supported criteria → filtered results. | G1, G2, catalog indexing. | Combined filters return matching results only. Clearing filters restores the list and no matches are explained. | Planned |
| G10 | Hindi and English Support | Localize the scheme interface and reviewed scheme summaries. | Language preference → Hindi or English UI and scheme guidance. | P7, reviewed translations. | Critical criteria and workflow messages are available in both languages. Official source language is identified where relevant. | Planned |
| G11 | Save Schemes | Save or remove schemes in an owner's private list. | Authenticated user and scheme → saved state and list. | P1, P9, P10, G1 or G2. | A saved scheme persists across sessions, can be removed, and stays isolated by owner. | Planned |
| G12 | Last Verified Date | Show and maintain the date each scheme record was reviewed. | Review metadata → visible date and review state. | Verified catalog and review workflow. | Each listed scheme has an official source and date. Overdue or unverified information is withheld or labeled according to the approved review policy. | Planned |

Start with a curated catalog verified against the administering agencies. Production access to myScheme APIs is unverified. Use deterministic screening where criteria are documented. Final approval belongs to the government authority. The module provides guidance and links. Application submission and collection of sensitive application documents are outside scope.

## Shared platform requirements

These 11 foundational requirements are separate from the 64 module features. Use one standard user type for the farmer-focused application. Legacy Farmer, Customer, and Dealer role distinctions are outside the target.

| ID | Requirement | Functional description | Inputs → outputs | Dependencies | Minimum acceptance criteria | Initial status |
|---|---|---|---|---|---|---|
| P1 | Authentication | Support login, registration, logout, and password reset. | User auth actions → authenticated session, reset flow, or clear error. | Owned Firebase Auth, P10. | In an approved test environment, registration, sign-in, reset, and logout follow the documented flows and failures show safe messages. | Requires migration |
| P2 | Farmer Profile | Store the owner's basic account preferences and profile information. | Authenticated profile edits → owner-scoped farmer profile. | P1, P9, P10. | The owner can view and update allowed fields. A different user cannot read or modify the profile. | Planned |
| P3 | Farm Profile | Store the minimal farm context needed by approved modules. | Authenticated farm details → private farm profile used where authorized. | P1, P9, P10. | Supported fields can be saved and retrieved by the owner. Required consent and input boundaries are enforced. | Planned |
| P4 | Central Dashboard | Offer a single entry point to the five modules. | Visitor or signed-in user → module navigation and access states. | P5, P6, endpoint access decisions. | All five module entries are discoverable and correctly indicate available, private, or pending functionality. | Requires migration |
| P5 | Unified Navigation | Share predictable navigation across module views. | Current route and user actions → navigation with clear active location. | React Router, P6. | Keyboard users can reach primary destinations, and supported deep links and back navigation work. | Requires migration |
| P6 | Responsive UI | Keep core interactions usable on mobile and larger screens. | Viewport and interaction method → usable layout and controls. | Shared frontend UI. | Core flows work at the agreed mobile and desktop widths without clipping controls. Charts have readable alternatives. | Requires migration |
| P7 | Multilingual Interface | Maintain Hindi and English across the agreed interface scope. | Language selection → localized navigation, core UI and states. | i18next, reviewed locale strings. | Shared navigation and core status/error messages work in both languages without losing units or meaning. | Planned |
| P8 | Loading and Error States | Represent loading, empty, failure, and unavailable data across modules. | Request lifecycle or validity state → consistent accessible feedback. | Shared UI and backend error contract. | Each state is distinguishable and accessible. Failed or unavailable requests display no fabricated data. | Requires migration |
| P9 | Data Persistence | Persist approved owner data across sessions. | Authorized reads and writes → durable private records. | Firestore, P1, P10. | Supported records survive sign-out and return. Ownership checks and write validation preserve record boundaries. | Planned |
| P10 | Security and Privacy | Protect secrets, accounts, and private records at their boundaries. | Requests, credentials and records → validated access or sanitized denial. | Shared security configuration, Firebase verification, storage rules. | Missing, invalid, and cross-owner access is denied on protected paths. No private secret or internal trace reaches public output. | Planned |
| P11 | Data Source Transparency | Show source, date, and relevant units or method for data-driven results. | Sourced observation, forecast, rule or catalog record → provenance display. | Provider metadata and curated source records. | Users can identify sources and distinguish observed, forecast, modeled, stale, and unavailable information where applicable. | Planned |

## Out-of-scope features

- Crop Disease Detection.
- Satellite-Based Crop Monitoring.
- Crop Yield Prediction.
- Agricultural Marketplace.
- Crop Rotation Planner.
- Crop Cultivation Guide.
- Crop Calendar.
- Soil Health Card OCR.
- Separate Crop Profitability Estimation.
- Crop Recommendation Export.
- Nearby Mandi Finder.
- Mandi Price Comparison.
- MSP Comparison.
- Transportation Cost Calculator.
- Best Net Selling Price.
- Price Notifications.
- Market Arrival Analysis.
- Crop Watchlist.
- Separate Market Risk Indicator.
- Downloadable Market Reports.
- Advanced Farm Management.
- Automated Government Applications.
- Automatic Scheme Data Synchronization.
- Image-Based AI Diagnosis.
