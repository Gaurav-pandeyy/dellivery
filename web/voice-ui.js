const $ = (id) => document.getElementById(id)
const locales = { en: 'en-IN', hi: 'hi-IN', hinglish: 'hi-IN', ta: 'ta-IN' }

export function callUI({ current, post, show, notify, send }) {
  let generation = 0, active = false, consent = false, listening = false, useUpload = false
  let playing, pending, timer, audio, audioContext, source, objectUrl, stream, captureContext, discardCapture
  let recognition, recordId, waiting
  const synth = window.speechSynthesis
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
  const playback = (id, status) => { if (id) post('playback', { id, status }).catch(() => {}) }
  const completed = () => current()?.phase === 'closed'
  const synthetic = () => current()?.demo === true || current()?.practiceVoice === true
  const browserRecognition = () => !!Recognition && synthetic() && !useUpload
  const canListen = () => active && current()?.phase === 'open' && !current()?.stopped &&
    !document.hidden && (browserRecognition() || current()?.audio === true)
  const readyStatus = () => completed() ? 'Complete · Replay or end voice' : 'Ready · Type or tap a reply'
  function ui() {
    $('mic').hidden = !consent || listening || !canListen()
    $('finish').hidden = !listening || !canListen()
    $('consent').hidden = consent || !canListen()
    if ($('inputChoice')) $('inputChoice').hidden = !(Recognition && synthetic() && current()?.audio)
    $('disclosure').hidden = completed() || consent
    if ($('voiceOptions')) $('voiceOptions').hidden = completed()
    if ($('voicePrivacy')) $('voicePrivacy').hidden = completed() || (!canListen() && !synthetic())
  }
  function status(text) {
    $('status').textContent = text
    $('interrupt').hidden = /^(Ready|Complete|Paused|.*unavailable|Input method)/.test(text)
    $('replay').hidden = text.startsWith('Speaking')
    ui()
  }
  function cleanup(release = false) {
    clearTimeout(timer)
    $('finish').onclick = null
    waiting = null
    stream?.getTracks().forEach((t) => { t.enabled = false })
    listening = false
    if (recognition) {
      const r = recognition
      recognition = null
      r.onresult = r.onerror = r.onend = null
      try { r.abort() } catch {}
    }
    if (release) {
      stream?.getTracks().forEach((t) => t.stop())
      stream = null
    }
    discardCapture?.()
    discardCapture = null
    captureContext?.close().catch(() => {})
    captureContext = null
    pending?.abort()
    pending = null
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
  function interrupt(release = true) {
    generation++
    if (recordId) playback(recordId, 'interrupted')
    recordId = null
    cleanup(release)
    if (active) status(completed() ? readyStatus() : 'Paused · Type or resume listening')
  }
  function hangup(sync = true) {
    interrupt()
    active = false
    consent = false
    useUpload = false
    cleanup(true)
    audioContext?.close().catch(() => {})
    audioContext = null
    $('voice').hidden = true
    if ($('voiceOptions')) $('voiceOptions').open = false
    $('call').hidden = current()?.phase !== 'open' || current()?.stopped
    if ($('voiceHint')) $('voiceHint').hidden = !synthetic() || current()?.phase !== 'open'
    if (sync) post('hangup', {}).then(show).catch(notify)
  }
  function safe(s) {
    return s && !s.stopped && ['open', 'closed'].includes(s.phase) && s.proposal !== 'address'
  }
  function speak(text, id = null) {
    if (!active) return
    interrupt(false)
    const serial = generation, s = current()
    recordId = id
    if (completed() || !safe(s)) {
      consent = false
      cleanup(true)
    }
    const speech = Object.hasOwn(s || {}, 'speechText') ? s.speechText :
      s?.lang === 'hinglish' ? '' : text
    if (!safe(s) || !speech) {
      recordId = null
      consent = false
      cleanup(true)
      playback(id, 'unavailable')
      status(completed() ? 'Readout unavailable · Replay or end voice' : 'Readout unavailable · Continue by text')
      return
    }
    const locale = locales[s.lang]
    const valid = () => active && serial === generation && current()?.version === s.version &&
      current()?.lang === s.lang && safe(current()) && current()?.speechText === s.speechText
    const ready = () => {
      if (!valid()) return
      recordId = null
      playback(id, 'played')
      cleanup()
      status(readyStatus())
      if (consent && canListen()) void listen()
    }
    const fail = () => {
      if (!valid()) return
      recordId = null
      playback(id, 'unavailable')
      consent = false
      cleanup(true)
      status(completed() ? 'Voice unavailable · Replay or end voice' : 'Voice unavailable · Resume listening or type')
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
        if (audioContext?.state === 'suspended') {
          try { await audioContext.resume() } catch {}
          if (!valid()) return
        }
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
    if (s.naturalVoice) { void fallback(); return }
    // Remote voices may send text to a vendor. Restrict them to reviewed public practice speech.
    const remoteAllowed = synthetic() && Object.hasOwn(s, 'speechText') && !!s.speechText
    const voices = synth?.getVoices() || []
    const matching = voices.filter((v) => locale && v.lang.toLowerCase().replace('_', '-') === locale.toLowerCase() &&
      (v.localService === true || remoteAllowed))
    const quality = (v) => (/google|microsoft|natural|neural/i.test(v.name || '') ? 4 : 0) +
      (v.localService === true ? 1 : 0)
    const voice = matching.sort((a, b) => quality(b) - quality(a))[0]
    const Utterance = window.SpeechSynthesisUtterance || globalThis.SpeechSynthesisUtterance
    if (!voice || !Utterance) {
      if (!Object.hasOwn(s, 'speechText') && synth && Utterance) {
        waiting = () => {
          if (!valid()) return
          if (synth.getVoices().some((v) => locale && v.lang.toLowerCase().replace('_', '-') === locale.toLowerCase()))
            speak(text, id)
        }
        status('Matching voice unavailable · Continue by text')
      } else void fallback()
      return
    }
    const u = playing = new Utterance(speech)
    u.voice = voice
    u.lang = locale
    u.onend = () => { if (playing === u) { playing = null; ready() } }
    const recover = () => {
      if (playing !== u || !valid()) return
      playing = null
      clearTimeout(timer)
      synth?.cancel()
      void fallback()
    }
    u.onerror = recover
    timer = setTimeout(recover, 30000)
    status('Speaking · Interrupt to pause')
    try { synth.speak(u) } catch { recover() }
  }
  synth?.addEventListener?.('voiceschanged', () => waiting?.())
  function disclose() {
    const s = current()
    if ($('voiceInput')) $('voiceInput').value = useUpload ? 'upload' : 'browser'
    const provider = s.audioProvider === 'local' ? 'this demo server for Whisper transcription or Hindi recognition with Vosk' : 'Cloudflare Whisper'
    $('disclosure').textContent = browserRecognition()
      ? 'Your browser may send microphone audio to its speech provider.'
      : s.audio
        ? 'Raw audio goes to ' + provider + '. ' +
          (s.audioProvider === 'local' ? 'The server deletes each clip after processing.' : 'This app does not retain audio.')
        : 'Voice readout only. Microphone uploads are off. Type or tap your replies.'
    if ($('voicePrivacy')) $('voicePrivacy').textContent = browserRecognition()
      ? 'Your browser may process speech and readout text remotely. End voice stops listening.'
      : s.audio ? (s.audioProvider === 'local' && Recognition && synthetic()
        ? 'Review the day and time before confirming. Tap STOP to opt out, or End voice to stop listening.'
        : 'Tap STOP to opt out, or End voice to stop listening.') : synthetic() ? 'Speech output may use a browser voice provider.' : ''
  }
  function answer() {
    active = true
    useUpload = false
    try {
      const Context = window.AudioContext || window.webkitAudioContext
      if (Context) {
        audioContext ||= new Context()
        audioContext.resume()?.catch(() => {})
      }
    } catch {}
    $('voice').hidden = false
    $('call').hidden = true
    if ($('voiceHint')) $('voiceHint').hidden = true
    $('incoming').hidden = true
    const s = current()
    disclose()
    if ($('voiceLanguage')) $('voiceLanguage').value = s.lang
    ui()
    speak(s.messages.filter((m) => m.from !== 'customer').at(-1)?.text)
  }
  async function listen() {
    if (!consent || !canListen() || listening) return
    interrupt(false)
    const serial = generation, version = current().version, lang = current().lang
    const valid = () => active && consent && serial === generation && canListen() &&
      current().version === version && current().lang === lang
    if (browserRecognition()) {
      try {
        const r = recognition = new Recognition()
        r.lang = locales[lang]
        r.continuous = false
        r.interimResults = false
        r.maxAlternatives = 1
        r.onresult = async (event) => {
          if (!valid() || recognition !== r) return
          const result = event.results?.[event.resultIndex]
          if (!result?.isFinal) return
          const text = result[0]?.transcript?.trim()
          if (!text || text.length > 1000) return
          interrupt(false)
          const score = result[0].confidence
          const uncertain = score !== undefined && (!Number.isFinite(score) || score < 0.65 || score > 1)
          if (send) await send(text, uncertain)
          else status('Voice unavailable · Please type')
        }
        r.onerror = (event) => {
          if (!valid() || recognition !== r) return
          interrupt()
          consent = false
          cleanup(true)
          if (event.error === 'no-speech') {
            consent = true
            status('No speech detected · Resume listening to retry')
            return
          }
          if (current()?.audio && event.error !== 'not-allowed' && event.error !== 'service-not-allowed') {
            useUpload = true
            disclose()
            status('Browser recognition unavailable · Enable microphone uploads or type')
            return
          }
          status(event.error === 'not-allowed' ? 'Microphone permission denied · Please type' :
            'Recognition unavailable · Enable microphone to retry or type')
        }
        r.onend = () => {
          if (!valid() || recognition !== r) return
          recognition = null
          listening = false
          status('Listening · Speak when ready')
          timer = setTimeout(() => { if (valid()) void listen() }, 350)
        }
        $('finish').onclick = () => {
          if (!valid() || recognition !== r) return
          $('finish').onclick = null
          status('Finishing recognition…')
          $('finish').hidden = true
          try { r.stop() } catch {
            interrupt()
            consent = false
            status('Recognition unavailable · Please type')
          }
        }
        listening = true
        status('Listening · Speak when ready')
        r.start()
      } catch {
        if (serial === generation) {
          interrupt()
          consent = false
          status('Recognition unavailable · Please type')
        }
      }
      return
    }
    let chunks = [], n = 0, quietSamples = 0, voicedSamples = 0
    try {
      status('Requesting microphone…')
      if (!stream) {
        const capture = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true }, video: false,
        })
        if (!valid()) {
          capture.getTracks().forEach((t) => t.stop())
          return
        }
        stream = capture
      }
      stream.getTracks().forEach((t) => { t.enabled = true })
      const Context = window.AudioContext || window.webkitAudioContext
      try { captureContext = new Context({ sampleRate: 16000 }) }
      catch { captureContext = new Context() }
      if (captureContext.state === 'suspended') {
        await captureContext.resume()
        if (!valid()) return
        if (captureContext?.state !== 'running') throw Error()
      }
      const rate = captureContext.sampleRate
      if (!Number.isFinite(rate) || rate < 16000) throw Error()
      let phase = 0, sum = 0, count = 0
      const input = captureContext.createMediaStreamSource(stream)
      const proc = captureContext.createScriptProcessor(2048, 1, 1)
      input.connect(proc)
      proc.connect(captureContext.destination)
      discardCapture = () => {
        for (const part of chunks) part.fill(0)
        chunks = []
      }
      listening = true
      status('Listening · Up to 12 seconds')
      function resumeAfterSilence() {
        status('Listening paused · Waiting for speech')
        timer = setTimeout(() => { if (valid()) void listen() }, 350)
      }
      async function finish() {
        if (!listening || !valid()) return
        if (voicedSamples < 1120) {
          cleanup()
          resumeAfterSilence()
          return
        }
        const pcm = new Int16Array(Math.max(n, 3200))
        let offset = 0
        for (const part of chunks) { pcm.set(part, offset); offset += part.length }
        cleanup()
        status('Transcribing…')
        pending = new AbortController()
        const id = crypto.randomUUID()
        try {
          const reply = await post('audio', pcm, {
            'x-version': String(version), 'x-turn': id, 'x-consent': 'yes',
          }, pending.signal)
          if (!valid()) return
          if (reply.silence) {
            resumeAfterSilence()
            return
          }
          show(reply)
          speak(reply.messages.at(-1)?.text, id)
        } catch {
          if (serial === generation) {
            consent = false
            cleanup(true)
            status('Upload unavailable · Enable microphone to retry or type')
          }
        } finally { pcm.fill(0) }
      }
      $('finish').onclick = finish
      timer = setTimeout(finish, 12000)
      proc.onaudioprocess = (e) => {
        if (!listening || !valid()) return
        const x = e.inputBuffer.getChannelData(0)
        const samples = []
        let power = 0
        for (let i = 0; i < x.length && n + samples.length < 192000; i++) {
          sum += x[i]
          count++
          phase += 16000
          if (phase < rate) continue
          phase -= rate
          const value = sum / count
          sum = 0
          count = 0
          power += value * value
          samples.push(Math.max(-32768, Math.min(32767, value * 32767)))
        }
        const a = Int16Array.from(samples)
        if (!a.length) return
        chunks.push(a)
        n += a.length
        if (power / a.length > 0.0003) { voicedSamples += a.length; quietSamples = 0 }
        else quietSamples += a.length
        if (n >= 192000 || (voicedSamples >= 1120 && quietSamples >= 11200)) void finish()
      }
    } catch {
      if (serial === generation) {
        cleanup(true)
        consent = false
        status('Microphone unavailable · Please type')
      }
    }
  }
  if ($('voiceInput')) $('voiceInput').onchange = () => {
    interrupt()
    consent = false
    useUpload = $('voiceInput').value === 'upload'
    disclose()
    status('Input method changed · Agree to enable the microphone')
  }
  $('consent').onclick = () => {
    if (!canListen()) return
    consent = true
    if ($('voiceOptions')) $('voiceOptions').open = false
    ui()
    if (!playing && !source && !audio && !pending) void listen()
  }
  $('mic').onclick = () => { if (consent) void listen() }
  $('call').onclick = $('answer').onclick = answer
  $('decline').onclick = $('hangup').onclick = () => hangup()
  $('replay').onclick = () =>
    speak(current()?.messages.filter((m) => m.from !== 'customer').at(-1)?.text)
  $('interrupt').onclick = () => interrupt()
  $('text').onfocus = () => interrupt()
  window.addEventListener('pagehide', () => hangup(false))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      consent = false
      interrupt()
      cleanup(true)
    } else ui()
  })
  return { speak, interrupt, hangup, active: () => active }
}
