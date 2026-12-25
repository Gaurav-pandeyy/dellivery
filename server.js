import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { adapter } from './eval-local.js'
import { evalHooks } from './eval-hooks.js'
import { desk } from './desk.js'
import { limits, audioReady, transcribe } from './voice.js'
import { quickML } from './zoho.js'

function equal(a, b) {
  const x = Buffer.from(a || ''),
    y = Buffer.from(b || '')
  return x.length === y.length && y.length > 0 && timingSafeEqual(x, y)
}
function reject(status = 400) {
  throw Object.assign(Error('Invalid request'), { status })
}
async function read(req, cap) {
  const chunks = []
  let n = 0
  for await (const part of req) {
    n += part.length
    if (n > cap) reject(413)
    chunks.push(part)
  }
  return Buffer.concat(chunks)
}
const assets = {
  '/': 'index.html',
  '/chat': 'index.html',
  '/ops': 'index.html',
  '/app.js': 'app.js',
  '/voice-ui.js': 'voice-ui.js',
  '/style.css': 'style.css',
  '/mark.svg': 'mark.svg',
}
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
export function create(env = process.env, request = fetch) {
  const local = !env.PILOT_TOKEN && !env.OPS_PASSWORD && (!env.HOST || env.HOST === '127.0.0.1')
  if (!local && (!env.OPS_PASSWORD || env.OPS_PASSWORD.length < 16 || !(env.STATE_SECRET?.length >= 32)))
    throw Error('Set OPS_PASSWORD and STATE_SECRET first')
  if (env.ENABLE_EVAL === '1' && !(env.EVAL_SECRET?.length >= 32)) throw Error('Set EVAL_SECRET first')
  if (env.PILOT_TOKEN && (!env.DB_FILE || env.DB_FILE === ':memory:'))
    throw Error('Persistent storage required')
  if (env.DB_FILE && env.DB_FILE !== ':memory:' && !(env.STATE_SECRET?.length >= 32))
    throw Error('Persistent storage requires STATE_SECRET')
  if (
    (env.QUICKML_FREE_ONLY === '1' || env.WHISPER_APPROVED === '1') &&
    (!env.DB_FILE || env.DB_FILE === ':memory:')
  )
    throw Error('Provider limits require durable storage')
  const db = new DatabaseSync(env.DB_FILE || ':memory:')
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;')
  const budget = limits(db, env)
  const ml = quickML(env, request, Date.now, budget)
  const inbox = desk(db, env, ml, request)
  const evalEnv = { DB: adapter(db), ENABLE_EVAL: env.ENABLE_EVAL, EVAL_SECRET: env.EVAL_SECRET }
  const allowed = audioReady(env, budget)
  const timers = [],
    recordings = new Set()
  const schedule = (fn, ms) => timers.push(setInterval(() => void fn().catch(() => {}), ms).unref())
  schedule(inbox.tick, 15000)
  schedule(inbox.poll, 300000)
  schedule(async () => {
    db.exec(
      'CREATE TABLE IF NOT EXISTS eval_chat(id TEXT PRIMARY KEY, payload TEXT, expires INTEGER, lease TEXT, until_ms INTEGER)',
    )
    db.prepare('DELETE FROM eval_chat WHERE expires<=?').run(Date.now())
  }, 60000)
  void inbox.poll().then(inbox.tick)
  const server = http.createServer(async (req, res) => {
    const json = (o, status = 200) => {
      if (!res.writableEnded)
        res
          .writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
          .end(JSON.stringify(o))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    try {
      const path = new URL(req.url, 'http://localhost').pathname
      const get = req.method === 'GET'
      const ops = path === '/ops' || path.startsWith('/api/ops')
      if (
        ops &&
        !local &&
        !equal(
          req.headers.authorization,
          'Basic ' + Buffer.from('ops:' + env.OPS_PASSWORD).toString('base64'),
        )
      ) {
        res.setHeader('WWW-Authenticate', 'Basic realm="Dellivery ops"')
        return reject(401)
      }
      if (get && Object.hasOwn(assets, path)) {
        const name = assets[path]
        return res
          .writeHead(200, { 'Content-Type': types[name.split('.').at(-1)] + '; charset=utf-8' })
          .end(readFileSync(new URL('web/' + name, import.meta.url)))
      }
      if (get && path === '/api/health') return json({ ok: true })
      if (!get && req.method !== 'POST') reject(405)
      if (!get && req.headers['sec-fetch-site'] === 'cross-site') reject(403)
      const audio = path === '/api/customer/audio'
      if (
        !get &&
        !req.headers['content-type']?.startsWith(audio ? 'application/octet-stream' : 'application/json')
      )
        reject(415)
      if (path.startsWith('/api/eval/')) {
        if (env.ENABLE_EVAL !== '1') reject(404)
        const r = await evalHooks(
          new Request('http://localhost' + path, {
            method: req.method,
            body: get ? undefined : await read(req, 8192),
          }),
          evalEnv,
        )
        return json(await r.json(), r.status)
      }
      if (path === '/api/wake' && !get) {
        if (!env.WAKE_SECRET || !equal(req.headers.authorization, 'Bearer ' + env.WAKE_SECRET))
          reject(403)
        void inbox.poll()
        return json({ accepted: true }, 202)
      }
      const b = get || audio ? {} : JSON.parse((await read(req, 8192)).toString())
      if (!get && path === '/api/demo') return json({ token: inbox.demo(b.lang) })
      if (ops) {
        if (get && path === '/api/ops') return json(inbox.index())
        const id = path.match(/^\/api\/ops\/([a-f0-9]{24})$/)?.[1]
        if (!id) reject(404)
        const s = inbox.get(id)
        return json(get ? inbox.view(s, true) : await inbox.operator(s, b))
      }
      if (!path.startsWith('/api/customer')) reject(404)
      const token = req.headers['x-session']
      if (!token) reject(401)
      const s = inbox.session(token)
      const show = () => json({ ...inbox.view(s), audio: allowed, ml: Boolean(ml) })
      if (path === '/api/customer' && get) return show()
      if (get) reject(404)
      if (path === '/api/customer/end') {
        inbox.release(token)
        return json({ ok: true })
      }
      if (path === '/api/customer/hangup') {
        inbox.interrupt(s)
        return show()
      }
      if (path === '/api/customer/playback') {
        const row = s.records.find((r) => r.id === b.id)
        if (row && ['played', 'interrupted', 'unavailable'].includes(b.status)) {
          row.playback = b.status
          inbox.save(s)
        }
        return json({ ok: true })
      }
      if (audio) {
        if (!allowed || s.phase !== 'open' || s.stopped || recordings.has(s.id)) reject(409)
        const v = Number(req.headers['x-version']),
          epoch = s.epoch,
          id = req.headers['x-turn']
        if (!/^[\da-f-]{36}$/.test(id) || v !== s.version || s.turnIds.includes(id)) reject(409)
        recordings.add(s.id)
        const bytes = await read(req, 384000).catch((e) => {
          recordings.delete(s.id)
          throw e
        })
        try {
          const result = await transcribe(
            bytes,
            req.headers['x-consent'] === 'yes',
            env,
            budget,
            request,
          )
          if (!result) return json({ silence: true })
          if (epoch !== s.epoch || s.phase !== 'open' || res.destroyed || inbox.session(token) !== s)
            reject(409)
          await inbox.message(
            s,
            { id, text: result.text, version: v },
            { ...result, audio: true, voice: true, active: () => !res.destroyed },
          )
          return show()
        } finally {
          bytes.fill(0)
          recordings.delete(s.id)
        }
      }
      if (path === '/api/customer/message') {
        if (Object.keys(b).some((k) => !['id', 'text', 'version', 'voice'].includes(k))) reject(400)
        await inbox.message(s, b, { voice: b.voice === true, active: () => !res.destroyed })
        return show()
      }
      reject(404)
    } catch (e) {
      const code = e.status || 400
      json(
        {
          error:
            code === 409
              ? 'Conversation changed. Refresh before continuing.'
              : code === 401
                ? 'Sign in required.'
                : 'Request unavailable. Please use text or contact support.',
        },
        code,
      )
    }
  })
  server.on('close', () => {
    timers.forEach(clearInterval)
    ml?.stop()
    db.close()
  })
  return server
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  const port = Number(process.env.PORT || 3000)
  create().listen(port, process.env.HOST || '127.0.0.1', () =>
    console.log('Dellivery desk listening on port ' + port),
  )
}
