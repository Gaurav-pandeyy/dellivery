import { periods, schedule, normal, language } from './language.js'

// All processes sharing this SQLite database reserve in a single conditional write.
// A missing, invalid, unbounded or uncertain charge never releases a reservation.
export function limits(db, env) {
  db.exec('CREATE TABLE IF NOT EXISTS spend (period TEXT PRIMARY KEY, used INTEGER NOT NULL)')
  const configured = (provider) =>
    provider === 'ml'
      ? [env.QUICKML_FREE_ONLY, Number(env.QUICKML_MONTHLY_TOKENS), Number(env.QUICKML_CALL_BOUND)]
      : [env.WHISPER_APPROVED, Number(env.WHISPER_DAILY_UNITS), Number(env.WHISPER_CALL_BOUND)]
  function available(provider) {
    const [approved, limit, bound] = configured(provider)
    return (
      approved === '1' &&
      [limit, bound].every((n) => Number.isSafeInteger(n) && n > 0) &&
      limit >= bound &&
      (provider === 'ml' || (limit <= 10000 && bound >= 10 && env.CF_FREE_ONLY === '1'))
    )
  }
  function reserve(provider) {
    if (!available(provider)) return null
    const [, limit, bound] = configured(provider)
    const period = provider + new Date().toISOString().slice(0, provider === 'ml' ? 7 : 10)
    const row = db
      .prepare(
        'INSERT INTO spend VALUES(?,?) ON CONFLICT(period) DO UPDATE SET used=used+excluded.used WHERE used+excluded.used<=? RETURNING used',
      )
      .get(period, bound, limit)
    if (!row) return null
    let settled = false
    return (usage) => {
      if (settled || !Number.isSafeInteger(usage) || usage < 1) return
      settled = true
      db.prepare('UPDATE spend SET used=used+? WHERE period=?').run(usage - bound, period)
    }
  }
  return { reserve, available }
}

export function safeInput(raw) {
  // Positive vocabulary filter. Unrecognised spans, including names, vanish before any outbound call.
  const allowed =
    /^(?:please|today|tomorrow|day|after|morning|afternoon|evening|in|the|deliver|delivery|come|kal|aaj|parso|subah|shaam|sham|dopahar|kar|do|bhej|आज|कल|परसों|सुबह|दोपहर|शाम|डिलीवरी|को|कर|दो|दीजिए|இன்று|நாளை|மறுநாள்|காலை|மதியம்|மாலை|வாருங்கள்|கொண்டு)$/u
  return normal(raw)
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean)
    .map((w) => (allowed.test(w) ? w : '[redacted]'))
    .join(' ')
    .slice(0, 300)
}
export function validateDraft(raw, fields) {
  if (typeof raw !== 'string' || raw.length > 1500) return false
  const body = raw.trim().match(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i)?.[1] ?? raw.trim()
  // Only flat, literal JSON string pairs. No escapes, duplicate keys or nested values.
  if (!/^\{\s*"[a-z]+"\s*:\s*"[^"\\]*"(?:\s*,\s*"[a-z]+"\s*:\s*"[^"\\]*")*\s*\}$/u.test(body))
    return false
  try {
    const pairs = [...body.matchAll(/"([a-z]+)"\s*:/g)]
    const result = JSON.parse(body)
    return (
      pairs.length === Object.keys(fields).length &&
      Object.keys(result).length === pairs.length &&
      Object.entries(fields).every(([k, v]) => result[k] === v)
    )
  } catch {
    return false
  }
}
export async function checkDraft(ml, s, record, raw, p, draft) {
  const masked = safeInput(raw)
  record.masked = masked
  if (!ml) return true
  const evidence = masked.split(' ').find((w) => periods[p.body.slot].test(w))
  const selection = schedule(masked, Date.now())
  if (!evidence || selection.date !== p.body.date || selection.slot !== p.body.slot) return false
  const expected = {
    intent: 'reattempt',
    language: s.lang,
    date: p.body.date,
    slot: p.body.slot,
    evidence,
    draft,
  }
  const result = await ml.ask(
    JSON.stringify({
      task: 'Check this one customer request. Return exactly the candidate as flat JSON only when the original wording supports all fields. Otherwise return {}.',
      input: masked,
      detected: record.detected,
      preferred: s.lang,
      allowed: ['reattempt', 'clarify'],
      candidate: expected,
    }),
  )
  if (result == null) {
    record.fallback = true
    return false
  }
  return validateDraft(result, expected)
}
export function audioReady(env, budget) {
  return Boolean(
    env.CF_API_TOKEN && /^[a-f0-9]{32}$/i.test(env.CF_ACCOUNT_ID) && budget.available('audio'),
  )
}
export function wav(pcm) {
  const b = Buffer.alloc(pcm.length + 44)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24)
  b.writeUInt32LE(32000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(pcm.length, 40)
  pcm.copy(b, 44)
  return b
}
export async function transcribe(pcm, consent, env, budget, request = fetch) {
  if (!consent || !audioReady(env, budget)) throw Error('Text required')
  // Accept only raw mono signed PCM16 at 16 kHz. No client-controlled container duration.
  if (pcm.length > 384000 || pcm.length % 2 || pcm.length < 6400) throw Error('Invalid audio')
  let voiced = 0
  for (let i = 0; i < pcm.length; i += 2) if (Math.abs(pcm.readInt16LE(i)) > 450) voiced++
  if (voiced < 300) return null
  if (!budget.reserve('audio')) throw Error('Text required')
  const r = await request(
    'https://api.cloudflare.com/client/v4/accounts/' +
      env.CF_ACCOUNT_ID +
      '/ai/run/@cf/openai/whisper-large-v3-turbo',
    {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      headers: { Authorization: 'Bearer ' + env.CF_API_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio: wav(pcm).toString('base64'), task: 'transcribe', vad_filter: true }),
    },
  )
  if (!r.ok) throw Error('Text required')
  const result = (await r.json()).result
  if (!result?.text?.trim() || result.text.length > 1000) return null
  const detected = String(result.transcription_info?.language || '').toLowerCase()
  const confidence = result.transcription_info?.language_probability
  const supported = ['hi', 'ta', 'en', 'hindi', 'tamil', 'english'].includes(detected)
  const uncertain =
    !supported ||
    !Number.isFinite(confidence) ||
    confidence < 0.8 ||
    confidence > 1 ||
    result.segments?.some((x) => x.no_speech_prob > 0.45 || x.avg_logprob < -1) === true
  return {
    text: result.text.trim(),
    detected: supported ? detected : 'unknown',
    confidence: confidence ?? null,
    uncertain,
  }
}
export function voiceRecord(id, text, opts, s) {
  return {
    id,
    original: text,
    masked: null,
    detected: opts.detected || language(normal(text), s.lang).lang || 'unknown',
    confidence: opts.confidence ?? null,
    translation: null,
    preferred: s.lang,
    intent: null,
    workflow: s.phase,
    final: null,
    playback: 'text',
  }
}
