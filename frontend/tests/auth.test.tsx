// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import { getAuthenticatedIdentity } from '../src/api/auth'
import { requestJson } from '../src/api/client'
import { readReturnPath } from '../src/auth/navigation'
import { ThemeProvider } from '../src/theme/ThemeProvider'
import { deferred, jsonResponse, mockFetch, registryModules, sentinel } from './fixtures/api'

const sdk = vi.hoisted(() => ({
  initializeApp: vi.fn(),
  initializeAuth: vi.fn(),
  observe: vi.fn(),
  register: vi.fn(),
  login: vi.fn(),
  reset: vi.fn(),
  logout: vi.fn(),
  indexedDb: Symbol('Firebase IndexedDB persistence'),
  local: Symbol('Firebase local persistence'),
  memory: Symbol('Firebase memory persistence'),
}))

vi.mock('firebase/app', () => ({
  initializeApp: sdk.initializeApp,
}))

vi.mock('firebase/auth', () => ({
  initializeAuth: sdk.initializeAuth,
  onAuthStateChanged: sdk.observe,
  createUserWithEmailAndPassword: sdk.register,
  signInWithEmailAndPassword: sdk.login,
  sendPasswordResetEmail: sdk.reset,
  signOut: sdk.logout,
  indexedDBLocalPersistence: sdk.indexedDb,
  browserLocalPersistence: sdk.local,
  inMemoryPersistence: sdk.memory,
}))

const verifiedIdentity = { uid: 'verified-fixture', email: 'verified@example.test', email_verified: true }
const credentialEmail = 'farmer@example.test'
const credentialPassword = 'synthetic-only-password'
const token = 'fixture.signed.token'

const fakeUser = { uid: 'fixture-user', getIdToken: vi.fn() }
let session: typeof fakeUser | null
let callback: ((user: typeof fakeUser | null) => void) | undefined

function emit(user: typeof fakeUser | null) {
  session = user
  callback?.(user)
}

function configure() {
  // Format-compatible fixture values. These never identify a Firebase project on the network.
  vi.stubEnv('VITE_FIREBASE_API_KEY', 'AIza' + 'x'.repeat(35))
  vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'fixture-auth-project.firebaseapp.com')
  vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'fixture-auth-project')
  vi.stubEnv('VITE_FIREBASE_APP_ID', '1:123:web:abcdef')
}

function backend() {
  return mockFetch(async (request) => {
    const url = new URL(request.url)
    if (url.pathname.endsWith('/auth/me')) {
      expect(request.headers.get('Authorization')).toBe('Bearer ' + token)
      expect(request.redirect).toBe('error')
      expect(request.credentials).toBe('omit')
      return jsonResponse(verifiedIdentity)
    }
    if (url.pathname.endsWith('/api/v1/profile')) {
      expect(request.headers.get('Authorization')).toBe('Bearer ' + token)
      return jsonResponse(null)
    }
    expect(request.headers.has('Authorization')).toBe(false)
    if (url.pathname.endsWith('/health/ready')) return jsonResponse({ status: 'ready' })
    if (url.pathname.endsWith('/modules')) return jsonResponse({ modules: registryModules, total_planned_features: 64 })
    if (url.pathname.endsWith('/weather/status')) return jsonResponse(registryModules[1])
    throw new Error('Unexpected fixture request.')
  })
}

function renderAt(path: string) {
  window.history.replaceState(null, '', path)
  return render(<ThemeProvider><App /></ThemeProvider>)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(min-width: 64rem)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))
  localStorage.clear()
  fakeUser.getIdToken.mockResolvedValue(token)
  callback = undefined
  session = null
  sdk.initializeApp.mockReturnValue({ name: 'futurecrop' })
  sdk.initializeAuth.mockReturnValue({ name: 'fixture-auth' })
  sdk.observe.mockImplementation((_auth, observer: typeof callback) => {
    callback = observer
    observer?.(session)
    return () => { if (callback === observer) callback = undefined }
  })
  sdk.register.mockImplementation(async () => emit(fakeUser))
  sdk.login.mockImplementation(async () => emit(fakeUser))
  sdk.logout.mockImplementation(async () => emit(null))
  sdk.reset.mockResolvedValue(undefined)
})

