// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import type { AuthState } from '../src/auth/useAuth'
import { AuthContext } from '../src/auth/useAuth'
import { i18n } from '../src/i18n'
import { moduleNavigation } from '../src/navigation/modules'
import { AssistantPage } from '../src/pages/assistant/AssistantPage'
import { AssistantDraftProvider } from '../src/pages/assistant/AssistantDraftProvider'
import { assistantAvailability, assistantQuestion, assistantReply } from './fixtures/assistant'
import { deferred, errorEnvelope, jsonResponse, mockFetch, registryModules } from './fixtures/api'

const assistant = moduleNavigation.find(({ id }) => id === 'assistant')!
const user = { uid: 'controlled-assistant-user', getIdToken: async () => 'browser.fixture.token' }
const ready = (userValue: typeof user | null): AuthState => ({
  status: 'ready', session: {} as Extract<AuthState, { status: 'ready' }>['session'], user: userValue,
})
const page = (auth: AuthState = ready(user)) => <MemoryRouter>
  <AuthContext.Provider value={auth}><AssistantDraftProvider><AssistantPage module={assistant} /></AssistantDraftProvider></AuthContext.Provider>
</MemoryRouter>

function fixtures(reply: (request: Request) => Promise<Response>, availability = assistantAvailability,
  history = () => jsonResponse({ items: [], next_after: null })) {
  return mockFetch(async (request) => {
    const path = new URL(request.url).pathname
    if (path.endsWith('/chat/status')) return jsonResponse(availability)
    if (path.endsWith('/assistant/conversations')) return history()
    if (path.endsWith('/assistant/status')) return jsonResponse(registryModules[4])
    if (path.endsWith('/chat')) return reply(request)
    throw new Error('Unexpected request')
  })
}

async function compose() {
  const composer = await screen.findByRole('textbox', { name: 'Your question' })
  await waitFor(() => expect(screen.queryByText('Checking assistant availability')).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('checkbox', { name: /18 or older/ }))
  fireEvent.change(composer, { target: { value: assistantQuestion.en } })
  return composer
}

beforeEach(async () => {
  localStorage.clear()
  await i18n.changeLanguage('en')
})

test('guest sees sign-in and an unconfigured service gives a disabled composer', async () => {
  const fetch = fixtures(async () => jsonResponse(assistantReply()), { ...assistantAvailability, status: 'unconfigured' })
  const { rerender } = render(page(ready(null)))
  expect(screen.getByRole('heading', { name: 'Sign in to ask a question' })).toBeInTheDocument()
  expect(fetch.mock.calls.every(([request]) => !request.url.endsWith('/chat/status'))).toBe(true)
  rerender(page())
  expect(await screen.findByText('The AI provider has not been configured.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Send question' })).toBeDisabled()
})

test('requires consent and sends one authenticated question with the chosen answer language', async () => {
  const reply = deferred<Response>()
  const requests: Request[] = []
  fixtures((request) => { requests.push(request); return reply.promise })
  render(page())
  expect(screen.getByRole('button', { name: 'Send question' })).toBeDisabled()
  const composer = await compose()
  const form = composer.closest('form')
  const welcome = screen.getByRole('heading', { name: 'What would you like to know about your crop?' })
  expect(form).toHaveAttribute('data-thread', 'empty')
  expect(welcome.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.change(screen.getByRole('combobox', { name: 'Answer language' }), { target: { value: 'hi' } })
  fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true })
  expect(requests).toHaveLength(0)
  fireEvent.keyDown(composer, { key: 'Enter' })
  fireEvent.keyDown(composer, { key: 'Enter' })
  await screen.findByText('Finding reviewed evidence…')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].headers.get('Authorization')).toBe('Bearer browser.fixture.token')
  expect(await requests[0].json()).toMatchObject({ question: assistantQuestion.en, language: 'hi', privacy_acknowledged: true })
  reply.resolve(jsonResponse(assistantReply('hi')))
  expect((await screen.findByText(assistantReply('hi').claims[0].text)).closest('[lang]')).toHaveAttribute('lang', 'hi')
  expect(composer.closest('form')).toHaveAttribute('data-thread', 'active')
  await act(() => i18n.changeLanguage('hi'))
  expect(screen.getByText(assistantReply('hi').claims[0].text)).toBeInTheDocument()
  expect(requests).toHaveLength(1)
})

