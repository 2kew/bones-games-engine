// The same file and limits as engine/blood_types/round.blood, then the lesson.
import fs, { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { ROOT, inside, lock, Refusal, rel, sleep, game as gameName, games } from './core.mjs'
import { build } from './build.mjs'
import { launch, reason } from './link.mjs'
import { look } from './types-look.mjs'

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
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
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
    if ((running(live) || object(live?.dials)) && !own(live.dials, d) && !r.restart) bad(`${where} needs ${d}, missing from live.json.`, 'register the dial or fix its spelling. Set restart to true if it needs a new build')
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

// Whole words only. Allow a technique to be written together, apart or with hyphens.
function named(text, term) {
  // These scripts need no spaces around a term.
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Hangul}]/u.test(term))
    return (text ?? '').toLowerCase().includes(term.toLowerCase())
  const words = s => s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  const name = words(term).join(''), line = words(text ?? '')
  for (let i = 0; i < line.length; i++) {
    let phrase = ''
    for (let j = i; j < line.length && phrase.length <= name.length; j++) {
      phrase += line[j]
      if (phrase === name || phrase === name + 's' || phrase + 's' === name) return true
    }
  }
  return false
}

function teach({ parts, takes, base, restart }, live, last, choose) {
  const problems = [], first = takes[0], original = { id: 'original', name: 'Original' }
  const keys = Object.keys(base ?? {}), start = keys.length ? { id: 'yours', name: 'What you had (base)' } : original
  const single = takes.length === 1
  function value(t, d) {
    const def = own(live?.dials, d), initial = def?.original ?? own(last?.originals, d)
    const v = t === original ? initial : own(t.set, d) ?? own(base, d) ?? initial
    if (typeof v === 'number') return Math.fround(def?.whole ? Math.sign(v) * Math.round(Math.abs(v)) : v)
    return def?.type === 'color' && typeof v === 'string' ? v.toLowerCase() : v
  }
  const changes = (a, b) => parts.filter(p => p.dials.some(d => value(a, d) !== value(b, d)))
  const learn = restart ? "build and restart the game, or put today's value for each new dial in base" :
    'start the game with Blood Types on, then check again with --game DIR'
  if (single) {
    const unknown = Object.keys(first.set).filter(d => value(start, d) === undefined)
    if (unknown.length) throw new Refusal(`Original values for ${unknown.join(', ')} are unknown. I cannot tell what the player would notice.`, learn)
  }
  for (const t of takes) if (!t.say) problems.push(`"${t.name}" has no say. Tell the player what to watch, hear or feel when they switch.`)
  const changed = new Set(takes.flatMap(t => changes(single ? start : first, t)))
  for (const p of changed) if (!p.term) problems.push(`"${p.name}" changes without a term. Give it its real name in term so the player can ask for it again.`)

  // A base change outside the parts prevents a direct comparison with Original.
  const listed = new Set(parts.flatMap(p => p.dials))
  const anchors = start === original ? [] : [start]
  if (keys.every(d => listed.has(d) || value(start, d) === value(original, d))) anchors.push(original)
  const seen = [...anchors]
  for (const t of takes) {
    // A plain A can repeat Y so the player can compare A/B/C/D in order, as in the guide.
    // A lone version must teach a change, and Original already has its own button.
    const plain = !single && t === first && start !== original && !changes(start, t).length
    const same = !plain && seen.find(s => !changes(s, t).length)
    if (same) problems.push(`"${t.name}" plays the same as "${same.name}". The player needs a difference to compare. Change one part or drop it.`)
    seen.push(t)
  }
  // A version can be reached through a later letter. A lone version starts at Y, or O without Y.
  const reached = single ? [start] : [first, ...anchors], steps = single ? takes : takes.slice(1)
  const remaining = new Set(steps), introduced = new Map()
  // What to hold each version against in a picture: for the first what the player had, for the others the step that led there.
  const parents = new Map([[first.id, changes(start, first).length ? start.id : original.id]])
  // Two routes to the same version can teach different parts. Keep both names.
  for (const a of reached) for (const b of steps) {
    const diff = changes(a, b)
    if (diff.length !== 1) continue
    if (remaining.delete(b)) {
      reached.push(b)
      if (b !== first) parents.set(b.id, a.id)
    }
    // A one-step route from Original can merely restore a part to the plain start.
    if (!introduced.has(diff[0]) && (single || changes(first, b).includes(diff[0]))) introduced.set(diff[0], b)
  }
  for (const [p, t] of introduced) {
    const term = p.term?.trim()
    if (!term || takes.some(v => [v.name, v.say].some(s => named(s, term)))) continue
    const tip = [p.notice, t.say, p.name].find(s => s && term.length + 2 + s.length <= 120)
    problems.push(`"${t.name}" changes "${p.name}", but the player only sees its real name in Adjust parts. Put "${term}" in a version's name or say. Try "${term}: ${tip}" in say.`)
  }
  if (!choose) {
    let example
    for (const t of remaining) {
      const [near, diff] = reached.map(a => [a, changes(a, t)]).sort((a, b) => a[1].length - b[1].length)[0]
      if (!diff.length) continue
      problems.push(`"${t.name}" changes ${diff.map(p => p.name).join(', ')} together from "${near.name}".`)
      example ??= diff
    }
    if (example) {
      const unknown = [...new Set([...listed, ...keys])].filter(d => value(original, d) === undefined && takes.some(t => value(t, d) !== undefined))
      if (unknown.length) problems.push(`Original values for ${unknown.join(', ')} are unknown. A version might be one step from Original. To check, ${learn}.`)
      problems.push(`The player needs to see what each part does. Start plain and change one named part at a time. Try "${example[0].name}" alone, "${example[1].name}" alone, then both together.`)
    }
  }
  if (problems.length) throw new Refusal(problems.join('\n') + '\nOne part is one technique. It can use several dials. Do not merge parts to pass.')
  // The player has just seen the earlier letters, so prefer one that is a step away. Two versions held against each
  // other would hide that neither differs from the start: never one that itself leads back to this version.
  const leads = (a, t) => { for (let p = a.id; p; p = parents.get(p)) if (p === t.id) return true }
  for (const t of steps) {
    const near = takes.slice(0, takes.indexOf(t)).find(a => changes(a, t).length === 1 && !leads(a, t))
    if (near) parents.set(t.id, near.id)
  }
  return parents
}

