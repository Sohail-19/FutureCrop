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
import { assistantAvailability, assistantQuestion, assistantReply, irrigationReply, sampleChatTime } from './fixtures/assistant'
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
  const question = assistantQuestion.en + '\n' + assistantQuestion.hi
  fireEvent.change(composer, { target: { value: question } })
  fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true })
  fireEvent.compositionStart(composer)
  fireEvent.keyDown(composer, { key: 'Enter' })
  fireEvent.compositionEnd(composer)
  fireEvent.keyDown(composer, { key: 'Enter', keyCode: 229 })
  expect(composer).toHaveValue(question)
  expect(requests).toHaveLength(0)
  fireEvent.keyDown(composer, { key: 'Enter' })
  fireEvent.keyDown(composer, { key: 'Enter' })
  await screen.findByText('Waiting for the Assistant’s reply…')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].headers.get('Authorization')).toBe('Bearer browser.fixture.token')
  expect(await requests[0].json()).toMatchObject({ question, language: 'hi', privacy_acknowledged: true })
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

test('localizes the empty starters, protects a draft and waits for an explicit send without farm context', async () => {
  const question = 'मृदा स्वास्थ्य कार्ड में क्या जानकारी मिलती है?'
  const chat = vi.fn<(request: Request) => Promise<Response>>(async () => jsonResponse(assistantReply('hi')))
  const fetch = fixtures(chat)
  render(page())
  const composer = await compose()
  await act(() => i18n.changeLanguage('hi'))
  const starters = screen.getByRole('region', { name: 'कोई प्रश्न चुनें' })
  const soil = within(starters).getByRole('button', { name: question })
  fireEvent.click(soil)
  expect(composer).toHaveValue(assistantQuestion.en)
  fireEvent.click(screen.getByRole('button', { name: 'मेरा मसौदा रखें' }))
  expect(composer).toHaveFocus()
  fireEvent.click(soil)
  fireEvent.click(screen.getByRole('button', { name: 'मसौदा बदलें' }))
  expect(composer).toHaveValue(question)
  expect(composer).not.toHaveAttribute('readonly')
  expect(chat).not.toHaveBeenCalled()
  expect(fetch.mock.calls.every(([request]) => request.method === 'GET')).toBe(true)

  fireEvent.keyDown(composer, { key: 'Enter' })
  await waitFor(() => expect(chat).toHaveBeenCalledTimes(1))
  expect(await chat.mock.calls[0][0].json()).toMatchObject({ question, use_farm_context: false })
})

