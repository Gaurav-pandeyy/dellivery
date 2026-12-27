import test from 'node:test'
import assert from 'node:assert/strict'
import { hasSpeech, localReady, parseWhisper, transcribeLocal } from '../local-asr.js'

test('PCM gate rejects silence, malformed and oversized recordings', async () => {
  assert.equal(hasSpeech(Buffer.alloc(6400)), false)
  assert.equal(hasSpeech(Buffer.alloc(384002)), false)
  assert.equal(hasSpeech(Buffer.alloc(6401)), false)
  assert.equal(await transcribeLocal(Buffer.alloc(6400), 'en'), null)
  await assert.rejects(transcribeLocal(Buffer.alloc(6401), 'en'), { status: 400 })
  await assert.rejects(transcribeLocal(Buffer.alloc(6400), 'xx'), { status: 400 })
  const signal = Buffer.alloc(6400)
  for (let i = 0; i < signal.length; i += 2) signal.writeInt16LE(1500, i)
  assert.equal(hasSpeech(signal), true)
})

test('Whisper output provides an uncertainty signal and ignores special tokens', () => {
  assert.equal(parseWhisper({ transcription: [] }), null)
  assert.equal(parseWhisper({ transcription: [{ text: '[BLANK_AUDIO]' }] }), null)
  assert.deepEqual(parseWhisper({
    result: { language: 'hi' },
    transcription: [{ text: ' नमस्ते', tokens: [{ id: 42, p: 0.8 }, { id: 50257, p: 0 }] }],
  }), { text: 'नमस्ते', detected: 'hi', uncertain: false, confidence: 0.8 })
  assert.equal(parseWhisper({ transcription: [{ text: 'Maybe', tokens: [] }] }).uncertain, true)
  assert.throws(() => parseWhisper({}))
})

test('Whisper rejects loops and excludes punctuation from word confidence', () => {
  const output = (text, tokens = []) => ({
    result: { language: 'en' }, transcription: [{ text, tokens }],
  })
  assert.equal(parseWhisper(output('Tomorrow morning. Tomorrow morning.')), null)
  assert.equal(parseWhisper(output('हाँ हाँ हाँ')), null)
  assert.equal(parseWhisper(output('அம்மமமமமமம')), null)
  assert.equal(parseWhisper(output('a'.repeat(401))), null)
  assert.equal(parseWhisper(output(Array.from({ length: 61 }, (_, i) => 'word' + i).join(' '))), null)
  const result = parseWhisper(output('Tomorrow evening please.', [
    { id: 1, text: 'Tomorrow', p: 0.7 },
    { id: 2, text: ' evening', p: 0.75 },
    { id: 3, text: ' please', p: 0.75 },
    { id: 4, text: '.', p: 0.31 },
  ]))
  assert.ok(Math.abs(result.confidence - 2.2 / 3) < 0.00001)
  assert.equal(result.uncertain, false)
  assert.equal(parseWhisper(output('Yes.', [
    { id: 1, text: 'Yes', p: 0.6 }, { id: 2, text: '.', p: 0.99 },
  ])).uncertain, true)
  assert.equal(parseWhisper(output('नमस्ते', [
    { id: 1, text: '\uFFFD', p: 0.7 },
  ])).confidence, 0.7)
})

function wavToPcm16k(wav) {
  let rate, channels, bits
  for (let offset = 12; offset + 8 <= wav.length;) {
    const name = wav.toString('ascii', offset, offset + 4)
    const size = wav.readUInt32LE(offset + 4)
    const data = offset + 8
    if (name === 'fmt ') {
      channels = wav.readUInt16LE(data + 2)
      rate = wav.readUInt32LE(data + 4)
      bits = wav.readUInt16LE(data + 14)
    }
    if (name === 'data') {
      assert.equal(channels, 1)
      assert.equal(bits, 16)
      const samples = Math.floor(size / 2 * 16000 / rate)
      const pcm = Buffer.alloc(samples * 2)
      for (let i = 0; i < samples; i++) {
        const pos = Math.min(Math.floor(i * rate / 16000), Math.floor(size / 2) - 1)
        pcm.writeInt16LE(wav.readInt16LE(data + pos * 2), i * 2)
      }
      return pcm
    }
    offset = data + size + (size % 2)
  }
  throw Error('Missing WAV data')
}

test('real local Whisper recognizes synthesized speech', {
  skip: process.env.LOCAL_ASR_TEST !== '1',
  timeout: 100000,
}, async () => {
  assert.ok(localReady(), 'Run node scripts/prepare-asr.js first')
  const { synthesize } = await import('../speech.js')
  const wav = await synthesize('en', 'Tomorrow morning')
  const result = await transcribeLocal(wavToPcm16k(wav), 'en')
  assert.match(result?.text || '', /tomorrow/i)
  assert.equal(result.detected, 'en')
})

test('model selection accepts only pinned names and Hindi confidence fails closed', async () => {
  const { asrModel } = await import('../asr-models.js')
  const { parseHindi } = await import('../local-asr.js')
  for (const model of ['tiny', 'base', 'small']) {
    const selected = asrModel(model)
    assert.match(selected.sha256, /^[a-f0-9]{64}$/)
    assert.ok(selected.bytes > 0)
  }
  for (const model of ['../foo', 'constructor', 'unknown']) assert.throws(() => asrModel(model))
  assert.equal(parseHindi([{ word: 'हाँ', conf: 0.97 }]).uncertain, false)
  for (const words of [[], [{ word: 'हाँ' }], [{ word: 'हाँ', conf: NaN }],
    [{ word: 'जी', conf: 1 }, { word: 'हाँ', conf: 0.4 }]]) {
    assert.equal(parseHindi(words).uncertain, true)
  }
})
