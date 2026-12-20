"""Conservative coverage checks for educational soil-report questions.

The coverage annotations describe what reviewed summaries establish. A mention
of a measurement is not evidence explaining its role. Keep these annotations
under review when releasing additional knowledge sources or translations.
"""

import hashlib
from functools import lru_cache

from .knowledge_records.schema import DEFAULT_MANIFEST, Manifest
from .knowledge_records.terminology import Query, phrase_present, words

# Canonical concepts and localized names used only to identify evidence gaps.
_CONCEPTS = {
    "purpose": ("why|importance|important|purpose|benefit|kyu|kyon|kyun|क्यों|महत्व|ज़रूरी|जरूरी",
                "why soil testing is useful", "मिट्टी की जाँच का महत्व", "mitti ki jaanch ka mahatva"),
    "contents": ("what is measured|what does it measure|what is reported|which properties|which nutrients|कौन से पोषक तत्व|कौन से गुण",
                 "what the report measures", "रिपोर्ट में दर्ज माप", "report mein darj maap"),
    "interpretation": ("interpret|interpretation|reporting basis|laboratory method|lab method|testing method|read the report|confirm with the lab|check with the lab|व्याख्या|रिपोर्ट कैसे पढ़ें|प्रयोगशाला की किस बात की पुष्टि|प्रयोगशाला से क्या पूछें|report kaise padhein",
                       "how to interpret test results", "जाँच के नतीजे कैसे समझें", "jaanch ke natije kaise samjhein"),
    "ph": ("ph|पीएच|पी एच", "soil pH", "मिट्टी का पीएच", "mitti ka pH"),
    "conductivity": ("electrical conductivity|ec|विद्युत चालकता|bijli ki chalakta", "electrical conductivity", "विद्युत चालकता", "electrical conductivity"),
    "organic": ("organic carbon|जैविक कार्बन", "organic carbon", "जैविक कार्बन", "organic carbon"),
    "nitrogen": ("nitrogen|नाइट्रोजन|नत्रजन|n", "nitrogen", "नाइट्रोजन", "nitrogen"),
    "phosphorus": ("phosphorus|phosphorous|फास्फोरस|फॉस्फोरस|स्फुर|p", "phosphorus", "फॉस्फोरस", "phosphorus"),
    "potassium": ("potassium|पोटैशियम|पोटाश|k", "potassium", "पोटैशियम", "potassium"),
}
_PARAMETERS = tuple(_CONCEPTS)[3:]

# These annotations are bound to the reviewed bilingual summary wording.
# The TNAU additions support individual roles; the earlier sources establish
# report contents, purpose and compatible interpretation.
_REVIEWED = {
    "tnau-essential-nutrient-roles": ("7642745bfa4e4636f25b86ac56cba84517580fc7085febcec5706ca455a1fbeb", ("nitrogen", "phosphorus", "potassium")),
    "tnau-soil-rating-meaning": ("58ce6732434823401fbb2674d45676e04098f4f17726205771b44d564d766cfe", ("ph", "conductivity", "organic")),
    "pib-soil-health-hindi": ("eadbd88132cd89677d428a8f419402b2427a1d746a8b9cf7e90c86f66bcf7240", ("purpose",)),
    "india-soil-health-faq": ("91dc1a4d1d074400faa59a8cfd1e894ab1a2ac6263033d6afcbff4bc78c6b6b2", ("contents",)),
    "india-soil-testing-methods": ("d46ed30a8640e3d74d41d4e02035aa9aada68b230ece4473e945e3f767b4d455", ("interpretation",)),
    "pau-wheat-soils": ("d028b1030e25a4c4e26fe2a933a8b71abf4bfde2ad2730d6dbb47c817f54bffd", ("purpose",)),
    "futurecrop-soil-methods": ("a38457543d2dcf585a3ca3dce033b88e8c1acaf34d5f4b406039e4396231f476", ("interpretation",)),
}