test('the empty composer may dock for the mobile keyboard and returns to normal flow when it closes', async () => {
  const viewport = Object.assign(new EventTarget(), { scale: 1, offsetTop: 0, height: window.innerHeight })
  vi.stubGlobal('visualViewport', viewport)
  fixtures(async () => jsonResponse(assistantReply()))
  render(page())
  const composer = await screen.findByRole('textbox', { name: 'Your question' })
  const form = composer.closest('form')
  expect(form).toHaveAttribute('data-thread', 'empty')
  expect(form).not.toHaveAttribute('data-keyboard-open')
  composer.focus()
  viewport.height -= 250
  viewport.dispatchEvent(new Event('resize'))
  expect(form).toHaveAttribute('data-keyboard-open')
  expect(form?.style.getPropertyValue('--assistant-keyboard-inset')).toBe('250px')
  viewport.height += 250
  viewport.dispatchEvent(new Event('resize'))
  expect(form).not.toHaveAttribute('data-keyboard-open')
  expect(form?.style.getPropertyValue('--assistant-keyboard-inset')).toBe('0px')
})

test('allows retry after quota errors and stop preserves the draft while rejecting a late response', async () => {
  const reply = deferred<Response>()
  const requests: Request[] = []
  fixtures(async (request) => {
    requests.push(request)
    return requests.length === 1 ? jsonResponse(errorEnvelope('RATE_LIMITED'), { status: 429 }) : reply.promise
  })
  render(page())
  const composer = await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  const retry = await screen.findByRole('button', { name: 'Retry question' })
  expect(composer).toHaveValue(assistantQuestion.en)
  fireEvent.click(retry)
  await waitFor(() => expect(requests).toHaveLength(2))
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
  expect(requests[1].signal.aborted).toBe(true)
  await act(async () => { reply.resolve(jsonResponse(assistantReply())); await reply.promise })
  expect(composer).toHaveValue(assistantQuestion.en)
  expect(screen.queryByText(assistantReply().claims[0].text)).not.toBeInTheDocument()
})

test('renders plain text, expands citations, and clears the transcript when the account changes', async () => {
  const response = assistantReply()
  response.claims[0].text = '<img src=x onerror=alert(1)>'
  fixtures(async () => jsonResponse(response))
  const { rerender } = render(page())
  await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByText(response.claims[0].text)).toBeInTheDocument()
  const conversation = screen.getByRole('log')
  expect(conversation.querySelector('img')).toBeNull()
  fireEvent.click(within(conversation).getByText('Sources', { exact: true }))
  expect(within(conversation).getByRole('link', { name: /Open official source/ })).toHaveAttribute('href', response.citations[0].url)
  rerender(page(ready({ ...user, uid: 'second-user' })))
  expect(screen.queryByText(response.claims[0].text)).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: /18 or older/ })).not.toBeChecked()
})

test('rejects an untrusted citation URL and keeps the question available', async () => {
  const response = assistantReply()
  response.citations[0].url = 'javascript:alert(1)'
  fixtures(async () => jsonResponse(response))
  render(page())
  const composer = await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByRole('button', { name: 'Retry question' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Open official source/ })).not.toBeInTheDocument()
  expect(composer).toHaveValue(assistantQuestion.en)
})


test('shows readable regional names and one safety warning in the chosen answer language', async () => {
  const response = assistantReply()
  response.language = 'hinglish'
  response.safety = ['disease_treatment']
  response.claims[0].safety = ['disease_treatment']
  response.citations[0].geography = { scope: 'state', countries: ['IN'], states: ['IN-PB'], regions: [] }
  fixtures(async () => jsonResponse(response))
  render(page())
  await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  const warning = await screen.findByText(/Ilaaj se pehle apne ilaake/)
  expect(warning.closest('[lang]')).toHaveAttribute('lang', 'hi-Latn')
  expect(screen.getAllByText(/Ilaaj se pehle apne ilaake/)).toHaveLength(1)
  fireEvent.click(screen.getByText('Sources', { exact: true }))
  expect(screen.getByText(/Punjab, India/)).toBeInTheDocument()
  expect(screen.queryByText(/IN-PB/)).not.toBeInTheDocument()
})

test('ignores a late history response after the authenticated account changes', async () => {
  const first = deferred<Response>()
  const id = 'b8f8ab4f-06e4-468c-a63f-09f2b7b9b44b'
  const reads: Request[] = []
  mockFetch(async (request) => {
    const path = new URL(request.url).pathname
    if (path.endsWith('/conversations')) {
      reads.push(request)
      return reads.length === 1 ? first.promise : jsonResponse({ items: [], next_after: null })
    }
    if (path.endsWith('/chat/status')) return jsonResponse(assistantAvailability)
    return jsonResponse(registryModules[4])
  })
  const { rerender } = render(page())
  await waitFor(() => expect(reads).toHaveLength(1))
  rerender(page(ready({ ...user, uid: 'second-owner' })))
  await waitFor(() => expect(reads).toHaveLength(2))
  expect(reads[0].signal.aborted).toBe(true)
  await act(async () => {
    first.resolve(jsonResponse({ items: [{ id, title: 'Previous owner only',
      created_at: '2026-12-15T14:00:00Z', updated_at: '2026-12-15T14:00:00Z', turn_count: 1 }], next_after: null }))
    await first.promise
  })
  expect(screen.queryByText('Previous owner only')).not.toBeInTheDocument()
})

