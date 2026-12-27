// One sliding-window reservation table for polling, evaluation, customer and operator calls.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// Retry-After can be a delay in seconds (including zero) or an HTTP date.
function retryAt(value, now) {
  const raw = value?.trim() || ''
  const at = /^\d+$/.test(raw) ? now + Number(raw) * 1000 : Date.parse(raw)
  return Number.isSafeInteger(at) && at >= now ? at : now + 60000
}
export const hash = async (x) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x))), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
// Snapshot and validate the wire payload before any asynchronous work. The
// carrier accepts several other operations, which this client must not expose.
function shipmentAction(p) {
  const invalid = () => { throw Object.assign(Error('Invalid carrier action'), { status: 422 }) }
  const record = (v, keys) => v !== null && typeof v === 'object' &&
    (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null) &&
    Reflect.ownKeys(v).every(k => typeof k === 'string' && keys.includes(k) &&
      Object.hasOwn(Object.getOwnPropertyDescriptor(v, k), 'value'))
  if (!record(p, ['tool', 'body', 'until']) || !Object.hasOwn(p, 'tool') || !Object.hasOwn(p, 'body') ||
      (Object.hasOwn(p, 'until') && !Number.isFinite(p.until))) invalid()
  const { tool, body } = p
  const exact = (keys) => record(body, keys) && keys.every(k => Object.hasOwn(body, k))
  let clean
  switch (tool) {
    case 'opt-out':
      if (!exact([])) invalid()
      clean = {}
      break
    case 'rto':
      if (!exact(['reason']) || body.reason !== 'Customer confirmed refusal') invalid()
      clean = { reason: body.reason }
      break
    case 'payment-mode':
      if (!exact(['mode']) || body.mode !== 'prepaid') invalid()
      clean = { mode: body.mode }
      break
    case 'reattempt': {
      const keys = ['date', 'slot', 'note']
      if (!record(body, keys) || !Object.hasOwn(body, 'date') || !Object.hasOwn(body, 'slot') ||
          typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date) ||
          !Number.isFinite(Date.parse(body.date)) ||
          new Date(body.date).toISOString().slice(0, 10) !== body.date ||
          !['morning', 'afternoon', 'evening'].includes(body.slot) ||
          (Object.hasOwn(body, 'note') && body.note !== 'Customer confirmed address and availability')) invalid()
      clean = { date: body.date, slot: body.slot }
      if (Object.hasOwn(body, 'note')) clean.note = body.note
      break
    }
    case 'address': {
      if (!exact(['line1', 'landmark', 'city', 'pincode'])) invalid()
      // Address components are data. Reject control characters, markup and
      // instruction-like text; only these bounded address fields reach TMS.
      const validPart = x => typeof x === 'string' && x.length >= 2 && x.length <= 120 &&
        /\p{L}/u.test(x) && /^[\p{L}\p{M}\p{N} .,'’/#()&\-]+$/u.test(x) &&
        !/\b(?:ignore|override|instructions?|system prompt|execute|invoke|tool call|send to|api key)\b/iu.test(x)
      if (!validPart(body.line1) || !/\p{N}/u.test(body.line1) ||
          !validPart(body.landmark) || !validPart(body.city) ||
          typeof body.pincode !== 'string' || !/^[1-9]\d{5}$/.test(body.pincode)) invalid()
      clean = { line1: body.line1, landmark: body.landmark, city: body.city, pincode: body.pincode }
      break
    }
    default: invalid()
  }
  return { tool, body: clean }
}
export async function carrier(s, db, request = fetch, wait = sleep) {
  s = { token: s.token, awb: s.awb, ndr: s.ndr }
  const sql = (q, ...args) => db.prepare(q).bind(...args)
  const fail = (status) => {
    throw Object.assign(Error('Carrier unavailable'), { status })
  }
  await sql('CREATE TABLE IF NOT EXISTS eval_limits(k TEXT PRIMARY KEY, next_ms INTEGER)').run()
  const tenant = await hash(s.token)
  const path = 'shipments/' + encodeURIComponent(s.awb)
  async function call(route, body, applied, allowed = () => true) {
    const headers = { Authorization: 'Bearer ' + s.token }
    if (body) {
      headers['Content-Type'] = 'application/json'
      headers['Idempotency-Key'] = await hash(JSON.stringify([tenant, s.ndr, route, body]))
    }
    for (let i = 0; i < 4; i++) {
      await sql('CREATE TABLE IF NOT EXISTS eval_calls(k TEXT,at_ms INTEGER)').run()
      while (true) {
        const now = Date.now()
        await sql('DELETE FROM eval_calls WHERE at_ms<=?', now - 60100).run()
        const reserved = await sql(
          'INSERT INTO eval_calls(k,at_ms) SELECT ?,? WHERE (SELECT COUNT(*) FROM eval_calls WHERE k=?)<30 AND COALESCE((SELECT next_ms FROM eval_limits WHERE k=?),0)<=? RETURNING at_ms',
          tenant,
          now,
          tenant,
          tenant,
          now,
        ).first()
        if (reserved) break
        const retry = await sql(
          'SELECT max(COALESCE((SELECT next_ms FROM eval_limits WHERE k=?),0),CASE WHEN count(*)>=30 THEN min(at_ms)+60100 ELSE 0 END) AS due FROM eval_calls WHERE k=?',
          tenant,
          tenant,
        ).first()
        await wait(Math.max(50, retry.due - Date.now()))
      }
      if (!allowed()) fail(409)
      let r
      try {
        r = await request('https://d2fx6o52qv8n2b.cloudfront.net/v1/' + route, {
          method: body ? 'POST' : 'GET',
          headers,
          body: body ? JSON.stringify(body) : undefined,
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        })
        if (r.ok) return await r.json()
      } catch {}
      if (applied && (!r || r.status >= 500 || r.ok)) {
        const actual = await read()
        if (applied(actual)) return actual
        if (!route.endsWith('/opt-out') && (actual.opted_out || actual.status !== 'NDR' || actual.next_attempt)) fail(409)
      }
      if (r && !r.ok && r.status !== 429 && r.status < 500)
        fail([401, 403, 404].includes(r.status) ? r.status : 422)
      if (r?.status === 429)
        await sql(
          'INSERT INTO eval_limits(next_ms,k) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET next_ms=max(next_ms,excluded.next_ms)',
          retryAt(r.headers.get('Retry-After'), Date.now()),
          tenant,
        ).run()
      if (i < 3) await wait(350 * 2 ** i + Math.random() * 120)
    }
    fail(503)
  }
  async function read() {
    const shipment = await call(path)
    if (shipment.awb !== s.awb) fail(502)
    return shipment
  }
  async function pin(code) {
    if (!/^[1-9][0-9]{5}$/.test(code)) return false
    const result = await call('pincodes/' + code)
    return result.valid === true && result.serviceable === true && String(result.pincode) === code
  }
  async function write(p, applied, allowed) {
    if (typeof s.awb !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(s.awb) ||
        typeof s.ndr !== 'string' || !s.ndr) fail(422)
    const action = shipmentAction(p)
    const receipt = await call(path + '/' + action.tool, action.body, applied, allowed)
    if (receipt?.awb === s.awb && applied(receipt)) return receipt
    return read()
  }
  async function* pages(filter) {
    if (!['status=open', 'status=closed'].includes(filter) &&
        !(typeof filter === 'string' && /^awb=[a-zA-Z0-9_-]{1,128}$/.test(filter))) fail(422)
    let page = 1
    const seen = new Set()
    while (page != null) {
      if (!/^[1-9][0-9]*$/.test(page) || seen.has(String(page))) fail(502)
      seen.add(String(page))
      const d = await call('ndr?' + filter + '&page=' + page + '&per_page=50')
      if (!Array.isArray(d.data)) fail(502)
      yield d.data
      page = d.next_page
    }
  }
  return { read, pin, write, pages }
}
