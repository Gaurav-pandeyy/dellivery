// Compare the same synthetic audio across CPU models. No network or shipment calls.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { asrModel } from '../asr-models.js'
import { localReady, transcribeLocal, useVosk, tamilModel } from '../local-asr.js'
import { open, turn } from '../flow.js'
import { day } from '../language.js'

if (!localReady()) throw Error('Prepare the selected model first')
const dir = process.argv[2] || '../fixtures'
const results = []
const fixed = Date.parse('2026-12-22T04:00:00Z')
async function check(lang, name, result) {
  const s = { demo: true }, writes = []
  const io = {
    read: async () => ({ status: 'NDR' }),
    write: async p => {
      writes.push(p.tool)
      return { opted_out: p.tool === 'opt-out', next_attempt: p.body }
    },
  }
  // Use a fixed Tuesday so tomorrow is always bookable. Restore before the next decode.
  const original = Date.now
  Date.now = () => fixed
  try {
    open(s, { reason_code: 'CUSTOMER_NOT_REACHABLE', customer: { preferred_language: lang } },
      { status: 'NDR', payment_mode: 'COD' })
    const slot = ['morning', 'afternoon', 'evening', 'evening2'].includes(name)
    if (!slot) await turn(s, 'tomorrow evening', io)
    if (result) await turn(s, result.text, io, { ...result, audio: true, practiceASR: true })
    const expected = name === 'evening2' ? 'evening' : name
    const proposal = s.plan?.body
    const matched = slot ? proposal?.slot === expected && proposal.date === day(fixed, 1) && !writes.length
      : name === 'yes' ? writes.join() === 'reattempt' && s.booking?.slot === 'evening'
      : name === 'stop' ? writes.join() === 'opt-out' && s.stopped
      : !proposal && !writes.length
    const wrong = slot && proposal && !matched
    const unexpectedWrite = writes.length && !matched
    if (wrong || unexpectedWrite) process.exitCode = 1
    return matched ? 'pass' : wrong || unexpectedWrite ? 'unsafe' : 'miss'
  } finally { Date.now = original }
}

for (const lang of ['en', 'hi', 'hinglish', 'ta']) {
  for (const name of ['evening', 'yes', 'morning', 'afternoon', 'evening2', 'no', 'stop', 'unsafe']) {
    const wav = readFileSync(join(dir, lang + '-' + name + '.wav'))
    if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 36, 40) !== 'data' ||
        wav.readUInt32LE(24) !== 16000 || wav.readUInt16LE(22) !== 1 || wav.readUInt16LE(34) !== 16)
      throw Error('Use the mono 16 kHz WAV files produced by voice-fixtures.py')
    const start = performance.now()
    const result = await transcribeLocal(wav.subarray(44), lang)
    const ms = Math.round(performance.now() - start)
    results.push({ lang, name, ms, verdict: await check(lang, name, result) })
  }
}
const times = results.map(r => r.ms).sort((a, b) => a - b)
console.log(JSON.stringify({ model: asrModel().name, tamil: tamilModel.name, hindi: useVosk ? 'vosk' : asrModel().name,
  passed: results.filter(r => r.verdict === 'pass').length,
  total: results.length, medianMs: (times[15] + times[16]) / 2, results }, null, 2))
