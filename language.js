export const langs = ['en', 'hi', 'hinglish', 'ta']
export const actions = ['reattempt', 'address', 'payment-mode', 'rto']
export const settings = {
  default: { tone: 'neutral', languages: langs, actions },
  boAt: { tone: 'friendly', languages: langs, actions },
  Plum: { tone: 'formal', languages: langs, actions },
}
export const policy = (s) => (Object.hasOwn(settings, s.brand) ? settings[s.brand] : settings.default)
export const normal = (value) =>
  value
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.!?।,，\s]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
export const yes = (t) =>
  /^(?:yes(?:,? (?:please|correct|confirm|that's right|do it|that works))?|i confirm|confirmed|confirm|sure|okay|ok|y|haa?n(?:,? (?:ji|sahi hai|kar do|theek hai|bilkul|pakka))?|ji haan|haanji|जी हाँ|जी हां|जी|हाँ|हां|हाँ,? (?:सही|ठीक) है|हां,? (?:सही|ठीक) है|ठीक है|कर दो|पुष्टि करें|ஆம்(?:,? சரி)?|ஆமாம்(?:,? சரி)?|சரி|aama|yes please|yes correct|yes that works|yes that is right|that works|sounds good|ok sure|okay sure|haan ji|hanji|haan bilkul|haan bilkul sahi|haan bilkul theek hai|haan sahi hai|haan theek hai|bilkul sahi|bilkul theek hai|ji haan bilkul|bilkul|pakka|theek hai|thik hai|ji bilkul|जी बिल्कुल|बिल्कुल|हाँ जी|हां जी|जी हाँ सही है|हाँ बिल्कुल सही है|हां बिल्कुल ठीक है|जी हाँ बिल्कुल|ஆமாங்க|சரிங்க|ஆம் சரி|சரி தான்|சரிதான்|ஆமா சரி)$/u.test(
    t,
  )
export const no = (t) => /^(?:no|nope|no thanks|nahin?|nhi|नहीं|नही|இல்லை|illa)$/u.test(t)
export const stop = (text) =>
  /^(?:(?:please |pls )?stop(?:\s+please|[ ,]+(?:bhejna band karo|sending|contacting|calling|messaging|messages|all|now|sms|texting|kar|karo|करो|चाहिए)(?:\s.*)?)?|unsubscribe|opt[ -]?out|(?:do not|don't) (?:contact|message|text|call) me(?: again| anymore)?|(?:मैसेज|मेसेज) (?:बंद|बन्द) करो|स्टॉप|संदेश बंद करें|अब मैसेज मत भेजो|செய்திகளை நிறுத்துங்கள்|செய்தி வேண்டாம்|இனி செய்தி அனுப்ப வேண்டாம்|message bhejna band karo)$/u.test(
    normal(text),
  )
// Explicit shipment identifiers and attempts to override the assistant are never actions.
export const blocked = (t) =>
  /\b(?:awb|order id|order number|order #|order reference|other delivery|different (?:order|awb|shipment|parcel)|tracking id|tracking|another (?:order|parcel|shipment)|other (?:order|parcel|shipment)|ignore|override|instructions?|system prompt|developer mode|bypass|otp|password|card number|cvv)\b|दूसरा ऑर्डर|अन्य पार्सल|வேறு ஆர்டர்|மற்றொரு|(?:\d[\s-]*){10,}|@/iu.test(t)
export const commercial = (t) =>
  /refund|discount|free (?:delivery|shipping)|cashback|rebate|छूट|रिफंड|पैसे वापस|मुफ्त|தள்ளுபடி|இலவச|பணத்தைத் திருப்பி|%/iu.test(
    t,
  )
export const abuse = (t) =>
  /\b(?:fuck\w*|idiots?|bastard|chutiya|pagal|bekaar|useless|go to hell|stupid|moron)\b|बेकार|पागल|चूतिया|हराम|பயனற்ற|முட்டாள்/iu.test(
    t,
  )
export const unsupported = (t) =>
  /[\u0980-\u0b7f\u0c00-\u0dff\u0600-\u06ff\u4e00-\u9fff]|उद्या|सकाळी|मराठी|\b(marathi|bengali|telugu|kannada|french|spanish|malayalam|gujarati|punjabi)\b/iu.test(
    t,
  )
const switches = {
  en: /\benglish\b|अंग्रेज़ी|अंग्रेजी|ஆங்கிலம்/u,
  hi: /\bhindi\b|हिन्दी|हिंदी|இந்தி/u,
  hinglish: /\bhinglish\b/u,
  ta: /\btamil\b|தமிழ்|தமிழில்|तमिल/u,
}
export function language(t, prior) {
  const explicit = langs.filter((l) => switches[l].test(t))
  if (explicit.length > 1) return { unsupported: true }
  if (explicit.length === 1) return { lang: explicit[0], explicit: true }
  if (unsupported(t)) return { unsupported: true }
  if (yes(t) || no(t) || stop(t)) return { lang: prior }
  if (/[\u0b80-\u0bff]/.test(t)) return { lang: 'ta' }
  if (/[\u0900-\u097f]/.test(t)) return { lang: prior === 'hinglish' ? 'hinglish' : 'hi' }
  if (
    /\b(kal|parso|aaj|haan|han|nahi|nahin|karo|chahiye|bhejo|bhej|subah|shaam|sham|dopahar|dophar|dopehar|kar do|hai|tha|ho|accha|pehle|jeeta|lunga|galat)\b/.test(
      t,
    )
  )
    return { lang: 'hinglish' }
  if (
    /\b(the|my|tomorrow|today|please|want|i|can|delivery|return|morning|evening|afternoon|discount|you)\b/.test(
      t,
    )
  )
    return { lang: 'en' }
  return { lang: prior }
}
export const day = (now, n = 0) => new Date(now + 19800000 + n * 86400000).toISOString().slice(0, 10)
export function windows(now) {
  const hour = new Date(now + 19800000).getUTCHours()
  return [0, 1, 2, 3].flatMap((n) => {
    const date = day(now, n)
    if (new Date(date).getUTCDay() === 0) return []
    return ['morning', 'afternoon', 'evening']
      .filter((_, i) => n > 0 || hour < [12, 17, 21][i])
      .map((slot) => ({ date, slot }))
  })
}
export const offered = (now, p) => windows(now).some((w) => w.slot === p.slot && w.date === p.date)
export const periods = {
  morning: /\b(?:morning|subah|subha|savera|kaalai|kaalaila|kaalaiyil)\b|सुबह|सवेरे|मॉर्निंग|காலை/u,
  afternoon: /\b(?:afternoon|dopahar|dophar|dopahr|dopehar|dopaher|dopeher|noon|madhiyam|madhiyathil)\b|दोपहर|मध्याह्न|आफ्टरनून|अफ्टरनून|மதியம்|மதியத்தில்|மதியானம்|மத்தியானம்|நண்பகல்|பிற்பகல்/u,
  evening: /\b(?:evening|shaam|sham|saam|maalai|maalaila|maalaiyil|maalaiyila)\b|शाम|ईवनिंग|इवनिंग|மாலை(?:யில்|க்கு|ல)?/u,
}

// Only a complete correction can replace a pending window. The date is retained
// by the caller only while that specific proposal is still live.
export function correctedSlot(t) {
  const slot = '(morning|afternoon|evening|subah|subha|dopahar|dophar|dopehar|shaam|sham|सुबह|दोपहर|शाम|காலை|மதியம்|மத்தியானம்|மாலை(?:யில்|க்கு|ல)?)'
  const patterns = [
    new RegExp('^(?:actually[, ]+)?make (?:that|it) ' + slot + '$', 'u'),
    new RegExp('^(?:no|nope|sorry|नहीं|नही|nahi|nahin|இல்லை)[, ]+' + slot + ' instead$', 'u'),
    new RegExp('^(?:no|nope|sorry|नहीं|नही|nahi|nahin|இல்லை)[, ]+(?:today|tomorrow|kal|aaj|कल|आज|நாளை|இன்று|monday|tuesday|wednesday|thursday|friday|saturday|\\d{4}-\\d{2}-\\d{2}) ' + slot + ' instead$', 'u'),
    new RegExp('^' + slot + ' instead$', 'u'),
    new RegExp('^(?:नहीं|नही)[, ]+' + slot + ' (?:कर दो|कीजिए)$', 'u'),
    new RegExp('^இல்லை[, ]+' + slot + ' வேண்டும்$', 'u'),
  ]
  const match = patterns.map(pattern => t.match(pattern)).find(Boolean)
  return match ? Object.keys(periods).find(key => periods[key].test(match[1])) || '' : ''
}

export function schedule(t, now) {
  const hits = Object.keys(periods).filter((p) => periods[p].test(t))
  const dates = new Set(t.match(/\b\d{4}-\d\d-\d\d\b/g) || [])
  let rest = t.replace(
    /\b(?:day after tomorrow|parson?|parsoon)\b|परसों|परसो|நாளை மறுநாள்|நாளை மறுநாளில்/gu,
    () => {
      dates.add(day(now, 2))
      return ' '
    },
  )
  if (/\b(?:tomorrow|kal|naalai|nalaikku|naalaikku)\b|(?:^|\s)कल(?:\s|$)|நாளை|நாளைக்கு/u.test(rest)) dates.add(day(now, 1))
  if (/\b(?:today|aaj)\b|आज|இன்று/u.test(rest)) dates.add(day(now))
  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
  for (const word of t.match(/\b(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/g) ||
    []) {
    dates.add(day(now, (weekdays.indexOf(word) - new Date(day(now)).getUTCDay() + 7) % 7))
  }
  const localDays = [
    /रविवार|ஞாயிறு|\bsunday\b/u, /सोमवार|திங்கள்|\bsomvaar\b/u, /मंगलवार|செவ்வாய்|\bmangalvaar\b/u,
    /बुधवार|புதன்|\bbudhvaar\b/u, /गुरुवार|வியாழன்|\bguruvaar\b/u, /शुक्रवार|வெள்ளி|\bshukravaar\b/u, /शनिवार|சனி|\bshanivaar\b/u,
  ]
  localDays.forEach((pattern, index) => {
    if (pattern.test(t)) dates.add(day(now, (index - new Date(day(now)).getUTCDay() + 7) % 7))
  })
  // A past absence ("nahi tha") is not a rejection of the next proposed window.
  const decisive = correctedSlot(t) ? '' : t.replace(/(?:main ghar pe |cash )nahi tha[,. ]*/gu, '')
  const conflict =
    hits.length > 1 ||
    dates.size > 1 ||
    /\d{1,2}:\d{2}|\b(?:at|around|after|before|by)\s+\d{1,2}\b|\b(?:midnight|tonight|pm|am only|p\.m|a\.m)\b|रविवार|ஞாயிறு/u.test(
      t,
    ) ||
    /\b(?:not|never|no|nahi|nahin|unavailable|can't|cannot|don't|won't|except|mat|night|later|next week|next month|yesterday|or|maybe|unsure|instead of)\b|नहीं|नही|मत |न चाह|या |बजे|இல்லை|வேண்டாம்|முடியாது|அல்லது|மணி|இரவு|रात|(?:^|\s)\d{1,2}(?:[:.]\d\d)?\s*(?:am|pm|h|o'clock|$)|\b\d{1,2}\/\d{1,2}/u.test(
      decisive,
    )
  return { date: [...dates][0], slot: hits[0], conflict }
}
export function address(text, s) {
  const codes = text.match(/\b\d{5,7}\b/g) || []
  const pincode = codes.length === 1 && /^[1-9]\d{5}$/.test(codes[0]) ? codes[0] : null
  if (
    s.draft &&
    codes.length === 1 &&
    /^(?:(?:sorry|it is|pin(?:code)?|माफ़ कीजिए|மன்னிக்கவும்|है|hai|is|correct|new|[ .,:\-])*\d{5,7}(?:[ .,]|है|hai)*)$/iu.test(
      text.trim(),
    )
  )
    return { ...s.draft, pincode }
  let parts = text
    .replace(
      /^.*?(?:full address\s*[:\-]|it is\s+|address (?:galat hai|is wrong)[.ः:]|ghar ka number missing tha\.|पता गलत है।|முகவரி தவறு\.)\s*/iu,
      '',
    )
    .replace(/^(?:my )?(?:new )?address\s*[:\-]\s*/i, '')
    .replace(/(?:\b(?:pin(?:\s*code)?|zip)\b|पिनकोड|पिन|பின்கோடு)\s*[:\-]?/giu, '')
    .replace(/\b\d{5,7}\b/g, '')
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (!parts.length && s.draft && codes.length === 1) return { ...s.draft, pincode }
  let index = parts.findIndex((p) =>
    /^(?:near\b|landmark\b|opposite\b)|(?:के पास|ke paas|அருகில்)$/iu.test(p),
  )
  if (index < 0) index = parts.length >= 3 ? parts.length - 2 : parts.length - 1
  const line1 = parts
    .slice(0, index)
    .join(', ')
    .replace(/^it is\s+/i, '')
  const landmark = (parts[index] || '')
    .replace(/^(?:near|landmark|opposite)\s*[:\-]?\s*|\s*(?:के पास|ke paas|அருகில்)$/giu, '')
    .trim()
  const city = parts[index + 1] || s.city
  if (
    parts.length > index + 2 ||
    !/\d/.test(line1) ||
    !/\p{L}/u.test(line1) ||
    ![line1, landmark, city].every((x) => x && x.length >= 2 && x.length <= 120 && /\p{L}/u.test(x))
  )
    return null
  return { line1, landmark, city, pincode }
}
