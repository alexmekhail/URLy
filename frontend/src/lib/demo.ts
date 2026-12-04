import type { CountBreakdown, UrlRecord, UrlStats } from '@/types'

const DAY_MS = 86_400_000
const FIXTURES = [
  { alias: 'field-notes', age: 116, expires: null, active: true, volume: 28 },
  { alias: 'studio-launch', age: 43, expires: null, active: true, volume: 13 },
  { alias: 'workshop-kit', age: 22, expires: -3, active: true, volume: 7 },
  { alias: 'spring-lookbook', age: 68, expires: null, active: false, volume: 4 },
  { alias: 'reading-list', age: 5, expires: 25, active: true, volume: 2 },
  { alias: 'trail-guide', age: 1, expires: null, active: true, volume: 0 },
]

const AUDIENCES = [
  ['Direct', 'United States', 'Desktop', 'Chrome'],
  ['newsletter.example', 'Canada', 'Mobile', 'Safari'],
  ['Direct', 'United Kingdom', 'Mobile', 'Chrome'],
  ['community.example', 'Germany', 'Desktop', 'Firefox'],
  ['search.example', 'United States', 'Mobile', 'Safari'],
  ['newsletter.example', 'Australia', 'Tablet', 'Safari'],
  ['search.example', 'United Kingdom', 'Desktop', 'Edge'],
] as const

export function makeDemoLink(alias: string, now: Date): UrlRecord {
  return {
    urlId: alias,
    userId: 0,
    originalUrl: `https://example.com/${alias}`,
    shortenedUrl: `https://urly.example/${alias}`,
    createdAt: now.toISOString(),
    expiresAt: null,
    isActive: true,
    clickCount: 0,
  }
}

function dailyVolume(index: number, age: number) {
  const fixture = FIXTURES[index]
  if (age > fixture.age || (fixture.expires !== null && age <= -fixture.expires)
    || (!fixture.active && age < 12) || fixture.volume === 0) return 0

  const variation = (age * 17 + index * 11) % 9
  return fixture.volume + variation + (index === 1 && age >= 2 && age <= 6 ? 64 : 0)
}

export function makeDemoLinks(now: Date): UrlRecord[] {
  return FIXTURES.map((fixture, index) => {
    let clickCount = 0
    for (let age = 0; age <= fixture.age; age++) clickCount += dailyVolume(index, age)
    return {
      ...makeDemoLink(fixture.alias, new Date(now.getTime() - fixture.age * DAY_MS)),
      expiresAt: fixture.expires === null ? null : new Date(now.getTime() + fixture.expires * DAY_MS).toISOString(),
      isActive: fixture.active,
      clickCount,
    }
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function getDemoStats(link: UrlRecord, now: Date, days: number): UrlStats {
  const index = FIXTURES.findIndex((fixture) => fixture.alias === link.urlId)
  const groups = Array.from({ length: 4 }, () => new Map<string, number>())
  let totalClicks = 0
  const clicksPerDay = Array.from({ length: days }, (_, offset) => {
    const age = days - 1 - offset
    const date = new Date(now.getTime() - age * DAY_MS).toISOString().slice(0, 10)
    const count = index === -1 ? 0 : dailyVolume(index, age)
    totalClicks += count
    for (let click = 0; click < count; click++) {
      const audience = AUDIENCES[(age + index * 3 + click * 5) % AUDIENCES.length]
      audience.forEach((key, group) => {
        groups[group].set(key, (groups[group].get(key) ?? 0) + 1)
      })
    }
    return { date, count }
  })
  const breakdowns = groups.map((group): CountBreakdown[] =>
    Array.from(group, ([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
  )
  const [topReferrers, countries, devices, browsers] = breakdowns
  return { slug: link.urlId, totalClicks, clicksPerDay, topReferrers, countries, devices, browsers }
}
