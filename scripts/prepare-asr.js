// Build a local, CPU-only multilingual Whisper CLI and download its model.
// All downloads are public and verified before use. No user audio leaves the host.
import { asrModel } from '../asr-models.js'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, copyFileSync, chmodSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dest = fileURLToPath(new URL('../.asr/', import.meta.url))
const selected = asrModel()
const sourceHash = 'bcee25589bb8052d9e155369f6759a05729a2022d2a8085c1aa4345108523077'
const sourceUrl = 'https://github.com/ggml-org/whisper.cpp/archive/refs/tags/v1.8.2.tar.gz'
function command(exe, args, opts = {}) {
  const r = spawnSync(exe, args, { stdio: 'inherit', timeout: 600000, ...opts })
  if (r.error || r.status !== 0) throw Error('Build command failed: ' + exe)
}
function hash(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
function download(url, path, expected) {
  command('curl', ['--fail', '--location', '--silent', '--show-error', '--retry', '3',
    '--connect-timeout', '20', '--max-time', '300', '--output', path, url])
  if (hash(path) !== expected) throw Error('Download checksum mismatch')
}
function usableCmake() {
  return spawnSync('cmake', ['--version'], { stdio: 'ignore' }).status === 0
}

if (process.platform !== 'linux') throw Error('Local ASR build currently supports Linux')
const model = join(dest, selected.file)
const binary = join(dest, 'bin', 'whisper-cli')
if (existsSync(binary) && existsSync(model) && hash(model) === selected.sha256) {
  console.log('Local ASR already prepared:', selected.name)
  process.exit(0)
}
const work = mkdtempSync(join(tmpdir(), 'ndr-asr-build-'))
try {
  const modelFile = join(work, 'model.bin')
  download(selected.url, modelFile, selected.sha256)
  if (!existsSync(binary) || !process.argv.includes('--reuse-cli')) {
    let cmake = 'cmake'
    if (!usableCmake()) {
      const libs = join(work, 'python')
      command('python3', ['-m', 'pip', 'install', '--disable-pip-version-check',
        '--no-input', '--target', libs, 'cmake==4.5.1'])
      cmake = join(libs, 'cmake', 'data', 'bin', 'cmake')
    }
    const source = join(work, 'source.tar.gz')
    download(sourceUrl, source, sourceHash)
    command('tar', ['-xzf', source, '-C', work])
    const src = join(work, 'whisper.cpp-1.8.2')
    const build = join(work, 'build')
    command(cmake, ['-S', src, '-B', build, '-DCMAKE_BUILD_TYPE=Release',
      '-DGGML_NATIVE=OFF', '-DGGML_OPENMP=OFF', '-DGGML_CCACHE=OFF',
      '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_EXAMPLES=ON', '-DBUILD_SHARED_LIBS=OFF'])
    command(cmake, ['--build', build, '--target', 'whisper-cli', '--parallel', '2'])
    mkdirSync(join(dest, 'bin'), { recursive: true })
    copyFileSync(join(build, 'bin', 'whisper-cli'), binary)
    chmodSync(binary, 0o755)
  }
  copyFileSync(modelFile, model)
  console.log('Local multilingual ASR prepared:', selected.name)
} finally {
  rmSync(work, { recursive: true, force: true })
}