test('missing and invalid configuration keep the account form disabled and public weather accessible', async () => {
  configure()
  vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'unrelated.example.test')
  const fetch = backend()
  renderAt('/login')
  expect(await screen.findByText(/Authentication configuration is required/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled()
  expect(sdk.initializeAuth).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('link', { name: 'Back to Dashboard' }))
  await userEvent.click(await within(screen.getByRole('main', { name: 'Dashboard' })).findByRole('link', { name: 'AgriWeather Intelligence' }))
  expect(await screen.findByRole('heading', { name: 'Choose a location' })).toBeVisible()
  expect(sdk.initializeAuth).not.toHaveBeenCalled()
})

test('a guarded route waits for restoration, returns to Account after sign-in, and signs out', async () => {
  configure()
  const fetch = backend()
  const observer = deferred<void>()
  sdk.observe.mockImplementation((_auth, onUser: typeof callback) => {
    callback = onUser
    void observer.promise.then(() => onUser?.(null))
    return vi.fn()
  })
  renderAt('/account')
  expect(await screen.findByText('Restoring your session…')).toBeVisible()
  expect(fetch.mock.calls.some(([request]) => request.url.endsWith('/auth/me'))).toBe(false)
  await act(async () => observer.resolve())
  const user = userEvent.setup()
  await screen.findByRole('heading', { name: 'Welcome back' })
  expect(window.location.pathname).toBe('/login')
  await user.type(screen.getByRole('textbox', { name: 'Email address' }), credentialEmail)
  await user.type(screen.getByLabelText(/^Password/), credentialPassword)
  await user.click(screen.getByRole('button', { name: 'Show password' }))
  expect(screen.getByLabelText(/^Password/)).toHaveAttribute('type', 'text')
  await user.click(screen.getByRole('button', { name: 'Hide password' }))
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByText(verifiedIdentity.email)).toBeVisible()
  expect(window.location.pathname).toBe('/account')
  expect(sdk.login).toHaveBeenCalledWith(expect.anything(), credentialEmail, credentialPassword)
  await waitFor(() => expect(fakeUser.getIdToken).toHaveBeenCalledTimes(2))
  await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Sign out' }))
  expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeVisible()
  expect(screen.queryByText(verifiedIdentity.email)).not.toBeInTheDocument()
  expect(sdk.logout).toHaveBeenCalledOnce()
})