test('retries an unsaved turn in save-only mode using its original request ID', async () => {
  const requests: { client_request_id: string; save_only?: boolean; conversation_id?: string }[] = []
  const id = 'b8f8ab4f-06e4-468c-a63f-09f2b7b9b44b'
  const item = { id, title: null, created_at: '2026-12-15T14:00:00Z', updated_at: '2026-12-15T14:00:00Z', turn_count: 0 }
  mockFetch(async (request) => {
    const path = new URL(request.url).pathname
    if (path.endsWith('/conversations')) return request.method === 'POST'
      ? jsonResponse(item, { status: 201 }) : jsonResponse({ items: [], next_after: null })
    if (path.endsWith('/chat/status')) return jsonResponse(assistantAvailability)
    if (path.endsWith('/assistant/status')) return jsonResponse(registryModules[4])
    requests.push(await request.json())
    return jsonResponse({ ...assistantReply(), persistence: requests.length === 1 ? 'not_saved' : 'saved',
      save_retryable: requests.length === 1, conversation_title: 'Field notes' })
  })
  render(page())
  await waitFor(() => expect(screen.getByRole('button', { name: 'New saved chat' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'New saved chat' }))
  await screen.findByText('Saved to your private account')
  await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByText('This reply was not saved to private history.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Retry saving' }))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1]).toMatchObject({ client_request_id: requests[0].client_request_id, conversation_id: id, save_only: true })
  await waitFor(() => expect(screen.queryByText('This reply was not saved to private history.')).not.toBeInTheDocument())
  expect(screen.getAllByText(assistantReply().claims[0].text)).toHaveLength(1)
})

test('a previous acknowledgment version requires explicit renewal and leaves privacy details collapsed', async () => {
  fixtures(async () => jsonResponse(assistantReply()))
  localStorage.setItem('futurecrop.ai-acknowledgment.' + user.uid, 'previous')
  render(page())
  const composer = await screen.findByPlaceholderText('Ask FutureCrop...')
  fireEvent.change(composer, { target: { value: assistantQuestion.en } })
  expect(screen.getByRole('button', { name: 'Send question' })).toBeDisabled()
  const disclosure = screen.getByRole('button', { name: 'Before you send' })
  expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('link', { name: 'Gemini API terms' })).not.toBeInTheDocument()
  fireEvent.click(disclosure)
  expect(screen.getByRole('link', { name: 'Gemini API terms' })).toBeVisible()
  const checkbox = screen.getByRole('checkbox', { name: /18 or older/ })
  expect(checkbox).not.toBeChecked()
  fireEvent.click(checkbox)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send question' })).toBeEnabled())
  expect(checkbox).toBeChecked()
  expect(checkbox).toBeDisabled()
})


test('reports a missing Firebase Admin setup for both history and generation while keeping the draft', async () => {
  const authDenied = () => jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), {
    status: 503, headers: { 'X-Assistant-Error': 'auth-unconfigured' },
  })
  fixtures(async () => authDenied(), assistantAvailability, authDenied)
  render(page())
  const notice = /backend needs its Firebase Admin credentials/
  expect(await screen.findByText(notice)).toBeVisible()
  expect(screen.getByRole('button', { name: 'New saved chat' })).toBeDisabled()
  const composer = await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  await waitFor(() => expect(screen.getAllByText(notice)).toHaveLength(2))
  expect(composer).toHaveValue(assistantQuestion.en)
})

test('isolated saved storage errors leave authenticated temporary generation operational', async () => {
  const fetch = fixtures(async () => jsonResponse(assistantReply()), assistantAvailability, () =>
    jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), {
      status: 503, headers: { 'X-Assistant-Error': 'history-unavailable' },
    }))
  render(page())
  expect(await screen.findByText(/Private history is unavailable/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'New saved chat' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Temporary chat' })).toBeEnabled()
  await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByText(assistantReply().claims[0].text)).toBeVisible()
  const request = fetch.mock.calls.map(([request]) => request).find((request) => request.method === 'POST')!
  expect(request.headers.get('Authorization')).toBe('Bearer browser.fixture.token')
  const body = await request.json()
  expect(body.temporary_id).toBeTruthy()
  expect(body).not.toHaveProperty('conversation_id')
})
