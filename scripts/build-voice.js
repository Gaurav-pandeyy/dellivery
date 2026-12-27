// Render's existing service runs npm test as its final build command. Local
// tests stay offline. A direct invocation is also available for local demos.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

if (!process.argv.includes('--render-only') || process.env.RENDER === 'true') {
  const opts = { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit' }
  if (process.env.DEMO_MIC !== '0')
    execFileSync(process.execPath, ['scripts/prepare-asr.js'], opts)
  execFileSync('python3', ['scripts/prepare-voices.py'], opts)
}