const running = live => Math.abs(Date.now() - live?.at) < 6000
// Windows can refuse a read or replacement while the game has the file open.
async function retry(action) {
  for (let n = 0; ; n++) {
    try { return action() }
    catch (e) {
      if (n >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e
      await sleep(25)
    }
  }
}
async function read(dir, name) {
  try { return await retry(() => fs.readFileSync(inside(join(dir, name), dir), 'utf8')) }
  catch (e) { if (e.code !== 'ENOENT') throw e }
}
async function json(dir, name) {
  const text = await read(dir, name)
  if (text === undefined) return
  try { return JSON.parse(text) }
  catch {
    if (name === 'cursor.json') throw new Refusal('The cursor is damaged. An answer might be lost.', 'restore cursor.json with the last seq you read')
  }
}
async function write(dir, name, data) {
  mkdirSync(dir, { recursive: true })
  const tmp = join(dir, `${name}.${process.pid}.${Date.now()}.tmp`)
  writeFileSync(tmp, data, { flag: 'wx' })
  try { await retry(() => fs.renameSync(tmp, join(dir, name))) } finally { rmSync(tmp, { force: true }) }
}
async function replies(dir) {
  const answers = []
  for (const line of (await read(dir, 'replies.jsonl') ?? '').split('\n')) {
    let a
    try { a = JSON.parse(line) } catch { continue } // A torn line must not hide the next answer.
    if (a?.version === 1 && Number.isSafeInteger(a.seq) && a.seq > 0 && ['use', 'none', 'more'].includes(a.action) &&
        (id(a.round) || a.round === null && a.action === 'more' && typeof a.note === 'string' && a.note.trim()) &&
        object(a.values) && (a.at == null || Number.isSafeInteger(a.at)) && (a.session == null || typeof a.session === 'string')) answers.push(a)
  }
  return answers
}
function unread(answers, cursor) {
  // Even a seq-only cursor names an exact line. A missing line means a new log.
  const last = answers.findLastIndex(a => a.seq === cursor?.seq &&
    (cursor.at === undefined || a.at === cursor.at && a.session === cursor.session))
  return answers.slice(last + 1)
}
function nextId(previous, live, answers, cursor, from) {
  let n = 0n
  for (const key of [`r${cursor?.lastRound}`, previous?.id, previous?.from, from, live?.round, live?.resume?.round,
    live?.error?.round, live?.needs_restart, ...answers.map(a => a.round)]) {
    if (/^r\d{1,39}$/.test(key) && BigInt(key.slice(1)) > n) n = BigInt(key.slice(1))
  }
  return `r${n + 1n}`
}
function describe(a, round, newer, live) {
  const here = round?.id === a.round, rows = [], warnings = []
  if (newer) warnings.push(`${newer} newer ${newer === 1 ? 'answer is waiting. Read it' : 'answers are waiting. Read them'} before you act.`)
  if (round?.id && !here) {
    const what = a.round ? `This answers ${a.round}.` : 'This asks for a first round.'
    warnings.push(`${what} The newest round is ${round.id}.`)
    if (live?.error?.round === round.id) warnings.push(`The game refused ${round.id}: ${live.error.reason}`)
    else if (live?.needs_restart === round.id) warnings.push(`Round ${round.id} needs a restart.`)
  }
  for (const [part, take] of Object.entries(object(a.mix) ? a.mix : {})) {
    if (typeof take !== 'string') continue
    const p = here && Array.isArray(round.parts) && round.parts.find(p => p?.id === part)
    const name = (p?.name || part) + (p?.term && p.term !== p.name ? ` (${p.term})` : '')
    const source = take === 'yours' ? 'what they had' : take === 'original' ? 'Original' :
      here && Array.isArray(round.takes) && round.takes.find(t => t?.id === take)?.name || take
    const amount = own(a.amount, part)
    rows.push(`${name} from ${source}${Number.isFinite(amount) ? ' × ' + amount : ''}${Array.isArray(a.kept) && a.kept.includes(part) ? ' (kept)' : ''}`)
  }
  const action = a.action === 'use' ? 'Build in the chosen values.' : a.action === 'none' ? 'Keep the original game.' :
    a.round ? 'Send another round with these values as the base.' : 'The player wants a first round.'
  return [...warnings, `Answer ${a.seq}${a.round ? ' to ' + a.round : ''}${a.blind ? ' (blind)' : ''}. ${action}`, ...rows,
    `Player note: ${JSON.stringify(a.note ?? '')}`, `Exact values: ${JSON.stringify(a.values)}`].join('\n')
}
async function status(dir) {
  if (!existsSync(dir)) return `No such folder: ${rel(dir)}. Check --game or start the game with Blood Types on.`
  const round = await json(dir, 'round.json'), live = await json(dir, 'live.json')
  if (!running(live)) return 'No game is reporting in. Start the game with Blood Types on, then wait again.'
  if (live.error && (!round || !live.error.round || live.error.round === round.id))
    return `The game refused the round: ${live.error.reason} Fix it and push again.`
  if (live.needs_restart && (!round || live.needs_restart === round.id))
    return `Round ${live.needs_restart} needs a restart. Restart the game to load the new dials.`
  if (round?.id && round.id !== live.round) return `The game has not confirmed round ${round.id}. Check live.json before asking the player to switch.`
  if (!round?.id && !live.round) return 'No round has been sent. Push a round or wait for the player to ask for one.'
  return 'No answer yet. Wait again when the player has had time to answer.'
}
async function wait(dir, timeout, signal) {
  const end = Date.now() + timeout * 1000
  for (;;) {
    if (signal?.aborted) throw new Refusal('Cancelled. The answer stays unread.')
    const pending = unread(await replies(dir), await json(dir, 'cursor.json')), a = pending[0]
    if (a) return {
      text: describe(a, await json(dir, 'round.json'), pending.length - 1, await json(dir, 'live.json')),
      afterPrint: () => lock('types', async () => {
        const cursor = await json(dir, 'cursor.json'), [next] = unread(await replies(dir), cursor)
        if (next?.seq !== a.seq || next.at !== a.at || next.session !== a.session) return
        const { seq, at, session } = a
        await write(dir, 'cursor.json', JSON.stringify({ ...cursor, version: 1, seq, at, session }))
      }).catch(e => {
        throw new Refusal(`Could not mark answer ${a.seq} as read. It stays unread. ${e.message}`, 'check access to cursor.json and wait again')
      })
    }
    if (Date.now() >= end) return { ok: false, text: await status(dir) }
    await sleep(Math.min(200, end - Date.now()))
  }
}
// Only the apostrophe needs to leave single quotes in Bash. PowerShell doubles it instead.
const quote = (s, powershell = false) => "'" + s.replaceAll("'", powershell ? "''" : `'"'"'`) + "'"
function command(what, folder) {
  const cmd = `node tools/bones types ${what} --game`
  if (/^[\w .:/\\-]+$/.test(folder)) return `${cmd} "${folder}"`
  return `${cmd} ${quote(folder)}` +
    (folder.includes("'") ? `\nIn PowerShell\n${cmd} ${quote(folder, true)}` : '') +
    (!/["%\r\n]/.test(folder) ? `\nIn cmd\n${cmd} "${folder}"` : '')
}
function playHint(dir, folder, live) {
  const path = rel(dir), all = games(), local = all.find(g => path === `games/${g}/.takes`)
  if (local) return `node tools/bones types play ${local}`
  const name = all.includes(live?.game) ? live.game : 'GAME'
  return command(`play ${name}`, folder)
}
function connected(name) {
  const pkg = fs.readFileSync(join(ROOT, 'games', name, 'package.blood'), 'utf8').replace(/\/\/.*$/gm, '')
  if (!/name:\s*"blood_types"/.test(pkg))
    throw new Refusal(`${name} has no blood_types dependency. It cannot show these versions.`, 'add a session as in engine/kit_types/README.md')
}
// A player needs no control socket or test save. Leave the game running after the command ends.
async function play(ctx, name, dir, compile, start = launch) {
  function checkName(live) {
    if (live.game && live.game !== name)
      throw new Refusal(`${rel(dir)}/live.json reports "${live.game}", expected "${name}".`, 'check the game folder and the name in Session.open')
  }
  async function available() {
    const live = await json(dir, 'live.json')
    if (!running(live)) return
    checkName(live)
    throw new Refusal(`${live.game || 'A game'} is already reporting in at ${rel(dir)}.`, 'use that copy or close it before starting another')
  }
  await available()
  const exe = await compile(ctx, name, false)
  await available() // A first build can take minutes.
  if (ctx.signal?.aborted) throw new Refusal('Cancelled before starting the game.')
  mkdirSync(dir, { recursive: true })
  const log = ctx.session.path('logs', `${name}-types-${Date.now()}.log`)
  const env = { ...process.env, BONES_BLOOD_TYPES: dir }
  for (const key of ['BONES_LINK', 'BONES_LINK_TOKEN', 'BONES_PAUSED', 'BONES_ASSETS']) delete env[key]
  const since = Date.now()
  const p = start(name, { exe, env, log, stays: true, hide: env.BONES_HEADLESS === '1' })
  const headless = env.BONES_HEADLESS === '1' && Number(env.BONES_FRAMES) > 0
  const exited = new Promise(resolve => {
    p.once('error', error => resolve({ error }))
    p.once('exit', code => resolve({ code }))
  })
  try {
    let ended = headless && await exited
    while (!ended && Date.now() - since < 5000 && !ctx.signal?.aborted) {
      ended = await Promise.race([exited, sleep(100)])
      if (ended) break
      const live = await json(dir, 'live.json')
      if (p.exitCode != null || p.signalCode != null) { ended = await exited; break }
      if (live?.at >= since && running(live) && live.game) {
        checkName(live)
        return { text: `${name} started with ${rel(dir)}. Press Backslash during play to open the panel. See ${rel(log)}.` }
      }
    }
    if (!ended) return { ok: false, text: `${name} is still starting or has not reported in. Check ${rel(dir)}/live.json and ${rel(log)}.` }
    if (ended.error) throw ended.error
    if (headless && ended.code === 0) {
      const live = await json(dir, 'live.json')
      // On a clean quit the game writes its last report with at: 0.
      if (live?.game && fs.statSync(join(dir, 'live.json')).mtimeMs >= since) {
        checkName(live)
        return { text: `${name} finished headlessly. See ${rel(log)}.` }
      }
      throw new Refusal(`${name} finished without reporting in.`, `check engine/kit_types/README.md and ${rel(log)}`)
    }
    throw new Refusal(`${name} stopped during startup. ${reason({ log })}`, `read ${rel(log)}`)
  } finally {
    p.unref()
  }
}
async function offer(dir, args, signal) {
  const { round, choose, action } = args, r = parse(await retry(() => fs.readFileSync(inside(round))))
  const live = dir && await json(dir, 'live.json'), answers = dir ? await replies(dir) : []
  const known = r?.restart && !running(live) ? undefined : live
  validate(r, known)
  teach(r, live, answers.at(-1), choose)
  const mode = choose ? `Finished looks requested: ${choose}.` : 'One named change at a time.'
  if (action === 'check') return { text: `Round ${r.id} passed. ${mode}${known?.dials ? '' : ' Start the game to check dial types and limits.'}` }
  const cursor = await json(dir, 'cursor.json'), previous = await json(dir, 'round.json')
  r.id = nextId(previous, live, answers, cursor, r.from)
  if (!id(r.id)) bad('No more numbered ids fit.', 'use a new game folder')
  const data = JSON.stringify(r), n = r.id.slice(1)
  size(Buffer.byteLength(data))
  // Reserve the number first. A crash can skip a number but cannot reuse one.
  await write(dir, 'cursor.json', JSON.stringify({ ...cursor, version: 1, lastRound: Number.isSafeInteger(+n) ? +n : n }))
  await write(dir, 'round.json', data)
  const next = command('wait', args.game)
  const note = unread(answers, cursor).length ? '\nAn earlier answer is still unread. The next wait returns it first.' : ''
  const result = (text, ok = true) => ({ ok, text: `Round ${r.id} written. ${text}${note}` })
  if (!running(live)) return result(`No game is reporting in. The round will wait.\n${playHint(dir, args.game, live)}\n${next}`)
  for (const end = Date.now() + 5000; Date.now() < end && !signal?.aborted; await sleep(100)) {
    const now = await json(dir, 'live.json')
    if (now?.round === r.id) return result(`The game took it. Ask the player to switch with [ and ].\n${next}`)
    if (now?.needs_restart === r.id) return result(`Restart the game to load the new dials.\n${playHint(dir, args.game, live)}\n${next}`)
    if (now?.error?.round === r.id) return result(`The game refused it: ${now.error.reason} The previous round stays in play. Fix the round and push again.`, false)
  }
  return result(`The game has not confirmed it. Resume the game and check ${rel(dir)}/live.json before asking the player to switch.`, false)
}
export const types = {
  about: 'Teaches one change in look, sound or feel at a time in the running game. See skills/bones/references/blood-types.md.',
  args: {
    action: { type: 'string', pos: 0, required: true, choices: ['check', 'push', 'wait', 'play', 'look'], about: 'check a lesson, photograph the steps with look GAME, push it, wait for an answer, or start the game with play GAME' },
    round: { type: 'string', pos: 1, about: 'GAME for play or look, ROUND.json for check or push. Give each version say and each changing part term. Push assigns a fresh id.' },
    game: { type: 'string', about: 'folder holding .takes, or .takes itself. Required for push and wait. With play or look, defaults to games/GAME. With check, read dial limits and originals.' },
    file: { type: 'string', about: 'look: a draft ROUND.json before push. Without this, photograph a copy of .takes/round.json.' },
    play: { type: 'string', about: 'look: the same input for each picture, such as "hold W 1s, press Space"' },
    frame: { type: 'number', about: 'look: frame to photograph, 60 per second. Default 60 or just after the input.' },
    choose: { type: 'string', about: 'why the player wants finished looks or knows the parts already. Allows several changes at once.' },
    timeout: { type: 'number', about: 'seconds to wait for an answer (default 110, 0 to check once)' }
  },
  async run(ctx, args, compile = build, start) {
    const { signal } = ctx
    const { action, game, round, choose, timeout } = args
    if (action === 'play' && (!round || choose !== undefined || timeout !== undefined))
      throw new Refusal('types play needs a game name.', 'use node tools/bones types play GAME [--game DIR]')
    if (action === 'look' && (!round || timeout !== undefined))
      throw new Refusal('types look needs a game name.', 'use types look GAME [--file ROUND.json] [--play INPUT] [--frame N]')
    if (action !== 'look' && [args.file, args.play, args.frame].some(v => v !== undefined))
      throw new Refusal('Only types look takes --file, --play or --frame.', 'use types look GAME [--file ROUND.json] [--play INPUT] [--frame N]')
    if (['push', 'wait'].includes(action) && !game) throw new Refusal(`types ${action} needs --game DIR`, 'name the folder holding .takes')
    if (action !== 'wait' && !round) throw new Refusal(`types ${action} needs ROUND.json`, 'give the file of versions')
    if (action === 'wait' && (round !== undefined || choose !== undefined) || action !== 'wait' && timeout !== undefined || timeout < 0)
      throw new Refusal('Wrong options for types.', 'use wait --game DIR [--timeout SECONDS] with a nonnegative timeout, or check or push ROUND.json [--choose REASON]')
    if (choose !== undefined && !choose.trim()) throw new Refusal('A player learning the parts needs one change at a time.', 'give the reason for finished looks in --choose or leave it out')
    try {
      if (action === 'play' || action === 'look') connected(gameName(round))
      const folder = game !== undefined ? inside(game) : ['play', 'look'].includes(action) && inside(`games/${round}`)
      const dir = folder && inside(basename(folder) === '.takes' ? folder : join(folder, '.takes'))
      if (action === 'play') return await play(ctx, round, dir, compile, start)
      if (action === 'look') {
        const file = args.file === undefined ? inside(join(dir, 'round.json'), dir) : inside(args.file)
        if (!existsSync(file)) throw new Refusal(`No round at ${rel(file)}.`, 'use types look GAME --file ROUND.json before push')
        const r = parse(await retry(() => fs.readFileSync(file)))
        validate(r)
        return await look(ctx, args, r, live => {
          validate(r, live)
          return teach(r, live, undefined, choose)
        }, compile, start)
      }
      if (action === 'wait') return await wait(dir, timeout ?? 110, signal)
      if (action === 'push') return await lock('types', () => offer(dir, args, signal), { signal })
      return await offer(dir, args, signal)
    } catch (e) {
      if (e.refusal) throw e
      if (action === 'play') throw new Refusal(`Could not start ${round}: ${e.message}`, 'check the game build, its libraries and the game folder')
      throw new Refusal(`Blood Types could not finish: ${e.message}`, 'check the round file and the game folder, then try again')
    }
  }
}
