import { requestJson } from './client'
import type { ReadOptions } from './client'
import type { MarketFilters } from './market'
import type { Horizon } from './marketAdvanced'
import { isRecord } from './validators'

const operations = [
  'weather.forecast', 'weather.field_operation', 'weather.risk_indicators',
  'crop.catalog', 'crop.suitability', 'crop.soil_assessment', 'crop.fertilizer_guidance', 'crop.model_availability',
  'market.latest_prices', 'market.historical_prices', 'market.seasonal_evidence', 'market.forecast_availability',
  'market.decision', 'schemes.catalog', 'schemes.application_availability', 'schemes.assess_eligibility',
] as const
const statuses = ['available', 'missing_inputs', 'ambiguous', 'blocked', 'unavailable', 'no_data', 'stale'] as const

export type ModuleEvidence = {
  evidence_id: string
  operation: typeof operations[number]
  status: typeof statuses[number]
  title: string
  summary?: string | null
  facts: { label: string; value: string | null; unit: string | null }[]
  sources: { name: string; url: string | null }[]
  observed_at: string | null
  retrieved_at: string
  valid_until: string | null
  timezone: string | null
  public_place?: string | null
  freshness: string | null
  limitations: string[]
}

export type InsightSelection = MarketFilters & {
  series_id?: string
  start_date?: string
  end_date?: string
  horizon_days?: Horizon
}

const marketInsightReasons = ['unconfigured', 'configuration', 'unavailable', 'overloaded', 'timeout', 'quota',
  'request_quota', 'invalid', 'insufficient_evidence', 'market_unavailable'] as const
export type MarketInsightReason = typeof marketInsightReasons[number]

type MarketInsightReply = {
  status: 'generated' | 'no_evidence' | 'fallback'
  reason: MarketInsightReason | null
  retry_after_seconds?: number | null
  evidence: ModuleEvidence[]
  selected_evidence_ids: string[]
}

const member = (values: readonly string[], value: unknown) => typeof value === 'string' && values.includes(value)
const text = (value: unknown, bound: number) => typeof value === 'string' && value.length > 0 && value.length <= bound
const date = (value: unknown) => typeof value === 'string' && value.length <= 48 &&
  /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) && Number.isFinite(Date.parse(value))
const evidenceId = (value: unknown) => typeof value === 'string' && /^module-[a-f0-9]{32}$/.test(value)
function safeUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
  } catch {
    return false
  }
}

function isModuleEvidence(value: unknown): value is ModuleEvidence {
  return isRecord(value) && evidenceId(value.evidence_id) && member(operations, value.operation) &&
    member(statuses, value.status) && text(value.title, 300) && date(value.retrieved_at) &&
    (value.observed_at === null || date(value.observed_at)) && (value.valid_until === null || date(value.valid_until)) &&
    (value.summary == null || text(value.summary, 700)) &&
    (value.public_place == null || text(value.public_place, 80)) &&
    (value.freshness === null || text(value.freshness, 180)) && (value.timezone === null || text(value.timezone, 80)) &&
    Array.isArray(value.limitations) && value.limitations.length <= 6 && value.limitations.every((item) => text(item, 1500)) &&
    Array.isArray(value.facts) && value.facts.length <= 24 && value.facts.every((item) => isRecord(item) &&
      text(item.label, 200) && (item.value === null || text(item.value, 700)) && (item.unit === null || text(item.unit, 80))) &&
    Array.isArray(value.sources) && value.sources.length <= 5 && value.sources.every((item) => isRecord(item) &&
      text(item.name, 300) && (item.url === null || safeUrl(item.url)))
}

export function isEvidenceList(value: unknown, limit = 3): value is ModuleEvidence[] {
  return Array.isArray(value) && value.length <= limit && value.every(isModuleEvidence) &&
    new Set(value.map((item) => item.evidence_id)).size === value.length &&
    new Set(value.map((item) => item.operation)).size === value.length
}

export function isMarketInsightReply(value: unknown): value is MarketInsightReply {
  if (!isRecord(value) || !member(['generated', 'no_evidence', 'fallback'], value.status) ||
    (value.reason !== null && !member(marketInsightReasons, value.reason)) ||
    (value.retry_after_seconds != null && !(typeof value.retry_after_seconds === 'number' &&
      Number.isInteger(value.retry_after_seconds) && value.retry_after_seconds >= 1 && value.retry_after_seconds <= 86_400)) ||
    !isEvidenceList(value.evidence, 4) || !Array.isArray(value.selected_evidence_ids) ||
    value.selected_evidence_ids.length > 3 ||
    (value.status === 'generated') !== (value.selected_evidence_ids.length > 0)) return false
  const ids = new Set(value.evidence.filter((item) => item.sources.length && item.facts.length &&
    (item.status === 'available' || item.status === 'stale')).map((item) => item.evidence_id))
  return value.evidence.every((item) => item.operation.startsWith('market.')) &&
    new Set(value.selected_evidence_ids).size === value.selected_evidence_ids.length &&
    value.selected_evidence_ids.every((id) => typeof id === 'string' && ids.has(id))
}

export function generateMarketInsights(selection: InsightSelection, language: 'en' | 'hi',
  getIdToken: () => Promise<string>, options: ReadOptions,
) {
  return requestJson('/api/v1/assistant/market-insights', isMarketInsightReply, {
    ...options, method: 'POST', getIdToken,
    json: { selection, language, privacy_acknowledged: true, client_request_id: crypto.randomUUID() },
  })
}
