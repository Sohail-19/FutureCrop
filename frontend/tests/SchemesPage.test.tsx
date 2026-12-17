// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test } from 'vitest'
import type { Assessment, Detail, Filters, SavedScheme, Summary } from '../src/api/schemes'
import { AuthContext } from '../src/auth/useAuth'
import type { AuthState } from '../src/auth/useAuth'
import { i18n } from '../src/i18n'
import { moduleNavigation } from '../src/navigation/modules'
import { SchemesPage } from '../src/pages/schemes/SchemesPage'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules } from './fixtures/api'
import { sampleFarm } from './fixtures/profiles'

const module = moduleNavigation.find(({ id }) => id === 'schemes')!
const verifiedOn = '2026-12-15'
const version = 'fixture-v1'
const freshness: Summary['freshness'] = { application_status: 'unverified', checked_on: verifiedOn,
  oldest_source_verification: verifiedOn, review_due_on: '2027-03-15', information_review_required: false }
const bilingual = (en: string, hi = 'परीक्षण विवरण') => ({ en, hi })
const claim = (en: string, hi?: string) => ({ text: bilingual(en, hi), source_ids: ['fixture-source'] })
const ordinary = claim('Sample program information.')
const national: Summary = {
  id: 'fixture-credit', scope: 'central', category: 'credit', status: 'active',
  name: bilingual('Fixture central credit', 'परीक्षण केंद्रीय ऋण'), department: bilingual('Fixture department'),
  coverage: 'national', states: [], description: ordinary, last_verified: verifiedOn, freshness,
  information_url: 'https://example.gov.in/information',
  primary_benefit: { ...claim('Loan support for eligible applicants, subject to lender review.'), kind: 'credit_facility',
    amount: null, unit: null, basis: null },
  primary_beneficiary: claim('Farmers who meet the documented criteria.'),
}
const regional: Summary = {
  ...national, id: 'fixture-state', scope: 'state', name: bilingual('Fixture Bihar credit', 'परीक्षण बिहार ऋण'),
  coverage: 'selected_states', states: ['BR'],
  primary_benefit: { ...claim('Up to this amount per project for approved expenses.'), kind: 'maximum_assistance',
    amount: '4000', unit: 'INR', basis: 'per_project' },
}
const elsewhere: Summary = {
  ...national, id: 'fixture-other', name: bilingual('Fixture notified elsewhere'), coverage: 'notified_areas',
}
const filters: Filters = { catalog_version: version, scopes: ['central', 'state'],
  states: [{ code: 'BR', name: bilingual('Bihar', 'बिहार') }], categories: ['credit', 'irrigation'], statuses: ['active'],
  application_statuses: ['unverified'], assessment_fields: ['farm_state', 'crop', 'income_taxpayer'] }
const sources: Detail['scheme']['sources'] = [{ id: 'fixture-source', title: 'Fixture official guidance',
  publisher: 'Fixture department', url: national.information_url, language: 'en', geography: 'India',
  verified_on: verifiedOn, published_on: null, effective_on: null, guideline_version: null }]

function detail(row: Summary): Detail {
  return {
    freshness: row.freshness,
    assessment_fields: ['income_taxpayer'],
    scheme: { ...row, official_name: row.name.en, geography: ordinary, benefits: [row.primary_benefit], beneficiaries: [row.primary_beneficiary],
      limitations: [claim('Current credit approval remains with the lender.')], eligibility: { required: [], alternatives: [], exclusions: [],
        official_checks: [], unknown_information: [] }, explicit_exclusions: [claim('A documented exclusion applies in this example.')],
      required_documents: [{ ...claim('Document listed by the authority'), purpose: null }], conditional_documents: [],
      document_confirmation: ordinary, application_steps: [{ ...ordinary, stage: 'contact' }],
      application_url: null, status_note: ordinary, application_channels: ['bank'], application_links: [],
      effective_from: null, effective_until: null, application_window: { ...claim('Confirm intake with the department.'),
        status: 'unverified', starts_on: null, ends_on: null }, sources },
  }
}

const guest: AuthState = { status: 'ready', session: {} as Extract<AuthState, { status: 'ready' }>['session'], user: null }
const owner = (uid: string): AuthState => ({ ...guest, user: { uid, getIdToken: async () => 'fixture.' + uid + '.token' } })

function view(auth: AuthState = guest, state?: Record<string, string>) {
  return <MemoryRouter initialEntries={[{ pathname: '/schemes', state }]}>
    <AuthContext.Provider value={auth}><SchemesPage module={module} /></AuthContext.Provider>
  </MemoryRouter>
}

