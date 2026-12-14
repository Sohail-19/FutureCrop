"""Compare monetary scenarios only when a released price and interval support them."""

from decimal import Decimal, ROUND_HALF_UP
from typing import Annotated, Literal

from pydantic import Field, model_validator

from .forecast_schemas import (
    Amount, AvailableInterval, ForecastResult, HorizonQuery, Notice, StrictModel,
    UnavailableForecast,
)
from .forecasts import ForecastService
from .notices import notice
from .schemas import Identity

_CENT = Decimal("0.01")
ResultAmount = Annotated[Decimal, Field(ge=0, allow_inf_nan=False)]


class EnteredPrice(StrictModel):
    amount: Amount = Field(gt=0)
    currency: str = Field(min_length=1, max_length=12)
    price_unit: str = Field(min_length=1, max_length=20)


class DecisionRequest(StrictModel):
    series_id: Identity | None = None
    horizon_days: HorizonQuery | None = None
    quantity_quintals: Amount | None = None
    storage_inr: Amount | None = None
    transport_inr: Amount | None = None
    handling_inr: Amount | None = None
    loss_percent: Amount | None = Field(default=None, le=100)
    entered_current_price: EnteredPrice | None = None

    @model_validator(mode="after")
    def series_and_horizon(self):
        if (self.series_id is None) != (self.horizon_days is None):
            raise ValueError("Supply a series and horizon together.")
        return self


class Proceeds(StrictModel):
    currency: Literal["INR"] = "INR"
    current_price_basis: Literal["user_entered", "verified_observation"] | None = None
    sell_now_gross_inr: ResultAmount | None = None
    sellable_after_wait_quintals: ResultAmount | None = None
    waiting_cost_inr: ResultAmount | None = None
    break_even_future_price_inr_per_quintal: ResultAmount | None = None
    future_gross_inr: ResultAmount | None = None
    net_difference_inr: Decimal | None = None
    downside_net_difference_inr: Decimal | None = None
    upside_net_difference_inr: Decimal | None = None


class MarketDecision(StrictModel):
    outcome: Literal[
        "sell_now_preferable", "wait_may_be_preferable", "inconclusive", "forecast_unavailable", "insufficient_inputs",
    ]
    explanation: Notice
    limitations: list[Notice]
    assumptions: DecisionRequest
    amounts: Proceeds
    forecast: ForecastResult | None = None


def _money(value: Decimal) -> Decimal:
    return value.quantize(_CENT, rounding=ROUND_HALF_UP)


def assess_decision(inputs: DecisionRequest, forecasts: ForecastService, *, research_visible: bool) -> MarketDecision:
    quote = inputs.entered_current_price
    quantity = inputs.quantity_quintals
    amounts = Proceeds()
    caveats = [notice("scenario_assumptions")]
    if quote and (quote.currency != "INR" or quote.price_unit != "quintal"):
        return MarketDecision(outcome="insufficient_inputs", explanation=notice("incompatible_series"),
                              limitations=caveats, assumptions=inputs, amounts=amounts)
    if quote and quantity:
        amounts.current_price_basis = "user_entered"
        amounts.sell_now_gross_inr = _money(quote.amount * quantity)
    expenses = (inputs.storage_inr, inputs.transport_inr, inputs.handling_inr)
    if all(expense is not None for expense in expenses):
        amounts.waiting_cost_inr = _money(sum(expenses))
    if quantity and inputs.loss_percent is not None:
        amounts.sellable_after_wait_quintals = quantity * (1 - inputs.loss_percent / 100)
    if amounts.current_price_basis and amounts.waiting_cost_inr is not None and amounts.sellable_after_wait_quintals:
        amounts.break_even_future_price_inr_per_quintal = _money(
            (quote.amount * quantity + sum(expenses)) / amounts.sellable_after_wait_quintals
        )
    if inputs.series_id is None:
        return MarketDecision(outcome="forecast_unavailable" if amounts.current_price_basis else "insufficient_inputs",
                              explanation=notice("model_unavailable" if amounts.current_price_basis else "insufficient_inputs"),
                              limitations=caveats, assumptions=inputs, amounts=amounts)
    forecast = forecasts.get(inputs.series_id, inputs.horizon_days, research_visible=research_visible)
    if isinstance(forecast, UnavailableForecast):
        return MarketDecision(outcome="forecast_unavailable", explanation=forecast.reasons[0], limitations=caveats,
                              assumptions=inputs, amounts=amounts, forecast=forecast)
    if not quantity or not amounts.sellable_after_wait_quintals or amounts.waiting_cost_inr is None:
        return MarketDecision(outcome="insufficient_inputs", explanation=notice("insufficient_inputs"), limitations=caveats,
                              assumptions=inputs, amounts=amounts, forecast=forecast)

    sellable = amounts.sellable_after_wait_quintals
    cost = sum(expenses)
    immediate = forecast.latest_observation.modal_price * quantity
    future = forecast.predicted_modal_price * sellable
    amounts.current_price_basis = "verified_observation"
    amounts.sell_now_gross_inr = _money(immediate)
    amounts.break_even_future_price_inr_per_quintal = _money((immediate + cost) / sellable)
    amounts.future_gross_inr = _money(future)
    amounts.net_difference_inr = _money(future - cost - immediate)
    if not isinstance(forecast.interval, AvailableInterval):
        return MarketDecision(outcome="inconclusive", explanation=notice("point_only"), limitations=caveats,
                              assumptions=inputs, amounts=amounts, forecast=forecast)

    downside = _money(forecast.interval.lower * sellable - cost - immediate)
    upside = _money(forecast.interval.upper * sellable - cost - immediate)
    amounts.downside_net_difference_inr, amounts.upside_net_difference_inr = downside, upside
    outcome = "wait_may_be_preferable" if downside > 0 else "sell_now_preferable" if upside < 0 else "inconclusive"
    return MarketDecision(outcome=outcome, explanation=notice(outcome), limitations=caveats,
                          assumptions=inputs, amounts=amounts, forecast=forecast)
