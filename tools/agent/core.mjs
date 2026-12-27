// Shared ground: the workspace, refusals, sessions, locks, child processes.
import '../windows.mjs'
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, lstatSync, readdirSync, readFileSync, existsSync, realpathSync, writeFileSync, openSync, closeSync, rmSync, statSync, renameSync, linkSync } from 'node:fs'
import { join, resolve, dirname, relative, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadavg, availableParallelism } from 'node:os'

export const ROOT = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '../..'))
/** The version of the engine this copy holds. */
export const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
export const WIN = process.platform === 'win32'
export const sleep = ms => new Promise(r => setTimeout(r, ms))

/// An answer that is "no": what is wrong and what to do about it. Never a stack trace.
export class Refusal extends Error { constructor(why, todo) { super(todo ? `${why}\nDo: ${todo}` : why); this.refusal = true } }

const SESSION = /^[A-Za-z0-9_-]{1,40}$/
/// Files of one assistant. `BONES_SESSION` names it; every name gets its own builds, runs, scripts and pictures.
export class Session {
  constructor(name = process.env.BONES_SESSION || 'main') {
    if (!SESSION.test(name)) throw new Refusal(`"${name}" is not a session name`, 'use letters, digits, - and _ in BONES_SESSION')
    this.name = name; this.dir = join(ROOT, 'build/agent', name)
  }
  path(...p) { const f = join(this.dir, ...p); mkdirSync(dirname(f), { recursive: true }); return f }
}
/** A path as it is written in messages and compared with patterns: from the workspace, with slashes on Windows too. */
export const rel = p => relative(ROOT, p).replaceAll(sep, '/')
/** An argument for a program of ours, which takes the name of a file from behind the last slash: paths of the workspace have slashes on Windows too. */
export const slashed = a => sep === '\\' && a.includes(ROOT) ? a.replaceAll(sep, '/') : a
/** What such a program said, with paths from the workspace. */
export const bare = text => text.replaceAll(ROOT + sep, '').replaceAll(ROOT.replaceAll(sep, '/') + '/', '')

/// Resolves a path from an argument and refuses anything outside `base`, also through symbolic links.
export function inside(p, base = ROOT, what = 'path') {
  if (typeof p !== 'string' || !p || p.includes('\0')) throw new Refusal(`${what} is empty or malformed`, 'give a path inside the workspace')
  const full = resolve(ROOT, p), there = f => { try { lstatSync(f); return true } catch { return false } }; let top = full; const tail = [], out = () => { throw new Refusal(`${what} "${p}" is outside ${rel(base) || 'the workspace'}`, `use a path under ${rel(base) || ROOT}`) }
  // On Windows a path may begin with a drive that is not there: nothing is above it.
  while (!there(top)) { if (dirname(top) === top) out(); tail.unshift(top.slice(dirname(top).length).replace(/^[/\\]/, '')); top = dirname(top) }
  // A link to something that does not exist yet would be followed by whoever writes it.
  if (!existsSync(top)) throw new Refusal(`${what} "${p}" goes through a link that leads nowhere`, `remove ${rel(top)}`)
  const real = join(realpathSync(top), ...tail), r = relative(existsSync(base) ? realpathSync(base) : base, real)
  if (r === '..' || r.startsWith('..' + sep) || isAbsolute(r)) out()
  return real
}
/// Where a tool may write a file an assistant names: under build/, with the right ending.
export function output(p, ext) {
  const f = inside(p, join(ROOT, 'build'), 'output file')
  if (!f.endsWith(ext)) throw new Refusal(`output file "${p}" must end in ${ext}`)
  mkdirSync(dirname(f), { recursive: true }); return f
}

