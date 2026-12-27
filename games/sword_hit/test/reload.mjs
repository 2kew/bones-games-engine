// After sh tools/build-web.sh sword_hit, run node games/sword_hit/test/reload.mjs.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { launch } from '../../../tools/browser.mjs'

const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 480 } })
  const origin = 'http://127.0.0.1:4747'
  const build = { version: 1, id: 'new', restart: true, parts: [{ id: 'cut', name: 'Cut', dials: ['future_ms'] }],
    takes: [{ id: 'fast', name: 'Fast', set: { future_ms: 67 } }, { id: 'slow', name: 'Slow', set: { future_ms: 300 } }] }
  page.on('pageerror', error => console.error(error.message))
  let loads = 0, polls = 0, offer = false, live, answer
  await page.route('**/*', route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname
    if (url.origin !== origin) return route.abort()
    if (path.startsWith('/takes/')) {
      const headers = { 'Takes-Relay': 'sword_hit' }
      if (path === '/takes/round') {
        polls++
        return route.fulfill(offer ? { headers, json: build } : { headers, status: 204 })
      }
      if (path === '/takes/live') live = request.postDataJSON()
      if (path === '/takes/reply') answer = request.postDataJSON()
      return route.fulfill({ headers, json: { seq: 1 } })
    }
    if (path === '/') loads++
    return route.fulfill({ path: join('build/web/sword_hit', path === '/' ? 'index.html' : path) })
  })
  const wait = async (ready, why) => {
    for (let i = 0; i < 300; ++i) {
      if (ready()) return
      await page.waitForTimeout(100)
    }
    throw Error(why + JSON.stringify({ polls, loads, round: live?.round, error: live?.error }))
  }
  await page.goto(origin + '/?BONES_HEADLESS=1&BONES_WORKER=0&BONES_WHOLE=1&BONES_BLOOD_TYPES=1&BONES_FEEL=volume%3D0')
  await wait(() => polls >= 2 && live?.game === 'sword_hit', 'Game did not publish its mix')
  const press = async key => {
    const frame = await page.evaluate(() => window.bones.frames)
    await page.keyboard.press(key)
    await page.waitForFunction(n => window.bones?.frames > n + 1 ||
      performance.getEntriesByType('navigation')[0].type === 'reload', frame)
  }
  await press('Backslash')
  await press('a')
  await press('Escape')
  offer = true
  await wait(() => live?.needs_restart === 'new', 'Game did not see the waiting build')
  await press('BracketRight')
  assert.equal(loads, 1, 'Reloaded with a draft')
  await press('Backslash')
  await press('Enter')
  await wait(() => loads > 1 || answer, 'Could not send the draft')
  assert.equal(loads, 1, 'Reloaded with a draft')
  assert.equal(answer.note, 'a')
  await page.keyboard.press('BracketRight')
  await wait(() => loads > 1, 'Did not reload after sending')
  console.log('Sword Hit kept the draft, sent it and reloaded on the next press')
} finally {
  await browser.close()
}
