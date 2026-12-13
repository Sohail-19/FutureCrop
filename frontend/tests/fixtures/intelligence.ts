import { advisoryCategories } from '../../src/api/advisories'
import type { Coordinates } from '../../src/api/weather'
import type { IntelligenceQuery, WeatherIntelligence } from '../../src/api/weatherIntelligence'
import { advisoryFixture } from './advisories'

const cropCatalog = [
  { id: 'rice', label: 'Rice', stages: [{ id: 'flowering', label: 'Flowering' }] },
  { id: 'wheat', label: 'Wheat', stages: [{ id: 'grain-filling', label: 'Grain filling' }] },
  { id: 'potato', label: 'Potato', stages: [{ id: 'tuber-bulking', label: 'Tuber bulking' }] },
]

export function intelligenceSelection(url: URL): IntelligenceQuery {
  return {
    activity: advisoryCategories.find((category) => category === url.searchParams.get('activity')) ?? 'harvesting',
    crop: url.searchParams.get('crop') ?? undefined, stage: url.searchParams.get('stage') ?? undefined,
  }
}

// Synthetic weather intelligence for UI verification only.
export function intelligenceFixture(coordinates: Coordinates, selection: IntelligenceQuery, now = Date.now()): WeatherIntelligence {
  const { activity, crop, stage } = selection
  const { advisories, ...snapshot } = advisoryFixture(coordinates, now)
  const baseWindow = advisories.find((item) => item.category === activity)!
  const duration = activity === 'harvesting' || activity === 'pesticide_spraying' ? 3 : 24
  const start = baseWindow.period!.start
  const period = { start, end: new Date(Date.parse(start) + 3_600_000 * duration).toISOString() }
  const base = {
    title: 'Fixture crop guidance', recommendation: 'Check the fixture field before planning.',
    explanation: 'Synthetic forecast evidence for rendering.', period,
    evidence: [{ label: 'Highest wind gust', value: 45, unit: 'km/h' as const }],
    limitations: ['Use field observations.'], missing_inputs: [],
    rule_id: 'weather.fixture', rule_version: 1 as const, sources: baseWindow.sources,
  }
  const selected = cropCatalog.find(({ id }) => id === crop)
  const growth = selected?.stages.find(({ id }) => id === stage)
  return {
    ...snapshot, forecast_hours: 46,
    planner: { activity, duration_hours: duration, assessed_windows: 22, incomplete_windows: 1,
      windows: [{ ...baseWindow, period, duration_hours: duration, rank: 1 }] },
    crop_catalog: cropCatalog,
    crop_guidance: { ...base, crop: crop ?? null, stage: stage ?? null,
      title: growth ? `${selected?.label} · ${growth.label}` : 'General crop-weather guidance',
      status: growth ? 'stage_guidance' : 'general_weather' },
    disease_indicators: crop === 'potato' ? [{ ...base, title: 'Potato late blight', crop, disease: 'late_blight',
      status: stage ? 'conditions_conducive' : 'insufficient_data' }] : [],
    hazards: [{ ...base, title: 'Strong wind or gusts', hazard: 'strong_wind', status: 'forecast_indicator' }],
    incomplete_hazards: [],
  }
}
