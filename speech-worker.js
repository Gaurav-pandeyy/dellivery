import { parentPort, workerData } from 'node:worker_threads'
import ESpeak from 'espeak-ng'

try {
  const { voice, text } = workerData
  // The input is a virtual file, so text can never be interpreted as CLI flags.
  const engine = await ESpeak({
    arguments: ['-v', voice, '-s', '155', '-w', '/output.wav', '-f', '/input.txt'],
    preRun: [(module) => module.FS.writeFile('/input.txt', text)],
    print: () => {},
    printErr: () => {},
  })
  const wav = engine.FS.readFile('/output.wav')
  if (wav.length > 44 && wav.length <= 2 * 1024 * 1024) parentPort.postMessage(wav)
  else parentPort.postMessage(null)
} catch {
  parentPort.postMessage(null)
}
