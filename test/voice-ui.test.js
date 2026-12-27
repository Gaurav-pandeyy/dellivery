import test from 'node:test'
import assert from 'node:assert/strict'
import { callUI } from '../web/voice-ui.js'

const tick = () => new Promise((resolve) => setImmediate(resolve))
function setup(state, options = {}) {
  const nodes = {}, events = {}, spoken = [], requests = [], sources = []
  const voices = ['en-IN', 'hi-IN', 'ta-IN'].map((lang) => ({ lang, localService: true }))
  const synth = {
    getVoices: () => voices,
    speak: (u) => spoken.push(u),
    cancel: () => {},
    addEventListener: (name, fn) => { events[name] = fn },
  }
  class Utterance { constructor(text) { this.text = text } }
  class Context {
    state = 'running'
    destination = {}
    resume() { return Promise.resolve() }
    close() { this.state = 'closed'; return Promise.resolve() }
    decodeAudioData(bytes) { return options.decode ? options.decode(bytes) : Promise.resolve({}) }
    createBufferSource() {
      const source = { connect() {}, start() { this.started = true }, stop() { this.stopped = true } }
      sources.push(source)
      return source
    }
  }
  globalThis.document = { getElementById: (id) => nodes[id] ??= {}, addEventListener() {} }
  globalThis.window = { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance,
    AudioContext: Context, addEventListener() {} }
  const post = async (...args) => {
    requests.push(args)
    return options.post ? options.post(...args) : new Blob(['wav'], { type: 'audio/wav' })
  }
  const ui = callUI({ current: () => state, post, show() {}, notify() {} })
  return { nodes, events, spoken, requests, voices, sources, ui, close() {
    ui.hangup(false)
    delete globalThis.document
    delete globalThis.window
  } }
}
function state(lang, speechText) {
  return { lang, speechText, version: 7, phase: 'open', audio: false,
    messages: [{ from: 'agent', text: 'Display text' }] }
}

test('exact local Indian voices and approved text for all four languages; replay', () => {
  for (const [lang, locale, text] of [
    ['en', 'en-IN', 'Hello'], ['hi', 'hi-IN', 'नमस्ते'],
    ['hinglish', 'hi-IN', 'कल ईवनिंग'], ['ta', 'ta-IN', 'வணக்கம்'],
  ]) {
    const s = state(lang, text), f = setup(s)
    try {
      f.nodes.call.onclick()
      assert.equal(f.spoken[0].lang, locale)
      assert.equal(f.spoken[0].text, text)
      assert.equal(f.spoken[0].voice.localService, true)
      f.spoken[0].onend()
      f.nodes.replay.onclick()
      assert.equal(f.spoken[1].text, text)
      assert.equal(f.requests.length, 0)
      assert.match(f.nodes.disclosure.textContent, /Microphone uploads are off/)
      assert.equal(f.nodes.consent.hidden, true)
    } finally { f.close() }
  }
})

test('remote and wrong-language voices never used; fallback sends only version', async () => {
  const s = state('hinglish', 'कल ईवनिंग'), f = setup(s)
  f.voices.splice(0, f.voices.length, { lang: 'hi-IN', localService: false },
    { lang: 'en-IN', localService: true })
  try {
    f.nodes.call.onclick()
    await tick()
    assert.equal(f.spoken.length, 0)
    assert.equal(f.requests[0][0], 'speech')
    assert.deepEqual(f.requests[0][1], { version: 7 })
    assert.equal(f.requests[0][3].aborted, false)
    assert.equal(f.sources[0].started, true)
    f.nodes.interrupt.onclick()
    assert.equal(f.sources[0].stopped, true)
    assert.equal(f.requests[0][3].aborted, true)
  } finally { f.close() }
})

test('late decode and native callbacks cannot restart or cancel newer playback', async () => {
  let resolve
  const decoding = new Promise((r) => { resolve = r })
  const s = state('ta', 'வணக்கம்'), f = setup(s, { decode: () => decoding })
  try {
    const local = f.voices.pop()
    f.nodes.call.onclick()
    await tick()
    f.nodes.interrupt.onclick()
    f.voices.push(local)
    f.nodes.replay.onclick()
    const utterance = f.spoken[0]
    resolve({})
    await tick()
    assert.equal(f.sources.length, 0)
    f.nodes.replay.onclick()
    utterance.onend()
    utterance.onerror()
    assert.match(f.nodes.status.textContent, /Speaking/)
    f.ui.hangup(false)
    f.spoken[1].onend()
    assert.equal(f.nodes.voice.hidden, true)
  } finally { f.close() }
})

test('unsafe or empty readout never invokes speech or fallback; native error falls back', async () => {
  const s = state('hi', ''), f = setup(s)
  try {
    f.nodes.call.onclick()
    assert.equal(f.spoken.length, 0)
    assert.equal(f.requests.length, 0)
    s.speechText = 'नमस्ते'
    s.proposal = 'address'
    f.nodes.replay.onclick()
    assert.equal(f.spoken.length, 0)
    assert.equal(f.requests.length, 0)
    s.proposal = null
    f.nodes.replay.onclick()
    f.spoken[0].onerror()
    await tick()
    assert.equal(f.requests[0][0], 'speech')
    assert.equal(f.sources[0].started, true)
  } finally { f.close() }
})

test('completed calls retain replay without prompting for replies or microphone', async () => {
  const s = state('ta', 'நன்றி')
  s.phase = 'closed'
  s.audio = true
  const f = setup(s)
  try {
    f.nodes.call.onclick()
    assert.equal(f.nodes.disclosure.hidden, true)
    for (const name of ['mic', 'finish', 'consent']) assert.equal(f.nodes[name].hidden, true)
    f.spoken[0].onend()
    assert.match(f.nodes.status.textContent, /Complete.*Replay or hang up/)
    f.nodes.replay.onclick()
    assert.equal(f.spoken.length, 2)
    f.nodes.interrupt.onclick()
    assert.match(f.nodes.status.textContent, /Complete.*Replay or hang up/)
    f.voices.length = 0
    f.nodes.replay.onclick()
    await tick()
    assert.equal(f.sources[0].started, true)
    f.sources[0].onended()
    assert.match(f.nodes.status.textContent, /Complete.*Replay or hang up/)
  } finally { f.close() }
})
