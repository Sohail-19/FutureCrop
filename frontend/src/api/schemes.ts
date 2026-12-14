import { requestJson } from './client'
import type { ReadOptions } from './client'
import type { areaUnits } from './profiles'
import { isRecord } from './validators'

const base = '/api/v1/schemes'
const scopes = ['central', 'state'] as const
const categories = ['income_support', 'insurance', 'credit', 'irrigation', 'soil_health', 'pension',
  'infrastructure', 'horticulture', 'mechanization', 'energy', 'crop_support'] as const
const statuses = ['active', 'season_ended', 'review_required'] as const
const windows = ['open', 'closed', 'unverified', 'local_schedule', 'no_direct_application'] as const
const coverage = ['national', 'notified_areas', 'selected_states'] as const
const benefitKinds = ['fixed_payment', 'percentage_subsidy', 'maximum_assistance', 'subsidy',
  'credit_facility', 'insurance_coverage', 'nonfinancial'] as const
const basis = ['per_year', 'per_month', 'per_hectare', 'per_project', 'indicative_unit_cost'] as const
export const assessmentFields = ['residence_state', 'farm_state', 'farmer_category', 'age_years', 'land_tenure',
  'landholding_hectares', 'crop', 'irrigation_available', 'income_taxpayer', 'scheme_participation'] as const
const groupStates = ['potentially_eligible', 'more_information_required', 'official_verification_required',
  'information_requires_review', 'conditions_not_met'] as const
const resultStates = ['satisfied', 'not_satisfied', 'missing', 'official_verification'] as const
const roles = ['required', 'alternative', 'exclusion', 'official_check'] as const
const sourceLanguages = ['en', 'hi', 'mr', 'pa', 'multilingual'] as const
const operators = ['one_of', 'at_least', 'at_most', 'equals'] as const
const stages = ['check', 'prepare', 'register', 'submit', 'verify', 'track', 'contact'] as const
const channels = ['online', 'offline', 'bank', 'department', 'state_implementation'] as const
const linkKinds = ['registration', 'direct_application', 'portal', 'status'] as const
const documentContexts = ['condition', 'state_or_component'] as const

type ValueOf<T extends readonly string[]> = T[number]
export type Bilingual = { en: string; hi: string }
export type Region = { code: string; name: Bilingual }
export type Claim = { text: Bilingual; source_ids: string[] }
export type RuleField = ValueOf<typeof assessmentFields>
export type CatalogQuery = { q?: string; scope?: string; state?: string; category?: string; status?: string;
  application_status?: string; limit: number; offset: number }
export type Landholding = { amount: number; unit: keyof typeof areaUnits }
export type Facts = {
  residence_state?: string; farm_state?: string; age_years?: number; landholding?: Landholding; land_tenure?: string
  farmer_category?: string; crop?: string[]; irrigation_available?: boolean; income_taxpayer?: boolean; scheme_participation?: string[]
}
export type SchemeSource = { id: string; title: string; publisher: string; url: string; language: ValueOf<typeof sourceLanguages>;
  geography: string; verified_on: string; published_on: string | null; effective_on: string | null; guideline_version: string | null }
export type Benefit = Claim & { kind: ValueOf<typeof benefitKinds>; amount: string | null; unit: 'INR' | 'percent' | null;
  basis: ValueOf<typeof basis> | null }
export type Freshness = { checked_on: string; oldest_source_verification: string; review_due_on: string;
  information_review_required: boolean; application_status: ValueOf<typeof windows> }
