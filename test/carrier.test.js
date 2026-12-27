import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { adapter } from '../eval-local.js'
import { carrier } from '../carrier.js'

test('429 respects delay, date and zero, and defaults safely if the header is missing', async t => {
  const realClock = Date.now
  const start = Date.parse('2026-12-22T07:00:00Z')
  const db = new DatabaseSync(':memory:')
  t.after(() => {
    Date.now = realClock
    db.close()
  })
  for (const [header, delay] of [
    ['3', 3000],
    [new Date(start + 90000).toUTCString(), 90000],
    ['0', 0],
    [null, 60000],
  ]) {
    let now = start, requests = 0
    Date.now = () => now
    const io = await carrier({ token: 'test-' + delay, awb: 'synthetic' }, adapter(db), async () => {
      if (++requests === 1)
        return new Response('', { status: 429, headers: header ? { 'Retry-After': header } : {} })
      return Response.json({ awb: 'synthetic' })
    }, async ms => { now += Math.ceil(ms) })
    await io.read()
    assert.equal(requests, 2)
    assert.ok(now >= start + delay && now < start + delay + 500)
  }
})
