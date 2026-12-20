"""Small domain vocabulary and conservative multilingual query signals."""

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal

from .schema import Category, Crop, Language

MAX_QUERY_CHARS = 512
MAX_TERMS = 26
LiveModule = Literal["weather", "market_prices", "crop_model", "market_forecast", "schemes"]
QueryLanguage = Literal["en", "hi", "hinglish"]

CROPS = {
    "rice": "rice|paddy|dhan|dhaan|धान|चावल",
    "wheat": "wheat|gehun|gehu|gehūn|गेहूं|गेहूँ|गेंहू|गेहू",
    "maize": "maize|corn|makka|makkai|मक्का|मकई",
    "mustard": "mustard|sarson|sarso|sarsoon|सरसों|सरसो",
    "potato": "potato|potatoes|aloo|aalu|alu|आलू",
    "cotton": "cotton|kapas|kapaas|कपास",
    "sugarcane": "sugarcane|sugar cane|ganna|ganne|गन्ना|गन्ने",
}
STATES = {
    "IN-TN": "tamil nadu|tamilnadu|tn|तमिलनाडु|तमिल नाडु",
    "IN-PB": "punjab|panjab|पंजाब", "IN-HR": "haryana|हरियाणा",
    "IN-DL": "delhi|dilli|दिल्ली", "IN-UP": "uttar pradesh|up state|उत्तर प्रदेश",
    "IN-BR": "bihar|बिहार", "IN-MH": "maharashtra|महाराष्ट्र", "IN-GJ": "gujarat|गुजरात",
    "IN-RJ": "rajasthan|राजस्थान", "IN-KA": "karnataka|कर्नाटक",
    "IN-MP": "madhya pradesh|मध्य प्रदेश", "IN-WB": "west bengal|पश्चिम बंगाल",
    "IN-OD": "odisha|orissa|ओडिशा|उड़ीसा", "IN-KL": "kerala|केरल",
    "IN-AS": "assam|असम", "IN-AP": "andhra pradesh|आंध्र प्रदेश", "IN-TS": "telangana|तेलंगाना",
    "IN-JH": "jharkhand|झारखंड", "IN-CT": "chhattisgarh|छत्तीसगढ़",
    "IN-UK": "uttarakhand|उत्तराखंड", "IN-HP": "himachal pradesh|हिमाचल प्रदेश",
    "IN-GA": "goa|गोवा", "IN-JK": "jammu and kashmir|jammu kashmir|जम्मू कश्मीर",
    "IN-ML": "meghalaya|मेघालय", "IN-MN": "manipur|मणिपुर", "IN-TR": "tripura|त्रिपुरा",
    "IN-NL": "nagaland|नागालैंड", "IN-MZ": "mizoram|मिजोरम", "IN-SK": "sikkim|सिक्किम",
    "IN-AR": "arunachal pradesh|अरुणाचल प्रदेश", "IN-LA": "ladakh|लद्दाख",
}
COUNTRIES = {"IN": "india|bharat|भारत", "US": "united states|iowa|america|अमेरिका",
             "PK": "pakistan|पाकिस्तान", "BD": "bangladesh|बांग्लादेश", "NP": "nepal|नेपाल"}
