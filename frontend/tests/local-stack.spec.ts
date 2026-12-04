import { expect, test } from '@playwright/test'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

test('real shortening and admin access stay isolated from demo edits', async ({ browser, page, request }) => {
  const api = process.env.URLY_TEST_API_ORIGIN
  test.skip(!api, 'Requires a disposable local URLy API')
  if (!api || new URL(api).hostname !== 'localhost') throw new Error('Use a disposable API on localhost')
  const alias = `portfolio-${randomUUID().slice(0, 8)}`
  await page.setViewportSize({ width: 1440, height: 1000 })
  const capture = async (name: string, target = page) => {
    if (!process.env.URLY_CAPTURE_SCREENSHOTS) return
    await target.screenshot({
      path: path.resolve('../docs/screenshots', `${name}.png`),
      fullPage: name !== 'demo-mobile',
      animations: 'disabled',
    })
  }
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Shorten a link' })).toBeVisible()
  await capture('homepage-dark')
  await page.getByRole('button', { name: 'Switch to light mode' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await capture('homepage-light')
  await page.getByLabel('Destination URL').fill('https://example.com/portfolio')
  await page.getByLabel('Custom alias').fill(alias)
  await page.getByLabel('Expires').selectOption('7d')
  await page.getByRole('button', { name: 'Shorten', exact: true }).click()
  const result = page.getByRole('region', { name: 'Your short link' })
  await expect(result).toBeVisible()
  await capture('shortened-link')
  await result.getByRole('button', { name: 'QR code' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await capture('qr-download')
  await page.keyboard.press('Escape')

  const redirect = await request.get(`${api}/${alias}`, { maxRedirects: 0 })
  expect(redirect.status()).toBe(302)
  expect(redirect.headers().location).toBe('https://example.com/portfolio')
  expect((await request.get(`${api}/api/urls`)).status()).toBe(401)
  expect((await request.get(`${api}/api/urls/${alias}/stats`)).status()).toBe(401)
  expect((await request.delete(`${api}/api/urls/${alias}`)).status()).toBe(401)
  const headers = { 'X-Api-Key': 'changeme-for-local-dev' }
  const stats = () => request.get(`${api}/api/urls/${alias}/stats`, { headers })
  await expect.poll(async () => (await (await stats()).json()).totalClicks).toBe(1)
  const before = await (await stats()).json()

  await page.getByRole('button', { name: 'Switch to dark mode' }).click()
  await page.getByRole('link', { name: 'Explore Demo' }).click()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(7)
  await capture('analytics-demo')
  await page.getByRole('link', { name: 'View stats for studio-launch' }).click()
  await expect(page.getByRole('heading', { name: 'Browsers' })).toBeVisible()
  await capture('demo-link-analytics')
  if (process.env.URLY_CAPTURE_SCREENSHOTS) {
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    try {
      await mobile.goto(page.url())
      await expect(mobile.getByRole('heading', { name: 'Browsers' })).toBeAttached()
      await capture('demo-mobile', mobile)
    } finally {
      await mobile.close()
    }
  }
  await page.getByRole('link', { name: 'Back to demo dashboard' }).click()
  await page.getByLabel('New fictional alias').fill(alias)
  await page.getByRole('button', { name: 'Create link' }).click()
  await page.getByRole('button', { name: `Deactivate ${alias}` }).click()
  expect(await (await stats()).json()).toEqual(before)
  const liveLink = await request.get(`${api}/api/urls/${alias}`)
  expect((await liveLink.json()).isActive).toBe(true)
  expect((await request.get(`${api}/api/urls/studio-launch`)).status()).toBe(404)
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
  await page.getByLabel('Admin API key').fill(headers['X-Api-Key'])
  await expect(page.getByRole('link', { name: `View stats for ${alias}` })).toBeVisible()
})
