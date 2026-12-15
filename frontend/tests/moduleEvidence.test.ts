import { describe, expect, it } from 'vitest'
import { isEvidenceList, isMarketInsightReply } from '../src/api/moduleEvidence'
import type { ModuleEvidence } from '../src/api/moduleEvidence'

const result: ModuleEvidence = {
  evidence_id: 'module-' + 'a'.repeat(32), operation: 'market.latest_prices', status: 'stale', title: 'Fixture market',
  facts: [{ label: 'Reported modal price', value: '1234.56789', unit: null }],
  sources: [{ name: 'Fixture public source', url: 'https://example.test/' }],
  observed_at: '2026-12-15', retrieved_at: '2026-12-16T02:30:00Z', timezone: 'Asia/Kolkata',
  valid_until: null, freshness: 'hit', limitations: ['The unit is unverified.'],
}

describe('agricultural module evidence contracts', () => {
  it('preserves price precision and unknown units', () => {
    const received: unknown = JSON.parse(JSON.stringify([result]))
    expect(isEvidenceList(received)).toBe(true)
    if (isEvidenceList(received)) expect(received[0].facts[0]).toEqual(result.facts[0])
  })

  it.each(['javascript:alert(1)', 'https://secret@example.test/', 'http://example.test/'])(
    'rejects unsafe source URLs (%s)', (url) => {
      expect(isEvidenceList([{ ...result, sources: [{ name: 'Source', url }] }])).toBe(false)
    },
  )

  it('rejects duplicate or unrecognized operations and IDs', () => {
    expect(isEvidenceList([result, result])).toBe(false)
    expect(isEvidenceList([{ ...result, operation: 'arbitrary.execute' }])).toBe(false)
  })

  it('checks the selected evidence belongs to the current market context', () => {
    const reply = { status: 'generated', reason: null, evidence: [result], selected_evidence_ids: [result.evidence_id] }
    expect(isMarketInsightReply(reply)).toBe(true)
    expect(isMarketInsightReply({ ...reply, selected_evidence_ids: ['module-' + 'b'.repeat(32)] })).toBe(false)
    expect(isMarketInsightReply({ ...reply, evidence: [{ ...result, status: 'blocked' }] })).toBe(false)
    expect(isMarketInsightReply({ ...reply, evidence: [{ ...result, operation: 'crop.catalog' }] })).toBe(false)
  })
})