type Labels = {
  id: string; name: Bilingual; department: Bilingual; scope: ValueOf<typeof scopes>; category: ValueOf<typeof categories>;
  status: ValueOf<typeof statuses>; coverage: ValueOf<typeof coverage>; states: string[]; description: Claim;
  last_verified: string; information_url: string
}
export type Summary = Labels & { freshness: Freshness; primary_benefit: Benefit; primary_beneficiary: Claim }
type Rule = Claim & { field: RuleField | 'scheme_specific'; operator: ValueOf<typeof operators>; operand: string[] | number | boolean }
export type SchemeDocument = Claim & { purpose: Bilingual | null }
export type ConditionalDocument = SchemeDocument & { when: Bilingual; context: ValueOf<typeof documentContexts> }
type ApplicationLink = { kind: ValueOf<typeof linkKinds>; source_id: string }
type ApplicationStep = Claim & { stage: ValueOf<typeof stages> }
export type Scheme = Labels & {
  official_name: string; geography: Claim; benefits: Benefit[]; beneficiaries: Claim[]; limitations: Claim[];
  eligibility: { required: Rule[]; alternatives: Rule[][]; exclusions: Rule[]; official_checks: Claim[]; unknown_information: Claim[] };
  explicit_exclusions: Claim[]; required_documents: SchemeDocument[]; conditional_documents: ConditionalDocument[];
  document_confirmation: Claim; application_steps: ApplicationStep[]; application_url: string | null; status_note: Claim;
  application_channels: ValueOf<typeof channels>[]; application_links: ApplicationLink[];
  effective_from: string | null; effective_until: string | null;
  application_window: Claim & { status: ValueOf<typeof windows>; starts_on: string | null; ends_on: string | null }; sources: SchemeSource[]
}
export type Detail = { scheme: Scheme; freshness: Freshness; assessment_fields: RuleField[] }
export type Catalog = { catalog_version: string; items: Summary[]; total: number; limit: number; offset: number }
export type Filters = { catalog_version: string; scopes: ValueOf<typeof scopes>[]; states: Region[];
  categories: ValueOf<typeof categories>[]; statuses: ValueOf<typeof statuses>[];
  application_statuses: ValueOf<typeof windows>[]; assessment_fields: RuleField[] }
export type DataStatus = {
  status: 'available' | 'missing' | 'invalid'; scheme_count: number; states: Region[];
  last_verified: string | null; review_required_count: number; attribution: Bilingual; coverage_note: Bilingual; authority_notice: Bilingual
}
export type AssessmentState = ValueOf<typeof groupStates>
export type Evaluated = Claim & { state: ValueOf<typeof resultStates>; role: ValueOf<typeof roles>;
  field: RuleField | 'scheme_specific' | null; alternative_group: number | null; blocks_potential: boolean }
export type Assessment = { catalog_version: string; scheme_id: string; name: Bilingual; scope: ValueOf<typeof scopes>;
  state: AssessmentState; scheme_status: ValueOf<typeof statuses>; last_verified: string; freshness: Freshness;
  conditions: Evaluated[]; missing_fields: RuleField[]; sources: SchemeSource[]; limitations: Claim[] }
export type Recommendations = { catalog_version: string; groups: { state: AssessmentState; items: Assessment[] }[] }
type SavedCatalogEntry = Pick<Summary, 'name' | 'scope' | 'status' | 'last_verified' | 'freshness'>
export type SavedScheme = { scheme_id: string; saved_at: string; catalog_state: 'current' | 'removed' | 'catalog_unavailable'; scheme: SavedCatalogEntry | null }
export type SavedPage = { items: SavedScheme[]; next_after: string | null }

const oneOf = <T extends readonly string[]>(values: T) => (value: unknown): value is ValueOf<T> =>
  typeof value === 'string' && values.includes(value)
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const id = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value) && value.length <= 72
const code = (value: unknown): value is string => typeof value === 'string' && /^[A-Z]{2}$/.test(value)
const array = <T>(guard: (value: unknown) => value is T) => (value: unknown): value is T[] =>
  Array.isArray(value) && value.every(guard)
const nullable = <T>(guard: (value: unknown) => value is T) => (value: unknown): value is T | null =>
  value === null || guard(value)
const day = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(date.valueOf()) && date.toISOString().startsWith(value)
}
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const bool = (value: unknown): value is boolean => typeof value === 'boolean'
const field = oneOf(assessmentFields)
const conditionField = oneOf([...assessmentFields, 'scheme_specific'] as const)
const scope = oneOf(scopes)
const status = oneOf(statuses)
const windowStatus = oneOf(windows)
const isCategory = oneOf(categories)
const officialUrl = (value: unknown): value is string => {
  if (!text(value)) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (url.hostname.endsWith('.gov.in') || url.hostname.endsWith('.nic.in') ||
        ['rbi.org.in', 'www.rbi.org.in'].includes(url.hostname))
  } catch {
    return false
  }
}

const bilingual = (value: unknown): value is Bilingual => isRecord(value) && text(value.en) && text(value.hi)
const region = (value: unknown): value is Region => isRecord(value) && code(value.code) && bilingual(value.name)
const claim = (value: unknown): value is Claim & Record<string, unknown> => isRecord(value) && bilingual(value.text) &&
  array(id)(value.source_ids) && value.source_ids.length > 0