function service(override?: (request: Request, url: URL) => Response | Promise<Response> | undefined) {
  return mockFetch(async (request) => {
    const url = new URL(request.url)
    const endpoint = url.pathname.split('/schemes/').at(-1)
    const privateRoute = endpoint === '/preview/api/v1/farm' || endpoint?.startsWith('saved')
    expect(request.headers.has('Authorization')).toBe(Boolean(privateRoute))
    const response = override?.(request, url)
    if (response) return response
    if (endpoint === 'status') return jsonResponse(registryModules.find(({ id }) => id === 'schemes'))
    if (endpoint === 'data/status') return jsonResponse({ status: 'available', scheme_count: 3, states: filters.states,
      last_verified: verifiedOn, review_required_count: 0, attribution: bilingual('Fixture attribution'),
      coverage_note: bilingual('Catalog coverage is limited.'), authority_notice: bilingual('Review with the authority.') })
    if (endpoint === 'filters') return jsonResponse(filters)
    if (endpoint === 'catalog') {
      const q = url.searchParams
      const items = [national, regional, elsewhere].filter((row) =>
        (!q.has('scope') || q.get('scope') === row.scope) &&
        (!q.has('state') || row.states.includes(q.get('state')!)) &&
        (!q.has('category') || q.get('category') === row.category) &&
        (!q.has('application_status') || q.get('application_status') === row.freshness.application_status) &&
        (!q.has('q') || [row.name.en, row.name.hi].some((name) => name.toLowerCase().includes(q.get('q')!.toLowerCase()))))
      return jsonResponse({ catalog_version: version, items, total: items.length,
        limit: Number(q.get('limit')), offset: Number(q.get('offset')) })
    }
    if (endpoint?.startsWith('catalog/')) return jsonResponse(detail(endpoint.endsWith(regional.id) ? regional : national))
    if (endpoint === 'saved') return jsonResponse({ items: [], next_after: null })
    throw new Error('Unexpected fixture endpoint')
  })
}

function requestsFor(fetch: ReturnType<typeof service>, suffix: string) {
  return fetch.mock.calls.map(([request]) => request).filter(({ url }) => new URL(url).pathname.endsWith(suffix))
}

beforeEach(async () => { await i18n.changeLanguage('en') })

test('supported state, category and window filters apply together and search remains bilingual', async () => {
  const user = userEvent.setup()
  const fetch = service()
  render(view())
  const form = within(screen.getByRole('form', { name: 'Scheme directory' }))
  await user.selectOptions(form.getByRole('combobox', { name: 'State directory' }), 'BR')
  await form.findByRole('option', { name: 'Credit' })
  await user.selectOptions(form.getByRole('combobox', { name: 'Category' }), 'credit')
  await user.selectOptions(form.getByRole('combobox', { name: 'Application status' }), 'unverified')
  expect(form.getByText('Apply filters to update the results.')).toBeVisible()
  expect(requestsFor(fetch, '/catalog')).toHaveLength(1)
  await user.click(form.getByRole('button', { name: 'Apply filters' }))
  const title = await screen.findByRole('heading', { name: 'Fixture Bihar credit' })
  const card = within(title.closest('.scheme-summary')!)
  expect(card.getByText('Opening unverified')).toBeVisible()
  expect(card.getByText('per project')).toBeVisible()
  expect(card.getByText('Up to this amount per project for approved expenses.')).toBeVisible()
  expect(card.getByText('Verified on 15 Dec 2026')).toBeVisible()
  const query = new URL(requestsFor(fetch, '/catalog').at(-1)!.url).searchParams
  expect(Object.fromEntries(query)).toMatchObject({ scope: 'state', state: 'BR', category: 'credit', application_status: 'unverified' })
  await user.selectOptions(form.getByRole('combobox', { name: 'Category' }), 'irrigation')
  await user.click(form.getByRole('button', { name: 'Apply filters' }))
  expect(await screen.findByText('No schemes match these filters.')).toBeVisible()
  expect(screen.queryByText(/No dedicated catalog entries for Bihar/)).not.toBeInTheDocument()
  await user.click(form.getByRole('button', { name: 'Clear filters' }))
  await act(() => i18n.changeLanguage('hi'))
  const hindi = within(screen.getByRole('form', { name: 'योजना सूची' }))
  await user.type(hindi.getByRole('searchbox'), 'परीक्षण बिहार')
  await user.keyboard('{Enter}')
  expect(await screen.findByRole('heading', { name: 'परीक्षण बिहार ऋण' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'परीक्षण केंद्रीय ऋण' })).not.toBeInTheDocument()
})

