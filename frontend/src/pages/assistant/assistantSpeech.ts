export type SpeechLanguage = 'en' | 'hi' | 'hinglish'

type RecognitionResult = ArrayLike<{ transcript: string }> & { isFinal: boolean }
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> }

export type BrowserRecognition = {
  lang: string
  processLocally?: boolean
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onspeechend: (() => void) | null
  onresult: ((event: RecognitionEvent) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

export function isBraveBrowser() {
  return typeof navigator !== 'undefined' && 'brave' in navigator
}

export function recognitionConstructor() {
  if (typeof window === 'undefined' || window.isSecureContext === false) return undefined
  const browser = window as Window & {
    SpeechRecognition?: new () => BrowserRecognition
    webkitSpeechRecognition?: new () => BrowserRecognition
  }
  return [browser.SpeechRecognition, browser.webkitSpeechRecognition].find((item) => typeof item === 'function')
}

export function recognitionLanguage(language: SpeechLanguage) {
  return language === 'en' ? 'en-IN' : 'hi-IN'
}

export function appendDictation(draft: string, transcript: string, limit: number) {
  const spoken = transcript.trim()
  if (!spoken) return draft
  const separator = draft && !/\s$/u.test(draft) ? ' ' : ''
  const room = limit - draft.length - separator.length
  if (room <= 0) return draft
  // Truncate at a Unicode grapheme boundary so Hindi matras and emoji stay intact.
  if (spoken.length <= room) return draft + separator + spoken
  let end = 0
  const segments = typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter().segment(spoken), ({ segment }) => segment) : Array.from(spoken)
  for (const segment of segments) {
    if (end + segment.length > room) break
    end += segment.length
  }
  return end ? draft + separator + spoken.slice(0, end).trimEnd() : draft
}
