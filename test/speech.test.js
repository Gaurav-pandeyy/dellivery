import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { create } from '../server.js'
import { currentSpeech, synthesize } from '../speech.js'

function checkWave(bytes) {
  const wav = Buffer.from(bytes)
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE')
  let pos = 12
  while (pos + 8 <= wav.length) {
    const size = wav.readUInt32LE(pos + 4)
    if (wav.toString('ascii', pos, pos + 4) === 'data') {
      assert.ok(size > 1000 && pos + 8 + size <= wav.length)
      let peak = 0
      for (let i = pos + 8; i + 1 < pos + 8 + size; i += 2)
        peak = Math.max(peak, Math.abs(wav.readInt16LE(i)))
      assert.ok(peak > 100, 'speech must contain audible samples')
      return
    }
    pos += 8 + size + (size % 2)
  }
  assert.fail('missing WAV data')
}

test('review speech renders current approved copy in four languages', async (t) => {
  const app = create({})
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => app.close(resolve)))
  const base = 'http://127.0.0.1:' + app.address().port
  const page = await fetch(base + '/review')
  const cookie = page.headers.get('set-cookie').split(';')[0]
  const get = (path, token) => fetch(base + '/review/api/' + path, {
    headers: { cookie, ...(token && { 'x-session': token }) },
  })
  const post = (path, body, token) => fetch(base + '/review/api/' + path, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', ...(token && { 'x-session': token }) },
    body: JSON.stringify(body),
  })
  const rows = (await (await get('ops')).json()).rows
  for (const lang of ['en', 'hi', 'hinglish', 'ta']) {
    const row = rows.find((r) => r.lang === lang)
    const { token } = await (await post('ops/' + row.id, { action: 'verify', verified: true })).json()
    const state = await (await get('customer', token)).json()
    assert.ok(state.speechText, lang)
    assert.equal((await post('customer/speech', { version: state.version })).status, 401)
    assert.equal((await post('customer/speech', { version: state.version + 1 }, token)).status, 409)
    assert.equal((await post('customer/speech', { version: state.version, text: 'arbitrary' }, token)).status, 400)
    const r = await post('customer/speech', { version: state.version }, token)
    assert.equal(r.status, 200, lang)
    assert.equal(r.headers.get('content-type'), 'audio/wav')
    checkWave(await r.arrayBuffer())
    const stopped = await (await post('customer/hangup', {}, token)).json()
    assert.ok(stopped.version > state.version)
    assert.equal((await post('customer/speech', { version: state.version }, token)).status, 409)
    await post('customer/end', {}, token)
    assert.equal((await post('customer/speech', { version: stopped.version }, token)).status, 409)
  }
})

test('speech eligibility excludes unsafe state and deduplicates renders', async () => {
  const s = { lang: 'en', phase: 'open', messages: [{ from: 'agent', text: 'Hello.' }] }
  assert.ok(currentSpeech(s))
  assert.equal(currentSpeech({ ...s, phase: 'human' }), '')
  assert.equal(currentSpeech({ ...s, phase: 'review' }), '')
  assert.equal(currentSpeech({ ...s, stopped: true }), '')
  assert.equal(currentSpeech({ ...s, plan: { tool: 'address' } }), '')
  assert.equal(currentSpeech({ ...s, messages: [{ from: 'agent', text: 'Private address 123 Main Street' }] }), '')
  assert.ok(currentSpeech({ ...s, phase: 'closed' }))
  const text = currentSpeech(s)
  const [a, b] = await Promise.all([synthesize('en', text), synthesize('en', text)])
  assert.strictEqual(a, b)
  checkWave(a)
})
