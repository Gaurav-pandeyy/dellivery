import test from 'node:test'
import assert from 'node:assert/strict'
import { open, turn } from '../flow.js'
import { say } from '../copy.js'
import { demoLines, demoSpeech } from '../voice-copy.js'
import { windows } from '../language.js'

function fixture(lang) {
  const s = { demo: true }
  const opening = open(s, {
    brand: 'Practice', reason_code: 'CUSTOMER_NOT_REACHABLE', ndr_id: 'demo',
    customer: { preferred_language: lang },
  }, { status: 'NDR', payment_mode: 'COD' })
  let writes = 0
  const io = {
    read: async () => ({ status: 'NDR' }),
    write: async p => {
      writes++
      return { status: 'NDR', next_attempt: p.body }
    },
  }
  return { s, opening, io, writes: () => writes }
}

for (const lang of ['en', 'hi', 'hinglish', 'ta']) {
  test('practice speech follows the full conversation in ' + lang, async () => {
    const { s, opening, io, writes } = fixture(lang)
    const lines = demoLines(lang)
    assert.equal(demoSpeech(s, opening), lines.opening)
    const date = windows(Date.now()).find(w => w.date > new Date(Date.now() + 19800000).toISOString().slice(0, 10)).date
    const day = await turn(s, date, io)
    assert.equal(demoSpeech(s, day), lines.askSlot)
    const slot = await turn(s, 'evening', io)
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay()
    assert.equal(demoSpeech(s, slot), lines[weekday + '-evening'])
    assert.equal(writes(), 0)
    const done = await turn(s, 'yes', io)
    assert.equal(demoSpeech(s, done), lines.done)
    assert.equal(writes(), 1)
    assert.equal(demoSpeech(s, done + ' arbitrary text'), '')
  })
}

test('missing day, corrections, and unrelated turns never write', async () => {
  const { s, io, writes } = fixture('en')
  assert.equal(await turn(s, 'evening', io), say(s, 'askDay'))
  const date = windows(Date.now()).find(w => w.date > new Date(Date.now() + 19800000).toISOString().slice(0, 10)).date
  await turn(s, date, io)
  assert.equal(s.plan.body.slot, 'evening')
  await turn(s, 'actually make that afternoon', io)
  assert.equal(s.plan.body.date, date)
  assert.equal(s.plan.body.slot, 'afternoon')
  await turn(s, 'no, evening instead', io)
  assert.equal(s.plan.body.date, date)
  assert.equal(s.plan.body.slot, 'evening')
  assert.equal(writes(), 0)
  await turn(s, 'tell me a joke', io)
  assert.equal(s.plan, undefined)
  await turn(s, 'yes', io)
  assert.equal(writes(), 0)
})

test('spoken Hindi and Tamil scheduling variants stay within the selected voice', async () => {
  for (const [lang, input] of [
    ['hinglish', 'कल शाम कर देना'],
    ['hi', 'कल शाम कर दीजिए'],
    ['ta', 'நாளை மாலை'],
    ['en', 'tomorrow evening will be fine'],
  ]) {
    const { s, io, writes } = fixture(lang)
    const date = windows(Date.now()).find(w => w.date > new Date(Date.now() + 19800000).toISOString().slice(0, 10))?.date
    // Tomorrow may be Sunday, when no delivery is offered.
    if (new Date(date + 'T00:00:00Z').getUTCDay() !== (new Date(Date.now() + 19800000).getUTCDay() + 1) % 7) continue
    const response = await turn(s, input, io)
    assert.equal(s.lang, lang)
    assert.equal(s.plan?.body.slot, 'evening', input)
    assert.ok(demoSpeech(s, response), input)
    assert.equal(writes(), 0)
  }
})

test('negative windows never reuse a pending date as a replacement', async () => {
  for (const input of ['no tomorrow morning', 'no evening', 'नहीं कल सुबह', 'இல்லை நாளை காலை']) {
    const { s, io, writes } = fixture('en')
    const date = windows(Date.now()).find(w => w.date > new Date(Date.now() + 19800000).toISOString().slice(0, 10)).date
    await turn(s, date, io)
    await turn(s, input, io)
    assert.equal(s.plan, undefined, input)
    await turn(s, 'yes', io)
    assert.equal(writes(), 0, input)
  }
})

test('explicit replacement requires a live proposal', async () => {
  for (const input of ['no, evening instead', 'actually make that afternoon', 'make that afternoon']) {
    const { s, io, writes } = fixture('en')
    const date = windows(Date.now()).find(w => w.date > new Date(Date.now() + 19800000).toISOString().slice(0, 10)).date
    await turn(s, date, io)
    await turn(s, input, io)
    assert.equal(s.plan, undefined, input)
    await turn(s, date + ' morning', io)
    await turn(s, input, io)
    assert.equal(s.plan?.body.date, date, input)
    assert.equal(writes(), 0, input)
  }
})
