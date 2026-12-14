PRAGMA foreign_keys = ON;
PRAGMA user_version = 1;

CREATE TABLE dataset_versions (
    id TEXT PRIMARY KEY, schema_version INTEGER NOT NULL, built_at TEXT NOT NULL, as_of_date TEXT NOT NULL
);
CREATE TABLE data_sources (
    id BLOB PRIMARY KEY, kind TEXT NOT NULL, price_definition TEXT NOT NULL, url TEXT, terms TEXT,
    attribution TEXT NOT NULL, local_processing TEXT NOT NULL, public_display TEXT NOT NULL,
    redistribution TEXT NOT NULL, model_training TEXT NOT NULL, model_publication TEXT NOT NULL,
    manifest TEXT NOT NULL
);
CREATE TABLE locations (id BLOB PRIMARY KEY, state TEXT NOT NULL, district TEXT NOT NULL);
CREATE TABLE markets (
    id BLOB PRIMARY KEY, location_id BLOB NOT NULL REFERENCES locations, name TEXT NOT NULL,
    provider_namespace TEXT, provider_market_id TEXT
);
CREATE TABLE commodities (id BLOB PRIMARY KEY, name TEXT NOT NULL, provider_namespace TEXT, provider_commodity_id TEXT);
CREATE TABLE varieties (id BLOB PRIMARY KEY, commodity_id BLOB NOT NULL REFERENCES commodities, name TEXT);
CREATE TABLE grades (id BLOB PRIMARY KEY, name TEXT);
CREATE TABLE series (
    id BLOB PRIMARY KEY, market_id BLOB NOT NULL REFERENCES markets, commodity_id BLOB NOT NULL REFERENCES commodities,
    variety_id BLOB NOT NULL REFERENCES varieties, grade_id BLOB NOT NULL REFERENCES grades,
    currency TEXT, price_unit TEXT, price_definition TEXT NOT NULL,
    verified_unit INTEGER NOT NULL, identified_variety_and_grade INTEGER NOT NULL
);
CREATE TABLE source_records (
    id INTEGER PRIMARY KEY, source_id BLOB NOT NULL REFERENCES data_sources, raw_file TEXT NOT NULL,
    raw_row INTEGER NOT NULL, original_fields TEXT NOT NULL, series_id BLOB REFERENCES series,
    observed_on TEXT, UNIQUE (source_id, raw_file, raw_row)
);
CREATE TABLE market_prices (
    series_id BLOB NOT NULL REFERENCES series, observed_on TEXT NOT NULL, min_price TEXT,
    modal_price TEXT NOT NULL, max_price TEXT, arrival_quantity TEXT, arrival_unit TEXT,
    PRIMARY KEY (series_id, observed_on)
);
CREATE TABLE observation_provenance (
    source_record_id INTEGER PRIMARY KEY REFERENCES source_records, series_id BLOB NOT NULL, observed_on TEXT NOT NULL,
    FOREIGN KEY (series_id, observed_on) REFERENCES market_prices
);
CREATE TABLE quality_findings (
    source_record_id INTEGER NOT NULL REFERENCES source_records, code TEXT NOT NULL, reason TEXT NOT NULL,
    PRIMARY KEY (source_record_id, code)
);
CREATE TABLE series_coverage (
    series_id BLOB PRIMARY KEY REFERENCES series, observations INTEGER NOT NULL, first_date TEXT, last_date TEXT,
    latest_display INTEGER NOT NULL, historical_visualization INTEGER NOT NULL, seasonal_analysis INTEGER NOT NULL,
    forecast_evaluation INTEGER NOT NULL, statistics TEXT NOT NULL
);

CREATE INDEX locations_state_district ON locations (state, district);
CREATE INDEX locations_district ON locations (district);
CREATE INDEX markets_location_name ON markets (location_id, name);
CREATE INDEX markets_name ON markets (name);
CREATE INDEX commodities_name ON commodities (name);
CREATE INDEX varieties_name ON varieties (name);
CREATE INDEX grades_name ON grades (name);
CREATE INDEX series_market_commodity_variety_grade ON series (market_id, commodity_id, variety_id, grade_id);
CREATE INDEX series_commodity ON series (commodity_id);
CREATE INDEX series_variety_grade ON series (variety_id, grade_id);
CREATE INDEX series_grade ON series (grade_id);
CREATE INDEX market_prices_date ON market_prices (observed_on, series_id);
CREATE INDEX source_records_series_date ON source_records (series_id, observed_on);
CREATE INDEX quality_findings_code ON quality_findings (code);
