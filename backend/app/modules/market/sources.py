"""Reviewed source policies shared by market discovery, history and latest-price responses."""

import hashlib
from dataclasses import dataclass
from typing import Any

from .observations import stable_json
from .provider import GODL, OGD_RESOURCE, OGD_SOURCE
from .schemas import DataSource

AGMARKNET_POLICY = "https://agmarknet.gov.in/websitepolicy"
REPORT_URLS = {
    "https://agmarknet.gov.in/marketwisedailyreportinput",
    "https://agmarknet.gov.in/datewisespeccommdodityinput",
    "https://agmarknet.gov.in/PriceAndArrivals/CommoditywiseDailyReport.aspx",
}
CEDA_URL = "https://ceda.ashoka.edu.in/agmarknet"
CEDA_TERMS = "https://ceda.ashoka.edu.in/api-terms-conditions/"
CEDA_CONTRACT = "https://api.ceda.ashoka.edu.in/documentation/"
DMI_PRICE = "dmi_reported_wholesale_min_modal_max"
DMI_ATTRIBUTION = "Directorate of Marketing and Inspection (DMI), Ministry of Agriculture and Farmers Welfare"
KHANDELWAL_URL = "https://www.kaggle.com/datasets/khandelwalmanas/daily-commodity-prices-india"
KHANDELWAL_PRICE = "khandelwal_reported_wholesale_min_modal_max"
KHANDELWAL_LOCAL = "godl_local_research_with_attribution"
KHANDELWAL_TRAINING = "godl_local_research_evaluation_only"
KHANDELWAL_ATTRIBUTION = f"{DMI_ATTRIBUTION}. Compiled by Manas Khandelwal, Daily Market Prices of Commodity India, version 134."


@dataclass(frozen=True)
class Source:
    kind: str
    price_definition: str
    url: str | None
    terms: str | None
    attribution: str
    local_processing: str
    public_display: str
    redistribution: str
    model_training: str
    model_publication: str
    manifest: dict[str, Any]

    @property
    def id(self) -> str:
        return hashlib.sha256(stable_json(self.__dict__)).hexdigest()


OGD_DISPLAY_POLICY = "godl_with_attribution_and_verified_units"
DAILY_SOURCE = Source(
    "ogd_daily", DMI_PRICE, OGD_SOURCE, GODL, DMI_ATTRIBUTION,
    "allowed", OGD_DISPLAY_POLICY, "godl_with_attribution", "godl_subject_to_measurement_review",
    "godl_subject_to_attribution_review", {},
)
DAILY_ATTRIBUTION = DataSource(
    identifier=OGD_RESOURCE, kind=DAILY_SOURCE.kind, source_url=OGD_SOURCE, license_url=GODL,
    attribution=DMI_ATTRIBUTION, local_inspection=True, public_display="attributed_raw",
    redistribution="conditional_license",
)
_LOCAL_POLICIES = {
    "ogd_daily": ("allowed", {OGD_SOURCE}, GODL, DMI_ATTRIBUTION),
    "agmarknet_export": ("allowed", REPORT_URLS, AGMARKNET_POLICY, DMI_ATTRIBUTION),
    "ceda_api": ("noncommercial_under_terms", {CEDA_URL}, CEDA_TERMS,
                 "CEDA Agri Market Data (CEDA-AMD), 2000-2023; Centre for Economic Data & Analysis, Ashoka University"),
    "legacy_csv": ("owner_authorized", {None}, None, "Owner-retained original market CSV; publisher unverified"),
    "khandelwal_v134": (KHANDELWAL_LOCAL, {KHANDELWAL_URL}, GODL, KHANDELWAL_ATTRIBUTION),
}


def snapshot_source(row, *, production: bool) -> DataSource | None:
    kind = row["kind"]
    policy = _LOCAL_POLICIES.get(kind)
    if not policy:
        return None
    local_processing, urls, terms, attribution = policy
    if row["local_processing"] != local_processing or row["url"] not in urls or row["terms"] != terms:
        return None
    approved = (
        kind == "ogd_daily" and row["price_definition"] == DMI_PRICE
        and row["public_display"] == OGD_DISPLAY_POLICY and row["redistribution"] == DAILY_SOURCE.redistribution
    )
    if production and not approved:
        return None
    return DataSource(
        identifier=row["id"].hex(), kind=kind, source_url=row["url"], license_url=terms, attribution=attribution,
        local_inspection=True, public_display="approved_snapshot" if production else "restricted",
        redistribution="conditional_license" if approved else "review_required",
    )
