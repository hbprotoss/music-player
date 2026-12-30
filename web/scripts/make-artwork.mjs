// 把 web/index.html 里的 8 张矢量专辑封面（<symbol id="art-*">）渲染成 512×512 PNG，
// 供 Media Session 锁屏 / 通知栏封面使用（需要位图 URL）。
//
// 用法：node web/scripts/make-artwork.mjs
// 需要本机有 Chrome / Edge（可用环境变量 CHROME_PATH 指定）。
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const OUT_DIR = join(ROOT, 'src', 'assets', 'artwork')
const SIZE = 512

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean)
const chrome = CANDIDATES.find((p) => existsSync(p))
if (!chrome) {
  console.error('未找到 Chrome / Edge，可用 CHROME_PATH 环境变量指定')
  process.exit(1)
}

const html = readFileSync(join(ROOT, 'index.html'), 'utf8')
const symbols = [...html.matchAll(/<symbol id="art-(\w+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g)]
if (symbols.length !== 8) {
  console.error(`预期 8 张封面，实际解析到 ${symbols.length} 张`)
  process.exit(1)
}

const work = mkdtempSync(join(tmpdir(), 'shiyin-art-'))
mkdirSync(OUT_DIR, { recursive: true })

try {
  for (const [, id, viewBox, content] of symbols) {
    const page = join(work, `${id}.html`)
    writeFileSync(
      page,
      `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#000}svg{display:block}</style></head><body><svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${SIZE}" height="${SIZE}">${content}</svg></body></html>`,
    )
    const out = join(OUT_DIR, `${id}.png`)
    const res = spawnSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--no-first-run',
        '--disable-extensions',
        '--disable-background-networking',
        `--user-data-dir=${join(work, 'profile')}`,
        `--window-size=${SIZE},${SIZE}`,
        `--screenshot=${out}`,
        pathToFileURL(page).href,
      ],
      { stdio: 'ignore', timeout: 60_000 },
    )
    if (res.status !== 0 || !existsSync(out)) {
      console.error(`渲染 ${id} 失败（exit ${res.status}）`)
      process.exit(1)
    }
    console.log(`${id}.png`)
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
