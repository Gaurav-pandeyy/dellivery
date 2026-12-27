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
    AudioContext: options.Context || Context, SpeechRecognition: options.Recognition, addEventListener() {} }
  const post = async (...args) => {
    requests.push(args)
    return options.post ? options.post(...args) : new Blob(['wav'], { type: 'audio/wav' })
  }
  const ui = callUI({ current: () => state, post, show() {}, notify() {}, send: options.send })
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
    assert.match(f.nodes.status.textContent, /Complete.*Replay or end voice/g)
    f.nodes.replay.onclick()
    assert.equal(f.spoken.length, 2)
    f.nodes.interrupt.onclick()
    assert.match(f.nodes.status.textContent, /Complete.*Replay or end voice/g)
    f.voices.length = 0
    f.nodes.replay.onclick()
    await tick()
    assert.equal(f.sources[0].started, true)
    f.sources[0].onended()
    assert.match(f.nodes.status.textContent, /Complete.*Replay or end voice/g)
  } finally { f.close() }
})

test('recognition requires consent, follows locale, stops for playback and resumes', async () => {
  const instances = [], sent = []
  class Recognition {
    constructor() { instances.push(this) }
    start() { this.started = true }
    abort() { this.aborted = true }
  }
  const s = state('hinglish', 'कल ईवनिंग')
  s.demo = true
  const f = setup(s, { Recognition, send: async (text) => { sent.push(text) } })
  try {
    f.nodes.call.onclick()
    assert.match(f.nodes.disclosure.textContent, /browser may send microphone audio/)
    assert.equal(instances.length, 0)
    f.spoken[0].onend()
    f.nodes.consent.onclick()
    const r = instances[0], late = r.onresult
    assert.equal(r.lang, 'hi-IN')
    assert.equal(r.started, true)
    r.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'Kal evening' }], { isFinal: true })] })
    assert.deepEqual(sent, ['Kal evening'])
    assert.equal(r.aborted, true)
    late({ resultIndex: 0, results: [Object.assign([{ transcript: 'duplicate' }], { isFinal: true })] })
    assert.equal(sent.length, 1)
    s.version++
    s.lang = 'ta'
    s.speechText = 'வணக்கம்'
    f.ui.speak('வணக்கம்')
    assert.equal(instances.length, 1)
    f.spoken.at(-1).onend()
    assert.equal(instances[1].lang, 'ta-IN')
    const stale = instances[1].onresult
    f.ui.hangup(false)
    stale({ resultIndex: 0, results: [Object.assign([{ transcript: 'late' }], { isFinal: true })] })
    assert.equal(sent.length, 1)
    assert.equal(instances[1].aborted, true)
  } finally { f.close() }
})

test('private sessions never use browser recognition or remote voices', async () => {
  class Recognition { constructor() { throw Error('must not start') } }
  const s = state('hi', 'नमस्ते')
  s.audio = true
  s.audioProvider = 'local'
  const f = setup(s, { Recognition })
  f.voices.splice(0, f.voices.length, { lang: 'hi-IN', localService: false, name: 'Google' })
  try {
    f.nodes.call.onclick()
    await tick()
    assert.match(f.nodes.disclosure.textContent, /demo server for Whisper transcription/)
    assert.equal(f.spoken.length, 0)
    assert.equal(f.requests[0][0], 'speech')
  } finally { f.close() }
})

test('natural server voice takes priority over available local synthesis', async () => {
  const s = state('en', 'Hello')
  s.naturalVoice = true
  const f = setup(s)
  try {
    f.nodes.call.onclick()
    await tick()
    assert.equal(f.spoken.length, 0)
    assert.equal(f.requests[0][0], 'speech')
    assert.equal(f.sources[0].started, true)
  } finally { f.close() }
})

test('direct upload is separately consented and resamples 48 kHz microphone capture', async () => {
  const instances = [], captures = [], track = { stopped: false, stop() { this.stopped = true } }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { async getUserMedia() { captures.push(true); return { getTracks: () => [track] } } },
  } })
  class Context {
    constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = {}; instances.push(this) }
    resume() { return Promise.resolve() }
    close() { return Promise.resolve() }
    createMediaStreamSource() { return { connect() {} } }
    createScriptProcessor() { return this.processor = { connect() {} } }
  }
  class Recognition { start() {} abort() {} }
  const s = state('en', 'Hello')
  Object.assign(s, { demo: true, audio: true, audioProvider: 'local' })
  const f = setup(s, { Context, Recognition, post: async (path) => path === 'audio'
    ? { silence: true } : new Blob(['wav']) })
  try {
    f.nodes.call.onclick()
    f.spoken[0].onend()
    f.nodes.voiceInput.value = 'upload'
    f.nodes.voiceInput.onchange()
    assert.equal(captures.length, 0)
    assert.match(f.nodes.disclosure.textContent, /demo server for Whisper transcription/)
    f.nodes.consent.onclick()
    await tick()
    assert.equal(captures.length, 1)
    const proc = instances.at(-1).processor
    const x = new Float32Array(2048).fill(0.1)
    for (let i = 0; i < 3; i++) proc.onaudioprocess({ inputBuffer: { getChannelData: () => x } })
    await f.nodes.finish.onclick()
    const request = f.requests.find(([path]) => path === 'audio')
    assert.ok(request)
    assert.ok(request[1] instanceof Int16Array)
    assert.equal(request[1].length, 3200)
    assert.equal(request[1][3199], 0)
    assert.equal(request[2]['x-consent'], 'yes')
    f.nodes.interrupt.onclick()
    assert.equal(track.stopped, true)
  } finally {
    f.close()
    if (previous) Object.defineProperty(globalThis, 'navigator', previous)
    else delete globalThis.navigator
  }
})

