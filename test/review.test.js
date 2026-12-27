import test from 'node:test'
import assert from 'node:assert/strict'
import { create } from '../server.js'
import { randomUUID } from 'node:crypto'

test('review desks are synthetic, isolated, and support operator/customer flow', async (t) => {
  const app = create({})
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
  t.after(() => app.close())
  const base = `http://127.0.0.1:${app.address().port}`
  async function browser() {
    const page = await fetch(base + '/review')
    assert.equal(page.status, 200)
    const header = page.headers.get('set-cookie')
    assert.match(header, /HttpOnly/)
    assert.match(header, /SameSite=Strict/)
    const cookie = header.split(';')[0]
    const get = (path, headers = {}) => fetch(base + '/review/api/' + path, { headers: { cookie, ...headers } })
    const post = (path, body, headers = {}) => fetch(base + '/review/api/' + path, {
      method: 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
    })
    return { cookie, get, post }
  }
  const a = await browser(), b = await browser()
  const first = await (await a.get('ops')).json()
  const second = await (await b.get('ops')).json()
  assert.equal(first.real, false)
  assert.ok(first.rows.length)
  assert.deepEqual(first.rows.map((x) => x.ref).sort(), second.rows.map((x) => x.ref).sort())
  const selected = first.rows.find((row) => row.reason === 'CUSTOMER_NOT_REACHABLE')
  assert.ok(selected)
  const id = selected.id
  const opened = await (await a.post('ops/' + id, { action: 'verify', verified: true })).json()
  assert.ok(opened.token)
  const sessionHeader = { 'x-session': opened.token }
  assert.equal((await a.get('customer', sessionHeader)).status, 200)
  assert.equal((await b.get('customer', sessionHeader)).status, 409)
  const state = await (await a.get('customer', sessionHeader)).json()
  assert.ok(state.windows.length)
  const offered = state.windows[0]
  const sent = await a.post('customer/message', {
    id: randomUUID(), text: offered.date + ' ' + offered.slot, version: state.version,
  }, sessionHeader)
  assert.equal(sent.status, 200)
  const proposed = await sent.json()
  assert.equal(proposed.proposal, 'reattempt')
  const booked = await a.post('customer/message', {
    id: randomUUID(), text: 'yes', version: proposed.version,
  }, sessionHeader)
  assert.equal(booked.status, 200)
  await booked.json()
  assert.ok((await (await a.get('ops/' + id)).json()).booking)
  assert.ok((await (await a.get('ops/' + id)).json()).messages.some((m) => m.from === 'customer'))
  assert.ok(!(await (await b.get('ops/' + id)).json()).messages.some((m) => m.from === 'customer'))
  assert.equal((await a.get('eval/conversations')).status, 404)
  assert.equal((await a.post('customer/audio', {}, sessionHeader)).status, 404)
})
