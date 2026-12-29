// node --test tools/agent/test/types.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PassThrough } from 'node:stream'
import { stamp } from '../build.mjs'
import { ROOT, Session, alive, sleep } from '../core.mjs'
import { launch } from '../link.mjs'
import { serve } from '../mcp.mjs'
import { OPS } from '../ops.mjs'
import { load, save } from '../png.mjs'

const example = file => JSON.parse(readFileSync(join(ROOT, file), 'utf8').split('```json')[1].split('```')[0])
const lesson = () => example('skills/bones/references/blood-types.md')
const sun = { sun_height: { original: 25 }, sun_side: { original: 50 } }
const moods = () => {
  const r = lesson()
  delete r.base
  r.takes = ['Blood sunset', 'Moonlight', 'Lost in the fog'].map((name, i) => ({
    name, id: 'm' + i, say: 'Watch the shadows.', set: { mist: 0.01 * (i + 1), sun_height: i, sun_side: i * 10 }
  }))
  return r
}
const answer = (seq, action = 'use') => ({ version: 1, seq, session: 'one', at: seq, round: 'r7', action,
  note: 'Less fog', mix: { fog: 'plain' }, kept: ['fog'], values: { mist: 0.01 }, originals: { mist: 0.02 } })
function game(t) {
  mkdirSync(join(ROOT, 'build'), { recursive: true })
  const dir = mkdtempSync(join(ROOT, 'build/types-')), box = join(dir, '.takes'), round = join(dir, 'in.json')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const put = (name, data) => {
    mkdirSync(box, { recursive: true })
    writeFileSync(join(box, name), typeof data === 'string' ? data : JSON.stringify(data))
  }
  const get = name => JSON.parse(readFileSync(join(box, name), 'utf8'))
  const run = (action, r, args = {}) => {
    if (r !== null) writeFileSync(round, typeof r === 'string' ? r : JSON.stringify(r))
    return OPS.types.run({}, { action, game: dir, round: r === null ? undefined : round, ...args })
  }
  const check = (r, choose) => run('check', r, { choose })
  return { dir, box, round, put, get, run, check, wait: () => run('wait', null, { timeout: 0 }) }
}

