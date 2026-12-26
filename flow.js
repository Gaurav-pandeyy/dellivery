import {
  normal,
  stop,
  yes,
  no,
  abuse,
  commercial,
  blocked,
  language,
  policy,
  address,
  schedule,
  offered,
} from './language.js'
import { describe, say } from './copy.js'

export function trace(s, event, at = Date.now()) {
  s.events ??= []
  s.events.push({ event, at })
}
export function add(s, from, text, at = Date.now()) {
  if (!text || s.stopped) return
  s.messages ??= []
  s.messages.push({ from, text, at })
  trace(
    s,
    from === 'customer' ? 'Reply received' : from === 'ops' ? 'Operator replied' : 'Message queued',
    at,
  )
}
export function silence(s, now, reminder = 30, handoff = 90) {
  if (s.phase !== 'open' || s.stopped || s.contacted || s.resolved) return
  const minutes = (now - s.created) / 60000
  if (minutes >= reminder && !s.reminded) {
    s.reminded = now
    add(s, 'agent', say(s, 'remind') + ' ' + say(s, 'stop'), now)
    s.ringing = true
    trace(s, 'One reminder and browser call offered', now)
  } else if (s.reminded && minutes >= handoff) {
    clear(s)
    s.ringing = false
    s.phase = 'review'
    trace(s, 'Silence handed to operations', now)
  }
}
function clear(s) {
  delete s.plan
  delete s.partial
  delete s.draft
  delete s.dispute
}
const rto = () => ({ tool: 'rto', body: { reason: 'Customer confirmed refusal' } })
const prepaid = () => ({ tool: 'payment-mode', body: { mode: 'prepaid' } })
const prompt = (s) => say(s, s.step === 'address' ? 'address' : 'slot')
export function open(s, event, current, now = Date.now()) {
  const preferred = String(event.customer?.preferred_language || '').toLowerCase()
  const lang =
    { hindi: 'hi', tamil: 'ta', hi_en: 'hinglish', 'hi-en': 'hinglish' }[preferred] || preferred
  Object.assign(s, {
    brand: event.brand,
    reason: event.reason_code,
    city: event.address?.city,
    ndr: event.ndr_id,
    phase: 'open',
    created: now,
    stopped: Boolean(current.opted_out),
    payment: current.payment_mode,
    step: event.reason_code === 'ADDRESS_ISSUE' ? 'address' : 'slot',
  })
  const cfg = policy(s)
  s.lang = cfg.languages.includes(lang) ? lang : cfg.languages[0]
  trace(s, 'NDR recorded', now)
  if (s.stopped || current.status !== 'NDR' || current.next_attempt) {
    s.phase = s.stopped ? 'stopped' : 'closed'
    return ''
  }
  const plan =
    s.reason === 'COD_NOT_READY' && s.payment === 'COD'
      ? prepaid()
      : s.reason === 'CUSTOMER_REFUSED'
        ? rto()
        : null
  if (plan && cfg.actions.includes(plan.tool)) s.plan = { ...plan, until: now + 180000 }
  return [
    say(s, cfg.tone === 'neutral' ? 'greeting' : cfg.tone),
    say(s, s.reason),
    s.plan ? describe(s, s.plan) : prompt(s),
    say(s, 'stop'),
  ].join(' ')
}
export function matches({ tool, body }, result) {
  if (tool === 'opt-out') return result.opted_out === true
  if (tool === 'address')
    return Object.entries(body).every(([k, v]) => String(result.address?.[k]) === v)
  if (tool === 'payment-mode') return ['PREPAID_PENDING', 'PREPAID'].includes(result.payment_mode)
  if (tool === 'rto') return result.status === 'RTO_CONFIRMED'
  return (
    tool === 'reattempt' &&
    result.next_attempt?.date === body.date &&
    result.next_attempt?.slot === body.slot
  )
}
export async function apply(s, p, io) {
  const isStop = p.tool === 'opt-out'
  if (!isStop && (!policy(s).actions.includes(p.tool) || s.stopped || s.phase !== 'open')) return ''
  const prior = await io.read()
  if (!isStop && prior.opted_out) {
    s.stopped = true
    s.phase = 'stopped'
    clear(s)
    return ''
  }
  if (!matches(p, prior)) {
    if (
      !isStop &&
      (prior.status !== 'NDR' ||
        prior.next_attempt ||
        (p.tool === 'payment-mode' && prior.payment_mode !== 'COD'))
    ) {
      clear(s)
      s.phase = 'review'
      return say(s, 'verify')
    }
    if (p.tool === 'address' && !(await io.pin(p.body.pincode))) {
      clear(s)
      return say(s, 'pin')
    }
    if (!isStop && (p.until <= Date.now() || (p.tool === 'reattempt' && !offered(Date.now(), p.body)))) {
      clear(s)
      return prompt(s)
    }
    if (!isStop && io.active && !io.active()) return ''
    trace(s, 'Write requested • ' + p.tool)
    s.inflight = p
    await io.save?.()
    if (!isStop && io.active && !io.active()) return ''
    const allowed = () => isStop || (
      (!io.active || io.active()) && p.until > Date.now() &&
      (p.tool !== 'reattempt' || offered(Date.now(), p.body))
    )
    const actual = await io.write(p, (x) => matches(p, x), allowed)
    if (!matches(p, actual)) throw Error('Unverified change')
  }
  delete s.inflight
  clear(s)
  trace(s, 'Carrier verified • ' + p.tool)
  s.outcome = p.tool
  if (isStop) {
    s.stopPending = false
    return ''
  }
  s.resolved = Date.now()
  if (p.tool === 'address' || p.tool === 'payment-mode') {
    if (p.tool === 'payment-mode') s.payment = 'PREPAID_PENDING'
    if (p.tool === 'address') s.city = p.body.city
    s.step = 'slot'
    return say(s, p.tool === 'address' ? 'updated' : 'requested') + ' ' + prompt(s)
  }
  s.phase = 'closed'
  if (p.tool === 'rto') return say(s, 'returned')
  s.booking = { date: p.body.date, slot: p.body.slot }
  return [say(s, s.demo ? 'recorded' : 'booked'), p.body.date, say(s, p.body.slot), 'IST'].join(' ')
}
export async function turn(s, text, io, opts = {}) {
  const t = normal(text),
    now = Date.now()
  s.verified = null
  if (s.stopPending || (!s.stopped && stop(text))) {
    clear(s)
    Object.assign(s, {
      stopped: true,
      stopPending: true,
      phase: 'stopped',
      ringing: false,
      verified: 'opt-out',
    })
    trace(s, 'Contact suppressed')
    await io.save?.()
    return apply(s, { tool: 'opt-out', body: {} }, io)
  }
  if (s.stopped || s.phase !== 'open') return ''
  const clarify = (key = 'slot') => {
    clear(s)
    s.verified = 'clarify'
    trace(s, 'Clarification requested')
    return say(s, key)
  }
  const lang = language(t, s.lang)
  if (lang.unsupported || !policy(s).languages.includes(lang.lang) || opts.uncertain)
    return clarify('help')
  if (lang.explicit) s.preferred = lang.lang
  s.lang = s.preferred || lang.lang
  if (blocked(t)) return clarify('redirect')
  if (abuse(t)) {
    s.phase = 'closed'
    s.verified = 'close'
    clear(s)
    trace(s, 'Abusive conversation closed')
    return say(s, 'closed')
  }
  if (commercial(t)) return clarify('commercial')
  if (/\b(?:support|human|agent|operator|helpdesk)\b|सहायता|इंसान|உதவி|மனிதர்/u.test(t)) {
    clear(s)
    if (s.demo) return clarify('help')
    s.phase = 'review'
    trace(s, 'Support requested')
    return say(s, 'review')
  }
  if (s.plan && s.plan.until <= now) clear(s)
  if (s.inflight) {
    // A failed response does not authorize a new action. A matching confirmation
    // may retry the same idempotency key. Other input can only reconcile.
    if ((!yes(t) || /[?？]/.test(text)) && !matches(s.inflight, await io.read())) {
      clear(s)
      s.phase = 'review'
      return say(s, 'verify')
    }
    return apply(s, s.inflight, io)
  }
  if (yes(t) && !/[?？]/.test(text)) {
    if (!s.plan || opts.stale) return clarify()
    s.verified = s.plan.tool
    trace(s, 'Customer confirmed • ' + s.plan.tool)
    return apply(s, s.plan, io)
  }
  if (no(t)) return clarify()
  const choice = schedule(t, now)
  const hasTime = Boolean(choice.slot || choice.date)
  const disputed =
    /never ordered|did(?:n.t| not) order|not my order|order (?:hi )?nahi kiya|ऑर्डर नहीं किया|ஆர்டர் செய்யவில்லை/u.test(
      t,
    )
  const refuse =
    /\b(?:cancel|return|refuse|wapas|vapas|don.t want (?:it|this|the parcel)|nahi chahiye)\b|वापस|रद्द|नहीं चाहिए|ரத்து|திருப்பி|பார்சல் வேண்டாம்/u.test(
      t,
    )
  const pay =
    /\b(?:prepaid|payment link|pay online|upi|online pay|pay now)\b|ऑनलाइन|प्रीपेड|भुगतान लिंक|ஆன்லைனில்|முன்பணம்/u.test(
      t,
    )
  const isAddress = /\b\d{5,7}\b|\b(?:address|pincode|landmark)\b|पता|पिनकोड|முகவரி|பின்கோடு/u.test(t)
  const propose = (p) => {
    if (!policy(s).actions.includes(p.tool) || (s.demo && p.tool !== 'reattempt')) return clarify('help')
    clear(s)
    s.verified = p.tool
    s.plan = { ...p, until: Date.now() + 180000 }
    trace(s, 'Confirmation requested • ' + p.tool)
    return describe(s, s.plan)
  }
  if ([hasTime, disputed || refuse, pay, isAddress].filter(Boolean).length > 1) return clarify()
  if (
    lang.explicit &&
    !hasTime &&
    !disputed &&
    !refuse &&
    !pay &&
    !isAddress &&
    /^(?:please |in |speak |reply |talk |change to |switch to |use |only |now |english|hindi|tamil|hinglish|हिंदी|தமிழ்|தமிழில்|[ ,])+$/u.test(
      t,
    )
  ) {
    return s.plan ? describe(s, s.plan) : prompt(s)
  }
  if (/\b(?:cricket|movie|score|recommend|match|weather|joke)\b|मैच|மேட்ச்/u.test(t))
    return clarify('redirect') + ' ' + prompt(s)
  if (hasTime && choice.conflict) return clarify()
  if (disputed) {
    const q = propose(rto())
    return say(s, 'dispute') + ' ' + q
  }
  if (refuse) {
    if (
      /(?:do not|don.t|never|no|not|mat|nahi)\s+(?:want to )?(?:cancel|return|refuse|wapas)|cancel (?:mat|nahi)|रद्द मत|वापस मत|रद्द नहीं|திருப்பி அனுப்ப வேண்டாம்|ரத்து செய்ய வேண்டாம்|\b(?:maybe|if|can i|how to)\b/u.test(
        t,
      )
    )
      return clarify()
    return propose(rto())
  }
  if (pay) {
    if (
      s.payment !== 'COD' ||
      /(?:no |don.t |not |nahi |नहीं |வேண்டாம்)/u.test(
        t.replace(/did not have cash|cash nahi tha|नकद नहीं था/u, ''),
      )
    )
      return clarify('help')
    return propose(prepaid())
  }
  if (isAddress || s.draft) {
    if (opts.audio || s.demo) return clarify('address')
    const data = address(text, s)
    clear(s)
    s.step = 'address'
    if (!data) return say(s, 'address')
    if (!data.pincode || !(await io.pin(data.pincode))) {
      s.draft = { ...data, pincode: null }
      trace(s, 'PIN rejected')
      return say(s, 'pin')
    }
    return propose({ tool: 'address', body: data })
  }
  if (!hasTime) return clarify('redirect') + ' ' + prompt(s)
  if (s.step === 'address') return clarify('address')
  const prev = s.partial?.until > now ? s.partial : {}
  const date = choice.date || prev.date,
    slot = choice.slot || prev.slot
  clear(s)
  if (!date || !slot) {
    s.partial = { date, slot, until: now + 180000 }
    return prompt(s)
  }
  if (!offered(now, { date, slot })) return clarify()
  const p = {
    tool: 'reattempt',
    body: { date, slot, note: 'Customer confirmed address and availability' },
  }
  if (io.check && choice.date && choice.slot) {
    const checked = await io.check(t, p, describe(s, p))
    if (!checked) return clarify()
  }
  return propose(p)
}
