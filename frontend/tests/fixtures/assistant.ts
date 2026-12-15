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
