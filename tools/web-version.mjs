// tools/web-version.mjs DIR: writes into DIR/index.html which build this is, so that a browser never puts a new page together with files of an older build from its
// cache. The page asks for host.js?v=…, and host.js hands the same on to all it loads itself. `v` stands for the content of every file named here.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const FILES = ['host.js', 'blood_types.js', 'game.wasm', 'game.threads.wasm', 'game.pack', 'webgl.js', 'wgsl.wasm', 'perf.js', 'perf-overlay.js']
/** What stands for the content of these files, those that are not there left out: "?v=" and twelve letters and digits. */
export const version = files => { const h = createHash('sha256'); for (const f of files) if (existsSync(f)) h.update(createHash('sha256').update(readFileSync(f)).digest()); return '?v=' + h.digest('hex').slice(0, 12) }
/** The page `html` that asks for the build `v`. A build made twice keeps one mark. */
export const stamp = (html, v) => { const out = html.replace(/'\.\/(host\.js|game\.wasm)(\?v=\w*)?'/g, (_, f) => `'./${f}${v}'`); if (!out.includes(`'./host.js${v}'`) || !out.includes(`'./game.wasm${v}'`)) throw Error('the page does not name ./host.js and ./game.wasm any more'); return out }
if (import.meta.main ?? process.argv[1]?.endsWith('web-version.mjs')) {
  const d = process.argv[2], f = join(d, 'index.html'), host = join(d, 'host.js')
  // A release reuses the development host without its relay. Even a saved local URL must work.
  const text = readFileSync(host, 'utf8'), ready = text.replace(/^const BLOOD_TYPES = (true|false)/m, 'const BLOOD_TYPES = ' + existsSync(join(d, 'blood_types.js')))
  if (ready !== text) writeFileSync(host, ready)
  writeFileSync(f, stamp(readFileSync(f, 'utf8'), version(FILES.map(n => join(d, n)))))
}
