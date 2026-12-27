// Multilingual Q5_1 weights from one pinned whisper.cpp model repository revision.
// Only these build-time choices are allowed. No model paths from HTTP requests.
const models = {
  tiny: [32152673, '818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7'],
  base: [59707625, '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'],
  small: [190085487, 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb'],
}

export function asrModel(name = process.env.DEMO_ASR_MODEL || 'tiny') {
  if (!Object.hasOwn(models, name)) throw Error('DEMO_ASR_MODEL must be tiny, base, or small')
  const [bytes, sha256] = models[name]
  const revision = '5359861c739e955e79d9a303bcbc70fb988958b1'
  return {
    name, bytes, sha256,
    file: name === 'tiny' ? 'model.bin' : name + '.bin',
    url: `https://huggingface.co/ggerganov/whisper.cpp/resolve/${revision}/ggml-${name}-q5_1.bin`,
  }
}
