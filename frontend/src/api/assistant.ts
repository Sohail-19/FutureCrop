import { requestJson } from './client'
import { clientError } from './errors'
import type { ReadOptions } from './client'
import { isEvidenceList } from './moduleEvidence'
import type { InsightSelection, ModuleEvidence } from './moduleEvidence'
import type { SuitabilityRequest } from './crop'
import type { Facts } from './schemes'
import { isRecord } from './validators'

export const answerLanguages = ['auto', 'en', 'hi', 'hinglish'] as const
export type AnswerLanguage = typeof answerLanguages[number]
type ReplyLanguage = Exclude<AnswerLanguage, 'auto'>

const states = ['configured', 'disabled', 'unconfigured', 'knowledge_unavailable'] as const
const outcomes = [
  'answered', 'mixed', 'greeting', 'navigation', 'live_data_required', 'additional_information_required',
  'limited_evidence', 'privacy', 'safety', 'emergency', 'policy', 'clarification', 'context_updated', 'module_answer',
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
export const contextFields = ['crop', 'state', 'topic', 'stage', 'season', 'soil_type', 'irrigation_method'] as const
type ContextField = typeof contextFields[number]
export type AppliedContext = Partial<Record<ContextField, string | null>> & {
  provenance: Partial<Record<ContextField, 'current' | 'conversation' | 'farm'>>
  missing: ContextField[]
  farm: 'off' | 'applied' | 'no_relevant_fields' | 'unavailable'
}
export type ConversationSummary = { id: string; title: string | null; created_at: string; updated_at: string; turn_count: number }
export type SavedTurn = { id: string; question: string; answer: ChatReply; created_at: string; review_citations: string[] }
export type HistoryPage = { items: ConversationSummary[]; next_after: string | null }
export type ConversationPage = { conversation: ConversationSummary; turns: SavedTurn[]; next_before: number | null }
export type ChatToolInputs = {
  use_farm_location?: boolean
  weather_location?: string
  crop_site?: SuitabilityRequest
  market?: InsightSelection
  scheme_id?: string
  eligibility?: Facts
}
export type ChatMode = { conversation_id?: string; temporary_id?: string; use_farm_context?: boolean; save_only?: boolean; tools?: ChatToolInputs }

export type ChatReply = {
  status: typeof outcomes[number]
  context?: AppliedContext | null
  persistence?: 'temporary' | 'saved' | 'not_saved'
  conversation_title?: string | null
  save_retryable?: boolean
  narration_id?: string
  language: ReplyLanguage
  message: string | null
  tool_results?: ModuleEvidence[]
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

function isContext(value: unknown): value is AppliedContext {
  if (!isRecord(value) || !isRecord(value.provenance) || !Array.isArray(value.missing) ||
      !value.missing.every((field) => member(contextFields, field)) ||
      !member(['off', 'applied', 'no_relevant_fields', 'unavailable'], value.farm)) return false
  return contextFields.every((field) => value[field] === null || (isText(value[field]) && value[field].length <= 48)) &&
    Object.entries(value.provenance).every(([field, origin]) => member(contextFields, field) &&
      member(['current', 'conversation', 'farm'], origin))
}

function isChatReply(value: unknown): value is ChatReply {
  if (!isRecord(value) || !member(outcomes, value.status) || !member(['en', 'hi', 'hinglish'], value.language) ||
      (value.message !== null && !isText(value.message)) ||
      (value.context != null && !isContext(value.context)) ||
      (value.persistence !== undefined && !member(['saved', 'temporary', 'not_saved'], value.persistence)) ||
      (value.conversation_title != null && !isText(value.conversation_title)) ||
      (value.save_retryable !== undefined && typeof value.save_retryable !== 'boolean') ||
      (value.narration_id !== undefined && !uuid(value.narration_id)) ||
      (value.tool_results !== undefined && !isEvidenceList(value.tool_results)) ||
      !Array.isArray(value.claims) || value.claims.length > 3 || !value.claims.every(isClaim) ||
      !Array.isArray(value.citations) || value.citations.length > 36 || !value.citations.every(isCitation) ||
      !Array.isArray(value.safety) || !value.safety.every((item) => member(hazards, item)) || !stringList(value.missing_inputs) || !Array.isArray(value.module_links)) return false
  if ((value.status === 'answered' || value.status === 'mixed') !== (value.claims.length > 0)) return false
  if (value.status === 'module_answer' && (!isEvidenceList(value.tool_results) || !value.tool_results.length)) return false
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
  question: string, language: AnswerLanguage, requestId: string, getIdToken: () => Promise<string>, options: ReadOptions, mode: ChatMode = {},
) {
  return requestJson('/api/v1/assistant/chat', isChatReply, {
    ...options, method: 'POST', getIdToken,
    json: { question, language, client_request_id: requestId, privacy_acknowledged: true, ...mode },
  })
}

const historyPath = '/api/v1/assistant/conversations'
const uuid = (value: unknown): value is string => typeof value === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)

export async function getAssistantSpeech(answer: { narration_id: string } | { conversation_id: string; turn_id: string },
  getIdToken: () => Promise<string>, signal: AbortSignal) {
  const { audio_base64 } = await requestJson('/api/v1/assistant/chat/speech',
    (value): value is { audio_base64: string } => isRecord(value) && typeof value.audio_base64 === 'string' &&
      value.audio_base64.length > 60 && value.audio_base64.length <= 3_841_368 && value.audio_base64.startsWith('UklGR'), {
      method: 'POST', getIdToken, signal, timeoutMs: 30_000,
      json: { ...answer, privacy_acknowledged: true },
    })
  try {
    const decoded = atob(audio_base64)
    if (decoded.slice(0, 4) !== 'RIFF' || decoded.slice(8, 12) !== 'WAVE') throw clientError('invalid_response')
    const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0))
    return new Blob([bytes], { type: 'audio/wav' })
  } catch {
    throw clientError('invalid_response')
  }
}
const timestamp = (value: unknown) => typeof value === 'string' && value.length <= 48 && Number.isFinite(Date.parse(value))

