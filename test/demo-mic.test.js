import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { create } from '../server.js'
import { hasSpeech } from '../local-asr.js'

async function start(t, enabled = '1', env = {}) {
  const calls = []
  let next = null
  const localASR = {
    localReady: () => true,
    transcribeLocal: async (pcm, lang) => {
      calls.push(lang)
      if (!hasSpeech(pcm)) return null
      assert.ok(next, 'unexpected transcription')
      const result = next
      next = null
      return typeof result === 'function' ? result(pcm) : { text: result, detected: lang, uncertain: false }
    },
  }
  const app = create({ DEMO_MIC: enabled, ...env }, () => { throw Error('Network must not be used') }, localASR)
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => app.close(resolve)))
  const base = 'http://127.0.0.1:' + app.address().port
  const json = (path, body, headers = {}) => fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const audio = (path, token, version, opts = {}) => fetch(base + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/octet-stream', 'x-session': token,
      'x-version': String(version), 'x-turn': opts.id || randomUUID(),
      'x-consent': opts.consent ?? 'yes', ...(opts.cookie && { cookie: opts.cookie }),
    },
    body: opts.bytes || Buffer.alloc(16000, 4),
  })
  return { json, audio, calls, set: value => { next = value }, base }
}

test('local practice microphone validates and completes one conversation', async t => {
  const { json, audio, calls, set } = await start(t)
  const token = (await (await json('/api/demo', { lang: 'en' })).json()).token
  const headers = { 'x-session': token }
  let state = await (await json('/api/customer', undefined, headers)).json()
  assert.equal(state.audioProvider, 'local')
  assert.equal(state.practiceVoice, true)
  const send = opts => audio('/api/customer/audio', token, state.version, opts)
  assert.equal((await send({ consent: 'no' })).status, 400)
  assert.equal((await send({ id: 'invalid' })).status, 409)
  assert.equal((await audio('/api/customer/audio', token, state.version + 1)).status, 409)
  assert.equal((await send({ bytes: Buffer.alloc(6398) })).status, 400)
  assert.equal((await send({ bytes: Buffer.alloc(6401) })).status, 400)
  assert.equal((await send({ bytes: Buffer.alloc(384002) })).status, 413)
  assert.deepEqual(await (await send({ bytes: Buffer.alloc(16000) })).json(), { silence: true })
  assert.equal(calls.length, 1)
  const date = state.windows.find(w => w.date !== new Date(Date.now() + 19800000).toISOString().slice(0, 10)).date
  const turnId = randomUUID()
  const oldVersion = state.version
  set(date)
  let response = await send({ id: turnId })
  assert.equal(response.status, 200)
  state = await response.json()
  assert.equal(state.proposal, null)
  assert.equal((await audio('/api/customer/audio', token, oldVersion, { id: turnId })).status, 409)
  assert.equal((await send({ id: turnId })).status, 409)
  set('evening')
  state = await (await send()).json()
  assert.equal(state.proposal, 'reattempt')
  assert.equal((await json('/api/customer/speech', { version: oldVersion }, headers)).status, 409)
  const playback = await json('/api/customer/playback', { id: turnId, status: 'played' }, headers)
  assert.equal(playback.status, 200)
  set('yes')
  state = await (await send()).json()
  assert.equal(state.phase, 'closed')
  assert.equal(state.outcome, 'reattempt')
  const count = calls.length
  assert.equal((await send()).status, 409)
  assert.equal(calls.length, count)
  assert.equal((await json('/api/customer/end', {}, headers)).status, 200)
  assert.equal((await json('/api/customer', undefined, headers)).status, 409)
})

test('local practice microphone rejects interrupted turns and stops immediately', async t => {
  const { json, audio, set, calls } = await start(t)
  const token = (await (await json('/api/demo', { lang: 'en' })).json()).token
  const headers = { 'x-session': token }
  let state = await (await json('/api/customer', undefined, headers)).json()
  let entered, release
  const started = new Promise(resolve => { entered = resolve })
  const wait = new Promise(resolve => { release = resolve })
  set(async () => { entered(); await wait; return { text: 'tomorrow evening', detected: 'en' } })
  const pending = audio('/api/customer/audio', token, state.version)
  await started
  state = await (await json('/api/customer/hangup', {}, headers)).json()
  release()
  assert.equal((await pending).status, 409)
  set('STOP')
  state = await (await audio('/api/customer/audio', token, state.version)).json()
  assert.equal(state.stopped, true)
  const count = calls.length
  assert.equal((await audio('/api/customer/audio', token, state.version)).status, 409)
  assert.equal(calls.length, count)
})

