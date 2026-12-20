// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'
import { i18n } from '../src/i18n'
import { AssistantAnswer } from '../src/pages/assistant/AssistantAnswer'
import { useSpeechPlayback } from '../src/pages/assistant/useSpeechPlayback'
import '../src/pages/assistant/assistantLocale'
import { assistantReply, irrigationReply, sampleContext } from './fixtures/assistant'
import type { ChatReply } from '../src/api/assistant'
import { jsonResponse, mockFetch } from './fixtures/api'

const handle = '9c2ff571-bcaf-4e47-857c-917b136d2d77'
const conversationId = 'c9936da8-8b65-43ef-bb96-cf8b2dc0557e'
const turnId = '8eb9782e-e1fa-4c7f-b9d6-d7f68c0f941c'
const token = async () => 'synthetic.browser.token'
const mockedWav = 'UklGRjQAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YRAAAAAAAAAAAAAAAAAAAAAAAAAA'

class AudioFixture {
  static instances: AudioFixture[] = []
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  src = ''
  play = vi.fn(async () => {})
  pause = vi.fn()
  removeAttribute = vi.fn()
  constructor() { AudioFixture.instances.push(this) }
}

function media() {
  AudioFixture.instances = []
  vi.stubGlobal('Audio', AudioFixture)
  const create = vi.fn(() => 'blob:futurecrop-tts')
  const revoke = vi.fn()
  class UrlFixture extends URL {
    static createObjectURL = create
    static revokeObjectURL = revoke
  }
  vi.stubGlobal('URL', UrlFixture)
  const synthesis = { speak: vi.fn(), cancel: vi.fn() }
  vi.stubGlobal('speechSynthesis', synthesis)
  return { create, revoke, synthesis }
}

function Workspace({ answer = { ...assistantReply(), narration_id: handle }, id = 'turn', saved }: {
  answer?: ChatReply
  id?: string
  saved?: boolean
}) {
  const speech = useSpeechPlayback(token, true)
  return <MemoryRouter><AssistantAnswer id={id} answer={answer} conversationId={saved ? conversationId : undefined}
    speech={speech} onListen={() => {}} /></MemoryRouter>
}

test('Listen generates Gemini audio on demand, supports pause, stop and cached replay', async () => {
  await i18n.changeLanguage('en')
  const { create, revoke, synthesis } = media()
  const fetch = mockFetch(async () => jsonResponse({ audio_base64: mockedWav }))
  render(<Workspace />)
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Listen to answer' }))
  await screen.findByText('Gemini voice')
  const request = fetch.mock.calls[0][0]
  expect(new URL(request.url).pathname).toBe('/preview/api/v1/assistant/chat/speech')
  expect(request.headers.get('Authorization')).toBe('Bearer synthetic.browser.token')
  expect(await request.json()).toEqual({ narration_id: handle, privacy_acknowledged: true })
  const [player] = AudioFixture.instances
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
  expect(player.pause).toHaveBeenCalledOnce()
  fireEvent.click(await screen.findByRole('button', { name: 'Resume' }))
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
  expect(revoke).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Replay' }))
  await waitFor(() => expect(AudioFixture.instances).toHaveLength(2))
  expect(fetch).toHaveBeenCalledOnce()
  act(() => AudioFixture.instances[1].onended?.())
  expect(screen.getByRole('button', { name: 'Replay' })).toBeInTheDocument()
  expect(create).toHaveBeenCalledTimes(2)
  expect(synthesis.speak).not.toHaveBeenCalled()
})

test('saved answers prefer their durable owned reference even with a live grant', async () => {
  await i18n.changeLanguage('en')
  const { synthesis } = media()
  const fetch = mockFetch(async () => jsonResponse({ audio_base64: mockedWav }))
  render(<Workspace answer={{ ...assistantReply(), persistence: 'saved', narration_id: handle }} id={turnId} saved />)
  fireEvent.click(screen.getByRole('button', { name: 'Listen to answer' }))
  await screen.findByText('Gemini voice')
  expect(await fetch.mock.calls[0][0].json()).toEqual({
    conversation_id: conversationId, turn_id: turnId, privacy_acknowledged: true,
  })
  expect(synthesis.speak).not.toHaveBeenCalled()
})

const personalizedReply: ChatReply = { ...assistantReply(), context: {
  ...sampleContext, missing: [] as NonNullable<ChatReply['context']>['missing'],
} }
const supportedResponses: Array<[string, ChatReply]> = [
  ['clarification', { ...assistantReply(), status: 'clarification' }],
  ['personalized', personalizedReply],
  ['module findings', irrigationReply()],
]

test.each(supportedResponses)('requests Gemini narration for %s responses', async (_type, answer) => {
  const { synthesis } = media()
  const fetch = mockFetch(async () => jsonResponse({ audio_base64: mockedWav }))
  render(<Workspace answer={{ ...answer, narration_id: handle }} />)
  fireEvent.click(screen.getByRole('button', { name: /Listen to answer/ }))
  await screen.findByText('Gemini voice')
  expect(fetch).toHaveBeenCalledOnce()
  expect(synthesis.speak).not.toHaveBeenCalled()
})

