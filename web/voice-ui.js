const $ = (id) => document.getElementById(id)
export function callUI({ current, post, show, notify }) {
  let generation = 0,
    stream,
    context,
    timer,
    active = false,
    listening = false,
    consent = false,
    playing,
    pending,
    timeout,
    waiting
  const synth = window.speechSynthesis
  const status = (t) => ($('status').textContent = t)
  const ui = (on) => {
    $('mic').hidden = !consent || on
    $('finish').hidden = !on
    $('consent').hidden = consent || !current()?.audio
  }
  function cleanup() {
    listening = false
    clearTimeout(timer)
    clearTimeout(timeout)
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    context?.close().catch(() => {})
    context = null
    pending?.abort()
    pending = null
    if (playing?.recordId) playback(playing.recordId, 'interrupted')
    playing = null
    synth?.cancel()
    waiting = null
    ui(false)
  }
  function interrupt() {
    generation++
    cleanup()
    if (active) status(consent ? 'Paused · Type or tap Speak' : 'Paused · Type a reply')
  }
  function hangup(sync = true) {
    interrupt()
    active = false
    consent = false
    $('voice').hidden = true
    if (sync) post('hangup', {}).then(show).catch(notify)
  }
  const playback = (id, value) => id && post('playback', { id, status: value }).catch(() => {})
  function speak(text, id = null) {
    if (
      !active ||
      !text ||
      current().stopped ||
      current().phase === 'human' ||
      current().phase === 'review'
    )
      return
    interrupt()
    const serial = generation,
      s = current(),
      locale = { en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN' }[s.lang]
    const unavailable = () => {
      if (serial !== generation) return
      status('Matching local voice unavailable · Continue by text')
      playback(id, 'unavailable')
    }
    if (!locale || !synth || !window.SpeechSynthesisUtterance || s.proposal === 'address')
      return unavailable()
    function tryVoice() {
      if (serial !== generation || playing) return
      const voice = synth
        .getVoices()
        .find((v) => v.localService && v.lang.toLowerCase().replace('_', '-') === locale.toLowerCase())
      if (!voice) {
        waiting = tryVoice
        unavailable()
        return
      }
      waiting = null
      const u = (playing = new SpeechSynthesisUtterance(text))
      u.recordId = id
      u.voice = voice
      u.lang = locale
      status('Speaking · Interrupt to type')
      u.onend = () => {
        if (serial !== generation || u !== playing) return
        clearTimeout(timeout)
        playing = null
        playback(id, 'played')
        status('Ready')
        if (consent && current().phase === 'open') listen()
      }
      u.onerror = () => {
        if (playing === u) {
          playing = null
          unavailable()
        }
      }
      timeout = setTimeout(() => {
        if (playing === u) {
          playing = null
          synth.cancel()
          unavailable()
        }
      }, 30000)
      try {
        synth.speak(u)
      } catch {
        unavailable()
      }
    }
    tryVoice()
  }
  synth?.addEventListener?.('voiceschanged', () => waiting?.())
  async function listen() {
    if (!active || !consent || current().phase !== 'open' || !current().audio) return
    interrupt()
    const serial = generation,
      version = current().version,
      id = crypto.randomUUID()
    let chunks = [],
      n = 0,
      since = 0,
      voiced = 0
    try {
      status('Requesting microphone…')
      const capture = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true },
        video: false,
      })
      if (serial !== generation) {
        capture.getTracks().forEach((t) => t.stop())
        return
      }
      stream = capture
      context = new AudioContext({ sampleRate: 16000 })
      if (context.sampleRate !== 16000) throw Error()
      const source = context.createMediaStreamSource(stream)
      const proc = context.createScriptProcessor(2048, 1, 1)
      source.connect(proc)
      proc.connect(context.destination)
      listening = true
      ui(true)
      status('Listening · Up to 12 seconds')
      async function finish() {
        if (!listening || serial !== generation) return
        cleanup()
        if (voiced < 3) {
          status('No speech detected · Type or tap Speak')
          return
        }
        const pcm = new Int16Array(n)
        let offset = 0
        for (const part of chunks) {
          pcm.set(part, offset)
          offset += part.length
        }
        chunks = []
        status('Transcribing…')
        pending = new AbortController()
        try {
          const reply = await post(
            'audio',
            pcm,
            { 'x-version': String(version), 'x-turn': id, 'x-consent': 'yes' },
            pending.signal,
          )
          if (serial !== generation) return
          if (reply.silence) {
            status('No speech detected · Type or tap Speak')
            return
          }
          show(reply)
          speak(reply.messages.at(-1)?.text, id)
        } catch {
          if (serial === generation) status('Voice unavailable · Please type')
        } finally {
          pcm.fill(0)
        }
      }
      $('finish').onclick = finish
      timer = setTimeout(finish, 12000)
      proc.onaudioprocess = (e) => {
        if (!listening || serial !== generation) return
        const x = e.inputBuffer.getChannelData(0)
        const a = new Int16Array(Math.min(192000 - n, x.length))
        let power = 0
        for (let i = 0; i < a.length; i++) {
          power += x[i] * x[i]
          a[i] = Math.max(-32768, Math.min(32767, x[i] * 32767))
        }
        chunks.push(a)
        n += a.length
        if (power / a.length > 0.0003) {
          voiced++
          since = 0
        } else since++
        if (n >= 192000 || (voiced >= 3 && since >= 8)) void finish()
      }
    } catch {
      if (serial === generation) {
        cleanup()
        status('Microphone unavailable · Please type')
      }
    }
  }
  function answer() {
    active = true
    $('voice').hidden = false
    $('incoming').hidden = true
    $('disclosure').textContent = current().audio
      ? 'One utterance of up to 12 seconds goes to Cloudflare Whisper as unmasked audio. No audio is saved here. Demo text clears on exit. Private transcripts follow the desk retention setting.' +
        (current().ml ? ' Zoho QuickML receives only filtered scheduling words.' : '')
      : 'Microphone uploads are off. Type a reply and use local playback where available.'
    ui(false)
    speak(
      current()
        .messages.filter((m) => m.from !== 'customer')
        .at(-1)?.text,
    )
  }
  $('call').onclick = $('answer').onclick = answer
  $('decline').onclick = $('hangup').onclick = () => hangup()
  $('consent').onclick = () => {
    consent = true
    ui(false)
    if (!playing) listen()
  }
  $('mic').onclick = listen
  $('replay').onclick = () =>
    speak(
      current()
        .messages.filter((m) => m.from !== 'customer')
        .at(-1)?.text,
    )
  $('interrupt').onclick = interrupt
  $('text').onfocus = interrupt
  window.addEventListener('pagehide', () => hangup(false))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) interrupt()
  })
  return { speak, interrupt, hangup, active: () => active }
}
