"""Local crop references and deterministic scheme screening."""

from ..crop.fertilizer import FertilizerRequest, advise_fertilizer
from ..crop.schemas import AssessmentSite, CropModelStatus, Location, Reading, SuitabilityRequest
from ..crop.soil import SoilHealthRequest, assess_soil
from ..crop.suitability import assess_suitability, catalog
from ..schemes.assessment import EligibilityFacts
from ..schemes.service import AUTHORITY_NOTICE, COVERAGE_NOTE
from .evidence import evidence, fact, localized, sources
from .knowledge_records.terminology import STATES, phrase_present, words


def crop_result(operation, inputs, applied, crops, state, language):
    def label(en, hi):
        return localized(language, en, hi)

    def attributed(result):
        return sources((source.title, source.url) for source in result)

    state_name = STATES[state].split("|", 1)[0].title() if state in STATES else None
    site = AssessmentSite(
        location=Location(state=state_name, source="manual") if state_name else None,
        season=Reading(value=applied.season, source=applied.provenance.get("season") == "farm" and
                       "farm_profile" or "manual") if applied and applied.season else None,
        soil_type=Reading(value=applied.soil_type, source=applied.provenance.get("soil_type") == "farm" and
                          "farm_profile" or "manual") if applied and applied.soil_type else None,
    )
    crop_ids = list(crops) or ([applied.crop] if applied and applied.crop else [])
    if operation == "crop.model_availability":
        model = CropModelStatus()
        return evidence(operation, "blocked", label("Crop ML release status", "फसल मॉडल की रिलीज़ स्थिति"),
                        facts=[fact(label("Production prediction available", "उत्पादन पूर्वानुमान उपलब्ध"),
                                    label("No", "नहीं"))],
                        limitations=[label("Production prediction is blocked by data rights, feature definitions, "
                                           "crop coverage and field validation. Reference-based assessment is available.",
                                           "डेटा अधिकार, माप की परिभाषाएँ, फसल कवरेज और खेत सत्यापन बाकी हैं। "
                                           "संदर्भ-आधारित आकलन उपलब्ध है।")] if not model.prediction_available else ())
    if operation == "crop.catalog":
        result = catalog()
        rows = [row for row in result.crops if not crop_ids or row.crop in crop_ids][:4]
        return evidence(operation, "available", label("Reviewed crop catalog", "समीक्षित फसल सूची"),
                        freshness=result.reference_version,
                        facts=[fact(row.crop, row.region) for row in rows],
                        sources=attributed(source for row in rows for source in row.sources),
                        limitations=[row.limitation for row in rows])
    if inputs.crop_site:
        site = AssessmentSite.model_validate({**site.model_dump(exclude_none=True),
                                              **inputs.crop_site.site.model_dump(exclude_none=True)})
    if operation == "crop.soil_assessment":
        result = assess_soil(inputs.soil or SoilHealthRequest(site=site))
        assessed = [row for row in result.findings if row.status != "missing"]
        return evidence(operation, "available" if assessed else "missing_inputs",
                        label("Soil health assessment", "मृदा स्वास्थ्य आकलन"),
                        facts=[fact(row.property, row.status) for row in assessed],
                        sources=attributed(result.sources),
                        limitations=[*(row.reason for row in assessed), *result.next_steps][:6] or
                        [label("Provide compatible laboratory measurements with units and methods in Crop Intelligence.",
                               "फसल मॉड्यूल में प्रयोगशाला माप, इकाइयाँ और विधियाँ दें।")])
    if operation == "crop.fertilizer_guidance":
        if inputs.fertilizer is None and len(crop_ids) != 1:
            return evidence(operation, "missing_inputs", label("Nutrient guidance", "पोषक तत्व मार्गदर्शन"),
                            limitations=[label("Choose one crop and provide the growth stage, region and soil report.",
                                               "एक फसल चुनें और उसकी अवस्था, क्षेत्र व मिट्टी रिपोर्ट दें।")])
        result = advise_fertilizer(inputs.fertilizer or FertilizerRequest(
            crop=crop_ids[0], site=site, stage=applied.stage if applied and applied.stage in
            {"pre_planting", "establishment", "vegetative", "reproductive", "maturity"} else None,
        ))
        return evidence(operation, "available" if result.status == "general_guidance" else "missing_inputs",
                        label("Nutrient guidance", "पोषक तत्व मार्गदर्शन"),
                        facts=[fact(label("Guidance", "मार्गदर्शन"), row) for row in result.guidance[:4]],
                        sources=attributed(result.sources), limitations=result.missing)
    requested = list(crops) or (inputs.crop_site.crops if inputs.crop_site else None) or crop_ids
    result = assess_suitability(SuitabilityRequest(site=site, crops=requested or None))
    rows = result.assessments[:4]
    facts = []
    for row in rows:
        facts.append(fact(row.crop, row.score if row.score is not None else row.status,
                          label("reference score / 100", "संदर्भ स्कोर / 100") if row.score is not None else None))
        for factor in [item for item in row.factors if item.status in ("within_reference", "outside_reference")][:2]:
            facts.append(fact(f"{row.crop} · {factor.name}", factor.reason))
    return evidence(operation, "available" if any(row.score is not None for row in rows) else "missing_inputs",
                    label("Reference-based crop suitability", "संदर्भ-आधारित फसल उपयुक्तता"), facts=facts,
                    sources=attributed(source for row in rows for source in row.sources),
                    freshness=result.reference_version,
                    limitations=[label("Scores apply only to comparable reviewed conditions. The scores do not express ML probability.",
                                       "स्कोर केवल तुलनीय समीक्षा की गई परिस्थितियों पर लागू हैं। ये ML संभावनाएँ नहीं हैं।"),
                                 *dict.fromkeys(item for row in rows for item in row.missing_inputs)])


