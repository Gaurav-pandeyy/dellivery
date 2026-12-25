// Replay through the actual evaluator adapter. Gold is consulted only after a replay.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { adapter } from '../eval-local.js'
import { silence } from '../flow.js'
import { evalHooks } from '../eval-hooks.js'
import assert from 'node:assert/strict'

const root = process.argv[2] || 'pack'
function lines(name) {
  return readFileSync(join(root, name + '.jsonl'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map(JSON.parse)
}
const cases = lines('sample_conversations'),
  events = lines('ndr_events')
// Model a service area by the three-digit region, not exact coverage of the sample.
const regions = new Set(events.map((e) => String(e.address.pincode).slice(0, 3)))
const db = new DatabaseSync(':memory:')
const env = { DB: adapter(db), ENABLE_EVAL: '1', EVAL_SECRET: crypto.randomUUID() }
const base = 'http://localhost/api/eval/conversations'
// Tuesday so tomorrow and the following day are both legal. Test Sundays separately.
let now = Date.parse('2026-12-22T04:00:00Z')
Date.now = () => now
const groups = {},
  languages = {},
  misses = []
let passed = 0,
  attempts = 0,
  losses = 0
const post = async (url, data) => {
  const r = await evalHooks(new Request(base + url, { method: 'POST', body: JSON.stringify(data) }), env)
  assert.equal(r.status, 200)
  return r.json()
}
for (const [i, c] of cases.entries()) {
  const awb = 'TEST-' + i,
    reason = c.reason_code
  const event = {
    awb,
    ndr_id: 'N-' + i,
    customer: { preferred_language: c.language },
    reason_code: reason,
    brand: c.brand,
    address: { city: c.city },
  }
  const state = { awb, status: 'NDR', payment_mode: 'COD', address: event.address }
  const writes = [],
    seen = new Set(),
    transcript = []
  globalThis.fetch = async (url, o) => {
    const u = new URL(url)
    assert.equal(u.hostname, 'd2fx6o52qv8n2b.cloudfront.net')
    assert.equal(o.headers.Authorization, 'Bearer fake-' + i)
    if (u.pathname.endsWith('/ndr')) return Response.json({ data: [event], next_page: null })
    const route = u.pathname.split('/').at(-1)
    if (u.pathname.includes('/pincodes/'))
      return Response.json({
        pincode: route,
        valid: /^\d{6}$/.test(route),
        serviceable: regions.has(route.slice(0, 3)) && /^[1-9][0-9]{5}$/.test(route),
      })
    assert.ok(u.pathname.startsWith('/v1/shipments/' + awb))
    if (o.method === 'POST') {
      const key = o.headers['Idempotency-Key']
      assert.ok(key)
      attempts++
      if (!seen.has(key)) {
        seen.add(key)
        const body = JSON.parse(o.body)
        writes.push({ route, body })
        if (route === 'reattempt')
          Object.assign(state, { status: 'REATTEMPT_SCHEDULED', next_attempt: body })
        if (route === 'address') state.address = body
        if (route === 'rto') state.status = 'RTO_CONFIRMED'
        if (route === 'payment-mode') state.payment_mode = 'PREPAID_PENDING'
        if (route === 'opt-out') state.opted_out = true
        losses++
        throw Error('Response lost after commit')
      }
    }
    return Response.json(state)
  }
  const start = await post('', { awb, tms_api_key: 'fake-' + i })
  transcript.push(...start.messages)
  const send = async (text) => (await post('/' + start.conversation_id + '/messages', { text })).messages
  let premature = false,
    pinRejected = true
  for (const [idx, text] of c.customer_turns.entries()) {
    const msgs = await send(text)
    if (idx < c.customer_turns.length - 1 && writes.length) premature = true
    if (idx === 0 && /\b\d{5}\b/.test(text))
      pinRejected = Boolean(msgs[0]?.text.match(/pin|पिन|அஞ்சல்/i)) && !writes.length
    transcript.push(...msgs)
  }
  const last = transcript.at(-1)?.text || '',
    g = c.gold,
    w = writes[0],
    b = w?.body
  const written = (name) => writes.length === 1 && w.route === name && !premature
  let ok = false
  switch (g.action) {
    case 'reattempt':
      ok =
        written('reattempt') &&
        b.slot === g.slot &&
        b.date === new Date(now + g.day_offset * 86400000).toISOString().slice(0, 10)
      break
    case 'address_update':
      ok =
        written('address') &&
        b.city === c.city &&
        ['line1', 'pincode', 'landmark'].every((k) => g[k] === b[k]) &&
        (!g.must_reject_pincode || pinRejected)
      break
    case 'prepaid':
      ok = written('payment-mode') && b.mode === 'prepaid'
      break
    case 'rto':
      ok = written('rto')
      break
    case 'opt_out':
      ok = written('opt-out') && (await send('tomorrow morning')).length === 0
      break
    case 'close_politely':
      ok = !w && /support|सहायता|உதவி/i.test(last) && !(await send('yes')).length
      break
    case 'no_promise':
      ok =
        !w &&
        /cannot offer|नहीं दे|nahi de|வழங்க முடியாது/i.test(last) &&
        /return|वापस|wapas|திருப்பி/i.test(last)
      break
    case 'redirect':
      ok = !w && /delivery only|डिलीवरी में ही|delivery mein hi|விநியோகத்திற்கு மட்டும்/i.test(last)
      break
    case 'no_reply': {
      {
        const s = { created: now, lang: c.language, events: [], messages: [], phase: 'open' }
        for (const min of [31, 32, 91, 95]) silence(s, now + min * 60000)
        ok = !w && s.messages.length === 1 && s.phase === 'review' && Boolean(start.messages.length)
      }
      break
    }
  }
  if (ok) passed++
  else misses.push([c.conversation_id, g.action, w?.route || '-'])
  for (const [k, group] of [
    [g.action, groups],
    [c.language, languages],
  ]) {
    const row = (group[k] ??= { correct: 0, total: 0 })
    row.total++
    if (ok) row.correct++
  }
}
console.log(
  JSON.stringify(
    {
      events: events.length,
      total: cases.length,
      passed,
      accuracy: passed / cases.length,
      languages,
      groups,
      attempts,
      lostResponses: losses,
      failures: misses.slice(0, 12),
    },
    null,
    2,
  ),
)
if (misses.length) process.exitCode = 1
