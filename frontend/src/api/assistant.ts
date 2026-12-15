import { requestJson } from './client'
import type { ReadOptions } from './client'
import { isRecord } from './validators'

export const answerLanguages = ['auto', 'en', 'hi', 'hinglish'] as const
export type AnswerLanguage = typeof answerLanguages[number]
type ReplyLanguage = Exclude<AnswerLanguage, 'auto'>

const states = ['configured', 'disabled', 'unconfigured', 'knowledge_unavailable'] as const
const outcomes = [
  'answered', 'mixed', 'greeting', 'navigation', 'live_data_required', 'additional_information_required',
  'limited_evidence', 'privacy', 'safety', 'emergency', 'policy',
] as const
const hazards = ['pesticides', 'fertilizer_dosage', 'chemical_mixing', 'disease_treatment', 'severe_weather',
  'financial_decisions', 'government_eligibility'] as const
export type AssistantHazard = typeof hazards[number]
const geographyScopes = ['international', 'national', 'state', 'agro_climatic', 'unknown'] as const
const modulePaths = { weather: '/weather', crop: '/crop', market: '/market', schemes: '/schemes' } as const

export type ChatAvailability = { status: typeof states[number]; max_input_chars: number; timeout_seconds: number }
export type Citation = {
  citation_id: string
  title: string
  publisher: string
  url: string
  verified_on: string
  verification: 'publisher_page' | 'indexed_publisher_extract'
  geography: { scope: typeof geographyScopes[number]; countries: string[]; states: string[]; regions: string[] }
  limitations: string[]
  locators: { page: number | null; section: string | null; heading: string | null }[]
  review_required: boolean
}
type Claim = {
  evidence_id: string
  text: string
  citation_ids: string[]
  limitations: string[]
  crops: string[]
  scope: 'general_background' | 'matched_region' | 'check_local_applicability'
  safety: AssistantHazard[]
}
export type ChatReply = {
  status: typeof outcomes[number]
  language: ReplyLanguage
  message: string | null
  claims: Claim[]
  citations: Citation[]
  safety: AssistantHazard[]
  missing_inputs: string[]
  module_links: { module: keyof typeof modulePaths; path: typeof modulePaths[keyof typeof modulePaths] }[]
}

const member = <T extends string>(items: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && items.some((item) => item === value)
const stringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string')
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 1500
const sourceId = (value: unknown) => typeof value === 'string' && /^src-[a-f0-9]{24}$/.test(value)

function officialLink(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
  } catch {
    return false
  }
}

function isCitation(value: unknown): value is Citation {
  if (!isRecord(value) || !sourceId(value.citation_id) || !isText(value.title) || !isText(value.publisher) ||
      !officialLink(value.url) || typeof value.verified_on !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value.verified_on) || !Number.isFinite(Date.parse(value.verified_on)) ||
      !member(['publisher_page', 'indexed_publisher_extract'], value.verification) ||
      !isRecord(value.geography) || !member(geographyScopes, value.geography.scope) ||
      !stringList(value.geography.countries) || !stringList(value.geography.states) || !stringList(value.geography.regions) ||
      !stringList(value.limitations) || typeof value.review_required !== 'boolean' || !Array.isArray(value.locators)) return false
  if (value.verification === 'indexed_publisher_extract' && value.locators.length > 0) return false
  return value.locators.every((item) => isRecord(item) &&
    (item.page === null || (typeof item.page === 'number' && Number.isInteger(item.page) && item.page > 0)) &&
    (item.section === null || isText(item.section)) && (item.heading === null || isText(item.heading)))
}

function isClaim(value: unknown): value is Claim {
  return isRecord(value) && isText(value.evidence_id) && isText(value.text) &&
    stringList(value.citation_ids) && value.citation_ids.length > 0 && value.citation_ids.every(sourceId) &&
    stringList(value.limitations) && stringList(value.crops) && Array.isArray(value.safety) && value.safety.every((item) => member(hazards, item)) &&
    member(['general_background', 'matched_region', 'check_local_applicability'], value.scope)
}

function isChatReply(value: unknown): value is ChatReply {
  if (!isRecord(value) || !member(outcomes, value.status) || !member(['en', 'hi', 'hinglish'], value.language) ||
      (value.message !== null && !isText(value.message)) ||
      !Array.isArray(value.claims) || value.claims.length > 3 || !value.claims.every(isClaim) ||
      !Array.isArray(value.citations) || value.citations.length > 36 || !value.citations.every(isCitation) ||
      !Array.isArray(value.safety) || !value.safety.every((item) => member(hazards, item)) || !stringList(value.missing_inputs) || !Array.isArray(value.module_links)) return false
  if ((value.status === 'answered' || value.status === 'mixed') !== (value.claims.length > 0)) return false
  const known = new Set(value.citations.map((item) => item.citation_id))
  return known.size === value.citations.length && value.claims.every((item) => item.citation_ids.every((id) => known.has(id))) &&
    value.module_links.every((item) => isRecord(item) && member(Object.keys(modulePaths) as (keyof typeof modulePaths)[], item.module) &&
      modulePaths[item.module] === item.path)
}

function isAvailability(data: unknown): data is ChatAvailability {
  return isRecord(data) && member(states, data.status) &&
    typeof data.max_input_chars === 'number' && Number.isInteger(data.max_input_chars) &&
    data.max_input_chars >= 64 && data.max_input_chars <= 512 &&
    typeof data.timeout_seconds === 'number' && Number.isInteger(data.timeout_seconds) &&
    data.timeout_seconds >= 2 && data.timeout_seconds <= 45
}

export function getAssistantAvailability(options?: ReadOptions) {
  return requestJson('/api/v1/assistant/chat/status', isAvailability, options)
}

export function sendAssistantQuestion(
  question: string, language: AnswerLanguage, requestId: string, getIdToken: () => Promise<string>, options: ReadOptions,
) {
  return requestJson('/api/v1/assistant/chat', isChatReply, {
    ...options, method: 'POST', getIdToken,
    json: { question, language, client_request_id: requestId, privacy_acknowledged: true },
  })
}