const sources = array((value: unknown): value is SchemeSource => isRecord(value) && id(value.id) &&
  text(value.title) && text(value.publisher) && officialUrl(value.url) && oneOf(sourceLanguages)(value.language) &&
  text(value.geography) && day(value.verified_on) && nullable(day)(value.published_on) &&
  nullable(day)(value.effective_on) && nullable(text)(value.guideline_version))
const benefit = (value: unknown): value is Benefit => isRecord(value) && claim(value) &&
  oneOf(benefitKinds)(value.kind) && (value.amount === null || (typeof value.amount === 'string' && /^\d{1,15}(?:\.\d{1,2})?$/.test(value.amount))) &&
  nullable(oneOf(['INR', 'percent'] as const))(value.unit) && nullable(oneOf(basis))(value.basis)
const freshness = (value: unknown): value is Freshness => isRecord(value) &&
  day(value.checked_on) && day(value.oldest_source_verification) && day(value.review_due_on) &&
  bool(value.information_review_required) && windowStatus(value.application_status)
const rule = (value: unknown): value is Rule => isRecord(value) && claim(value) &&
  conditionField(value.field) && oneOf(operators)(value.operator) &&
  (array(text)(value.operand) || bool(value.operand) || (typeof value.operand === 'number' && Number.isFinite(value.operand)))
const doc = (value: unknown): value is SchemeDocument & Record<string, unknown> => isRecord(value) && claim(value) && nullable(bilingual)(value.purpose)
const conditionalDoc = (value: unknown): value is ConditionalDocument => doc(value) &&
  bilingual(value.when) && oneOf(documentContexts)(value.context)
const step = (value: unknown): value is ApplicationStep => claim(value) && oneOf(stages)(value.stage)
const applicationLink = (value: unknown): value is ApplicationLink => isRecord(value) && oneOf(linkKinds)(value.kind) && id(value.source_id)

function labels(value: unknown): value is Labels & Record<string, unknown> {
  return isRecord(value) && id(value.id) && bilingual(value.name) && bilingual(value.department) &&
    scope(value.scope) && isCategory(value.category) && status(value.status) && oneOf(coverage)(value.coverage) &&
    array(code)(value.states) && claim(value.description) && day(value.last_verified) && officialUrl(value.information_url)
}
function scheme(value: unknown): value is Scheme {
  if (!isRecord(value) || !labels(value) || !isRecord(value.eligibility) || !isRecord(value.application_window)) return false
  const { eligibility, application_window: application } = value
  return text(value.official_name) && claim(value.geography) && array(benefit)(value.benefits) &&
    array(claim)(value.beneficiaries) && array(claim)(value.limitations) &&
    array(rule)(eligibility.required) && array(array(rule))(eligibility.alternatives) && array(rule)(eligibility.exclusions) &&
    array(claim)(eligibility.official_checks) && array(claim)(eligibility.unknown_information) &&
    array(claim)(value.explicit_exclusions) && array(doc)(value.required_documents) && array(conditionalDoc)(value.conditional_documents) &&
    claim(value.document_confirmation) && array(step)(value.application_steps) && nullable(officialUrl)(value.application_url) && claim(value.status_note) &&
    array(oneOf(channels))(value.application_channels) && array(applicationLink)(value.application_links) &&
    nullable(day)(value.effective_from) && nullable(day)(value.effective_until) && claim(application) &&
    windowStatus(application.status) && nullable(day)(application.starts_on) && nullable(day)(application.ends_on) &&
    sources(value.sources) && value.application_links.every((link) =>
      Array.isArray(value.sources) && value.sources.some((source: SchemeSource) => source.id === link.source_id))
}
const detail = (value: unknown): value is Detail => isRecord(value) && scheme(value.scheme) &&
  freshness(value.freshness) && array(field)(value.assessment_fields)
const summary = (value: unknown): value is Summary => isRecord(value) && labels(value) &&
  freshness(value.freshness) && benefit(value.primary_benefit) && claim(value.primary_beneficiary)
const catalog = (value: unknown): value is Catalog => isRecord(value) && id(value.catalog_version) &&
  array(summary)(value.items) && integer(value.total) && integer(value.limit) && integer(value.offset) &&
  value.items.length <= value.limit && value.limit >= 1 && value.limit <= 25
const filters = (value: unknown): value is Filters => isRecord(value) && id(value.catalog_version) &&
  array(scope)(value.scopes) && array(region)(value.states) && array(isCategory)(value.categories) &&
  array(status)(value.statuses) && array(windowStatus)(value.application_statuses) && array(field)(value.assessment_fields)