test('the lesson and both Sword Hit examples pass. Whole moods explain what to split', async t => {
  const { check, put } = game(t)
  put('live.json', { at: 0, dials: { ...sun, mist: { original: 0.025 }, sparks: { original: 13 }, hitstop_ms: { original: 70, type: 'number', min: 0, max: 300 } } })
  for (const file of ['skills/bones/references/blood-types.md', 'docs/BLOOD_TYPES.md', 'engine/blood_types/README.md'])
    assert.match((await check(example(file))).text, /passed/)
  const r = moods()
  delete r.parts[1].term
  await assert.rejects(check(r), /term[\s\S]*Moonlight.*Fog in the air.*Sun behind the trees[\s\S]*Lost in the fog[\s\S]*Try "Fog in the air" alone, "Sun behind the trees" alone/)
})
test('a lone version needs one named change from Original or the supplied base', async t => {
  const { check, put } = game(t), r = example('docs/BLOOD_TYPES.md')
  await assert.rejects(check(r), /Original values.*hitstop_ms.*unknown[\s\S]+start the game.*--game/)
  put('replies.jsonl', { ...answer(1), originals: { hitstop_ms: 70 } })
  await check(r)
  delete r.parts[0].term
  await assert.rejects(check(r), /Pause.*term/)
  await assert.rejects(check(r, 'Finished looks'), /Pause.*term/)
  r.takes[0].set.hitstop_ms = 70
  await assert.rejects(check(r), /Heavy.*same as.*Original/)
  const light = lesson()
  light.takes = [light.takes[3]]
  await assert.rejects(check(light), /God rays.*Fog in the air.*Sun behind the trees.*base/)
  light.takes[0].set.mist = 0
  await check(light)
  light.takes[0].set = { ...light.base }
  await assert.rejects(check(light), /same as.*base/)
})
test('a plain A can repeat the base even when Original is already plain', async t => {
  const { check, put } = game(t), r = lesson()
  put('live.json', { at: Date.now(), dials: Object.fromEntries(Object.entries(r.base).map(([k, original]) => [k, { original }])) })
  await check(r)
  const copy = { ...r, takes: [r.takes[1], r.takes[0]] }
  await assert.rejects(check(copy), /Plain light.*same as/)
  delete r.base
  await assert.rejects(check(r), /Plain light.*same as.*Original/)
})
test('a new dial needs a restart or a base, and a missing original can hide a route', async t => {
  const { check, put } = game(t), r = lesson()
  r.takes = [r.takes[0], r.takes[3]]
  await assert.rejects(check(r), /Original values.*unknown.*step from Original.*start the game.*--game/)
  put('live.json', { at: 0, dials: sun })
  await assert.rejects(check(r), /mist, missing from live/)
  r.takes = [lesson().takes[1]]
  r.restart = true
  await check(r)
  delete r.base
  put('live.json', { at: Date.now(), dials: sun })
  await assert.rejects(check(r), /mist.*unknown[\s\S]*build and restart the game.*base/)
  r.base = { mist: 0 }
  await check(r)
})
test('a player can reach each version from What you had, even if the versions differ in two parts', async t => {
  const { check, put } = game(t), r = lesson()
  put('live.json', { at: 0, dials: { mist: { original: 0.02 }, sun_height: { original: 25 }, sun_side: { original: 50 } } })
  r.takes = [r.takes[1], r.takes[2]]
  await check(r)
  r.takes[1].set = { ...r.base }
  await assert.rejects(check(r), /Backlight.*same as.*base/)
})
test('copies of another version or Original add nothing, even next to a reachable version', async t => {
  const { check, put } = game(t), r = lesson()
  await check(r) // A may repeat the explicit base in a lesson.
  r.takes[2].set = { ...r.base, mist: 0.045 }
  for (const reason of [undefined, 'Finished looks']) await assert.rejects(check(r, reason), /Backlight.*same as.*Volumetric fog/)
  const g = lesson()
  delete g.base
  put('live.json', { at: 0, dials: { mist: { original: 0.045 }, sun_height: {}, sun_side: {} } })
  await assert.rejects(check(g), /Volumetric fog.*same as.*Original/)
  g.takes.reverse()
  g.takes = g.takes.slice(2)
  await assert.rejects(check(g), /Volumetric fog.*same as.*Original/)
})
test('the advice names this round’s techniques. One technique may have many dials', async t => {
  const { check } = game(t), r = moods()
  r.parts[0].name = 'Hit sound'
  r.parts[1].name = 'Pause'
  await assert.rejects(check(r), /Try "Hit sound" alone, "Pause" alone.*\nOne part is one technique.*Do not merge/)
  r.parts = [{ ...r.parts[0], dials: r.parts.flatMap(p => p.dials) }]
  r.takes[1].say = 'Listen for ' + r.parts[0].term
  await check(r)
})
test('say and term are required independently, even for a player choosing finished looks', async t => {
  const { check } = game(t)
  const why = 'They asked for whole looks'
  for (const reason of [undefined, why]) {
    const a = lesson(), b = lesson()
    delete a.takes[0].say
    delete b.parts[0].term
    await assert.rejects(check(a, reason), /Plain light.*say/)
    await assert.rejects(check(b, reason), /Fog in the air.*term/)
  }
  await assert.rejects(check(moods()), /one named part/)
  await assert.rejects(check(moods(), ' '), /reason/)
  assert.match((await check(moods(), why)).text, /whole looks/)
})
test('name the technique in a version, even when another version introduces it', async t => {
  const { check } = game(t), r = lesson()
  r.parts[0] = { id: 'jump', name: 'Short hops', term: 'variable jump height', dials: ['mist'], notice: 'Let go early.' }
  r.takes[1].name = 'Tiptoe'
  for (const why of [undefined, 'Finished looks']) {
    await assert.rejects(check(r, why), /Tiptoe.*Short hops.*Adjust parts.*variable jump height: Let go early/)
  }
  r.takes[3].say = 'Try VARIABLE JUMP HEIGHT by letting go.'
  await check(r)
  r.takes[3].say = 'Let go early.'
  r.takes[1].name = 'Variable jump height'
  await check(r)
  r.takes = [r.takes[1]]
  r.takes[0].name = 'Quick feet'
  await assert.rejects(check(r), /Quick feet.*variable jump height/)
})
test('a part that differs only from Original is not introduced by a version', async t => {
  const { check, put } = game(t), r = lesson()
  r.takes = r.takes.slice(0, 2)
  put('live.json', { at: 0, dials: { ...sun, mist: { original: r.takes[1].set.mist } } })
  await check(r)
})
test('techniques are whole words, with or without spaces, hyphens and a final s', async t => {
  const { check } = game(t), r = lesson()
  r.takes = r.takes.slice(0, 2)
  r.takes[1].name = 'Watch'
  for (const [term, say] of [['god ray', 'God rays!'], ['god rays', 'A GOD RAY.'], ['hit stop', 'Hitstop.'],
    ['hitstop', 'A hit stop.'], ['rim-light', 'Rim light'], ['Depth of field', 'Depth-of-field.'], ['AO', '(AO)']]) {
    r.parts[0].term = term
    r.takes[1].say = say
    await check(r)
  }
  r.takes[1].say = 'See chaos.'
  await assert.rejects(check(r), /Put "AO"/)
})
test('a technique can be part of a sentence without spaces', async t => {
  const { check } = game(t), r = lesson()
  r.takes = r.takes.slice(0, 2)
  r.takes[1].name = 'Watch'
  for (const [term, say] of [['体积雾', '注意体积雾的变化'], ['ぼかし', '背景にぼかしを入れる'],
    ['フォグ', 'フォグが濃くなる'], ['หมอก', 'มองดูหมอกในป่า'], ['안개', '안개를 보세요']]) {
    r.parts[0].term = term
    r.takes[1].say = say
    await check(r)
    r.takes[1].say = 'Watch.'
    await assert.rejects(check(r), /Adjust parts/)
  }
})
test('a second route through Original cannot hide a technique', async t => {
  const { check, put } = game(t), r = lesson()
  put('live.json', { at: 0, dials: { mist: { original: 0.03 }, sun_height: { original: 14 }, sun_side: { original: 22 } } })
  r.takes = [r.takes[0], r.takes[1], r.takes[3]]
  r.takes[2].say = 'Look for the beams.'
  await assert.rejects(check(r), /backlight/)
})
test('one change can be several dials in a part and the bridge can come later', async t => {
  const { check } = game(t), r = lesson()
  r.takes = [r.takes[0], r.takes[3], r.takes[2]]
  r.takes[1].say = 'Volumetric fog catches the backlight.'
  await check(r)
  r.takes.pop()
  await assert.rejects(check(r), /God rays.*Fog in the air.*Sun behind the trees/)
  r.takes[1].set = { ...r.base }
  await assert.rejects(check(r), /same as/)
  r.takes[1].set.sun_height = 21
  delete r.parts[0].term
  await check(r) // Leaving out a value and explicitly setting it to the base play alike.
})
test('Original is independent of the base. Live originals take precedence over the last answer', async t => {
  const { check, put } = game(t), r = lesson()
  r.takes = [r.takes[0], r.takes[3]]
  r.takes[1].say = 'Volumetric fog catches the backlight.'
  await assert.rejects(check(r), /God rays/)
  put('replies.jsonl', JSON.stringify({ ...answer(1), originals: { mist: 0.045 } }) + '\n{"seq":')
  await check(r)
  put('live.json', { at: 0, dials: { ...sun, extra: { original: 0 }, mist: { type: 'number', original: 0.02 } } })
  await assert.rejects(check(r), /God rays/)
  r.takes[1].set.mist = 0.02
  await check(r)
  r.base.extra = 1
  await assert.rejects(check(r), /God rays/)
})
test('round limits include duplicate JSON fields, plain text, nesting and byte size', async t => {
  const { check } = game(t), r = lesson(), text = JSON.stringify(r)
  for (const invalid of [
    text.replace('"mist":0', '"mist":1,"\\u006dist":0'), '[[[[[[[[[[[[[]]]]]]]]]]]]]', text.padEnd(65537),
    { ...r, ask: '🥇'.repeat(81) }, { ...r, ask: 'hidden\u202e' }, { ...r, takes: [...r.takes, r.takes[0]] },
    { ...r, id: 'original' }, { ...r, restart: 1 }, { ...r, extra: false }, { ...r, from: r.id }, { ...r, start: 'absent' },
    { ...r, base: { mist: 1e39 } }, { ...r, parts: [] }, { ...r, takes: [{ ...r.takes[0], set: { outside: 1 } }] }
  ]) await assert.rejects(check(invalid, 'Whole looks'), /cannot offer[\s\S]*Do:/)
  await check(text.padEnd(65536))
  await check('\ufeff' + text)
})
test('a restart can change stale limits, but a game still running enforces its limits', async t => {
  const { check, put } = game(t), r = lesson()
  const dials = { ...sun, mist: { type: 'number', original: 0.02, max: 0.03 } }
  put('live.json', { at: 0, dials })
  await assert.rejects(check(r), /at most 0.03/)
  r.restart = true
  await check(r)
  put('live.json', { at: Date.now(), dials })
  await assert.rejects(check(r), /at most 0.03/)
})
test('check dial types, limits and played values, including rounded counts and colours', async t => {
  const { put, check } = game(t)
  const dials = { n: { type: 'number', original: 0, min: 0, max: 3, whole: true }, c: { type: 'color', original: '#000000' },
    b: { type: 'boolean', original: false }, s: { type: 'choice', choices: ['a', 'b'], original: 'a' } }
  put('live.json', { at: Date.now(), dials })
  const r = { version: 1, id: 'r', parts: Object.keys(dials).map(id => ({ id, name: id, dials: [id] })),
    takes: [{ id: 'a', name: 'A', say: 'Look.', set: { n: 2, c: '#ffCC00' } }, { id: 'b', name: 'B', say: 'Listen.', set: { n: 1.8, c: '#ffcc00', b: true } }] }
  r.parts[2].term = 'sound'
  r.takes[1].say = 'Listen for the sound.'
  await check(r)
  for (const base of [{ n: 3.0000001 }, { n: -1 }, { b: 1 }, { s: 'c' }, { c: '#fff' }, { missing: 0 }])
    await assert.rejects(check({ ...r, base }), /cannot offer/)
  await check({ ...r, base: { missing: 0 }, restart: true })
})