UNSUPPORTED_CROPS = "tomato|tomatoes|tamatar|टमाटर|banana|केला|केले|coffee|कॉफी|soybean|सोयाबीन|grapes|अंगूर"
TOPICS = {
    "irrigation": "irrigation|irrigating|sinchai|sichai|सिंचाई|सिचाई|watering|water demand",
    "soil": "soil|mitti|matti|मिट्टी|मृदा|जमीन",
    "fertilizer": "fertilizer|fertiliser|khad|khaad|urea|यूरिया|खाद|उर्वरक|nutrients|पोषक तत्व",
    "soilcard": "soil health card|soil card|मृदा स्वास्थ्य कार्ड|mitti card|shc",
    "soiltest": "lab test|soil test|soil tests|soil testing|soil analysis|laboratory|lab extraction|lab method|mitti test|mitti ki jaanch|mitti ki janch|soil sample|मिट्टी की जाँच|मिट्टी की जांच|प्रयोगशाला|परीक्षण",
    "sowing": "planting|plant|sow|sowing|buwai|bowaai|buvai|बुवाई|बोआई|रोपण|रोपाई",
    "season": "season|seasonal|seasons|calendar|rabi|kharif|रबी|खरीफ|मौसम",
    "variety": "variety|varieties|kisam|kism|किस्म|किस्मों",
    "nursery": "nursery|nurseries|नर्सरी",
    "harvest": "harvest|harvesting|picking|katai|कटाई|चुनाई|तोड़ाई",
    "drying": "drying|dryness|dry|sukhana|सुखाने|सुखाना|सूखापन",
    "drainage": "drainage|draining|जल निकास|निकास",
    "landprep": "land preparation|land layout|land levelling|field preparation|field layout|seedbed|खेत की तैयारी|समतलीकरण|लेआउट",
    "flowering": "flowering|tasseling|silking|flower|फूल|फूलों",
    "moisture": "moisture|damp|wet|nami|नमी|नम",
    "storage": "storage|store grain|storing|holding grain|bhandaran|भंडारण|अनाज रखने",
    "grain": "grain|anaaj|anaj|अनाज|खाद्यान्न",
    "quality": "cleanliness|clean|safai|सफाई|साफ|quality|दशा",
    "finance": "storage costs|cost|costs|expenses|handling|transport|shrinkage|loss|losses|break even|break-even|लागत|परिवहन|खर्च|वजन घटने",
    "market": "mandi|mandee|market price|grain price|price|prices|bhav|bhaav|rate|मंडी|भाव|दाम|कीमत",
    "modal": "modal|mode|प्रचलित|बहुलक",
    "range": "minimum|maximum|min max|न्यूनतम|अधिकतम",
    "units": "units|unit|denominator|kg ha|mg kg|quintal|kg per hectare|इकाई|क्विंटल",
    "reporting": "reporting|dated reports|reports|observations|report date|तारीख|रिपोर्ट|जिंस",
    "ph": "ph|पीएच",
    "organic": "organic matter|organic carbon|जैविक कार्बन|जैविक पदार्थ",
    "conductivity": "electrical conductivity|ec|विद्युत चालकता",
    "nitrogen": "nitrogen|नाइट्रोजन|नत्रजन",
    "phosphorus": "phosphorus|phosphorous|फॉस्फोरस|फास्फोरस|स्फुर",
    "potassium": "potassium|पोटैशियम|पोटाश",
    "symptoms": "symptoms|yellow leaves|yellowing|deficiency|deficient|लक्षण|पत्तियाँ|पत्तियों|पीली",
    "erosion": "erosion|runoff|कटाव|बहाव",
    "contour": "contour|contours|समोच्च",
    "slope": "slope|sloping|ढलान|ढलानदार",
    "disease": "disease|diseases|late blight|blight|rog|रोग|बीमारी|झुलसा",
    "scouting": "scout|scouting|inspection|inspect|monitoring|nigrani|निगरानी|क्षेत्र निरीक्षण",
    "pests": "pest|pests|insects|keede|kide|कीट|कीड़े",
    "ipm": "ipm|integrated pest management|समेकित कीट प्रबंधन|समेकित कीट",
    "beneficial": "beneficial insects|beneficial organisms|लाभकारी जीव|लाभकारी कीट",
    "pesticide": "pesticide|pesticides|spray|spraying|dawa|dawai|दवा|कीटनाशक|छिड़काव",
    "extension": "extension|kvk|specialist|local diagnosis|crop specialist|विशेषज्ञ|स्थानीय निदान|कृषि विज्ञान केंद्र",
    "et": "et0|eto|et₀|reference evapotranspiration|evapotranspiration|वाष्पोत्सर्जन",
    "warning": "warning|warnings|severe weather|official warning|चेतावनी|खतरनाक मौसम",
    "weather": "weather|forecast|mausam|monsun|मौसम|पूर्वानुमान|हवा|wind|rain|barish|baarish|बारिश|वर्षा|temperature|तापमान",
    "scheme": "scheme|schemes|yojana|योजना|eligibility|पात्रता",
    "pmkisan": "pm kisan|pmkisan|pm-kisan|पीएम किसान|पीएम-किसान|kisan samman nidhi|किसान सम्मान निधि",
    "kcc": "kcc|kisan credit card|किसान क्रेडिट कार्ड",
    "lender": "bank|lender|loan|credit|karz|कर्ज|बैंक|ऋण",
    "decision": "approval|approve|exclusion|exclusions|criteria|authority|मंजूरी|प्राधिकरण|मानदंड|अपवाद",
    "portal": "official portal|registration|apply|sarkari portal|पंजीकरण|आवेदन|आधिकारिक पोर्टल",
    "hills": "hills|hill|plains|पहाड़ी|पहाड़|मैदानी|मैदान",
    "ratoon": "ratoon|पेड़ी|plant cane",
    "rotation": "rotation|फसल चक्र",
    "organicmethods": "conservation|संरक्षण",
}
TOPIC_CATEGORIES: dict[str, Category] = {
    **dict.fromkeys(("irrigation", "drainage", "moisture", "et", "weather", "warning"), "water_weather"),
    **dict.fromkeys(("sowing", "season", "variety", "harvest", "landprep", "nursery", "ratoon", "hills"), "cultivation"),
    **dict.fromkeys(("soil", "ph", "soiltest", "soilcard", "fertilizer", "conductivity", "organic", "nitrogen", "phosphorus", "potassium", "erosion", "contour"), "soil_nutrients"),
    **dict.fromkeys(("scouting", "disease", "pests", "ipm", "beneficial", "pesticide", "extension"), "crop_health"),
    **dict.fromkeys(("market", "reporting", "modal", "range", "storage", "finance"), "markets"),
    **dict.fromkeys(("scheme", "pmkisan", "kcc", "lender", "decision", "portal"), "government_support"),
}
STOP_WORDS = frozenset("""
a an the of on in at and or to for from is are was with its it if after before me my you your they i we what
which who where how can could will would should do does did about tell give need please show check make
kya kaise kaunsi kaunsa kis ka ki ke ko se par pe hai hain ho mein me mera meri hamare karun kare batao
bataiye liye aur ya karta kyon kyun sab kahan kaha mujhe ham yeh aaj kal
क्या कैसे कौन कौनसा किस का की के को से पर है हैं हो में मेरा मेरी हमारे करूँ करूं करें कर बताएँ बताइए
लिए और या क्यों कहाँ मुझे यह इधर उधर क्या आज अभी कल कौनसे कौन सी वाली वाला अपने साथ बाद पहले
""".split())
ROMAN = frozenset("kya kaise kaunsa kaunsi kis ka ki ke ko se par pe hai hain mein mera meri hamare karun kare batao bataiye liye aur ya kyon kyun kahan mujhe aaj gehun makka sarson aloo kapas ganna dhan sinchai khad mitti fasal kheti bhav".split())