const dirs = d => existsSync(join(ROOT, d)) ? readdirSync(join(ROOT, d)).filter(n => existsSync(join(ROOT, d, n, 'package.blood'))).sort() : []
/// Games are the packages that have an entry point.
export const games = () => dirs('games').filter(n => /entry:/.test(readFileSync(join(ROOT, 'games', n, 'package.blood'), 'utf8')))
export const packages = () => [...dirs('engine').map(n => 'engine/' + n), ...dirs('organs').map(n => 'organs/' + n), ...dirs('games').map(n => 'games/' + n)]
/// What a package is, from its manifest or, failing that, the first comment of its main file.
export function summary(p) {
  const first = f => { try { return readFileSync(join(ROOT, p, f), 'utf8').match(/^\/\/\/ (.*)$/m)?.[1] } catch { return '' } }
  return (first('package.blood') || first(p.split('/')[1] + '.blood') || '').replace(/^`[^`]*`: /, '')
}
export function game(name) {
  if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,40}$/.test(name) || !games().includes(name)) throw new Refusal(`there is no game "${name}"`, `pick one of: ${games().join(', ')}; or make it with: bones new NAME`)
  return name
}
export function pkg(name) {
  const all = packages(), p = all.find(x => x === name || x.split('/')[1] === name)
  if (!p) throw new Refusal(`there is no package "${name}"`, `pick one of: ${all.join(', ')}`)
  return p
}
/// Observable: it uses engine/agent itself, or engine/kit, which does.
export const hasAgent = g => /name:\s*"(agent|kit)"/.test(readFileSync(join(ROOT, 'games', g, 'package.blood'), 'utf8'))

/// The file names a value may hold: all of it, and its parts, since a game may split a list where it likes ("a.vfx,b.vfx").
const names = s => [s, ...s.replaceAll(ROOT + sep, '').replaceAll(ROOT + '/', '').split(/[\s,;|=]+|:(?!\/\/)/).filter(p => p && !/^[/\\]+$/.test(p))]
/// Does a file of the game itself ask for this setting?
export const reads = (g, name) => readdirSync(join(ROOT, 'games', g), { recursive: true }).some(f => f.endsWith('.blood') && readFileSync(join(ROOT, 'games', g, f), 'utf8').includes(`env("${name}")`))
/// Settings a caller may pass to a game: only names some source file asks for, so a typo is caught and nothing else gets through.
const OURS = /^(BONES_LINK|BONES_LINK_TOKEN|BONES_LINK_IDLE|BONES_PAUSED|BONES_SHOT|BONES_SCRIPT|BONES_FRAMES|BONES_HEADLESS|BONES_SAVE|BONES_ASSETS|BONES_LAZY|BONES_DRAW)$/
export function settings(g, env = {}) {
  if (typeof env !== 'object' || env === null || Array.isArray(env)) throw new Refusal('env must be an object of names and texts')
  const known = new Set(['BONES_SIZE'])
  const scan = d => { for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) scan(join(d, e.name)); else if (e.name.endsWith('.blood')) for (const m of readFileSync(join(d, e.name), 'utf8').matchAll(/\benv\("([A-Z][A-Z0-9_]*)"/g)) known.add(m[1]) }
  scan(join(ROOT, 'games', g)); if (Object.keys(env).length) for (const p of packages()) if (!p.startsWith('games/')) scan(join(ROOT, p))
  const out = {}
  for (const [k, v] of Object.entries(env)) {
    if (OURS.test(k)) throw new Refusal(`${k} is set by the tools`, 'use the option of the command instead (frame, size, play, draw, out)')
    if (!known.has(k)) throw new Refusal(`${g} reads no setting named ${k}`, `it reads: ${[...known].filter(x => !OURS.test(x)).join(', ')}`)
    const s = String(v); if (s.length > 1000 || s.includes('\0')) throw new Refusal(`the value of ${k} is too long`)
    // Many settings name a file to read or write, such as BONES_RECORD; which ones, only the game knows.
    if (s) for (const p of names(s)) inside(p, ROOT, `the value of ${k}`); out[k] = s
  }
  return out
}

/// A warning when other work makes timings useless, else ''.
export const busy = () => { const l = loadavg()[0], n = availableParallelism(); return l > n ? `the machine is busy (load ${l.toFixed(0)} on ${n} cores): times are too high` : '' }
/// The same for the graphics chip, asked before our own game starts. macOS tells, and Linux with an NVIDIA card.
export function gpuBusy() {
  const ask = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })
  try { const n = process.platform === 'darwin' ? Number(/"Device Utilization %"=(\d+)/.exec(ask('ioreg', ['-r', '-d1', '-c', 'IOAccelerator']))?.[1]) : Math.max(...ask('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits']).trim().split('\n').map(Number)); return n > 40 ? `other programs already use ${n}% of the GPU: GPU times are too high and were not compared` : '' } catch { return '' }
}
export const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
/// Where a run listens: at its socket, on Windows at a pipe with the last two names of that path. engine/plat/native/link.c has the same rule, and says why.
export const door = sock => WIN ? '\\\\.\\pipe\\' + sock.split(/[\\/]/).filter(Boolean).slice(-2).join('-') : sock
export const powershell = script => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
/// Windows has no groups. There this ends a program and all it started: whoever names one of them as parent and is not older, for the numbers of processes are used again. The program
/// itself was started at `since` and has ended at `until`, if it has: from then on its number may be another's. Gives the numbers of those that do not end.
/// When a process in the middle has gone, its children may be missed. For shells of Git, `ps` still finds the whole group as long as its leader is there.
function tree(pid, since, until) {
  let from = until ? [] : [pid]; if (!until) try { const all = execFileSync('ps', [], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map(l => l.replace(/^\s*[SIO]?\s+/, '').split(/\s+/).slice(0, 4).map(Number)), first = all.find(p => p[3] === pid && p[0] === p[2]); if (first) from = all.filter(p => p[2] === first[2]).map(p => p[3]) } catch {}
  const at = ms => `[DateTimeOffset]::FromUnixTimeMilliseconds(${ms}).LocalDateTime` // the clock of processes may be a tick of 16 ms behind that of Node
  return powershell(`$all = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate | ? { $_.CreationDate -ge ${at(since - 50)} })
