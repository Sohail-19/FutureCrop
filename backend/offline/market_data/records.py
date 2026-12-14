"""Offline acquisition coverage screening."""

from collections import Counter, defaultdict
from datetime import date

from app.modules.market.observations import FILTER_FIELDS, Observation, name_key

_SERIES_FIELDS = (*FILTER_FIELDS, "market_id", "currency", "price_unit")


class Coverage:
    def __init__(self):
        self.series = defaultdict(dict)
        self.series_counts = Counter()
        self.duplicates = 0
        self.missing = Counter()
        self.rejected = Counter()
        self.geography = {key: set() for key in ("states", "districts", "markets", "commodities", "varieties", "grades")}
        self.earliest: date | None = None
        self.latest: date | None = None
        self.observations = 0

    def add(self, row: Observation) -> None:
        self.observations += 1
        series_key = tuple(name_key(value) if isinstance(value, str) else None for value in
                           (getattr(row, field) for field in _SERIES_FIELDS))
        self.series_counts[series_key] += 1
        state, district, market, commodity, variety, grade, market_id, _, _ = series_key
        self.geography["states"].add(state)
        self.geography["districts"].add((state, district))
        self.geography["markets"].add((state, district, market, market_id))
        self.geography["commodities"].add(commodity)
        if variety:
            self.geography["varieties"].add(variety)
        if grade:
            self.geography["grades"].add(grade)
        for field in ("variety", "grade", "market_id", "price_unit", "min_price", "max_price", "arrival_quantity", "arrival_unit"):
            if getattr(row, field) is None:
                self.missing[field] += 1
        day = row.observation_date
        self.earliest = min(self.earliest or day, day)
        self.latest = max(self.latest or day, day)
        days = self.series[series_key]
        prices = days.setdefault(day, set())
        values = (row.min_price, row.modal_price, row.max_price, row.arrival_quantity, row.arrival_unit)
        if values in prices:
            self.duplicates += 1
        prices.add(values)

    def summary(self) -> dict:
        series = []
        conflicts = 0
        candidates = []
        for key, days in sorted(self.series.items(), key=lambda item: tuple(value or "" for value in item[0])):
            key_fields = dict(zip(_SERIES_FIELDS, key, strict=True))
            dates = sorted(days)
            missing_days = (dates[-1] - dates[0]).days + 1 - len(dates)
            longest_gap = max(((after - before).days - 1 for before, after in zip(dates, dates[1:])), default=0)
            conflict_days = sum(len(values) > 1 for values in days.values())
            conflicts += conflict_days
            report = {
                "series": key_fields, "observations": self.series_counts[key],
                "distinct_observations": sum(map(len, days.values())), "reporting_days": len(dates),
                "first_day": dates[0], "last_day": dates[-1], "missing_calendar_days": missing_days,
                "longest_gap_days": longest_gap, "conflicting_dates": conflict_days,
            }
            series.append(report)
            if (len(dates) >= 300 and (dates[-1] - dates[0]).days >= 730 and longest_gap <= 45
                    and not conflict_days and all(key_fields[field] for field in ("variety", "grade", "price_unit"))
                    and all(key_fields[field] not in {"other", "unknown", "unspecified"} for field in ("variety", "grade"))):
                candidates.append(key_fields)
        return {
            "received_rows": self.observations + sum(self.rejected.values()),
            "validated_rows": self.observations,
            "first_day": self.earliest, "last_day": self.latest,
            **{key: len(values) for key, values in self.geography.items()},
            "rejected_rows": dict(self.rejected), "missing_fields": dict(self.missing),
            "duplicate_rows": self.duplicates, "conflicting_series_dates": conflicts,
            "series": series, "candidate_series": candidates,
        }
