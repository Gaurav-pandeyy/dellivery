import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { create } from '../server.js'
import { say, describe } from '../copy.js'

const args = process.argv.slice(2)
if (args.some(a => a !== '--hosted') || args.length > 1) {
  console.error('Usage: node scripts/voice-smoke.js [--hosted]')
  process.exit(1)
}
let server, base
const sessions = new Set()
const fixtures = [
  { lang: 'en', slot: 'morning', word: 'morning', yes: 'yes' },
  { lang: 'hi', slot: 'morning', word: 'सुबह', yes: 'हाँ' },
  { lang: 'hinglish', slot: 'morning', word: 'subah', yes: 'haan' },
  { lang: 'ta', slot: 'morning', word: 'காலை', yes: 'ஆம்' },
]
function check(value, label) {
  if (!value) throw Error(label)
}
async function request(path, token, body) {
  const r = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(token && { 'x-session': token }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  check(r.ok, path + ' HTTP ' + r.status)
  return r
}
async function json(path, token, body) {
  return (await request(path, token, body)).json()
}
async function demo(lang) {
  const { token } = await json('/api/demo', null, { lang })
  check(typeof token === 'string' && token, 'Missing demo session')
  sessions.add(token)
  const state = await json('/api/customer', token)
  check(state.demo && state.lang === lang && state.phase === 'open', 'Invalid demo state')
  return { token, state }
}
function wav(bytes) {
  check(bytes.length >= 44 && bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WAVE', 'Invalid WAV container')
  check(bytes.readUInt32LE(4) + 8 === bytes.length, 'Invalid RIFF length')
  let fmt, data
  for (let p = 12; p + 8 <= bytes.length;) {
    const id = bytes.toString('ascii', p, p + 4), n = bytes.readUInt32LE(p + 4), start = p + 8
    check(start + n <= bytes.length, 'Invalid WAV chunk')
    if (id === 'fmt ') {
      check(n >= 16, 'Invalid WAV format chunk')
      fmt = { type: bytes.readUInt16LE(start), channels: bytes.readUInt16LE(start + 2),
        rate: bytes.readUInt32LE(start + 4), align: bytes.readUInt16LE(start + 12), bits: bytes.readUInt16LE(start + 14) }
    }
    if (id === 'data') data = bytes.subarray(start, start + n)
    p = start + n + (n % 2)
  }
  check(fmt && fmt.type === 1 && fmt.channels === 1 && fmt.bits === 16 && fmt.align === 2 &&
    fmt.rate >= 8000 && fmt.rate <= 48000 && data && data.length % 2 === 0, 'Expected mono PCM16 WAV')
  const seconds = data.length / (fmt.rate * 2)
  check(seconds >= 0.3 && seconds <= 60, 'Unexpected speech duration')
  let peak = 0, energy = 0
  for (let i = 0; i < data.length; i += 2) {
    const sample = data.readInt16LE(i)
    peak = Math.max(peak, Math.abs(sample))
    energy += sample * sample
  }
  check(peak > 100 && Math.sqrt(energy / (data.length / 2)) > 20, 'Silent speech')
  return createHash('sha256').update(data).digest('hex')
}
async function speech(token, state) {
  if (args.includes('--hosted')) {
    check(state.naturalVoice === true, state.lang + ' neural voice unavailable')
    check(state.audio === true && state.audioProvider === 'local', state.lang + ' upload unavailable')
  }
  const r = await request('/api/customer/speech', token, { version: state.version })
  check(/^audio\/wav(?:;|$)/i.test(r.headers.get('content-type') || ''), 'Expected audio/wav')
  return wav(Buffer.from(await r.arrayBuffer()))
}
async function turn(token, state, text) {
  return json('/api/customer/message', token, { id: randomUUID(), version: state.version, text, voice: true })
}
async function main() {
  if (args.includes('--hosted')) {
    base = 'https://dellivery-ndr-recovery-uw3a.onrender.com'
  } else {
    server = create({})
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    base = 'http://127.0.0.1:' + server.address().port
  }
  const openings = new Set()
  for (const f of fixtures) {
    const { token, state } = await demo(f.lang)
    const opening = await speech(token, state)
    check(!openings.has(opening), f.lang + ' duplicate opening audio')
    openings.add(opening)
    const w = state.windows.find(x => x.slot === f.slot) || state.windows[0]
    check(w, f.lang + ' no available window')
    const word = w.slot === f.slot ? f.word : {
      en: { afternoon: 'afternoon', evening: 'evening' },
      hi: { afternoon: 'दोपहर', evening: 'शाम' },
      hinglish: { afternoon: 'dopahar', evening: 'shaam' },
      ta: { afternoon: 'மதியம்', evening: 'மாலை' },
    }[f.lang][w.slot]
    let next = await turn(token, state, w.date + ' ' + word)
    check(next.phase === 'open' && next.proposal === 'reattempt' && next.lang === f.lang, f.lang + ' proposal state')
    const proposal = next.messages.at(-1)?.text
    check(proposal === describe({ lang: f.lang }, { tool: 'reattempt', body: w }), f.lang + ' proposal script')
    await speech(token, next)
    next = await turn(token, next, f.yes)
    check(next.phase === 'closed' && next.outcome === 'reattempt' && next.lang === f.lang, f.lang + ' confirmation state')
    const expected = [say({ lang: f.lang }, 'recorded'), w.date, say({ lang: f.lang }, w.slot), 'IST'].join(' ')
    check(next.messages.at(-1)?.text === expected, f.lang + ' confirmation script')
    await speech(token, next)
    console.log(f.lang + ' opening, proposal and confirmation OK')
  }
  const { token, state } = await demo('en')
  const w = state.windows[0]
  const word = { morning: 'morning', afternoon: 'afternoon', evening: 'evening' }[w.slot]
  let next = await turn(token, state, w.date + ' ' + word)
  check(next.proposal === 'reattempt', 'Switch initial proposal')
  for (const [command, lang] of [['English', 'en'], ['Hindi', 'hi'], ['Hinglish', 'hinglish'], ['Tamil', 'ta']]) {
    next = await turn(token, next, command)
    check(next.lang === lang && next.proposal === 'reattempt', 'Language switch state')
    check(next.messages.at(-1)?.text === describe({ lang }, { tool: 'reattempt', body: w }), 'Language switch proposal script')
    await speech(token, next)
  }
  next = await turn(token, next, 'ஆம்')
  check(next.phase === 'closed' && next.outcome === 'reattempt' && next.lang === 'ta', 'Switch confirmation state')
  check(next.messages.at(-1)?.text === [say({ lang: 'ta' }, 'recorded'), w.date, say({ lang: 'ta' }, w.slot), 'IST'].join(' '), 'Switch confirmation script')
  await speech(token, next)
  console.log('Mid-call language switch OK')
}
try {
  await main()
} catch (e) {
  // Never print session tokens, request bodies, or arbitrary server errors.
  console.error('Voice smoke failed: ' + (e.name === 'Error' && /^[\w /.-]+(?: HTTP \d+)?$/.test(e.message) ? e.message : 'request or validation failed'))
  process.exitCode = 1
} finally {
  for (const token of sessions) {
    try { await json('/api/customer/end', token, {}) }
    catch { console.error('Demo cleanup failed'); process.exitCode = 1 }
  }
  if (server?.listening) await new Promise(resolve => server.close(resolve))
}
