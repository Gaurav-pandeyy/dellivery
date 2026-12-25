import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { adapter } from '../eval-local.js'
import { evalHooks } from '../eval-hooks.js'
const db = new DatabaseSync(':memory:')
const env = { DB: adapter(db), ENABLE_EVAL: '1', EVAL_SECRET: crypto.randomUUID() }
const base = 'https://example.test/api/eval/conversations'
Date.now = () => Date.parse('2026-12-22T10:00:00Z')
const state = { awb: 'test-awb', status: 'NDR', next_attempt: null }
let writes = 0
global.fetch = async (url, opts) => {
  if (url.includes('/ndr?'))
    return Response.json({
      data: [
        {
          awb: state.awb,
          ndr_id: 'test-ndr',
          reason_code: 'CUSTOMER_NOT_REACHABLE',
          customer: { preferred_language: 'en' },
        },
      ],
    })
  if (opts.method === 'POST') {
    assert(url.endsWith('/reattempt'))
    const { date, slot } = JSON.parse(opts.body)
    state.status = 'REATTEMPT_SCHEDULED'
    state.next_attempt = { date, slot }
    writes++
    throw Error('Lost response')
  }
  return Response.json(state)
}
async function post(path, body) {
  const res = await evalHooks(
    new Request(base + path, { method: 'POST', body: JSON.stringify(body) }),
    env,
  )
  assert.equal(res.status, 200)
  return res.json()
}
const { conversation_id } = await post('', { awb: state.awb, tms_api_key: 'test-key' })
const send = (text) => post('/' + conversation_id + '/messages', { text })
assert.match((await send('Kal shaam delivery kar do')).messages[0].text, /2026-12-23 shaam/)
assert.equal(writes, 0)
const reply = await send('Haan')
assert.equal(state.status, 'REATTEMPT_SCHEDULED', reply.messages[0]?.text)
assert.deepEqual(state.next_attempt, { date: '2026-12-23', slot: 'evening' })
assert.deepEqual((await send('Haan')).messages, [])
assert.equal(writes, 1)
console.log('Confirmed exact Hinglish scenario with one write, lost response and repeated confirmation')
