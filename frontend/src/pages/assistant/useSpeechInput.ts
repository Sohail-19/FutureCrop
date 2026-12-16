import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { isBraveBrowser, recognitionConstructor, recognitionLanguage } from './assistantSpeech'
import type { BrowserRecognition, SpeechLanguage } from './assistantSpeech'

type InputNotice = 'starting' | 'listening' | 'processing' | 'stopped' | 'inserted' | 'denied' | 'no_speech' |
  'microphone' | 'network' | 'service_unavailable' | 'language_unavailable' | 'error' | 'timeout' | 'limit'
type Dictation = { recognition: BrowserRecognition; timer?: ReturnType<typeof setTimeout>; transcript: string;
  insert: (transcript: string) => boolean; started: boolean }

function recognitionError(code: string): InputNotice {
  switch (code) {
    case 'not-allowed': return 'denied'
    case 'service-not-allowed': return 'service_unavailable'
    case 'audio-capture': return 'microphone'
    case 'network': return 'network'
    case 'language-not-supported':
    case 'language-unavailable': return 'language_unavailable'
    case 'no-speech': return 'no_speech'
    case 'aborted': return 'stopped'
    default: return 'error'
  }
}

export function useSpeechInput() {
  const [notice, setNotice] = useState<InputNotice>()
  const active = useRef<Dictation | null>(null)
  const Recognition = recognitionConstructor()

  const release = useCallback((abort: boolean) => {
    const current = active.current
    if (!current) return
    active.current = null
    clearTimeout(current.timer)
    const recognition = current.recognition
    recognition.onstart = recognition.onspeechend = recognition.onend = null
    recognition.onresult = recognition.onerror = null
    if (abort) {
      try { recognition.abort() } catch { /* The browser already ended the session. */ }
    }
  }, [])

  const cancel = useCallback(() => {
    if (!active.current) return false
    release(true)
    setNotice('stopped')
    return true
  }, [release])

  const reset = useCallback(() => {
    release(true)
    setNotice(undefined)
  }, [release])

  useLayoutEffect(() => () => release(true), [release])

  function complete(session: Dictation, abort: boolean, empty: InputNotice) {
    if (active.current !== session) return
    release(abort)
    const transcript = session.transcript.trim()
    setNotice(transcript ? (session.insert(transcript) ? 'inserted' : 'limit') : empty)
  }

  function timeout(session: Dictation, delay: number) {
    clearTimeout(session.timer)
    session.timer = setTimeout(() => complete(session, true, 'timeout'), delay)
  }

  function start(language: SpeechLanguage, insert: (transcript: string) => boolean) {
    if (!Recognition || active.current) return
    try {
      const recognition = new Recognition()
      const session: Dictation = { recognition, transcript: '', insert, started: false }
      active.current = session
      recognition.lang = recognitionLanguage(language)
      if (isBraveBrowser() && 'processLocally' in recognition) recognition.processLocally = true
      recognition.continuous = false
      recognition.interimResults = false
      recognition.maxAlternatives = 1
      recognition.onstart = () => {
        if (active.current !== session) return
        session.started = true
        setNotice('listening')
        timeout(session, 45_000)
      }
      recognition.onspeechend = () => {
        if (active.current !== session) return
        setNotice('processing')
        timeout(session, 8000)
      }
      recognition.onresult = ({ resultIndex, results }) => {
        if (active.current !== session) return
        for (let i = resultIndex; i < results.length; i++) {
          const result = results[i]
          if (result?.isFinal && result[0]?.transcript) {
            session.transcript += (session.transcript ? ' ' : '') + result[0].transcript.trim()
          }
        }
        setNotice('processing')
        timeout(session, 8000)
      }
      recognition.onerror = ({ error }) => {
        if (active.current !== session) return
        release(true)
        setNotice(recognitionError(error))
      }
      recognition.onend = () => complete(session, false, session.started ? 'no_speech' : 'service_unavailable')
      setNotice('starting')
      timeout(session, 12_000)
      recognition.start()
    } catch (error) {
      release(true)
      setNotice(error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name) ? 'denied' : 'error')
    }
  }

  function finish() {
    const session = active.current
    if (!session) return
    setNotice('processing')
    timeout(session, 8000)
    try { session.recognition.stop() } catch { cancel() }
  }

  return {
    supported: !!Recognition, notice,
    active: notice === 'starting' || notice === 'listening' || notice === 'processing',
    start, finish, cancel, reset,
  }
}
