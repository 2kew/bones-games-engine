// What Windows needs beside the other systems: jobs of tools/test.mjs, and what those start, open no window on somebody's screen (tools/windows.mjs);
// several browser builds may ask for their linker at once (tools/linker.sh).
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { createServer, connect } from 'node:net'; import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'
import { cleared } from '../../windows.mjs'
import { ROOT, Session, WIN, alive, door, exec, sleep } from '../core.mjs'; import { Link, Runs, discard, forget, start } from '../link.mjs'

const only = { skip: !WIN && 'elsewhere a run listens on a socket and hears signals, and programs have groups' }, idle = ms => ['-e', `setTimeout(() => {}, ${ms})`]
/// A run that is only a Node waiting, kept in a session of its own. Without NODE_OPTIONS what it starts detached goes on alone, as with other programs.
const loose = { NODE_OPTIONS: '' }, kept = (name, args = idle(30000)) => { const s = new Session(`test-${name}-${process.pid}`), p = start(s, 'agent_demo', { exe: process.execPath, args, stays: true, env: loose }); Runs.keep(s, p.r); return { s, p, r: p.r, file: Runs.file(s, p.r.id) } }
const gone = async pid => { for (let i = 0; i < 100 && alive(pid); i++) await sleep(20); return !alive(pid) }