test('push reserves new ids across launches, preserves unread answers and rejects bad replacements', async t => {
  const { box, put, get, run, wait } = game(t)
  put('round.json', { id: 'r4' })
  put('live.json', { at: 0, round: 'r5', error: { round: 'r6' } })
  put('replies.jsonl', JSON.stringify(answer(1)) + '\n{"seq":')
  const first = await run('push', lesson(), { game: box })
  assert.match(first.text, /r8.*No game[\s\S]*unread/)
  assert.equal(get('round.json').id, 'r8')
  await assert.rejects(run('push', moods()), /one named part/)
  assert.equal(get('round.json').id, 'r8')
  const a = await wait()
  assert.match(a.text, /Answer 1 to r7/)
  assert.equal(get('cursor.json').seq, undefined)
  await a.afterPrint()
  put('round.json', { id: 'other' })
  const looks = moods()
  looks.takes[1].say = 'Look for the backlight.' // The last answer makes this one step from Original.
  await run('push', looks, { choose: 'The player asked for moods' })
  assert.equal(get('round.json').id, 'r9')
  assert.equal(get('cursor.json').seq, 1)
  assert.equal((await wait()).ok, false)
})
test('push waits for this id in a running game and reports a refusal or a restart', async t => {
  const { put, get, run } = game(t), live = { at: Date.now(), round: 'r2', dials: {} }
  for (const p of lesson().parts) for (const d of p.dials) live.dials[d] = { type: 'number', original: 0 }
  for (const [reply, expected] of [[{ round: 'r3' }, /game took it/], [{ error: { round: 'r4', reason: 'Bad dial' } }, /refused.*Bad dial/],
    [{ needs_restart: 'r5' }, /Restart the game/]]) {
    put('live.json', live)
    const offer = run('push', lesson())
    const timer = setTimeout(() => put('live.json', { ...live, ...reply }), 40)
    try {
      const r = await offer
      assert.match(r.text, expected)
      assert.equal(get('round.json').id, reply.round ?? reply.error?.round ?? reply.needs_restart)
    } finally { clearTimeout(timer) }
  }
})
test('wait prints one reply before acknowledging it. A torn line neither swallows nor repeats an answer', async t => {
  const { box, put, get, wait } = game(t)
  const lines = [JSON.stringify(answer(1)), '{"version":', JSON.stringify(answer(2, 'more')), '{"seq":3']
  put('replies.jsonl', lines.join('\n'))
  const a = await wait()
  assert.match(a.text, /Build in.*[\s\S]*fog from plain \(kept\)[\s\S]*Less fog[\s\S]*"mist":0.01/)
  assert.doesNotMatch(a.text, /Answer 2/)
  assert.equal(existsSync(join(box, 'cursor.json')), false)
  assert.equal((await wait()).text, a.text)
  await a.afterPrint()
  assert.equal(get('cursor.json').seq, 1)
  const b = await wait()
  assert.match(b.text, /Answer 2.*another round/)
  await b.afterPrint()
  assert.equal((await wait()).ok, false)
  assert.equal(get('cursor.json').seq, 2)
  put('replies.jsonl', [...lines, JSON.stringify(answer(3, 'none'))].join('\n'))
  const next = spawnSync(process.execPath, ['tools/bones', 'types', 'wait', '--game', box, '--timeout', '0'], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(next.status, 0, next.stderr)
  assert.match(next.stdout, /Answer 3.*original/)
  assert.equal(get('cursor.json').seq, 3)
})
test('warn before acting on an older answer. Name the technique and the player’s base', async t => {
  const { put, wait } = game(t)
  put('round.json', { ...lesson(), id: 'r8' })
  put('replies.jsonl', [answer(1), answer(2, 'none'), { ...answer(3), mix: { fog: 'yours' } }].map(a => JSON.stringify(a)).join('\n'))
  const first = await wait()
  assert.match(first.text, /^2 newer answers are waiting.*before you act[\s\S]*This answers r7. The newest round is r8[\s\S]*Build in/)
  await first.afterPrint()
  const second = await wait()
  assert.match(second.text, /^1 newer answer is waiting[\s\S]*Keep the original/)
  await second.afterPrint()
  put('round.json', { ...lesson(), id: 'r7' })
  const last = await wait()
  assert.match(last.text, /^Answer 3[\s\S]*Fog in the air \(volumetric fog\) from what they had/)
})
test('an answer to the previous round can come after the next was refused', async t => {
  const { put, wait } = game(t)
  put('round.json', { id: 'r8' })
  put('replies.jsonl', answer(1))
  for (const [state, why] of [[{ error: { round: 'r8', reason: 'Missing dial' } }, /refused r8.*Missing dial/],
    [{ needs_restart: 'r8' }, /r8 needs a restart/]]) {
    put('live.json', { at: Date.now(), round: 'r7', ...state })
    const { text } = await wait()
    assert.match(text, /This answers r7. The newest round is r8/)
    assert.match(text, why)
    assert.doesNotMatch(text, /since this answer/)
  }
})
test('wait explains a timeout using the current round and the game heartbeat', async t => {
  const { put, wait } = game(t)
  assert.match((await wait()).text, /No such folder/)
  put('live.json', { at: Date.now(), round: null })
  assert.match((await wait()).text, /No round has been sent/)
  put('round.json', { id: 'r4' })
  const error = { round: 'r4', reason: 'Unknown dial.' }
  put('live.json', { at: 0, error })
  assert.match((await wait()).text, /No game/)
  for (const [state, why] of [[{ error }, /refused.*Unknown dial/], [{ needs_restart: 'r4' }, /needs a restart/],
    [{ error: { ...error, round: 'r3' } }, /not confirmed round r4/], [{ round: 'r4' }, /No answer yet/]]) {
    put('live.json', { at: Date.now(), ...state })
    const result = await wait()
    assert.equal(result.ok, false)
    assert.match(result.text, why)
  }
})
test('wait retries brief file conflicts while reading and acknowledging an answer', async t => {
  const { put, get, wait } = game(t)
  put('replies.jsonl', answer(1))
  for (const [method, file] of [['readFileSync', 'replies.jsonl'], ['renameSync', 'cursor.json']]) {
    const real = fs[method], codes = ['EPERM', 'EACCES', 'EBUSY']
    t.mock.method(fs, method, (...args) => {
      if (codes.length && args.some(arg => String(arg).endsWith(file))) throw Object.assign(new Error('held'), { code: codes.pop() })
      return real(...args)
    })
    t.after(() => assert.equal(codes.length, 0))
  }
  const reply = await wait()
  assert.match(reply.text, /Answer 1/)
  await reply.afterPrint()
  assert.equal(get('cursor.json').seq, 1)
})
test('a persistently locked cursor leaves the printed answer unread with a plain refusal', async t => {
  const { put, wait } = game(t)
  put('replies.jsonl', answer(1))
  const result = await wait()
  const rename = fs.renameSync
  const busy = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to.endsWith('cursor.json')) throw Object.assign(new Error('held'), { code: 'EBUSY' })
    return rename(from, to)
  })
  await assert.rejects(result.afterPrint(), e => e.refusal && /stays unread.*held[\s\S]*cursor.json/.test(e.message))
  busy.mock.restore()
  assert.equal((await wait()).text, result.text)
})
test('a seq-only cursor looks for its exact line. Odd replies cannot block later answers', async t => {
  const { put, wait } = game(t)
  put('replies.jsonl', [{ ...answer(1, 'more'), round: null, note: 5 }, { ...answer(2), kept: 1 },
    { ...answer(4, 'more'), round: null }].map(a => JSON.stringify(a)).join('\n'))
  put('cursor.json', { seq: 2 })
  assert.match((await wait()).text, /Answer 4.*first round/)
  put('cursor.json', { seq: 3 })
  const a = await wait()
  assert.match(a.text, /Answer 2/)
  await a.afterPrint()
  assert.match((await wait()).text, /Answer 4/)
})
test('MCP acknowledges only after successful output', { timeout: 5000 }, async t => {
  const { dir, box, put, get } = game(t)
  put('replies.jsonl', answer(1))
  const input = new PassThrough(), output = new PassThrough(), done = serve(input, output)
  t.after(() => { input.end(); return done })
  function ask(id, method, params) {
    return new Promise(resolve => {
      output.write = (line, sent) => resolve({ ...JSON.parse(line).result, sent })
      input.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }
  await ask(1, 'initialize', {})
  const call = { name: 'types', arguments: { action: 'wait', game: dir, timeout: 0 } }
  const failed = await ask(2, 'tools/call', call)
  assert.match(failed.content[0].text, /Answer 1/)
  failed.sent(new Error('closed'))
  const again = await ask(3, 'tools/call', call)
  assert.match(again.content[0].text, /Answer 1/)
  assert.equal(existsSync(join(box, 'cursor.json')), false)
  const rename = fs.renameSync
  await new Promise(resolve => {
    t.mock.method(fs, 'renameSync', (from, to) => {
      rename(from, to)
      if (to === join(box, 'cursor.json')) resolve()
    })
    again.sent()
  })
  assert.equal(get('cursor.json').seq, 1)
})
test('suggested commands quote paths literally in Bash, PowerShell and cmd', async t => {
  const { run, dir } = game(t)
  const { text } = await run('push', lesson(), { game: join(dir, "it's $HOME") })
  assert.ok(text.includes(`it'"'"'s $HOME'`))
  assert.ok(text.includes("it''s $HOME'"))
  const commands = text.split('\n').filter(l => l.includes('tools/bones'))
  assert.ok(text.includes(`it's $HOME"`))
  assert.equal(commands.length, 6)
  for (const line of commands) assert.match(line, /^node tools\/bones types (play GAME|wait) --game ('.*'|".*")$/)
})
test('look uses private copies and one build, compares along the lesson and warns about small changes', async t => {
  const { dir, box, put, round } = game(t), r = lesson()
  const session = new Session('types-look-' + process.pid)
  t.after(() => rmSync(session.dir, { recursive: true, force: true }))
  const args = { action: 'look', round: 'sword_hit', game: dir, play: 'press Space', frame: 15 }
  put('round.json', r)
  put('live.json', { game: 'sword_hit', take: 'fog', at: Date.now() })
  put('cursor.json', { seq: 1 })
  put('replies.jsonl', JSON.stringify(answer(2)) + '\n')
  const snapshot = () => fs.readdirSync(box).map(f => [f, readFileSync(join(box, f))])
  const before = snapshot(), boxes = [], scripts = []
  let builds = 0
  const build = (ctx, game, web) => { builds++; assert.equal(game, 'sword_hit'); assert.equal(web, false); return 'built' }
  const capture = (ctx, game, o) => {
    assert.equal(o.exe, 'built')
    assert.equal(o.headless, true)
    assert.equal(o.frames, 15)
    const copy = o.env.BONES_BLOOD_TYPES
    assert.notEqual(copy, box)
    boxes.push(copy)
    scripts.push(readFileSync(o.script, 'utf8'))
    assert.deepEqual(JSON.parse(readFileSync(join(copy, 'round.json'))), r)
    const live = join(copy, 'live.json'), state = JSON.parse(readFileSync(live))
    assert.equal(state.photo, true)
    writeFileSync(live, JSON.stringify({ ...state, photo: undefined, dials: { ...sun, mist: { original: 0.02 } } }))
    // One hundred pixels. A shift of 16 or less in a channel does not count.
    const px = Buffer.alloc(400, 255)
    const n = { original: 0, plain: 30, fog: 32, back: 70, both: 33, yours: 60 }[state.take]
    for (let i = 0; i < n; i++) px[i * 4] = 238
    if (state.take === 'both') px[399 - 2] = 239
    save(o.shot, { w: 10, h: 10, px })
  }
  const run = () => OPS.types.run({ session }, args, build, capture)
  const result = await run()
  assert.equal(builds, 1)
  assert.equal(new Set(boxes).size, 5)
  assert.ok(boxes.every(b => !existsSync(b)))
  assert.equal(new Set(scripts).size, 1)
  assert.match(scripts[0], /1 44 /)
  assert.deepEqual(snapshot(), before)
  assert.match(result.text, /A - Plain light against Original: 30.00%/)
  assert.match(result.text, /B - Volumetric fog against A - Plain light: 2.00%/)
  assert.match(result.text, /D - God rays against B - Volumetric fog: 1.00% changed. Warning.*\n.*beginner.*--play/)
  assert.equal(result.text.match(/Warning/g).length, 1)
  assert.ok(load(result.images[0]).w > 20)
  // A later letter can supply the one missing step. The draft takes precedence over the player's round.
  r.takes = [r.takes[0], r.takes[3], r.takes[2]]
  r.takes[1].say = 'Volumetric fog catches the backlight.'
  writeFileSync(round, JSON.stringify(r))
  args.file = round
  assert.match((await run()).text, /B - God rays against C - Backlight/)
  assert.deepEqual(snapshot(), before)
})
test('look holds each version against the nearest one the player has seen', async t => {
  const { dir, put } = game(t), session = new Session('types-near-' + process.pid)
  t.after(() => rmSync(session.dir, { recursive: true, force: true }))
  const originals = { ...sun, mist: { original: 0.02 } }
  put('live.json', { game: 'sword_hit', at: 1, dials: originals })
  const against = async r => {
    put('round.json', r)
    const result = await OPS.types.run({ session }, { action: 'look', round: 'sword_hit', game: dir }, () => 'test', (ctx, game, o) => {
      const live = join(o.env.BONES_BLOOD_TYPES, 'live.json')
      writeFileSync(live, JSON.stringify({ ...JSON.parse(readFileSync(live)), dials: originals }))
      save(o.shot, { w: 2, h: 2, px: Buffer.alloc(16) })
    })
    return [...result.text.matchAll(/^([ABCD]) - .* against (\w)/gm)].map(m => m[1] + m[2]).join(' ')
  }
  // The answer to "more" starts from the player's values, alone or followed by others.
  const r = lesson(), [plain, fog, back, both] = r.takes
  r.base = { mist: 0.045 }
  r.takes = [{ ...fog, set: { mist: 0.0455 } }]
  assert.equal(await against(r), 'AY')
  r.takes = [r.takes[0], { ...back, set: { mist: 0.0455, sun_height: 14, sun_side: 22 } }]
  assert.equal(await against(r), 'AY BA')
  // A plain A that repeats the base shows how far the lesson starts from Original.
  r.base = lesson().base
  r.takes = [plain, fog, back, both]
  assert.equal(await against(r), 'AO BA CA DB')
  // Both together is one step from Original as well. The version before it says more.
  delete r.base
  const set = { mist: 0.045, ...Object.fromEntries(Object.entries(sun).map(([d, v]) => [d, v.original])) }
  r.takes = [{ ...plain, set: lesson().base }, { ...fog, set: { ...lesson().base, mist: 0.045 } }, { ...both, set }]
  assert.equal(await against(r), 'AO BA CB')
  // B is reached through C. They are not held against each other: C starts from Original.
  r.takes = [r.takes[0], { ...fog, set: { ...set, sun_height: 14, sun_side: 22 } }, { ...back, set: { ...set, mist: 0.02, sun_height: 14, sun_side: 22 } }]
  assert.equal(await against(r), 'AO BC CO')
})
test('what a running game writes asks for no new build', t => {
  const { dir, put } = game(t), name = '../' + dir.slice(ROOT.length + 1)
  const source = join(dir, 'main.blood')
  writeFileSync(source, 'one')
  for (const whole of [false, true]) {
    const before = stamp(name, whole)
    put('live.json', { at: Math.random() })
    assert.equal(stamp(name, whole), before)
    writeFileSync(source, 'another ' + whole)
    assert.notEqual(stamp(name, whole), before)
  }
})
test('look explains identical pictures and refuses an unconfirmed version or a bad frame', async t => {
  const { dir, put } = game(t), session = new Session('types-still-' + process.pid)
  t.after(() => rmSync(session.dir, { recursive: true, force: true }))
  const args = { action: 'look', round: 'sword_hit', game: dir }
  const run = (capture, build = () => 'test') => OPS.types.run({ session }, args, build, capture)
  await assert.rejects(run(assert.fail, assert.fail), /No round.*\n.*--file/)
  const r = lesson()
  r.takes = [r.takes[1], r.takes[2]]
  put('round.json', r)
  await assert.rejects(run(() => {}), /did not confirm/)
  const result = await run((ctx, game, o) => {
    assert.equal(o.frames, 60)
    const live = join(o.env.BONES_BLOOD_TYPES, 'live.json')
    writeFileSync(live, JSON.stringify({ ...JSON.parse(readFileSync(live)), dials: { ...sun, mist: { original: 0.02 } } }))
    save(o.shot, { w: 2, h: 2, px: Buffer.alloc(16) })
  })
  assert.match(result.text, /B - Backlight against Y - What you had: 0.00% changed.*\n.*Sound and feel/)
  assert.notEqual(result.ok, false)
  for (const frame of [0, 0.5, 108001]) {
    args.frame = frame
    await assert.rejects(run(assert.fail, assert.fail), /whole frame/)
  }
  await assert.rejects(OPS.types.run({}, { ...args, action: 'play' }, assert.fail), /Only types look/)
})
test('play builds the named native game and starts it on the same mailbox as push', async t => {
  const { dir, box, put, run } = game(t)
  const ctx = { session: new Session('types-play-' + process.pid) }
  t.after(() => rmSync(ctx.session.dir, { recursive: true, force: true }))
  put('live.json', { game: 'sword_hit', at: 0 })
  assert.match((await run('push', lesson())).text, /round will wait.\nnode tools\/bones types play sword_hit --game "/)
  const args = { action: 'play', round: 'sword_hit', game: dir }
  const compile = (context, name, web) => {
    assert.equal(context, ctx)
    assert.equal(name, 'sword_hit')
    assert.equal(web, false)
    return process.execPath
  }
  // A small stand-in reports what a native game receives. No game window or audio.
  const original = process.env
  t.after(() => { process.env = original })
  process.env = { ...original, BONES_HEADLESS: '1', BONES_FRAMES: '1', BONES_LINK: 'old', BONES_PAUSED: '1' }
  const start = (name, options) => launch(name, { ...options, args: ['-e', `
    const { BONES_BLOOD_TYPES, BONES_ASSETS, BONES_LINK, BONES_PAUSED } = process.env
    require('node:fs').writeFileSync(BONES_BLOOD_TYPES + '/live.json', JSON.stringify({ game: 'sword_hit', at: 0 }))
    console.log(JSON.stringify([BONES_BLOOD_TYPES, BONES_ASSETS, BONES_LINK, BONES_PAUSED, process.cwd()]))
  `] })
  for (const game of [dir, box]) {
    const result = await OPS.types.run(ctx, { ...args, game }, compile, start)
    assert.match(result.text, /finished headlessly/)
    const log = result.text.split('See ')[1].slice(0, -1)
    assert.deepEqual(JSON.parse(readFileSync(join(ROOT, log))), [box, join(ROOT, 'games/sword_hit/assets'), null, null, ROOT])
  }
  await assert.rejects(OPS.types.run(ctx, args, compile, (name, o) => launch(name, { ...o, args: ['-e', 'process.exit(1)'] })), /stopped during startup/)
  await assert.rejects(OPS.types.run(ctx, args, compile, (name, o) => launch(name, { ...o, args: ['-e', ''] })), /without reporting/)
  for (const bad of [{ round: '' }, { round: '../starter' }, { timeout: 0 }, { choose: 'moods' }])
    await assert.rejects(OPS.types.run(ctx, { ...args, ...bad }, compile, start), /game name|no game/)
})
test('play checks the package, other copies, missing programs and a delayed startup failure', async t => {
  const { dir, put } = game(t), ctx = { session: new Session('types-fail-' + process.pid) }
  t.after(() => rmSync(ctx.session.dir, { recursive: true, force: true }))
  const args = { action: 'play', round: 'sword_hit', game: dir }
  await assert.rejects(OPS.types.run(ctx, { ...args, round: 'start_third' }, assert.fail), /blood_types.*\n.*kit_types\/README/)
  put('live.json', { at: Date.now(), game: 'sword_hit' })
  await assert.rejects(OPS.types.run(ctx, args, assert.fail), /already reporting/)
  put('live.json', { at: 0, game: 'sword_hit' })
  await assert.rejects(OPS.types.run(ctx, args, () => join(dir, 'missing.exe')), e => /Could not start.*ENOENT/.test(e.message) && !e.message.includes('round file'))
  const original = process.env
  t.after(() => { process.env = original })
  process.env = { ...original, BONES_HEADLESS: '1', BONES_FRAMES: '' }
  await assert.rejects(OPS.types.run(ctx, args, () => process.execPath, (name, o) =>
    launch(name, { ...o, args: ['-e', 'setTimeout(() => { console.log("[bones] missing model"); process.exit(1) }, 1100)'] })), /stopped during startup.*missing model/)
})
test('play names the other game in a new report, including on a clean quit', async t => {
  const { dir, put } = game(t), ctx = { session: new Session('types-name-' + process.pid) }
  const original = process.env
  t.after(() => { process.env = original; rmSync(ctx.session.dir, { recursive: true, force: true }) })
  for (const frames of ['', '1']) {
    process.env = { ...original, BONES_HEADLESS: '1', BONES_FRAMES: frames }
    put('live.json', { at: 0, game: 'old' })
    const child = new EventEmitter()
    child.unref = () => {}
    const start = () => {
      setTimeout(() => {
        put('live.json', { game: 'meadow', at: frames ? 0 : Date.now() })
        if (frames) child.emit('exit', 0)
      }, 20)
      return child
    }
    await assert.rejects(OPS.types.run(ctx, { action: 'play', round: 'sword_hit', game: dir }, () => 'test', start),
      /live.json reports "meadow", expected "sword_hit".*\n.*Session.open/)
  }
})
test('a slow build gets its own time, an old report cannot confirm startup', async t => {
  const { dir, put } = game(t), ctx = { session: new Session('types-slow-' + process.pid) }
  t.after(() => rmSync(ctx.session.dir, { recursive: true, force: true }))
  let now = Date.now(), detached = false
  t.mock.method(Date, 'now', () => now)
  put('live.json', { at: now - 9000, game: 'sword_hit' })
  const build = () => { now += 60000; return 'test' }
  const start = (name, options) => {
    assert.ok(options.stays)
    const child = new EventEmitter()
    child.unref = () => { detached = true }
    setTimeout(() => { now += 6000 }, 10)
    return child
  }
  const original = process.env
  t.after(() => { process.env = original })
  process.env = { ...original, BONES_HEADLESS: '1', BONES_FRAMES: '' }
  const r = await OPS.types.run(ctx, { action: 'play', round: 'sword_hit', game: dir }, build, start)
  assert.equal(r.ok, false)
  assert.match(r.text, /still starting.*live.json/)
  assert.ok(detached)
})
test('the headless game outlives the play command and reports in before it returns', async t => {
  const { dir, put, get } = game(t), session = new Session('types-stay-' + process.pid)
  t.after(() => rmSync(session.dir, { recursive: true, force: true }))
  // Run the real CLI with a small game in place of the native build.
  const program = `
    const fs = require('node:fs'), dir = process.env.BONES_BLOOD_TYPES
    if (process.env.BONES_HEADLESS !== '1') process.exit(1)
    setTimeout(() => fs.writeFileSync(dir + '/live.json', JSON.stringify({ game: 'sword_hit', at: Date.now(), pid: process.pid })), 900)
    const end = Date.now() + 15000
    setInterval(() => { if (fs.existsSync(dir + '/stop') || Date.now() > end) process.exit() }, 30)
  `
  const setup = join(dir, 'game.mjs')
  writeFileSync(setup, `
    import { OPS } from '../../tools/agent/ops.mjs'
    import { launch } from '../../tools/agent/link.mjs'
    const run = OPS.types.run
    OPS.types.run = (ctx, args) => run(ctx, args, () => process.execPath,
      (name, options) => launch(name, { ...options, args: ['-e', ${JSON.stringify(program)}] }))
  `)
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(setup).href,
    'tools/bones', 'types', 'play', 'sword_hit', '--game', dir], { cwd: ROOT, encoding: 'utf8', timeout: 10000,
    env: { ...process.env, BONES_SESSION: session.name, BONES_HEADLESS: '1', BONES_FRAMES: '' } })
  let pid
  try {
    assert.equal(result.status, 0, result.stderr || result.stdout)
    assert.match(result.stdout, /started with/)
    pid = get('live.json').pid
    await sleep(100)
    assert.ok(alive(pid))
  } finally {
    put('stop', '')
    for (let i = 0; pid && alive(pid) && i < 80; i++) await sleep(25)
    if (pid) assert.ok(!alive(pid))
  }
})
test('the CLI takes the same lesson and explains how to wait', t => {
  const { round, dir } = game(t)
  writeFileSync(round, JSON.stringify(lesson()))
  const cli = (...args) => spawnSync(process.execPath, ['tools/bones', ...args], { cwd: ROOT, encoding: 'utf8' })
  assert.match(cli('help', 'types').stdout, /check, push, wait/)
  assert.equal(cli('types', 'check', round).status, 0)
  assert.match(cli('types', 'push', round, '--game', dir).stdout, /types wait --game/)
  const bad = cli('types', 'push', round, '--game', dir, '--choose', '')
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /reason/)
})
