"""Bounded execution of the Assistant's allowlisted, read-only domain operations."""

import asyncio
import re
from dataclasses import replace

from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool

from ..schemes.service import CatalogUnavailable
from .catalog_tools import crop_result, schemes_result
from .evidence import evidence, localized
from .knowledge_records.terminology import STATES, phrase_present, process_query, words
from .market_tools import market_evidence
from .module_contracts import MarketInputs, ToolInputs
from .module_routing import select_tools
from .weather_tools import weather_results

TOOL_TIMEOUT_SECONDS = 10
_MARKET_PLACE = re.compile(r"\b(?:in|at|from)\s+([a-z][a-z '-]{1,36}?)\s+(?:mandi|market)\b", re.I)


class AgriculturalTools:
    def __init__(self, weather, market, forecasts, schemes):
        self.weather = weather
        self.market = market
        self.forecasts = forecasts
        self.schemes = schemes
        self._capacity = asyncio.Semaphore(4)

    async def run(self, query, request, supplied, applied, owner, language):
        inputs = supplied or ToolInputs()
        plan = select_tools(query, request, inputs)
        if applied and applied.weather_place and applied.topic == "weather":
            bag = " " + " ".join(words(query.original)) + " "
            follow_up = phrase_present(bag, "there|same place|and tomorrow|और कल|aur kal|वहाँ|wahan")
            if follow_up and not plan.operations:
                plan = select_tools(process_query(request.question), request, inputs)
            if not (plan.place or inputs.weather_location or inputs.coordinates or inputs.use_farm_location):
                plan = replace(plan, place=applied.weather_place)
        groups = {}
        for op in plan.operations:
            groups.setdefault(op.split(".")[0], []).append(op)
        # Explicit turn context takes precedence over inherited or farm defaults.
        crops = query.crops or ((request.crop,) if request.crop else ())
        state = query.states[0] if len(query.states) == 1 else request.region.state if not query.states and request.region else None

        async def execute(group, operations):
            if group == "weather":
                return await weather_results(self.weather, operations, inputs, plan, language, applied, crops, state, owner)
            if group == "market":
                match = _MARKET_PLACE.search(query.original)
                # A place mentioned in text is treated as a district search, never an exact market match.
                selection = inputs.market or MarketInputs(
                    district=match[1].strip().title() if match else None,
                    state=STATES[state].split("|", 1)[0].title() if state in STATES else None,
                    commodity=crops[0].title() if len(crops) == 1 else None,
                    series_id=inputs.decision.series_id if inputs.decision else None,
                    horizon_days=inputs.decision.horizon_days or 7 if inputs.decision else 7,
                )
                return await market_evidence(self.market, self.forecasts, operations, selection, language,
                                             decision=inputs.decision)
            if group == "crop":
                return tuple(crop_result(op, inputs, applied, crops, state, language) for op in operations)
            if group == "schemes":
                return await run_in_threadpool(lambda: tuple(schemes_result(
                    self.schemes, op, query.original, inputs, language, state, plan.irrigation_scheme,
                ) for op in operations))
            raise AssertionError("Unregistered agricultural module")

        async def bounded(group, operations):
            try:
                async with asyncio.timeout(TOOL_TIMEOUT_SECONDS):
                    async with self._capacity:
                        return await execute(group, operations)
            except (TimeoutError, HTTPException, CatalogUnavailable):
                return tuple(evidence(op, "unavailable", localized(language, "Module evidence unavailable",
                                      "मॉड्यूल के साक्ष्य उपलब्ध नहीं हैं।")) for op in operations)

        results = await asyncio.gather(*(bounded(group, operations) for group, operations in groups.items()))
        return tuple(result for group in results for result in group)

    async def market_insights(self, selection, language):
        async with asyncio.timeout(TOOL_TIMEOUT_SECONDS):
            async with self._capacity:
                return await market_evidence(self.market, self.forecasts, (
                    "market.latest_prices", "market.historical_prices", "market.seasonal_evidence",
                    "market.forecast_availability",
                ), selection, language, enrich=True)
