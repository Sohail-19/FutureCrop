import { describe, expect, it } from 'vitest'
import type { ModuleEvidence } from '../src/api/moduleEvidence'
import { answerSpeech, appendDictation, playbackLanguage, preferredVoice, recognitionLanguage, speechChunks } from '../src/pages/assistant/assistantSpeech'
import { assistantReply } from './fixtures/assistant'

function voice(lang: string, localService = true): SpeechSynthesisVoice {
  return { lang, localService, name: lang, voiceURI: lang, default: false }
}

describe('Assistant speech text', () => {
  it('preserves the typed draft and appends editable dictation within its limit', () => {
    expect(appendDictation('Typed question:', '  will it rain? ', 100)).toBe('Typed question: will it rain?')
    expect(appendDictation('near limit', 'क्षेत्र', 10)).toBe('near limit')
    const firstGrapheme = 'क़'
    expect(appendDictation('A', firstGrapheme, 3)).toBe('A')
    expect(appendDictation('A', firstGrapheme + 'ठ', 4)).toBe('A ' + firstGrapheme)
  })

  it('selects recognition and local voice language including practical Hinglish choices', () => {
    expect(recognitionLanguage('en')).toBe('en-IN')
    expect(recognitionLanguage('hi')).toBe('hi-IN')
    expect(recognitionLanguage('hinglish')).toBe('hi-IN')
    expect(playbackLanguage('hinglish', 'mitti ki jaanch')).toBe('en-IN')
    expect(playbackLanguage('hinglish', 'मिट्टी ki jaanch')).toBe('hi-IN')
    const voices = [voice('en-US'), voice('en-IN'), voice('hi-IN', false), voice('hi')]
    expect(preferredVoice(voices, 'en-IN')).toBe(voices[1])
    expect(preferredVoice(voices, 'hi-IN')).toBe(voices[3])
    expect(preferredVoice(voices, 'hi-IN', 'hi-IN')).toBe(voices[2])
    const enhanced = { ...voice('en-IN'), name: 'Enhanced Indian English' }
    expect(preferredVoice([...voices, enhanced], 'en-IN')).toBe(enhanced)
    expect(preferredVoice([voice('en-IN')], 'hi-IN')).toBeUndefined()
  })

  it('keeps useful conclusions and warnings while omitting URLs, identifiers and raw timestamps', () => {
    const response = assistantReply()
    response.claims[0].text = 'Test the soil. https://example.test/record source src-0123456789abcdef01234567'
    const weather: ModuleEvidence = {
      evidence_id: 'module-' + 'a'.repeat(32), title: 'Weather', operation: 'weather.forecast', status: 'available',
      summary: 'Rain is possible tomorrow.', observed_at: null, valid_until: '2026-12-16T10:20:00Z',
      retrieved_at: '2026-12-16T00:00:00Z', freshness: null, timezone: 'Asia/Kolkata', facts: [],
      sources: [{ name: 'Open-Meteo', url: 'https://open-meteo.com/' }], limitations: ['Raw metadata'],
    }
    response.tool_results = [weather]
    const output = answerSpeech(response, ['Check field conditions.', 'Check field conditions.']).join(' ')
    expect(output).toContain('Test the soil.')
    expect(output).toContain('Rain is possible tomorrow.')
    expect(output.match(/Check field conditions\./g)).toHaveLength(1)
    expect(output).not.toMatch(/https|src-|T10:20|Raw metadata/)
    expect(speechChunks(['one '.repeat(200).trim()]).every((item) => item.length <= 190)).toBe(true)
  })
})
