const $ = (id) => document.getElementById(id)
export function callUI({ current, post, show, notify }) {
  let generation = 0, active = false, playing, pending, waiting, timer, audio, audioContext, source, objectUrl
  let consent = false, stream, captureContext, listening = false, recordId
  const playback = (id, status) => { if (id) post('playback', { id, status }).catch(() => {}) }
  const synth = window.speechSynthesis
  const status = (text) => {
    $('status').textContent = text
    ui()
  }
  const completed = () => current()?.phase === 'closed'
  const readyStatus = () => completed() ? 'Complete · Replay or hang up' : 'Ready · Type or tap a reply'
  function ui() {
    const canListen = current()?.phase === 'open' && !current()?.stopped && current()?.audio
    $('mic').hidden = !consent || listening || !canListen
    $('finish').hidden = !listening || !canListen
    $('consent').hidden = consent || !canListen
    $('disclosure').hidden = completed()
  }
  function cleanup() {
    clearTimeout(timer)
    listening = false
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    captureContext?.close().catch(() => {})
    captureContext = null
    pending?.abort()
    pending = null
    waiting = null
    const utterance = playing
    playing = null
    if (utterance) synth?.cancel()
    if (source) {
      source.onended = null
      try { source.stop() } catch {}
      source = null
    }
    if (audio) {
      audio.onended = audio.onerror = null
      audio.pause()
      audio.removeAttribute?.('src')
      audio = null
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl = null
    ui()
  }
  function interrupt() {
    generation++
    if (recordId) playback(recordId, 'interrupted')
    recordId = null
    cleanup()
    if (active) status(completed() ? readyStatus() : 'Paused · Type or tap a reply')
  }
  function hangup(sync = true) {
    interrupt()
    active = false
    consent = false
    audioContext?.close().catch(() => {})
    audioContext = null
    $('voice').hidden = true
    if (sync) post('hangup', {}).then(show).catch(notify)
  }
  function safe(s) {
    return s && !s.stopped && ['open', 'closed'].includes(s.phase) && s.proposal !== 'address'
  }
  function speak(text, id = null) {
    if (!active) return
    interrupt()
    const serial = generation, s = current()
    recordId = id
    if (!safe(s)) {
      recordId = null
      playback(id, 'unavailable')
      status(completed() ? 'Readout unavailable · Replay or hang up' : 'Readout unavailable · Continue by text')
      return
    }
    // Older local-only callers may supply plain text. Server states explicitly supply
    // speechText (including an empty string when readout is unsafe).
    const speech = Object.hasOwn(s, 'speechText') ? s.speechText :
      s.lang === 'hinglish' ? '' : text
    if (!speech) {
      recordId = null
      playback(id, 'unavailable')
      status(completed() ? 'Readout unavailable · Replay or hang up' : 'Readout unavailable · Continue by text')
      return
    }
    const locale = { en: 'en-IN', hi: 'hi-IN', hinglish: 'hi-IN', ta: 'ta-IN' }[s.lang]
    const valid = () => active && serial === generation && current()?.version === s.version &&
      current()?.lang === s.lang && safe(current()) && current()?.speechText === s.speechText
    const ready = () => {
      if (!valid()) return
      recordId = null
      playback(id, 'played')
      cleanup()
      status(readyStatus())
      if (consent && current()?.phase === 'open' && current()?.audio) void listen()
    }
    const fail = () => {
      if (!valid()) return
      recordId = null
      playback(id, 'unavailable')
      cleanup()
      status(completed() ? 'Voice unavailable · Replay or hang up' : 'Voice unavailable · Continue by text')
    }
    async function fallback() {
      if (!valid()) return
      status('Loading voice…')
      pending = new AbortController()
      try {
        const blob = await post('speech', { version: s.version }, {}, pending.signal)
        if (!valid()) return
        const bytes = await blob.arrayBuffer()
        if (!valid()) return
        if (audioContext?.state === 'running') {
          const buffer = await audioContext.decodeAudioData(bytes)
          if (!valid()) return
          source = audioContext.createBufferSource()
          source.buffer = buffer
          source.connect(audioContext.destination)
          source.onended = ready
          status('Speaking · Interrupt to pause')
          source.start()
        } else {
          if (!window.Audio) return fail()
          objectUrl = URL.createObjectURL(blob)
          const element = audio = new window.Audio(objectUrl)
          element.onended = ready
          element.onerror = fail
          status('Speaking · Interrupt to pause')
          await element.play()
          if (!valid()) element.pause()
        }
      } catch { fail() }
    }
    function tryVoice() {
      if (!valid() || playing) return
      const voice = locale && synth?.getVoices().find((v) =>
        v.localService === true && v.lang.toLowerCase().replace('_', '-') === locale.toLowerCase())
      const Utterance = window.SpeechSynthesisUtterance || globalThis.SpeechSynthesisUtterance
      if (!voice || !Utterance) {
        // Legacy local-only callers can receive voices asynchronously.
        if (!Object.hasOwn(s, 'speechText')) {
          waiting = tryVoice
          status('Matching local voice unavailable · Continue by text')
        } else void fallback()
        return
      }
      waiting = null
      const u = playing = new Utterance(speech)
      u.voice = voice
      u.lang = locale
      u.onend = () => { if (playing === u) { playing = null; ready() } }
      const recover = () => {
        if (playing !== u || !valid()) return
        playing = null
        clearTimeout(timer)
        synth?.cancel()
        if (Object.hasOwn(s, 'speechText')) void fallback()
        else fail()
      }
      u.onerror = recover
      timer = setTimeout(recover, 30000)
      status('Speaking · Interrupt to pause')
      try { synth.speak(u) } catch { recover() }
    }
    tryVoice()
  }
  synth?.addEventListener?.('voiceschanged', () => waiting?.())
  function answer() {
    active = true
    // Resume within the user's call gesture for mobile browsers.
    try {
      const Context = window.AudioContext || window.webkitAudioContext
      if (Context) {
        audioContext ||= new Context()
        audioContext.resume()?.catch(() => {})
      }
    } catch {}
    $('voice').hidden = false
    $('incoming').hidden = true
    $('disclosure').textContent = current().audio
      ? 'One utterance of up to 12 seconds goes to Cloudflare Whisper as unmasked audio. No audio is saved here. Demo text clears on exit. Private transcripts follow the desk retention setting.' +
        (current().ml ? ' Zoho QuickML receives only filtered scheduling words.' : '')
      : 'Voice readout only. Microphone uploads are off. Type or tap your replies.'
    if ($('voiceLanguage')) $('voiceLanguage').value = current().lang
    ui()
    speak(current().messages.filter((m) => m.from !== 'customer').at(-1)?.text)
  }
  async function listen() {
    if (!active || !consent || current()?.phase !== 'open' || !current()?.audio) return
    interrupt()
    const serial = generation, version = current().version, id = crypto.randomUUID()
    let chunks = [], n = 0, since = 0, voiced = 0
    try {
      status('Requesting microphone…')
      const capture = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true }, video: false,
      })
      if (serial !== generation) {
        capture.getTracks().forEach((t) => t.stop())
        return
      }
      stream = capture
      const Context = window.AudioContext || window.webkitAudioContext
      captureContext = new Context({ sampleRate: 16000 })
      if (captureContext.sampleRate !== 16000) throw Error()
      const input = captureContext.createMediaStreamSource(stream)
      const proc = captureContext.createScriptProcessor(2048, 1, 1)
      input.connect(proc)
      proc.connect(captureContext.destination)
      listening = true
      ui()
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
        for (const part of chunks) { pcm.set(part, offset); offset += part.length }
        chunks = []
        status('Transcribing…')
        pending = new AbortController()
        try {
          const reply = await post('audio', pcm, {
            'x-version': String(version), 'x-turn': id, 'x-consent': 'yes',
          }, pending.signal)
          if (serial !== generation || !active) return
          if (reply.silence) {
            status('No speech detected · Type or tap Speak')
            return
          }
          show(reply)
          speak(reply.messages.at(-1)?.text, id)
        } catch {
          if (serial === generation) status('Voice unavailable · Please type')
        } finally { pcm.fill(0) }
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
        if (power / a.length > 0.0003) { voiced++; since = 0 } else since++
        if (n >= 192000 || (voiced >= 3 && since >= 8)) void finish()
      }
    } catch {
      if (serial === generation) {
        cleanup()
        status('Microphone unavailable · Please type')
      }
    }
  }
  $('consent').onclick = () => {
    if (!active || !current()?.audio) return
    consent = true
    ui()
    if (!playing && !source && !audio) void listen()
  }
  $('mic').onclick = listen
  $('call').onclick = $('answer').onclick = answer
  $('decline').onclick = $('hangup').onclick = () => hangup()
  $('replay').onclick = () =>
    speak(current()?.messages.filter((m) => m.from !== 'customer').at(-1)?.text)
  $('interrupt').onclick = interrupt
  $('text').onfocus = interrupt
  window.addEventListener('pagehide', () => hangup(false))
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt() })
  return { speak, interrupt, hangup, active: () => active }
}