def words(text: str) -> tuple[str, ...]:
    folded = unicodedata.normalize("NFC", text).casefold()
    tokens = []
    word = []
    for char in folded:
        category = unicodedata.category(char)[0]
        if category in "LN" or (word and category == "M"):
            word.append(char)
        elif char not in ("\u200c", "\u200d") and word:
            tokens.append("".join(word))
            word.clear()
    if word:
        tokens.append("".join(word))
    return tuple(tokens)


def phrase_present(bag: str, expression: str) -> bool:
    return any(f" {' '.join(words(phrase))} " in bag for phrase in expression.split("|"))


def _vocabulary(rows: dict[str, str]) -> dict[str, tuple[tuple[str, ...], ...]]:
    return {key: tuple(words(phrase) for phrase in value.split("|")) for key, value in rows.items()}


TOPIC_TERMS = _vocabulary(TOPICS)
CROP_TERMS = _vocabulary(CROPS)
STATE_TERMS = _vocabulary(STATES)
COUNTRY_TERMS = _vocabulary(COUNTRIES)
TOPIC_WORDS = frozenset(term for aliases in TOPIC_TERMS.values() for alias in aliases for term in alias)


def _matches(tokens: tuple[str, ...], vocabulary: dict[str, tuple[tuple[str, ...], ...]]) -> tuple[str, ...]:
    token_set = set(tokens)
    bag = " " + " ".join(tokens) + " "
    return tuple(key for key, aliases in vocabulary.items() if any(
        alias[0] in token_set if len(alias) == 1 else f" {' '.join(alias)} " in bag for alias in aliases
    ))


def document_terms(*text: str) -> tuple[tuple[str, ...], tuple[str, ...]]:
    tokens = words(" ".join(text))
    topics = _matches(tokens, TOPIC_TERMS)
    return tuple(token for token in tokens if token not in STOP_WORDS), topics