$end = @($all | ? { @(${from.join(',')}) -contains $_.ProcessId -or ($_.ParentProcessId -eq ${pid} -and $_.CreationDate -le ${at(until || Date.now())}) })
for ($i = 0; $i -lt $end.Count; $i++) { $p = $end[$i]; $end += @($all | ? { $_.ParentProcessId -eq $p.ProcessId -and $_.CreationDate -ge $p.CreationDate -and $end.ProcessId -notcontains $_.ProcessId }) }
$run = @($end | % { $e = $_; $p = try { [Diagnostics.Process]::GetProcessById($e.ProcessId) } catch {}; $t = try { $p.StartTime } catch { $e.CreationDate }; if ($p -and [Math]::Abs(($t - $e.CreationDate).TotalSeconds) -lt 1) { $p } })
$run | % { try { $_.Kill() } catch {} }
$run | ? { try { !$_.WaitForExit(2000) } catch { $true } } | % { $_.Id }`).split(/\s+/).filter(Boolean)
}
/// The programs in Blood that play games themselves (tools/record, tools/players, tools/bench) have no way to a game on Windows. Said before anything is built.
export function unixOnly(name) { if (WIN) throw new Refusal(`${name} works on Linux and macOS only: it speaks to its games through a socket that Windows does not have (docs/WINDOWS.md)`, 'bones playtest GAME plays a game on Windows too') }
/// On Windows `since` has to say when the program was started, and `until` when it ended, if it did. What goes wrong there is thrown.
export function killGroup(pid, sig = 'SIGTERM', since, until) {
  if (WIN) { let left; try { left = tree(pid, since, until) } catch (e) { throw new Error(`what it started could not be looked for (${e.message.split('\n')[0]})`) } if (left.length) throw new Error(`process ${left.join(', ')} does not end`); return }
  try { process.kill(-pid, sig) } catch { try { process.kill(pid, sig) } catch {} }
}

/// Runs a program without a shell. Resolves with its exit code and at most `limit` characters of output (the end is kept).
/// Output ends when nobody holds it any more. After a timeout or a cancellation that is right after the end of all of them; on Windows, where one may be missed, it is waited for three seconds.
export function exec(cmd, args, { env = {}, timeout = 600000, limit = 400000, signal, cwd = ROOT } = {}) {
  return new Promise((ok, no) => {
    if (signal?.aborted) return no(new Refusal('cancelled'))
    const t0 = Date.now(), p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true }); let out = '', err = '', late = false, ended = 0, left = '', bound
    const stop = (why, sure = '') => {
      if (WIN && late) return; late = () => new Refusal(why + (left ? `, but ${left}` : sure)); if (!WIN) return killGroup(p.pid, 'SIGKILL')
      try { killGroup(p.pid, 'SIGKILL', t0, ended) } catch (e) { left = e.message; p.kill('SIGKILL') }
      bound = setTimeout(() => { clearTimeout(timer); left ||= 'something that it started may still run'; for (const s of [p.stdout, p.stderr]) s.destroy(); p.unref(); signal?.removeEventListener('abort', cancel); no(late()) }, 3000)
    }
    const timer = setTimeout(() => stop(`${cmd.split('/').pop()} took longer than ${timeout / 1000} s`, ' and was stopped'), timeout), cancel = () => stop('cancelled')
    signal?.addEventListener('abort', cancel, { once: true })
    p.stdout.setEncoding('utf8').on('data', d => { out = (out + d).slice(-limit) }); p.stderr.setEncoding('utf8').on('data', d => { err = (err + d).slice(-limit) })
    p.on('exit', () => { ended = Date.now() }); p.on('error', e => { clearTimeout(timer); no(new Refusal(`cannot run ${cmd}: ${e.message}`)) })
    p.on('close', (code, sig) => { clearTimeout(timer); clearTimeout(bound); signal?.removeEventListener('abort', cancel); late ? no(late()) : ok({ code: code ?? 128, sig, out, err, all: out + err }) })
  })
}

/// Holds build/agent/locks/NAME while `f` runs. Waits for another live holder, until `signal` cancels; takes over from a dead one.
export async function lock(name, f, { wait = 600000, signal } = {}) {
  const file = join(ROOT, 'build/agent/locks', name.replace(/[^A-Za-z0-9_.-]/g, '_')); mkdirSync(dirname(file), { recursive: true })
  let denied = 0
  for (const t0 = Date.now(); ;) {
    if (signal?.aborted) throw new Refusal('cancelled')
    try { const fd = openSync(file, 'wx'); writeFileSync(fd, String(process.pid)); closeSync(fd); break } catch (e) {
      // Windows denies a file for the moment in which another program deletes it.
      if (e.code === 'EEXIST') denied = 0; else if (!WIN || e.code !== 'EPERM' || Date.now() - (denied ||= Date.now()) > 2000) throw e
    }
    let pid = 0, age = 0; try { pid = +readFileSync(file, 'utf8'); age = Date.now() - statSync(file).mtimeMs } catch {}
    // An empty file is a holder that has not written its number yet, unless it is old.
    if (pid ? !alive(pid) : age > 2000) {
      // Move it aside, and put it back if another waiter was faster and this is already its lock.
      const old = `${file}.${process.pid}`; try { renameSync(file, old); const now = +readFileSync(old, 'utf8'); if (now && now !== pid && alive(now)) linkSync(old, file); rmSync(old, { force: true }) } catch {} continue
    }
    if (Date.now() - t0 > wait) throw new Refusal(`process ${pid} has held the lock "${name}" for ${Math.round(wait / 1000)} s`, 'wait for it, or stop it')
    await sleep(60)
  }
  try { return await f() } finally { rmSync(file, { force: true }) }
}
