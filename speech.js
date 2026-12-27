import { Worker } from 'node:worker_threads'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { demoSpeech, spokenText } from './voice-copy.js'

const voices = Object.freeze({ en: 'en-in', hi: 'hi', hinglish: 'hi', ta: 'ta' })
const maxCacheBytes = 4 * 1024 * 1024
const cache = new Map()
const pending = new Map()
const queue = []
let cacheBytes = 0
let running = false

function unavailable() {
  return Object.assign(Error('Speech unavailable'), { status: 503 })
}

// Only reviewed, pronounceable copy from the current agent turn can be spoken.
export function currentSpeech(s) {
  if (!s || s.stopped || !['open', 'closed'].includes(s.phase) || s.plan?.tool === 'address')
    return ''
  const last = s.messages?.at(-1)
  if (last?.from !== 'agent') return ''
  return demoSpeech(s, last.text) || spokenText(s.lang, last.text)
}

// Each pre-rendered phrase is keyed by its complete approved text. A changed
// line cannot play an old confirmation. No user-supplied filenames or speech.
function clipURL(lang, text) {
  const id = createHash('sha256').update(lang + '\0' + text).digest('hex')
  return new URL('./.voices/' + id + '.wav', import.meta.url)
}
export const hasNeuralVoice = (lang, text) => Boolean(text && existsSync(clipURL(lang, text)))

function render(voice, text) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./speech-worker.js', import.meta.url), {
      workerData: { voice, text },
      resourceLimits: { maxOldGenerationSizeMb: 64 },
    })
    let finished = false
    const finish = async (wav) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      await worker.terminate().catch(() => {})
      if (wav && wav.length > 44 && wav.length <= 2 * 1024 * 1024 &&
          Buffer.from(wav.subarray(0, 4)).toString() === 'RIFF' &&
          Buffer.from(wav.subarray(8, 12)).toString() === 'WAVE')
        resolve(Buffer.from(wav))
      else reject(unavailable())
    }
    const timer = setTimeout(() => finish(null), 8000)
    worker.once('message', finish)
    worker.once('error', () => finish(null))
    worker.once('exit', () => finish(null))
  })
}

async function drain() {
  if (running) return
  running = true
  try {
    while (queue.length) {
      const job = queue.shift()
      try {
        if (Date.now() - job.created > 12000) throw unavailable()
        const wav = await render(job.voice, job.text)
        cache.set(job.key, wav)
        cacheBytes += wav.length
        while (cache.size > 12 || cacheBytes > maxCacheBytes) {
          const oldest = cache.keys().next().value
          cacheBytes -= cache.get(oldest).length
          cache.delete(oldest)
        }
        job.resolve(wav)
      } catch {
        job.reject(unavailable())
      } finally {
        pending.delete(job.key)
      }
    }
  } finally {
    running = false
  }
}

export function synthesize(lang, text) {
  const voice = Object.hasOwn(voices, lang) && voices[lang]
  if (!voice || typeof text !== 'string' || !text || text.length > 2000)
    return Promise.reject(unavailable())
  const key = createHash('sha256').update(voice + '\0' + text).digest('hex')
  if (cache.has(key)) {
    const wav = cache.get(key)
    cache.delete(key)
    cache.set(key, wav)
    return Promise.resolve(wav)
  }
  if (pending.has(key)) return pending.get(key)
  if (hasNeuralVoice(lang, text)) return readFile(clipURL(lang, text))
  if (pending.size >= 8) return Promise.reject(unavailable())
  const promise = new Promise((resolve, reject) => {
    queue.push({ key, voice, text, resolve, reject, created: Date.now() })
  })
  pending.set(key, promise)
  void drain()
  return promise
}
