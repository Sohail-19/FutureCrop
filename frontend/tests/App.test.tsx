// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import { AuthContext } from '../src/auth/useAuth'
import { AppLayout } from '../src/components/layout/AppLayout'
import { i18n } from '../src/i18n'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { jsonResponse, mockFetch, registryModules } from './fixtures/api'

const missingDialogMethods = (['showModal', 'close'] as const).filter(
  (method) => typeof HTMLDialogElement.prototype[method] !== 'function',
)
const desktopQuery = '(min-width: 64rem)'
let desktop: EventTarget & { matches: boolean }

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

beforeEach(async () => {
  await i18n.changeLanguage('en')
  localStorage.clear()
  window.history.replaceState({}, '', '/')
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
  desktop = Object.assign(new EventTarget(), { matches: false })
  vi.stubGlobal('matchMedia', (query: string) => query === desktopQuery ? desktop :
    Object.assign(new EventTarget(), { matches: false }))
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
  expect(await screen.findByText('Module information loaded.')).toBeInTheDocument()
  expect(screen.queryByText(/development preview|planned features|planned modules/i)).not.toBeInTheDocument()
  await act(async () => { await i18n.changeLanguage('hi') })
  expect(screen.getByText('मॉड्यूल की जानकारी लोड हो गई।')).toBeInTheDocument()
  expect(screen.queryByText(/विकास पूर्वावलोकन|स्वीकृत सुविधाएँ|प्रस्तावित सुविधाएँ/)).not.toBeInTheDocument()
  expect(screen.queryByText('कृषि सुविधाएँ उपलब्ध', { exact: true })).not.toBeInTheDocument()
  expect(screen.queryByText('कुछ कृषि सुविधाएँ उपलब्ध', { exact: true })).not.toBeInTheDocument()
})

test.each(registryModules)('the direct /$id route uses the shared introduction and activates $name', async ({ id, name }) => {
  routeFixtures()
  renderAt(`/${id}`)
  const heading = await screen.findByRole('heading', { level: 1, name })
  const intro = heading.closest<HTMLElement>('.shared-module-intro')!
  expect(intro).toHaveAttribute('data-domain', id)
  expect(intro.querySelector('.module-intro-icon svg')).toHaveAttribute('aria-hidden', 'true')
  expect(intro.querySelector('.module-intro-copy p')).toHaveTextContent(/\S/)
  expect(intro.querySelector('.module-intro-summary')).toHaveTextContent(/\S/)
  const status = await within(intro).findByText('Module information loaded.')
  expect(status).toHaveClass('sr-only')
  expect(within(intro).queryByText(/^(Some tools available|Tools available)$/)).not.toBeInTheDocument()
  expect(sidebarLink(name)).toHaveAttribute('aria-current', 'page')
  expect(sidebarLink('Dashboard')).not.toHaveAttribute('aria-current')
})

test('sidebar navigation sets focus and title and Back to Dashboard returns home', async () => {
  const user = userEvent.setup()
  routeFixtures()
  renderAt('/')
  expect(await screen.findByText('Module information loaded.')).toBeInTheDocument()
  await user.click(sidebarLink('Market Intelligence'))
  expect(window.location.pathname).toBe('/market')
  expect(document.title).toBe('Market Intelligence | FutureCrop')
  expect(screen.getByRole('main', { name: 'Market Intelligence' })).toHaveFocus()
  expect(await screen.findByText('Module information loaded.')).toBeInTheDocument()
  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(window.location.pathname).toBe('/')
  expect(await screen.findByText('Module information loaded.')).toBeInTheDocument()
})

test('unknown routes offer a working return to Dashboard', async () => {
  const user = userEvent.setup()
  routeFixtures()
  renderAt('/unknown-page')
  expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  expect(sidebarLink('Dashboard')).not.toHaveAttribute('aria-current')
  await user.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  expect(await screen.findByText('Module information loaded.')).toBeInTheDocument()
})