test('on Windows a record whose process started at another time is neither listed nor ended, though its pipe is there', only, async t => {
  const { s, p, r, file } = kept('start'), warn = t.mock.method(console, 'warn', () => {}), pipe = createServer(c => c.destroy()).listen(door(r.sock)); await once(pipe, 'listening')
  try {
    // First as it is, so that this program has found the run to be right once.
    assert.deepEqual(Runs.list(s).map(x => x.id), [r.id]); assert.deepEqual(Runs.list(s).map(x => x.id), [r.id])
    for (const born of [String(BigInt(r.born) + 1n), 'stale', '', undefined]) {
      const odd = { ...r, born }; writeFileSync(file, JSON.stringify(odd)); writeFileSync(join(r.dir, '.owner'), JSON.stringify([s.dir, r.id, r.pid, odd.born, r.token]))
      assert.deepEqual(Runs.list(s), [], String(born)); await assert.rejects(Runs.stop(s, odd), /start time does not match/); assert.ok(alive(r.pid)); assert.ok(existsSync(file))
    }
    assert.equal(warn.mock.callCount(), 4)
  } finally { pipe.close(); await discard(r); await p.exited; rmSync(s.dir, { recursive: true, force: true }) }
})
test('on Windows a run can be found without listing pipes, but cannot be stopped without its start time', only, async t => {
  const { default: fs } = await import('node:fs'), { default: child } = await import('node:child_process'), { syncBuiltinESMExports } = await import('node:module')
  const { s, p, r } = kept('pipes'), read = fs.readdirSync
  t.mock.method(fs, 'readdirSync', (d, ...args) => { if (d === door('')) throw Error('no pipes'); return read(d, ...args) }); syncBuiltinESMExports()
  try {
    assert.equal(Runs.need(s).id, r.id)
    t.mock.method(child, 'execFileSync', () => { throw Error('no PowerShell') }); syncBuiltinESMExports()
    const warn = t.mock.method(console, 'warn', () => {}); assert.equal(Runs.list(s).length, 0); assert.match(warn.mock.calls[0].arguments[0], /PowerShell/)
    await assert.rejects(Runs.stop(s, r), /PowerShell/); assert.ok(alive(r.pid))
  } finally { t.mock.restoreAll(); syncBuiltinESMExports(); await discard(r); await p.exited; await cleared(s.dir) }
})
test('on Windows a web host that does not listen is ended with what it started, and a run that does not end keeps its record', only, async t => {
  const child = `const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { detached: true, stdio: 'ignore' }); console.log(c.pid); setTimeout(() => {}, 30000)`
  const a = kept('deaf', ['-e', child]), b = kept('stays')
  try {
    let pid; for (let i = 0; i < 200 && !pid; i++) { await sleep(20); pid = +readFileSync(a.r.log, 'utf8') } assert.ok(alive(pid))
    a.r.web = true; await Runs.stop(a.s, a.r, 100); assert.ok(!alive(a.r.pid)); assert.ok(await gone(pid), 'what it started'); for (const f of [a.file, a.r.dir, a.r.save]) assert.ok(!existsSync(f), f)
    const kill = process.kill, no = t.mock.method(process, 'kill', (pid, sig) => sig === 0 ? kill.call(process, pid, 0) : true)
    await assert.rejects(Runs.stop(b.s, b.r, 100), new RegExp(`${b.r.id} does not end: process ${b.r.pid} is still there`)); assert.ok(existsSync(b.file)); no.mock.restore()
    assert.deepEqual(Runs.list(b.s).map(x => x.id), [b.r.id]); await Runs.stop(b.s, b.r); assert.ok(!alive(b.r.pid)); assert.ok(!existsSync(b.file))
  } finally { for (const x of [a, b]) { await discard(x.r); await x.p.exited; rmSync(x.s.dir, { recursive: true, force: true }) } }
})
test('on Windows a game that cannot be forgotten keeps its files', only, async t => {
  const s = new Session('test-forget-' + process.pid), p = start(s, 'agent_demo', { exe: process.execPath, args: idle(30000) }), { r } = p
  const save = join(r.save, 'example'), kill = process.kill, warn = t.mock.method(console, 'warn', () => {})
  const no = t.mock.method(process, 'kill', (pid, sig) => pid === r.pid && sig !== 0 ? true : kill.call(process, pid, sig))
  try {
    writeFileSync(save, 'mine'); await forget(r); assert.ok(alive(r.pid))
    for (const f of [r.dir, save, r.log]) assert.ok(existsSync(f), f)
    assert.equal(readFileSync(save, 'utf8'), 'mine'); assert.equal(warn.mock.callCount(), 1); assert.ok(warn.mock.calls[0].arguments[0].includes(r.id))
  } finally { no.mock.restore(); await forget(r); await p.exited; await cleared(s.dir) }
})
test('on Windows a game whose start time is unknown is stopped instead of kept', only, async t => {
  const { default: child } = await import('node:child_process'), { syncBuiltinESMExports } = await import('node:module')
  const s = new Session('test-born-' + process.pid), p = start(s, 'agent_demo', { exe: process.execPath, args: idle(30000), stays: true }), { r } = p
  const no = t.mock.method(child, 'execFileSync', () => { throw Error('no PowerShell') }); syncBuiltinESMExports()
  try {
    assert.throws(() => Runs.keep(s, r), e => e.refusal && /PowerShell/.test(e.message)); assert.ok(await gone(r.pid))
    for (const f of [Runs.file(s, r.id), r.dir, r.save, r.log]) { for (let i = 0; i < 100 && existsSync(f); i++) await sleep(20); assert.ok(!existsSync(f), f) }
  } finally { no.mock.restore(); syncBuiltinESMExports(); await forget(r); await p.exited; await cleared(s.dir) }
})
test('on Windows a pipe that may not be opened is told at once, and one that is taken after a bounded wait', only, async () => {
  const { spawn } = await import('node:child_process'), r = { linked: true, pid: process.pid, game: 'probe', started: Date.now(), token: '0'.repeat(48), log: '', sock: join(tmpdir(), `bones-pipe-${process.pid}`, 's') }, shut = { ...r, sock: r.sock + 'hut' }, name = x => door(x.sock).slice(door('').length)
  // Two pipes: one that refuses this user, and one with a single place.
  const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$no = New-Object IO.Pipes.PipeSecurity; $no.AddAccessRule((New-Object IO.Pipes.PipeAccessRule([Security.Principal.WindowsIdentity]::GetCurrent().User, 'FullControl', 'Deny')))
$a = New-Object IO.Pipes.NamedPipeServerStream('${name(shut)}', 'InOut', 1, 'Byte', 'None', 0, 0, $no); $b = New-Object IO.Pipes.NamedPipeServerStream('${name(r)}', 'InOut', 1); 'there'; Start-Sleep 30`], { stdio: ['ignore', 'pipe', 'inherit'] })
  let first; try {
    await once(p.stdout, 'data'); let t0 = Date.now(); await assert.rejects(Link.open(shut), e => e.refusal && /cannot be opened: .*EPERM/.test(e.message)); assert.ok(Date.now() - t0 < 1000)
    first = connect(door(r.sock)); first.on('error', () => {}); await once(first, 'connect')
    t0 = Date.now(); await assert.rejects(Link.open(r, { timeout: 700 }), /probe is busy: another command has held its link/); assert.ok(Date.now() - t0 < 2000)
    // The wait ends with the game, too.
    t0 = Date.now(); await assert.rejects(Link.open(r, { dead: () => Date.now() - t0 > 400 }), /stopped before it could be reached/); assert.ok(Date.now() - t0 < 1500)
  } finally { first?.destroy(); p.kill(); await once(p, 'exit') }
})
test('on Windows a timeout ends what a program left behind, and claims nothing that it does not know', only, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bones-tree-')), at = join(dir, 'pid'), path = process.env.PATH
  const left = `const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { detached: true, stdio: 'inherit' }); require('fs').writeFileSync(process.argv[1], String(c.pid)); c.unref()`
  try {
    // The first one has ended long before the child that holds its output.
    await assert.rejects(exec(process.execPath, ['-e', left, at], { timeout: 1000, env: loose }), e => e.refusal && /took longer than 1 s and was stopped$/.test(e.message)); assert.ok(await gone(+readFileSync(at, 'utf8')), 'the child')
    // Nothing can look for others here: the program itself is ended all the same, and the answer says what is not known.
    const t0 = Date.now(); process.env.PATH = dir; await assert.rejects(exec(process.execPath, idle(30000), { timeout: 200 }), /took longer than 0\.2 s, but what it started could not be looked for/); assert.ok(Date.now() - t0 < 5000)
    const stop = new AbortController(); setTimeout(() => stop.abort(), 200); await assert.rejects(exec(process.execPath, idle(30000), { signal: stop.signal }), /^Error: cancelled, but what it started could not/)
  } finally { process.env.PATH = path; await cleared(dir) }
})
test('on Windows a program is built anew while it runs, and a build that fails leaves the running one alone', only, async () => {
  const { spawn, spawnSync } = await import('node:child_process'), dir = mkdtempSync(join(tmpdir(), 'bones-anew-')), bin = join(dir, 'bin'), exe = join(bin, 'game.exe'), runs = []
  // A stand-in for the compiler: `blood build …` is Node with build.js. It writes to the file itself, as a linker does. No store: Node would not know `--slot`.
  const build = (out, env = {}) => spawnSync(join(ROOT, 'tools/blood'), ['build', 'game.main', '-o', out], { cwd: dir, encoding: 'utf8', env: { ...process.env, BONES_STORE: '', PATH: dir, ...env } }), play = async () => { const p = spawn(exe, idle(30000), { stdio: 'ignore' }); runs.push(p); await once(p, 'spawn'); return p }
  try {
    mkdirSync(bin); copyFileSync(process.execPath, join(dir, 'blood.exe')); writeFileSync(join(dir, 'build.js'), `const fs = require('fs'); if (process.env.FAILS) process.exit(1); fs.writeFileSync('bin/game.exe', process.env.TEXT ?? fs.readFileSync(process.execPath))`)
    const keep = ['game.notes.deadbeef.old', 'game.exe.extra.deadbeef.old']
    for (const f of [...keep, 'game.deadbeef.old', 'game.exe.deadbeef.old']) writeFileSync(join(bin, f), 'mine')
    assert.equal(build('bin/game').status, 0); assert.deepEqual(readdirSync(bin).sort(), [...keep, 'game.exe'].sort())
    for (const f of keep) rmSync(join(bin, f))
    const a = await play(); assert.throws(() => writeFileSync(exe, ''), /EBUSY|EPERM|EACCES/)
    let b = build('bin/game'); assert.equal(b.status, 0, b.stderr); assert.ok(alive(a.pid)); assert.equal(readdirSync(bin).length, 2)
    const c = await play(); b = build(exe, { FAILS: '1' }); assert.equal(b.status, 1); assert.ok(alive(a.pid) && alive(c.pid)); assert.ok(!existsSync(exe), 'no old program under the name of the new one')
    // The old ones go with the first build after their end.
    for (const p of runs) { p.kill(); await once(p, 'exit') } for (let i = 0; i < 50 && readdirSync(bin).length > 1; i++) { assert.equal(build(exe, { TEXT: 'new' }).status, 0); await sleep(50) } assert.deepEqual(readdirSync(bin), ['game.exe']); assert.equal(readFileSync(exe, 'utf8'), 'new')
  } finally { for (const p of runs) p.kill(); await cleared(dir) }
})

test('on Windows a job and what it starts by itself open no console window', { skip: process.platform !== 'win32' && 'only Windows opens one' }, async () => {
  const { spawn } = await import('node:child_process'), dir = mkdtempSync(join(tmpdir(), 'bones-window-')), out = join(dir, 'out'), ask = join(dir, 'ask.ps1'), job = join(dir, 'job.mjs')
  try {
    writeFileSync(ask, `Add-Type -Namespace B -Name W -MemberDefinition '[DllImport("kernel32.dll")] public static extern System.IntPtr GetConsoleWindow(); [DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr w);'\n[IO.File]::WriteAllText($args[0], [string][B.W]::IsWindowVisible([B.W]::GetConsoleWindow()))\n`)
    // The runner of `node --test` starts its files like this: it asks for no window to be hidden.
    writeFileSync(job, `import { spawnSync } from 'node:child_process'; process.exit(spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ${JSON.stringify(ask)}, ${JSON.stringify(out)}], { stdio: 'ignore' }).status)\n`)
    const p = spawn(process.execPath, [job], { stdio: 'ignore', detached: true, env: { ...process.env, NODE_OPTIONS: '' } }), code = await new Promise(r => p.on('exit', r)); assert.equal(code, 0)
    assert.equal(readFileSync(out, 'utf8'), 'False', 'a window opened')
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
})
test('on Windows eight builds at once all get their linker, and leave nothing half made', { skip: process.platform !== 'win32' && 'the others start the script itself' }, async () => {
  const { spawn } = await import('node:child_process'), dir = mkdtempSync(join(tmpdir(), 'bones-linker-')), tools = new URL('../../', import.meta.url)
  try {
    mkdirSync(join(dir, 'tools/wasm'), { recursive: true }); for (const f of ['linker.sh', 'wasm/script.c']) copyFileSync(new URL(f, tools), join(dir, 'tools', f))
    const one = () => new Promise(r => { const p = spawn('sh', ['tools/linker.sh', '/nowhere/wasm-ld.sh'], { cwd: dir }); let said = ''; p.stdout.on('data', b => said += b); p.stderr.on('data', b => said += b); p.on('close', code => r({ code, said })) })
    for (let i = 0; i < 4; i++) {
      for (const x of await Promise.all(Array.from({ length: 8 }, one))) { assert.equal(x.code, 0, x.said); assert.match(x.said.trim(), /^\S*\/build\/linker\/wasm-ld\.exe$/) }
      assert.deepEqual(readdirSync(join(dir, 'build/linker')).sort(), ['script.exe', 'wasm-ld.exe', 'wasm-ld.sh']); rmSync(join(dir, 'build/linker', 'wasm-ld.exe'))
    }
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
})
