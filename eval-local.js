import { DatabaseSync } from 'node:sqlite'
import { evalHooks } from './eval-hooks.js'
export function adapter(db) {
  return {
    prepare(q) {
      return {
        bind(...args) {
          return { run: () => db.prepare(q).run(...args), first: () => db.prepare(q).get(...args) }
        },
      }
    },
  }
}
let DB
export async function localEval(path, body) {
  DB ??= adapter(new DatabaseSync('eval.sqlite'))
  return evalHooks(
    new Request('https://localhost' + path, { method: 'POST', body: JSON.stringify(body) }),
    { DB, ENABLE_EVAL: process.env.ENABLE_EVAL, EVAL_SECRET: process.env.EVAL_SECRET },
  )
}