function isConversation(value: unknown): value is ConversationSummary {
  return isRecord(value) && uuid(value.id) && (value.title === null || (isText(value.title) && value.title.length <= 80)) &&
    timestamp(value.created_at) && timestamp(value.updated_at) && typeof value.turn_count === 'number' &&
    Number.isInteger(value.turn_count) && value.turn_count >= 0 && value.turn_count <= 24
}

function isHistoryPage(value: unknown): value is HistoryPage {
  return isRecord(value) && Array.isArray(value.items) && value.items.length <= 10 && value.items.every(isConversation) &&
    (value.next_after === null || uuid(value.next_after))
}

function isSavedTurn(value: unknown): value is SavedTurn {
  if (!isRecord(value) || !uuid(value.id) || !isText(value.question) || value.question.length > 512 ||
      !timestamp(value.created_at) || !isChatReply(value.answer) || !stringList(value.review_citations)) return false
  const ids = new Set(value.answer.citations.map((ref) => ref.citation_id))
  return value.review_citations.every((id) => ids.has(id))
}

function isConversationPage(value: unknown): value is ConversationPage {
  return isRecord(value) && isConversation(value.conversation) && Array.isArray(value.turns) && value.turns.length <= 10 &&
    value.turns.every(isSavedTurn) && (value.next_before === null || (typeof value.next_before === 'number' &&
      Number.isInteger(value.next_before) && value.next_before > 0 && value.next_before <= 24))
}

type PrivateRequest = ReadOptions & { getIdToken: () => Promise<string> }

export function listConversations(options: PrivateRequest, after?: string) {
  return requestJson(historyPath, isHistoryPage, { ...options, query: { after } })
}

export function createConversation(options: PrivateRequest) {
  return requestJson(historyPath, isConversation, { ...options, method: 'POST' })
}

export function getConversation(id: string, options: PrivateRequest, before?: number) {
  return requestJson(historyPath + '/' + id, isConversationPage, { ...options, query: { before } })
}

export function renameConversation(id: string, title: string, options: PrivateRequest) {
  return requestJson(historyPath + '/' + id, isConversation, { ...options, method: 'PATCH', json: { title } })
}

export function deleteConversation(id: string, options: PrivateRequest) {
  return requestJson(historyPath + '/' + id, (value): value is { deleted: true } => isRecord(value) && value.deleted === true,
    { ...options, method: 'DELETE' })
}
