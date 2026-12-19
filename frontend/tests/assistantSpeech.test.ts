import { describe, expect, it } from 'vitest'
import { appendDictation, recognitionLanguage } from '../src/pages/assistant/assistantSpeech'

describe('Assistant voice input', () => {
  it('preserves the typed draft and appends editable dictation within its limit', () => {
    expect(appendDictation('Typed question:', '  will it rain? ', 100)).toBe('Typed question: will it rain?')
    expect(appendDictation('near limit', 'क्षेत्र', 10)).toBe('near limit')
    const firstGrapheme = 'क़'
    expect(appendDictation('A', firstGrapheme, 3)).toBe('A')
    expect(appendDictation('A', firstGrapheme + 'ठ', 4)).toBe('A ' + firstGrapheme)
  })

  it('selects browser recognition language for English, Hindi and Hinglish', () => {
    expect(recognitionLanguage('en')).toBe('en-IN')
    expect(recognitionLanguage('hi')).toBe('hi-IN')
    expect(recognitionLanguage('hinglish')).toBe('hi-IN')
  })
})