test('an uncovered state gets separately labeled, geographically supported central results with the same filters', async () => {
  const user = userEvent.setup()
  const fetch = service()
  render(view(guest, { schemesState: 'UP' }))
  expect(await screen.findByText('No dedicated catalog entries for Uttar Pradesh')).toBeVisible()
  const fallback = within(screen.getByRole('region', { name: 'Central schemes to review' }))
  expect(await fallback.findByRole('heading', { name: national.name.en })).toBeVisible()
  expect(fallback.queryByRole('heading', { name: elsewhere.name.en })).not.toBeInTheDocument()
  const form = within(screen.getByRole('form', { name: 'Scheme directory' }))
  await user.type(form.getByRole('searchbox'), 'missing fixture')
  await user.click(form.getByRole('button', { name: 'Apply filters' }))
  expect(await within(screen.getByRole('region', { name: 'Central schemes to review' })).findByText(/No central entries/)).toBeVisible()
  const [state, central] = requestsFor(fetch, '/catalog').slice(-2).map(({ url }) => new URL(url).searchParams)
  expect(state.get('state')).toBe('UP')
  expect(central.has('state')).toBe(false)
  expect(central.get('scope')).toBe('central')
  expect(central.get('q')).toBe('missing fixture')
})

test('scheme details preserve credit conditions, unverified intake and labeled official information', async () => {
  const user = userEvent.setup()
  service()
  render(view())
  const choose = await screen.findByRole('button', { name: 'View details for Fixture central credit' })
  choose.focus()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('heading', { name: 'Scheme details' })).toHaveFocus()
  const panel = within(screen.getByRole('region', { name: 'Scheme details' }))
  expect(await panel.findByText('Loan support for eligible applicants, subject to lender review.')).toBeVisible()
  expect(panel.getByText(/loan amount is not a grant/)).toBeVisible()
  expect(panel.getByText('A documented exclusion applies in this example.')).toBeVisible()
  expect(panel.getByText('Opening unverified')).toBeVisible()
  expect(panel.queryByText(/Published deadline/)).not.toBeInTheDocument()
  expect(panel.getByRole('link', { name: 'Official information' })).toHaveAttribute('href', national.information_url)
  expect(panel.queryByRole('link', { name: 'Official application page' })).not.toBeInTheDocument()
  await user.click(panel.getByText('Document checklist', { selector: 'summary' }))
  const checkbox = panel.getByRole('checkbox', { name: 'Document listed by the authority' })
  checkbox.focus()
  await user.keyboard(' ')
  expect(checkbox).toBeChecked()
})

test('eligibility omits unknown answers, surfaces missing and official requirements, and invalidates on edits', async () => {
  const user = userEvent.setup()
  const calls: unknown[] = []
  const answer: Assessment = {
    catalog_version: version, scheme_id: national.id, name: national.name, scope: 'central', freshness,
    scheme_status: 'active', last_verified: verifiedOn, state: 'more_information_required',
    missing_fields: ['income_taxpayer'], sources, limitations: [claim('Final review belongs to the authority.')],
    conditions: [
      { ...claim('Tax status is missing.'), state: 'missing', role: 'required', field: 'income_taxpayer', alternative_group: null, blocks_potential: false },
      { ...claim('Lender needs to confirm the credit terms.'), state: 'official_verification', role: 'official_check', field: null,
        alternative_group: null, blocks_potential: true },
    ],
  }
  service((request, url) => url.pathname.endsWith('/eligibility')
    ? request.json().then((body: unknown) => { calls.push(body); return jsonResponse(answer) }) : undefined)
  render(view())
  await user.click(await screen.findByRole('button', { name: 'View details for Fixture central credit' }))
  await user.click(await screen.findByRole('link', { name: 'Check this scheme' }))
  const checker = within(screen.getByRole('form', { name: 'Eligibility checker' }))
  await user.click(checker.getByRole('button', { name: 'Check eligibility' }))
  const result = await checker.findByRole('region', { name: 'Assessment results' })
  expect(result).toHaveFocus()
  expect(result).toHaveTextContent('More information required')
  expect(result).toHaveTextContent('Lender needs to confirm the credit terms.')
  expect(calls).toEqual([{ scheme_id: national.id, facts: {} }])
  await user.selectOptions(checker.getByRole('combobox', { name: /Did anyone in your farmer family/ }), 'no')
  expect(checker.queryByRole('region', { name: 'Assessment results' })).not.toBeInTheDocument()
  expect(checker.getByText(/Answers changed/)).toBeVisible()
})

