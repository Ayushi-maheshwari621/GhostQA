import { expect, it } from "vitest"
import { chromium } from "playwright"
import { pathToFileURL } from "node:url"
import { resolve } from "node:path"

import { checkLayout } from "./layout"

it("replays all four local recordings with keyboard controls and offline evidence", async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const errors: string[] = []
    page.on("pageerror", err => errors.push(err.message))
    await page.route(/^https?:/, route => {
      errors.push(route.request().url())
      return route.abort()
    })
    await page.goto(pathToFileURL(resolve("docs/index.html")).href)
    await page.keyboard.press("Tab")
    expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).toBe("solid")
    for (const [shop, mode, executed, passed, failed, findings] of [
      ["buggy","Default",5,3,2,2], ["buggy","All",8,5,3,2],
      ["clean","Default",5,5,0,0], ["clean","All",8,8,0,0]
    ] as const) {
      await page.locator('[data-shop="'+shop+'"]').press("Enter")
      await page.locator('[data-mode="'+mode+'"]').press("Space")
      expect(await page.locator("#metrics strong").allTextContents()).toEqual([executed+" / 8",String(passed),String(failed),String(findings)])
      expect(await page.locator("#checklist tr").count()).toBe(8)
      expect(await page.locator("#findings details").count()).toBe(findings)
      for (const img of await page.locator("#findings img").all()) await img.evaluate(el => (el as HTMLImageElement).decode())
      await checkLayout(page)
    }
    await page.locator("#findings button").click()
    expect(await page.locator('[data-shop="buggy"]:focus').count()).toBe(1)
    await page.locator("video").evaluate(async el => {
      const video = el as HTMLVideoElement
      video.muted = true
      await video.play()
    })
    await page.waitForFunction(() => document.querySelector("video")!.currentTime > 0)
    expect(errors).toEqual([])
  } finally { await browser.close() }
}, 30000)
