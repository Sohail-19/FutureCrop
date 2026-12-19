import { expect, test } from 'vitest'
import config from '../vercel.json'
import { moduleNavigation } from '../src/navigation/modules'
import { privateNavigation } from '../src/auth/navigation'

test('Vercel history rewrites cover module, private and authentication routes without capturing assets', () => {
  const supported: string[] = [...moduleNavigation, ...privateNavigation].map(({ path }) => path)
  supported.push('/login', '/register', '/forgot-password')
  expect(config.rewrites.map(({ source }) => source).sort()).toEqual(supported.sort())
  expect(config.rewrites.every(({ destination }) => destination === '/index.html')).toBe(true)
  expect(config.trailingSlash).toBe(false)
  expect(config.rewrites.some(({ source }) => source.includes('assets') || source.includes('(.*)'))).toBe(false)
  const headers = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]))
  expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'")
  expect(headers['X-Content-Type-Options']).toBe('nosniff')
  expect(headers['Permissions-Policy']).toContain('geolocation=(self)')
  expect(headers['Permissions-Policy']).toContain('microphone=(self)')
})
