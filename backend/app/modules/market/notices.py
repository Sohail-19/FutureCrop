"""Stable English and Hindi messages for forecast and decision outcomes."""

from .forecast_schemas import Notice

_TEXT = {
    "context_observed_only": ("Reported observations describe the supplied dates.", "दर्ज रिपोर्ट दी गई तारीखों का वर्णन करती हैं।"),
    "context_unverified_unit": ("The price unit is unverified. Exclude these amounts from comparisons.", "मूल्य इकाई सत्यापित नहीं है। इन भावों को तुलना से बाहर रखें।"),
    "context_cached_source": ("The provider returned a stale fallback with its original retrieval time.", "प्रदाता से पुरानी सहेजी रिपोर्ट मिली है। उसका मूल प्राप्ति समय दिया गया है।"),
    "context_history_page": ("Historical price comparisons use the supplied page. Coverage describes the full requested window.", "भाव की ऐतिहासिक तुलना दिए गए पेज की है। कवरेज पूरी माँगी गई अवधि का है।"),
    "context_public_history_unavailable": ("Compatible public historical evidence is unavailable.", "संगत सार्वजनिक ऐतिहासिक साक्ष्य उपलब्ध नहीं हैं।"),
    "registry_unconfigured": ("The forecast registry is unconfigured.", "पूर्वानुमान रजिस्ट्री कॉन्फ़िगर नहीं है।"),
    "registry_invalid": ("The forecast registry failed verification.", "पूर्वानुमान रजिस्ट्री का सत्यापन विफल रहा।"),
    "unsupported_horizon": ("Forecasts use 1, 3, or 7 calendar days.", "पूर्वानुमान 1, 3 या 7 कैलेंडर दिनों के लिए हैं।"),
    "model_unavailable": ("No forecast model is available for this series and horizon.", "इस शृंखला और अवधि के लिए कोई पूर्वानुमान मॉडल उपलब्ध नहीं है।"),
    "release_not_approved": ("This model has no production release approval.", "इस मॉडल को उत्पादन में जारी करने की मंज़ूरी नहीं है।"),
    "evaluation_unavailable": ("Recent independent evaluation is unavailable.", "हालिया स्वतंत्र मूल्यांकन उपलब्ध नहीं है।"),
    "baseline_underperformance": ("Held-out error exceeded the strongest naive baseline.", "परीक्षण त्रुटि सबसे अच्छे सरल आधार मॉडल से अधिक थी।"),
    "snapshot_unavailable": ("A reviewed, compatible observation snapshot is unavailable.", "समीक्षित और संगत अवलोकन स्नैपशॉट उपलब्ध नहीं है।"),
    "publication_timing_unverified": ("Original publication or revision timing is unverified.", "मूल प्रकाशन या संशोधन का समय सत्यापित नहीं है।"),
    "stale_observations": ("No comparable observation meets the {max_days}-day freshness limit.", "कोई संगत अवलोकन {max_days} दिनों की ताज़गी सीमा पूरी नहीं करता।"),
    "artifact_integrity_failed": ("The approved model artifact failed verification.", "स्वीकृत मॉडल फ़ाइल का सत्यापन विफल रहा।"),
    "unsupported_model": ("This model has no supported production representation.", "इस मॉडल का समर्थित उत्पादन प्रारूप उपलब्ध नहीं है।"),
    "incompatible_series": ("Market series or verified price units differ.", "बाज़ार शृंखला या सत्यापित मूल्य इकाइयाँ अलग हैं।"),
    "features_unavailable": ("Required recent price observations are missing.", "ज़रूरी हालिया मूल्य अवलोकन उपलब्ध नहीं हैं।"),
    "interval_not_approved": ("The uncertainty interval has no release approval.", "अनिश्चितता सीमा को जारी करने की मंज़ूरी नहीं है।"),
    "insufficient_calibration": ("Independent calibration or evaluation evidence is insufficient.", "स्वतंत्र अंशांकन या मूल्यांकन के साक्ष्य अपर्याप्त हैं।"),
    "unreliable_calibration": ("Interval width, chronology, or observed coverage failed review.", "सीमा की चौड़ाई, समयक्रम या कवरेज जाँच में विफल रही।"),
    "distribution_shift": ("Recent price levels differ materially from training observations.", "हालिया मूल्य स्तर प्रशिक्षण अवलोकनों से काफ़ी अलग हैं।"),
    "forecast_estimate": ("The estimate concerns reported wholesale prices. Actual sale proceeds vary.", "यह अनुमान दर्ज थोक कीमतों का है। वास्तविक बिक्री आय अलग हो सकती है।"),
    "interval_estimate": ("The bounds describe estimated price uncertainty. Actual prices can fall outside them.", "ये सीमाएँ अनुमानित मूल्य अनिश्चितता दिखाती हैं। वास्तविक भाव इनके बाहर हो सकते हैं।"),
    "historical_only": ("These are descriptive comparisons of observed years. Future recurrence remains unverified.", "ये दर्ज वर्षों की वर्णनात्मक तुलनाएँ हैं। आगे यही पैटर्न दोहराने की पुष्टि नहीं हुई है।"),
    "insufficient_seasonal_evidence": ("Comparable seasonal reporting is insufficient.", "मौसमवार तुलना के लिए पर्याप्त संगत रिपोर्ट उपलब्ध नहीं हैं।"),
    "partial_seasonal_evidence": ("Monthly observations are available. Matched-year coverage is insufficient for relative seasonal findings.", "मासिक अवलोकन उपलब्ध हैं। वर्षों की तुलना के लिए कवरेज अपर्याप्त है।"),
    "scenario_assumptions": ("The comparison uses supplied costs and losses. Actual prices and proceeds can differ.", "तुलना दी गई लागत और नुकसान पर आधारित है। वास्तविक कीमत और आय अलग हो सकती हैं।"),
    "insufficient_inputs": ("Enter a compatible price or series, quantity, all waiting expenses and expected loss.", "संगत कीमत या शृंखला, मात्रा, प्रतीक्षा की सभी लागतें और अपेक्षित नुकसान दर्ज करें।"),
    "point_only": ("A point estimate is available. A decision requires a reviewed uncertainty interval.", "एक अनुमान उपलब्ध है। निर्णय के लिए समीक्षित अनिश्चितता सीमा चाहिए।"),
    "sell_now_preferable": ("Selling now appears financially preferable under the supplied assumptions.", "दी गई मान्यताओं के तहत अभी बेचना आर्थिक रूप से बेहतर दिखता है।"),
    "wait_may_be_preferable": ("Waiting may be financially preferable under the supplied assumptions.", "दी गई मान्यताओं के तहत इंतज़ार आर्थिक रूप से बेहतर हो सकता है।"),
    "inconclusive": ("The estimated price range reaches or crosses break-even.", "अनुमानित मूल्य सीमा बराबरी की कीमत तक पहुँचती है या उसे पार करती है।"),
}


def notice(code: str, **params: str | int | float) -> Notice:
    english, hindi = _TEXT[code]
    return Notice(key=f"market.evidence.{code}", params=params, english=english.format_map(params),
                  hindi=hindi.format_map(params))
