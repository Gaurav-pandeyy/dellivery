import { callUI } from './voice-ui.js'
const $ = (id) => document.getElementById(id)
if (location.pathname !== '/') $('reviewLink').hidden = true
const el = (tag, text, cls) => {
  const n = document.createElement(tag)
  n.textContent = text || ''
  if (cls) n.className = cls
  return n
}
const reason = {
  CUSTOMER_NOT_REACHABLE: 'Unreachable',
  FUTURE_DELIVERY_REQUESTED: 'Later delivery',
  COD_NOT_READY: 'Cash unavailable',
  ADDRESS_ISSUE: 'Address issue',
  CUSTOMER_REFUSED: 'Refused',
}
const lang = { en: 'English', hi: 'हिन्दी', hinglish: 'Hinglish', ta: 'தமிழ்' }
const time = (ms) =>
  new Date(ms).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
  })
let noticeTimer
function notify(e) {
  $('notice').textContent = e.message || String(e)
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => ($('notice').textContent = ''), 6000)
}
async function api(path, body, headers = {}, signal) {
  const prefix = location.pathname.startsWith('/review') ? '/review/api/' : '/api/'
  const r = await fetch(prefix + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body && {
        'Content-Type': body instanceof Int16Array ? 'application/octet-stream' : 'application/json',
      }),
      ...headers,
    },
    body: body instanceof Int16Array ? body : body ? JSON.stringify(body) : undefined,
    signal,
    cache: 'no-store',
  })
  if (path === 'customer/speech' && r.ok) return r.blob()
  const data = await r.json()
  if (!r.ok) throw Error(data.error || 'Unavailable')
  return data
}
function bubbles(node, messages, ops) {
  const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 40
  node.replaceChildren()
  for (const { from, text, at } of messages) {
    const own = (from === 'customer') !== ops
    const n = el('div', text, 'bubble' + (own ? ' mine' : ''))
    n.append(
      el(
        'small',
        { customer: 'Customer', agent: 'Dellivery', ops: 'Operator' }[from] + ' · ' + time(at) + ' IST',
      ),
    )
    node.append(n)
  }
  if (atEnd || !node.dataset.open) node.scrollTop = node.scrollHeight
  node.dataset.open = '1'
}
function operations() {
  $('desk').hidden = false
  const reviewMode = location.pathname.startsWith('/review')
  $('title').textContent = reviewMode ? 'Ops demo' : 'Operations'
  $('nav').textContent = 'Practice chat'
  $('nav').href = '/'
  let data,
    selected,
    history = false,
    limit = 50,
    seq = 0,
    current
  for (const [id, label] of Object.entries(reason)) $('reason').append(new Option(label, id))
  function list() {
    const q = $('search').value.toLowerCase()
    const rows = data.rows.filter(
      (r) =>
        (r.ref + ' ' + r.brand).toLowerCase().includes(q) &&
        (!$('phase').value || r.phase === $('phase').value) &&
        (!$('reason').value || r.reason === $('reason').value),
    )
    $('count').textContent = '· ' + rows.length
    $('list').replaceChildren()
    $('more').hidden = rows.length <= limit
    if (!rows.length) $('list').append(el('p', 'No matching shipments', 'actions'))
    for (const r of rows.slice(0, limit)) {
      const n = el('button', '', 'shipment' + (selected === r.id ? ' active' : ''))
      const first = el('span', '', 'row')
      first.append(el('strong', r.ref), el('span', r.phase, 'badge ' + r.phase))
      n.append(
        first,
        el('span', r.brand + ' · ' + reason[r.reason] + ' · ' + (lang[r.lang] || 'English'), 'meta'),
      )
      n.onclick = () => {
        selected = r.id
        history = false
        current = null
        $('identity').hidden = $('customerLink').hidden = true
        $('customerLink').removeAttribute('href')
        delete $('conversation').dataset.open
        list()
        detail().catch(notify)
        if (innerWidth < 820) $('details').scrollIntoView({ behavior: 'smooth' })
      }
      $('list').append(n)
    }
  }
  function draw(s) {
    current = s
    const status = s.delivered
      ? 'Delivered'
      : {
          reattempt: 'Re-attempt scheduled',
          rto: 'Return confirmed',
          'payment-mode': 'Link requested',
          address: 'Address updated',
          'opt-out': 'Opted out',
        }[s.outcome] || reason[s.reason]
    const row = el('div', '', 'row')
    row.append(el('h2', s.reference + ' · ' + s.brand), el('span', s.phase, 'badge ' + s.phase))
    $('details').replaceChildren(
      row,
      el(
        'p',
        status + ' · ' + (lang[s.lang] || 'English') + (s.pending ? ' · Verify carrier outcome' : ''),
        'meta',
      ),
    )
    $('thread').classList.toggle('selected', !history)
    $('history').classList.toggle('selected', history)
    if (history) {
      $('conversation').replaceChildren(
        ...s.events.map(({ event, at }) => {
          const x = el('div', '', 'event')
          x.append(el('small', time(at) + ' IST'), el('span', event))
          return x
        }),
      )
    } else bubbles($('conversation'), s.messages, true)
    const done = s.stopped || ['closed', 'queued'].includes(s.phase)
    $('verify').hidden = $('take').hidden = done
    $('manual').hidden = s.phase !== 'human'
    $('take').textContent = s.phase === 'human' ? 'Resume automation' : 'Take over'
    $('check').hidden = !data.real
    $('delivered').hidden = data.real || !s.booking || s.delivered
    if (done) $('customerLink').hidden = $('identity').hidden = true
  }
  async function detail() {
    const id = selected
    if (!id) return
    const s = await api('ops/' + id)
    if (id === selected) draw(s)
  }
  async function refresh() {
    const ticket = ++seq
    const d = await api('ops')
    if (ticket !== seq) return
    data = d
    $('mode').textContent =
      (reviewMode ? 'REVIEW DEMO · FICTIONAL RECORDS' : d.real ? 'TMS SANDBOX' : 'LOCAL SIMULATION') +
      '  /  ' +
      d.metrics.total.toLocaleString('en-IN') +
      ' REPORTS'
    $('sync').textContent = d.problem
      ? 'Sync incomplete · retrying'
      : d.polling
        ? 'Syncing carrier…'
        : 'Updated ' + time(Date.now()) + ' IST'
    const m = d.metrics
    $('metrics').replaceChildren(
      ...[
        ['Contacted', m.contacted],
        ['Resolved', m.resolved],
        ['Rescued', m.rescueRate == null ? '—' : m.rescueRate.toFixed(1) + '%'],
        ['Median resolution', m.median === null ? '—' : Math.round(m.median) + ' min'],
        ['Cost per rescue', m.perRescue === null ? '—' : '₹' + m.perRescue.toFixed(2)],
      ].map(([label, val]) => {
        const n = el('div', '', 'metric')
        n.append(el('span', label), el('strong', String(val)))
        return n
      }),
    )
    selected ??= d.rows[0]?.id
    list()
    await detail()
  }
  async function action(action, other = {}) {
    const id = selected
    if (!id || current?.id !== id) return
    try {
      const r = await api('ops/' + id, { action, ...other })
      if (id !== selected) return
      if (r.token) {
        $('identity').hidden = true
        $('customerLink').href = (location.pathname.startsWith('/review') ? '/review/chat#' : '/chat#') + r.token
        $('customerLink').hidden = false
      }
      await refresh()
    } catch (e) {
      notify(e)
    }
  }
  for (const id of ['phase', 'reason', 'search'])
    $(id).oninput = () => {
      limit = 50
      list()
    }
  $('more').onclick = () => {
    limit += 50
    list()
  }
  $('refresh').onclick = () => refresh().catch(notify)
  $('history').onclick = () => {
    history = true
    if (current) draw(current)
  }
  $('thread').onclick = () => {
    history = false
    if (current) draw(current)
  }
  $('take').onclick = () => action(current.phase === 'human' ? 'resume' : 'takeover')
  $('verify').onclick = () =>
    data.real ? ($('identity').hidden = false) : action('verify', { verified: true })
  $('issue').onclick = () => action('verify', { verified: true })
  $('cancel').onclick = () => ($('identity').hidden = true)
  $('delivered').onclick = () => action('deliver')
  $('check').onclick = () => action('check')
  $('manual').onsubmit = (e) => {
    e.preventDefault()
    action('reply', { template: $('template').value })
  }
  refresh().catch(notify)
  setInterval(() => {
    if (!document.hidden) refresh().catch(notify)
  }, 5000)
}
function customer() {
  let token = location.hash.slice(1),
    state = null,
    busy = false,
    turn = 0,
    clock,
    finishing = false
  history.replaceState(null, '', location.pathname)
  $('customer').hidden = false
  if (location.pathname === '/chat' || location.pathname === '/review/chat') $('nav').hidden = true
  const post = (path, b, h, signal) =>
    api('customer' + (path ? '/' + path : ''), b, { 'x-session': token, ...h }, signal)
  const voice = callUI({ current: () => state, post, show, notify, send: (text, uncertain) => send(text, true, uncertain) })
  function chip(label, value, dateLabel) {
    const b = el('button', label, 'outline')
    if (dateLabel) b.setAttribute('aria-label', dateLabel + ' · ' + label)
    b.onclick = () => send(value || label)
    $('choices').append(b)
  }
  let selectedDate
  function scheduleChoices(s, l) {
    const dates = [...new Set(s.windows.map(w => w.date))]
    if (!dates.length) return
    const choice = el('select')
    choice.setAttribute('aria-label', ['Delivery date', 'डिलीवरी की तारीख', 'Delivery date', 'விநியோக தேதி'][l])
    for (const date of dates) {
      const day = new Date(date).toLocaleDateString(['en-IN', 'hi-IN', 'en-IN', 'ta-IN'][l],
        { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
      choice.add(new Option(day, date))
    }
    choice.value = dates.includes(selectedDate) ? selectedDate : dates[0]
    $('choices').append(choice)
    function periods() {
      selectedDate = choice.value
      $('choices').querySelectorAll('button').forEach(b => b.remove())
      for (const w of s.windows.filter(w => w.date === selectedDate)) {
        const name = {
          morning: ['Morning', 'सुबह', 'Subah', 'காலை'],
          afternoon: ['Afternoon', 'दोपहर', 'Dopahar', 'மதியம்'],
          evening: ['Evening', 'शाम', 'Shaam', 'மாலை'],
        }[w.slot][l]
        chip(name, w.date + ' ' + name, choice.selectedOptions[0].text)
      }
    }
    choice.onchange = periods
    periods()
  }
  function show(s) {
    if (!token || finishing || s.version < state?.version) return
    if (state && (s.version !== state.version || s.lang !== state.lang) && voice.active())
      voice.interrupt(false)
    const update =
      state?.version !== s.version ||
      state?.messages.length !== s.messages.length ||
      state?.phase !== s.phase
    const windowsChanged = JSON.stringify(state?.windows) !== JSON.stringify(s.windows)
    const languageChanged = state?.lang !== s.lang
    state = s
    if ($('voiceLanguage')) {
      if (languageChanged || document.activeElement !== $('voiceLanguage'))
        $('voiceLanguage').value = s.lang
      $('voiceLanguage').disabled = s.phase !== 'open' || s.stopped
    }
    $('intro').hidden = true
    $('room').hidden = false
    const ended = s.stopped || s.phase === 'closed'
    $('subtitle').textContent =
      (s.demo ? 'Practice · ' : '') +
      (lang[s.lang] || 'English') +
      ' · ' +
      (s.stopped ? 'Opted out' : s.phase)
    if (update) bubbles($('messages'), s.messages, false)
    if ((s.stopped || ['human', 'review'].includes(s.phase)) && voice.active()) voice.hangup(false)
    $('call').hidden = voice.active() || ended || s.phase !== 'open'
    $('voiceHint').hidden = ended || s.phase !== 'open' || !(s.demo || s.practiceVoice) || voice.active()
    $('incoming').hidden = !s.ringing || voice.active()
    $('send').hidden = ended
    $('stop').hidden = s.stopped
    $('help').hidden = ended || s.phase !== 'open' || s.demo
    $('address').hidden = s.demo || s.phase !== 'open'
    if (s.phase !== 'open') $('addressForm').hidden = true
    if (!update && !windowsChanged) return
    $('choices').replaceChildren()
    if (s.phase !== 'open') return
    const l = Object.keys(lang).indexOf(s.lang)
    if (s.proposal) {
      chip(['Yes', 'हाँ', 'Haan', 'ஆம்'][l])
      chip(['No', 'नहीं', 'Nahi', 'இல்லை'][l])
    } else scheduleChoices(s, l)
  }
  async function sync() {
    if (busy || !token || finishing) return
    try {
      show(await post(''))
    } catch (e) {
      clearInterval(clock)
      voice.hangup(false)
      notify('Session unavailable. Ask the desk for a fresh link.')
    }
  }
  async function send(text, spoken = false, uncertain = false) {
    if (!text || !state || (busy && text !== 'STOP')) return
    const ticket = ++turn
    busy = true
    voice.interrupt(!spoken)
    const id = crypto.randomUUID()
    $('send').querySelector('button').disabled = true
    try {
      const r = await post('message', { id, text, version: state.version, voice: voice.active(), ...(uncertain && { uncertain: true }) })
      if (ticket !== turn || finishing) return
      show(r)
      if (!r.stopped && r.messages.at(-1)?.from === 'agent') voice.speak(r.messages.at(-1).text, id)
    } catch (e) {
      if (ticket === turn) notify(e)
    } finally {
      if (ticket === turn) {
        busy = false
        $('send').querySelector('button').disabled = false
      }
    }
  }
  $('voiceLanguage').onchange = () => {
    const value = $('voiceLanguage').value
    if (busy) {
      $('voiceLanguage').value = state.lang
      return
    }
    void send({ en: 'English', hi: 'Hindi', hinglish: 'Hinglish', ta: 'Tamil' }[value])
  }
  async function enter() {
    await sync()
    if (state) clock = setInterval(sync, 3000)
  }
  $('start').onclick = async () => {
    try {
      token = (await api('demo', { lang: $('locale').value })).token
      await enter()
    } catch (e) {
      notify(e)
    }
  }
  $('send').onsubmit = (e) => {
    e.preventDefault()
    const t = $('text').value.trim()
    $('text').value = ''
    send(t)
  }
  $('help').onclick = () => send('human support')
  $('stop').onclick = () => send('STOP')
  $('address').onclick = () => {
    voice.interrupt()
    $('addressForm').hidden = false
  }
  $('back').onclick = () => ($('addressForm').hidden = true)
  $('addressForm').onsubmit = (e) => {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.target))
    if (/[,;]/.test(fields.landmark + fields.city))
      return notify('Please remove separators from the city and landmark.')
    send([fields.line1, 'landmark ' + fields.landmark, fields.city, fields.pincode].join(', '))
    e.target.reset()
    e.target.hidden = true
  }
  function exit() {
    if (!token || finishing) return
    finishing = true
    clearInterval(clock)
    voice.hangup(false)
    fetch(location.pathname.startsWith('/review') ? '/review/api/customer/end' : '/api/customer/end', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-session': token },
      body: '{}',
      keepalive: true,
    }).catch(() => {})
    token = ''
    state = null
    $('messages').replaceChildren()
  }
  $('exit').onclick = () => {
    exit()
    location.replace(location.pathname.startsWith('/review') ? '/review' : '/')
  }
  window.addEventListener('pagehide', exit)
  if (token) enter()
  else if (location.pathname === '/chat' || location.pathname === '/review/chat') {
    $('intro').hidden = true
    notify('A valid customer link is required.')
  }
}
if (location.pathname === '/ops' || location.pathname === '/review' || location.pathname === '/review/') operations()
else customer()
