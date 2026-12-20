// WCAG AA text-contrast check for the landing page (CI guard for #553).
// Runs axe-core's `color-contrast` rule — 4.5:1 for normal text, 3:1 for large
// text (>= 24px, or >= 18.66px bold) — against a running site and exits 1 on
// any violation.
//
//   BASE_URL=http://localhost:3000 node scripts/check-contrast.mjs
//
// Reduced motion is emulated so scroll reveals and the boot overlay are skipped
// and every text node is measured at its final, fully opaque colour.
import { createRequire } from 'node:module'
import { chromium } from 'playwright'

const require = createRequire(import.meta.url)
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000'
const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]

const browser = await chromium.launch()
let failures = 0
try {
  for (const viewport of VIEWPORTS) {
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' })
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' })
    await page.addScriptTag({ path: require.resolve('axe-core') })
    const { violations } = await page.evaluate(() =>
      axe.run(document, { runOnly: ['color-contrast'] }),
    )
    for (const v of violations) {
      for (const node of v.nodes) {
        failures++
        const detail = node.any[0]?.message ?? v.help
        console.error(`[${viewport.width}px] ${node.target.join(' ')}\n  ${detail}`)
      }
    }
    await page.close()
  }
} finally {
  await browser.close()
}

if (failures) {
  console.error(`\n${failures} text node(s) below WCAG AA contrast on ${BASE_URL}/`)
  process.exit(1)
}
console.log(`Contrast OK: no WCAG AA text-contrast violations on ${BASE_URL}/`)
