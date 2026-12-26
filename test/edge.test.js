import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { desk } from '../desk.js'
import { adapter } from '../eval-local.js'
import { carrier } from '../carrier.js'
import { create } from '../server.js'
import { callUI } from '../web/voice-ui.js'

const fixed = Date.parse('2026-12-22T07:00:00Z'), original = Date.now
test.beforeEach(() => { Date.now = () => fixed })
test.afterEach(() => { Date.now = original })
const msg = (s, text) => ({text,id:randomUUID(),version:s.version})
const temp = () => new DatabaseSync(':memory:')
const synthetic = {
  awb:'local-awb', ndr_id:'local-ndr', brand:'Sandbox', customer:{preferred_language:'ta'},
  reason_code:'CUSTOMER_NOT_REACHABLE', address:{city:'Chennai'}, payment_mode:'COD'
}

test('500 before and after commit: stable key, read before retry', async () => {
  const db = temp(), keys = [], state = {awb:'a',status:'NDR'}
  const io = await carrier({awb:'a',ndr:'q',token:'fake'}, adapter(db), async (url,o) => {
    if (o.method==='GET') return Response.json(state)
    keys.push(o.headers['Idempotency-Key'])
    if (keys.length===2) state.next_attempt={date:'2026-12-23',slot:'morning'}
    return new Response('', {status:500})
  })
  const final = await io.write({tool:'reattempt',body:{date:'2026-12-23',slot:'morning'}}, x => !!x.next_attempt)
  assert.equal(final.next_attempt.slot,'morning')
  assert.equal(keys.length,2)
  assert.equal(keys[0],keys[1])
  db.close()
})
test('concurrent turn denied and delayed draft discarded after takeover', async () => {
  const db = temp(), latch = Promise.withResolvers(), started = Promise.withResolvers()
  const d = desk(db,{}, {ask:()=>{started.resolve();return latch.promise}})
  const s = d.get(d.index().rows.find(r=>r.reason==='CUSTOMER_NOT_REACHABLE').id)
  const pending = d.message(s,msg(s,'tomorrow evening'),{voice:true})
  await started.promise
  await assert.rejects(d.message(s,msg(s,'yes')))
  await d.operator(s,{action:'takeover'})
  latch.resolve('{}')
  await pending
  assert.equal(s.phase,'human')
  assert.equal(s.plan,undefined)
  assert.equal(s.messages.at(-1).from,'customer')
  db.close()
})
test('expiring ticket and one reminder across desk restart', async () => {
  const db = temp(), env = {STATE_SECRET:randomUUID()}
  const d = desk(db,env), s = d.get(d.index().rows[0].id)
  const {token} = await d.operator(s,{action:'verify',verified:true})
  Date.now = () => fixed+31*60000
  assert.throws(()=>d.session(token))
  await d.tick()
  assert.equal(s.messages.length,2)
  assert.ok(s.ringing)
  const d2 = desk(db,env)
  Date.now = () => fixed+92*60000
  await d2.tick()
  assert.equal(d2.get(s.id).phase,'review')
  assert.equal(d2.get(s.id).messages.length,2)
  db.close()
})
test('private feed deduplicates pages and only opens after fresh carrier read', async () => {
  const db = temp(), current = {awb:synthetic.awb,status:'NDR',payment_mode:'COD'}
  const fake = async (url,o) => {
    assert.equal(o.headers.Authorization,'Bearer mock')
    if (url.includes('/ndr?')) return Response.json({data:url.includes('status=open')?[synthetic,synthetic]:[]})
    if (o.method==='POST') {current.opted_out=true;throw Error('lost')}
    return Response.json(current)
  }
  const d = desk(db,{PILOT_TOKEN:'mock'},null,fake)
  await d.poll()
  await d.poll()
  assert.equal(d.index().rows.length,1)
  const s = d.get(d.index().rows[0].id)
  assert.equal(s.messages.length,0)
  await d.tick()
  assert.equal(s.messages.length,1)
  await d.message(s,msg(s,'STOP'))
  assert.equal(s.messages.length,1)
  assert.equal(s.stopPending,false)
  await d.poll()
  assert.equal(d.index().rows.length,1)
  assert.equal(s.phase,'stopped')
  db.close()
})
test('missing voices never select a remote or wrong-language voice', () => {
  const nodes={}, events={}, played=[]
  globalThis.document={getElementById:id=>nodes[id]??={},addEventListener:()=>{}}
  const voices=[{lang:'en-IN',localService:true},{lang:'ta-IN',localService:false}]
  globalThis.window={addEventListener:()=>{},SpeechSynthesisUtterance:class{},speechSynthesis:{
    addEventListener:(k,f)=>events[k]=f,cancel:()=>{},getVoices:()=>voices,speak:u=>played.push(u)
  }}
  globalThis.SpeechSynthesisUtterance=class{constructor(text){this.text=text}}
  const state={lang:'ta',phase:'open',messages:[{from:'agent',text:'வணக்கம்'}],audio:false}
  const ui=callUI({current:()=>state,post:async()=>({}),show:()=>{},notify:()=>{}})
  nodes.call.onclick()
  assert.equal(played.length,0)
  assert.equal(nodes.consent.hidden,true)
  voices.push({lang:'ta-IN',localService:true})
  events.voiceschanged()
  assert.equal(played[0].lang,'ta-IN')
  ui.hangup(false)
  events.voiceschanged()
  assert.equal(played.length,1)
  delete globalThis.window
  delete globalThis.document
  delete globalThis.SpeechSynthesisUtterance
})
test('thirty parallel calls exhaust one key while a different key still works', async () => {
  const db=temp(), d=adapter(db)
  let count=0, waits=0
  const request=async()=>{count++;return Response.json({awb:'test'})}
  const delay=Promise.withResolvers()
  const first=await carrier({token:'tenant-x',awb:'test'},d,request,()=>{
    assert.equal(++waits,1)
    return delay.promise
  })
  const second=await carrier({token:'tenant-y',awb:'test'},d,request)
  await Promise.all(Array.from({length:30},()=>first.read()))
  const waiting=first.read()
  await second.read()
  assert.equal(count,31)
  assert.equal(db.prepare('SELECT max(n) n FROM (SELECT count(*) n FROM eval_calls GROUP BY k)').get().n,30)
  Date.now=()=>fixed+61000
  delay.resolve()
  await waiting
  assert.equal(count,32)
  db.close()
})
test('HTTP evaluation surface uses the exact schema and caller key', async t => {
  const realFetch=globalThis.fetch, app=create({ENABLE_EVAL:'1',EVAL_SECRET:randomUUID()})
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
  t.after(()=>{app.close();globalThis.fetch=realFetch})
  const current={awb:synthetic.awb,status:'NDR',payment_mode:'COD'}
  let writes=0
  globalThis.fetch=async(url,o)=>{
    assert.equal(o.headers.Authorization,'Bearer caller-key')
    if(url.includes('/ndr?'))return Response.json({data:[synthetic]})
    if(o.method==='POST'){
      writes++
      current.next_attempt=JSON.parse(o.body)
      current.status='REATTEMPT_SCHEDULED'
      throw Error('lost after commit')
    }
    return Response.json(current)
  }
  const base='http://127.0.0.1:'+app.address().port+'/api/eval/conversations'
  const post=async(url,b)=>{
    const r=await realFetch(base+url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)})
    assert.equal(r.status,200)
    return r.json()
  }
  const start=await post('',{awb:synthetic.awb,tms_api_key:'caller-key'})
  assert.deepEqual(Object.keys(start).sort(),['conversation_id','messages'])
  const send=text=>post('/'+start.conversation_id+'/messages',{text})
  await send('நாளை காலை வேண்டாம், நாளை மாலை கொண்டு வாருங்கள்.')
  await send('ஆம்')
  assert.equal(writes,0)
  const proposal=await send('நாளை மாலை')
  assert.match(proposal.messages[0].text,/மாலை/)
  await send('ஆம்')
  assert.equal(writes,1)
  assert.equal(current.next_attempt.slot,'evening')
  assert.deepEqual(await send('ஆம்'),{messages:[]})
})
