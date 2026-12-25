// Server only. A single refresh job and token cache serve all shipments.
export function quickML(env = process.env, request = fetch, now = Date.now, budget = null) {
  const {
    ZOHO_QUICKML_URL: url,
    ZOHO_ORG: org,
    ZOHO_QUICKML_KEY: key,
    ZOHO_CLIENT_ID: client,
    ZOHO_CLIENT_SECRET: secret,
    ZOHO_REFRESH_TOKEN: refresh,
  } = env
  if (!budget?.available('ml') || ![url, org, key, client, secret, refresh].every(Boolean)) return null
  if (
    !/^https:\/\/(console|api)\.catalyst\.zoho\.in\/quickml\/v1\/project\/\d+\/genai\/endpoints\/rag\/generate$/.test(
      url,
    )
  )
    throw Error('Expected a Zoho India QuickML RAG endpoint')
  let token,
    refreshing,
    timer,
    refreshedAt,
    expires = 0,
    due = 0,
    failures = 0
  let lastQuery = null,
    lastCronRun = null
  async function rotate() {
    try {
      const res = await request('https://accounts.zoho.in/oauth/v2/token', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: client,
          client_secret: secret,
          refresh_token: refresh,
        }),
      })
      if (!res.ok) throw Error()
      const data = await res.json()
      if (typeof data.access_token !== 'string' || !data.access_token) throw Error()
      const ttl = Number(data.expires_in || 3600) * 1000
      if (!Number.isFinite(ttl) || ttl <= 0) throw Error()
      token = data.access_token
      refreshedAt = now()
      expires = refreshedAt + ttl
      due = expires - Math.min(600000, ttl / 3)
      failures = 0
    } catch {
      failures++
      due = now() + Math.min(600000, 60000 * 2 ** (failures - 1))
    }
  }
  // Also invoked on demand if a job was missed while the host slept.
  function tick() {
    if (now() < due) return Promise.resolve()
    return (refreshing ??= rotate().finally(() => {
      refreshing = null
    }))
  }
  function runCron() {
    lastCronRun = now()
    return tick()
  }
  function start() {
    if (!timer) timer = setInterval(runCron, 60000).unref()
    return runCron()
  }
  async function answer(query, signal) {
    await tick()
    for (let i = 0; i < 1; i++) {
      if (!token || now() >= expires) throw Error('OAuth unavailable')
      const settle = budget.reserve('ml')
      if (!settle || signal.aborted) return null
      const used = token
      const r = await request(url, {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Zoho-oauthtoken ' + used,
          Environment: 'Development',
          'x-quickml-endpoint-key': key,
          'CATALYST-ORG': org,
        },
        body: JSON.stringify({ query, conversationId: '-1' }),
      })
      if (r.status === 401 && i === 0) {
        if (token === used && !failures && now() - refreshedAt > 60000) {
          token = null
          expires = due = 0
        } else if (token === used) throw Error('Access denied')
        await tick()
        continue
      }
      if (!r.ok) throw Error('QuickML unavailable')
      const j = await r.json()
      settle(j.usage?.total_tokens ?? j.response?.usage?.total_tokens)
      const docs = j.searched_documents
      lastQuery = { time: now(), documents: Array.isArray(docs) ? docs.length : null }
      if (j.status !== 'success' || lastQuery.documents === 0) return null
      const text =
        typeof j.response === 'string'
          ? j.response
          : j.response?.data?.flatMap((d) => d.output || []).find((o) => o.type === 'answer')?.content
      return typeof text === 'string' ? text.trim() : null
    }
  }
  async function ask(query) {
    // Bound total latency including a concurrent OAuth refresh.
    const timeout = AbortSignal.timeout(8000)
    try {
      return await Promise.race([
        answer(query, timeout),
        new Promise((resolve) => timeout.addEventListener('abort', () => resolve(null), { once: true })),
      ])
    } catch {
      return null
    }
  }
  return {
    tick,
    start,
    ask,
    stop: () => {
      clearInterval(timer)
      timer = null
    },
    status: () => ({
      ready: !!token && now() < expires,
      refreshedAt,
      lastCronRun,
      expires,
      nextCheckDue: due,
      failures,
      lastQuery,
    }),
  }
}
