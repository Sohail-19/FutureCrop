import { expect, test } from 'vitest'
import { composeAnswer } from '../src/pages/assistant/answerComposition'
import { irrigationReply } from './fixtures/assistant'

test.each([
  ['potentially_favorable', /^Yes/],
  ['caution', /^Conditional/],
  ['unfavorable', /^No,/],
  ['insufficient_data', /^Insufficient information/],
])('uses the assessed %s result in older and newer replies', (status, conclusion) => {
  const reply = irrigationReply(status)
  const [result] = composeAnswer(reply).findings
  expect(result.lead).toMatch(conclusion)
  expect(result.bullets?.join(' ')).toMatch(/0%.*19.8 °C/)
  expect(result.bullets?.[0]).toMatch(/17 Dec 2026.*18 Dec 2026/)
  expect(result.details).toMatch(/Whether the crop needs irrigation/)
  expect(result.bullets?.join(' ')).not.toMatch(/T00:00/)
  reply.tool_results![0].summary = 'Generic provider-side window summary.'
  expect(composeAnswer(reply).findings[0]).toEqual(result)
})

test('localizes conclusions and does not invent a missing assessment or weather reading', () => {
  expect(composeAnswer(irrigationReply('caution', 'hi')).findings[0].lead).toMatch(/^सशर्त/)
  expect(composeAnswer(irrigationReply('caution', 'hinglish')).findings[0].lead).toMatch(/^Sharton ke saath/)
  const noWindow = irrigationReply()
  noWindow.tool_results![0].status = 'no_data'
  noWindow.tool_results![0].facts = []
  const [result] = composeAnswer(noWindow).findings
  expect(result.lead).toMatch(/^Insufficient information/)
  expect(result.bullets).toEqual([])
})
