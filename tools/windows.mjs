// Windows starts programs, no scripts. Imported first by tools/test.mjs and tools/bones, this lets Node start `tools/x.sh` and `tools/bones` there as everywhere else, in this program and
// in those that it starts: a script runs in the shell of Git for Windows, or with what its first line names. No console window opens. Elsewhere it does nothing.
import child from 'node:child_process'; import { randomBytes } from 'node:crypto'; import { existsSync, openSync, readSync, closeSync, rmSync, readdirSync, renameSync } from 'node:fs'; import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path'; import { syncBuiltinESMExports } from 'node:module'; import { pathToFileURL } from 'node:url'

/** `spawn` as Node has it, for the one program that has to go on when this one ends: whatever else Node starts on Windows ends with it, killed or not. */
export const apart = child.spawn
/** All of Node stands still for so many milliseconds. For the end of a program, where nothing can be awaited. */
export const pause = ms => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) }
/** Deletes a folder or a file. Windows holds the files of a program for a moment after its end: so this tries again for `most` milliseconds. */
export const cleared = async (what, most = 2000) => { for (const t0 = Date.now(); ; await new Promise(r => setTimeout(r, 50))) try { return rmSync(what, { recursive: true, force: true }) } catch (e) { if (process.platform !== 'win32' || Date.now() - t0 > most) throw e } }
/** The same for the end of a program. `maxRetries` of Node 24 does not wait there. */
export const remove = (dir, most = 2000) => { for (const t0 = Date.now(); ; pause(50)) try { return rmSync(dir, { recursive: true, force: true }) } catch (e) { if (process.platform !== 'win32' || Date.now() - t0 > most) throw e } }
if (process.platform === 'win32') {
  const E = process.env, dll = join(import.meta.dirname, '../engine', existsSync(join(import.meta.dirname, '../engine/plat')) ? 'plat' : 'rhi', 'third_party/sdl3/windows/lib'), me = `--import=${pathToFileURL(import.meta.filename)}`
  // Every native program needs SDL3.dll beside it or in PATH.
  const path = Object.keys(E).find(k => k.toUpperCase() === 'PATH') ?? 'PATH'; if (!E[path]?.includes(dll)) E[path] = dll + delimiter + E[path]
  // Blood starts a test that may not read the environment without one, so also without PATH. None of those calls SDL: linked like this, a program looks for the DLL at its first call.
  // The two doors of `engine/nerve` exist only while a game runs a graft. No native test goes through them, but this linker asks for every name: whoever did would end there.
  if (!E.LINK?.includes('SDL3.dll')) E.LINK = `${E.LINK ?? ''} /DELAYLOAD:SDL3.dll delayimp.lib /ALTERNATENAME:bones_graft_ask=abort /ALTERNATENAME:bones_graft_take=abort`.trim()
  if (!E.NODE_OPTIONS?.includes(me)) E.NODE_OPTIONS = `${E.NODE_OPTIONS ?? ''} ${me}`.trim()
  const first = f => { const fd = openSync(f, 'r'), b = Buffer.alloc(80), n = readSync(fd, b); closeSync(fd); return /^#!\s*(?:\S*\/env\s+)?(?:\S*\/)?(\w+)/.exec(b.toString('latin1', 0, n))?.[1] }
  /** Windows writes over no program that runs, but lets it have another name: a build finds its place free, and the game goes on, as elsewhere. The next build deletes the old one, once
   *  nobody runs it. When a build fails there is no program under that name, for tools/blood too lets none stay that is older than the error. */
  const aside = out => { const dir = dirname(out), name = basename(out), old = f => [name, name + '.exe'].includes(/^(.*)\.[0-9a-f]{8}\.old$/.exec(f)?.[1])
    for (const f of existsSync(dir) ? readdirSync(dir).filter(old) : []) try { rmSync(join(dir, f)) } catch { /* it still runs */ }
    for (const f of [out, out + '.exe']) try { closeSync(openSync(f, 'r+')) } catch (e) { if (e.code !== 'ENOENT') try { renameSync(f, `${f}.${randomBytes(4).toString('hex')}.old`) } catch { /* the compiler will say it */ } } }
  /** The program that starts `cmd`, and what goes before its arguments. */
  const starter = (cmd, cwd = '.') => {
    const f = isAbsolute(cmd) ? cmd : resolve(String(cwd), cmd)
    // Straight to the compiler: names of tests hold signs that a shell would have to be told about, and tools/blood has no slots to count here.
    if (f === join(import.meta.dirname, 'blood') && first(f) === 'sh') return ['blood']
    if (/^(\/usr)?\/bin\/(sh|bash|env)$/.test(cmd)) return [cmd.split('/').pop()]
    if (!/[\\/]/.test(cmd) || /\.(exe|com)$/i.test(cmd) || existsSync(f + '.exe') || !existsSync(f)) return [cmd]
    const by = first(f); return by ? [by === 'node' ? process.execPath : by, f.replaceAll('\\', '/')] : [cmd] }
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) { const own = child[name]
    child[name] = (cmd, args, ...rest) => { if (!Array.isArray(args)) { rest = args === undefined ? rest : [args, ...rest]; args = [] }
      const how = rest[0] && typeof rest[0] === 'object' ? rest.shift() : {}, [by, ...before] = starter(String(cmd), how.cwd), its = how.env ?? E
      // As tools/blood does: a store of its own.
      if (by === 'blood' && its.BONES_STORE && !its.BLOOD_DB && /^(check|lint|test|build|run|show|map|bench|profile|load|rewrite)$/.test(args[0])) before.push('--slot', its.BONES_STORE)
      const o = args.indexOf('-o'); if (by === 'blood' && args[0] === 'build' && o > 0) aside(resolve(String(how.cwd ?? '.'), args[o + 1]))
      // A detached program has no console at all, so the first one that it starts itself opens one, in front of everything. test.mjs ends a job with all it started, detached or not.
      return own(by, [...before, ...args], { windowsHide: true, ...how, detached: false }, ...rest) } }
  syncBuiltinESMExports()
}
