// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { AuthContext } from '../src/auth/useAuth'
import type { AuthUser } from '../src/auth/useAuth'
import { LanguageToggle } from '../src/components/ui/LanguageToggle'
import { AccountLanguage } from '../src/i18n/AccountLanguage'
import { i18n, languageKey } from '../src/i18n'
import { translated } from '../src/i18n/translated'
import { describeWeather, forecastTimes, formatMetric, formatWindFrom } from '../src/pages/weather/weatherFormatting'
import { deferred, jsonResponse, mockFetch } from './fixtures/api'
import { sampleFarmer } from './fixtures/profiles'

test('Hindi catalogs cover all bundled keys and keep scientific interpolation parameters', () => {
  const parameters = (copy: string) => [...copy.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort()
  for (const namespace of ['common', 'weather', 'advisory']) {
    const english = i18n.getResourceBundle('en', namespace) as Record<string, string>
    const hindi = i18n.getResourceBundle('hi', namespace) as Record<string, string>
    expect(Object.keys(hindi).sort()).toEqual(Object.keys(english).sort())
    for (const [key, copy] of Object.entries(english)) {
      expect(hindi[key], key).not.toBe('')
      expect(parameters(hindi[key]), key).toEqual(parameters(copy))
    }
  }
})

test('account preference applies privately until the user chooses, then late profile results and sign-out preserve that choice', async () => {
  const user = userEvent.setup()
  const stale = deferred<Response>()
  const owner = { uid: 'fixture-owner', getIdToken: async () => 'fixture.owner.token' }
  const other = { uid: 'fixture-other', getIdToken: async () => 'fixture.other.token' }
  const session = {
    observe: () => () => {}, register: async () => {}, login: async () => {}, resetPassword: async () => {}, logout: async () => {},
  }
  const fetch = mockFetch(async (request) => {
    expect(new URL(request.url).pathname).toBe('/preview/api/v1/profile')
    const token = request.headers.get('Authorization')
    if (token === 'Bearer fixture.owner.token') return jsonResponse({ ...sampleFarmer, preferred_language: 'hi' })
    expect(token).toBe('Bearer fixture.other.token')
    return stale.promise
  })
  const element = (current: AuthUser | null) => (
    <AuthContext value={{ status: 'ready', user: current, session }}><AccountLanguage /><LanguageToggle /></AuthContext>
  )
  const { rerender } = render(element(owner))
  const button = screen.getByRole('button', { name: 'हिंदी' })
  await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
  expect(document.documentElement).toHaveAttribute('lang', 'hi')
  expect(localStorage.getItem(languageKey)).toBeNull()
  expect(describeWeather(0).label).toMatch(/\p{Script=Devanagari}/u)
  expect(formatWindFrom(225)).toMatch(/\p{Script=Devanagari}.*225°/u)
  expect(formatMetric(0.257, 'm³/m³')).toBe('0.257 m³/m³')
  expect(forecastTimes('Asia/Kolkata').day('2026-07-16')).toMatch(/16.*\p{Script=Devanagari}/u)
  const text = { translations: { explanation: [{ key: 'no_upcoming_period', params: { hours: 24 } }] } }
  expect(translated(text, 'explanation', 'English original')).toMatch(/24.*\p{Script=Devanagari}/u)
  expect(translated(text, 'missing', 'English original')).toBe('English original')
  i18n.addResource('en', 'common', 'test_missing_hindi', 'English fallback')
  expect(i18n.t('test_missing_hindi')).toBe('English fallback')

  rerender(element(other))
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  await user.click(screen.getByRole('button', { name: 'English' }))
  await act(async () => stale.resolve(jsonResponse({ ...sampleFarmer, preferred_language: 'hi' })))
  expect(button).toHaveAttribute('aria-pressed', 'false')
  expect(localStorage.getItem(languageKey)).toBe('en')
  rerender(element(null))
  expect(document.documentElement).toHaveAttribute('lang', 'en')

  await user.click(button)
  expect(document.documentElement).toHaveAttribute('lang', 'hi')
  expect(localStorage.getItem(languageKey)).toBe('hi')
  expect(fetch).toHaveBeenCalledTimes(2)

  vi.resetModules()
  const reloaded = await import('../src/i18n')
  expect(reloaded.i18n.resolvedLanguage).toBe('hi')
  expect(reloaded.hasExplicitLanguage()).toBe(true)
})
