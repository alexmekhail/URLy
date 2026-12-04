import { expect, test } from '@playwright/test'
import { getDemoStats, makeDemoLinks } from '../src/lib/demo'

test('synthetic click totals reconcile for every date range and breakdown', () => {
  const date = new Date('2026-01-02T12:00:00Z')
  const links = makeDemoLinks(date)
  expect(links).toEqual(makeDemoLinks(date))
  expect(links.some((link) => !link.isActive)).toBe(true)
  expect(links.some((link) => link.expiresAt && new Date(link.expiresAt) < date)).toBe(true)
  for (const link of links) {
    expect(new URL(link.shortenedUrl).hostname).toBe('urly.example')
    expect(new URL(link.originalUrl).hostname).toBe('example.com')
    expect(getDemoStats(link, date, 117).totalClicks).toBe(link.clickCount)
    for (const days of [7, 30, 90]) {
      const stats = getDemoStats(link, date, days)
      expect(stats.clicksPerDay).toHaveLength(days)
      expect(stats.clicksPerDay.at(-1)?.date).toBe('2026-01-02')
      for (const items of [stats.clicksPerDay, stats.topReferrers, stats.countries, stats.devices, stats.browsers]) {
        expect(items.reduce((sum, item) => sum + item.count, 0)).toBe(stats.totalClicks)
      }
    }
  }
  const launch = links.find((link) => link.urlId === 'studio-launch')!
  expect(getDemoStats(launch, date, 7).totalClicks).toBeGreaterThan(350)
})

test('anonymous demo edits, analytics, copy and QR stay in the browser', async ({ context, page }) => {
  const unexpectedRequests: string[] = []
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://localhost:3187' || url.pathname.startsWith('/api/')
      || route.request().headers()['x-api-key'] || !['GET', 'HEAD'].includes(route.request().method())) {
      unexpectedRequests.push(url.href)
      await route.abort()
      return
    }
    await route.continue()
  })
  await page.getByRole('link', { name: 'Explore Demo' }).click()
  await expect(page.getByText('Demo mode · All links and analytics are fictional.')).toBeVisible()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(7)
  await page.getByRole('searchbox').fill('missing')
  await expect(page.getByText('No fictional links match your search.')).toBeVisible()
  await page.getByLabel('New fictional alias').fill('field-notes')
  await page.getByRole('button', { name: 'Create link' }).click()
  await expect(page.locator('#demo-alias-error')).toContainText('already in this demo')
  await page.getByLabel('New fictional alias').fill('portfolio-test')
  await page.getByRole('button', { name: 'Create link' }).click()
  const row = page.getByRole('row').filter({ hasText: '/portfolio-test' })
  await expect(row).toContainText('Active')
  await row.getByRole('button', { name: 'Copy link for portfolio-test' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://urly.example/portfolio-test')
  await row.getByRole('button', { name: 'Deactivate portfolio-test' }).click()
  await expect(row).toContainText('Inactive')
  await row.getByRole('link').click()
  await expect(page.getByText('No browser data yet')).toBeVisible()
  await page.getByRole('link', { name: 'Back to demo dashboard' }).click()
  await expect(row).toContainText('Inactive')
  await page.getByRole('button', { name: 'Show QR code for field-notes' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('https://urly.example/field-notes')
  for (const extension of ['PNG', 'SVG']) {
    const download = page.waitForEvent('download')
    await dialog.getByRole('button', { name: `Download ${extension}` }).click()
    expect((await download).suggestedFilename()).toMatch(new RegExp(`\\.${extension.toLowerCase()}$`))
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByRole('link', { name: 'View stats for studio-launch' }).click()
  await expect(page.getByRole('img', { name: 'Clicks per day for studio-launch' })).toBeVisible()
  for (const title of ['Top Referrers', 'Countries', 'Devices', 'Browsers']) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Last 7 days' }).click()
  await expect(page.getByText('Total clicks (last 7 days)')).toBeVisible()
  await page.getByRole('button', { name: 'Reset demo' }).click()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(7)
  await expect(row).toHaveCount(0)
  await page.goto('/dashboard/demo?link=portfolio-test')
  await expect(page.getByRole('alert').filter({ hasText: 'fictional link' })).toContainText('unavailable')
  await page.getByRole('link', { name: /Exit demo/ }).click()
  await expect(page.getByRole('heading', { name: 'Shorten a link' })).toBeVisible()
  expect(unexpectedRequests).toEqual([])
  expect(pageErrors).toEqual([])
})

test('theme persists and the mobile demo stays within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch to light mode' }).click()
  await page.getByRole('link', { name: 'Explore Demo' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.getByRole('searchbox')).toBeVisible()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.getByRole('searchbox')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('link', { name: 'View stats for studio-launch' }).click()
  await expect(page.getByRole('heading', { name: 'Browsers' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
