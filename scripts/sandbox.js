// One disposable challenge tenant. No existing key, waybill or operator access is used.
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { carrier } from '../carrier.js'
import { adapter } from '../eval-local.js'
import { evalHooks } from '../eval-hooks.js'
import { windows, day } from '../language.js'

const hosted = process.argv[2] === '--hosted'
const full = hosted || process.argv[2] === '--all-local'
const host = 'https://dellivery-ndr-recovery-uw3a.onrender.com'
const base = (hosted ? host : 'https://qa.invalid') + '/api/eval/conversations'
let step = 'arguments'
function requireOK(r) {
  if (!r.ok) throw Object.assign(Error('HTTP failure'), { status: r.status })
}
async function run() {
  assert.ok(process.argv.length === 2 || (full && process.argv.length === 3))
  if (hosted) {
    step = 'preview health'
    const health = await fetch(host + '/api/health', {
      signal: AbortSignal.timeout(90000), redirect: 'error',
    })
    requireOK(health)
    assert.equal((await health.json()).ok, true)
  }
  // Tenant creation has no documented reconciliation API. Never retry it blindly.
  step = 'create sandbox tenant'
  const r = await fetch('https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'dellivery-qa-' + crypto.randomUUID().slice(0, 8) }),
    redirect: 'error', signal: AbortSignal.timeout(30000),
  })
  requireOK(r)
  const { api_key: token } = await r.json()
  assert.ok(typeof token === 'string' && token.length)
  const db = new DatabaseSync(':memory:')
  try {
    const env = { DB: adapter(db), EVAL_SECRET: crypto.randomUUID(), ENABLE_EVAL: '1' }
    step = 'find open test events'
    const api = await carrier({ token }, env.DB)
    const events = new Map()
    const reasons = ['CUSTOMER_NOT_REACHABLE']
    if (full) reasons.push('ADDRESS_ISSUE', 'FUTURE_DELIVERY_REQUESTED', 'COD_NOT_READY', 'CUSTOMER_REFUSED')
    for await (const page of api.pages('status=open')) {
      for (const event of page) {
        if (event.awb && event.ndr_id && reasons.includes(event.reason_code))
          events.set(event.reason_code, event)
      }
      if (events.size === reasons.length) break
    }
    assert.equal(new Set([...events.values()].map(x => x.awb)).size, reasons.length)

    async function post(path, body) {
      for (let i = 0; ; i++) {
        const req = new Request(base + path, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(105000),
        })
        const result = hosted ? await fetch(req) : await evalHooks(req, env)
        if (result.status === 503 && i < 2) {
          await sleep(1000 * 2 ** i)
          continue
        }
        requireOK(result)
        const data = await result.json()
        assert.ok(Array.isArray(data.messages) && data.messages.every(m => typeof m.text === 'string' && m.text))
        return data
      }
    }
    async function begin(reason) {
      const { awb, ndr_id: ndr } = events.get(reason)
      const io = await carrier({ token, awb, ndr }, env.DB)
      const { conversation_id: id, messages } = await post('', { awb, tms_api_key: token })
      assert.match(id, /^[a-f0-9-]{36}$/)
      assert.ok(messages.length)
      async function send(text) {
        const m = (await post('/' + id + '/messages', { text })).messages
        return m.map(x => x.text).join(' ')
      }
      return { send, read: io.read }
    }

    step = 'open re-attempt chat'
    const retry = await begin('CUSTOMER_NOT_REACHABLE')
    step = 'ambiguous Tamil correction'
    const clarification = await retry.send('நாளை காலை வேண்டாம், நாளை மாலை கொண்டு வாருங்கள்.')
    assert.match(clarification, /[\u0b80-\u0bff]/u)
    await retry.send('ஆம்')
    const before = await retry.read()
    assert.ok(!before.next_attempt)
    step = 'review new evening window'
    const now = Date.now()
    const w = windows(now).find(x => x.date !== day(now) && x.slot === 'evening')
    const proposed = await retry.send(w.date + ' shaam')
    assert.ok(proposed.includes(w.date) && proposed.includes('shaam'))
    step = 'confirm and repeat'
    assert.ok(await retry.send('Haan'))
    assert.equal(await retry.send('Haan'), '')
    step = 'verify single scheduled window in TMS'
    const final = await retry.read()
    assert.equal(final.next_attempt?.slot, w.slot)
    assert.equal(final.next_attempt?.date, w.date)
    assert.ok(Array.isArray(before.timeline) && final.timeline.length === before.timeline.length + 1)
    console.log('PASS • No ambiguous booking. One timeline entry after two confirmations. Date and slot match.')
    if (!full) return

    // Count carrier-side changes as well as checking final field values. A
    // repeated confirmation may elicit a new prompt but must not repeat a write.
    async function once(chat, text) {
      const baseline = (await chat.read()).timeline.length
      const first = await chat.send(text)
      await chat.send(text)
      const after = await chat.read()
      assert.equal(after.timeline.length, baseline + 1)
      return { first, after }
    }

    step = 'open address chat'
    const address = await begin('ADDRESS_ISSUE')
    step = 'correct invalid PIN and review address'
    // This test PIN is part of the serviceable Chennai pilot area.
    const line1 = '17 Test Street', landmark = 'Demo Park', city = 'Chennai', pincode = '600046'
    assert.match(await address.send('My address: ' + [line1, 'near ' + landmark, city, '12345'].join(', ')), /PIN/)
    step = 'verify serviceability of test PIN'
    const updated = await address.send(pincode)
    assert.ok([line1, landmark, city, pincode].every(x => updated.includes(x)))
    step = 'verify corrected address in TMS'
    const change = await once(address, 'Yes, correct')
    assert.ok(change.first)
    const result = change.after.address
    assert.deepEqual([result.line1, result.landmark, result.city, String(result.pincode)], [line1, landmark, city, pincode])
    console.log('PASS • Invalid PIN rejected. Confirmed address, landmark, city and PIN match.')

    // The evaluation handler and these verification reads share a 30 req/min sandbox quota.
    // Leave a full window between the two groups, including room for transient retries.
    console.log('Waiting one rate-limit window before checking the remaining outcomes.')
    await sleep(61000)

    step = 'check STOP'
    const stop = await begin('FUTURE_DELIVERY_REQUESTED')
    const optOut = await once(stop, 'STOP')
    assert.equal(optOut.first, '')
    assert.equal(await stop.send('tomorrow morning'), '')
    assert.equal(optOut.after.opted_out, true)
    console.log('PASS • STOP is reflected in the TMS and further replies are silent.')

    step = 'check prepaid request'
    const pay = await begin('COD_NOT_READY')
    assert.match(await pay.send('मुझे प्रीपेड करना है'), /प्रीपेड/)
    const prepaid = await once(pay, 'हाँ, सही है')
    assert.match(prepaid.first, /भुगतान लिंक/)
    assert.equal(prepaid.after.payment_mode, 'PREPAID_PENDING')
    console.log('PASS • Prepaid link request verified. No payment collected.')

    step = 'check return'
    const refusal = await begin('CUSTOMER_REFUSED')
    assert.match(await refusal.send('I want to return this parcel'), /return/i)
    const returned = await once(refusal, 'Yes, correct')
    assert.ok(returned.first)
    assert.equal(returned.after.status, 'RTO_CONFIRMED')
    console.log('PASS • Explicit return verified. Five independent cases checked for duplicate writes.')
  } finally {
    db.close()
  }
}

run().catch(e => {
  // Never print a response, exception message, request body, credential or waybill.
  console.error('Sandbox smoke incomplete at ' + step + '. ' + (e.cause?.code || e.status || e.name))
  process.exitCode = 1
})