test('the drawer opens, focuses its close button, and restores the opener on close', async () => {
  const user = userEvent.setup()
  routeFixtures()
  renderAt('/')
  expect(await screen.findByText('Module information loaded.')).toBeInTheDocument()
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

test('mobile preferences and readiness are reachable inside the drawer and keep its keyboard boundaries', async () => {
  const user = userEvent.setup()
  const fetch = routeFixtures()
  renderAt('/schemes')
  const banner = screen.getByRole('banner', { name: 'Workspace' })
  expect(banner.querySelector('[data-workspace-title]')).toHaveTextContent('Government Schemes Advisor')
  expect(screen.queryByRole('switch', { name: 'Dark mode' })).not.toBeInTheDocument()
  expect(screen.queryByText('Backend ready')).not.toBeInTheDocument()
  await user.click(within(banner).getByRole('button', { name: 'Open navigation' }))
  const dialog = screen.getByRole('dialog', { name: 'Navigation' })
  const controls = within(dialog)
  expect(controls.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  expect(controls.getByRole('link', { name: 'Government Schemes Advisor' })).toHaveAttribute('aria-current', 'page')
  expect(await controls.findByText('Backend ready')).toBeVisible()
  expect(document.documentElement.style.overflowY).toBe('hidden')
  await user.tab({ shift: true })
  const theme = controls.getByRole('switch', { name: 'Dark mode' })
  expect(theme).toHaveFocus()
  await user.tab()
  expect(controls.getByRole('button', { name: 'Close navigation' })).toHaveFocus()
  await user.click(controls.getByRole('button', { name: 'हिंदी' }))
  const hindi = within(screen.getByRole('dialog', { name: 'नेविगेशन' }))
  expect(hindi.getByRole('link', { name: 'सरकारी योजना सलाह' })).toHaveAttribute('aria-current', 'page')
  expect(hindi.getByRole('link', { name: 'साइन इन करें' })).toHaveAttribute('href', '/login')
  expect(hindi.getByRole('button', { name: 'हिंदी' })).toHaveFocus()
  expect(banner.querySelector('[data-workspace-title]')).toHaveTextContent('सरकारी योजना सलाह')
  await user.click(hindi.getByRole('switch', { name: 'गहरा मोड' }))
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  expect(window.location.pathname).toBe('/schemes')

  act(() => { desktop.matches = true; desktop.dispatchEvent(new Event('change')) })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'नेविगेशन खोलें' })).not.toBeInTheDocument()
  expect(within(banner).getByRole('switch', { name: 'गहरा मोड' })).toBeChecked()
  expect(screen.getByRole('main')).toHaveFocus()
  expect(document.documentElement.style.overflowY).toBe('')
  expect(fetch.mock.calls.filter(([request]) => new URL(request.url).pathname === '/preview/health/ready')).toHaveLength(1)
})

test('the signed-in mobile drawer exposes Account and signs out through the existing session', async () => {
  routeFixtures()
  const user = userEvent.setup()
  const logout = vi.fn()
  function SignedInShell() {
    const [signedIn, setSignedIn] = useState(true)
    const session = {
      observe: () => () => {}, register: vi.fn(), login: vi.fn(), resetPassword: vi.fn(),
      logout: async () => { logout(); setSignedIn(false) },
    }
    return <AuthContext value={{ status: 'ready', session,
      user: signedIn ? { uid: 'fixture', getIdToken: async () => 'synthetic.fixture.token' } : null }}>
      <Routes><Route element={<AppLayout />}><Route index element={<p>Test workspace</p>} /></Route></Routes>
    </AuthContext>
  }
  render(<ThemeProvider><MemoryRouter><SignedInShell /></MemoryRouter></ThemeProvider>)
  const opener = screen.getByRole('button', { name: 'Open navigation' })
  await user.click(opener)
  const drawer = within(screen.getByRole('dialog'))
  expect(drawer.getByRole('link', { name: 'Account' })).toHaveAttribute('href', '/account')
  await user.click(drawer.getByRole('button', { name: 'Sign out' }))
  expect(logout).toHaveBeenCalledOnce()
  expect(opener).toHaveFocus()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await user.click(opener)
  expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Sign in' })).toBeVisible()
})

test('direct lazy section links focus their target and same-route history targets keep the workspace', async () => {
  routeFixtures()
  renderAt('/crop#crop-fields')
  const field = await screen.findByRole('heading', { name: 'Field conditions' })
  await waitFor(() => expect(field).toHaveFocus())
  await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  act(() => {
    window.history.replaceState({}, '', '/crop#crop-catalog-title')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.documentElement.style.overflowY).toBe('')
  expect(document.getElementById('crop-catalog-title')).toHaveFocus()
  expect(document.title).toBe('Crop Intelligence | FutureCrop')
})

test('the shell updates its scroll offset when the banner wraps and clears it when leaving the shell', async () => {
  let height = 57
  let resize: (() => void) | undefined
  const disconnect = vi.fn()
  vi.stubGlobal('ResizeObserver', class {
    constructor(onResize: () => void) { resize = onResize }
    observe = vi.fn()
    disconnect = disconnect
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 320, height))
  routeFixtures()
  const view = renderAt('/')
  const styles = document.documentElement.style
  expect(styles.getPropertyValue('--workspace-header-height')).toBe('57px')
  height = 83.3
  act(() => resize?.())
  expect(styles.getPropertyValue('--workspace-header-height')).toBe('84px')
  view.unmount()
  expect(disconnect).toHaveBeenCalledOnce()
  expect(styles.getPropertyValue('--workspace-header-height')).toBe('')
})

test('dialog cancel and backdrop events dismiss the drawer, and its links navigate', async () => {
  const user = userEvent.setup()
  routeFixtures()
  renderAt('/')
  expect(await screen.findByText('Module information loaded.')).toBeInTheDocument()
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
  expect(await screen.findByText('Module information loaded.', { exact: true })).toBeInTheDocument()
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
