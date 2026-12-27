// Starts games and talks to them. A native game listens on a private Unix socket itself, on Windows on a pipe; a web game is held by
// web-host.mjs, which listens on the same kind of socket and passes the lines to the page.
import { PATIENCE } from './web-start.mjs'
import { spawn, execFileSync } from 'node:child_process'
import { connect as dial } from 'node:net'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, basename, dirname } from 'node:path'
import { existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, statSync, writeFileSync, rmSync, readdirSync, lstatSync, realpathSync } from 'node:fs'
import { ROOT, WIN, Refusal, sleep, alive, killGroup, powershell, door, hasAgent } from './core.mjs'
import { apart, cleared, pause, remove } from '../windows.mjs'
import { chunks } from './script.mjs'

// On Linux `ps` counts the start back from the clock on the wall, and says another second when that clock is set. The kernel's own count since the start of the machine stays.
const ticks = pid => { const s = readFileSync(`/proc/${pid}/stat`, 'utf8'); return `${readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()} ${s.slice(s.lastIndexOf(')') + 2).split(' ')[19]}` }
/// When processes started, by their numbers. Windows takes a third of a second to tell it, for one as for many.
const births = pids => new Map(!pids.length ? [] : powershell(`foreach ($i in ${pids}) { try { "$i $([Diagnostics.Process]::GetProcessById($i).StartTime.ToFileTimeUtc())" } catch {} }`).split(/\r?\n/).map(l => l.split(' ')).map(([i, t]) => [+i, t]))
const born = pid => { try { return WIN ? births([pid]).get(pid) ?? '' : process.platform === 'linux' ? ticks(pid) : execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' }).trim() } catch { return '' } }
/// Whether the process of a record still runs. It refuses when another process has the number now, or when that cannot be told. Nothing is ended before this was asked.
function same(r, known) {
  if (!alive(r.pid)) return false
  const t = known ? known.get(r.pid) : born(r.pid)
  if (t && t === r.born) return true
  if (!alive(r.pid)) return false // it may have ended while PowerShell was starting
  throw new Refusal(WIN && !t ? `PowerShell did not report when process ${r.pid} started` : 'process start time does not match')
}
/// The start of every process that the records of a folder name, asked for all at once. Not asked again: runs that this program found to be right before, as long as their pipe is there.
/// Its name is only theirs, and it goes with the process that made it. That is enough to list a run, not to end one.
const right = new Map(), mark = r => right.set(r.sock, `${r.pid} ${r.born}`)
function starts(d, files) {
  let pipes = []; try { pipes = readdirSync(door('')) } catch {}
  const ask = [], known = new Map()
  for (const f of files) try {
    const r = JSON.parse(readFileSync(join(d, f), 'utf8')); if (!Number.isSafeInteger(r.pid) || !alive(r.pid)) continue
    if (right.get(r.sock) === `${r.pid} ${r.born}` && pipes.includes(door(r.sock).slice(door('').length))) known.set(r.pid, r.born); else ask.push(r.pid)
  } catch {}
  try { return new Map([...known, ...births(ask)]) } catch { return known }
}
/// Deletes what a run leaves. Windows holds the files of a program for a moment after its end: there this goes on for two seconds while Node does other things, and at the end of this
/// program at once (`left`, with the run that may still need it). Whatever stays in spite of that is left in the folder for temporary files.
const left = new Map()
const clear = d => { if (!WIN) return rmSync(d, { recursive: true, force: true }); left.set(d, null); return cleared(d).catch(() => {}).finally(() => left.delete(d)) }
export const readLog = (r, n = 12) => { try { return readFileSync(r.log, 'utf8').trimEnd().split('\n').slice(-n).join('\n') } catch { return '' } }

/// The lines of a log that explain why a game ended, else its last ones.
export const reason = r => { const l = readLog(r, 400).split('\n'), hit = l.filter(x => /^\[bones|^bones: |^blood (trap|failure)|page error|no Chromium/.test(x)); return (hit.length ? [...new Set(hit)].slice(0, 5) : l.slice(-8)).join('\n') || '(it is empty)' }

// Games of this process that nobody asked to keep: they end with it.
const mine = new Set(), over = new WeakSet()
// Nothing can be awaited here. Give the games a moment to end, and leave the files of any that are still running.
process.on('exit', () => {
  for (const r of mine) forget(r)
  const t0 = Date.now(), lives = r => r && !over.has(r) && alive(r.pid), kept = new Set()
  for (const [d, r] of left) {
    if (kept.has(r)) continue
    while (lives(r) && Date.now() - t0 < (r.web ? 6000 : 2000)) pause(20)
    if (lives(r)) { kept.add(r); stayed(r); continue }
    try { remove(d) } catch {}
  }
})
const stayed = r => console.warn(`bones: ${r.id} did not end (process ${r.pid}), leaving ${r.dir}, ${r.save} and ${r.log}`)

/// Starts a built game. Options: exe or web (folder), size, env, headless, paused, script, frames, shot, idle, assets (another folder than the game's), blind (natively without a graphics card),
/// stays (Runs.keep comes next. Without it a native game on Windows ends with this program, and a web host as soon as it sees that this program is gone).
/// The record it returns is plain data: any process that can read it can connect.
export function start(session, game, o) {
  const id = `${game}-${randomBytes(3).toString('hex')}`, dir = mkdtempSync(join(tmpdir(), 'bones-')), token = randomBytes(24).toString('hex'), sock = join(dir, 's'), log = session.path('logs', id + '.log'), save = session.path('save', id, 'x').slice(0, -2)
  mkdirSync(save, { recursive: true }); const assets = o.assets ?? join(ROOT, 'games', game, 'assets')
  const set = { ...o.env, ...(o.size ? { BONES_SIZE: o.size } : {}), ...(o.headless !== false ? { BONES_HEADLESS: '1' } : {}), ...(o.paused ? { BONES_PAUSED: '1' } : {}), ...(o.lazy ? { BONES_LAZY: '1' } : {}), ...(o.blind ? { BONES_DRAW: '0' } : {}), ...(o.frames ? { BONES_FRAMES: String(o.frames) } : {}) }
  const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(BONES|REALM)_/.test(k)) delete env[k]
  Object.assign(env, { BONES_LINK: sock, BONES_LINK_TOKEN: token })
  let cmd = o.exe, args = o.args ?? []
  if (o.web) { cmd = process.execPath; args = [join(ROOT, 'tools/agent/web-host.mjs')]; env.BONES_WEB = JSON.stringify({ dir: o.web, set: { ...set, ...(hasAgent(game) ? { BONES_LINK: '1', BONES_LINK_IDLE: '0' } : {}) }, size: o.size || '1280x720', script: o.script, stays: !!o.stays }) }
  else { Object.assign(env, set, { BONES_SAVE: save, BONES_LINK_IDLE: String(o.idle ?? 900) }); if (existsSync(assets)) env.BONES_ASSETS = assets; if (o.script) env.BONES_SCRIPT = o.script; if (o.shot) env.BONES_SHOT = o.shot }
  const fd = openSync(log, 'w', 0o600), p = (WIN && (o.web || o.stays) ? apart : spawn)(cmd, args, { cwd: ROOT, env, stdio: ['ignore', fd, fd], detached: true, windowsHide: o.headless !== false || !!o.web }); closeSync(fd)
  const r = { id, game, pid: p.pid, sock, token, log, dir, save, web: !!o.web, blind: !!o.blind && !o.web, window: o.headless === false && !o.web, part: o.part, linked: !o.part && (!!o.web || hasAgent(game)), started: Date.now(), env: o.env || {} }
  const state = { r, code: undefined, sig: null, exited: null }; mine.add(r)
  state.exited = new Promise(ok => { p.on('error', e => { state.code = 127; state.sig = e.message; ok(state) }); p.on('exit', (code, sig) => { over.add(r); state.code = code; state.sig = sig; ok(state) }) })
  return state
}
/// Native games turn SIGTERM into a quit event they may never read, so they are killed; the web host closes its browser first,
/// and the server of a world saves it. On Windows this takes a moment longer than the call: whoever wants to know when, awaits it. There a part of a world is ended outright,
/// without saving (the server of a world does not run there), and a game that does not end keeps its files.
export function discard(r, log = false) {
  mine.delete(r)
  if (!WIN) { if (r.pid > 1) killGroup(r.pid, r.web || r.part ? 'SIGTERM' : 'SIGKILL'); clear(r.dir); clear(r.save); if (log) rmSync(r.log, { force: true }); return }
  const files = [r.dir, r.save]; if (log) files.push(r.log)
  for (const f of files) left.set(f, r)
  return end(r).then(ended => {
    if (ended) return Promise.all(files.map(clear))
    if (left.has(r.dir)) stayed(r)
    for (const f of files) left.delete(f)
  })
}
/// Removes the logs of finished one-off runs.
export const forget = r => discard(r, true)
/// Windows has no signals. There a game, which starts no programs, is ended by itself, and a web host is asked to end by a file beside its socket, so that it closes its browser first. It gives
/// itself five seconds for that. When it is still there after `wait` ms, it is ended with its browser, if it is the process of the record. Tells whether the run has ended.
async function end(r, wait = 8000) {
  const gone = async ms => { for (const t0 = Date.now(); !over.has(r) && alive(r.pid); await sleep(20)) if (Date.now() - t0 > ms) return false; return true }
  try { if (r.web) writeFileSync(r.sock + '.quit', ''); else if (!over.has(r)) process.kill(r.pid) } catch {}
  if (await gone(wait)) return true
  const t = r.web && born(r.pid) // in units of 100 ns since 1601
  if (t && t === (r.born || t)) try { killGroup(r.pid, 'SIGKILL', Math.floor(t / 10000) - 11644473600000) } catch {}
  return gone(1000)
}

// A saved record can outlive its process or be copied from another session. Only clean up
// a private directory that still holds our original record of this run.
const owner = (s, r) => JSON.stringify([s.dir, r.id, r.pid, r.born, r.token])
function owns(s, r, file) {
  if (!Number.isSafeInteger(r.pid) || r.pid <= 1 || !/^[a-zA-Z0-9_-]+-[0-9a-f]{6}$/.test(r.id) ||
      file !== r.id + '.json' || !/^[0-9a-f]{48}$/.test(r.token)) return false
  if (r.save !== join(s.dir, 'save', r.id) || r.log !== join(s.dir, 'logs', r.id + '.log') ||
      r.sock !== join(r.dir, 's') || !/^bones-[a-zA-Z0-9]{6}$/.test(basename(r.dir))) return false
  const marker = join(r.dir, '.owner')
  return realpathSync(dirname(r.dir)) === realpathSync(tmpdir()) && lstatSync(r.dir).isDirectory() &&
    lstatSync(marker).isFile() && readFileSync(marker, 'utf8') === owner(s, r) &&
    [join(s.dir, 'run'), dirname(r.save), dirname(r.log)].every(d => realpathSync(d) === d)
}

/// The runs that are being stopped, by session and name.
const going = new Map()

/// Records of running games, so that later commands and other processes find them.
export const Runs = {
  file: (s, id) => s.path('run', id + '.json'),
  /// Awaits nothing. On Windows a game whose start cannot be read is ended instead: nobody could stop it later.
  keep(s, r) {
    r.born = born(r.pid); if (WIN && r.born) mark(r)
    if (WIN && !r.born && alive(r.pid)) { forget(r); throw new Refusal(`cannot keep ${r.game}: PowerShell did not report when process ${r.pid} started, so it was asked to stop`, 'check that PowerShell is in PATH and answers within 20 s, then try again') }
    writeFileSync(join(r.dir, '.owner'), owner(s, r), { flag: 'wx', mode: 0o600 })
    writeFileSync(this.file(s, r.id), JSON.stringify(r), { flag: 'wx', mode: 0o600 })
    mine.delete(r)
  },
  list(s) {
    const d = join(s.dir, 'run'); if (!existsSync(d)) return []
    const runs = [], files = readdirSync(d).filter(f => f.endsWith('.json')), known = WIN && starts(d, files)
    for (const f of files) {
      const file = join(d, f)
      try {
        const r = JSON.parse(readFileSync(file, 'utf8'))
        if (!owns(s, r, f)) throw new Error('run ownership does not match')
        if (same(r, known)) {
          if (WIN) mark(r)
          runs.push(r)
        } else {
          clear(r.dir); clear(r.save)
          rmSync(file, { force: true })
        }
      } catch (e) { if (existsSync(file)) console.warn(`bones: leaving ${file} alone (${e.message})`) }
    }
    return runs.sort((a, b) => a.started - b.started)
  },
  /// The servers or crowds of a shared world, see world.mjs.
  parts(s, g, part) { return this.list(s).filter(r => r.game === g && r.part === part) },
  /// The live run a command means: by game or id; the only one when nothing is named.
  find(s, name) { const all = this.list(s).filter(r => !r.part), hit = name ? all.filter(r => r.id === name || r.game === name) : all; return hit.at(-1) },
  need(s, name) { const r = this.find(s, name); if (!r) throw new Refusal(`${name || 'no game'} is ${name ? 'not ' : ''}running in session "${s.name}"`, `start it with: bones run ${name || 'GAME'}`); return r },
  /// Resolves when the run has ended, on Unix as soon as it was told to. A run that does not end keeps its record.
  async stop(s, r, wait) {
    // A start that loses its link and the call that stopped it may both be here.
    const key = owner(s, r); if (going.has(key)) return going.get(key)
    if (!mine.has(r)) {
      if (!existsSync(join(s.dir, 'run', r.id + '.json')) && !alive(r.pid)) return
      if (!owns(s, r, r.id + '.json')) throw new Refusal('run ownership does not match')
      if (!same(r)) over.add(r)
    }
    if (WIN) {
      const done = end(r, wait).then(async ended => {
        if (!ended) throw new Refusal(`${r.id} does not end: process ${r.pid} is still there`, 'try again with: bones stop; or end that process yourself')
        mine.delete(r); await Promise.all([clear(r.dir), clear(r.save)]); await cleared(this.file(s, r.id))
      })
      going.set(key, done); try { await done } finally { going.delete(key) }
    } else { discard(r); rmSync(this.file(s, r.id), { force: true }) }
  }
}

/// How long a start may stand still before it counts as hung. One shader can take macOS minutes on a busy machine.
const STALL = 600000
/// How far a native game has come: pipelines compiled, whether it has drawn a frame, and ms since the last of either.
export function progress(r) { try { const f = r.sock + '.start', [n, d] = readFileSync(f, 'utf8').split(' ').map(Number); return { n, drawn: d === 1, age: Date.now() - statSync(f).mtimeMs } } catch { return { n: 0, drawn: false, age: Date.now() - r.started } } }
/// True while a game that has not drawn yet may still be compiling.
export const starting = r => { const s = progress(r); return !r.web && !s.drawn && s.age < STALL }
export const waitingFor = (r, taken) => `${r.game}: ${Math.round((Date.now() - r.started) / 1000)} s, waiting for ${taken ? 'another command that holds its link' : r.web ? 'the browser to load it' : r.blind ? 'it to load' : `the system to compile its shaders (${progress(r).n} pipelines ready); later starts are faster`}`
/// Shows such a line: to an MCP client or a terminal through `ctx`, else as plain text.
export const teller = ctx => t => { ctx.progress?.(t); if (!process.stderr.isTTY) process.stderr.write(t + '\n') }

/// On Windows only one can wait for a link that is held; whoever comes third waits here, as long as a request waits for its answer.
const HELD = 120000
/// What a dial to a pipe may say that passes: nobody listens yet, all places are taken, or the other side has just hung up. Anything else stays.
const PASSES = ['ENOENT', 'EBUSY', 'ETIMEDOUT', 'EPIPE', 'ECONNRESET', 'ENOTCONN', 'EOF', 'EAGAIN']

/// Speaks to one game. Requests may be sent without waiting; replies come back in order.
export class Link {
  /// Waits as long as the game lives and its start makes progress; `say` hears every 10 s what it waits for. Gives up on a
  /// browser after `timeout`, a little later than web-host.mjs, which knows more, and on a game that has drawn frames for 10 s without opening its link.
  static async open(r, { timeout = PATIENCE + 60000, dead, say = teller({}) } = {}) {
    if (!r.linked) throw new Refusal(`${r.game} has no link, so it can only be started, filmed and stopped`, 'add engine/agent to it (docs/AGENTS_GUIDE.md, "Make it observable"): Dep "agent", Agent.open() in init, agent.begin after app.begin')
    // A dial to a pipe with no place left goes on by itself, for up to half a minute, so on Windows this looks after everything else meanwhile.
    let c = null, call = null, taken = 0; const dialled = () => new Promise(ok => { if (!WIN && !existsSync(r.sock)) return ok('ENOENT'); c = dial(door(r.sock)); c.once('connect', () => ok('')); c.once('error', ok) })
    try { for (let t0 = Date.now(), told = t0; ;) {
      if (dead?.() || !alive(r.pid)) throw new Refusal(`${r.game} stopped before it could be reached`, `read its log:\n${reason(r)}`)
      call ??= dialled(); const e = await (WIN ? Promise.race([call, sleep(300).then(() => 'taken')]) : call)
      if (e === '') { const s = c, l = new Link(r, s, say); c = null; s.write(r.token + '\n'); return l }
      const now = Date.now(), at = progress(r)
      if (e !== 'taken') call = null
      if (WIN && e.code && !PASSES.includes(e.code)) throw new Refusal(`the link of ${r.game} cannot be opened: ${e.message}`, 'only the user who started a game can speak to it')
      if (WIN) taken = e === 'taken' || e.code === 'EBUSY' || e.code === 'ETIMEDOUT' ? taken || now : 0
      if (taken && now - taken > Math.min(timeout, HELD)) throw new Refusal(`${r.game} is busy: another command has held its link for ${Math.round((now - taken) / 1000)} s`, 'wait until that one is done, or: bones stop')
      if (at.drawn && at.age > 10000 && !taken) throw new Refusal(`${r.game} draws frames but did not open its link`, `check that it calls Agent.open and agent.begin. Log:\n${readLog(r)}`)
      if (r.web ? now - t0 > timeout : !at.drawn && !starting(r)) throw new Refusal(`${r.game} did not open its link: nothing has happened for ${Math.round((r.web ? now - t0 : at.age) / 1000)} s`, `it compiled ${at.n} shader pipelines and drew no frame. Log:\n${readLog(r)}`)
      if (now - told > 10000) { told = now; say(waitingFor(r, taken)) }
      await sleep(4)
    } } finally { c?.destroy() }
  }
  constructor(r, s, say) {
    this.ticker = setInterval(() => { if (this.wait.size && starting(r)) say(waitingFor(r)) }, 10000).unref()
    this.r = r; this.s = s; this.n = 0; this.wait = new Map(); this.closed = false; let buf = []
    s.on('data', d => { let i, from = 0; while ((i = d.indexOf(10, from)) >= 0) { buf.push(d.subarray(from, i)); const line = Buffer.concat(buf).toString('utf8'); buf = []; from = i + 1; this.take(line) } if (from < d.length) buf.push(d.subarray(from)) })
    s.on('error', () => {}); s.on('close', () => { this.closed = true; clearInterval(this.ticker); for (const w of this.wait.values()) { clearTimeout(w.timer); w.no(this.gone()) } this.wait.clear() })
  }
  gone() { const e = new Refusal(`${this.r.game} stopped while it was being used`, `read its log:\n${reason(this.r)}`); e.gone = true; return e }
  take(line) { let m; try { m = JSON.parse(line) } catch { return } const w = this.wait.get(m.id); if (!w) return; this.wait.delete(m.id); clearTimeout(w.timer); m.ok ? w.ok(m) : w.no(new Refusal(m.error)) }
  ask(request, { timeout = 120000 } = {}) {
    if (this.closed) return Promise.reject(this.gone())
    if (/[\r\n]/.test(request)) return Promise.reject(new Refusal('a request may not contain line breaks'))
    const id = ++this.n
    return new Promise((ok, no) => {
      // A game may open its link first and compile afterwards: then the clock starts when it has drawn.
      const w = { ok, no }, late = () => { if (starting(this.r)) { w.timer = setTimeout(late, 5000); return } this.wait.delete(id); no(new Refusal(`${this.r.game} did not answer "${request.slice(0, 40)}" within ${timeout / 1000} s`, 'it may hang in a loop or be busy for another command; look at the log, then: bones stop')) }
      w.timer = setTimeout(late, timeout); this.wait.set(id, w); this.s.write(`${id} ${request}\n`)
    })
  }
  /// Plays events for `frames` ticks and returns the last state. draw: none, last, all, or settle, which draws the last 24 so that a picture looks as it does to a player.
  async play(events, frames, { from = 0, draw = 'settle', each } = {}) {
    let last; const list = chunks(events, frames, from), all = list.map(([n, e], i) => { const p = this.ask(`step ${n} ${(draw === 'last' || draw === 'settle') && i < list.length - 1 ? 'none' : draw} ${e}`, { timeout: 600000 }); p.catch(() => {}); return p })
    for (const p of all) { last = await p; each?.(last) } return last
  }
  close() { this.s.destroy() }
}
/// Connects, runs `f`, disconnects.
export async function using(r, f) { const l = await Link.open(r); try { return await f(l) } finally { l.close() } }