test('review microphone respects the switch and stays off private operator sessions', async t => {
  for (const enabled of ['0', '1']) {
    const { json, audio, calls, base } = await start(t, enabled)
    const page = await fetch(base + '/review')
    const cookie = page.headers.get('set-cookie').split(';')[0]
    const review = { cookie }
    const rows = await (await json('/review/api/ops', undefined, review)).json()
    const id = rows.rows[0].id
    const opened = await (await json('/review/api/ops/' + id, { action: 'verify', verified: true }, review)).json()
    const headers = { cookie, 'x-session': opened.token }
    const state = await (await json('/review/api/customer', undefined, headers)).json()
    assert.equal(state.audio, enabled === '1')
    assert.equal(state.audioProvider, enabled === '1' ? 'local' : null)
    if (enabled === '0')
      assert.equal((await audio('/review/api/customer/audio', opened.token, state.version, { cookie })).status, 404)
    else {
      const response = await audio('/review/api/customer/audio', opened.token, state.version, { cookie, consent: 'no' })
      assert.equal(response.status, 400)
    }
    const privateRows = await (await json('/api/ops')).json()
    const privateId = privateRows.rows[0].id
    const privateSession = await (await json('/api/ops/' + privateId, { action: 'verify', verified: true })).json()
    const privateState = await (await json('/api/customer', undefined, { 'x-session': privateSession.token })).json()
    assert.equal(privateState.audio, false)
    assert.equal(privateState.audioProvider, null)
    assert.equal((await audio('/api/customer/audio', privateSession.token, privateState.version)).status, 409)
    assert.equal(calls.length, 0)
  }
})

test('health reports a valid Render commit without changing the response body', async t => {
  for (const value of ['a'.repeat(40), 'invalid']) {
    const { json } = await start(t, '0', { RENDER_GIT_COMMIT: value })
    const res = await json('/api/health')
    assert.equal(res.headers.get('x-release-commit'), value.length === 40 ? value : null)
    assert.deepEqual(await res.json(), { ok: true })
  }
})

test('unintelligible audio and low-confidence spoken yes invalidate old proposals', async t => {
  const { json, audio, set } = await start(t)
  for (const input of ['blank', 'low', 'browser']) {
    const token = (await (await json('/api/demo', { lang: 'en' })).json()).token
    const headers = { 'x-session': token }
    let state = await (await json('/api/customer', undefined, headers)).json()
    const message = (text, opts = {}) => json('/api/customer/message', {
      id: randomUUID(), version: state.version, text, ...opts,
    }, headers)
    assert.equal((await message('', { voice: true, uncertain: true })).status, 409)
    assert.equal((await message('yes', { uncertain: true })).status, 400)
    assert.equal((await message('yes', { voice: true, uncertain: false })).status, 400)
    const slot = state.windows.findLast(w => w.slot === 'evening')
    state = await (await message(slot.date + ' evening')).json()
    assert.equal(state.proposal, 'reattempt')
    if (input === 'browser') {
      state = await (await message('yes', { voice: true, uncertain: true })).json()
    } else {
      set(() => ({ text: input === 'blank' ? '' : 'yes', uncertain: true }))
      state = await (await audio('/api/customer/audio', token, state.version)).json()
    }
    assert.equal(state.proposal, null)
    assert.equal(state.phase, 'open')
    assert.match(state.speechText, /repeat the day/)
    state = await (await message('yes')).json()
    assert.equal(state.outcome, undefined)
    assert.equal(state.proposal, null)
  }
})

test('concurrent uploads and late silence are rejected, PCM wiped even on failure', async t => {
  const { json, audio, set } = await start(t)
  const token = (await (await json('/api/demo', { lang: 'en' })).json()).token
  const headers = { 'x-session': token }
  let state = await (await json('/api/customer', undefined, headers)).json()
  const send = () => audio('/api/customer/audio', token, state.version)
  const started = Promise.withResolvers(), finish = Promise.withResolvers()
  let captured
  set(pcm => { captured = pcm; started.resolve(); return finish.promise })
  const first = send()
  await started.promise
  try {
    assert.equal((await send()).status, 409)
    const response = await json('/api/customer/message', {
      id: randomUUID(), text: 'tomorrow morning', version: state.version,
    }, headers)
    assert.equal(response.status, 200)
    state = await response.json()
  } finally { finish.resolve(null) }
  assert.equal((await first).status, 409)
  assert.ok(captured.every(x => x === 0))
  set(pcm => { captured = pcm; throw Object.assign(Error('unavailable'), { status: 503 }) })
  assert.equal((await send()).status, 503)
  assert.ok(captured.every(x => x === 0))
  set('STOP')
  assert.equal((await (await send()).json()).stopped, true)
})
