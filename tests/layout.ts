import { expect } from "vitest"
import type { Page } from "playwright"

export async function checkLayout(page: Page) {
  const viewport = page.viewportSize()!
  try {
    await page.evaluate(() => document.fonts.ready)
    for (const width of [1280, 768, 390, 320]) {
      await page.setViewportSize({width, height: 850})
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    expect(await page.evaluate(() => Array.from(document.fonts).filter(f => f.status === "loaded").length)).toBeGreaterThanOrEqual(2)
  } finally {
    await page.setViewportSize(viewport)
  }
}
