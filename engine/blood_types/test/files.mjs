// Run with sh tools/test.sh blood-types-files. The relay can drop a connection or refuse a reply.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { launch } from '../../../tools/browser.mjs'

const name = 'test_blood_types_' + process.pid, src = 'games/' + name
mkdirSync('build', { recursive: true })
const dir = mkdtempSync('build/blood-types-'), web = dir + '/web'
const exe = dir + '/probe' + (process.platform === 'win32' ? '.exe' : '')
const children = new Set()
function child(...args) {
  const p = spawn(...args)
  children.add(p)
  p.once('exit', () => children.delete(p))
  return p
}
async function end(p) {
  if (!children.has(p)) return
  const done = once(p, 'exit')
  p.kill()
  await done
}
try { await test() } finally {
  await Promise.all([...children].map(end))
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}

async function test() {
  const env = { ...process.env, BONES_HEADLESS: '1', BONES_THREADS: '0' }
  const run = (...args) => execFileSync('sh', args, { env, windowsHide: true, stdio: 'inherit' })
  mkdirSync(src)
  try {
    writeFileSync(src + '/package.blood', 'Package { name: "' + name + '", entry: "' + name + '.main", deps: [Dep { name: "blood_types" }, Dep { name: "plat", allow_ffi: true }], ffi: Ffi { symbols: ["bones_start", "bones_frame"] } }')
    writeFileSync(src + '/probe.blood', readFileSync(new URL('probe.txt', import.meta.url), 'utf8').replace('namespace blood_types_probe', 'namespace ' + name))
    run('tools/blood', 'build', name + '.main', '-o', exe)
    run('tools/build-web.sh', name, web)
  } finally { rmSync(src, { recursive: true }) }
  if (process.platform === 'win32') copyFileSync('engine/plat/third_party/sdl3/windows/lib/SDL3.dll', dir + '/SDL3.dll')

  const until = async (ok, ms = 8000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw Error('Timed out waiting for ' + ok); await sleep(20) } }
  const box = dir + '/.takes', live = box + '/live.json', round = box + '/round.json', replies = box + '/replies.jsonl'
  const native = (mode = '', folder = box) => {
    const p = child(exe, [], { env: { ...env, BONES_BLOOD_TYPES: folder, BLOOD_TYPES_TEST: mode }, windowsHide: true })
    let log = ''
    for (const stream of [p.stdout, p.stderr]) stream.on('data', b => { log += b; process.stdout.write(b) })
    return { done: once(p, 'exit'), heard: text => log.includes(text) }
  }
  await nativeCases({ native, box, round, live, replies, until })
  await webCases(until)
}

async function nativeCases({ native, box, round, live, replies, until }) {
  const off = native('exit', '4747')
  assert.equal((await off.done)[0], 0)
  assert(off.heard('on false') && off.heard('needs a folder'))
  const lines = () => readFileSync(replies, 'utf8').trim().split('\n')
  const run = async mode => {
    const p = native(mode)
    assert.equal((await p.done)[0], 0)
    return p
  }
  // Both processes quit in the frame they send. Neither has seen a previous log.
  await Promise.all([run('exit'), run('exit')])
  assert.deepEqual(lines().map(s => JSON.parse(s).seq), [1, 2, 3, 4])
  appendFileSync(replies, '\n'.repeat(204800))
  await run('exit')
  assert.deepEqual(lines().slice(-2).map(s => JSON.parse(s).seq), [5, 6])
  renameSync(replies, box + '/saved')
  mkdirSync(replies)
  const lost = await run('exit')
  assert(lost.heard('could not confirm') && lost.heard('hello 1') && lost.heard('hello 2'))
  rmSync(replies, { recursive: true })
  writeFileSync(live, ' '.repeat(1048577))
  writeFileSync(round, ' '.repeat(65537))
  const cursor = box + '/cursor.json'
  writeFileSync(cursor, '{"seq":7}')
  const p = native('interleave')
  await until(() => p.heard('64 KiB'))
  assert(p.heard('could not read live.json'))
  await until(() => p.heard('read 7'))
  writeFileSync(round, '{"id":"back"}')
  await until(() => p.heard('ack 1'))
  // Another writer answers between the two sends of this running game.
  appendFileSync(replies, '{"version":1,"action":"more","round":"back","seq":8}\n')
  writeFileSync(cursor, '{"seq":8}')
  await until(() => p.heard('ack 9'))
  assert.equal((await p.done)[0], 0)
  assert.deepEqual(lines().map(s => JSON.parse(s).seq), [1, 8, 9])
  const next = native('restart')
  await until(() => next.heard('round "back"'))
  assert.equal((await next.done)[0], 0)
  assert.equal(JSON.parse(readFileSync(live)).at, 0)
  console.log('Native exit, interleaved writers, damaged log, blocked writes, restore, size and restart passed')
}

