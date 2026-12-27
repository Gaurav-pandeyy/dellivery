import { langs } from './language.js'
const words = {
  greeting: ['Hello.', 'नमस्ते।', 'Namaste!', 'வணக்கம்.'],
  friendly: ['Hi!', 'नमस्ते!', 'Hi!', 'வணக்கம்!'],
  formal: ['Greetings.', 'नमस्कार।', 'Namaskar.', 'வணக்கம்.'],
  CUSTOMER_NOT_REACHABLE: [
    'We could not reach you for delivery.',
    'डिलीवरी के समय आपसे संपर्क नहीं हो पाया।',
    'Delivery ke waqt aapse contact nahi hua.',
    'விநியோகத்தின் போது உங்களைத் தொடர்பு கொள்ள முடியவில்லை.',
  ],
  FUTURE_DELIVERY_REQUESTED: [
    'You asked for delivery later.',
    'आपने बाद में डिलीवरी मांगी थी।',
    'Aapne baad mein delivery maangi thi.',
    'பிறகு வழங்குமாறு கேட்டிருந்தீர்கள்.',
  ],
  ADDRESS_ISSUE: [
    'We could not locate the address.',
    'हमें पता नहीं मिला।',
    'Pata nahi mila.',
    'முகவரியைக் கண்டுபிடிக்க முடியவில்லை.',
  ],
  COD_NOT_READY: [
    'Cash was unavailable at delivery.',
    'डिलीवरी पर नकद उपलब्ध नहीं था।',
    'Delivery pe cash ready nahi tha.',
    'பார்சலை வழங்க வந்தபோது பணம் தயாராக இல்லை.',
  ],
  CUSTOMER_REFUSED: [
    'The courier recorded a refusal.',
    'कूरियर ने पार्सल लेने से इनकार दर्ज किया है।',
    'Courier ne refusal record kiya hai.',
    'பார்சல் மறுக்கப்பட்டதாகப் பதிவாகியுள்ளது.',
  ],
  stop: [
    'Reply STOP to opt out.',
    'संदेश रोकने के लिए STOP लिखें।',
    'Messages rokne ke liye STOP likhein.',
    'செய்திகளை நிறுத்த STOP என அனுப்பவும்.',
  ],
  slot: [
    'Choose one day and one window, morning, afternoon or evening, today through the next three days, excluding Sunday.',
    'आज से अगले तीन दिनों में रविवार छोड़कर एक दिन और समय चुनें। सुबह, दोपहर या शाम?',
    'Aaj se agle 3 din mein Sunday chhodkar ek din aur time batayein. Subah, dopahar ya shaam?',
    'இன்று முதல் அடுத்த மூன்று நாட்களுக்குள் ஞாயிறு தவிர ஒரு நாள் மற்றும் ஒரு நேரத்தைத் தேர்ந்தெடுக்கவும். காலை, மதியம் அல்லது மாலை?',
  ],
  morning: ['morning', 'सुबह', 'subah', 'காலை'],
  afternoon: ['afternoon', 'दोपहर', 'dopahar', 'மதியம்'],
  evening: ['evening', 'शाम', 'shaam', 'மாலை'],
  address: [
    'Type the house number and street, landmark, city and six-digit PIN, separated by commas.',
    'मकान नंबर और सड़क, लैंडमार्क, शहर और छह अंक का पिन कॉमा से अलग लिखें।',
    'House number aur street, landmark, city aur 6-digit PIN comma se alag likhein.',
    'வீட்டு எண் மற்றும் தெரு, அடையாளம், நகரம், ஆறு இலக்க அஞ்சல் குறியீட்டை காற்புள்ளிகளால் பிரித்து எழுதவும்.',
  ],
  pin: [
    'Invalid or unserviceable PIN. Please re-enter the six-digit PIN.',
    'पिन मान्य नहीं है या यहाँ सेवा नहीं है। छह अंकों का पिन फिर भेजें।',
    'PIN invalid hai ya service nahi hai. 6-digit PIN phir bhejein.',
    'தவறான அஞ்சல் குறியீடு அல்லது சேவை இல்லை. ஆறு இலக்க அஞ்சல் குறியீட்டை மீண்டும் அனுப்பவும்.',
  ],
  'payment-mode': [
    'Switch from COD to prepaid and request a payment link?',
    'क्या COD को प्रीपेड में बदलकर भुगतान लिंक मँगवाएँ?',
    'COD se prepaid karke payment link mangwayein?',
    'COD முறையை மாற்றி முன்பணம் செலுத்த இணைப்பு அனுப்பலாமா?',
  ],
  rto: [
    'Return this parcel to the sender?',
    'पार्सल वापस भेज दें?',
    'Parcel wapas bhej dein?',
    'பார்சலைத் திருப்பி அனுப்பலாமா?',
  ],
  dispute: [
    'Could someone at home have ordered it?',
    'क्या घर में किसी ने ऑर्डर किया था?',
    'Kya ghar mein kisi ne order kiya tha?',
    'வீட்டில் யாராவது ஆர்டர் செய்திருக்கலாம்.',
  ],
  confirm: [
    'Do you confirm this change?',
    'क्या आप इस बदलाव की पुष्टि करते हैं?',
    'Kya aap ye change confirm karte hain?',
    'இந்த மாற்றத்தை உறுதி செய்கிறீர்களா?',
  ],
  atAddress: [
    'At your current address',
    'आपके मौजूदा पते पर',
    'Aapke current address par',
    'உங்கள் தற்போதைய முகவரியில்',
  ],
  booked: [
    'Delivery re-attempt scheduled.',
    'फिर से डिलीवरी तय हुई।',
    'Delivery phir se schedule ho gayi.',
    'மீண்டும் வழங்க நேரம் ஒதுக்கப்பட்டது.',
  ],
  updated: [
    'Address updated.',
    'पता बदल दिया गया है।',
    'Address update ho gaya.',
    'முகவரி மாற்றப்பட்டது.',
  ],
  requested: [
    'Payment link requested. Payment is not verified.',
    'भुगतान लिंक माँगा गया है। भुगतान की पुष्टि नहीं हुई है।',
    'Payment link manga hai. Payment verify nahi hui.',
    'கட்டண இணைப்பு கோரப்பட்டது. பணம் செலுத்தியதற்கான உறுதி இல்லை.',
  ],
  returned: [
    'Return to sender confirmed.',
    'वापसी की पुष्टि हुई।',
    'Return confirm ho gaya.',
    'திருப்பி அனுப்புவது உறுதியானது.',
  ],
  closed: [
    'I’ll close this chat. In-chat support is available. Take care.',
    'बातचीत यहीं समाप्त करते हैं। चैट में सहायता उपलब्ध है। धन्यवाद।',
    'Chat band kar rahe hain. Yahin support mil sakta hai. Dhanyavaad.',
    'உரையாடலை முடிக்கிறேன். இங்கே உதவி பெறலாம். நன்றி.',
  ],
  redirect: [
    'I can help with this delivery only.',
    'मैं इसी डिलीवरी में ही मदद कर सकता हूँ।',
    'Main isi delivery mein hi help kar sakta hoon.',
    'இந்த விநியோகத்திற்கு மட்டும் உதவ முடியும்.',
  ],
  commercial: [
    'I cannot offer a refund, discount or free delivery. Would you like a re-attempt or return?',
    'रिफंड, छूट या मुफ्त डिलीवरी नहीं दे सकते। दोबारा डिलीवरी या वापसी चाहेंगे?',
    'Refund, discount ya free delivery nahi de sakte. Delivery dobara chahiye ya wapas bhejein?',
    'பணம் திரும்பவோ தள்ளுபடியோ இலவச விநியோகமோ வழங்க முடியாது. மீண்டும் வழங்கவா அல்லது திருப்பி அனுப்பவா?',
  ],
  unclear: [
    'I couldn’t hear that clearly. Please repeat the day and time, or tap a slot below.',
    'ठीक से सुनाई नहीं दिया। दिन और समय फिर से बताइए या नीचे से चुनिए।',
    'Theek se sunai nahi diya. Din aur time phir se batayein ya neeche se choose karein.',
    'சரியாகக் கேட்கவில்லை. நாளையும் நேரத்தையும் மீண்டும் சொல்லுங்கள் அல்லது கீழே தேர்வு செய்யுங்கள்.',
  ],
  help: [
    'Please use text or ask for human support here.',
    'कृपया लिखें या यहाँ सहायता माँगें।',
    'Type karein ya yahin support maangein.',
    'தட்டச்சு செய்யவும் அல்லது இங்கே உதவி கேட்கவும்.',
  ],
  review: [
    'I’ve sent this chat to the support queue.',
    'यह चैट सहायता टीम को भेजी गई है।',
    'Chat support team ko bheji hai.',
    'இந்த உரையாடல் உதவிக் குழுவிற்கு அனுப்பப்பட்டது.',
  ],
  verify: [
    'I cannot verify the update yet. Support will need to check the shipment.',
    'अभी बदलाव की पुष्टि नहीं हुई। सहायता टीम को जाँच करनी होगी।',
    'Abhi update verify nahi hua. Support ko check karna hoga.',
    'மாற்றம் இன்னும் உறுதியாகவில்லை. உதவிக் குழு சரிபார்க்க வேண்டும்.',
  ],
  remind: [
    'Do you still need help with this delivery?',
    'क्या आपको अभी भी डिलीवरी में सहायता चाहिए?',
    'Delivery ke liye abhi bhi help chahiye?',
    'இந்த விநியோகத்திற்கு இன்னும் உதவி வேண்டுமா?',
  ],
  manual: [
    'I’m here to help with this delivery. Please tell me what went wrong.',
    'मैं डिलीवरी में आपकी मदद के लिए यहाँ हूँ। कृपया समस्या बताएं।',
    'Main delivery mein help karne ke liye yahan hoon. Kya dikkat hai?',
    'விநியோகத்தில் உதவ இங்கே இருக்கிறேன். என்ன சிக்கல் என்று சொல்லுங்கள்.',
  ],
  askDay: [
    'Which day works for you?',
    'कौन सा दिन ठीक रहेगा?',
    'Kaunsa din theek rahega?',
    'எந்த நாள் வசதியாக இருக்கும்?',
  ],
  askSlot: [
    'What time works, morning, afternoon or evening?',
    'कौन सा समय ठीक रहेगा, सुबह, दोपहर या शाम?',
    'Kaunsa time theek rahega, subah, dopahar ya shaam?',
    'எந்த நேரம் வசதியாக இருக்கும், காலை, மதியம் அல்லது மாலை?',
  ],
  recorded: [
    'Demo availability recorded. No shipment changed.',
    'डेमो में समय दर्ज हुआ। शिपमेंट नहीं बदला।',
    'Demo mein time note kiya. Shipment nahi badla.',
    'மாதிரி நேரம் பதிவு செய்யப்பட்டது. பார்சலில் மாற்றமில்லை.',
  ],
}
export function say(s, key) {
  const choices = words[key] || words.help
  return choices[langs.indexOf(s.lang)] || choices[0]
}
export function describe(s, { tool, body }) {
  if (tool === 'reattempt')
    return [say(s, 'atAddress'), body.date, say(s, body.slot), 'IST.', say(s, 'confirm')].join(' ')
  if (tool === 'address')
    return [body.line1, body.landmark, body.city, body.pincode].join(', ') + '. ' + say(s, 'confirm')
  return say(s, tool)
}