@dataclass(frozen=True)
class Query:
    original: str
    language: QueryLanguage
    preferred_language: Language
    tokens: tuple[str, ...]
    topics: tuple[str, ...]
    crops: tuple[Crop, ...]
    states: tuple[str, ...]
    countries: tuple[str, ...]
    live: tuple[LiveModule, ...]
    restricted_intent: bool

    @property
    def terms(self) -> tuple[str, ...]:
        return tuple(dict.fromkeys((*[f"topic_{topic}" for topic in self.topics],
                                    *[f"crop_{crop}" for crop in self.crops], *self.tokens)))[:MAX_TERMS]


def fts_expression(terms: Iterable[str]) -> str:
    # Only text tokens and internally generated underscore tags are accepted. Quote every atom.
    return " OR ".join(f'"{term}"' for term in terms if re.fullmatch(r"[\w\u0900-\u097f]+", term))


def process_query(text: str, prefer: Language | None = None) -> Query:
    if not isinstance(text, str) or not 0 < len(text) <= MAX_QUERY_CHARS:
        raise ValueError("Knowledge queries must contain 1 to 512 characters.")
    tokens = words(text)
    bag = " " + " ".join(tokens) + " "
    token_set = set(tokens)
    has_hindi = any("\u0900" <= char <= "\u097f" for char in text)
    has_roman = any(unicodedata.name(char, "").startswith("LATIN") for char in text)
    language = "hinglish" if (has_hindi and has_roman) or token_set & ROMAN else "hi" if has_hindi else "en"
    topics = _matches(tokens, TOPIC_TERMS)
    crops = _matches(tokens, CROP_TERMS)
    states = _matches(tokens, STATE_TERMS)
    countries = _matches(tokens, COUNTRY_TERMS)
    if states and not countries:
        countries = ("IN",)
    live: list[LiveModule] = []
    current = phrase_present(bag, "now|today|tomorrow|tonight|latest|currently|current|right now|next week|this week|aaj|abhi|kal|आज|अभी|कल|नवीनतम|अगले सप्ताह")
    model = phrase_present(bag, "model|prediction|predict|forecast|forecaster|मॉडल|पूर्वानुमान|भविष्यवाणी")
    if "market" in topics and model or model and phrase_present(bag, "market forecast|mandi forecast"):
        live.append("market_forecast")
    elif "market" in topics and current:
        live.append("market_prices")
    if model and phrase_present(bag, "crop recommendation|crop model|crop prediction|फसल मॉडल|फसल सिफारिश"):
        live.append("crop_model")
    if {"weather", "warning"}.intersection(topics) and current and not (
        "market_forecast" in live and not phrase_present(bag, "rain|weather|wind|मौसम|बारिश|हवा")
    ):
        live.append("weather")
    if {"scheme", "pmkisan", "kcc"}.intersection(topics) and phrase_present(
        bag, "am i eligible|can i qualify|eligible hoon|mera approval|approval status|mera pm kisan approval status|मेरे लिए|मेरी पात्रता|मेरा आवेदन|मेरे आवेदन की स्थिति"
    ):
        live.append("schemes")
    prescription = {"pesticide", "fertilizer", "pests"}.intersection(topics) and phrase_present(
        bag, "dose|dosage|tank mix|mixing ratio|exact amount|मात्रा|मिश्रण|per acre|kitni dalun|kitni urea|kitna urea|how much urea|कितनी यूरिया"
    )
    diagnosis = ({"disease", "symptoms"}.intersection(topics) or "late blight" in bag) and phrase_present(
        bag, "confirm that my|diagnose my|100 confirm|confirm karo|पक्का बताइए|निदान करके बताइए"
    )
    region_words = {word for key in states for alias in STATE_TERMS[key] for word in alias}
    crop_words = {word for key in crops for alias in CROP_TERMS[key] for word in alias}
    keywords = tuple(dict.fromkeys(token for token in tokens if token not in STOP_WORDS | region_words | crop_words
                                   and len(token) >= 2))
    return Query(text, language, prefer or ("hi" if has_hindi else "en"), keywords, topics, crops, states, countries,
                 tuple(live), bool(prescription or diagnosis or phrase_present(bag, UNSUPPORTED_CROPS)))