async function webCases(until) {
  let mode = 'unreadable', failures = 0, gets = 0, etag = false, saved = []
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    if (!path.startsWith('/takes/')) {
      const file = path === '/' ? 'index.html' : path.slice(1)
      if (!/^[\w.-]+$/.test(file) || !['.html', '.js', '.wasm'].includes(extname(file)) || !existsSync(web + '/' + file)) { res.writeHead(404).end(); return }
      res.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' }[extname(file)])
      res.end(readFileSync(web + '/' + file))
      return
    }
    if (mode === 'away') { req.socket.destroy(); return }
    res.setHeader('Takes-Relay', 'this game')
    if (path === '/takes/round') {
      ++gets
      res.setHeader('Takes-Read', String(saved.length))
      if (mode === 'unreadable') { res.writeHead(503).end('{"error":"read failed"}'); return }
      if (mode === 'large') { res.end(' '.repeat(65537)); return }
      if (req.headers['if-none-match'] === '"r"') { etag = true; res.writeHead(304).end(); return }
      res.setHeader('ETag', '"r"')
      res.end('{"id":"web"}')
      return
    }
    let data = ''
    for await (const chunk of req) data += chunk
    if (path === '/takes/live') { res.writeHead(204).end(); return }
    const reply = JSON.parse(data)
    if (mode === 'refuse' && reply.note === 'hello 1') { res.writeHead(422).end('{"error":"bad amount"}'); return }
    if (mode === 'refuse' && !failures++) { res.writeHead(503).end(); return }
    saved.push(reply.note)
    res.end(JSON.stringify({ seq: saved.length }))
  })
  const browser = await launch()
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const port = server.address().port, url = 'http://127.0.0.1:' + port + '/?BONES_HEADLESS=1&BONES_BLOOD_TYPES=' + port
    let log = ''
    const page = await browser.newPage()
    page.on('console', m => { log += m.text() + '\n' })
    page.on('pageerror', e => { log += e.message + '\n' })
    const heard = s => until(() => log.includes(s), 15000).catch(e => { throw Error(e.message + '\n' + log) })
    // A published page cannot turn on the local relay with a query string.
    let loaded = false
    await page.route('https://published.invalid/**', route => {
      const file = new URL(route.request().url()).pathname.slice(1) || 'index.html'
      if (file === 'blood_types.js') loaded = true
      return /^[\w.-]+$/.test(file) && existsSync(web + '/' + file) ? route.fulfill({ path: web + '/' + file }) : route.abort()
    })
    await page.goto('https://published.invalid/?BONES_HEADLESS=1&BONES_BLOOD_TYPES=' + port)
    await heard('on false')
    assert(!loaded && !gets)
    // A 503 for round still reaches the relay. Queue a new reply during recovery.
    await page.goto(url.split('&')[0])
    await page.evaluate(async port => {
      const { relay } = await import('./blood_types.js')
      const open = () => relay(String(port), () => 'test')
      const text = n => JSON.stringify({ session: 'a', at: n, round: 'x', note: n })
      const old = open()
      await old(6, text(1))
      await old(6, text(2))
      const fresh = open()
      await fresh(6, text(3))
      if (await fresh(1) !== '') throw Error('Offered an unreadable round')
      if (await fresh(5, text(3)).then(() => true, () => false)) throw Error('Overtook a saved reply')
      window.retry = () => fresh(5, text(3))
    }, port)
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('test:waiting')).length === 1)
    await page.evaluate(async () => { await window.retry(); sessionStorage.clear() })
    assert.deepEqual(saved, [1, 2, 3])
    saved = []
    mode = 'large'
    log = ''
    await page.addInitScript(() => {
      if (location.search.includes('BONES_WORKER=0')) Storage.prototype.setItem = () => { throw Error('full') }
    })
    // Even a request from a running game must leave the page alone if storage is blocked.
    await page.goto(url + '&BONES_WORKER=0&BLOOD_TYPES_TEST=blocked')
    await heard('64 KiB')
    mode = 'refuse'
    await heard('refused bad amount')
    assert(log.includes('hello 1'))
    await heard('ack 1')
    assert.equal(log.split('Blood Types could not save this tab').length - 1, 1)
    assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'navigate')
    assert(etag && failures === 2)
    assert.deepEqual(saved, ['hello 2'])
    log = ''
    saved = []
    mode = 'ok'
    await page.goto(url + '&BLOOD_TYPES_TEST=early')
    await heard('round "web"')
    assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'navigate')
    log = ''
    await page.goto(url + '&BONES_WORKER=1&BLOOD_TYPES_TEST=reload')
    await heard('round "web"')
    mode = 'away'
    await heard('queued 2')
    await heard('restore {"version":1,"engine":"bones","game":"Probe","at":42,"round":"web"')
    assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'reload')
    const waiting = () => page.evaluate(() => JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(k => k.endsWith(':waiting'))) || '[]').length)
    assert.equal(await waiting(), 2)
    await sleep(400)
    assert.equal(saved.length, 0)
    mode = 'ok'
    await until(() => saved.length === 2)
    await heard('read 2')
    assert.deepEqual(saved, ['hello 1', 'hello 2'])
    assert.equal(await waiting(), 0)
    log = ''
    await page.goto(url + '&BLOOD_TYPES_TEST=restart')
    await heard('round "web"')
    assert.equal(saved.length, 2)
    console.log('Web size, ETag, 422, 503, disconnect, reload, order, cursor and restart passed (' + gets + ' polls)')
  } finally {
    server.close()
    server.closeAllConnections()
    await browser.close()
  }
}
