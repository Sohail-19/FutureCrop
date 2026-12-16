import type { ChatReply } from '../../api/assistant'
import { composeAnswer } from './answerComposition'

export type SpeechLanguage = ChatReply['language']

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

export function synthesisEngine() {
  if (typeof window === 'undefined' || typeof window.SpeechSynthesisUtterance !== 'function') return undefined
  const engine = window.speechSynthesis
  return engine && typeof engine.speak === 'function' && typeof engine.cancel === 'function' ? engine : undefined
}

export function playbackLanguage(language: SpeechLanguage, text: string) {
  return language === 'hi' || (language === 'hinglish' && /\p{Script=Devanagari}/u.test(text)) ? 'hi-IN' : 'en-IN'
}

export function matchingVoices(voices: readonly SpeechSynthesisVoice[], language: string) {
  const locale = language.toLowerCase()
  const base = locale.split('-')[0]
  const tag = (voice: SpeechSynthesisVoice) => voice.lang.toLowerCase().replaceAll('_', '-')
  const rank = (voice: SpeechSynthesisVoice) =>
    (tag(voice) === locale ? 4 : 0) + (voice.localService ? 8 : 0) +
    (/premium|enhanced|natural|neural/i.test(voice.name) ? 2 : 0) + (voice.default ? 1 : 0)
  return voices.filter((voice) => tag(voice).split('-')[0] === base).sort((a, b) => rank(b) - rank(a))
}

export function preferredVoice(voices: readonly SpeechSynthesisVoice[], language: string, voiceURI?: string) {
  const matching = matchingVoices(voices, language)
  return matching.find((voice) => voice.voiceURI === voiceURI) ?? matching[0]
}

const technicalText = /(?:https?:\/\/|www\.)[^\s<>]+|\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?|\b(?:src-[a-f\d]{24}|module-[a-f\d]{32}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})\b/giu

export function answerSpeech(answer: ChatReply, warnings: readonly string[] = []) {
  const { findings, paragraphs } = composeAnswer(answer)
  const statements = [
    ...findings.flatMap(({ lead, details, bullets }) => [lead, ...(bullets ?? []), details]),
    ...paragraphs,
    ...warnings,
  ].flatMap((value) => {
    const text = value?.replace(technicalText, '').replace(/\b(?:GMT|UTC)[+-]\d{1,2}(?::\d{2})?/giu, '')
      .replace(/°C/gu, answer.language === 'hi' ? 'डिग्री सेल्सियस' : ' degrees Celsius')
      .replace(/(\d)\s*%/gu, answer.language === 'hi' ? '$1 प्रतिशत' : '$1 percent')
      .replace(/(\d)\s*mm\b/gu, answer.language === 'hi' ? '$1 मिलीमीटर' : '$1 millimetres')
      .replace(/\s+/gu, ' ').trim()
    return text ? [text] : []
  })
  return [...new Set(statements)]
}

export function speechChunks(statements: readonly string[]) {
  const chunks: string[] = []
  const sentences = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : undefined
  for (const statement of statements) {
    let chunk = ''
    const parts = sentences ? Array.from(sentences.segment(statement), ({ segment }) => segment.trim()) : [statement]
    for (const part of parts) {
      if (part.length <= 190) {
        if (chunk && chunk.length + part.length + 1 > 190) { chunks.push(chunk); chunk = '' }
        chunk = chunk ? chunk + ' ' + part : part
        continue
      }
      for (const word of part.split(/\s+/u)) {
        if (chunk && chunk.length + word.length + 1 > 190) { chunks.push(chunk); chunk = '' }
        chunk = chunk ? chunk + ' ' + word : word
      }
    }
    if (chunk) chunks.push(chunk)
  }
  return chunks
}
