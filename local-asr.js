import { asrModel } from './asr-models.js'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { spawn, execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('./.asr/', import.meta.url))
const binary = join(root, 'bin', 'whisper-cli')
const selected = asrModel()
const model = join(root, selected.file)
const tamil = asrModel(process.env.DEMO_TAMIL_MODEL || 'small')
const worker = fileURLToPath(new URL('./scripts/hindi-asr.py', import.meta.url))
export const useVosk = process.env.DEMO_HINDI_ASR !== 'whisper' && existsSync(join(root, 'hi', '.ready'))
export const tamilModel = existsSync(join(root, tamil.file)) && statSync(join(root, tamil.file)).size === tamil.bytes
  ? tamil : selected
const languages = Object.freeze({ en: 'en', hi: 'hi', hinglish: 'hi', ta: 'ta' })
let busy = false

export function localReady() {
  try {
    accessSync(binary, constants.X_OK)
    return statSync(model).size === selected.bytes
  } catch {
    return false
  }
}

export function hasSpeech(pcm) {
  // A conservative energy gate catches digital silence before starting Whisper.
  if (!Buffer.isBuffer(pcm) || pcm.length < 6400 || pcm.length > 384000 || pcm.length % 2)
    return false
  let sum = 0
  let peak = 0
  for (let i = 0; i < pcm.length; i += 2) {
    const sample = Math.abs(pcm.readInt16LE(i))
    sum += sample * sample
    peak = Math.max(peak, sample)
  }
  return peak >= 250 && Math.sqrt(sum / (pcm.length / 2)) >= 90
}

function wave(pcm) {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(16000, 24)
  header.writeUInt32LE(32000, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

function unavailable() {
  return Object.assign(Error('Local transcription unavailable'), { status: 503 })
}

function temporaryRoot() {
  // Prefer memory-backed storage when Linux provides a writable shared mount.
  try {
    accessSync('/dev/shm', constants.W_OK)
    return '/dev/shm'
  } catch {
    return tmpdir()
  }
}

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: 'ignore', env: { PATH: process.env.PATH } })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, 90000)
    child.once('error', () => {
      clearTimeout(timer)
      reject(unavailable())
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (code === 0 && !timedOut) resolve()
      else reject(unavailable())
    })
  })
}

export function parseWhisper(result) {
  if (!Array.isArray(result?.transcription)) throw unavailable()
  const text = result.transcription.map((segment) => segment.text || '').join('').trim()
  if (!text || /^\s*\[(?:BLANK_AUDIO|Silence|Music|Blank audio)\]\s*$/i.test(text)) return null
  // Whisper can loop with high token probabilities, especially on short clips.
  // Bound output before examining repeated characters or adjacent word sequences.
  if ([...text].length > 400 || /([\p{L}\p{M}\p{N}])\1{5,}/u.test(text)) return null
  const words = text.toLocaleLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []
  if (words.length > 60) return null
  for (let width = 1; width <= 8; width++) {
    const repeats = width === 1 ? 3 : 2
    for (let i = 0; i + width * repeats <= words.length; i++) {
      let repeated = true
      for (let j = width; j < width * repeats; j++) {
        if (words[i + j] !== words[i + (j % width)]) {
          repeated = false
          break
        }
      }
      if (repeated) return null
    }
  }
  const probabilities = result.transcription.flatMap((segment) =>
    (Array.isArray(segment.tokens) ? segment.tokens : [])
      .filter((token) => Number.isInteger(token.id) && token.id < 50257 &&
        Number.isFinite(token.p) && token.p >= 0 && token.p <= 1 &&
        // Preserve Unicode fragments, including replacement characters from
        // incomplete UTF-8 tokens. Only punctuation and whitespace are omitted.
        !(typeof token.text === 'string' && /^[\p{P}\s]*$/u.test(token.text)))
      .map((token) => token.p))
  const confidence = probabilities.length
    ? probabilities.reduce((a, b) => a + b, 0) / probabilities.length : 0
  return {
    text: text.slice(0, 1000),
    detected: result.result?.language || 'unknown',
    uncertain: confidence < 0.65,
    confidence,
  }
}

