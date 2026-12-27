// node --test --test-force-exit tools/agent/test/bare.test.mjs: what a machine without a screen and a graphics card can do, and what it is told.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { rmSync, statSync } from 'node:fs'
import { WIN, Session, alive, exec, lock, sleep } from '../core.mjs'
import { OPS } from '../ops.mjs'
import { build } from '../build.mjs'
import { Runs, waitingFor } from '../link.mjs'

const G = 'agent_demo', ctx = { session: new Session('test-bare') }, sh = (cmd, env) => exec(cmd[0], cmd.slice(1), { env, timeout: 300000 })
before(() => build(ctx, G, false)); after(() => OPS.stop.run(ctx, {}))

test('stop and cancellation do not wait for a build', () => lock(`${ctx.session.name}-${G}-native`, async () => {
  const a = new AbortController(), b = new AbortController(), run = c => assert.rejects(OPS.run.run({ ...ctx, signal: c.signal }, { game: G, draw: false }), /cancelled/)
  const first = run(a), second = run(b), stop = assert.rejects(OPS.stop.run(ctx, { game: G }), /not running/); b.abort()
  try { assert.ok(await Promise.race([Promise.all([second, stop]), sleep(2000)]), 'the build still holds up stop or cancellation') }
  finally { a.abort(); await Promise.all([first, second, stop]) }
}))
test('a run waiting for another start says so and can be cancelled', () => lock(`${ctx.session.name}-${G}-start`, async () => {
  const cut = new AbortController(), timer = setTimeout(() => cut.abort(), 30000); let said
  try {
    await assert.rejects(OPS.run.run({ ...ctx, signal: cut.signal, progress: t => { if (t.includes('waiting for another start')) { said = t; cut.abort() } } }, { game: G, draw: false }), /cancelled/)
    assert.match(said, /agent_demo/)
  } finally { clearTimeout(timer) }
}))
test('a game runs, plays and tells its state without drawing', async () => {
  const said = await OPS.run.run(ctx, { game: G, draw: false }); assert.match(said.text, /headless, paused at tick 0, drawing nothing/); assert.doesNotMatch(said.text, /bones look/)
  const r = Runs.need(ctx.session, G), at = async () => (await OPS.state.run(ctx, {})).text.split('\n').find(l => /^player/.test(l)), from = await at(); assert.doesNotMatch(waitingFor(r), /shaders/)
  const done = await OPS.play.run(ctx, { input: 'hold W 1s' }); assert.ok(done.ok); assert.equal(done.images, undefined); assert.match(done.text, /^tick 6\d /); assert.notEqual(await at(), from)
  await assert.rejects(async () => OPS.look.run(ctx, {}), e => e.refusal && /without drawing, so there is no picture/.test(e.message))
})
test('a game is built anew while it runs, and the new one takes its place', async () => {
  const id = () => Runs.list(ctx.session).map(r => r.id), exe = await build(ctx, G, false); await OPS.run.run(ctx, { game: G, draw: false }); const [old] = id(), was = statSync(exe).mtimeMs
  rmSync(ctx.session.path('stamps', G + '-native')); assert.match((await OPS.run.run(ctx, { game: G, draw: false })).text, /the older one was stopped/); assert.ok(statSync(exe).mtimeMs > was); assert.equal(id().length, 1); assert.notEqual(id()[0], old)
})
test('two runs together leave only the last game', async t => {
  const run = () => OPS.run.run(ctx, { game: G, draw: false }); await run()
  // Hold the first call just after the old game has gone, even where stopping it takes no time.
  const old = Runs.need(ctx.session, G), stop = Runs.stop
  t.mock.method(Runs, 'stop', async (s, r) => { await stop.call(Runs, s, r); if (r.id === old.id) await sleep(500) })
  const [first, last] = await Promise.allSettled([run(), run()]), left = Runs.list(ctx.session)
  assert.equal(left.length, 1); assert.equal(last.status, 'fulfilled', last.reason?.message); assert.ok(last.value.text.startsWith(left[0].id))
  assert.match(last.value.text, /the older one was stopped/); assert.ok(!alive(old.pid))
  if (first.status === 'fulfilled') assert.ok(!alive(+/process (\d+)/.exec(first.value.text)[1]))
})
test('stop during a replacement also stops the new game', async t => {
  const run = () => OPS.run.run(ctx, { game: G, draw: false }); await run()
  const stop = Runs.stop; let closing
  t.mock.method(Runs, 'stop', async (s, r) => { await stop.call(Runs, s, r); closing ??= OPS.stop.run(ctx, {}) })
  await Promise.allSettled([run()]); assert.match((await closing).text, /stopped/); assert.equal(Runs.list(ctx.session).length, 0)
})
test('a window and a browser always draw', async () => { for (const how of ['window', 'web']) await assert.rejects(OPS.run.run(ctx, { game: G, draw: false, [how]: true }), /always draw/) })
for (const script of ['play', 'dev']) test(`${script}.sh fails with a plain sentence when there is no screen`, { skip: WIN && script === 'dev' && 'live editing does not work on Windows' }, async () => {
  const r = await sh([`tools/${script}.sh`, G], { BONES_HEADLESS: '0', SDL_VIDEO_DRIVER: 'nothing' }), said = r.out + r.err; assert.notEqual(r.code, 0); assert.match(said, /needs a screen to open its window on/); assert.match(said, new RegExp(`${G} needs a screen and a graphics card\\. To test its rules without them: tools/bones playtest ${G} --draw=false`)); assert.doesNotMatch(said, /has started/)
})
for (const demo of ['terrain_demo', 'town_demo']) test(`${demo} tells no times when nothing was drawn`, async () => {
  const exe = await build(ctx, demo, false), look = env => sh([exe], { BONES_HEADLESS: '1', BONES_FRAMES: '3', ...env }), none = await look({ BONES_GPU: 'none' }), blind = await look({ BONES_DRAW: '0' })
  assert.equal(none.code, 69, none.out + none.err); assert.doesNotMatch(none.out + none.err, /cpu |gpu least|triangles in all/); assert.equal(blind.code, 0, blind.out + blind.err); assert.doesNotMatch(blind.out + blind.err, /gpu least/)
})
