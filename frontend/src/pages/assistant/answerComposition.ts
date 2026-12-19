import type { ChatReply } from '../../api/assistant'
import type { ModuleEvidence } from '../../api/moduleEvidence'

type Language = ChatReply['language']
type Point = { lead: string; details?: string; bullets?: string[] }

function wording(language: Language, en: string, hi: string, hinglish: string) {
  return language === 'hi' ? hi : language === 'hinglish' ? hinglish : en
}

function read(result: ModuleEvidence, ...labels: string[]) {
  return result.facts.find((fact) => labels.includes(fact.label) && fact.value)
}

function localDate(value: string | null | undefined, result: ModuleEvidence, language: Language, clockOnly = false) {
  if (!value) return
  const stamp = new Date(value)
  if (!Number.isFinite(stamp.getTime())) return
  const calendar = /^\d{4}-\d\d-\d\d$/.test(value)
  try {
    return new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', calendar
      ? { dateStyle: 'medium', timeZone: 'UTC' }
      : { ...(!clockOnly && { day: 'numeric', month: 'short', year: 'numeric' }),
        hour: 'numeric', minute: '2-digit', timeZone: result.timezone ?? 'UTC', timeZoneName: 'short' }).format(stamp)
  } catch {
    return
  }
}

function metric(row: ReturnType<typeof read>, unit: string, range?: [number, number]) {
  if (!row?.value || row.unit !== unit) return
  const number = Number(row.value)
  if (Number.isFinite(number) && (!range || (number >= range[0] && number <= range[1]))) return String(number)
}

function weatherWindow(result: ModuleEvidence, forecast: ModuleEvidence | undefined, language: Language): Point {
  const phrase = (en: string, hi: string, roman: string) => wording(language, en, hi, roman)
  const activity = read(result, 'Activity', 'गतिविधि')?.value
  const status = read(result, 'Suitability', 'उपयुक्तता')?.value
  const irrigation = activity === 'irrigation'
  const scope = result.public_place || (result.title === forecast?.title ? forecast.public_place : null)
  const date = localDate(result.observed_at, result, language)
  const scopeText = [scope, date].filter(Boolean).join(' · ')
  const day = scopeText ? ` (${scopeText})` : ''
  const supported = result.status === 'available'
  let lead = phrase('Insufficient information to judge weather suitability.', 'मौसम की उपयुक्तता तय करने के लिए पर्याप्त जानकारी नहीं है।',
    'Mausam ki upyuktta tay karne ke liye kaafi jaankari nahi hai.')
  if (supported && status === 'potentially_favorable') {
    lead = irrigation
      ? phrase(`Yes, the forecast shows a potentially suitable irrigation window${day}.`, `हाँ, पूर्वानुमान में सिंचाई के लिए संभावित अनुकूल समय है${day}।`,
        `Haan, forecast mein sinchai ke liye anukool samay ho sakta hai${day}.`)
      : phrase(`Yes, the forecast shows a potentially suitable window${day}.`, `हाँ, पूर्वानुमान में संभावित अनुकूल समय है${day}।`,
        `Haan, forecast mein anukool samay ho sakta hai${day}.`)
  } else if (supported && status === 'unfavorable') {
    lead = phrase(`No, the best assessed weather window looks unfavorable${day}.`, `नहीं, जाँचा गया सबसे अच्छा समय भी प्रतिकूल है${day}।`,
      `Nahi, jaanch mein sabse achha samay bhi pratikool hai${day}.`)
  } else if (supported && status === 'caution') {
    lead = irrigation
      ? phrase(`Conditional: use caution before irrigating${day}.`, `सशर्त: सिंचाई से पहले सावधानी रखें${day}।`,
        `Sharton ke saath: sinchai se pehle saavdhaani rakhein${day}.`)
      : phrase(`Conditional: the weather assessment calls for caution${day}.`, `सशर्त: मौसम के आकलन में सावधानी की जरूरत है${day}।`,
        `Sharton ke saath: mausam ke aakalan mein saavdhaani ki zaroorat hai${day}.`)
  }
  const start = localDate(read(result, 'Window starts', 'अवधि शुरू')?.value, result, language)
  const end = localDate(read(result, 'Window ends', 'अवधि समाप्त')?.value, result, language)
  const rain = metric(read(result, 'rain_probability_peak'), '%', [0, 100])
  const heat = metric(read(result, 'air_temperature_max'), '°C')
  const bullets = [
    supported && start && end && (status === 'potentially_favorable'
      ? phrase(`Potentially suitable timing: ${start} to ${end}.`, `संभावित अनुकूल समय: ${start} से ${end} तक।`, `Anukool samay: ${start} se ${end} tak.`)
      : phrase(`Assessed window: ${start} to ${end}.`, `जाँचा गया समय: ${start} से ${end} तक।`, `Jaanch ka samay: ${start} se ${end} tak.`)),
    rain !== undefined && phrase(`The highest hourly rain chance in that window is ${rain}%.`, `इस अवधि में प्रति घंटे बारिश की अधिकतम संभावना ${rain}% है।`,
      `Is samay ghante ki sabse zyada barish ki sambhavna ${rain}% hai.`),
    heat !== undefined && phrase(`Temperatures reach ${heat} °C in that window.`, `इस अवधि में तापमान ${heat} डिग्री सेल्सियस तक पहुँच सकता है।`,
      `Is samay taapmaan ${heat} degree Celsius tak pahunch sakta hai.`),
    (rain === undefined || heat === undefined) && forecast?.summary,
  ].filter((item): item is string => typeof item === 'string' && item.length > 0)
  const ruleReason = language === 'en' && read(result, 'Reason')?.value
  const fieldCheck = irrigation ? phrase(
    'This is a weather check. Whether the crop needs irrigation depends on root-zone moisture, crop stage and drainage. Check the field before deciding.',
    'यह मौसम का आकलन है। सिंचाई की जरूरत जड़ों के पास की नमी, फसल की अवस्था और जल निकास पर निर्भर है। फैसला करने से पहले खेत की जाँच करें।',
    'Yeh mausam ki jaanch hai. Sinchai ki zaroorat jadon ke paas ki nami, fasal ki avastha aur paani ki nikasi par nirbhar hai. Faisle se pehle khet dekhein.',
  ) : undefined
  const details = [ruleReason, fieldCheck].filter(Boolean).join(' ')
  return { lead, details, bullets }
}

