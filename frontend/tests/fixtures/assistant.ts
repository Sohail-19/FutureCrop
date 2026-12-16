import type { ChatAvailability, ChatReply } from '../../src/api/assistant'

const reference = 'src-abcdef0123456789abcdef01'
export const assistantAvailability: ChatAvailability = { status: 'configured', max_input_chars: 512, timeout_seconds: 20 }

export const assistantQuestion = {
  en: 'What is reference evapotranspiration?',
  hi: 'संदर्भ वाष्पोत्सर्जन क्या है?',
}

export function assistantReply(language: 'en' | 'hi' = 'en'): ChatReply {
  return {
    status: 'answered', language, message: null, safety: [], missing_inputs: [], module_links: [],
    claims: [{
      evidence_id: 'fao-et-reference:en:1',
      text: language === 'hi'
        ? 'संदर्भ वाष्पोत्सर्जन संदर्भ सतह पर वायुमंडलीय जल माँग बताता है। फसल की जल माँग के लिए फसल और खेत का संदर्भ भी चाहिए।'
        : 'Reference evapotranspiration describes atmospheric water demand over a reference surface. Crop demand needs additional crop and field context.',
      crops: [], citation_ids: [reference], scope: 'general_background', safety: [],
      limitations: ['Reference ET₀ is general guidance. Local crop and field conditions affect irrigation needs.'],
    }],
    citations: [{
      citation_id: reference, title: 'Crop Evapotranspiration', publisher: 'Food and Agriculture Organization',
      url: 'https://www.fao.org/4/x0490e/x0490e00.htm', verified_on: '2026-12-15', verification: 'publisher_page',
      geography: { scope: 'international', states: [], countries: [], regions: [] }, review_required: false,
      limitations: ['Use a crop-specific assessment before making irrigation decisions.'], locators: [],
    }],
  }
}

export const sampleChatTime = '2026-12-15T12:00:00Z'

export const sampleContext = {
  crop: 'wheat', state: 'IN-PB', soil_type: 'loamy', irrigation_method: null, stage: null, season: null, topic: 'soil',
  provenance: { crop: 'conversation', state: 'conversation', soil_type: 'farm', topic: 'current' },
  missing: [], farm: 'applied',
} as const

export function savedWheatReply(language: 'en' | 'hi'): ChatReply {
  const response = assistantReply(language)
  return {
    ...response, persistence: 'saved', conversation_title: language === 'hi' ? 'पंजाब में गेहूँ' : 'Wheat in Punjab',
    context: { ...sampleContext, missing: [] },
    claims: [{ ...response.claims[0], evidence_id: 'pau-wheat-soils:en:1', crops: ['wheat'], scope: 'matched_region',
      text: language === 'hi'
        ? 'पंजाब में गेहूँ के लिए उपजाऊ मिट्टी अच्छी रहती है, जिसमें पानी आसानी से निकल जाए।'
        : 'In Punjab, wheat generally does well in fertile soil that drains freely.',
      limitations: [language === 'hi' ? 'Check your local soil test before making a decision for a specific field.' : 'Use a local soil test for a field-specific decision.'],
    }],
    citations: [{ ...response.citations[0], title: 'Wheat cultivation practices', publisher: 'Punjab Agricultural University',
      url: 'https://pau.edu/content/ccil/pf/10.pdf#page=6', geography: { scope: 'state', countries: ['IN'], states: ['IN-PB'], regions: [] },
      limitations: ['Check your local soil test and drainage.'],
    }],
  }
}

// Controlled planner snapshot. No summary field on the window, as in older saved turns.
export const irrigationQuestion = 'Is tomorrow suitable for irrigation in Patna, Bihar?'
export function irrigationReply(status = 'potentially_favorable', language: ChatReply['language'] = 'en'): ChatReply {
  return {
    ...assistantReply(), status: 'module_answer', language, claims: [], citations: [], message: null,
    tool_results: [{
      evidence_id: 'module-' + 'a'.repeat(32), operation: 'weather.field_operation', status: 'available',
      title: 'Patna, Bihar', public_place: 'Patna, Bihar', observed_at: '2026-12-17',
      timezone: 'Asia/Kolkata', retrieved_at: sampleChatTime, valid_until: '2026-12-18T00:00:00+05:30',
      freshness: 'Newly retrieved forecast',
      sources: [{ name: 'Open-Meteo', url: 'https://open-meteo.com/' }],
      limitations: ['Controlled forecast fixture. Check field conditions.'],
      facts: [
        { label: 'Activity', value: 'irrigation', unit: null },
        { label: 'Window starts', value: '2026-12-17T00:00:00+05:30', unit: null },
        { label: 'Window ends', value: '2026-12-18T00:00:00+05:30', unit: null },
        { label: 'Suitability', value: status, unit: null },
        { label: 'rain_probability_peak', value: '0.0', unit: '%' },
        { label: 'air_temperature_max', value: '19.8', unit: '°C' },
      ],
    }],
  }
}
