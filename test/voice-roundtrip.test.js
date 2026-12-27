import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { create } from '../server.js'
import { day } from '../language.js'

test('mocked voice round trips through the HTTP demo', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ndr-voice-'))
  const calls = []
  let next
  const provider = async (url, options) => {
    calls.push(url)
    assert.match(url, /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/a{32}\/ai\/run\/@cf\/openai\/whisper-large-v3-turbo$/)
    assert.equal(options.redirect, 'error')
    const payload = JSON.parse(options.body)
    assert.equal(payload.task, 'transcribe')
    assert.equal(payload.language, undefined)
    assert.equal(Buffer.from(payload.audio, 'base64').toString('ascii', 0, 4), 'RIFF')
    assert.ok(next, 'unexpected provider invocation')
    const result = next
    next = null
    return Response.json({ result })
  }
  let app
  t.after(async () => {
    if (app?.listening) await new Promise((resolve) => app.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  })
  app = create({
    DB_FILE: join(dir, 'state.sqlite'),
    STATE_SECRET: 's'.repeat(32),
    CF_ACCOUNT_ID: 'a'.repeat(32),
    CF_API_TOKEN: 'fake',
    WHISPER_APPROVED: '1',
    CF_FREE_ONLY: '1',
    WHISPER_DAILY_UNITS: '10000',
    WHISPER_CALL_BOUND: '10',
  }, provider)
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
  const root = 'http://127.0.0.1:' + app.address().port
  const json = (path, body, token) => fetch(root + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(token && { 'x-session': token }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const demo = async (lang = 'en') => {
    const r = await json('/api/demo', { lang })
    assert.equal(r.status, 200)
    return (await r.json()).token
  }
  const view = async (token) => (await json('/api/customer', undefined, token)).json()
  const sound = Buffer.alloc(16000, 4)
  const audio = (token, version, consent = 'yes', bytes = sound) =>
    fetch(root + '/api/customer/audio', {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-session': token,
        'x-version': String(version),
        'x-turn': randomUUID(),
        'x-consent': consent,
      },
      body: bytes,
    })
  const speak = async (token, state, text, language, probability = 0.99) => {
    next = { text, transcription_info: { language, language_probability: probability } }
    const r = await audio(token, state.version)
    assert.equal(r.status, 200)
    return r.json()
  }

  const token = await demo()
  const initial = await view(token)
  assert.equal(initial.audio, true)
  assert.equal(initial.demo, true)
  assert.equal((await audio(token, initial.version, 'no')).status, 400)
  assert.equal((await audio('invalid', initial.version)).status, 409)
  assert.equal((await audio(token, initial.version + 1)).status, 409)
  assert.deepEqual(await (await audio(token, initial.version, 'yes', Buffer.alloc(16000))).json(), { silence: true })
  assert.equal(calls.length, 0)

  // A future offered date avoids Sunday and time-of-day boundaries.
  const date = initial.windows.find((w) => w.date !== day(Date.now())).date
  for (const fixture of [
    { lang: 'en', detected: 'en', text: date + ' evening', confirm: 'yes', reply: /scheduled|recorded|noted/i },
    { lang: 'hi', detected: 'hi', text: date + ' शाम', confirm: 'हाँ', reply: /तय|दर्ज|समय/ },
    { lang: 'hinglish', detected: 'hi', text: date + ' shaam', confirm: 'haan', reply: /schedule|record|note|tay/i },
    { lang: 'ta', detected: 'ta', text: date + ' மாலை', confirm: 'ஆம்', reply: /ஒதுக்கப்பட்டது|பதிவு/ },
  ]) {
    const session = await demo(fixture.lang)
    let state = await view(session)
    state = await speak(session, state, fixture.text, fixture.detected)
    assert.equal(state.proposal, 'reattempt', fixture.lang)
    assert.equal(state.phase, 'open')
    state = await speak(session, state, fixture.confirm, fixture.detected)
    assert.equal(state.phase, 'closed')
    assert.equal(state.outcome, 'reattempt')
    assert.match(state.messages.at(-1).text, fixture.reply)
    assert.equal((await json('/api/customer/end', {}, session)).status, 200)
    assert.equal((await json('/api/customer', undefined, session)).status, 409)
  }

  let state = await speak(token, initial, date + ' evening', 'en')
  assert.equal(state.proposal, 'reattempt')
  state = await speak(token, state, 'Please speak Tamil', 'en')
  assert.equal(state.lang, 'ta')
  assert.equal(state.proposal, 'reattempt')
  state = await speak(token, state, 'ஆம்', 'ta', 0.3)
  assert.equal(state.proposal, null)
  assert.equal(state.outcome, undefined)
  assert.match(state.messages.at(-1).text, /உதவி|தட்டச்சு/)
  state = await speak(token, state, 'ஆம்', 'ta')
  assert.equal(state.outcome, undefined)
  state = await speak(token, state, 'tomorrow morning or evening', 'en')
  assert.equal(state.proposal, null)
  state = await speak(token, state, 'STOP', 'en')
  assert.equal(state.phase, 'stopped')
  assert.equal(state.stopped, true)
  const count = calls.length
  assert.equal((await audio(token, state.version)).status, 409)
  assert.equal(calls.length, count)
})
