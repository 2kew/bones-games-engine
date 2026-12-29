// Photograph each version from the same start, with its own save and mailbox.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Refusal, rel } from './core.mjs'
import { start, forget, reason, progress, starting } from './link.mjs'
import { compile, toFile } from './script.mjs'
import { load, save, compare, sheet } from './png.mjs'

async function shoot(ctx, game, options) {
  if (ctx.signal?.aborted) throw new Refusal('cancelled')
  const p = start(ctx.session, game, options)
  let stopped = false
  const stop = () => { if (!stopped) { stopped = true; forget(p.r) } }
  const timer = setInterval(() => { if (!starting(p.r) && progress(p.r).age > 120000) stop() }, 1000)
  ctx.signal?.addEventListener('abort', stop)
  try {
    await p.exited
    if (ctx.signal?.aborted) throw new Refusal('cancelled')
    if (p.code !== 0) throw new Refusal(`${game} stopped before frame ${options.frames}.`, reason(p.r))
  } finally {
    clearInterval(timer)
    ctx.signal?.removeEventListener('abort', stop)
    stop()
  }
}

export async function look(ctx, args, round, lesson, build, capture = shoot) {
  const game = args.round, input = args.play === undefined ? null : compile(args.play)
  const frames = args.frame ?? (input ? input.frames + 6 : 60)
  if (!Number.isInteger(frames) || frames < 1 || frames > 108000)
    throw new Refusal('Choose a whole frame from 1 to 108000.', 'use --frame 60 for one second')
  const exe = await build(ctx, game, false)
  const dir = mkdtempSync(ctx.session.path('shots', 'types-')), out = dir + '.png'
  const script = input && join(dir, 'input.txt'), pictures = new Map(), labels = new Map()
  async function take(id, label) {
    const folder = join(dir, String(pictures.size)), box = join(folder, '.takes'), shot = join(folder, 'frame.png')
    mkdirSync(box, { recursive: true })
    writeFileSync(join(box, 'round.json'), JSON.stringify(round))
    // Restore before the first tick. No simulated panel presses or time spent on a different version.
    const live = join(box, 'live.json')
    writeFileSync(live, JSON.stringify({ version: 1, engine: 'bones', game, round: round.id, take: id,
      mix: {}, kept: [], amount: {}, fresh: false, photo: true }))
    ctx.progress?.(`Photographing ${label}`)
    await capture(ctx, game, { exe, frames, script, shot, size: '1280x720', headless: true, env: { BONES_BLOOD_TYPES: box } })
    const report = JSON.parse(readFileSync(live, 'utf8'))
    if (report.game !== game || report.round !== round.id || report.take !== id || !report.dials || report.error)
      throw new Refusal(`Could not photograph ${label}. ${report.error?.reason || `${game} did not confirm this version.`}`,
        'check the game name, the dials and the session hooks in engine/kit_types/README.md')
    pictures.set(id, load(shot))
    labels.set(id, label)
    return report
  }
  try {
    if (input) writeFileSync(script, toFile(input.events))
    const parents = lesson(await take('original', 'Original'))
    if ([...parents.values()].includes('yours')) await take('yours', 'Y - What you had')
    for (const [i, t] of round.takes.entries()) await take(t.id, `${'ABCD'[i]} - ${t.name}`)
    const lines = [`${rel(out)} at frame ${frames}`]
    let warned = false
    for (const t of round.takes) {
      const parent = parents.get(t.id) ?? 'original'
      // Ignore small shifts in colour. A change to fewer than two pixels in a hundred is easy to miss.
      const { changed } = compare(pictures.get(parent), pictures.get(t.id), 16)
      const small = changed < 0.02
      lines.push(`${labels.get(t.id)} against ${labels.get(parent)}: ${(changed * 100).toFixed(2)}% changed.` +
        (small ? ' Warning: almost nothing changes here.' : ''))
      warned ||= small
    }
    if (warned) lines.push('Turn it up until a beginner sees it at once, or use --play to film the moment it shows. A small spot can be clear all the same: look at the sheet. Sound and feel may not show in a picture.')
    labels.set('original', 'O - Original')
    save(out, sheet([...pictures.values()], [...labels.values()], 640))
    return { text: lines.join('\n'), images: [out] }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
