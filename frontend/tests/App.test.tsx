// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { jsonResponse, mockFetch, registryModules } from './fixtures/api'

const missingDialogMethods = (['showModal', 'close'] as const).filter(
  (method) => typeof HTMLDialogElement.prototype[method] !== 'function',
)

beforeAll(() => {
  // Supply only the open attribute changes missing from jsdom's dialog implementation.
  for (const method of missingDialogMethods) {
    Object.defineProperty(HTMLDialogElement.prototype, method, {
      configurable: true,
      value(this: HTMLDialogElement) { this.open = method === 'showModal' },
    })
  }
})

afterAll(() => {
  for (const method of missingDialogMethods) Reflect.deleteProperty(HTMLDialogElement.prototype, method)
})

beforeEach(() => {
  window.history.replaceState({}, '', '/')
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  vi.stubGlobal('matchMedia', (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  }))
})

function renderAt(path: string) {
  window.history.replaceState({}, '', path)
  return render(<ThemeProvider><App /></ThemeProvider>)
}

function routeFixtures() {
  return mockFetch(async (request) => {
    const path = new URL(request.url).pathname
    if (path === '/preview/health/ready') return jsonResponse({ status: 'ready' })
    if (path === '/preview/api/v1/modules') return jsonResponse({ modules: registryModules, total_planned_features: 64 })
    if (path === '/preview/api/v1/schemes/catalog') return jsonResponse({ catalog_version: 'fixture-v1', items: [], total: 0, limit: 2, offset: 0 })
    const module = registryModules.find(({ id }) => path === `/preview/api/v1/${id}/status`)
    if (module) return jsonResponse(module)
    throw new Error('Unexpected fixture request')
  })
}

const sidebarLink = (name: string) => within(screen.getByRole('complementary')).getByRole('link', { name })

test('the root displays Dashboard and activates its sidebar link', async () => {
  routeFixtures()
  renderAt('/')
  expect(await screen.findByRole('heading', { level: 1, name: 'Intelligence for smarter farming.' })).toBeInTheDocument()
  expect(sidebarLink('Dashboard')).toHaveAttribute('aria-current', 'page')
  expect(await screen.findByText('64')).toBeInTheDocument()
})

test.each(registryModules)('the direct /$id route uses the shared introduction and activates $name', async ({ id, name, status, planned_features }) => {
  routeFixtures()
  renderAt(`/${id}`)
  const heading = await screen.findByRole('heading', { level: 1, name })
  const intro = heading.closest<HTMLElement>('.shared-module-intro')!
  expect(intro).toHaveAttribute('data-domain', id)
  expect(intro.querySelector('.module-intro-icon svg')).toHaveAttribute('aria-hidden', 'true')
  expect(intro.querySelector('.module-intro-copy p')).toHaveTextContent(/\S/)
  expect(intro.querySelector('.module-intro-summary')).toHaveTextContent(/\S/)
  const availability = await within(intro).findByText(`${planned_features} planned features`)
  expect(availability.closest('[role="status"]')).toHaveTextContent(status === 'available' ? 'Available' : 'Partially available')
  expect(sidebarLink(name)).toHaveAttribute('aria-current', 'page')
  expect(sidebarLink('Dashboard')).not.toHaveAttribute('aria-current')
})

test('sidebar navigation sets focus and title and Back to Dashboard returns home', async () => {
  const user = userEvent.setup()
  routeFixtures()
  renderAt('/')
  expect(await screen.findByText('64')).toBeInTheDocument()
  await user.click(sidebarLink('Market Intelligence'))
  expect(window.location.pathname).toBe('/market')
  expect(document.title).toBe('Market Intelligence | FutureCrop')
  expect(screen.getByRole('main', { name: 'Market Intelligence' })).toHaveFocus()
  expect(await screen.findByText('8 planned features')).toBeInTheDocument()
  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(window.location.pathname).toBe('/')
  expect(await screen.findByText('64')).toBeInTheDocument()
})

test('unknown routes offer a working return to Dashboard', async () => {
  const user = userEvent.setup()
  routeFixtures()
  renderAt('/unknown-page')
  expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  expect(sidebarLink('Dashboard')).not.toHaveAttribute('aria-current')
  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(await screen.findByText('64')).toBeInTheDocument()
})

test('the drawer opens, focuses its close button, and restores the opener on close', async () => {
  const user = userEvent.setup()
  routeFixtures()
  renderAt('/')
  expect(await screen.findByText('64')).toBeInTheDocument()
  const opener = screen.getByRole('button', { name: 'Open navigation' })
  await user.click(opener)
  expect(opener).toHaveAttribute('aria-expanded', 'true')
  const close = within(screen.getByRole('dialog', { name: 'Navigation' })).getByRole('button', { name: 'Close navigation' })
  expect(close).toHaveFocus()
  await user.click(close)
  expect(opener).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(opener).toHaveFocus()
})

test('dialog cancel and backdrop events dismiss the drawer, and its links navigate', async () => {
  const user = userEvent.setup()
  routeFixtures()
  renderAt('/')
  expect(await screen.findByText('64')).toBeInTheDocument()
  const opener = screen.getByRole('button', { name: 'Open navigation' })
  await user.click(opener)
  // jsdom does not perform the browser's native Escape to cancel translation.
  const cancel = new Event('cancel', { cancelable: true })
  fireEvent(screen.getByRole('dialog'), cancel)
  expect(cancel.defaultPrevented).toBe(true)
  expect(opener).toHaveFocus()
  await user.click(opener)
  fireEvent.click(screen.getByRole('dialog'))
  expect(opener).toHaveAttribute('aria-expanded', 'false')
  await user.click(opener)
  await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'AgriWeather Intelligence' }))
  expect(window.location.pathname).toBe('/weather')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(await screen.findByText('23 planned features')).toBeInTheDocument()
})

test('the development design showcase works without a backend request', async () => {
  const user = userEvent.setup()
  const fetch = mockFetch()
  renderAt('/dev/design-system')
  expect(await screen.findByRole('heading', { name: 'FutureCrop' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Use sample label' }))
  expect(screen.getByRole('textbox', { name: 'Preview label' })).toHaveValue('Example card')
  await user.click(screen.getByRole('button', { name: 'Apply preview' }))
  expect(screen.getByText(/Preview updated: Example card/)).toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()
})
