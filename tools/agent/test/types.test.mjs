// node --test tools/agent/test/types.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../core.mjs'
import { OPS } from '../ops.mjs'

const example = file => JSON.parse(readFileSync(join(ROOT, file), 'utf8').split('```json')[1].split('```')[0])
const lesson = () => example('skills/bones/references/blood-types.md')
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
  const { check } = game(t)
  for (const file of ['skills/bones/references/blood-types.md', 'docs/BLOOD_TYPES.md', 'engine/blood_types/README.md'])
    assert.match((await check(example(file))).text, /passed/)
  const r = moods()
  delete r.parts[1].term
  await assert.rejects(check(r), /term[\s\S]*Moonlight.*Fog in the air.*Sun behind the trees[\s\S]*Lost in the fog[\s\S]*volumetric fog.*backlight.*god rays/)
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
test('one change can be several dials in a part and the bridge can come later', async t => {
  const { check } = game(t), r = lesson()
  r.takes = [r.takes[0], r.takes[3], r.takes[2]]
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
  await assert.rejects(check(r), /God rays/)
  put('replies.jsonl', JSON.stringify({ ...answer(1), originals: { mist: 0.045 } }) + '\n{"seq":')
  await check(r)
  put('live.json', { at: 0, dials: { mist: { type: 'number', original: 0.02 } } })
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
})
test('check dial types, limits and played values, including rounded counts and colours', async t => {
  const { put, check } = game(t)
  const dials = { n: { type: 'number', original: 0, min: 0, max: 3, whole: true }, c: { type: 'color', original: '#000000' },
    b: { type: 'boolean', original: false }, s: { type: 'choice', choices: ['a', 'b'], original: 'a' } }
  put('live.json', { at: Date.now(), dials })
  const r = { version: 1, id: 'r', parts: Object.keys(dials).map(id => ({ id, name: id, dials: [id] })),
    takes: [{ id: 'a', name: 'A', say: 'Look.', set: { n: 2, c: '#ffCC00' } }, { id: 'b', name: 'B', say: 'Listen.', set: { n: 1.8, c: '#ffcc00', b: true } }] }
  r.parts[2].term = 'sound'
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
  await run('push', moods(), { choose: 'The player asked for moods' })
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
