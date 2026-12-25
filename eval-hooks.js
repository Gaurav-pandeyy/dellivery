import {carrier} from './carrier.js'
import {open,turn} from './flow.js'
// Portable handler for the evaluator. D1 or the local SQLite adapter owns state.
export async function evalHooks(req, env) {
  const response = (body, status = 200) =>
    Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
  const match = new URL(req.url).pathname.match(
    /^\/api\/eval\/conversations(?:\/([a-f0-9-]{36})\/messages)?$/,
  )
  if (env.ENABLE_EVAL !== '1' || !env.EVAL_SECRET || !match) return response({ error: 'Not found' }, 404)
  if (req.method !== 'POST') return response({ error: 'POST required' }, 405)
  const db = env.DB
  const sql = (q, ...args) => db.prepare(q).bind(...args)
  const bytes = (x) => new TextEncoder().encode(x)
  const digest = async (x) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(x)))
  const hex = (a) => Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('')
  const hash = async (x) => hex(await digest(x))
  const key = await crypto.subtle.importKey('raw', await digest(env.EVAL_SECRET), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ])
  const id = match[1] || crypto.randomUUID()
  const crypt = (iv) => ({ name: 'AES-GCM', iv, additionalData: bytes(id) })
  const fail = (status) => {
    throw Object.assign(Error(), { status })
  }
  let locked = false
  const lease = crypto.randomUUID()
  try {
    const raw = await req.text()
    if (raw.length > 4096) fail(400)
    let input
    try {
      input = JSON.parse(raw)
    } catch {
      fail(400)
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400)
    const start = !match[1]
    if (
      start
        ? Object.keys(input).length !== 2 ||
          typeof input.awb !== 'string' ||
          !/^[-_A-Za-z0-9]{1,128}$/.test(input.awb) ||
          typeof input.tms_api_key !== 'string' ||
          !/^\S{1,1024}$/.test(input.tms_api_key)
        : Object.keys(input).length !== 1 ||
          typeof input.text !== 'string' ||
          !input.text.trim() ||
          input.text.length > 1000
    )
      fail(400)
    await sql(
      'CREATE TABLE IF NOT EXISTS eval_chat(id TEXT PRIMARY KEY, payload TEXT, expires INTEGER, lease TEXT, until_ms INTEGER)',
    ).run()
    await sql('CREATE TABLE IF NOT EXISTS eval_limits(k TEXT PRIMARY KEY, next_ms INTEGER)').run()
    await sql('DELETE FROM eval_chat WHERE expires<?', Date.now()).run()
    let s
    if (start) {
      s = { awb: input.awb, token: input.tms_api_key }
    } else {
      const row = await sql(
        'UPDATE eval_chat SET lease=?, until_ms=? WHERE id=? AND until_ms<? RETURNING payload',
        lease,
        Date.now() + 180000,
        id,
        Date.now(),
      ).first()
      if (!row) fail((await sql('SELECT id FROM eval_chat WHERE id=?', id).first()) ? 409 : 404)
      locked = true
      const [iv, data] = JSON.parse(row.payload)
      s = JSON.parse(
        new TextDecoder().decode(
          await crypto.subtle.decrypt(crypt(Uint8Array.from(iv)), key, Uint8Array.from(data)),
        ),
      )
    }
    const store = async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = await crypto.subtle.encrypt(crypt(iv), key, bytes(JSON.stringify(s)))
      const payload = JSON.stringify([[...iv], [...new Uint8Array(data)]])
      if (start)
        await sql("INSERT INTO eval_chat VALUES(?,?,?,'',0)", id, payload, Date.now() + 86400000).run()
      else {
        const saved = await sql(
          'UPDATE eval_chat SET payload=? WHERE id=? AND lease=? RETURNING id',
          payload,
          id,
          lease,
        ).first()
        if (!saved) fail(409)
      }
    }
    // Await the entire turn before finally releases its lease, including encryption,
    // carrier reconciliation and the conditional state update for every reply.
    return await handleTurn()
    async function handleTurn() {
      const io=await carrier(s,db)
      io.save=store
      let text
      if (start) {
        let event
        for await(const page of io.pages('awb='+encodeURIComponent(s.awb))){
          event=page.find(x=>x.awb===s.awb)
          if(event)break
        }
        if(!event?.ndr_id)fail(404)
        text=open(s,event,await io.read())
      }else{
        text=await turn(s,input.text,io)
      }
      await store()
      return response({ ...(start ? { conversation_id: id } : {}), messages: text ? [{ text }] : [] })
    }
  } catch (e) {
    const status = e.status || 503
    return response(
      {
        error:
          status === 400
            ? 'Invalid request'
            : status === 404
              ? 'Not found'
              : status === 409
                ? 'Conversation busy'
                : 'Unable to verify shipment',
      },
      status,
    )
  } finally {
    if (locked)
      await sql("UPDATE eval_chat SET lease='',until_ms=0 WHERE id=? AND lease=?", id, lease).run()
  }
}