test.each(['matched', 'unmatched', 'unanswered'] as const)('shows %s alternative routes separately from mandatory rules', async (caseType) => {
  const user = userEvent.setup()
  const hasMatch = caseType !== 'unmatched'
  const answer: Assessment = {
    catalog_version: version, scheme_id: national.id, name: national.name, scope: 'central', freshness,
    scheme_status: 'active', last_verified: verifiedOn, state: hasMatch ? 'potentially_eligible' : 'conditions_not_met',
    missing_fields: [], sources, limitations: [],
    conditions: [
      { ...claim('Owner-cultivator route.'), state: 'not_satisfied', role: 'alternative',
        field: 'land_tenure', alternative_group: 1, blocks_potential: false },
      { ...claim('Verified non-owner cultivation route.'), state: hasMatch ? 'satisfied' : 'not_satisfied', role: 'alternative',
        field: 'land_tenure', alternative_group: 1, blocks_potential: false },
      { ...claim('Eligible farmer group route.'), state: caseType === 'unanswered' ? 'missing' : 'not_satisfied', role: 'alternative',
        field: 'farmer_category', alternative_group: 1, blocks_potential: false },
      { ...claim('The bank verifies cultivation evidence and credit assessment.'), state: 'official_verification',
        role: 'official_check', field: null, alternative_group: null, blocks_potential: false },
      { ...claim('Confirm the bank’s own document list.'), state: 'official_verification',
        role: 'official_check', field: null, alternative_group: null, blocks_potential: false },
    ],
  }
  service((_request, url) => url.pathname.endsWith('/eligibility') ? jsonResponse(answer) : undefined)
  render(view())
  await user.click(await screen.findByRole('button', { name: 'View details for Fixture central credit' }))
  await user.click(await screen.findByRole('link', { name: 'Check this scheme' }))
  await user.click(screen.getByRole('button', { name: 'Check eligibility' }))
  const result = within(await screen.findByRole('region', { name: 'Assessment results' }))
  const routes = within(result.getByRole('region', { name: 'Alternative eligibility routes' }))
  expect(result.getByRole('heading')).toHaveTextContent(hasMatch ? 'Potentially eligible' : 'Reviewed conditions not met')
  expect(routes.getByText(hasMatch ? 'At least one route matches' : 'No route in this group matches')).toBeVisible()
  expect(result.queryByText('Required conditions not met')).not.toBeInTheDocument()
  expect(result.queryByText('Exclusions that apply')).not.toBeInTheDocument()
  expect(result.getByText('Needs official confirmation').parentElement?.querySelector('dd')).toHaveTextContent('2')
  expect(result.getByText('Answers still needed').parentElement?.querySelector('dd')).toHaveTextContent('0')
  expect(result.getByText('The bank verifies cultivation evidence and credit assessment.', { selector: 'li' })).toBeVisible()
  if (caseType === 'matched') expect(routes.getByText(/^2 other routes did not match/)).toBeVisible()
  if (caseType === 'unanswered') expect(routes.getByText(/Unanswered routes in this group are optional/)).toBeVisible()
  await user.click(result.getByText('View conditions and sources', { selector: 'summary' }))
  expect(result.getAllByText('Route did not match your answers')).toHaveLength(caseType === 'unanswered' ? 1 : hasMatch ? 2 : 3)
  if (caseType === 'matched') {
    await act(() => i18n.changeLanguage('hi'))
    const hindi = within(screen.getByRole('region', { name: 'पात्रता के वैकल्पिक रास्ते' }))
    expect(hindi.getByText('कम से कम एक रास्ता मेल खाता है')).toBeVisible()
    expect(hindi.getByText(/^2 दूसरे रास्ते मेल नहीं खाते/)).toBeVisible()
  }
})

