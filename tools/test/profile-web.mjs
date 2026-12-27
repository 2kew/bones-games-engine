// node tools/test/profile-web.mjs [PART OF A NAME] [page]: the profiler for browsers against loads that are known: a game slowed on purpose on the page thread, on the GPU,
// by what it sends and by one long pause. Needs build/web/render_demo, a game on one thread. It runs in its worker; with `page` on the page.
import { readFileSync } from 'node:fs'
import { start } from '../../engine/rhi/web/perf.js'
import { sum } from '../../engine/rhi/web/perf-overlay.js'
import { busy, gpuBusy } from '../agent/core.mjs'
import { measure, digest, verdict, report, compare, keep, trace, told } from '../agent/profile-web.mjs'
const dir = 'build/web/render_demo', only = process.argv[2] ?? '', query = process.argv[3] === 'page' ? 'BONES_WORKER=0' : '', near = (x, a, b) => x >= a && x <= b
const burn = 'const burn = ms => { const t = performance.now(); while (performance.now() - t < ms); };'
// Scripts for the page before the host is there. perf.js hooks itself in later, so it measures what they do as the browser's or the game's own.
const game = how => `${burn} { const real = WebAssembly.instantiate; WebAssembly.instantiate = async (m, i) => { const r = await real(m, i), X = r.exports ?? r.instance.exports, e = { ...X, bones_frame: g => { ${how}; return X.bones_frame(g) } }; return { exports: e } } }`
const LOADS = {
  calm: undefined,
  game: game('burn(25)'),
  pause: game('if (globalThis.playing && !globalThis.paused) { globalThis.paused = true; burn(150) }'),
  // Work inside a pass that the game times itself: as many rounds as take this machine's GPU 60 ms, found before the game begins.
  // Only some frames are timed, so the pass is known in the others by its number among the compute passes since the last submit.
  // 54 is where `bloom` begins (slot 28 of perf.js): one that is there in every picture. Lamps that stand still are not sorted again, so `light cells` is not.
  // Between two timed frames may lie 1.3 seconds: the case plays for four, or it could see none.
  gpu: `{ const D = GPUDevice.prototype, E = GPUCommandEncoder.prototype, begin = E.beginComputePass, make = D.createBuffer, send = GPUQueue.prototype.submit; let heavy, group, n = 0, at = -1, nth = 0
    const start = async d => { const m = d.createShaderModule({ code: '@group(0) @binding(0) var<storage, read_write> o: array<u32>; @compute @workgroup_size(64) fn a(@builtin(global_invocation_id) g: vec3u) { var x = g.x + o[g.x % 64u]; for (var k = 0u; k < 20000u; k++) { x ^= x << 13u; x ^= x >> 17u; x ^= x << 5u; } o[g.x % 64u] = x; }' }), p = d.createComputePipeline({ layout: 'auto', compute: { module: m } }), g = d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: make.call(d, { size: 256, usage: 128 }) } }] })
      const once = k => { const c = d.createCommandEncoder(), P = begin.call(c); P.setPipeline(p); P.setBindGroup(0, g); for (let i = 0; i < k; i++) P.dispatchWorkgroups(1000); P.end(); send.call(d.queue, [c.finish()]); return d.queue.onSubmittedWorkDone() }
      await once(1); const time = async k => { let t = 1e9; for (let i = 0; i < 3; i++) { const from = performance.now(); await once(k); t = Math.min(t, performance.now() - from) } return t }; let k = 1, t = 0; for (; k < 4000; k *= 2) { t = await time(k); if (t > 100) break } heavy = p; group = g; n = Math.ceil(k * 60 / t) }
    let begun; GPUQueue.prototype.submit = function (l) { nth = 0; return send.call(this, l) }; D.createBuffer = function (d) { begun ??= start(this); return make.call(this, d) }
    E.beginComputePass = function (d) { const P = begin.call(this, d), k = nth++; if (d?.timestampWrites?.beginningOfPassWriteIndex === 54) at = k; if (n && k === at) { P.setPipeline(heavy); P.setBindGroup(0, group); for (let i = 0; i < n; i++) P.dispatchWorkgroups(1000) } return P } }`,
  upload: `{ const D = GPUDevice.prototype, make = D.createBuffer, Q = GPUQueue.prototype, send = Q.submit, bytes = new Uint8Array(48 << 20); let b; Q.submit = function (l) { if (globalThis.device9 && !(globalThis.k9 = ((globalThis.k9 ?? 0) + 1) % 3)) { b ??= make.call(globalThis.device9, { size: bytes.length, usage: 8 }); this.writeBuffer(b, 0, bytes) } return send.call(this, l) }; D.createBuffer = function (d) { globalThis.device9 = this; return make.call(this, d) } }`
}
let bad = 0, late = 0; const say = (name, ok, why, time) => { if (!ok) time ? late++ : bad++; console.log(`${ok ? 'ok  ' : time ? 'SLOW' : 'FAIL'} ${name}${ok ? '' : ': ' + why}`) }
let broken = false
const run = async (slow, o = {}) => { const m = await measure(dir, { seconds: 2, cold: true, slow, query, ...o }), d = digest(m); broken ||= !!(m.gpuErrors || m.errors.length); return { m, d, v: verdict(d), says: report(d, 'render_demo') } }
// On a crowded machine the page waits for a processor inside the browser's count and outside ours, and the card works for others: then only what always holds is asked.
const crowded = () => { const why = busy() || gpuBusy(); if (why) console.log('note: ' + why); return !!why }
const calmly = async () => {
  const { m, d, v, says } = await run(LOADS.calm, { traced: true }), t = told(m), sum = m.frames.every(f => Math.abs(['game', 'encode', 'upload', 'submit', 'present', 'host'].reduce((s, k) => s + f[k], 0) - f.page) < 0.02), l = JSON.parse(trace(m, 'x')).traceEvents, gpu = l.filter(e => e.pid === 1 && e.tid === 4 && e.ph === 'X').length
  calm = d; return sum && !m.gpuErrors && !m.errors.length && (Math.abs(t - d.page.avg) < Math.max(0.4, d.page.avg * 0.35) || crowded() && t > d.page.avg) && gpu > 100 && l.some(e => e.name === 'FireAnimationFrame') && d.fps > 20 && d.page.p50 < 8 && says.split('\n').length < 45 && ['nothing', 'pacing', 'loading'].includes(v.by) || `${sum} ${t} ${gpu}\n${says}`
}
// A browser gives a late game the time of the latest beat it missed. Run long enough to forget every early frame.
const screens = () => {
  const real = performance.now, raf = globalThis.requestAnimationFrame, bad = []
  try {
    const screen = () => {
      let t = 0, next, work, at = -Infinity
      performance.now = () => t; globalThis.requestAnimationFrame = f => { next = f }
      const p = start(), context = { getCurrentTexture() {} }, read = p.join({ device: { webgl: true, context }, size: () => [1, 1], threads: () => 1, memory: () => 0, late: () => 0, loading: () => false })
      const game = p.game({ bones_frame() { t += work; context.getCurrentTexture() } })
      return (rate, ms, skip = 0, wait = 0) => {
        const beat = 1000 / rate; work = ms
        for (let i = 1; i <= (skip || wait ? 1200 : 400); i++) { at = Math.max(at + beat, Math.floor(t / beat) * beat); if (skip && i % skip === 0) at += beat; t = Math.max(t, at) + (wait && i % wait === 0 ? 1.5 : 0); requestAnimationFrame(game.bones_frame); next(at) }
        return read()
      }
    }
    for (const hz of [60, 120, 144, 240]) for (const cold of [true, false]) {
      const play = screen()
      if (!cold && play(hz, 1).info.hz !== hz) bad.push(`calm at ${hz}`)
      const m = play(hz, 25.5), by = verdict(digest(m)).by
      if (m.info.hz !== hz || by !== 'the page thread') bad.push(`${cold ? 'always slow' : 'slowed'} at ${hz}: ${m.info.hz}, ${by}`)
      if (play(hz, 2000 / hz).info.hz !== hz) bad.push(`every other beat at ${hz}`)
      if (hz > 60 && play(60, 1).info.hz !== 60) bad.push(`from ${hz} to 60`)
    }
    for (const hz of [60, 120, 144, 240]) if (screen()(hz, 600 / hz, 50).info.hz !== hz) bad.push(`one beat in fifty lost at ${hz}`)
    if (screen()(180, 600 / 180).info.hz !== 180) bad.push('in time at 180')
    const move = screen()
    if (move(144, 10).info.hz !== 144 || move(60, 10).info.hz !== 60) bad.push('busy from 144 to 60')
    // The browser's own work makes some callbacks of a slow game begin late, as if it had time to spare.
    if (screen()(144, 25.5, 0, 20).info.hz !== 144) bad.push('slow at 144, one callback in twenty late')
    const full = screen()
    if (full(144, 1).info.hz !== 144 || full(60, 16).info.hz !== 60) bad.push('calm at 144, then nearly full at 60')
    if (screen()(110, 8.8).info.hz !== 110) bad.push('nearly full at 110')
    return bad.join('; ') || true
  } finally { performance.now = real; if (raf) globalThis.requestAnimationFrame = raf; else delete globalThis.requestAnimationFrame }
}
const cases = {
  'the names of the timers are those of engine/agent': async () => { const text = readFileSync('engine/agent/profile.blood', 'utf8'), perf = readFileSync('engine/rhi/web/perf.js', 'utf8'), ours = Object.fromEntries([...text.matchAll(/\((\d+)u64, "([^"]+)"\)/g)].map(m => [m[1], m[2]])), theirs = Object.fromEntries([...perf.slice(0, perf.indexOf('for (let i')).matchAll(/(\d+): '([^']+)'/g)].map(m => [m[1], m[2]])); return Object.keys(ours).length > 30 && JSON.stringify(ours) === JSON.stringify(theirs) || JSON.stringify([ours, theirs]) },
  'the panel says when a browser rounds GPU times, and only then': async () => { const say = step => sum(Array.from({ length: 30 }, (_, i) => { const v = .3 + i * .0137, p = step ? Math.round(Math.round(v / step) * step * 1000) / 1000 : Math.round(v * 1000) / 1000; return { gap: 16.7, game: 1, page: 2, gpu: p, passes: { 1: p }, calls: { draws: 1, bytes: 1, submits: 1 } } }), 60).rough; return say(.1) && say(.065536) && !say(0) || `${say(.1)} ${say(.065536)} ${say(0)}` },
  'a calm game is held up by nothing, its parts are its whole, and the browser counts the same': calmly,
  // Pictures fall on whole beats. At 60 Hz, 25 ms is one and a half beats, rounded up to two (33.3 ms). At 144 Hz it rounds to four (27.8 ms).
  'a slow game is the page thread, by as much as it was slowed': async () => { const { d, v, says } = await run(LOADS.game), beats = Math.round(25 / d.budget); return v.by === 'the page thread' && near(d.parts.game.p50, 25, 32) && near(d.gap.p50, Math.min(30, beats * d.budget - 1), 52) || says },
  'a slow pass is the GPU, with the name of the pass': async () => { const { d, v, says } = await run(LOADS.gpu, { seconds: 4 }); return v.by === 'the GPU' && /bloom/.test(v.text) && d.parts.game.p50 < 8 && (d.busy > .9 || crowded()) || says },
  'a page that waits in submit for a full GPU is not to blame': async () => { if (!calm) return 'there was no calm run'; const d = structuredClone(calm); d.late = 1; d.fps = 7; d.busy = 1; d.gpu.p50 = 94; d.passes.bloom.p50 = 88; d.parts.submit.p50 = 134; d.page.p50 = 136; const full = verdict(d); d.busy = .4; d.gpu.p50 = 5; return full.by === 'the GPU' && /bloom/.test(full.text) && verdict(d).by === 'the page thread' || JSON.stringify([full, verdict(d)]) },
  'much sent is named with its bytes': async () => { const { d, says } = await run(LOADS.upload); return d.calls.bytes.max > 48 << 20 && Object.keys(d.parts).toSorted((a, b) => d.parts[b].p95 - d.parts[a].p95)[0] === 'upload' || says },
  'one pause is found, with what ran in it': async () => { const { d, says } = await run(LOADS.pause), p = d.long.find(l => l.ms > 120); return p && /^the game 1\d\d ms/.test(p.what) || says },
  'what grew is a regression, and the same run is none': async () => { if (!calm) return 'there was no calm run'; const old = keep(calm), worse = structuredClone(calm); worse.parts.encode.p50 += 3; worse.calls.draws.p50 = worse.calls.draws.p50 * 2 + 20; const drift = structuredClone(calm); drift.parts.game.p50 += .9; const r = compare(old, worse), little = compare(old, drift); return !little.bad && compare(old, worse, true, false).bad === 1 && /less than 1.5 ms.*the game/.test(little.text) && !compare(old, calm).bad && r.bad === 2 && /writing commands/.test(r.text) && /draws/.test(r.text) || r.text }
}
let calm
const screen = 'a slow game does not slow the screen'
if (screen.includes(only)) { const r = screens(); say(screen, r === true, r) }
// A load that was measured as another is the machine's fault until it is alone: exit code 75 when nothing else is wrong. An error is one at once.
const check = async n => { let threw = false; const r = await cases[n]().catch(e => { threw = true; return e.stack }); say(n, r === true, r, !threw && !broken && ([still, slow, gpu, sent, pause].includes(n) || !calm)) }, [names, rounded, still, slow, gpu, waits, sent, pause, grew] = Object.keys(cases), one = async (...l) => { await Promise.all(l.filter(n => n.includes(only)).map(check)) }
// Those that load only the page thread run beside each other; a load on the GPU would be felt by all.
await one(names, rounded, still); await one(slow, pause); await one(sent); await one(gpu); await one(waits, grew)
process.exit(bad ? 1 : late ? 75 : 0)
