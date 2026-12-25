import { DatabaseSync } from 'node:sqlite'
import { adapter } from '../eval-local.js'
import { evalHooks } from '../eval-hooks.js'
import assert from 'node:assert/strict'
const db = new DatabaseSync(':memory:')
const env = { ENABLE_EVAL: '1', EVAL_SECRET: crypto.randomUUID(), DB: adapter(db) }
const root = 'https://test.invalid/api/eval/conversations'
const request = (path, body) => new Request(root + path, { method: 'POST', body: JSON.stringify(body) })
assert.equal((await evalHooks(request('', {}), {})).status, 404)
let writes = 0
const current = { awb: 'test', status: 'NDR' }
global.fetch = async (url, opts) => {
  if (url.includes('ndr?'))
    return Response.json({
      data: [
        {
          awb: 'test',
          ndr_id: 'n1',
          customer: { preferred_language: 'ta' },
          reason_code: 'COD_NOT_READY',
        },
      ],
    })
  if (opts.method === 'POST') {
    assert(opts.headers['Idempotency-Key'])
    writes++
    current.payment_mode = 'PREPAID_PENDING'
    throw Error('Lost response')
  }
  return Response.json({ payment_mode: 'COD', ...current })
}
const post = async (path, body) => {
  const r = await evalHooks(request(path, body), env)
  assert.equal(r.status, 200)
  return r.json()
}
const start = await post('', { awb: 'test', tms_api_key: 'test-key' })
assert.match(start.messages[0].text, /பார்சலை/)
const path = '/' + start.conversation_id + '/messages'
assert.equal((await evalHooks(request(path, { text: 'yes', awb: 'other' }), env)).status, 400)
assert.match((await post(path, { text: 'ஆம்' })).messages[0].text, /கட்டண/)
assert.equal(writes, 1)
assert(!db.prepare('SELECT payload FROM eval_chat').get().payload.includes('test-key'))
console.log('Exact schema, language, encrypted state and lost response passed')