test('a failed mandatory condition and a matched exclusion have distinct counts', async () => {
  const user = userEvent.setup()
  const answer: Assessment = {
    catalog_version: version, scheme_id: national.id, name: national.name, scope: 'central', freshness,
    scheme_status: 'active', last_verified: verifiedOn, state: 'conditions_not_met', missing_fields: [], sources, limitations: [],
    conditions: [
      { ...claim('Required land tenure condition.'), state: 'not_satisfied', role: 'required',
        field: 'land_tenure', alternative_group: null, blocks_potential: false },
      { ...claim('Income tax exclusion.'), state: 'satisfied', role: 'exclusion',
        field: 'income_taxpayer', alternative_group: null, blocks_potential: false },
    ],
  }
  service((_request, url) => url.pathname.endsWith('/eligibility') ? jsonResponse(answer) : undefined)
  render(view())
  await user.click(await screen.findByRole('button', { name: 'View details for Fixture central credit' }))
  await user.click(await screen.findByRole('link', { name: 'Check this scheme' }))
  await user.click(screen.getByRole('button', { name: 'Check eligibility' }))
  const result = within(await screen.findByRole('region', { name: 'Assessment results' }))
  expect(result.getByText('Required conditions not met').parentElement?.querySelector('dd')).toHaveTextContent('1')
  expect(result.getByText('Exclusions that apply').parentElement?.querySelector('dd')).toHaveTextContent('1')
  expect(result.queryByRole('region', { name: 'Alternative eligibility routes' })).not.toBeInTheDocument()
})

test('switching to a scheme aborts a profile import before its fields can land', async () => {
  const waiting = deferred<Response>()
  const user = userEvent.setup()
  const fetch = service((_request, url) => url.pathname.endsWith('/farm') ? waiting.promise : undefined)
  render(view(owner('profile')))
  const checker = within(screen.getByRole('form', { name: 'Eligibility checker' }))
  await user.selectOptions(await checker.findByRole('combobox', { name: 'Farm state' }), 'HR')
  await user.click(checker.getByRole('button', { name: 'Use saved profile' }))
  await waitFor(() => expect(requestsFor(fetch, '/farm')).toHaveLength(1))
  await user.click(await screen.findByRole('button', { name: 'View details for Fixture central credit' }))
  await user.click(await screen.findByRole('link', { name: 'Check this scheme' }))
  expect(requestsFor(fetch, '/farm')[0].signal.aborted).toBe(true)
  await act(async () => waiting.resolve(jsonResponse(sampleFarm)))
  expect(checker.queryByText(/Available profile details were reviewed/)).not.toBeInTheDocument()
  await user.selectOptions(checker.getByRole('combobox', { name: 'Screening option' }), 'all')
  expect(checker.getByRole('combobox', { name: 'Farm state' })).toHaveValue('HR')
  expect(checker.getByRole('textbox', { name: 'Crops currently grown' })).toHaveValue('')
})

test('bookmark retry, save and remove stay consistent across directory, detail and saved list', async () => {
  const user = userEvent.setup()
  const firstOwner = owner('first')
  const secondOwner = owner('second')
  let reads = 0
  const item: SavedScheme = { scheme_id: national.id, saved_at: verifiedOn + 'T00:00:00Z', catalog_state: 'current', scheme: national }
  const fetch = service((request, url) => {
    if (url.pathname.endsWith('/saved') && reads++ === 0) return jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 })
    if (url.pathname.includes('/saved/') && request.method === 'PUT') return jsonResponse(item)
    if (url.pathname.includes('/saved/') && request.method === 'DELETE') return jsonResponse({ deleted: true })
  })
  const { rerender } = render(view(firstOwner))
  await user.click(await screen.findByRole('button', { name: 'View details for Fixture central credit' }))
  const panel = within(screen.getByRole('region', { name: 'Scheme details' }))
  const list = within(screen.getByRole('region', { name: 'Saved schemes' }))
  expect(await panel.findByRole('button', { name: 'Save Fixture central credit' })).toBeDisabled()
  await user.click(await panel.findByRole('button', { name: 'Retry saved schemes' }))
  const save = panel.getByRole('button', { name: 'Save Fixture central credit' })
  await waitFor(() => expect(save).toBeEnabled())
  await user.click(save)
  expect(await list.findByRole('heading', { name: national.name.en })).toBeVisible()
  expect(screen.getAllByRole('button', { name: 'Remove bookmark for Fixture central credit' })).toHaveLength(3)
  await user.click(list.getByRole('button', { name: 'Remove bookmark for Fixture central credit' }))
  expect(await list.findByText(/^No schemes saved yet/)).toBeVisible()
  expect(panel.getByRole('button', { name: 'Save Fixture central credit' })).toBeEnabled()
  await user.click(panel.getByRole('button', { name: 'Save Fixture central credit' }))
  await list.findByRole('heading', { name: national.name.en })
  rerender(view(secondOwner))
  expect(list.queryByRole('heading', { name: national.name.en })).not.toBeInTheDocument()
  await list.findByText(/^No schemes saved yet/)
  expect(requestsFor(fetch, '/saved/fixture-credit').map(({ method }) => method)).toEqual(['PUT', 'DELETE', 'PUT'])
})
