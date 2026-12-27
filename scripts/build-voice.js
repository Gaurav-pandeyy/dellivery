// Render's existing service runs npm test as its final build command. Local
// tests stay offline. A direct invocation is also available for local demos.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

if (!process.argv.includes('--render-only') || process.env.RENDER === 'true') {
  const opts = { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit' }
  if (process.env.DEMO_MIC !== '0') {
    execFileSync(process.execPath, ['scripts/prepare-asr.js'], opts)
    const ta = process.env.DEMO_TAMIL_MODEL || 'small'
    if (ta !== (process.env.DEMO_ASR_MODEL || 'tiny'))
      execFileSync(process.execPath, ['scripts/prepare-asr.js', '--reuse-cli'], {
        ...opts, env: { ...process.env, DEMO_ASR_MODEL: ta },
      })
    if (process.env.DEMO_HINDI_ASR !== 'whisper')
      execFileSync('python3', ['-I', 'scripts/hindi-asr.py', '--prepare'], opts)
  }
  execFileSync('python3', ['scripts/prepare-voices.py'], opts)
}
