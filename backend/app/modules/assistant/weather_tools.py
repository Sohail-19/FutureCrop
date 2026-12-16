"""Weather evidence from the same forecast and advisory rules used by AgriWeather."""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from pydantic import ValidationError

from ..profiles.storage import ProfileStorage
from ..weather.advisories import interval_start, upcoming_hours
from ..weather.advisory_schemas import Category, Suitability
from ..weather.geocoding import normalize_query
from ..weather.crop_weather import crop_guidance
from ..weather.intelligence import evaluate_intelligence, plan_activity
from ..weather.schemas import Coordinates
from .evidence import evidence, fact, localized, sources
from .knowledge_records.terminology import process_query


def _forecast_summary(forecast, day, *, tomorrow: bool, language: str) -> str | None:
    daily = next((item for item in forecast.daily if item.date == day), None)
    if tomorrow and daily is None:
        return None
    temperature = daily.temperature_max_c if tomorrow else forecast.current.temperature_c
    rain = daily.precipitation_probability_max_percent if tomorrow else forecast.current.precipitation_mm
    metrics = []
    if temperature is not None:
        if tomorrow:
            metrics.append(localized(language, f"a high of {temperature:g} °C", f"अधिकतम तापमान {temperature:g} °C",
                                     f"adhiktam taapmaan {temperature:g} °C"))
        else:
            metrics.append(localized(language, f"{temperature:g} °C", f"{temperature:g} °C तापमान",
                                     f"{temperature:g} °C taapmaan"))
    if rain is not None:
        if tomorrow:
            metrics.append(localized(language, f"a rain chance of up to {rain:g}%", f"बारिश की अधिकतम संभावना {rain:g}%",
                                     f"barish ki adhiktam sambhavna {rain:g}%"))
        else:
            metrics.append(localized(language, f"{rain:g} mm of recent rainfall", f"हाल की बारिश {rain:g} mm",
                                     f"haal ki barish {rain:g} mm"))
    if not metrics:
        return None
    values = localized(language, " and ", " और ", " aur ").join(metrics)
    if tomorrow:
        return localized(language, f"Tomorrow’s forecast shows {values}.", f"कल के पूर्वानुमान में {values} है।",
                         f"Kal ke forecast mein {values} hai.")
    return localized(language, f"Current conditions show {values}.", f"अभी {values} दर्ज है।", f"Abhi {values} darj hai.")


_ACTIVITY_NAMES = {
    Category.IRRIGATION: ("irrigation", "सिंचाई", "sinchai"),
    Category.SOWING: ("sowing", "बुवाई", "buwai"),
    Category.HARVESTING: ("harvest", "कटाई", "katai"),
    Category.SPRAYING: ("spraying", "छिड़काव", "chhidkaav"),
    Category.FERTILIZER: ("fertilizer application", "खाद डालने", "khaad dene"),
}


def _window_summary(window, language: str) -> str:
    activity, hindi, roman = _ACTIVITY_NAMES[window.category]
    if window.status == Suitability.FAVORABLE:
        return localized(language,
                         f"The forecast suggests a potentially favorable window for {activity}. Check field conditions first.",
                         f"पूर्वानुमान में {hindi} के लिए एक अनुकूल समय दिख रहा है। पहले खेत की स्थिति जाँचें।",
                         f"Forecast mein {roman} ke liye ek anukool samay dikh raha hai. Pehle khet ki sthiti jaanch lein.")
    if window.status == Suitability.UNFAVORABLE:
        return localized(language, f"The best available forecast window looks unfavorable for {activity}.",
                         f"उपलब्ध पूर्वानुमान में {hindi} के लिए सबसे अच्छा समय भी प्रतिकूल दिख रहा है।",
                         f"Forecast mein {roman} ke liye sabse achha samay bhi pratikool dikh raha hai.")
    if window.status == Suitability.CAUTION:
        return localized(language, f"The forecast calls for caution with {activity}. Check field conditions before deciding.",
                         f"पूर्वानुमान के अनुसार {hindi} में सावधानी रखें। निर्णय से पहले खेत की स्थिति जाँचें।",
                         f"Forecast ke hisaab se {roman} mein saavdhaani rakhein. Faisle se pehle khet ki sthiti jaanch lein.")
    return localized(language, f"The forecast lacks enough information to assess {activity} for this window.",
                     f"इस अवधि में {hindi} का आकलन करने के लिए पूर्वानुमान में पर्याप्त जानकारी नहीं है।",
                     f"Is samay {roman} ka aakalan karne ke liye forecast mein kaafi jaankari nahi hai.")