export function parseHindi(words) {
  if (!Array.isArray(words)) throw unavailable()
  if (!words.length || words.length > 60 || words.some(w =>
    !/^[\p{L}\p{M}]+$/u.test(w?.word || '') || !Number.isFinite(w.conf) || w.conf < 0 || w.conf > 1))
    return { text: '', detected: 'hi', confidence: 0, uncertain: true }
  const confidence = words.reduce((sum, w) => sum + w.conf, 0) / words.length
  const text = words.map(w => w.word).join(' ')
  return { text: text.length <= 400 ? text : '', detected: 'hi', confidence,
    uncertain: text.length > 400 || confidence < 0.75 || words.some(w => w.conf < 0.45) }
}

// The isolated worker receives only PCM via a pipe. No transcript or recording
// is written to disk and the model leaves memory when the process exits.
function hindi(pcm) {
  return new Promise((resolve, reject) => {
    const child = execFile('python3', ['-I', '-B', worker], {
      env: { PATH: process.env.PATH, OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' },
      timeout: 30000, killSignal: 'SIGKILL', maxBuffer: 16384,
    }, (error, stdout) => {
      if (error) return reject(unavailable())
      try { resolve(parseHindi(JSON.parse(stdout))) } catch { reject(unavailable()) }
    })
    child.stdin.on('error', () => child.kill('SIGKILL'))
    child.stdin.end(pcm)
  })
}

export async function transcribeLocal(pcm, lang) {
  if (!Object.hasOwn(languages, lang)) throw Object.assign(Error('Unsupported language'), { status: 400 })
  if (!Buffer.isBuffer(pcm) || pcm.length < 6400 || pcm.length > 384000 || pcm.length % 2)
    throw Object.assign(Error('Invalid audio'), { status: 400 })
  if (!hasSpeech(pcm)) return null
  if (!localReady() || busy) throw unavailable()
  busy = true
  let dir
  try {
    if (useVosk && languages[lang] === 'hi') return await hindi(pcm)
    // Private temporary files are removed on success, failure, and timeout.
    dir = await mkdtemp(join(temporaryRoot(), 'ndr-asr-'))
    const input = join(dir, 'input.wav')
    const output = join(dir, 'result')
    const wav = wave(pcm)
    try {
      await writeFile(input, wav, { mode: 0o600 })
    } finally {
      wav.fill(0)
    }
    // Bound the encoder context to the recording plus padding. Greedy decoding
    // keeps latency and memory low on the shared CPU used by the demo.
    const audioContext = Math.max(256, Math.ceil(pcm.length / 32000 * 50 + 128))
    const weights = lang === 'ta' ? join(root, tamilModel.file) : model
    // Give the Tamil decoder the full set of choices, never a selected window,
    // a confirmation, or any part of a customer's transcript.
    const context = lang === 'ta' && tamilModel.name === 'small'
      ? ['--prompt', 'எந்த நாள் உங்களுக்கு வசதி? இன்று, நாளை அல்லது நாளை மறுநாள்? காலை, மதியம் அல்லது மாலை?']
      : []
    await run(['-m', weights, '-f', input, '-of', output, '-ojf', '-np',
      '-l', languages[lang], '-t', '2', '-nf', '-sns',
      '-ac', String(audioContext), '-bs', '1', '-bo', '1', ...context])
    const json = await readFile(output + '.json', 'utf8')
    const result = parseWhisper(JSON.parse(json))
    // Voiced but unintelligible audio must invalidate an earlier proposal.
    // Only the pre-decoder energy gate represents silence.
    return result || { text: '', uncertain: true, detected: 'unknown', confidence: 0 }
  } catch {
    throw unavailable()
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
    busy = false
  }
}