test('validates registration accessibly and delegates account creation to Firebase', async () => {
  configure()
  backend()
  const user = userEvent.setup()
  renderAt('/register')
  const button = await screen.findByRole('button', { name: 'Create account' })
  await user.click(button)
  expect(screen.getByText('Enter a valid email address.')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Email address' })).toHaveFocus()
  expect(sdk.register).not.toHaveBeenCalled()
  await user.type(screen.getByRole('textbox', { name: 'Email address' }), credentialEmail)
  await user.type(screen.getByLabelText(/^Password/), credentialPassword)
  await user.type(screen.getByLabelText(/^Confirm password/), 'different')
  await user.click(button)
  expect(screen.getByText('Confirm the same password.')).toBeVisible()
  expect(screen.getByLabelText(/^Confirm password/)).toHaveFocus()
  await user.clear(screen.getByLabelText(/^Confirm password/))
  await user.type(screen.getByLabelText(/^Confirm password/), credentialPassword)
  await user.click(button)
  expect(await screen.findByRole('link', { name: 'Account' })).toBeVisible()
  expect(sdk.register).toHaveBeenCalledWith(expect.anything(), credentialEmail, credentialPassword)
})

test('restores persisted Firebase session after remount and retains identity during theme changes', async () => {
  configure()
  session = fakeUser
  backend()
  const first = renderAt('/account')
  expect(await screen.findByText(verifiedIdentity.email)).toBeVisible()
  expect(sdk.initializeAuth).toHaveBeenCalledWith(expect.anything(), { persistence: [sdk.indexedDb, sdk.local, sdk.memory] })
  first.unmount()
  expect(callback).toBeUndefined()
  renderAt('/account')
  expect(await screen.findByText(verifiedIdentity.email)).toBeVisible()
  expect(sdk.initializeAuth).toHaveBeenCalledTimes(2)
  const tokensBeforeTheme = fakeUser.getIdToken.mock.calls.length
  const observersBeforeTheme = sdk.observe.mock.calls.length
  await userEvent.click(screen.getByRole('switch', { name: 'Dark mode' }))
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  expect(screen.getByText(verifiedIdentity.email)).toBeVisible()
  expect(fakeUser.getIdToken).toHaveBeenCalledTimes(tokensBeforeTheme)
  expect(sdk.observe).toHaveBeenCalledTimes(observersBeforeTheme)
})

test.each(['auth/user-not-found', undefined])('password reset uses the same confirmation for existing and unknown users (%s)', async (code) => {
  configure()
  if (code) sdk.reset.mockRejectedValueOnce({ code, message: sentinel })
  renderAt('/forgot-password')
  const user = userEvent.setup()
  await screen.findByRole('heading', { name: 'Reset your password' })
  await user.type(screen.getByRole('textbox', { name: 'Email address' }), credentialEmail)
  await user.click(screen.getByRole('button', { name: 'Send reset link' }))
  expect(await screen.findByText(/If the address can receive a password reset/)).toBeVisible()
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
  expect(sdk.reset).toHaveBeenCalledWith(expect.anything(), credentialEmail)
})

test.each(['auth/wrong-password', 'auth/user-not-found', 'auth/user-disabled'])('login avoids disclosing account existence or provider details (%s)', async (code) => {
  configure()
  sdk.login.mockRejectedValueOnce({ code, message: sentinel })
  renderAt('/login')
  const user = userEvent.setup()
  await screen.findByRole('heading', { name: 'Welcome back' })
  await user.type(screen.getByRole('textbox', { name: 'Email address' }), credentialEmail)
  await user.type(screen.getByLabelText(/^Password/), credentialPassword)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to sign in with those details.')
  expect(screen.queryByText(sentinel)).not.toBeInTheDocument()
})

test('login return paths are allowlisted and exclude external destinations and authentication routes', () => {
  expect(readReturnPath({ returnTo: '/account' })).toBe('/account')
  expect(readReturnPath({ returnTo: '/profile' })).toBe('/profile')
  expect(readReturnPath({ returnTo: '/farm-profile' })).toBe('/farm-profile')
  for (const path of ['https://external.test', '//external.test', '/login', '/register', '/account?next=elsewhere', '/account/../login']) {
    expect(readReturnPath({ returnTo: path })).toBe('/')
  }
})

test('explicit authentication uses a fresh SDK token while public requests discard untrusted Authorization headers', async () => {
  const fetch = backend()
  await expect(getAuthenticatedIdentity(fakeUser.getIdToken)).resolves.toEqual(verifiedIdentity)
  await requestJson('/health/ready', (value): value is unknown => Boolean(value), { headers: { Authorization: 'Bearer untrusted' } })
  expect(fakeUser.getIdToken).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('unsafe destinations fail before token lookup and cancellation during lookup prevents sending', async () => {
  const fetch = mockFetch()
  const guard = (value: unknown): value is unknown => Boolean(value)
  await expect(requestJson('//external.test/auth/me', guard, { getIdToken: fakeUser.getIdToken })).rejects.toMatchObject({ code: 'CLIENT_ERROR' })
  vi.stubEnv('VITE_API_BASE_URL', 'http://unrelated.example.test')
  await expect(getAuthenticatedIdentity(fakeUser.getIdToken)).rejects.toMatchObject({ code: 'CLIENT_ERROR' })
  expect(fakeUser.getIdToken).not.toHaveBeenCalled()
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test/preview')
  const pending = deferred<string>()
  const controller = new AbortController()
  const result = getAuthenticatedIdentity(() => pending.promise, { signal: controller.signal })
  controller.abort()
  await expect(result).rejects.toMatchObject({ code: 'CANCELLED' })
  pending.resolve(token)
  await pending.promise
  expect(fetch).not.toHaveBeenCalled()
})
