// Loaded by host.js only on a local page with BONES_BLOOD_TYPES. Even with a worker,
// the page keeps the mix and unsent answers so they survive a reload in this tab.
export const relay = (setting, own) => {
  const port = setting === '1' ? '4747' : setting
  const url = 'http://127.0.0.1:' + port + '/takes/', key = own('blood_types:' + port)
  const get = k => { try { return sessionStorage.getItem(key + k) || '' } catch { return '' } }
  let warned = false
  const put = (k, v) => {
    try { sessionStorage.setItem(key + k, v); return true } catch {
      if (!warned) console.warn('[bones] Blood Types could not save this tab')
      warned = true
      return false
    }
  }
  const waiting = new Map(), refused = []
  try { for (const [k, v] of JSON.parse(get(':waiting') || '[]')) waiting.set(k, v) } catch { }
  const save = () => put(':waiting', JSON.stringify([...waiting]))
  let tag, game, read = 0, live = '', retry = 0, delay = 500, sending = false, visit = 0
  const remember = text => {
    const { session, at, round } = JSON.parse(text)
    const id = JSON.stringify([game || get(':game'), session, at, round])
    waiting.set(id, { game: game || get(':game'), text })
    save()
    return id
  }
  const ask = async (file, body, last = false) => {
    if (!last && (performance.now() < retry || (body && (!game || retry)))) throw Error('Waiting for the relay')
    const how = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: last } : { headers: tag ? { 'If-None-Match': tag } : {} }
    try {
      const r = await fetch(url + file, { ...how, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(2500) })
      const id = r.headers.get('Takes-Relay')
      const refusal = file === 'reply' && r.status >= 400 && r.status < 500
      if (!id || (game && game !== id) || (body && !r.ok && !refusal)) throw Error('No local relay')
      if (!game) { game = id; put(':game', id) }
      if (!body) { retry = 0; delay = 500 }
      return r
    } catch (e) {
      if (performance.now() >= retry) { retry = performance.now() + delay; delay = Math.min(30000, delay * 2) }
      throw e
    }
  }
  const send = async (id, text) => {
    const owner = waiting.get(id)?.game
    if (owner && game && owner !== game) return { refused: text, reason: 'Another game is using this port. The answer is saved for its own relay.' }
    const r = await ask('reply', text)
    const answer = await r.json().catch(() => ({}))
    if (r.ok && !(Number.isSafeInteger(answer.seq) && answer.seq > 0)) throw Error('No sequence number')
    waiting.delete(id)
    save()
    return r.ok ? answer : { refused: text, reason: answer.error || 'Blood Types refused this answer (HTTP ' + r.status + ')' }
  }
  // The current game retries its own letters. A restarted game has no such queue yet.
  const current = new Map()
  const recover = async () => {
    if (sending) return
    sending = true
    try {
      for (const [id, item] of waiting) {
        if (current.has(item.text) || (item.game && item.game !== game)) continue
        const result = await send(id, item.text)
        if (result.refused) refused.push(result)
      }
    } catch { /* try again after the next successful poll */ } finally { sending = false }
  }
  addEventListener('pagehide', () => {
    if (game && live) try { ask('live', JSON.stringify({ ...JSON.parse(live), at: 0 }), true).catch(() => {}) } catch { }
  })
  return async (kind, text) => {
    if (!kind) { visit++; tag = null; current.clear(); return get('') }
    if (kind === 1) {
      const started = visit
      const r = await ask('round')
      read = Number(r.headers.get('Takes-Read') || 0)
      recover()
      if (r.status === 304) return ''
      tag = null
      if (r.status !== 200) return ''
      const large = +r.headers.get('Content-Length') > 65536
      if (large) await r.body?.cancel()
      const bytes = large ? null : await r.arrayBuffer()
      if (started === visit) tag = r.headers.get('ETag')
      if (large || bytes.byteLength > 65536) return -3
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    }
    if (kind === 2) return JSON.stringify({ seq: read, ...refused.shift() })
    if (kind === 4) {
      live = text
      put('', text)
      await ask('live', text, JSON.parse(text).at === 0 && !!game)
      return ''
    }
    if (kind === 6) { current.set(text, remember(text)); return '' }
    if (kind === 7) {
      if (!save() || !put('', text)) return ''
      live = text
      location.reload()
      return ''
    }
    if (kind !== 5) throw Error('Unknown Blood Types job')
    const id = current.get(text) ?? remember(text)
    for (const [key, item] of waiting) {
      if (key === id) break
      if (!item.game || item.game === game) throw Error('Older answers first')
    }
    const answer = await send(id, text)
    current.delete(text)
    return JSON.stringify(answer)
  }
}
