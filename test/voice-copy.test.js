import test from 'node:test'
import assert from 'node:assert/strict'
import { say, describe } from '../copy.js'
import { open, silence } from '../flow.js'
import { spokenText } from '../voice-copy.js'

for (const lang of ['en', 'hi', 'hinglish', 'ta']) {
  test(lang + ' speaks flow openings, reminders and confirmations', () => {
    const now = Date.parse('2026-03-02T04:00:00Z')
    const s = {}
    const opening = open(s, {
      brand: 'boAt', reason_code: 'COD_NOT_READY', customer: { preferred_language: lang },
    }, { status: 'NDR', payment_mode: 'COD' }, now)
    assert.ok(spokenText(lang, opening))
    silence(s, now + 31 * 60000)
    assert.ok(spokenText(lang, s.messages.at(-1).text))
    const confirmation = describe({ lang }, {
      tool: 'reattempt', body: { date: '2026-03-04', slot: 'afternoon' },
    })
    const speech = spokenText(lang, confirmation)
    assert.ok(speech)
    assert.ok(!speech.includes('2026-03-04'))
    assert.ok(!speech.includes('IST'))
    for (const key of ['booked', 'recorded']) {
      assert.ok(spokenText(lang, [say({ lang }, key), '2026-03-04', say({ lang }, 'morning'), 'IST'].join(' ')))
    }
    assert.equal(spokenText(lang, confirmation.replace('2026-03-04', '2026-02-30')), '')
    const address = describe({ lang }, { tool: 'address', body: {
      line1: '12 Private Road', landmark: 'Private Shop', city: 'Pune', pincode: '411001',
    } })
    assert.equal(spokenText(lang, address), '')
    assert.equal(spokenText(lang, opening + ' 12 Private Road'), '')
    assert.equal(spokenText(lang, 'An invented reply'), '')
    assert.equal(spokenText(lang, 'STOP'), '')
  })
}

test('speech uses Devanagari for Hinglish and localized stop instructions', () => {
  const text = say({ lang: 'hinglish' }, 'slot') + ' ' + say({ lang: 'hinglish' }, 'stop')
  const speech = spokenText('hinglish', text)
  assert.match(speech, /आज से/)
  assert.match(speech, /एस टी ओ पी/)
  assert.doesNotMatch(speech, /[A-Za-z]/)
  assert.match(spokenText('en', say({ lang: 'en' }, 'stop')), /S T O P/)
  assert.equal(spokenText('unknown', 'Hello.'), '')
})