test('recognition Finish stops gracefully and accepts one final result; interrupt discards it', () => {
  const instances = [], sent = []
  class Recognition {
    constructor() { instances.push(this) }
    start() {}
    stop() { this.stopped = true }
    abort() { this.aborted = true }
  }
  const s = { ...state('en', 'Hello'), demo: true, audio: true }
  const f = setup(s, { Recognition, send: async (text) => sent.push(text) })
  const result = text => ({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] })
  try {
    f.nodes.call.onclick()
    f.spoken[0].onend()
    f.nodes.consent.onclick()
    const r = instances[0], late = r.onresult
    f.nodes.finish.onclick()
    assert.equal(r.stopped, true)
    assert.equal(r.aborted, undefined)
    assert.equal(f.nodes.finish.onclick, null)
    assert.equal(f.nodes.finish.hidden, true)
    r.onresult(result('yes'))
    late(result('duplicate'))
    assert.deepEqual(sent, ['yes'])
    f.nodes.mic.onclick()
    const next = instances[1], discarded = next.onresult
    f.nodes.interrupt.onclick()
    assert.equal(next.aborted, true)
    discarded(result('discarded'))
    assert.deepEqual(sent, ['yes'])
    assert.equal(f.nodes.finish.onclick, null)
  } finally { f.close() }
})

test('upload failure releases microphone and requires fresh consent', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const track = { stopped: false, stop() { this.stopped = true } }, contexts = []
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { async getUserMedia() { return { getTracks: () => [track] } } },
  } })
  class Context {
    constructor() { this.sampleRate = 16000; this.state = 'running'; this.destination = {}; contexts.push(this) }
    resume() { return Promise.resolve() }
    close() { return Promise.resolve() }
    createMediaStreamSource() { return { connect() {} } }
    createScriptProcessor() { return this.processor = { connect() {} } }
  }
  const s = { ...state('en', 'Hello'), audio: true, audioProvider: 'local' }
  const f = setup(s, { Context, post: async path => {
    if (path === 'audio') throw Error('upload failed')
    return new Blob(['wav'])
  } })
  try {
    f.nodes.call.onclick()
    f.spoken[0].onend()
    f.nodes.consent.onclick()
    await tick()
    contexts.at(-1).processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(2048).fill(0.1) } })
    await f.nodes.finish.onclick()
    assert.equal(track.stopped, true)
    assert.equal(f.nodes.consent.hidden, false)
    assert.equal(f.nodes.finish.onclick, null)
    assert.match(f.nodes.status.textContent, /Upload unavailable/)
  } finally {
    f.close()
    if (previous) Object.defineProperty(globalThis, 'navigator', previous)
    else delete globalThis.navigator
  }
})

test('suspended playback context is resumed before decoding server speech', async () => {
  let resumes = 0, decoded = false
  class Context {
    state = 'suspended'
    destination = {}
    resume() {
      if (++resumes >= 2) this.state = 'running'
      return Promise.resolve()
    }
    close() { return Promise.resolve() }
    decodeAudioData() { decoded = true; return Promise.resolve({}) }
    createBufferSource() { return { connect() {}, start() {}, stop() {} } }
  }
  const s = { ...state('en', 'Hello'), naturalVoice: true }
  const f = setup(s, { Context })
  try {
    f.nodes.call.onclick()
    await tick()
    assert.equal(resumes, 2)
    assert.equal(decoded, true)
    assert.match(f.nodes.status.textContent, /Speaking/)
  } finally { f.close() }
})

test('browser speech marks low-confidence confirmations for clarification', async () => {
  const instances = [], sent = []
  class Recognition {
    constructor() { instances.push(this) }
    start() {}
    abort() {}
  }
  const s = { ...state('en', 'Confirm?'), demo: true }
  const f = setup(s, { Recognition, send: async (...args) => { sent.push(args) } })
  try {
    f.nodes.call.onclick()
    f.spoken[0].onend()
    f.nodes.consent.onclick()
    const words = Object.assign([{ transcript: 'yes', confidence: 0.1 }], { isFinal: true })
    await instances[0].onresult({ resultIndex: 0, results: [words] })
    assert.deepEqual(sent, [['yes', true]])
  } finally { f.close() }
})
