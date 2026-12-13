// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test } from 'vitest'
import { isCropCatalog, isCropModelStatus, isSuitability } from '../src/api/crop'
import { LanguageToggle } from '../src/components/ui/LanguageToggle'
import { ThemeToggle } from '../src/components/ui/ThemeToggle'
import { i18n } from '../src/i18n'
import { moduleNavigation } from '../src/navigation/modules'
import { CropPage } from '../src/pages/crop/CropPage'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules, sentinel } from './fixtures/api'
import { cropCatalogFixture, cropModelFixture, suitabilityFixture } from './fixtures/crop'

const crop = moduleNavigation.find((module) => module.id === 'crop')!

function renderPage() {
  return render(<ThemeProvider><LanguageToggle /><ThemeToggle /><MemoryRouter><CropPage module={crop} /></MemoryRouter></ThemeProvider>)
}

function services(assess: (request: Request) => Promise<Response> = async () => jsonResponse(suitabilityFixture())) {
  return mockFetch(async (request) => {
    const path = new URL(request.url).pathname
    if (path.endsWith('/crop/catalog')) return jsonResponse(cropCatalogFixture)
    if (path.endsWith('/crop/model/status')) return jsonResponse(cropModelFixture)
    if (path.endsWith('/crop/status')) return jsonResponse(registryModules[0])
    if (path.endsWith('/crop/suitability')) return assess(request)
    throw new Error('Unexpected test request: ' + path)
  })
}

beforeEach(async () => {
  localStorage.clear()
  await i18n.changeLanguage('en')
})

test('runtime contracts reject unsafe sources, inconsistent ranking and an eligible benchmark response', () => {
  const valid = suitabilityFixture()
  expect(isSuitability(valid)).toBe(true)
  expect(isSuitability({ ...valid, ranked_matches: [{ crop: 'wheat', score: 100 }] })).toBe(false)
  const inconsistent = structuredClone(valid)
  inconsistent.assessments[1].coverage.matched_weight = 3
  expect(isSuitability(inconsistent)).toBe(false)
  const catalog = structuredClone(cropCatalogFixture)
  expect(isCropCatalog(catalog)).toBe(true)
  catalog.crops[0].sources[0].url = 'https://unsafe:password@example.test'
  expect(isCropCatalog(catalog)).toBe(false)
  expect(isCropModelStatus(cropModelFixture)).toBe(true)
  expect(isCropModelStatus({ ...cropModelFixture, production_eligible: true })).toBe(false)
})

test('keeps the form blank, validates pH and submits only supplied readings', async () => {
  const user = userEvent.setup()
  const requests: unknown[] = []
  const fetch = services(async (request) => {
    expect(request.method).toBe('POST')
    expect(request.credentials).toBe('omit')
    expect(request.headers.get('Authorization')).toBeNull()
    requests.push(await request.json())
    return jsonResponse(suitabilityFixture())
  })
  renderPage()
  const state = await screen.findByRole('option', { name: 'Punjab' })
  const ph = screen.getByRole('textbox', { name: 'Laboratory soil pH' })
  expect(ph).toHaveValue('')
  await user.type(ph, '15')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  expect(ph).toHaveFocus()
  expect(ph).toHaveAttribute('aria-invalid', 'true')
  expect(requests).toHaveLength(0)
  await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), state)
  await user.clear(ph)
  await user.type(ph, '7.2')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  const ranked = await screen.findByRole('region', { name: 'Ranked crop matches' })
  expect(ranked).toHaveTextContent('66.7 / 100')
  expect(requests).toEqual([{ site: { location: { state: 'Punjab', source: 'manual' }, soil_ph: { value: 7.2, source: 'laboratory_test' } } }])
  const evidence = screen.getByText('Explain Wheat assessment').closest('details')!
  await user.click(within(evidence).getByText('Explain Wheat assessment'))
  expect(screen.getByText(/laboratory pH reference band 6.5–7.5/)).toBeVisible()
  expect(within(evidence).getByRole('link', { name: 'Agronomy fixture reference' })).toHaveAttribute('href', 'https://agriculture.example.test/reference')
  expect(screen.getByText('Production prediction unavailable')).toBeVisible()
  expect(fetch.mock.calls.every(([request]) => !request.url.endsWith('/crop/predict'))).toBe(true)
})

test('keeps input, open evidence and existing results when language or theme changes', async () => {
  const user = userEvent.setup()
  const fetch = services()
  renderPage()
  const ph = screen.getByRole('textbox', { name: 'Laboratory soil pH' })
  await user.type(ph, '७.२')
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  const evidence = await screen.findByText('Explain Wheat assessment')
  await user.click(evidence)
  const requests = fetch.mock.calls.length
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await user.click(screen.getByRole('button', { name: 'हिंदी' }))
  expect(ph).toHaveValue('७.२')
  expect(document.documentElement).toHaveAttribute('lang', 'hi')
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  expect(evidence.parentElement).toHaveAttribute('open')
  expect(screen.getByText(/6.5–7.5 की संदर्भ सीमा/)).toBeVisible()
  expect(within(evidence.closest('details')!).getByRole('link', { name: 'Agronomy fixture reference' })).toBeVisible()
  expect(fetch).toHaveBeenCalledTimes(requests)
  await user.click(screen.getByRole('button', { name: 'रीसेट करें' }))
  expect(ph).toHaveValue('')
  expect(screen.queryByText('66.7 / 100')).not.toBeInTheDocument()
})

test.each(['missing', 'outside'] as const)('shows %s evidence with individual results and no rankings', async (mode) => {
  services(async () => jsonResponse(suitabilityFixture(mode)))
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: 'Assess suitability' }))
  expect(await screen.findByText('No comparable ranking')).toBeVisible()
  expect(screen.queryByRole('meter')).not.toBeInTheDocument()
  const wheat = screen.getByRole('heading', { name: /^Wheat$/ }).closest('li')!
  expect(within(wheat).getByText(mode === 'missing' ? 'Insufficient information' : 'Outside reviewed area')).toBeVisible()
})

test('shows a safe API error, retries, and ignores a late result after the draft changes', async () => {
  const user = userEvent.setup()
  const slow = deferred<Response>()
  let old: Request | undefined
  let attempts = 0
  services(async (request) => {
    attempts += 1
    if (attempts === 1) return jsonResponse(errorEnvelope('INTERNAL_ERROR'), { status: 500 })
    if (attempts === 2) { old = request; return slow.promise }
    return jsonResponse(suitabilityFixture('missing'))
  })
  renderPage()
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  const retry = await screen.findByRole('button', { name: 'Retry assessment' })
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
  await user.click(retry)
  await screen.findByRole('button', { name: 'Checking crop suitability…' })
  await user.type(screen.getByRole('textbox', { name: 'Laboratory soil pH' }), '7')
  expect(old?.signal.aborted).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Assess suitability' }))
  await screen.findByText('No comparable ranking')
  await act(async () => slow.resolve(jsonResponse(suitabilityFixture())))
  expect(screen.getByText('No comparable ranking')).toBeVisible()
  expect(screen.queryByRole('meter')).not.toBeInTheDocument()
})
