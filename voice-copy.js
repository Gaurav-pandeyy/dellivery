import { say } from './copy.js'

const keys = [
  'greeting', 'friendly', 'formal', 'CUSTOMER_NOT_REACHABLE', 'FUTURE_DELIVERY_REQUESTED',
  'ADDRESS_ISSUE', 'COD_NOT_READY', 'CUSTOMER_REFUSED', 'stop', 'slot', 'morning', 'afternoon',
  'evening', 'address', 'pin', 'payment-mode', 'rto', 'dispute', 'confirm', 'atAddress',
  'booked', 'updated', 'requested', 'returned', 'closed', 'redirect', 'commercial', 'help',
  'review', 'verify', 'remind', 'manual', 'recorded',
]

// Spoken Hindi-English mixture for the Hindi speech voice.
const hinglish = {
  greeting: 'नमस्ते!', friendly: 'हाय!', formal: 'नमस्कार।',
  CUSTOMER_NOT_REACHABLE: 'डिलीवरी के वक्त आपसे कॉन्टैक्ट नहीं हुआ।',
  FUTURE_DELIVERY_REQUESTED: 'आपने बाद में डिलीवरी मांगी थी।',
  ADDRESS_ISSUE: 'पता नहीं मिला।',
  COD_NOT_READY: 'डिलीवरी पे कैश रेडी नहीं था।',
  CUSTOMER_REFUSED: 'कूरियर ने रिफ्यूज़ल रिकॉर्ड किया है।',
  stop: 'मैसेज रोकने के लिए एस टी ओ पी लिखें।',
  slot: 'आज से अगले तीन दिन में संडे छोड़कर एक दिन और टाइम बताएं। सुबह, दोपहर या शाम?',
  morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम',
  address: 'हाउस नंबर और स्ट्रीट, लैंडमार्क, सिटी और छह अंकों का पिन कॉमा से अलग लिखें।',
  pin: 'पिन इनवैलिड है या सर्विस नहीं है। छह अंकों का पिन फिर भेजें।',
  'payment-mode': 'सी ओ डी से प्रीपेड करके पेमेंट लिंक मंगवाएं?',
  rto: 'पार्सल वापस भेज दें?',
  dispute: 'क्या घर में किसी ने ऑर्डर किया था?',
  confirm: 'क्या आप ये चेंज कन्फर्म करते हैं?',
  atAddress: 'आपके करंट एड्रेस पर',
  booked: 'डिलीवरी फिर से शेड्यूल हो गई।',
  updated: 'एड्रेस अपडेट हो गया।',
  requested: 'पेमेंट लिंक मांगा है। पेमेंट वेरिफ़ाई नहीं हुई।',
  returned: 'रिटर्न कन्फर्म हो गया।',
  closed: 'चैट बंद कर रहे हैं। यहीं सपोर्ट मिल सकता है। धन्यवाद।',
  redirect: 'मैं इसी डिलीवरी में ही हेल्प कर सकता हूँ।',
  commercial: 'रिफंड, डिस्काउंट या फ्री डिलीवरी नहीं दे सकते। डिलीवरी दोबारा चाहिए या वापस भेजें?',
  help: 'टाइप करें या यहीं सपोर्ट मांगें।',
  review: 'चैट सपोर्ट टीम को भेजी है।',
  verify: 'अभी अपडेट वेरिफ़ाई नहीं हुआ। सपोर्ट को चेक करना होगा।',
  remind: 'डिलीवरी के लिए अभी भी हेल्प चाहिए?',
  manual: 'मैं डिलीवरी में हेल्प करने के लिए यहाँ हूँ। क्या दिक्कत है?',
  recorded: 'डेमो में टाइम नोट किया। शिपमेंट नहीं बदला।',
}

const entries = Object.fromEntries(['en', 'hi', 'hinglish', 'ta'].map(lang => [
  lang,
  keys.map(key => ({
    key,
    source: say({ lang }, key),
    spoken: lang === 'hinglish' ? hinglish[key] : say({ lang }, key)
      .replace(/\bSTOP\b/g, { en: 'S T O P', hi: 'एस टी ओ पी', ta: 'எஸ் டி ஓ பி' }[lang])
      .replace(/\bCOD\b/g, { en: 'C O D', hi: 'सी ओ डी', ta: 'சி ஓ டி' }[lang])
      .replace(/\bPIN\b/g, { en: 'pin', hi: 'पिन', ta: 'பின்' }[lang]),
  })).sort((a, b) => b.source.length - a.source.length),
]))

const zone = { en: 'India Standard Time', hi: 'भारतीय मानक समय', hinglish: 'भारतीय मानक समय', ta: 'இந்திய நேரம்' }
const locale = { en: 'en-IN', hi: 'hi-IN', hinglish: 'hi-IN', ta: 'ta-IN' }
function dateSpeech(lang, value) {
  const date = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return ''
  return new Intl.DateTimeFormat(locale[lang], {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(date)
}

// Accept only the exact message shapes emitted by flow and describe. Address
// confirmations contain customer data and deliberately have no speech form.
export function spokenText(lang, text) {
  if (!Object.hasOwn(entries, lang) || typeof text !== 'string' || text.length > 2000) return ''
  const list = entries[lang]
  const source = key => list.find(entry => entry.key === key).source
  const spoken = key => list.find(entry => entry.key === key).spoken
  const exact = list.find(entry => entry.source === text)
  if (exact) return exact.spoken

  // Scheduling and booking messages contain a date supplied by the scheduler.
  const slots = ['morning', 'afternoon', 'evening']
  for (const slot of slots) {
    const tail = ' ' + source(slot) + ' IST'
    for (const prefix of ['atAddress', 'booked', 'recorded']) {
      const start = source(prefix) + ' '
      const end = prefix === 'atAddress'
        ? ' ' + source(slot) + ' IST. ' + source('confirm')
        : tail
      if (!text.startsWith(start) || !text.endsWith(end)) continue
      const value = text.slice(start.length, -end.length)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) continue
      const date = dateSpeech(lang, value)
      if (!date) return ''
      return [spoken(prefix), date, spoken(slot), zone[lang] + (prefix === 'atAddress' ? '.' : ''),
        ...(prefix === 'atAddress' ? [spoken('confirm')] : [])].join(' ')
    }
  }

  // The remaining combined messages consist solely of complete reviewed lines.
  // Match whole lines, including punctuation, with a single joining space.
  const memo = new Map()
  function parse(rest) {
    if (!rest) return ''
    if (memo.has(rest)) return memo.get(rest)
    for (const entry of list) {
      if (rest === entry.source) return entry.spoken
      if (!rest.startsWith(entry.source + ' ')) continue
      const next = parse(rest.slice(entry.source.length + 1))
      if (next) return entry.spoken + ' ' + next
    }
    memo.set(rest, '')
    return ''
  }
  return parse(text)
}