def requested_concepts(query: Query) -> tuple[str, ...]:
    if not {"soil", "soilcard", "soiltest"}.intersection(query.topics):
        return ()
    bag = " " + " ".join(words(query.original)) + " "
    named = tuple(key for key in _PARAMETERS if phrase_present(bag, _CONCEPTS[key][0]))
    if phrase_present(bag, "npk|n p k|एनपीके|एन पी के"):
        named = tuple(key for key in _PARAMETERS if key in named or key in {"nitrogen", "phosphorus", "potassium"})
    general_parameters = phrase_present(bag, "soil parameters|soil properties|soil measurements|soil test parameters|key parameters|key soil parameters|मिट्टी के प्रमुख मापदंड|मिट्टी के मापदंड|मृदा के मापदंड|mitti ke parameters")
    explanatory = phrase_present(bag, "explain|role|function|meaning|what is|what does|what are|what about|why|importance|के बारे में|समझाइए|समझाएं|भूमिका|अर्थ|क्या है|samjhao|matlab")
    # Listing measured properties and explaining their function are distinct tasks.
    roles = (named or _PARAMETERS) if explanatory and (named or general_parameters) else ()
    if not roles and not {"soiltest", "soilcard"}.intersection(query.topics):
        return ()
    requested = tuple(key for key in ("purpose", "contents", "interpretation") if phrase_present(bag, _CONCEPTS[key][0]))
    if "purpose" in requested and roles and not phrase_present(
        bag, "why is soil testing|why soil testing|why is soil test|why is a soil test|importance of soil testing"
        "|soil testing important|purpose of soil testing|purpose of a soil test|why test soil"
        "|मिट्टी की जाँच क्यों|मिट्टी की जांच क्यों|मृदा परीक्षण का महत्व|मिट्टी की जाँच महत्वपूर्ण|मिट्टी की जांच महत्वपूर्ण|mitti ki jaanch kyu|mitti ki jaanch kyun"
    ):
        # Asking why a specific nutrient matters is not asking why to test soil.
        requested = tuple(key for key in requested if key != "purpose")
    return (*requested, *roles)


@lru_cache(maxsize=1)
def reviewed_concepts() -> dict[str, tuple[str, ...]]:
    manifest = Manifest.read(DEFAULT_MANIFEST)
    result = {}
    for source in manifest.sources:
        annotation = _REVIEWED.get(source.id)
        if annotation and source.rights.original_summary:
            digest = hashlib.sha256((source.summary.en + "\n" + source.summary.hi).encode()).hexdigest()
            if digest == annotation[0]:
                result[source.id] = annotation[1]
    return result


def coverage_for(source_id: str) -> tuple[str, ...]:
    return reviewed_concepts().get(source_id, ())


def missing_message(requested: tuple[str, ...], evidence_ids: tuple[str, ...], language: str) -> str | None:
    covered = {concept for identifier in evidence_ids for concept in coverage_for(identifier.split(":", 1)[0])}
    missing = tuple(concept for concept in requested if concept not in covered)
    if not missing:
        return None
    index = {"en": 1, "hi": 2, "hinglish": 3}[language]
    labels = ", ".join(_CONCEPTS[concept][index] for concept in missing)
    return {
        "en": f"The reviewed evidence is incomplete for this question. It does not reliably explain: {labels}. The reviewed statements cannot establish those explanations.",
        "hi": f"इस प्रश्न के लिए समीक्षित प्रमाण अधूरे हैं। इनकी विश्वसनीय व्याख्या उपलब्ध नहीं है: {labels}। समीक्षित जानकारी इनकी व्याख्या के लिए पर्याप्त नहीं है।",
        "hinglish": f"Is sawal ke liye reviewed evidence adhoora hai. Inki bharosemand vyakhya nahi milti: {labels}. Reviewed jaankari inki vyakhya ke liye kaafi nahi hai.",
    }[language]

def parameter_topics(requested: tuple[str, ...]) -> tuple[str, ...]:
    return tuple(key for key in requested if key in _PARAMETERS)


def search_terms(requested: tuple[str, ...], language: str) -> tuple[str, ...]:
    """Add only reviewed canonical concepts, not raw conversation context."""
    return tuple(dict.fromkeys(word for key in requested if key in _PARAMETERS
                               for word in words(_CONCEPTS[key][2 if language == "hi" else 1])))