test('focuses mobile chat controls on open and restores focus on Escape', async () => {
  fixtures(async () => jsonResponse(assistantReply()))
  render(page())
  const toggle = await screen.findByRole('button', { name: 'Show history' })
  fireEvent.click(toggle)
  const panel = screen.getByRole('complementary')
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(panel).toHaveFocus()
  fireEvent.keyDown(within(panel).getByRole('searchbox'), { key: 'Escape' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(toggle).toHaveFocus()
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

test('honors Retry-After through a chat switch and waits for a deliberate retry', async () => {
  const requests: Request[] = []
  fixtures(async (request) => {
    requests.push(request)
    return requests.length === 1 ? jsonResponse(errorEnvelope('RATE_LIMITED'), {
      status: 429, headers: { 'Retry-After': '1' },
    }) : jsonResponse(assistantReply())
  })
  render(page())
  await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByRole('button', { name: 'Retry question' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Temporary chat' }))
  fireEvent.click(screen.getByRole('button', { name: 'Discard draft and continue' }))
  const composer = screen.getByRole('textbox', { name: 'Your question' })
  expect(composer).toHaveValue('')
  fireEvent.change(composer, { target: { value: assistantQuestion.en } })
  const send = screen.getByRole('button', { name: 'Send question' })
  expect(send).toBeDisabled()
  fireEvent.keyDown(composer, { key: 'Enter' })
  await waitFor(() => expect(send).toBeEnabled(), { timeout: 2000 })
  expect(requests).toHaveLength(1)
  fireEvent.click(send)
  await screen.findByText(assistantReply().claims[0].text)
  expect(requests).toHaveLength(2)
})

test('keeps a draft until a saved chat opens and retries the same saved request ID after an ambiguous response', async () => {
  const item = { id: 'b8f8ab4f-06e4-468c-a63f-09f2b7b9b44b', title: 'Field notes',
    turn_count: 1, created_at: sampleChatTime, updated_at: sampleChatTime }
  const requests: { client_request_id: string; conversation_id?: string; use_farm_context?: boolean }[] = []
  let opens = 0
  mockFetch(async (request) => {
    const path = new URL(request.url).pathname
    if (path.endsWith('/chat/status')) return jsonResponse(assistantAvailability)
    if (path.endsWith('/assistant/status')) return jsonResponse(registryModules[4])
    if (path.endsWith('/conversations')) return jsonResponse({ items: [item], next_after: null })
    if (path.endsWith(item.id)) {
      if (++opens === 1) return jsonResponse(errorEnvelope('SERVICE_UNAVAILABLE'), { status: 503 })
      return jsonResponse({ conversation: item, next_before: null, turns: [{ id: crypto.randomUUID(),
        question: 'My earlier question', answer: assistantReply(), review_citations: [], created_at: sampleChatTime }] })
    }
    requests.push(await request.json())
    if (requests.length === 1) return jsonResponse({ damaged: 'response after possible commit' })
    return jsonResponse({ ...assistantReply(), persistence: 'saved', conversation_title: item.title })
  })
  render(page())
  const composer = await compose()
  const saved = await screen.findByRole('button', { name: item.title })
  fireEvent.click(saved)
  fireEvent.click(screen.getByRole('button', { name: 'Keep my draft' }))
  expect(opens).toBe(0)
  expect(composer).toHaveValue(assistantQuestion.en)
  fireEvent.click(saved)
  fireEvent.click(screen.getByRole('button', { name: 'Discard draft and continue' }))
  await screen.findByText('Private history is unavailable. Temporary chat is still available.')
  expect(composer).toHaveValue(assistantQuestion.en)
  fireEvent.click(saved)
  fireEvent.click(screen.getByRole('button', { name: 'Discard draft and continue' }))
  await screen.findByText('My earlier question')
  expect(saved).toHaveAttribute('aria-current', 'true')
  const savedComposer = screen.getByRole('textbox', { name: 'Your question' })
  expect(savedComposer).toHaveValue('')
  expect(screen.getByRole('checkbox', { name: 'Use my farm context' })).not.toBeChecked()
  fireEvent.change(savedComposer, { target: { value: assistantQuestion.en } })
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Retry question' }))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1]).toMatchObject({ client_request_id: requests[0].client_request_id, conversation_id: item.id, use_farm_context: false })
})

test('shows modeled weather and missing information before the source disclosure', async () => {
  const response = irrigationReply()
  response.missing_inputs = ['crop', 'growth_stage']
  fixtures(async () => jsonResponse(response))
  render(page())
  await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByRole('heading', { name: 'Module findings' })).toBeVisible()
  expect(screen.getByText(/Forecast conditions.*come from models/)).toBeVisible()
  expect(screen.getByText('Crop, Growth stage')).toBeVisible()
  const sources = screen.getByText('Sources', { exact: true })
  expect(sources.closest('details')).not.toHaveAttribute('open')
  fireEvent.click(sources)
  expect(screen.getByRole('heading', { name: 'Supporting module data' })).toBeVisible()
  expect(screen.getByText('Patna, Bihar', { exact: true })).toBeVisible()
})

test('leaves the reading position alone when a new reply arrives and can focus the latest turn on demand', async () => {
  const delayed = deferred<Response>()
  const chat = vi.fn(async () => jsonResponse(assistantReply())).mockImplementationOnce(async () => jsonResponse(assistantReply()))
    .mockImplementationOnce(() => delayed.promise)
  fixtures(chat)
  const scroll = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll })
  try {
    render(page())
    const composer = await compose()
    fireEvent.keyDown(composer, { key: 'Enter' })
    await screen.findByText(assistantReply().claims[0].text)
    const log = screen.getByRole('log')
    const end = log.lastElementChild!
    vi.spyOn(end, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, window.innerHeight + 100, 20, 20))
    fireEvent.change(composer, { target: { value: 'What is soil texture?' } })
    fireEvent.keyDown(composer, { key: 'Enter' })
    await waitFor(() => expect(chat).toHaveBeenCalledTimes(2))
    const previousSources = within(log).getByText('Sources', { exact: true })
    previousSources.focus()
    await act(async () => { delayed.resolve(jsonResponse(assistantReply())); await delayed.promise })
    expect(within(log).getAllByRole('article')).toHaveLength(2)
    expect(previousSources).toHaveFocus()
    expect(scroll).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest reply' }))
    expect(screen.getByText('What is soil texture?').closest('[tabindex="-1"]')).toHaveFocus()
    expect(scroll).toHaveBeenCalledOnce()
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  }
})

test('renders plain text, expands citations, and clears the transcript when the account changes', async () => {
  const response = assistantReply()
  response.claims[0].text = '<img src=x onerror=alert(1)>'
  fixtures(async () => jsonResponse(response))
  const { rerender } = render(page())
  await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByText(response.claims[0].text, { selector: 'p' })).toBeInTheDocument()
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

test('presents partial grounded answers with their explicit evidence gaps and sources', async () => {
  const response = assistantReply()
  response.status = 'mixed'
  response.message = 'The reviewed evidence does not reliably explain: soil pH, nitrogen.'
  fixtures(async () => jsonResponse(response))
  render(page())
  await compose()
  fireEvent.click(screen.getByRole('button', { name: 'Send question' }))
  expect(await screen.findByText(response.message)).toBeVisible()
  expect(screen.getByText(response.claims[0].text)).toBeVisible()
  expect(screen.getByText('Assistant reply received with gaps in the available information.')).toBeInTheDocument()
  expect(screen.getByText('Sources', { exact: true })).toBeVisible()
})