const dataStatus = (value: unknown): value is DataStatus => isRecord(value) &&
  oneOf(['available', 'missing', 'invalid'] as const)(value.status) && integer(value.scheme_count) && array(region)(value.states) &&
  nullable(day)(value.last_verified) && integer(value.review_required_count) && bilingual(value.attribution) &&
  bilingual(value.coverage_note) && bilingual(value.authority_notice)
const evaluated = (value: unknown): value is Evaluated => isRecord(value) && claim(value) &&
  oneOf(resultStates)(value.state) && oneOf(roles)(value.role) && nullable(conditionField)(value.field) &&
  nullable(integer)(value.alternative_group) && bool(value.blocks_potential)
const assessment = (value: unknown): value is Assessment => isRecord(value) && id(value.catalog_version) &&
  id(value.scheme_id) && bilingual(value.name) && scope(value.scope) && oneOf(groupStates)(value.state) &&
  status(value.scheme_status) && day(value.last_verified) && freshness(value.freshness) &&
  array(evaluated)(value.conditions) && array(field)(value.missing_fields) && sources(value.sources) && array(claim)(value.limitations)
const recommendations = (value: unknown): value is Recommendations => isRecord(value) && id(value.catalog_version) &&
  array((group: unknown): group is Recommendations['groups'][number] => isRecord(group) &&
    oneOf(groupStates)(group.state) && array(assessment)(group.items) &&
    group.items.every((item) => item.state === group.state))(value.groups)
const savedCatalogEntry = (value: unknown): value is SavedCatalogEntry => isRecord(value) &&
  bilingual(value.name) && scope(value.scope) && status(value.status) && day(value.last_verified) && freshness(value.freshness)
const savedScheme = (value: unknown): value is SavedScheme => isRecord(value) && id(value.scheme_id) &&
  text(value.saved_at) && /(?:Z|[+-]\d{2}:\d{2})$/.test(value.saved_at) && Number.isFinite(Date.parse(value.saved_at)) &&
  (value.catalog_state === 'current' ? savedCatalogEntry(value.scheme) :
    (value.catalog_state === 'removed' || value.catalog_state === 'catalog_unavailable') && value.scheme === null)
const savedPage = (value: unknown): value is SavedPage => isRecord(value) && array(savedScheme)(value.items) &&
  value.items.length <= 25 && nullable(id)(value.next_after) &&
  value.items.every((row, index, items) => index === 0 || items[index - 1].scheme_id < row.scheme_id) &&
  (value.next_after === null || value.next_after === value.items.at(-1)?.scheme_id)
const deleted = (value: unknown): value is { deleted: true } => isRecord(value) && value.deleted === true

export const getSchemeFilters = (options?: ReadOptions) => requestJson(base + '/filters', filters, options)
export const getSchemeDataStatus = (options?: ReadOptions) => requestJson(base + '/data/status', dataStatus, options)
export const listSchemes = (query: CatalogQuery, options?: ReadOptions) => requestJson(base + '/catalog', catalog, { ...options, query })
export const getScheme = (schemeId: string, options?: ReadOptions) =>
  requestJson(base + '/catalog/' + encodeURIComponent(schemeId), (value): value is Detail => detail(value) && value.scheme.id === schemeId, options)
export const assessEligibility = (schemeId: string, facts: Facts, options?: ReadOptions) =>
  requestJson(base + '/eligibility', (value): value is Assessment => assessment(value) && value.scheme_id === schemeId,
    { ...options, method: 'POST', json: { scheme_id: schemeId, facts } })
export const recommendSchemes = (facts: Facts, options?: ReadOptions) =>
  requestJson(base + '/recommendations', recommendations, { ...options, method: 'POST', json: { facts } })
type Token = () => Promise<string>
export const getSavedSchemes = (getIdToken: Token, after?: string, options?: ReadOptions) =>
  requestJson(base + '/saved', savedPage, { ...options, getIdToken, query: { after } })
export const saveScheme = (schemeId: string, getIdToken: Token, options?: ReadOptions) =>
  requestJson(base + '/saved/' + encodeURIComponent(schemeId),
    (value): value is SavedScheme => savedScheme(value) && value.scheme_id === schemeId,
    { ...options, getIdToken, method: 'PUT' })
export const removeSavedScheme = (schemeId: string, getIdToken: Token, options?: ReadOptions) =>
  requestJson(base + '/saved/' + encodeURIComponent(schemeId), deleted, { ...options, getIdToken, method: 'DELETE' })
