// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'
import { i18n } from '../src/i18n'
import { AssistantAnswer } from '../src/pages/assistant/AssistantAnswer'
import '../src/pages/assistant/assistantLocale'
import { useSpeechPlayback } from '../src/pages/assistant/useSpeechPlayback'
import { deferred, jsonResponse, mockFetch } from './fixtures/api'
import { assistantReply } from './fixtures/assistant'

const handle = '9c2ff571-bcaf-4e47-857c-917b136d2d77'
const token = async () => 'synthetic.browser.token'
const verifiedText = ['Check the soil before applying fertilizer.']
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
  const synthesis = {
    getVoices: () => [
      { voiceURI: 'remote-hi', name: 'Remote Hindi', lang: 'hi-IN', localService: false },
      { voiceURI: 'local-en', name: 'Local English', lang: 'en-IN', localService: true },
      { voiceURI: 'local-hi', name: 'Local Hindi', lang: 'hi-IN', localService: true },
    ],
    speak: vi.fn<(item: SpeechSynthesisUtterance) => void>(),
    cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(),
  }
  class UtteranceFixture {
    constructor(readonly text: string) {}
  }
  vi.stubGlobal('speechSynthesis', synthesis)
  vi.stubGlobal('SpeechSynthesisUtterance', UtteranceFixture)
  return { create, revoke, synthesis }
}

test('only Listen generates audio, then pause, resume, stop and replay use the session clip', async () => {
  await i18n.changeLanguage('en')
  const { create, revoke, synthesis } = media()
  const response = deferred<Response>()
  const fetch = mockFetch(() => response.promise)
  const cancelDictation = vi.fn()
  function Workspace() {
    const speech = useSpeechPlayback(token, true)
    return <AssistantAnswer id="turn" answer={{ ...assistantReply(), narration_id: handle }} speech={speech} onListen={cancelDictation} />
  }
  render(<MemoryRouter><Workspace /></MemoryRouter>)
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Listen to this answer' }))
  expect(cancelDictation).toHaveBeenCalledOnce()
  expect(screen.getByText('Preparing audio…')).toBeInTheDocument()
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  const request = fetch.mock.calls[0][0]
  expect(new URL(request.url).pathname).toBe('/preview/api/v1/assistant/chat/speech')
  expect(request.headers.get('Authorization')).toBe('Bearer synthetic.browser.token')
  expect(await request.json()).toEqual({ narration_id: handle, privacy_acknowledged: true })
  await act(async () => response.resolve(jsonResponse({ audio_base64: mockedWav })))
  expect(screen.getByText('Reading the answer…')).toBeInTheDocument()
  const [player] = AudioFixture.instances
  fireEvent.click(screen.getByRole('button', { name: 'Pause reading' }))
  expect(player.pause).toHaveBeenCalledOnce()
  fireEvent.click(await screen.findByRole('button', { name: 'Resume reading' }))
  expect(player.play).toHaveBeenCalledTimes(2)
  await screen.findByRole('button', { name: 'Pause reading' })
  fireEvent.click(screen.getByRole('button', { name: 'Stop reading' }))
  expect(revoke).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Replay answer' }))
  await screen.findByRole('button', { name: 'Pause reading' })
  expect(fetch).toHaveBeenCalledOnce()
  expect(create).toHaveBeenCalledTimes(2)
  act(() => AudioFixture.instances[1].onended?.())
  expect(screen.getByRole('button', { name: 'Replay answer' })).toBeInTheDocument()
  expect(synthesis.speak).not.toHaveBeenCalled()
})

test.each([429, 503, 'network'])('falls back to a matching installed voice after a %s error', async (failure) => {
  const { synthesis } = media()
  const fetch = mockFetch(async () => {
    if (typeof failure === 'string') throw new TypeError('Network unavailable')
    return jsonResponse({}, { status: failure })
  })
  const { result } = renderHook(() => useSpeechPlayback(token, true))
  act(() => result.current.play('turn', ['मिट्टी की जाँच करें।'], 'hi', handle))
  await waitFor(() => expect(synthesis.speak).toHaveBeenCalledOnce())
  expect(synthesis.speak.mock.calls[0][0]).toMatchObject({ lang: 'hi-IN', voice: { voiceURI: 'local-hi' } })
  expect(result.current.playback).toMatchObject({ status: 'playing', source: 'device' })
  expect(fetch).toHaveBeenCalledOnce()
})

test('private, unacknowledged and explicitly selected device voices never request cloud audio', () => {
  const { synthesis } = media()
  const fetch = mockFetch(async () => jsonResponse({}))
  const { result, rerender } = renderHook(({ consent }) => useSpeechPlayback(token, consent), { initialProps: { consent: false } })
  act(() => result.current.play('public', verifiedText, 'en', handle))
  rerender({ consent: true })
  act(() => result.current.play('private', ['A private answer'], 'en'))
  act(() => result.current.chooseVoice('en', 'local-en'))
  act(() => result.current.play('public', verifiedText, 'en', handle))
  expect(fetch).not.toHaveBeenCalled()
  expect(synthesis.speak).toHaveBeenCalledTimes(3)
})

test('cancel and account exit ignore stale audio and cannot reuse the previous account cache', async () => {
  const { create, synthesis } = media()
  const response = deferred<Response>()
  const fetch = mockFetch(async () => jsonResponse({ audio_base64: mockedWav })).mockImplementationOnce(() => response.promise)
  const { result, unmount } = renderHook(() => useSpeechPlayback(token, true))
  act(() => result.current.play('turn', verifiedText, 'en', handle))
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  act(() => result.current.stop())
  expect(fetch.mock.calls[0][0].signal.aborted).toBe(true)
  await act(async () => response.resolve(jsonResponse({ audio_base64: mockedWav })))
  expect(create).not.toHaveBeenCalled()
  expect(synthesis.speak).not.toHaveBeenCalled()
  await act(async () => result.current.play('turn', verifiedText, 'en', handle))
  expect(create).toHaveBeenCalledOnce()
  unmount()
  expect(AudioFixture.instances[0].removeAttribute).toHaveBeenCalledWith('src')
  const next = renderHook(() => useSpeechPlayback(token, true))
  act(() => next.result.current.play('turn', verifiedText, 'en', handle))
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
})

test('without a matching local voice, private answers remain text-only', () => {
  const { synthesis } = media()
  vi.spyOn(synthesis, 'getVoices').mockReturnValue([{
    voiceURI: 'remote-hi', name: 'Remote Hindi', lang: 'hi-IN', localService: false,
  }])
  const fetch = mockFetch(async () => jsonResponse({}))
  const { result } = renderHook(() => useSpeechPlayback(token, true))
  act(() => result.current.play('private', ['निजी उत्तर।'], 'hi'))
  expect(result.current.playback?.status).toBe('error')
  expect(synthesis.speak).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})
