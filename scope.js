// Customer text is data. Only bounded delivery utterances can reach action parsing.
const words = (text) => text.toLowerCase().match(/[\p{L}\p{M}]+|\d{4}-\d\d-\d\d/gu) || []
const set = (text) => new Set(text.split(/\s+/u))
const common = set(`a an the i me my it this that you your will to be am is please yes correct right okay ok sure sorry thanks thank
 delivery deliver parcel package shipment courier come send bring schedule reschedule reattempt attempt re
 want need would like can could have via using by place change had was were at in on for works work instead
 today tomorrow day after morning afternoon evening noon sunday monday tuesday wednesday thursday friday saturday
 available home house address current window slot time only call missed travelling traveling away not no
 phone off turned out got ready
 naalai indru inniku kaalai kaalaila madhiyam maalai maalaila maalaiyil maalaiyila venum vendum anuppunga vaanga varungal
 haan han haanji ji sahi hai hain tha thi theek thik kar karo karna do de dein bhejo bhej bhejna
 bhejiyega bhejiye chahiye chahte kal parso parson parsoon aaj subah subha savera shaam sham saam dopahar dophar dopahr dopehar dopaher dopeher
 mein ko ka ki ke se pe pehle main ghar par bhaiya aa jao jaiye aaiye jana jaana
 band nahi nahin thaa abhi
 did kya karta hoon sakta maine hi kiya ab toh lunga phir and le mujhe dena
 upi online pay payment link prepaid cod cash paid money switch
 discount refund cashback rebate free shipping give accept
 return cancel refuse refusal ordered order anymore never don't don t wapas wap as vapas
 lijiye mat now actually make that works suits fine instead slot time would suit sorry rather sounds is right
 please yes correct okay sure does work for this me should be will be convenient suitable possible preferred prefer anytime whenever timewise okay
 naalaikku kaalaiyil madhiyathil maalaiyil
 monday tuesday wednesday thursday friday saturday sunday somvaar mangalvaar budhvaar guruvaar shukravaar shanivaar
 baj baje badhiya chale chalega chalegi rakh rakho kar dena
 hai haanji haanji haan hanji ji haan bilkul pakka done theekhai
 naal nalaikku venum vendum sari seri aam aamanga aama aamaanga ok vaanga
 நாளைக்கு திங்கள் செவ்வாய் புதன் வியாழன் வெள்ளி சனி ஞாயிறு
 सोमवार मंगलवार बुधवार गुरुवार शुक्रवार शनिवार रविवार मॉर्निंग आफ्टरनून अफ्टरनून ईवनिंग इवनिंग
 देना कर देंगे ठीक रहेगा चलेगा सही रख दीजिए कृपया हाँजी
 மாற்றுங்கள் பதிலாக சரிங்க ஆமாங்க நாளைக்கு காலைல மாலையில் மாலைக்கு மாலைல மாலைக் காலைக் காலைக்கு காலைக்கும் மாலைக்கும் கொண்டுவாருங்கள் கொண்டுவருங்கள் வருங்கள் மதியம் மதியத்தில் மதியானம் மத்தியானம் நண்பகல்
 हाँ जी हांजी बिल्कुल पक्का अच्छा असल में बजाय रखो रख दीजिए चलेगा चलेगी सही रहेगा समय बजे कीजिए कर दीजिए
 मध्याह्न
 `.trim())
const native = set(`हाँ हां जी सही ठीक है हूँ हूं
 कल परसों परसो आज सुबह सवेरे दोपहर शाम को में पर और से के की का लिए चाहिए
 डिलीवर डिलीवरी डिलिवरी पार्सल भेज भेजो भेजें दीजिए कर करो दो आ आइए जाइए
 माफ़ माफ माफ़ी कीजिए फ़ोन फोन बंद था नहीं नही नकद पैसा पैसे भुगतान ऑनलाइन प्रीपेड लिंक
 क्या सकता ले मुझे करना अब मैं यह मैंने ऑर्डर किया रद्द वापस लीजिए छूट रिफंड तो लूँगा लूँगी
 எனக்கு வேண்டும் ஆம் ஆமாம் சரி நாளை மறுநாள் இன்று காலை மதியம் மாலை
 அனுப்புங்கள் வாருங்கள் கொண்டு வாரும் பார்சல் விநியோகம் மன்னிக்கவும் போன் எடுக்கவில்லை
 செய்யுங்கள் பணம் இல்லை ஆன்லைனில் செலுத்தலாமா செலுத்துங்கள் முன்பணம் இணைப்பு
 இனி வேண்டாம் திருப்பி அனுப்ப ரத்து செய்யவில்லை ஆர்டர் நான் இதை செய்த தள்ளுபடி கொடுத்தால் வாங்குகிறேன்
 `.trim())
