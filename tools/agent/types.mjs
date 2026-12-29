// The same file and limits as engine/blood_types/round.blood, then the lesson.
import { readFileSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { inside, lock, Refusal, rel, sleep } from './core.mjs'

const object = x => x !== null && typeof x === 'object' && !Array.isArray(x)
const own = (o, k) => o && Object.hasOwn(o, k) ? o[k] : undefined
const id = x => typeof x === 'string' && /^[a-z0-9][a-z0-9_-]{0,39}$/.test(x) && !['original', 'yours'].includes(x)
const dial = x => typeof x === 'string' && /^[A-Za-z_][A-Za-z0-9_.]{0,63}$/.test(x)
const bad = (what, fix) => { throw new Refusal(`${what} The game cannot offer these versions.`, fix) }
function size(n) {
  if (n > 65536) bad('The round is over 65,536 bytes.', 'shorten it or send two rounds')
}
function parse(bytes) {
  size(bytes.length)
  let text, round, last
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    round = JSON.parse(text)
  } catch (e) { bad(`Broken round file (${e.message}).`, 'save one complete JSON object as UTF-8') }
  // JSON.parse keeps only the last of two fields with the same name. Check the original tokens too.
  const stack = []
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]|:/g)) {
    if (token === '{' || token === '[') {
      stack.push(new Set())
      if (stack.length > 12) bad('The round is nested too deeply.', 'use at most 12 levels of arrays and objects')
    } else if (token === '}' || token === ']') stack.pop()
    else if (token === ':') {
      const key = JSON.parse(last), seen = stack.at(-1)
      if (seen.has(key)) bad(`Repeated field ${JSON.stringify(key)}.`, 'keep one value for each field')
      seen.add(key)
    } else last = token
  }
  return round
}
function fields(o, where, allowed) {
  if (!object(o)) bad(`${where} is missing or has the wrong shape.`, 'use a JSON object')
  for (const k of Object.keys(o)) if (!allowed.includes(k)) bad(`${where} has an unknown field "${k}".`, `use only ${allowed.join(', ')}`)
}
function words(o, key, max, where) {
  const s = o[key]
  if (s === undefined && key !== 'name') return
  if (typeof s !== 'string' || !s.trim() || s.length > max || /[\x00-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}\ud800-\udfff]/u.test(s))
    bad(`${where} has missing or invalid ${key} text.`, `write one plain line of 1 to ${max} characters`)
}
function entries(list, versions, allowed) {
  const kind = versions ? 'versions (takes)' : 'parts', max = versions ? 4 : 6
  if (!Array.isArray(list) || !list.length || list.length > max) bad(`Wrong number of ${kind}.`, `give the player 1 to ${max} ${kind}`)
  const names = new Set(versions ? ['original', 'yours'] : []), ids = new Set()
  for (const [i, item] of list.entries()) {
    const where = `${versions ? 'Version' : 'Part'} ${i + 1}`
    fields(item, where, allowed)
    if (!id(item.id) || ids.has(item.id)) bad(`${where} needs a unique id.`, idHelp)
    ids.add(item.id)
    words(item, 'name', 24, where)
    const name = item.name.trim().toLowerCase()
    if (names.has(name)) bad(`The name "${item.name}" is taken.`, 'give each row a distinct name')
    names.add(name)
  }
  return ids
}
const idHelp = 'use 1–40 lowercase letters, digits, _ or -, starting with a letter or digit. Leave original and yours for the game'
function validate(r, live) {
  fields(r, 'The round', ['version', 'id', 'ask', 'from', 'base', 'parts', 'takes', 'start', 'restart'])
  if (r.version !== 1) bad('Wrong or missing format version.', 'set "version" to 1')
  if (!id(r.id)) bad('Invalid or missing round id.', idHelp)
  if ('from' in r && (!id(r.from) || r.from === r.id)) bad('Invalid from.', 'give the earlier round id or leave out from')
  if ('restart' in r && typeof r.restart !== 'boolean') bad('Invalid restart.', 'use true or false')
  words(r, 'ask', 160, 'The round')
  const listed = new Set()
  function checkDial(d, where) {
    if (!dial(d)) bad(`${where} has an invalid dial name.`, 'use 1–64 letters, digits, dots or underscores, starting with a letter or underscore')
    if (running(live) && !own(live.dials, d) && !r.restart) bad(`${where} needs ${d}, missing from live.json.`, 'register the dial or fix its spelling. Set restart to true if it needs a new build')
  }
  entries(r.parts, false, ['id', 'name', 'notice', 'term', 'dials'])
  for (const p of r.parts) {
    words(p, 'term', 32, p.name)
    words(p, 'notice', 120, p.name)
    if (!Array.isArray(p.dials) || !p.dials.length) bad(`${p.name} has no dials.`, 'list at least one dial in dials')
    for (const d of p.dials) {
      checkDial(d, p.name)
      if (listed.has(d)) bad(`${p.name} repeats ${d}.`, 'list each dial just once, in one part')
      listed.add(d)
    }
  }
  function values(set, where, base) {
    if (!object(set) || !base && !Object.keys(set).length) bad(`${where} needs dial values.`, 'give an object mapping dial names to values')
    for (const [d, v] of Object.entries(set)) {
      if (base) checkDial(d, where)
      else if (!listed.has(d)) bad(`${where} sets ${d} outside the parts.`, `list ${d} in a part`)
      const def = own(live?.dials, d), wrong = fix => bad(`${where} cannot set ${d} to ${JSON.stringify(v)}.`, fix)
      if (typeof v === 'number' && !Number.isFinite(Math.fround(v))) wrong('use a finite f32 number')
      switch (def?.type) {
        case 'number':
          if (typeof v !== 'number' || v < (def.min ?? v) || v > (def.max ?? v))
            wrong('use a number' + (def.min != null ? ` at least ${def.min}` : '') + (def.max != null ? ` at most ${def.max}` : ''))
          break
        case 'choice': if (!def.choices?.includes(v)) wrong(`choose one of ${def.choices?.join(', ')}`); break
        case 'boolean': if (typeof v !== 'boolean') wrong('use true or false'); break
        case 'color': if (typeof v !== 'string' || !/^#[\da-f]{6}$/i.test(v)) wrong('use a colour like "#edb241"'); break
        default: if (!['number', 'string', 'boolean'].includes(typeof v)) wrong('use a number, text or a boolean')
      }
    }
  }
  const ids = entries(r.takes, true, ['id', 'name', 'say', 'set'])
  for (const t of r.takes) { words(t, 'say', 120, t.name); values(t.set, t.name, false) }
  if (r.base != null) values(r.base, 'The base', true)
  if ('start' in r && !ids.has(r.start)) bad('Unknown start.', 'use a version id from this round')
}

function teach({ parts, takes, base }, live, last, choose) {
  const problems = [], first = takes[0], original = { name: 'Original' }
  function value(t, d) {
    const def = own(live?.dials, d), start = def?.original ?? own(last?.originals, d)
    const v = t === original ? start : own(t.set, d) ?? own(base, d) ?? start
    if (typeof v === 'number') return Math.fround(def?.whole ? Math.sign(v) * Math.round(Math.abs(v)) : v)
    return def?.type === 'color' ? v?.toLowerCase() : v
  }
  const changes = (a, b) => parts.filter(p => p.dials.some(d => value(a, d) !== value(b, d)))
  for (const t of takes) if (!t.say) problems.push(`"${t.name}" has no say. Tell the player what to watch, hear or feel when they switch.`)
  const changed = new Set(takes.flatMap(t => changes(first, t)))
  for (const p of changed) if (!p.term) problems.push(`"${p.name}" changes without a term. Give it its real name in term so the player can ask for it again.`)
  if (!choose) {
    // A version can be reached through a later letter. An unlisted base change also rules out a direct step from Original.
    const reached = [first], remaining = new Set(takes.slice(1))
    const listed = new Set(parts.flatMap(p => p.dials))
    if (!Object.keys(base ?? {}).some(d => !listed.has(d) && value(first, d) !== value(original, d))) reached.push(original)
    for (const a of reached) for (const b of remaining) if (changes(a, b).length === 1) {
      reached.push(b)
      remaining.delete(b)
    }
    for (const t of remaining) {
      const [near, diff] = reached.map(a => [a, changes(a, t)]).sort((a, b) => a[1].length - b[1].length)[0]
      problems.push(diff.length ? `"${t.name}" changes ${diff.map(p => p.name).join(', ')} together from "${near.name}".` :
        `"${t.name}" plays the same as "${near.name}". Change one part or drop it.`)
    }
    if (remaining.size) problems.push('The player needs to see what each part does. Start plain, change one named part at a time, then combine them. For light, try plain light, volumetric fog alone, backlight alone, then both for god rays.')
  }
  if (problems.length) throw new Refusal(problems.join('\n'))
}

const running = live => Math.abs(Date.now() - live?.at) < 6000
function read(dir, name) {
  try { return readFileSync(inside(join(dir, name), dir), 'utf8') }
  catch (e) { if (e.code !== 'ENOENT') throw e }
}
function json(dir, name) {
  const text = read(dir, name)
  if (text === undefined) return
  try { return JSON.parse(text) }
  catch {
    if (name === 'cursor.json') throw new Refusal('The cursor is damaged. An answer might be lost.', 'restore cursor.json with the last seq you read')
  }
}
function write(dir, name, data) {
  mkdirSync(dir, { recursive: true })
  const tmp = join(dir, `${name}.${process.pid}.${Date.now()}.tmp`)
  writeFileSync(tmp, data, { flag: 'wx' })
  try { renameSync(tmp, join(dir, name)) } finally { rmSync(tmp, { force: true }) }
}
function replies(dir) {
  const answers = []
  for (const line of (read(dir, 'replies.jsonl') ?? '').split('\n')) {
    let a
    try { a = JSON.parse(line) } catch { continue } // A torn line must not hide the next answer.
    if (a?.version === 1 && Number.isSafeInteger(a.seq) && a.seq > 0 && ['use', 'none', 'more'].includes(a.action) &&
        (id(a.round) || a.round === null && a.action === 'more' && a.note?.trim()) && object(a.values)) answers.push(a)
  }
  return answers
}
function unread(answers, cursor) {
  if (cursor?.at === undefined) return answers.find(a => a.seq > (cursor?.seq ?? 0))
  // A fresh log can start again at 1.
  return answers[1 + answers.findLastIndex(a => a.seq === cursor.seq && a.at === cursor.at && a.session === cursor.session)]
}
function nextId(previous, live, answers, cursor, from) {
  let n = 0n
  for (const key of [`r${cursor?.lastRound}`, previous?.id, previous?.from, from, live?.round, live?.resume?.round,
    live?.error?.round, live?.needs_restart, ...answers.map(a => a.round)]) {
    if (/^r\d{1,39}$/.test(key) && BigInt(key.slice(1)) > n) n = BigInt(key.slice(1))
  }
  return `r${n + 1n}`
}
function describe(a, round) {
  const here = round?.id === a.round, rows = []
  for (const [part, take] of Object.entries(a.mix ?? {})) {
    const name = here && round.parts?.find(p => p.id === part)?.name || part
    const source = here && round.takes?.find(t => t.id === take)?.name || take
    const amount = own(a.amount, part)
    rows.push(`${name} from ${source}${amount ? ' × ' + amount : ''}${a.kept?.includes(part) ? ' (kept)' : ''}`)
  }
  const action = a.action === 'use' ? 'Build in the chosen values.' : a.action === 'none' ? 'Keep the original game.' :
    a.round ? 'Send another round with these values as the base.' : 'The player wants a first round.'
  return [`Answer ${a.seq}${a.round ? ' to ' + a.round : ''}${a.blind ? ' (blind)' : ''}. ${action}`, ...rows,
    `Player note: ${JSON.stringify(a.note ?? '')}`, `Exact values: ${JSON.stringify(a.values)}`].join('\n')
}
async function wait(dir, timeout, signal) {
  const end = Date.now() + timeout * 1000
  for (;;) {
    if (signal?.aborted) throw new Refusal('Cancelled. The answer stays unread.')
    const a = unread(replies(dir), json(dir, 'cursor.json'))
    if (a) return {
      text: describe(a, json(dir, 'round.json')),
      afterPrint: () => lock('types', () => {
        const cursor = json(dir, 'cursor.json'), next = unread(replies(dir), cursor)
        if (next?.seq !== a.seq || next.at !== a.at || next.session !== a.session) return
        const { seq, at, session } = a
        write(dir, 'cursor.json', JSON.stringify({ ...cursor, version: 1, seq, at, session }))
      })
    }
    if (Date.now() >= end) return { ok: false, text: 'No answer yet. Wait again when the player has tried the versions. Their next answer stays on file.' }
    await sleep(Math.min(200, end - Date.now()))
  }
}
async function offer(dir, args, signal) {
  const { round, choose, action } = args, r = parse(readFileSync(inside(round)))
  const live = dir && json(dir, 'live.json'), answers = dir ? replies(dir) : []
  validate(r, live)
  teach(r, live, answers.at(-1), choose)
  const mode = choose ? `Finished looks requested: ${choose}.` : 'One named change at a time.'
  if (action === 'check') return { text: `Round ${r.id} passed. ${mode}${live?.dials ? '' : ' Start the game to check dial types and limits.'}` }
  const cursor = json(dir, 'cursor.json'), previous = json(dir, 'round.json')
  r.id = nextId(previous, live, answers, cursor, r.from)
  if (!id(r.id)) bad('No more numbered ids fit.', 'use a new game folder')
  const data = JSON.stringify(r), n = r.id.slice(1)
  size(Buffer.byteLength(data))
  // Reserve the number first. A crash can skip a number but cannot reuse one.
  write(dir, 'cursor.json', JSON.stringify({ ...cursor, version: 1, lastRound: Number.isSafeInteger(+n) ? +n : n }))
  write(dir, 'round.json', data)
  const next = `Run tools/bones types wait --game ${JSON.stringify(args.game)}.`
  const note = unread(answers, cursor) ? '\nAn earlier answer is still unread. The next wait returns it first.' : ''
  const result = (text, ok = true) => ({ ok, text: `Round ${r.id} written. ${text}${note}` })
  if (!running(live)) return result(`No game is reporting in. Start the game with BONES_BLOOD_TYPES=${JSON.stringify(rel(dir))}. ${next}`)
  for (const end = Date.now() + 5000; Date.now() < end && !signal?.aborted; await sleep(100)) {
    const now = json(dir, 'live.json')
    if (now?.round === r.id) return result(`The game took it. Ask the player to switch with [ and ]. ${next}`)
    if (now?.needs_restart === r.id) return result(`Restart the game to load the new dials. ${next}`)
    if (now?.error?.round === r.id) return result(`The game refused it: ${now.error.reason} The previous round stays in play. Fix the round and push again.`, false)
  }
  return result(`The game has not confirmed it. Resume the game and check ${rel(dir)}/live.json before asking the player to switch.`, false)
}
export const types = {
  about: 'Teaches one change in look, sound or feel at a time in the running game. See skills/bones/references/blood-types.md.',
  args: {
    action: { type: 'string', pos: 0, required: true, choices: ['check', 'push', 'wait'], about: 'check a lesson, push it to the game, or wait for the next unread answer' },
    round: { type: 'string', pos: 1, about: 'ROUND.json for check or push. Give each version say and each changing part term. Push assigns a fresh id.' },
    game: { type: 'string', about: 'folder holding .takes, or .takes itself. Required for push and wait. With check, read dial limits and originals.' },
    choose: { type: 'string', about: 'why the player wants finished looks or knows the parts already. Allows several changes at once.' },
    timeout: { type: 'number', about: 'seconds to wait for an answer (default 110, 0 to check once)' }
  },
  async run({ signal }, args) {
    const { action, game, round, choose, timeout } = args
    if (action !== 'check' && !game) throw new Refusal(`types ${action} needs --game DIR`, 'name the folder holding .takes')
    if (action !== 'wait' && !round) throw new Refusal(`types ${action} needs ROUND.json`, 'give the file of versions')
    if (action === 'wait' && (round !== undefined || choose !== undefined) || action !== 'wait' && timeout !== undefined || timeout < 0)
      throw new Refusal('Wrong options for types.', 'use wait --game DIR [--timeout SECONDS] with a nonnegative timeout, or check or push ROUND.json [--choose REASON]')
    if (choose !== undefined && !choose.trim()) throw new Refusal('A player learning the parts needs one change at a time.', 'give the reason for finished looks in --choose or leave it out')
    try {
      const folder = game !== undefined && inside(game)
      const dir = folder && inside(basename(folder) === '.takes' ? folder : join(folder, '.takes'))
      if (action === 'wait') return await wait(dir, timeout ?? 110, signal)
      if (action === 'push') return await lock('types', () => offer(dir, args, signal), { signal })
      return await offer(dir, args, signal)
    } catch (e) {
      if (e.refusal) throw e
      throw new Refusal(`Blood Types could not finish: ${e.message}`, 'check the round file and the game folder, then try again')
    }
  }
}
