import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getAssistantSpeech } from '../../api/assistant'
import { playbackLanguage, preferredVoice, speechChunks, synthesisEngine } from './assistantSpeech'
import type { SpeechLanguage } from './assistantSpeech'

type Playback = {
  id: string
  status: 'loading' | 'playing' | 'paused' | 'ended' | 'error'
  source?: 'gemini' | 'device'
  canPause?: boolean
}
type Job = { controller: AbortController; cleanup?: () => void; pause?: (paused: boolean) => void | Promise<void> }

export function useSpeechPlayback(getIdToken: () => Promise<string>, acknowledged: boolean) {
  const [playback, setPlayback] = useState<Playback>()
  const active = useRef<Job | null>(null)
  const cache = useRef(new Map<string, Blob>())
  const engine = synthesisEngine()
  const cloudSupported = typeof Audio === 'function' && typeof URL.createObjectURL === 'function' &&
    typeof URL.revokeObjectURL === 'function' && acknowledged
  const [voices, setVoices] = useState(() => engine?.getVoices?.().filter((voice) => voice.localService) ?? [])
  const [voiceChoices, setVoiceChoices] = useState<Partial<Record<SpeechLanguage, string>>>({})
  useEffect(() => {
    if (!engine || typeof engine.addEventListener !== 'function') return
    const refresh = () => setVoices(engine.getVoices().filter((voice) => voice.localService))
    engine.addEventListener('voiceschanged', refresh)
    return () => engine.removeEventListener('voiceschanged', refresh)
  }, [engine])

  const release = useCallback(() => {
    const job = active.current
    active.current = null
    job?.controller.abort()
    job?.cleanup?.()
  }, [])

  const stop = useCallback(() => {
    release()
    setPlayback(undefined)
  }, [release])

  useLayoutEffect(() => {
    const sessionAudio = cache.current
    return () => {
      release()
      sessionAudio.clear()
    }
  }, [release])

  function play(id: string, statements: readonly string[], language: SpeechLanguage, narrationId?: string) {
    release()
    const job: Job = { controller: new AbortController() }
    active.current = job
    const current = () => active.current === job
    const finish = (status: 'ended' | 'error', source?: Playback['source']) => {
      if (!current()) return
      release()
      setPlayback({ id, status, source })
    }

    function speakOnDevice() {
      if (!current()) return
      job.cleanup?.()
      job.cleanup = job.pause = undefined
      const chunks = speechChunks(statements)
      if (!engine || !chunks.length) return finish('error')
      const browser = engine
      // A browser's default voice can be remote. Only request voices it identifies as on-device.
      const local = browser.getVoices?.().filter((voice) => voice.localService) ?? []
      const spoken = chunks.map((text) => {
        const tag = playbackLanguage(language, text)
        return { text, tag, voice: preferredVoice(local, tag, voiceChoices[language]) }
      })
      if (spoken.some(({ voice }) => !voice)) return finish('error')
      let utterance: SpeechSynthesisUtterance | undefined
      job.cleanup = () => {
        if (utterance) utterance.onend = utterance.onerror = null
        browser.cancel()
        // Some engines retain a paused queue even after cancellation.
        if (browser.paused && typeof browser.resume === 'function') browser.resume()
      }
      if (typeof browser.pause === 'function' && typeof browser.resume === 'function') {
        job.pause = (paused) => { if (paused) browser.pause(); else browser.resume() }
      }
      setPlayback({ id, status: 'playing', source: 'device', canPause: !!job.pause })

      function playChunk(index: number) {
        if (!current()) return
        if (index === spoken.length) return finish('ended', 'device')
        const { text, tag, voice } = spoken[index]
        try {
          const chunk = new SpeechSynthesisUtterance(text)
          chunk.lang = tag
          chunk.rate = tag === 'hi-IN' ? 0.9 : 0.95
          chunk.voice = voice ?? null
          utterance = chunk
          chunk.onend = () => {
            if (utterance !== chunk) return
            chunk.onend = chunk.onerror = null
            playChunk(index + 1)
          }
          chunk.onerror = () => finish('error')
          browser.speak(chunk)
        } catch {
          finish('error')
        }
      }
      playChunk(0)
    }

    async function playGemini(handle: string) {
      setPlayback({ id, status: 'loading', source: 'gemini' })
      let mediaFailed = false
      try {
        let audioFile = cache.current.get(handle)
        if (!audioFile) audioFile = await getAssistantSpeech(handle, getIdToken, job.controller.signal)
        if (!current()) return
        cache.current.delete(handle)
        cache.current.set(handle, audioFile)
        if (cache.current.size > 3) {
          const oldest = cache.current.keys().next().value
          if (oldest) cache.current.delete(oldest)
        }
        const audio = new Audio()
        const url = URL.createObjectURL(audioFile)
        job.cleanup = () => {
          audio.onended = audio.onerror = null
          audio.pause()
          audio.removeAttribute('src')
          URL.revokeObjectURL(url)
        }
        audio.onended = () => finish('ended', 'gemini')
        audio.onerror = () => {
          if (!current()) return
          mediaFailed = true
          cache.current.delete(handle)
          speakOnDevice()
        }
        audio.src = url
        await audio.play()
        if (!current() || audio.onerror === null) return
        job.pause = async (paused) => {
          if (paused) audio.pause()
          else await audio.play()
        }
        setPlayback({ id, status: 'playing', source: 'gemini', canPause: true })
      } catch {
        if (current() && !mediaFailed) speakOnDevice()
      }
    }

    if (cloudSupported && narrationId && !voiceChoices[language]) void playGemini(narrationId)
    else speakOnDevice()
  }

  async function togglePause() {
    const job = active.current
    if (!job?.pause || !playback || (playback.status !== 'playing' && playback.status !== 'paused')) return
    const paused = playback.status === 'playing'
    try {
      await job.pause(paused)
      if (active.current === job) setPlayback({ ...playback, status: paused ? 'paused' : 'playing' })
    } catch {
      if (active.current === job) {
        release()
        setPlayback({ ...playback, status: 'error' })
      }
    }
  }

  function stopCurrent() {
    release()
    setPlayback((previous) => previous && previous.status !== 'loading' ? { ...previous, status: 'ended' } : undefined)
  }

  return { supported: !!engine, cloudSupported, playback, play, stop, stopCurrent, togglePause,
    voices, voiceChoices, chooseVoice: (language: SpeechLanguage, voiceURI: string) =>
      setVoiceChoices((choices) => ({ ...choices, [language]: voiceURI })),
  }
}
