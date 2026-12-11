// @vitest-environment jsdom
import { StrictMode, useState } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import { ThemeSelector } from '../src/components/ui/ThemeSelector'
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

function renderSelector() {
  return render(<ThemeProvider><ThemeSelector /></ThemeProvider>)
}

function selector() {
  return screen.getByRole('combobox', { name: 'Theme' })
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
  renderSelector()
  expect(selector()).toHaveValue(preference)
  expect(root).toHaveAttribute('data-theme', resolved)
  expect(localStorage.getItem(themeKey)).toBe(stored)
})

test('the provider adopts the validated bootstrap preference without a second storage read', () => {
  mockSystem(true)
  root.dataset.themePreference = 'light'
  const getItem = vi.spyOn(Storage.prototype, 'getItem')
  renderSelector()
  expect(selector()).toHaveValue('light')
  expect(root).toHaveAttribute('data-theme', 'light')
  expect(getItem).not.toHaveBeenCalled()
})

test('when storage access fails the theme still follows the system and accepts a session selection', async () => {
  const user = userEvent.setup()
  mockSystem(true)
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new DOMException('Unavailable', 'SecurityError') })
  renderSelector()
  expect(selector()).toHaveValue('system')
  expect(root).toHaveAttribute('data-theme', 'dark')
  await user.selectOptions(selector(), 'light')
  expect(root).toHaveAttribute('data-theme', 'light')
  expect(selector()).toHaveValue('light')
})

test('a storage write error preserves the working in-memory selection', async () => {
  const user = userEvent.setup()
  mockSystem(false)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError') })
  renderSelector()
  await user.selectOptions(selector(), 'dark')
  expect(root).toHaveAttribute('data-theme', 'dark')
  expect(localStorage.getItem(themeKey)).toBeNull()
})

test('only System subscribes, explicit changes persist, and StrictMode cleans up listeners', async () => {
  const user = userEvent.setup()
  const system = mockSystem(false)
  const { unmount } = render(<StrictMode><ThemeProvider><ThemeSelector /></ThemeProvider></StrictMode>)
  expect(root).toHaveAttribute('data-theme', 'light')
  system.setDark(true)
  expect(root).toHaveAttribute('data-theme', 'dark')
  await user.selectOptions(selector(), 'light')
  expect(localStorage.getItem(themeKey)).toBe('light')
  system.setDark(false)
  system.setDark(true)
  expect(root).toHaveAttribute('data-theme', 'light')
  await user.selectOptions(selector(), 'dark')
  expect(localStorage.getItem(themeKey)).toBe('dark')
  await user.selectOptions(selector(), 'system')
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
  render(<ThemeProvider><ThemeSelector /><Draft /></ThemeProvider>)
  const draft = screen.getByRole('textbox', { name: 'Draft' })
  await user.type(draft, 'A working draft')
  await user.selectOptions(selector(), 'dark')
  expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(draft)
  expect(draft).toHaveValue('A working draft')
})

test('Dashboard theme changes preserve the rendered registry and make no readiness or discovery calls', async () => {
  const user = userEvent.setup()
  mockSystem(false)
  window.history.replaceState({}, '', '/')
  const fetch = mockFetch(async (request) => new URL(request.url).pathname.endsWith('/health/ready')
    ? jsonResponse({ status: 'ready' })
    : jsonResponse({ modules: registryModules, total_planned_features: 64 }))
  render(<StrictMode><ThemeProvider><App /></ThemeProvider></StrictMode>)
  const dashboard = screen.getByRole('main', { name: 'Dashboard' })
  await screen.findByText('Backend foundation ready')
  await screen.findByText('64')
  await user.selectOptions(selector(), 'dark')
  await waitFor(() => expect(root).toHaveAttribute('data-theme', 'dark'))
  expect(screen.getByRole('main', { name: 'Dashboard' })).toBe(dashboard)
  expect(screen.getByText('64')).toBeInTheDocument()
  expect(fetch).toHaveBeenCalledTimes(2)
})