test('keeps visible safety and modeled-weather cautions alongside Gemini narration', async () => {
  await i18n.changeLanguage('en')
  const answer = irrigationReply()
  answer.safety = ['severe_weather']
  const { synthesis } = media()
  const fetch = mockFetch(async () => jsonResponse({ audio_base64: mockedWav }))
  render(<Workspace answer={{ ...answer, narration_id: handle }} />)

  expect(screen.getByText('Forecast conditions, including any soil estimates, come from models. Check conditions on your farm before acting.')).toBeVisible()
  expect(screen.getByText('Check current official IMD warnings.')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /Listen to answer/ }))
  await screen.findByText('Gemini voice')
  expect(fetch).toHaveBeenCalledOnce()
  expect(synthesis.speak).not.toHaveBeenCalled()
})

test.each([
  [429, 'Too many audio requests'],
  [503, 'Gemini could not generate playable audio'],
  [504, 'FutureCrop could not connect to Gemini'],
] as const)('shows the Gemini failure and never switches to device speech after HTTP %i', async (status, message) => {
  await i18n.changeLanguage('en')
  const { synthesis } = media()
  const fetch = mockFetch(async () => jsonResponse({}, { status, headers: status === 429 ? { 'Retry-After': '3' } : {} }))
  render(<Workspace />)
  fireEvent.click(screen.getByRole('button', { name: 'Listen to answer' }))
  expect(await screen.findByRole('status')).toHaveTextContent(message)
  expect(fetch).toHaveBeenCalledOnce()
  expect(synthesis.speak).not.toHaveBeenCalled()
  expect(screen.queryByText('Device voice')).not.toBeInTheDocument()
})

test('uses the provider cooldown category when the server identifies Gemini quota exhaustion', async () => {
  await i18n.changeLanguage('en')
  media()
  const fetch = mockFetch(async () => jsonResponse({}, { status: 429, headers: { 'Retry-After': '3', 'X-Assistant-Error': 'provider-quota' } }))
  render(<Workspace />)
  fireEvent.click(screen.getByRole('button', { name: 'Listen to answer' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Gemini reached its speech quota')
  expect(fetch).toHaveBeenCalledOnce()
})

test('uses Hindi narration controls and errors', async () => {
  await i18n.changeLanguage('hi')
  const { synthesis } = media()
  const fetch = mockFetch(async () => jsonResponse({}, { status: 503 }))
  render(<Workspace answer={{ ...assistantReply('hi'), narration_id: handle }} />)
  fireEvent.click(screen.getByRole('button', { name: 'जवाब सुनें' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Gemini ऑडियो नहीं बना सका')
  expect(fetch).toHaveBeenCalledOnce()
  expect(synthesis.speak).not.toHaveBeenCalled()
})

test('cancellation aborts an in-flight request and page cleanup clears cached audio', async () => {
  await i18n.changeLanguage('en')
  const { create, revoke, synthesis } = media()
  let resolve!: (response: Response) => void
  const fetch = mockFetch(() => new Promise<Response>((done) => { resolve = done }))
  const { unmount } = render(<Workspace />)
  fireEvent.click(screen.getByRole('button', { name: 'Listen to answer' }))
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  expect(fetch.mock.calls[0][0].signal.aborted).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
  expect(fetch.mock.calls[0][0].signal.aborted).toBe(true)
  await act(async () => resolve(jsonResponse({ audio_base64: mockedWav })))
  expect(create).not.toHaveBeenCalled()
  expect(synthesis.speak).not.toHaveBeenCalled()
  unmount()
  expect(revoke).not.toHaveBeenCalled()
})

test('requires the shared acknowledgment before sending a saved or temporary answer for narration', async () => {
  await i18n.changeLanguage('en')
  const { synthesis } = media()
  const fetch = mockFetch(async () => jsonResponse({ audio_base64: mockedWav }))
  function NoConsent() {
    const speech = useSpeechPlayback(token, false)
    return <MemoryRouter><AssistantAnswer id="turn" answer={{ ...assistantReply(), narration_id: handle }} speech={speech} onListen={() => {}} /></MemoryRouter>
  }
  render(<NoConsent />)
  expect(screen.queryByRole('button', { name: 'Listen to answer' })).not.toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()
  expect(synthesis.speak).not.toHaveBeenCalled()
})

test('reports invalid Gemini audio explicitly without device fallback or caching bad audio', async () => {
  await i18n.changeLanguage('en')
  const { synthesis } = media()
  const fetch = mockFetch(async () => jsonResponse({}, { status: 502, headers: { 'X-Assistant-Error': 'provider-response' } }))
  render(<Workspace />)
  fireEvent.click(screen.getByRole('button', { name: 'Listen to answer' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Gemini returned audio in an unsupported format')
  expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
  expect(fetch).toHaveBeenCalledOnce()
  expect(synthesis.speak).not.toHaveBeenCalled()
})

test('overload feedback respects the server cooldown without automatic retry', async () => {
  await i18n.changeLanguage('en')
  media()
  const fetch = mockFetch(async () => jsonResponse({}, { status: 503, headers: { 'Retry-After': '2', 'X-Assistant-Error': 'provider-unavailable' } }))
  render(<Workspace />)
  fireEvent.click(screen.getByRole('button', { name: 'Listen to answer' }))
  await screen.findByRole('status')
  expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled()
  expect(fetch).toHaveBeenCalledOnce()
})

test('Hindi Pause and Stop have distinct accessible names', async () => {
  await i18n.changeLanguage('hi')
  media()
  mockFetch(async () => jsonResponse({ audio_base64: mockedWav }))
  render(<Workspace answer={{ ...assistantReply('hi'), narration_id: handle }} />)
  fireEvent.click(screen.getByRole('button', { name: 'जवाब सुनें' }))
  expect(await screen.findByRole('button', { name: 'कुछ देर रोकें' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'बंद करें' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'बंद करें' }))
})
