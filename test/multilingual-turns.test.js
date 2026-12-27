import test from 'node:test'
import assert from 'node:assert/strict'
import { open, turn } from '../flow.js'
import { language, normal, schedule, yes } from '../language.js'
import { deliveryText } from '../scope.js'

const fixed = Date.parse('2026-12-22T07:00:00Z')
test.beforeEach(() => test.mock.method(Date, 'now', () => fixed))
test.afterEach(() => test.mock.restoreAll())

function fixture(lang) {
  const s = {}
  open(s, {
    brand: 'Demo', reason_code: 'CUSTOMER_NOT_REACHABLE',
    customer: { preferred_language: lang }, address: { city: 'Pune' },
  }, { status: 'NDR', payment_mode: 'COD' })
  const writes = []
  const io = {
    read: async () => ({ status: 'NDR' }),
    write: async (p) => { writes.push(p); return { status: 'NDR', next_attempt: p.body } },
  }
  return { s, writes, send: (text) => turn(s, text, io) }
}

test('recognizes Hindi, Roman Hinglish, and Tamil ASR slot variants', () => {
  const examples = [
    ['hi', 'कल शाम कर दीजिए'],
    ['hinglish', 'kal sham ko kar dena'],
    ['hinglish', 'kal dopeher kar dena'],
    ['ta', 'நாளை மாலைல'],
    ['ta', 'நாளை மாலைக்கும் வருங்கள்'],
    ['ta', 'நாளை மத்தியானம்'],
  ]
  for (const [expected, input] of examples) {
    const t = normal(input)
    assert.equal(language(t, 'en').lang, expected, input)
    assert.equal(deliveryText(t), true, input)
    const parsed = schedule(t, fixed)
    assert.equal(parsed.date, '2026-12-23', input)
    assert.equal(parsed.slot, /மத்தியானம்|dopeher/u.test(t) ? 'afternoon' : 'evening', input)
    assert.equal(parsed.conflict, false, input)
  }
})

test('Tamil afternoon and evening remain distinct', () => {
  assert.equal(schedule(normal('நாளை மாலை'), fixed).slot, 'evening')
  assert.equal(schedule(normal('நாளை மாலைல'), fixed).slot, 'evening')
  assert.equal(schedule(normal('நாளை மதியம்'), fixed).slot, 'afternoon')
  assert.equal(schedule(normal('நாளை மத்தியானம்'), fixed).slot, 'afternoon')
})

test('natural confirmations are accepted as standalone confirmations', () => {
  for (const phrase of [
    'haan bilkul theek hai', 'haan sahi hai', 'जी हाँ बिल्कुल',
    'हाँ बिल्कुल सही है', 'சரி தான்', 'சரிதான்', 'ஆமா சரி',
  ]) assert.equal(yes(normal(phrase)), true, phrase)
})

test('natural Hindi and Tamil confirmations complete an authorized delivery proposal', async () => {
  for (const [lang, phrase] of [
    ['hinglish', 'haan bilkul theek hai'],
    ['hi', 'हाँ बिल्कुल सही है'],
    ['ta', 'சரி தான்'],
  ]) {
    const { writes, send } = fixture(lang)
    await send(lang === 'ta' ? 'நாளை காலை' : 'tomorrow morning')
    assert.equal(writes.length, 0, phrase)
    await send(phrase)
    assert.equal(writes.length, 1, phrase)
    assert.equal(writes[0].tool, 'reattempt', phrase)
  }
})

test('ambiguous or negated slot turns clear the proposal without writing', async () => {
  for (const [lang, phrase] of [
    ['ta', 'நாளை மாலை வேண்டாம்'],
    ['ta', 'நாளை மாலை மதியம்'],
    ['ta', 'நாளை காலைக்கும் மாலைக்கும் வருங்கள்'],
    ['hi', 'कल शाम नहीं'],
    ['hi', 'हाजी'],
    ['hi', 'कल सुबह या शाम को'],
    ['ta', 'நாளை காலை அல்லது மாலை'],
    ['hinglish', 'kal sham nahi'],
  ]) {
    const { s, writes, send } = fixture(lang)
    await send('tomorrow morning')
    assert.equal(s.plan?.tool, 'reattempt')
    await send(phrase)
    assert.equal(s.plan, undefined, phrase)
    await send('ஆம் சரி')
    assert.deepEqual(writes, [], phrase)
  }
})

test('unsupported speech keeps the selected language and cancels a pending proposal', async () => {
  for (const phrase of ['Please speak Marathi', 'తెలుగులో', 'उद्या सकाळी', 'French tomorrow evening']) {
    const { s, writes, send } = fixture('ta')
    await send('நாளை மாலை')
    assert.equal(s.plan?.body.slot, 'evening')
    await send(phrase)
    assert.equal(s.plan, undefined, phrase)
    assert.equal(s.lang, 'ta', phrase)
    await send('ஆம்')
    assert.deepEqual(writes, [], phrase)
  }
})
