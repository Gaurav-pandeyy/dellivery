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
  correctedSlot,
} from './language.js'
import { describe, say } from './copy.js'
import { deliveryText, languageOnly, stripLanguage, supportOnly, actionIntent, addressText, addressRequest } from './scope.js'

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
  const redirect = () => {
    clear(s)
    s.verified = 'clarify'
    if (s.inflight) s.phase = 'review'
    trace(s, 'Out-of-scope reply redirected')
    return say(s, 'redirect')
  }
  // Unreliable demo audio is not a new intent or a confirmation. Clear the
  // earlier window even when the recognizer produced no usable words.
  if (s.demo && opts.practiceASR && opts.uncertain && !s.inflight) return clarify('unclear')
  if (abuse(t)) {
    s.phase = 'closed'
    s.verified = 'close'
    clear(s)
    trace(s, 'Abusive conversation closed')
    return say(s, 'closed')
  }
  if (blocked(t)) return redirect()
  const lang = language(t, s.lang)
  const selector = lang.explicit && languageOnly(t)
  const content = stripLanguage(t)
  const confirmed = yes(t)
  const declined = no(t)
  const support = supportOnly(t)
  const commercialRequest = commercial(t)
  const addressSignal = /\b\d{5,7}\b|\b(?:address|pincode|landmark)\b|पता|पिनकोड|முகவரி|பின்கோடு/u.test(t)
  const addressChange = addressRequest(t)
  const addressData = (addressSignal || Boolean(s.draft)) && addressText(text.toLowerCase(), s.draft)
  const supported = selector || confirmed || declined || support || addressChange || addressData || deliveryText(content)
  if (!supported) return redirect()
  if (s.inflight) {
    // Only a standalone confirmation can retry a previously authorized write.
    // Other turns leave the evidence intact for operations to reconcile.
    if (!confirmed || /[?？]/.test(text) || opts.uncertain) {
      clear(s)
      s.phase = 'review'
      return say(s, 'verify')
    }
    return apply(s, s.inflight, io)
  }
  if (lang.unsupported || !policy(s).languages.includes(lang.lang) || opts.uncertain)
    return clarify('help')
  const intent = actionIntent(content)
  const correction = correctedSlot(content)
  const timing = schedule(content, now)
  if (!selector && !confirmed && !declined && !support && !addressData && !addressChange && !commercialRequest &&
      !intent.disputed && !intent.refuse && !intent.pay && !timing.date && !timing.slot) return redirect()
  if (lang.explicit) s.preferred = lang.lang
  s.lang = s.preferred || (s.demo ? s.lang : lang.lang)
  if (commercialRequest) return clarify('commercial')
  if (support) {
    clear(s)
    if (s.demo) return clarify('help')
    s.phase = 'review'
    trace(s, 'Support requested')
    return say(s, 'review')
  }
  if (s.plan && s.plan.until <= now) clear(s)
  if (confirmed && !/[?？]/.test(text)) {
    if (!s.plan || opts.stale) return clarify()
    s.verified = s.plan.tool
    trace(s, 'Customer confirmed • ' + s.plan.tool)
    return apply(s, s.plan, io)
  }
  if (declined) return clarify()
  const choice = timing
  const hasTime = Boolean(choice.slot || choice.date)
  const { disputed, refuse, pay } = intent
  const isAddress = addressSignal || addressChange
  const propose = (p) => {
    if (!policy(s).actions.includes(p.tool) || (s.demo && p.tool !== 'reattempt')) return clarify('help')
    clear(s)
    s.verified = p.tool
    s.plan = { ...p, until: Date.now() + 180000 }
    trace(s, 'Confirmation requested • ' + p.tool)
    return describe(s, s.plan)
  }
  if (hasTime && !disputed && !refuse && !pay && /\b(?:cancel|return|refuse|prepaid|upi|payment|pay)\b|रद्द|प्रीपेड|திருப்பி|ரத்து/u.test(content)) return redirect()
  if ([hasTime, disputed || refuse, pay, isAddress].filter(Boolean).length > 1) return clarify()
  if (selector) return s.plan ? describe(s, s.plan) : prompt(s)
  if (correction && !(s.plan?.tool === 'reattempt' && s.plan.until > now)) return clarify()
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
  if (!hasTime) return redirect()
  if (s.step === 'address') return clarify('address')
  const prev = s.partial?.until > now ? s.partial : {}
  if (correction && s.plan?.tool === 'reattempt' && s.plan.until > now) {
    timing.date ||= s.plan.body.date
    timing.slot = correction
  }
  const date = choice.date || prev.date,
    slot = choice.slot || prev.slot
  clear(s)
  if (!date || !slot) {
    s.partial = { date, slot, until: now + 180000 }
    return say(s, date ? 'askSlot' : 'askDay')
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
