// After sh tools/build-web.sh sword_hit, run node games/sword_hit/test/session.mjs.
// Exercise the real frame loop. Only this page sees the pretend relay.
import assert from 'node:assert/strict'
import { resolve, relative } from 'node:path'
import { launch } from '../../../tools/browser.mjs'

const root = resolve('build/web/sword_hit')
const round = {
  version: 1, id: 'round',
  parts: [
    { id: 'hit', name: 'Hit', dials: ['hitstop_ms', 'sound'] },
    { id: 'light', name: 'Light', dials: ['sun_height', 'sun_side', 'lamp'] }
  ],
  takes: [{ id: 'hold', name: 'Hold', set: { hitstop_ms: 100, sound: 'metal', sun_height: 40, sun_side: 22, lamp: 1 } }]
}
const browser = await launch(false, ['--mute-audio'])
try {
  const page = await browser.newPage()
  const replies = []
  let live
  await page.route('http://127.0.0.1:4747/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'Takes-Relay': 'headless' }
    if (path === '/takes/round') return route.fulfill({ headers, json: round })
    if (path === '/takes/live') live = req.postDataJSON()
    if (path === '/takes/reply') {
      replies.push(req.postDataJSON())
      if (replies.length === 1) return route.fulfill({ status: 422, headers, json: { error: 'Try again.' } })
    }
    if (path.startsWith('/takes/')) return route.fulfill({ headers, json: { seq: replies.length } })
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    if (relative(root, file).startsWith('..')) return route.abort()
    await route.fulfill({ path: file }).catch(() => route.fulfill({ status: 404 }))
  })
  const moon = 'sun_height=-14 sun_side=-158 mist=0.03 lamp=0.2'
  const open = async (more = '') => {
    await page.goto('http://127.0.0.1:4747/?BONES_WHOLE=1&BONES_LINK=1&BONES_PAUSED=1' + more)
    await page.waitForFunction(() => window.bones?.link)
  }
  let seq = 0
  const step = async (ticks, events = '') => {
    const line = ++seq + ' step ' + ticks + ' all ' + events
    const frame = await page.evaluate(line => new Promise((resolve, reject) => {
      const link = window.bones.link
      const timer = setTimeout(() => reject(Error(line)), 10000)
      link.send = text => { clearTimeout(timer); resolve(JSON.parse(text)) }
      link.in.push(line)
      link.hold = false
    }), line)
    assert(frame.ok)
    assert.equal(frame.gpuErrors, 0)
    return frame
  }
  const key = code => step(1, '1:' + code + ':0:0 2:' + code + ':0:0')
  // Measure the scene between the health bar and the hints.
  const brightness = () => page.evaluate(async () => {
    const { w, h, rgba } = await window.bones.picture()
    let sum = 0, pixels = 0
    for (let y = Math.floor(h * 0.13); y < h * 0.85; y++) {
      for (let x = Math.floor(w * 0.08); x < w * 0.92; x++) {
        const i = (y * w + x) * 4
        sum += 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]
        pixels++
      }
    }
    return sum / pixels
  })
  // The light must be right from the first picture, not after the eye has settled.
  const start = async name => {
    const seen = []
    for (const ticks of [1, 1, 8, 20, 30, 60]) {
      await step(ticks)
      seen.push(await brightness())
    }
    console.log(name + ' at frames 1, 2, 10, 30, 60, 120', seen)
    assert(seen.every(n => Math.abs(n - seen.at(-1)) < seen.at(-1) * 0.1))
    return seen.at(-1)
  }
  await open()
  await start('Morning')
  await open('&BONES_BLOOD_TYPES=4747&BONES_LIGHT=' + encodeURIComponent(moon))
  const night = await start('Moonlight')
  for (let i = 0; live?.round !== round.id && i < 30; i++) await step(4)
  assert.equal(live?.round, round.id)
  assert.equal(live.dials.sun_height.original, -14)
  await key(48) // switch to daylight
  const first = await brightness()
  await step(119)
  const day = await brightness()
  console.log('Daylight at frames 1, 120', first, day)
  assert(day > night * 1.2)
  assert(Math.abs(first - day) < day * 0.1)
  await key(44) // strike
  const before = await step(9)
  const at = await step(1)
  const after = await step(8)
  const count = frame => Object.entries(frame.cues).filter(([name]) => name.startsWith('metal')).reduce((n, [, cue]) => n + cue[0], 0)
  assert.deepEqual([before, at, after].map(count), [0, 1, 1])
  assert.equal(at.values.since_hit, 0)
  assert.equal(after.values.health, 3)
  await key(49) // panel
  const write = async () => {
    for (let i = 0; i < 3; i++) await key(82) // Close, Ask, note
    await key(40)
  }
  await write()
  await step(2)
  // Kit.use_controls and drawing must leave the overlay's text field focused.
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'INPUT')
  await step(1, '1:44:0:0 14:65:0:0 2:44:0:0')
  await key(40) // answer
  const end = await step(22)
  assert.equal(end.values.health, 3)
  assert.equal(replies.length, 1)
  assert.equal(replies[0].note, 'A')
  assert.equal(replies[0].round, round.id)
  assert.equal(replies[0].values.hitstop_ms, 100)
  assert.equal(replies[0].values.sun_height, 40)
  assert.equal(replies[0].action, 'more')
  // A refusal returns the note. Reopen the panel and send again without retyping.
  await key(49)
  if (await page.evaluate(() => document.activeElement.tagName) !== 'INPUT') await write()
  await key(40)
  for (let i = 0; replies.length < 2 && i < 30; i++) await step(4)
  assert.equal(replies.length, 2)
  assert.equal(replies[1].note, 'A')
  assert.equal(replies[1].values.hitstop_ms, 100)
  console.log('Polled, switched, heard a single hit, typed and retried a refused answer.')
} finally { await browser.close() }
