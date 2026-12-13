import type { Advisory, WeatherAdvisories } from '../../src/api/advisories'
import type { Coordinates } from '../../src/api/weather'
import { forecastFixture } from './weather'

// Synthetic advisory response for rendering checks only.
export function advisoryFixture(coordinates: Coordinates, now = Date.now()): WeatherAdvisories {
  const forecast = forecastFixture(coordinates)
  const start = Math.ceil(now / 3_600_000) * 3_600_000 + 1_800_000
  const at = (time: number) => new Date(time).toISOString()
  const base = {
    recommendation: 'Check the fixture conditions before planning.',
    explanation: 'The synthetic forecast reaches the rainfall screen.',
    evidence: [{ metric: 'rain_total', value: 5, unit: 'mm', soil_estimate: false }],
    missing_weather: ['soil_moisture_min'],
    limitations: ['Check field moisture before making a decision.'],
    rule_version: 1,
    sources: [{ title: 'Fixture guidance source', url: 'https://guidance.example.test/' }],
    matched_screening_thresholds: [{ metric: 'rain_total', comparison: 'gte', value: 5 }],
  } satisfies Partial<Advisory>
  const entries = [
    ['irrigation', 'caution'], ['sowing', 'potentially_favorable'], ['harvesting', 'unfavorable'],
    ['pesticide_spraying', 'caution'], ['fertilizer', 'insufficient_data'],
  ] as const

  return {
    requested_coordinates: coordinates, provider: forecast.provider, timezone: forecast.timezone,
    retrieved_at: at(now), evaluated_at: at(now),
    cache: { hit: true, age_seconds: 0, ttl_seconds: 300, expires_at: at(now + 300_000) },
    advisories: entries.map(([category, status]) => ({
      ...base, category, status, rule_id: `weather.${category}`,
      period: { start: at(start), end: at(start + 3 * 3_600_000) },
    })),
  }
}