_SCHEME_NAMES = (
    ("pm-kisan", "pm kisan|pmkisan|पीएम किसान"),
    ("pm-kusum", "pm kusum|pmkusum|पीएम कुसुम"),
    ("soil-health-card", "soil health card|मृदा स्वास्थ्य कार्ड"),
    ("kisan-credit-card", "kisan credit card|kcc|किसान क्रेडिट कार्ड"),
    ("pm-fasal-bima", "pm fasal bima|पीएम फसल बीमा"),
)


def schemes_result(catalog_service, operation, question, inputs, language, state, irrigation):
    def label(en, hi):
        return localized(language, en, hi)

    def wording(value):
        return value.hi if language == "hi" else value.en

    bag = " " + " ".join(words(question)) + " "
    scheme_id = inputs.scheme_id or next((identifier for identifier, terms in _SCHEME_NAMES
                                         if phrase_present(bag, terms)), None)
    title = label("Verified scheme catalog", "सत्यापित योजना सूची")
    notes = [wording(AUTHORITY_NOTICE)]
    if scheme_id:
        detail = catalog_service.detail(scheme_id)
        if detail is None:
            return evidence(operation, "no_data", title, limitations=[label(
                "That scheme was not found in the reviewed catalog.", "यह योजना समीक्षित सूची में नहीं मिली।")])
        scheme = detail.scheme
        actual = detail.freshness
        facts = [fact(label("Main benefit", "मुख्य लाभ"), wording(scheme.benefits[0].text)),
                 fact(label("Application status", "आवेदन की स्थिति"), actual.application_status)]
        links = [(label("Official scheme information", "आधिकारिक योजना जानकारी"), scheme.information_url)]
        if scheme.application_url:
            links.append((label("Official application information", "आधिकारिक आवेदन जानकारी"), scheme.application_url))
        status = "stale" if actual.information_review_required else "available"
        if operation == "schemes.assess_eligibility":
            assessment = catalog_service.assess(scheme_id, inputs.eligibility or EligibilityFacts())
            facts.append(fact(label("Screening outcome", "प्रारंभिक पात्रता"), assessment.state))
            facts.extend(fact(label("Required information", "आवश्यक जानकारी"), item)
                         for item in assessment.missing_fields[:5])
            facts.extend(fact(label("Official check", "आधिकारिक जाँच"), wording(item.text))
                         for item in assessment.conditions if item.state == "official_verification")
            if assessment.missing_fields and status == "available":
                status = "missing_inputs"
        else:
            facts.extend(fact(label("Document requirement", "दस्तावेज़ की आवश्यकता"), wording(item.text))
                         for item in scheme.required_documents[:3])
            facts.extend(fact(label("Conditional document", "सशर्त दस्तावेज़"),
                              f"{wording(item.text)} · {wording(item.when)}"[:700])
                         for item in scheme.conditional_documents[:2])
            facts.extend(fact(label("Application step", "आवेदन चरण"), wording(item.text))
                         for item in scheme.application_steps[:2])
        return evidence(operation, status, wording(scheme.name), facts=facts, sources=sources(links),
                        observed_at=scheme.last_verified, freshness=str(actual.checked_on), limitations=notes)

    if operation != "schemes.catalog":
        return evidence(operation, "missing_inputs", title, limitations=[label(
            "Specify the scheme name for application or eligibility screening.",
            "आवेदन या पात्रता जाँच के लिए योजना का नाम बताएँ।")])
    category = inputs.scheme_category or ("irrigation" if irrigation else None)
    query = inputs.scheme_query or ""
    central = catalog_service.search(query=query, scope="central", category=category, limit=3) \
        if inputs.scheme_scope != "state" else None
    selected_state = catalog_service.search(query=query, scope="state", state=state[-2:] if state else None,
                                            category=category, limit=2) \
        if inputs.scheme_scope != "central" and (state or inputs.scheme_scope == "state") else None
    rows = (*(central.items if central else ()), *(selected_state.items if selected_state else ()))
    version = (central or selected_state).catalog_version
    notes.extend([wording(COVERAGE_NOTE), label("Dedicated Punjab and Uttar Pradesh state coverage is incomplete.",
                                              "पंजाब और उत्तर प्रदेश की राज्य योजनाओं की सूची अधूरी है।")])
    return evidence(operation, "available" if rows else "no_data", title,
                    facts=[fact(wording(row.name), wording(row.primary_benefit.text)) for row in rows],
                    sources=sources((wording(row.name), row.information_url) for row in rows),
                    freshness=version, limitations=notes)
