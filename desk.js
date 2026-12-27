import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { adapter } from './eval-local.js'
import { carrier } from './carrier.js'
import { open, turn, trace, add, silence, matches } from './flow.js'
import { say } from './copy.js'
import { windows, stop, langs } from './language.js'
import { checkDraft, voiceRecord } from './voice.js'

const digest = (x) => createHash('sha256').update(x).digest()
const denied = () => {
  throw Object.assign(Error('Unavailable'), { status: 409 })
}
const time = () => Date.now()
export function vault(db, secret) {
  const key = digest(secret)
  db.exec(
    'CREATE TABLE IF NOT EXISTS cases (id TEXT PRIMARY KEY, data BLOB, expires INTEGER); CREATE TABLE IF NOT EXISTS suppression(id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS retired(id TEXT PRIMARY KEY)',
  )
  function save(s) {
    if (s.demo) return
    const iv = randomBytes(12)
    const aes = createCipheriv('aes-256-gcm', key, iv)
    aes.setAAD(Buffer.from(s.id))
    const bytes = Buffer.concat([
      iv,
      aes.update(JSON.stringify(s), 'utf8'),
      aes.final(),
      aes.getAuthTag(),
    ])
    db.prepare('INSERT OR REPLACE INTO cases VALUES(?,?,?)').run(s.id, bytes, s.expires)
  }
  function load() {
    return db
      .prepare('SELECT id,data FROM cases')
      .all()
      .map(({ id, data }) => {
        const aes = createDecipheriv('aes-256-gcm', key, data.slice(0, 12))
        aes.setAAD(Buffer.from(id))
        aes.setAuthTag(data.slice(-16))
        return JSON.parse(Buffer.concat([aes.update(data.slice(12, -16)), aes.final()]).toString())
      })
  }
  return {
    save,
    load,
    remove(s) {
      if (s.demo) return
      db.prepare('INSERT OR IGNORE INTO retired VALUES(?)').run(digest(s.id+'|'+s.ndr).toString('hex'))
      db.prepare('DELETE FROM cases WHERE id=?').run(s.id)
    },
    retired: (id, ndr) => !!db.prepare('SELECT 1 FROM retired WHERE id=?').get(digest(id+'|'+ndr).toString('hex')),
    suppressed: (id) => !!db.prepare('SELECT 1 FROM suppression WHERE id=?').get(id),
    suppress: (id) => db.prepare('INSERT OR IGNORE INTO suppression VALUES(?)').run(id),
  }
}
export function metrics(rows, cost) {
  const rescued = rows.filter((s) => s.delivered && s.booking).length
  const times = rows
    .filter((s) => s.resolved)
    .map((s) => Math.max(0, s.resolved - s.attempt))
    .sort((a, b) => a - b)
  const half = Math.floor(times.length / 2)
  return {
    total: rows.length,
    contacted: rows.filter((s) => s.contacted).length,
    resolved: times.length,
    median: times.length ? (times[half] + times[(times.length - 1) >> 1]) / 120000 : null,
    rescued,
    rescueRate: rows.length ? (100 * rescued) / rows.length : null,
    perRescue: rescued && Number.isFinite(cost) && cost >= 0 ? cost / rescued : null,
  }
}
const eventTypes = [
  'CUSTOMER_NOT_REACHABLE',
  'ADDRESS_ISSUE',
  'FUTURE_DELIVERY_REQUESTED',
  'CUSTOMER_REFUSED',
  'COD_NOT_READY',
]
export function desk(db, env, ml, request = fetch) {
  const store = vault(db, env.STATE_SECRET || randomUUID())
  const cases = new Map(store.load().map((s) => [s.id, s])),
    tickets = new Map(),
    active = new Set()
  const real = Boolean(env.PILOT_TOKEN)
  const tenant = digest(env.PILOT_TOKEN || 'local').toString('hex')
  const DB = adapter(db),
    save = store.save
  const ttl = Number(env.RETENTION_HOURS || 24) * 3600000
  const reminder = Number(env.REMINDER_MINUTES || 30),
    handoff = Number(env.HANDOFF_MINUTES || 90)
  if (!(ttl >= 3600000 && ttl <= 30 * 86400000 && reminder > 0 && handoff > reminder)) denied()
  for (const s of cases.values())
    if (s.tenant !== tenant) throw Error('Choose a separate state file for each tenant')
  let synced = null,
    polling = false,
    problem = false
  function issue(s, verified = false) {
    if (!s || (!s.demo && !verified) || s.stopped || s.phase === 'queued' || s.expires <= time())
      denied()
    const token = randomBytes(32).toString('hex')
    tickets.set(token, { id: s.id, expires: time() + 900000 })
    return token
  }
  function session(token) {
    const entry = tickets.get(token),
      s = cases.get(entry?.id)
    if (!s || entry.expires <= time() || s.expires <= time()) denied()
    return s
  }
  function release(token) {
    const s = session(token)
    tickets.delete(token)
    s.epoch++
    s.version++
    delete s.plan
    delete s.partial
    delete s.draft
    if (s.demo) cases.delete(s.id)
    else save(s)
  }
  function ingest(e, demo = false) {
    if (!e.awb || !e.ndr_id || !eventTypes.includes(e.reason_code)) return
    const id = digest(tenant + '|' + e.awb)
      .toString('hex')
      .slice(0, 24)
    if (store.suppressed(id) || store.retired(id, e.ndr_id) || e.opted_out) return
    const old = cases.get(id)
    if (
      old &&
      (old.ndr === e.ndr_id ||
        old.stopped ||
        old.attempt >= Date.parse(e.attempted_at) ||
        active.has(id))
    )
      return
    if (old) for (const [key, v] of tickets) if (v.id === id) tickets.delete(key)
    const now = time()
    const s = {
      id,
      tenant,
      awb: e.awb,
      ndr: e.ndr_id,
      brand: e.brand,
      reason: e.reason_code,
      lang: e.customer?.preferred_language || 'en',
      city: e.address?.city,
      attempt: real && !demo ? Date.parse(e.attempted_at) || now : now,
      expires: now + ttl,
      phase: 'queued',
      demo,
      created: now,
      payment: e.payment_mode,
      messages: [],
      events: old?.events || [],
      records: [],
      turnIds: [],
      epoch: 0,
      version: 0,
      sim: { awb: e.awb, status: 'NDR', payment_mode: e.payment_mode },
    }
    cases.set(id, s)
    if (real && !demo) trace(s, 'New NDR awaiting carrier check')
    else add(s, 'agent', open(s, e, s.sim))
    save(s)
    return s
  }
  function simulate(s) {
    return {
      read: async () => s.sim,
      pin: async (code) => /^[1-8]\d{5}$/.test(code) && code !== '111111',
      write: async ({ tool, body }) => {
        const x = s.sim
        if (tool === 'opt-out') x.opted_out = true
        if (tool === 'address') x.address = body
        if (tool === 'payment-mode') x.payment_mode = 'PREPAID_PENDING'
        if (tool === 'rto') x.status = 'RTO_CONFIRMED'
        if (tool === 'reattempt') {
          x.status = 'REATTEMPT_SCHEDULED'
          x.next_attempt = body
        }
        return x
      },
    }
  }
  const ioFor = (s) =>
    real && !s.demo ? carrier({ ...s, token: env.PILOT_TOKEN }, DB, request) : simulate(s)
  const eligible = (s) => !s.stopped && !s.delivered && s.phase === 'open'
  async function inspect(s, io) {
    if (!real || s.demo) return true
    const current = await io.read()
    if (s.stopped) return false
    if (s.inflight && matches(s.inflight, current) && s.inflight.tool !== 'opt-out') {
      const p = s.inflight
      s.resolved = time()
      s.outcome = p.tool
      if (p.tool === 'reattempt') s.booking = { date: p.body.date, slot: p.body.slot }
      if (p.tool === 'address' || p.tool === 'payment-mode') s.step = 'slot'
      trace(s, 'Recovered carrier receipt • ' + p.tool)
      delete s.inflight
      delete s.plan
      s.version++
    }
    if (current.opted_out) {
      s.phase = 'stopped'
      s.stopped = true
      store.suppress(s.id)
      trace(s, 'Carrier opt-out observed')
    } else if (current.status !== 'NDR' || current.next_attempt) {
      if (current.status === 'DELIVERED' && !s.delivered) {
        s.delivered = true
        trace(s, 'Carrier delivery verified')
      }
      if (s.phase !== 'closed') trace(s, 'Closed by carrier')
      s.phase = 'closed'
    }
    if (s.phase === 'queued') {
      const e = {
        reason_code: s.reason,
        brand: s.brand,
        customer: { preferred_language: s.lang },
        ndr_id: s.ndr,
        address: { city: s.city },
      }
      add(s, 'agent', open(s, e, current))
    }
    save(s)
    return eligible(s)
  }
  async function poll() {
    if (!real || polling) return
    polling = true
    try {
      const client = await carrier({ token: env.PILOT_TOKEN }, DB, request)
      for await (const page of client.pages('status=open')) for (const e of page) ingest(e)
      for await (const page of client.pages('status=closed'))
        for (const e of page) {
          const id = digest(tenant + '|' + e.awb)
            .toString('hex')
            .slice(0, 24)
          const s = cases.get(id)
          if (
            s &&
            s.ndr === e.ndr_id &&
            !s.delivered &&
            !s.stopped &&
            !active.has(id) &&
            (s.checkedStatus !== (e.status || 'closed') || s.inflight || (s.booking && time() - (s.checkedAt || 0) >= 900000))
          ) {
            await inspect(s, await ioFor(s))
            s.checkedStatus = e.status || 'closed'
            s.checkedAt = time()
          }
        }
      synced = time()
      problem = false
    } catch {
      problem = true
    } finally {
      polling = false
    }
  }
  let ticking = false
  async function tick() {
    if (ticking) return
    ticking = true
    try {
      for (const [key, entry] of tickets) if (entry.expires <= time()) tickets.delete(key)
      const queue = [...cases.values()].sort(
        (a, b) => Number(!!b.stopPending) - Number(!!a.stopPending) || b.attempt - a.attempt,
      )
      for (const s of queue) {
        if (active.has(s.id)) continue
        if (s.expires <= time() && !s.stopPending) {
          store.remove(s)
          cases.delete(s.id)
          continue
        }
        if (s.demo) continue
        if (s.inflight && !s.stopPending && s.phase !== 'closed' && !s.stopped) {
          active.add(s.id)
          try {
            await inspect(s, await ioFor(s))
            if (s.inflight && s.phase === 'open') {
              s.phase = 'review'
              trace(s, 'Uncertain write under review')
              save(s)
            }
          } catch {
            problem = true
          } finally {
            active.delete(s.id)
          }
          continue
        }
        if (
          !s.stopPending &&
          s.phase !== 'queued' &&
          (!eligible(s) ||
            s.contacted ||
            s.resolved ||
            time() - s.created < (s.reminded ? handoff : reminder) * 60000)
        )
          continue
        active.add(s.id)
        try {
          const io = await ioFor(s)
          if (s.stopPending) await turn(s, 'STOP', io)
          else if (await inspect(s, io)) silence(s, time(), reminder, handoff)
          save(s)
        } catch {
          problem = true
        } finally {
          active.delete(s.id)
        }
      }
    } finally {
      ticking = false
    }
  }
  function demo(lang) {
    if (!langs.includes(lang) || cases.size > 5000) denied()
    const s = ingest(
      {
        awb: randomUUID(),
        ndr_id: randomUUID(),
        reason_code: eventTypes[0],
        customer: { preferred_language: lang },
        brand: 'Practice',
        payment_mode: 'COD',
      },
      true,
    )
    s.expires = time() + 900000
    return issue(s)
  }
  function view(s, ops = false) {
    return {
      version: s.version,
      phase: s.phase,
      lang: s.lang,
      messages: s.messages,
      stopped: s.stopped,
      ringing: s.ringing && eligible(s),
      windows: eligible(s) && s.step === 'slot' ? windows(time()) : [],
      demo: s.demo,
      proposal: s.plan?.tool || null,
      needsAddress: s.step === 'address',
      outcome: s.outcome,
      ...(ops
        ? {
            id: s.id,
            reference: s.awb,
            brand: s.brand,
            reason: s.reason,
            events: s.events,
            delivered: s.delivered,
            booking: s.booking,
            pending: Boolean(s.inflight),
          }
        : {}),
    }
  }
  function index() {
    const rows = [...cases.values()].filter((s) => !s.demo)
    return {
      metrics: metrics(rows, env.COHORT_COST_INR ? Number(env.COHORT_COST_INR) : undefined),
      real,
      synced,
      problem,
      polling,
      rows: rows
        .map((s) => ({
          id: s.id,
          ref: s.awb,
          lang: s.lang,
          brand: s.brand,
          phase: s.phase,
          reason: s.reason,
          outcome: s.outcome,
          last: s.events.at(-1)?.at || s.created,
        }))
        .sort((a, b) => b.last - a.last),
    }
  }
  async function message(s, body, opts = {}) {
    const { id, text, version } = body
    const unintelligible = opts.audio && opts.uncertain && text === ''
    if (!/^[\da-f-]{36}$/.test(id) || typeof text !== 'string' || (!unintelligible && !text.trim()) || text.length > 1000)
      denied()
    if (s.stopped || (s.turnIds.includes(id) && !stop(text))) return
    if (s.messages.length > 500 && !stop(text)) denied()
    const stopping = stop(text)
    if (stopping) {
      s.epoch++
      s.version++
      s.ringing = false
      s.stopped = true
      s.phase = 'stopped'
      s.stopPending = true
      delete s.plan
      if (!s.demo) store.suppress(s.id)
      save(s)
    } else if (active.has(s.id) || version !== s.version || s.phase === 'queued' || s.phase === 'closed')
      denied()
    const epoch = s.epoch
    const current = () =>
      epoch === s.epoch &&
      !s.stopped &&
      cases.get(s.id) === s &&
      (!opts.active || opts.active()) &&
      s.expires > time()
    if (!stopping) active.add(s.id)
    try {
      const io = await ioFor(s)
      if (stopping) {
        try {
          await turn(s, text, io)
        } catch {
          trace(s, 'Opt-out sync pending')
        }
        save(s)
        return
      }
      if (eligible(s) && !(await inspect(s, io))) return
      if (!current()) return
      s.contacted ??= time()
      s.ringing = false
      s.turnIds.push(id)
      s.version++
      add(s, 'customer', text)
      if (s.phase !== 'open') {
        save(s)
        return
      }
      const record = voiceRecord(id, text, opts, s)
      const draft = structuredClone(s)
      io.active = current
      io.save = () => {
        if (current()) {
          s.inflight = draft.inflight
          save(s)
        }
      }
      if (opts.voice) io.check = (t, p, line) => checkDraft(ml, draft, record, t, p, line)
      let reply
      try {
        reply = await turn(draft, text, io, opts)
      } catch {
        draft.phase = 'review'
        delete draft.plan
        trace(draft, 'Carrier check required')
        reply = say(draft, 'verify')
      }
      if (!current()) return
      if (draft.stopped && !s.demo) store.suppress(s.id)
      add(draft, 'agent', reply)
      Object.assign(record, {
        final: reply,
        preferred: draft.lang,
        workflow: draft.phase,
        intent: draft.verified || null,
      })
      if (opts.voice) draft.records.push(record)
      for (const key of Object.keys(s)) if (!Object.hasOwn(draft, key)) delete s[key]
      Object.assign(s, draft)
      save(s)
    } finally {
      if (!stopping) active.delete(s.id)
    }
  }
  async function operator(s, b) {
    if (!s || s.demo) denied()
    if (b.action === 'verify' && b.verified === true) {
      if (real) await inspect(s, await ioFor(s))
      if (s.phase === 'closed' || s.stopped) denied()
      trace(s, 'Identity checked by operator')
      save(s)
      return { token: issue(s, true) }
    }
    if (b.action === 'check' && real) {
      await inspect(s, await ioFor(s))
      return view(s, true)
    }
    if (!real && b.action === 'deliver' && s.booking && !s.delivered) {
      s.delivered = true
      trace(s, 'Simulated delivery')
    } else if (s.stopped || s.phase === 'closed' || s.phase === 'queued') denied()
    else if (b.action === 'takeover' || b.action === 'resume') {
      if (s.inflight && b.action === 'resume') denied()
      s.epoch++
      s.ringing = false
      delete s.plan
      delete s.partial
      delete s.draft
      s.phase = b.action === 'resume' ? 'open' : 'human'
      trace(s, s.phase === 'human' ? 'Operator took over' : 'Automation resumed')
    } else if (b.action === 'reply' && s.phase === 'human') {
      if (real) await inspect(s, await ioFor(s))
      if (s.phase !== 'human' || !['manual', 'address', 'slot', 'remind', 'help'].includes(b.template))
        denied()
      add(s, 'ops', say(s, b.template))
    } else denied()
    s.version++
    save(s)
    return view(s, true)
  }
  if (!real && !cases.size) {
    const events = env.PACK_PATH
      ? readFileSync(env.PACK_PATH, 'utf8').trim().split(/\r?\n/).map(JSON.parse)
      : Array.from({ length: 15 }, (_, i) => ({
          awb: 'DEMO-' + (4100 + i),
          ndr_id: 'N-' + i,
          brand: ['boAt', 'Plum', 'Snitch', 'Mamaearth', 'Bewakoof'][i % 5],
          reason_code: eventTypes[i % 5],
          customer: { preferred_language: langs[i % 4] },
          payment_mode: 'COD',
          address: { city: 'Pune' },
        }))
    for (const e of events) ingest(e)
  }
  return {
    demo,
    session,
    release,
    view,
    index,
    ingest,
    operator,
    message,
    tick,
    poll,
    save,
    get: (id) => {
      const s = cases.get(id)
      if (!s || s.demo) denied()
      return s
    },
    interrupt: (s) => {
      s.epoch++
      s.version++
      s.ringing = false
      delete s.plan
      delete s.partial
      trace(s, 'Browser call ended')
      save(s)
    },
  }
}
