// @vitest-environment jsdom
import { StrictMode, useState } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import { ThemeToggle, UseSystemAppearance } from '../src/components/ui/ThemeToggle'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { darkScheme, themeKey } from '../src/theme/preference'
import { jsonResponse, mockFetch, registryModules } from './fixtures/api'

const root = document.documentElement

function mockSystem(matches: boolean) {
  const events = new EventTarget()
  const media = {
    matches,
    addEventListener: vi.fn(events.addEventListener.bind(events)),
    removeEventListener: vi.fn(events.removeEventListener.bind(events)),
  }
  vi.stubGlobal('matchMedia', vi.fn((query: string) => {
    if (query === '(min-width: 64rem)') return { matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }
    expect(query).toBe(darkScheme)
    return media
  }))
  return {
    media,
    setDark(dark: boolean) {
      act(() => {
        media.matches = dark
        events.dispatchEvent(new Event('change'))
      })
    },
  }
}

function renderToggle() {
  return render(<ThemeProvider><ThemeToggle /></ThemeProvider>)
}

function toggle() {
  return screen.getByRole('switch', { name: 'Dark mode' })
}

function clearPreference() {
  localStorage.clear()
  delete root.dataset.theme
  delete root.dataset.themePreference
}

beforeEach(clearPreference)
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  clearPreference()
})

test.each([
  [null, 'system', 'dark'],
  ['light', 'light', 'light'],
  ['dark', 'dark', 'dark'],
  ['system', 'system', 'dark'],
  ['invalid', 'system', 'dark'],
])('initial preference %s resolves through the validated theme policy', (stored, preference, resolved) => {
  mockSystem(true)
  if (stored !== null) localStorage.setItem(themeKey, stored)
  renderToggle()
  expect(toggle()).toHaveAttribute('aria-checked', String(resolved === 'dark'))
  expect(root).toHaveAttribute('data-theme-preference', preference)
  expect(root).toHaveAttribute('data-theme', resolved)
  expect(localStorage.getItem(themeKey)).toBe(stored)
})

test('the provider adopts the validated bootstrap preference without a second storage read', () => {
  mockSystem(true)
  root.dataset.themePreference = 'light'
  const getItem = vi.spyOn(Storage.prototype, 'getItem')
  renderToggle()
  expect(toggle()).not.toBeChecked()
  expect(root).toHaveAttribute('data-theme', 'light')
  expect(getItem).not.toHaveBeenCalled()
})

test('when storage access fails the theme still follows the system and accepts a session selection', async () => {
  const user = userEvent.setup()
  mockSystem(true)
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new DOMException('Unavailable', 'SecurityError') })
  renderToggle()
  expect(toggle()).toBeChecked()
  expect(root).toHaveAttribute('data-theme-preference', 'system')
  expect(root).toHaveAttribute('data-theme', 'dark')
  await user.click(toggle())
  expect(root).toHaveAttribute('data-theme', 'light')
  expect(toggle()).not.toBeChecked()
})

test('a storage write error preserves the working in-memory selection', async () => {
  const user = userEvent.setup()
  mockSystem(false)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError') })
  renderToggle()
  await user.click(toggle())
  expect(root).toHaveAttribute('data-theme', 'dark')
  expect(localStorage.getItem(themeKey)).toBeNull()
})

test('only System subscribes, explicit changes persist, and StrictMode cleans up listeners', async () => {
  const user = userEvent.setup()
  const system = mockSystem(false)
  const { unmount } = render(<StrictMode><ThemeProvider><ThemeToggle /><UseSystemAppearance /></ThemeProvider></StrictMode>)
  const followSystem = screen.getByRole('button', { name: 'Use system appearance' })
  expect(followSystem).toHaveAttribute('aria-pressed', 'true')
  expect(root).toHaveAttribute('data-theme', 'light')
  system.setDark(true)
  expect(root).toHaveAttribute('data-theme', 'dark')
  expect(toggle()).toBeChecked()
  toggle().focus()
  await user.keyboard(' ')
  expect(toggle()).toHaveFocus()
  expect(followSystem).toHaveAttribute('aria-pressed', 'false')
  expect(localStorage.getItem(themeKey)).toBe('light')
  system.setDark(false)
  system.setDark(true)
  expect(root).toHaveAttribute('data-theme', 'light')
  await user.keyboard('{Enter}')
  expect(localStorage.getItem(themeKey)).toBe('dark')
  await user.click(followSystem)
  expect(followSystem).toHaveAttribute('aria-pressed', 'true')
  expect(localStorage.getItem(themeKey)).toBe('system')
  system.setDark(false)
  expect(root).toHaveAttribute('data-theme', 'light')
  unmount()
  expect(system.media.removeEventListener.mock.calls).toEqual(system.media.addEventListener.mock.calls)
  system.setDark(true)
  expect(root).toHaveAttribute('data-theme', 'light')
})

test('a change preserves child state and element identity', async () => {
  mockSystem(false)
  const user = userEvent.setup()
  function Draft() {
    const [value, setValue] = useState('')
    return <input aria-label="Draft" value={value} onChange={(event) => setValue(event.currentTarget.value)} />
  }
  render(<ThemeProvider><ThemeToggle /><Draft /></ThemeProvider>)
  const draft = screen.getByRole('textbox', { name: 'Draft' })
  await user.type(draft, 'A working draft')
  await user.click(toggle())
  expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(draft)
  expect(draft).toHaveValue('A working draft')
})

test('Dashboard theme changes preserve the rendered registry and catalog without new calls', async () => {
  const user = userEvent.setup()
  mockSystem(false)
  window.history.replaceState({}, '', '/')
  const fetch = mockFetch(async (request) => {
    const path = new URL(request.url).pathname
    if (path.endsWith('/health/ready')) return jsonResponse({ status: 'ready' })
    if (path.endsWith('/schemes/catalog')) return jsonResponse({ catalog_version: 'fixture-v1', items: [], total: 0, limit: 2, offset: 0 })
    return jsonResponse({ modules: registryModules, total_planned_features: 64 })
  })
  render(<StrictMode><ThemeProvider><App /></ThemeProvider></StrictMode>)
  const dashboard = screen.getByRole('main', { name: 'Dashboard' })
  await screen.findByText('Backend ready')
  await screen.findByText('Module information loaded.')
  await user.click(toggle())
  await waitFor(() => expect(root).toHaveAttribute('data-theme', 'dark'))
  expect(screen.getByRole('main', { name: 'Dashboard' })).toBe(dashboard)
  expect(screen.getByText('Module information loaded.')).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(3)
})