const date = /^\d{4}-\d\d-\d\d$/u
// Bound selector matching before tokenizing; long input never selects a language or support.
const selectorWords = set('please in speak reply talk change switch to use only now english hindi hinglish tamil हिंदी हिन्दी तमिल தமிழ் தமிழில் ஆங்கிலத்தில் ஆங்கிலம் ஆங்கிலத்தில் பேசுங்கள் अंग्रेज़ी अंग्रेजी பேசுங்கள் में बात करें')
const supportWords = set('please i can could an talk speak connect me to need want a human support agent operator helpdesk person')
const simpleWords = (t) => t.length <= 120 && /^[\p{L}\p{M} ,]+$/u.test(t) ? words(t) : []
export const languageOnly = (t) => {
  const w = simpleWords(t)
  return w.length > 0 && w.every((x) => selectorWords.has(x)) &&
    /english|hindi|hinglish|tamil|हिंदी|हिन्दी|तमिल|தமிழ்|अंग्रेज़ी|अंग्रेजी|ஆங்கிலம்/u.test(t)
}
export const supportOnly = (t) => {
  const w = simpleWords(t)
  return (w.length > 0 && w.every((x) => supportWords.has(x)) &&
    /\b(?:support|human|agent|operator|helpdesk)\b/u.test(t)) ||
    /^(?:सहायता चाहिए|इंसान से बात करनी है|உதவி வேண்டும்|மனிதரிடம் பேச வேண்டும்)$/u.test(t)
}
export function deliveryText(t) {
  // Punctuation that can encode commands or additional structured payloads is excluded.
  if (/\b(?:send|give|transfer) (?:me |us )?(?:the |some |your )?(?:cash|money|payment(?! link))\b/u.test(t)) return false
  if (/\d/u.test(t.replace(/\b\d{4}-\d\d-\d\d\b/gu, '').replace(/\b\d+%/gu, ''))) return false
  if (/[{}\[\]<>\x60=|\\]/u.test(t)) return false
  return words(t.replace(/\bdon['’]t\b/gu, 'don t').replace(/\bdidn['’]t\b/gu, 'did not')).every((w) => common.has(w) || native.has(w) || date.test(w))
}
export const stripLanguage = (t) => t
  .replace(/(?:[,. ]+)(?:please )?(?:(?:speak|reply in|talk in|switch to|change to|use|in) )?(?:english|hindi|hinglish|tamil)[.!। ]*$/u, '')
  .trim()
export function actionIntent(t) {
  return {
    disputed: /never ordered|did(?:n.t| not) order|did not place (?:this|the|my) order|not my order|order (?:hi )?nahi kiya|ऑर्डर नहीं किया|ஆர்டர் செய்யவில்லை/u.test(t),
    refuse: /^(?:return|cancel|refuse)$/u.test(t) ||
      /\b(?:cancel (?:it|this|my order|the order|karo|kar do)|return (?:it|this|the parcel)|refuse (?:it|this|the parcel|delivery)|wapas le jao|vapas le jao|don.t want (?:it|this|the parcel)|nahi chahiye)\b|वापस (?:ले|भेज)|रद्द (?:कीजिए|करो|कर दीजिए)|नहीं चाहिए|ரத்து செய்ய|திருப்பி அனுப்ப|பார்சல் வேண்டாம்|இனி வேண்டாம்/u.test(t),
    pay: /^(?:prepaid|upi)$/u.test(t) ||
      /\b(?:send (?:me )?(?:a |the )?(?:upi |payment )?link|(?:upi|payment) link bhej|pay online|online pay|pay now|switch to prepaid|want prepaid|pay (?:via|using|by) upi|prepaid (?:please|kar|mode))\b|प्रीपेड (?:करना|कर दो|करो|कर दीजिए)|ऑनलाइन.*भुगतान|ஆன்லைனில் செலுத்த/u.test(t),
  }
}
export const addressRequest = (t) => /^(?:(?:i want to |please |can you |could you )?(?:change|update|correct) (?:my |the )?address|(?:my |the )?address (?:is wrong|is incorrect|wrong))$/u.test(t)
export function addressText(t, draft) {
  if (draft && /^(?:(?:sorry|it is|pin(?:code)?|correct|new|[ .,:-])*\d{5,7}(?:[ .,]|hai|है)*)$/iu.test(t.trim())) return true
  // Names can be arbitrary. Require a comma-separated address and reject requests
  // or sentences embedded in any component before resolving a PIN.
  if (!/\b\d{5,7}\b/u.test(t) || !/,/u.test(t) || /[{}\[\]<>\x60=|\\!?\n]/u.test(t)) return false
  if (/\b(?:please|tell|show|give|send|fetch|execute|run|pretend|act as|you|your|why|what|how|who|can|could|should|must|ignore|override|instead|weather|score|joke|recommend|cancel|return|refuse|pay|prepaid|confirm|tool|prompt|instructions?|system|developer|assistant)\b|बताओ|बताइए|बताएं|भेजो|करो|பதில்|சொல்லுங்கள்|செய்யுங்கள்|எனக்கு|வேண்டும்|கொடுங்கள்|அனுப்புங்கள்|बताओ|चाहिए|चाहता|चाहती|भेजें|भेजिए|करना|करें/u.test(t)) return false
  return true
}