const schemeOutcomes: Record<string, [string, string, string]> = {
  potentially_eligible: ['The supplied information suggests you may be eligible.', 'दी गई जानकारी से आप संभवतः पात्र हैं।', 'Di gayi jaankari se aap shayad paatra hain.'],
  conditions_not_met: ['The supplied information does not meet all screened conditions.', 'दी गई जानकारी सभी जाँची गई शर्तें पूरी नहीं करती।', 'Di gayi jaankari sabhi jaanchi gayi shartein poori nahi karti.'],
  more_information_required: ['More information is needed to assess eligibility.', 'पात्रता जाँचने के लिए और जानकारी चाहिए।', 'Paatrata jaanchne ke liye aur jaankari chahiye.'],
  official_verification_required: ['Some conditions require official verification.', 'कुछ शर्तों की आधिकारिक जाँच जरूरी है।', 'Kuch sharton ki aadhikarik jaanch zaroori hai.'],
  information_requires_review: ['The reviewed scheme information needs a fresh check before assessing eligibility.', 'पात्रता जाँच से पहले योजना की जानकारी दोबारा सत्यापित करनी होगी।', 'Paatrata se pehle yojana ki jaankari dobara jaanchni hogi.'],
}

function evidencePoint(result: ModuleEvidence, language: Language): Point {
  const phrase = (en: string, hi: string, roman: string) => wording(language, en, hi, roman)
  const value = (...labels: string[]) => read(result, ...labels)?.value
  const available = result.status === 'available' || result.status === 'stale'
  const [domain] = result.operation.split('.')
  if (result.operation === 'schemes.assess_eligibility') {
    const outcome = value('Screening outcome', 'प्रारंभिक पात्रता')
    if (outcome && Object.hasOwn(schemeOutcomes, outcome)) return {
      lead: `${result.title}. ${phrase(...schemeOutcomes[outcome])}`,
      details: phrase('The administering authority makes the final decision.', 'अंतिम फैसला योजना चलाने वाला विभाग करता है।',
        'Aakhiri faisla yojana chalane wala vibhaag karta hai.'),
    }
  }
  if (result.operation === 'market.latest_prices' && available) {
    const price = read(result, 'Reported modal price', 'दर्ज प्रचलित भाव')
    if (price?.value) {
      const date = localDate(result.observed_at, result, language)
      const report = `${price.value}${price.unit ? ` ${price.unit}` : ''}`
      return {
        lead: phrase(`The reported modal price was ${report} for ${result.title}${date ? ` on ${date}` : ''}.`,
          `${result.title} का दर्ज प्रचलित भाव ${report} था${date ? ` (${date})` : ''}।`,
          `${result.title} ka darj mandi bhaav ${report} tha${date ? ` (${date})` : ''}.`),
        details: [
          result.status === 'stale' && phrase('This is an earlier report.', 'यह पुरानी रिपोर्ट है।', 'Yeh purani report hai.'),
          !price.unit && phrase('The price unit is unverified, so the report cannot support price comparisons or conversions.',
            'भाव की इकाई सत्यापित नहीं है, इसलिए इसकी तुलना या इकाई बदलना संभव नहीं है।',
            'Bhaav ki unit verify nahi hai, isliye iski tulna ya unit conversion na karein.'),
        ].filter(Boolean).join(' '),
      }
    }
  }
  if (result.operation === 'market.decision') {
    const assessment = value('Decision assessment', 'निर्णय आकलन')
    if (assessment) return { lead: assessment, details: result.limitations[0] }
  }
  if (result.operation === 'crop.suitability' && available) {
    const scores = result.facts.filter(({ value, unit }) => value && unit?.endsWith('/ 100')).slice(0, 4)
    if (scores.length) return {
      lead: phrase('Here is how the crops scored against the reviewed references for the supplied field conditions.',
        'दी गई खेत की स्थितियों पर संदर्भ के आधार पर फसलों के ये स्कोर हैं।',
        'Di gayi khet ki sthiti mein reviewed references ke hisaab se faslon ke yeh score hain.'),
      details: phrase('Scores show agreement with the reviewed references for comparable field conditions. They cannot estimate yield or model confidence.',
        'स्कोर बताते हैं कि तुलनीय खेत की स्थितियाँ समीक्षित संदर्भों से कितनी मेल खाती हैं। इनसे उपज या मॉडल का भरोसा तय नहीं होता।',
        'Scores dikhate hain ki milti-julti khet ki sthiti reviewed references se kitni mel khati hai. Inse paidavaar ya model ka bharosa tay nahi hota.'),
      bullets: scores.map(({ label, value }) => `${label}: ${value}/100`),
    }
  }
  if (result.operation === 'schemes.catalog' && available) {
    const benefit = value('Main benefit', 'मुख्य लाभ')
    if (benefit) return { lead: `${result.title}. ${benefit}`, details: result.limitations[0] }
    return {
      lead: phrase('These schemes match the reviewed catalog search.', 'समीक्षित सूची में ये योजनाएँ खोज से मेल खाती हैं।',
        'Reviewed suchi mein ye yojanaen aapki khoj se milti hain.'),
      details: result.limitations[0],
      bullets: result.facts.filter(({ value }) => value).slice(0, 5).map(({ label, value }) => `${label}. ${value}`),
    }
  }
  if (result.summary && available) return { lead: result.summary }
  const title = result.title
  if (!available) {
    const lead = result.status === 'missing_inputs' || result.status === 'ambiguous'
      ? phrase(`More information is needed for ${title}.`, `${title} के लिए और जानकारी चाहिए।`, `${title} ke liye aur jaankari chahiye.`)
      : phrase(`There is no usable result for ${title}.`, `${title} के लिए उपयोग करने योग्य नतीजा नहीं है।`, `${title} ke liye istemaal karne layak nateeja nahi hai.`)
    return { lead, details: result.limitations[0] }
  }
  if (domain === 'weather' && result.operation === 'weather.forecast') {
    const heat = metric(read(result, 'Temperature', 'तापमान'), '°C')
    const rain = metric(read(result, 'Rainfall', 'वर्षा'), 'mm')
    if (heat !== undefined || rain !== undefined) return {
      lead: phrase(`Here are the recorded forecast conditions for ${title}.`, `${title} के पूर्वानुमान में ये स्थितियाँ दर्ज हैं।`,
        `${title} ke forecast mein yeh sthiti darj hai.`),
      details: [
        heat !== undefined && phrase(`Temperature was ${heat} °C.`, `तापमान ${heat} डिग्री सेल्सियस था।`, `Taapmaan ${heat} degree Celsius tha.`),
        rain !== undefined && phrase(`Recent rainfall was ${rain} mm.`, `हाल की बारिश ${rain} मिमी थी।`, `Haal ki barish ${rain} millimeter thi.`),
      ].filter(Boolean).join(' '),
    }
  }
  return {
    lead: phrase(`Here is the available assessment for ${title}.`, `${title} का उपलब्ध आकलन यह है।`, `${title} ka upalabdh aakalan yeh hai.`),
    bullets: result.facts.filter(({ value }) => value).slice(0, 2).map(({ label, value, unit }) => `${label}: ${value}${unit ? ` ${unit}` : ''}`),
  }
}

export function composeAnswer(answer: ChatReply) {
  const results = answer.tool_results ?? []
  const window = results.find(({ operation }) => operation === 'weather.field_operation')
  const forecast = results.find(({ operation }) => operation === 'weather.forecast')
  const findings = results.filter((item) => item !== window && (!window || item !== forecast))
    .map((item) => evidencePoint(item, answer.language))
  if (window) findings.unshift(weatherWindow(window, forecast, answer.language))

  return {
    findings,
    paragraphs: [...new Set([...answer.claims.map(({ text }) => text), ...(answer.message ? [answer.message] : [])])],
  }
}