async def weather_results(service, operations, inputs, plan, language, applied, crops, state, owner):
    def label(en, hi, roman=None):
        return localized(language, en, hi, roman)

    title = label("Weather forecast", "मौसम पूर्वानुमान", "Mausam ka forecast")
    place = plan.place or inputs.weather_location
    coordinates = inputs.coordinates
    public_place = None
    if place:
        # Provider accepts a city name, with state used as a match constraint locally.
        city, _, qualifier = place.partition(",")
        explicit_state = process_query(qualifier).states if qualifier else ()
        choices = (await service.search_locations(normalize_query(city))).results
        exact = [item for item in choices if item.name.casefold() == normalize_query(city).casefold()]
        candidates = exact or list(choices)
        named_state = explicit_state[0] if len(explicit_state) == 1 else state
        if named_state:
            matching = [item for item in candidates if named_state in process_query(item.admin1 or "").states]
            if explicit_state or matching:
                candidates = matching
        if len(candidates) != 1:
            return tuple(evidence(op, "ambiguous" if candidates else "no_data", title,
                                  facts=[fact(item.name, ", ".join(dict.fromkeys(
                                      text for text in (item.admin2, item.admin1) if text
                                  )) or None) for item in candidates[:4]],
                                  limitations=[label("Specify the city and state to select a location.",
                                                     "स्थान चुनने के लिए शहर और राज्य बताएँ।",
                                                     "Sahi jagah ke liye shehar aur rajya batayein.")])
                         for op in operations)
        selected = candidates[0]
        coordinates = Coordinates(latitude=selected.latitude, longitude=selected.longitude)
        title = ", ".join(dict.fromkeys(item for item in (selected.name, selected.admin1) if item))
        if len(title) <= 80:
            public_place = title
    elif inputs.use_farm_location:
        title = label("Saved farm location", "सहेजा गया खेत का स्थान", "Saved khet ki jagah")
        if owner is None:
            return tuple(evidence(op, "unavailable", title, limitations=[label(
                "The saved farm location could not be accessed.", "सहेजे गए खेत का स्थान उपलब्ध नहीं है।")])
                         for op in operations)
        fields = await ProfileStorage(owner.firebase, owner.uid, owner.request_id).read_fields(("coordinates",), farm=True)
        if fields.get("coordinates") is not None:
            try:
                coordinates = Coordinates.model_validate(fields["coordinates"])
            except ValidationError:
                coordinates = None
    if coordinates is None:
        return tuple(evidence(op, "missing_inputs", title, limitations=[label(
            "Supply a city and state or explicitly authorize your saved farm location.",
            "शहर और राज्य बताएँ या अपने सहेजे गए खेत के स्थान की अनुमति दें।",
            "Shehar aur rajya batayein ya saved khet ki location ki ijazat dein.")]) for op in operations)

    forecast = await service.get_forecast(coordinates)
    now = datetime.now(timezone.utc)
    zone = ZoneInfo(forecast.timezone)
    day = now.astimezone(zone).date() + timedelta(days=int(plan.tomorrow))
    temperature = label("Temperature", "तापमान")
    rain = label("Rainfall", "वर्षा")
    chance = label("Rain probability", "वर्षा की संभावना")
    wind = label("Wind", "हवा")
    gust = label("Gusts", "तेज़ झोंके")
    current = forecast.current
    metadata = dict(
        retrieved_at=forecast.retrieved_at, timezone=forecast.timezone, public_place=public_place,
        valid_until=forecast.validity.daily_end,
        freshness=label("Cached forecast", "कैश से पूर्वानुमान") if forecast.cache.hit else
        label("Newly retrieved forecast", "अभी प्राप्त पूर्वानुमान"),
    )
    caveat = label("Forecasts can change. Soil grid values are modeled estimates.",
                   "पूर्वानुमान बदल सकते हैं। ग्रिड के मिट्टी मान मॉडल के अनुमान हैं।")
    provider = (forecast.provider.name, forecast.provider.url)
    results = []
    intelligence = None
    if any(op != "weather.forecast" for op in operations):
        crop = applied.crop if applied and applied.crop else crops[0] if len(crops) == 1 else None
        intelligence = evaluate_intelligence(forecast, now, plan.activity, crop, applied.stage if applied else None)

    for operation in operations:
        facts = []
        refs = [provider]
        limitations = [caveat]
        observed = day if plan.tomorrow else current.time
        validity = metadata
        summary = None
        if operation == "weather.forecast":
            summary = _forecast_summary(forecast, day, tomorrow=plan.tomorrow, language=language)
            if not plan.tomorrow:
                facts.extend((fact(temperature, current.temperature_c, "°C"),
                              fact(rain, current.precipitation_mm, "mm"),
                              fact(wind, current.wind_speed_kmh, "km/h"),
                              fact(gust, current.wind_gusts_kmh, "km/h")))
            if plan.hourly:
                validity = {**metadata, "valid_until": forecast.validity.hourly_end}
                for hour in upcoming_hours(forecast, now, zone, 48):
                    if plan.tomorrow and hour.time.astimezone(zone).date() != day:
                        continue
                    stamp = hour.time.astimezone(zone).isoformat(timespec="minutes")
                    facts.extend((fact(f"{stamp} · {temperature}", hour.temperature_c, "°C"),
                                  fact(f"{stamp} · {chance}", hour.precipitation_probability_percent, "%"),
                                  fact(f"{stamp} · {rain}", hour.precipitation_mm, "mm"),
                                  fact(f"{stamp} · {wind}", hour.wind_speed_kmh, "km/h"),
                                  fact(f"{stamp} · {gust}", hour.wind_gusts_kmh, "km/h")))
                    if len(facts) >= 19:
                        break
            else:
                days = [item for item in forecast.daily if not plan.tomorrow or item.date == day]
                for item in days:
                    facts.extend((fact(f"{item.date} · {label('Low', 'न्यूनतम')}", item.temperature_min_c, "°C"),
                                  fact(f"{item.date} · {label('High', 'अधिकतम')}", item.temperature_max_c, "°C"),
                                  fact(f"{item.date} · {chance}", item.precipitation_probability_max_percent, "%")))
                    if plan.tomorrow:
                        facts.extend((fact(rain, item.precipitation_total_mm, "mm"),
                                      fact(wind, item.wind_speed_max_kmh, "km/h"),
                                      fact(gust, item.wind_gusts_max_kmh, "km/h")))
        elif operation == "weather.field_operation":
            validity = {**metadata, "valid_until": forecast.validity.hourly_end}
            hours = upcoming_hours(forecast, now, zone, 48)
            if plan.tomorrow:
                hours = tuple(hour for hour in hours if interval_start(hour).astimezone(zone).date() == day
                              and (hour.time - timedelta(seconds=1)).astimezone(zone).date() == day)
            planner = plan_activity(plan.activity, hours, zone) if plan.tomorrow else intelligence.planner
            window = planner.windows[0] if planner.windows else None
            if window:
                summary = _window_summary(window, language)
                facts.extend((fact(label("Activity", "गतिविधि"), window.category.value),
                              fact(label("Window starts", "अवधि शुरू"), window.period.start),
                              fact(label("Window ends", "अवधि समाप्त"), window.period.end),
                              fact(label("Suitability", "उपयुक्तता"), window.status.value),
                              fact(label("Advisory", "सलाह"), window.recommendation),
                              fact(label("Reason", "कारण"), window.explanation)))
                facts.extend(fact(row.metric.value, row.value, row.unit) for row in window.evidence)
                refs.extend((row.title, row.url) for row in window.sources)
                limitations.extend(window.limitations)
            else:
                limitations.append(label("No ranked advisory window matches that date.",
                                         "उस तारीख के लिए कोई आकलित सलाह अवधि उपलब्ध नहीं है।"))
            guidance = (crop_guidance(intelligence.crop_guidance.crop, intelligence.crop_guidance.stage, hours, zone)
                        if plan.tomorrow and hours else intelligence.crop_guidance)
            if guidance.crop and (not plan.tomorrow or hours):
                facts.append(fact(label("Crop guidance", "फसल मार्गदर्शन"), guidance.recommendation))
                refs.extend((row.title, row.url) for row in guidance.sources)
        else:
            validity = {**metadata, "valid_until": forecast.validity.hourly_end}
            for row in (*intelligence.hazards, *intelligence.disease_indicators):
                if plan.tomorrow and (not row.period or
                                      not row.period.start.astimezone(zone).date() <= day <=
                                      row.period.end.astimezone(zone).date()):
                    continue
                facts.append(fact(row.title, row.recommendation))
                refs.extend((source.title, source.url) for source in row.sources)
            if operation == "weather.risk_indicators" and not facts and not intelligence.incomplete_hazards:
                facts.append(fact(label("Weather screening", "मौसम जाँच"), label(
                    "No indicator matched the available forecast screen.",
                    "उपलब्ध पूर्वानुमान जाँच में कोई जोखिम संकेत नहीं मिला।")))
            if intelligence.incomplete_hazards:
                facts.append(fact(label("Incomplete indicators", "अधूरे संकेत"),
                                  ", ".join(item.value for item in intelligence.incomplete_hazards)))
            limitations.append(label("Weather indicators are neither diagnoses nor official IMD warnings.",
                                     "मौसम संकेत न रोग की पुष्टि हैं, न आधिकारिक IMD चेतावनी।"))
        # Crop context alone cannot establish a weather suitability window.
        available = bool(facts) and (operation != "weather.field_operation" or window is not None)
        results.append(evidence(operation, "available" if available else "no_data", title, facts=facts,
                                sources=sources(refs), limitations=limitations, observed_at=observed,
                                summary=summary, **validity))
    return tuple(results)
