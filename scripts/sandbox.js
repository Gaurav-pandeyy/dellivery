// Use only for a fresh challenge sandbox. No production key, shipment or customer data.
import { DatabaseSync } from 'node:sqlite'
import { carrier } from '../carrier.js'
import { adapter } from '../eval-local.js'
import { evalHooks } from '../eval-hooks.js'
import { windows, day } from '../language.js'
import assert from 'node:assert/strict'

async function run() {
  const r = await fetch('https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'dellivery-qa-' + crypto.randomUUID().slice(0, 8) }),
    redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  assert.ok(r.ok)
  const { api_key: token } = await r.json()
  assert.ok(token)
  const db = new DatabaseSync(':memory:')
  const env = { DB: adapter(db), EVAL_SECRET: crypto.randomUUID(), ENABLE_EVAL: '1' }
  const api = await carrier({ token }, env.DB)
  let event
  for await (const page of api.pages('status=open')) {
    event = page.find(x => x.reason_code === 'CUSTOMER_NOT_REACHABLE')
    if (event) break
  }
  assert.ok(event)
  const io = await carrier({ token, awb: event.awb, ndr: event.ndr_id }, env.DB)
  const base = 'https://qa.invalid/api/eval/conversations'
  const post = async (path, body) => {
    const result = await evalHooks(new Request(base + path, {method:'POST',body:JSON.stringify(body)}), env)
    assert.equal(result.status, 200)
    return result.json()
  }
  const { conversation_id } = await post('', {awb:event.awb,tms_api_key:token})
  const send = text => post('/'+conversation_id+'/messages', {text})
  const w = windows(Date.now()).find(x => x.date !== day(Date.now()) && x.slot === 'evening')
  await send('நாளை காலை வேண்டாம், நாளை மாலை கொண்டு வாருங்கள்.')
  await send('ஆம்')
  assert.ok(!(await io.read()).next_attempt)
  await send(w.date+' shaam')
  await send('Haan')
  await send('Haan')
  const final = await io.read()
  assert.equal(final.next_attempt?.slot, w.slot)
  assert.equal(final.next_attempt?.date, w.date)
  console.log('Fresh sandbox verified. Ambiguous correction produced no booking. Confirmed date and slot match.')
  db.close()
}
run().catch(e => {
  console.error('Sandbox smoke incomplete. '+(e.cause?.code||e.status||e.name))
  process.exitCode=1
})
