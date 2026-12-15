"""Exact-series market evidence. Loopback and research data stay outside this boundary."""

from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool

from ..market.context import build_market_context
from ..market.decisions import DecisionRequest, assess_decision
from ..market.notices import notice
from ..market.schemas import HistoryQuery, LatestQuery, SeriesQuery
from ..market.seasonality import SeasonalityQuery, seasonal_history
from ..market.sources import DAILY_ATTRIBUTION
from .evidence import evidence, fact, localized, sources
from .module_contracts import MarketInputs


def market_title(series) -> str:
    return " · ".join(item or "—" for item in (
        series.commodity, series.market, series.district, series.state, series.variety, series.grade,
    ))[:300]


async def market_evidence(service, forecasts, operations, inputs: MarketInputs, language: str, *, enrich=False,
                          decision: DecisionRequest | None = None):
    def label(en, hi):
        return localized(language, en, hi)

    def note(item):
        return item.hindi if language == "hi" else item.english

    def attributed(rows):
        return sources((row.attribution, row.source_url) for row in rows)

    title = label("Market series", "मंडी शृंखला")
    if not (inputs.series_id or (inputs.commodity and (inputs.market or inputs.district))):
        return tuple(evidence(op, "missing_inputs", title, limitations=[label(
            "Select an exact commodity and market series, including variety and grade when available.",
            "सटीक जिंस और मंडी शृंखला चुनें। उपलब्ध हों तो किस्म और ग्रेड भी दें।")]) for op in operations)
    filters = inputs.filters()
    daily = None
    series = None
    matches = {}
    daily_issue = "no_data"
    latest_requested = "market.latest_prices" in operations or enrich
    if latest_requested and filters.get("commodity") and (filters.get("market") or filters.get("district")):
        try:
            daily = await service.latest(LatestQuery(**filters, limit=16))
        except HTTPException:
            daily_issue = "unavailable"
        if daily and daily.source == DAILY_ATTRIBUTION:
            matches = {row.series.series_id: row.series for row in daily.records}
    if inputs.series_id:
        series = matches.get(inputs.series_id)
    elif len(matches) == 1 and daily and daily.pagination.next_offset is None:
        series = next(iter(matches.values()))
    if not series and service.repository.state == "public" and (not matches or inputs.series_id):
        try:
            page = await run_in_threadpool(service.repository.discover, SeriesQuery(
                series_id=inputs.series_id, limit=6, **filters,
            ))
            if len(page.records) == 1 and page.pagination.next_offset is None:
                series = page.records[0].series
            elif not inputs.series_id:
                matches.update((row.series.series_id, row.series) for row in page.records)
        except HTTPException:
            pass
    if series is None and inputs.series_id is None and matches:
        return tuple(evidence(op, "ambiguous", title,
                              facts=[fact(label("Matching series", "मिलती शृंखला"), market_title(item))
                                     for item in list(matches.values())[:5]],
                              limitations=[label("Select one exact series in Market Intelligence. This list is bounded.",
                                                 "बाज़ार मॉड्यूल में एक सटीक शृंखला चुनें। यह सूची सीमित है।")])
                     for op in operations)
    series_id = series.series_id if series else inputs.series_id
    history = seasonal = None
    if series and inputs.start_date and service.repository.state == "public":
        arguments = dict(series_id=series_id, start_date=inputs.start_date, end_date=inputs.end_date)
        if enrich or "market.historical_prices" in operations:
            try:
                history = await run_in_threadpool(service.repository.history, HistoryQuery(**arguments, limit=100))
            except HTTPException:
                pass
        if enrich or "market.seasonal_evidence" in operations:
            try:
                seasonal = await run_in_threadpool(seasonal_history, service.repository, SeasonalityQuery(**arguments))
            except HTTPException:
                pass
    context = build_market_context(series, inputs.horizon_days, daily=daily, history=history,
                                   seasonal=seasonal) if series else None
    if series:
        title = market_title(series)
    unit = (f"{series.currency} / {series.price_unit}" if series and series.price_unit_verified
            and series.currency and series.price_unit else None)
    unit_notice = note(notice("context_unverified_unit"))
    results = []
    for operation in operations:
        if operation == "market.latest_prices":
            current = context.current if context else None
            if current is None:
                results.append(evidence(operation, daily_issue, title,
                                        limitations=[label("No attributable daily observation matched the selection.",
                                                           "चयन से मेल खाती दैनिक मंडी रिपोर्ट उपलब्ध नहीं है।")]))
                continue
            row = current.observations[0]
            report = next(item for item in daily.records if item.series.series_id == series_id
                          and item.observation_date == row.observation_date)
            stale = report.days_since_observed > 0 or current.freshness.cache == "stale_fallback"
            limitations = [note(notice("context_observed_only"))]
            if not unit:
                limitations.append(unit_notice)
            if stale:
                limitations.append(label("This is an earlier report. Check the observation date before using it.",
                                         "यह पुरानी रिपोर्ट है। इस्तेमाल से पहले अवलोकन की तारीख देखें।"))
            results.append(evidence(operation, "stale" if stale else "available", title, facts=[
                fact(label("Reported modal price", "दर्ज प्रचलित भाव"), row.modal_price, unit),
                fact(label("Reported minimum", "दर्ज न्यूनतम भाव"), row.min_price, unit),
                fact(label("Reported maximum", "दर्ज अधिकतम भाव"), row.max_price, unit),
                fact(label("Currency", "मुद्रा"), series.currency),
                fact(label("Verified price denominator", "सत्यापित मूल्य इकाई"),
                     series.price_unit if series.price_unit_verified else None),
            ], sources=attributed((current.source,)), observed_at=row.observation_date,
                retrieved_at=current.freshness.retrieved_at, freshness=current.freshness.cache,
                timezone="Asia/Kolkata", limitations=limitations))
        elif operation == "market.historical_prices":
            historic = context.historical if context else None
            if historic:
                first, last = historic.first_report, historic.last_report
                delta = last.modal_price - first.modal_price
                facts = [fact(str(first.observation_date), first.modal_price, unit),
                         fact(str(last.observation_date), last.modal_price, unit),
                         fact(label("Change across the displayed reports", "दिखाई गई रिपोर्टों में बदलाव"), delta, unit),
                         fact(label("Reports on the returned page", "प्राप्त पेज की रिपोर्टें"), historic.page_observations),
                         fact(label("Reporting days in requested period", "चुनी अवधि में रिपोर्ट वाले दिन"),
                              f"{historic.window.observed_days} / {historic.window.calendar_days}")]
                results.append(evidence(operation, "available", title, facts=facts, sources=attributed(historic.sources),
                                        observed_at=last.observation_date, timezone="Asia/Kolkata", limitations=[
                                            note(notice("context_history_page")),
                                            note(notice("historical_only"))]))
            else:
                results.append(evidence(operation, "no_data" if inputs.start_date else "missing_inputs", title,
                                        limitations=[note(notice("context_public_history_unavailable")) if inputs.start_date
                                                     else label("Supply a historical date range.", "ऐतिहासिक तारीख सीमा दें।")]))
        elif operation == "market.seasonal_evidence":
            season = context.seasonal if context else None
            if season:
                results.append(evidence(operation, "available", title, observed_at=season.end,
                                        sources=attributed(season.sources), facts=[
                                            fact(label("Start date", "शुरुआत"), season.start),
                                            fact(label("Report count", "रिपोर्ट संख्या"), season.observations),
                                            fact(label("Comparable years", "तुलनीय वर्ष"),
                                                 ", ".join(map(str, season.comparable_years)) or None),
                                            fact(label("Relatively high months", "अपेक्षाकृत ऊँचे भाव के महीने"),
                                                 ", ".join(map(str, season.relative_high_months)) or None),
                                            fact(label("Relatively low months", "अपेक्षाकृत कम भाव के महीने"),
                                                 ", ".join(map(str, season.relative_low_months)) or None),
                                        ], limitations=[note(notice("historical_only")),
                                                        *(note(item) for item in season.limitations)]))
            else:
                results.append(evidence(operation, "no_data", title,
                                        limitations=[note(notice("insufficient_seasonal_evidence"))]))
        elif operation == "market.decision":
            if series_id is None:
                results.append(evidence(operation, "missing_inputs", title,
                                        limitations=[note(notice("insufficient_inputs"))]))
                continue
            decision_input = decision or DecisionRequest(series_id=series_id, horizon_days=inputs.horizon_days)
            if decision_input.series_id and decision_input.series_id != series_id:
                results.append(evidence(operation, "missing_inputs", title,
                                        limitations=[note(notice("incompatible_series"))]))
                continue
            result = await run_in_threadpool(assess_decision, decision_input, forecasts, research_visible=False)
            results.append(evidence(operation, "blocked" if result.outcome == "forecast_unavailable" else
                                    "missing_inputs" if result.outcome == "insufficient_inputs" else "available",
                                    title, facts=[fact(label("Decision assessment", "निर्णय आकलन"), note(result.explanation))],
                                    limitations=[*(note(item) for item in result.limitations),
                                                 label("No profit or sale price is guaranteed.", "लाभ या बिक्री भाव की गारंटी नहीं है।")]))
        else:
            if not series_id:
                results.append(evidence(operation, "missing_inputs", title,
                                        limitations=[label("Select the exact market series for the forecast check.",
                                                           "पूर्वानुमान जाँच के लिए सटीक मंडी शृंखला चुनें।")]))
                continue
            result = await run_in_threadpool(forecasts.get, series_id, inputs.horizon_days, research_visible=False)
            if result.status == "available":
                facts = [fact(label("Approved point estimate", "स्वीकृत अनुमान"), result.predicted_modal_price,
                              f"{result.currency} / {result.price_unit}")]
                if result.interval.status == "available":
                    facts.extend((fact(label("Interval lower bound", "अंतराल की निचली सीमा"), result.interval.lower,
                                       f"{result.currency} / {result.price_unit}"),
                                  fact(label("Interval upper bound", "अंतराल की ऊपरी सीमा"), result.interval.upper,
                                       f"{result.currency} / {result.price_unit}")))
                results.append(evidence(operation, "available", market_title(result.series), facts=facts,
                                        observed_at=result.target_date, retrieved_at=result.origin,
                                        sources=attributed(result.sources), limitations=[note(row) for row in result.limitations]))
            else:
                results.append(evidence(operation, "blocked", title, facts=[
                    fact(label("Requested horizon", "माँगी गई अवधि"), inputs.horizon_days, label("days", "दिन")),
                ], limitations=[note(row) for row in result.reasons]))
    return tuple(results)
