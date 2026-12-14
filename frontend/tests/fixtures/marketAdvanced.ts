// Controlled evidence for tests only. These values are not market forecasts or observations.
import type { AvailableMarketForecast, ForecastStatus, MarketNotice, MarketSeasonality } from '../../src/api/marketAdvanced'
import { compatibleFixture, dailySource, datasetVersion, historySource } from './market'

export const testNotice = (code: string, english: string, hindi = 'परीक्षण सूचना।'): MarketNotice => ({
  key: 'market.evidence.' + code, params: {}, english, hindi,
})

export const blockedStatus: ForecastStatus = {
  registry: 'loaded', registered_models: 21, evaluated_models: 21, release_reviewed_models: 0,
  production_release_eligible_models: 0, currently_forecastable_models: 0, models: [],
  reasons: [testNotice('release_not_approved', 'This model has no production release approval.')],
}

export const forecastFixture: AvailableMarketForecast = {
  status: 'available', series: compatibleFixture, horizon_days: 3, origin: '2026-12-14T00:00:00+05:30',
  target_date: '2026-12-17', predicted_modal_price: '2570.00', currency: 'INR', price_unit: 'quintal',
  latest_observation: {
    date: '2026-12-13', modal_price: '2000.00', first_published_at: '2026-12-13T16:00:00+05:30',
    version_published_at: '2026-12-13T18:00:00+05:30', age_days: 1, max_age_days: 4,
  },
  model_id: '1'.repeat(64), model_version: '2'.repeat(64), model_name: 'trailing_mean_7', model_type: 'moving_average',
  evaluation: {
    test_count: 40, test_first_origin: '2026-10-23', test_last_target: '2026-12-03', mae: '90',
    rmse: '115', reference_baseline: 'last_observed', reference_mae: '95', best_naive_mae: '90',
    fit_median: '2450', material_shift: false,
  },
  sources: [{ ...dailySource, public_display: 'approved_snapshot' }],
  interval: {
    status: 'available', lower: '2450', upper: '2690', nominal_coverage: '0.80', independent_coverage: '0.825',
    calibration_observations: 40, independent_observations: 40,
    limitation: testNotice('interval_estimate', 'Actual prices can fall outside these bounds.'),
  },
  limitations: [testNotice('forecast_estimate', 'Actual sale proceeds vary.')],
}

export const approvedStatus: ForecastStatus = {
  ...blockedStatus, release_reviewed_models: 1, production_release_eligible_models: 1, currently_forecastable_models: 1,
  reasons: [], models: [{
    evidence_stage: 'release_reviewed', model_id: forecastFixture.model_id, version: forecastFixture.model_version,
    model_name: forecastFixture.model_name, model_type: forecastFixture.model_type, series: forecastFixture.series,
    horizon_days: 3, training_first_date: '2025-12-01', training_last_date: '2026-08-31',
    latest_evaluated_observation: '2026-12-03', dataset_version: datasetVersion, dataset_sha256: '3'.repeat(64),
    artifact_sha256: '4'.repeat(64), source_eligibility: 'official_source_review_required',
    evaluation: forecastFixture.evaluation, calibration: null, production_release_eligible: true,
    currently_forecastable: true, release_blockers: [],
  }],
}

export const seasonFixture: MarketSeasonality = {
  status: 'descriptive', dataset_version: datasetVersion, series: compatibleFixture, start_date: '2023-01-01',
  end_date: '2024-12-31', observations: 504, calendar_days: 731, reporting_fraction: .6895, sources: [historySource],
  monthly: [2023, 2024].flatMap((year) => Array.from({ length: 12 }, (_, index) => ({
    period: year + '-' + String(index + 1).padStart(2, '0'), year, month: index + 1,
    count: 21, calendar_days: new Date(Date.UTC(year, index + 1, 0)).getUTCDate(), reporting_fraction: .68,
    median: '2200', q25: '1800', q75: '2500', minimum: '1300', maximum: '2800',
  }))),
  comparable_years: [2023, 2024].map((year) => ({ year, reference_median: '2100',
    monthly_deviations: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, i >= 6 ? '100' : '-100'])) })),
  relative_high_months: [7, 8, 9, 10], relative_low_months: [1, 2, 3, 4], recurring_pattern_validated: false,
  limitations: [testNotice('historical_only', 'Future recurrence remains unverified.')],
}

export function decisionFixture(inputs: Record<string, unknown>) {
  return {
    outcome: inputs.series_id ? 'wait_may_be_preferable' : 'forecast_unavailable',
    explanation: inputs.series_id ? testNotice('wait_may_be_preferable', 'Waiting may be preferable under the supplied assumptions.') :
      testNotice('model_unavailable', 'No approved forecast is available.'),
    assumptions: { entered_current_price: null, series_id: null, horizon_days: null, ...inputs },
    limitations: [testNotice('scenario_assumptions', 'Actual prices and proceeds can differ.')],
    amounts: {
      currency: 'INR', current_price_basis: inputs.series_id ? 'verified_observation' : 'user_entered',
      sell_now_gross_inr: '20000.00', sellable_after_wait_quintals: '9.5', waiting_cost_inr: '800.00',
      break_even_future_price_inr_per_quintal: '2189.47',
      future_gross_inr: inputs.series_id ? '24415.00' : null, net_difference_inr: inputs.series_id ? '3615.00' : null,
      downside_net_difference_inr: inputs.series_id ? '2475.00' : null, upside_net_difference_inr: inputs.series_id ? '4755.00' : null,
    },
    forecast: inputs.series_id ? forecastFixture : null,
  }
}
