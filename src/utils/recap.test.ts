import { describe, expect, it } from 'vitest'
import type { Achievement, Project } from '../types/profile.types'
import type { CpData } from '../types/cp.types'
import type { DevActivityData } from '../types/dev.types'
import {
  buildRecapLanguageBreakdown,
  buildRecapViewModel,
  computeRecapYAxis,
  filterAchievementsForPeriod,
  filterProblemsForPeriod,
  listRecapYears,
  resolveRecapPeriod,
} from './recap'

describe('resolveRecapPeriod', () => {
  const now = new Date('2027-01-01T12:00:00.000Z')

  it('resolves past-year to a rolling 365-day window', () => {
    expect(resolveRecapPeriod('past-year', now)).toEqual({
      slug: 'past-year',
      mode: 'past-year',
      startDate: '2026-01-02',
      endDate: '2027-01-01',
    })
  })

  it('resolves past years to the full calendar year', () => {
    expect(resolveRecapPeriod('2026', now)).toEqual({
      slug: '2026',
      mode: 'year',
      year: 2026,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    })
  })

  it('caps the current year at today and rejects invalid periods', () => {
    expect(resolveRecapPeriod('2027', now)).toMatchObject({
      startDate: '2027-01-01',
      endDate: '2027-01-01',
    })
    expect(resolveRecapPeriod('2028', now)).toBeNull()
    expect(resolveRecapPeriod('last-week', now)).toBeNull()
  })
})

describe('listRecapYears', () => {
  it('fills missing years from the earliest data year through the current year', () => {
    const devData = {
      platforms: {
        github: { overview: { heatmap: { '2024-12-31': { count: 1 } } } },
      },
    } as unknown as DevActivityData
    const achievements = [{ date: '2022' }] as unknown as Achievement[]

    expect(listRecapYears({ devData, achievements }, new Date('2027-01-01T00:00:00.000Z'))).toEqual([2022, 2023, 2024, 2025, 2026, 2027])
  })
})

describe('filterAchievementsForPeriod', () => {
  const now = new Date('2027-01-01T12:00:00.000Z')
  const items = [{ date: '2025' }, { date: '2026' }, { date: '2026-12-31' }, { date: '2024-06-01' }] as unknown as Achievement[]

  it('keeps only matching calendar years', () => {
    const period = resolveRecapPeriod('2026', now)!
    expect(filterAchievementsForPeriod(items, period).map((item) => item.date)).toEqual(['2026', '2026-12-31'])
  })

  it('keeps achievements within the rolling window', () => {
    const period = resolveRecapPeriod('past-year', now)!
    expect(filterAchievementsForPeriod(items, period).map((item) => item.date)).toEqual(['2026', '2026-12-31'])
  })
})

describe('buildRecapLanguageBreakdown', () => {
  it('keeps CP and development language distributions separate', () => {
    const devData = {
      platforms: {
        github: {
          languages: [
            { name: 'Python', bytes: 70, percentage: 70 },
            { name: 'JavaScript', bytes: 30, percentage: 30 },
          ],
        },
      },
    } as unknown as DevActivityData
    const cpData = {
      platforms: {
        tlx: { languages: { Cpp20: 800, Pascal: 200 } },
      },
    } as unknown as CpData

    const result = buildRecapLanguageBreakdown(devData, cpData)

    expect(result.cp[0]).toMatchObject({ name: 'C++', percentage: 80 })
    expect(result.cp.map((language) => language.name)).toEqual(['C++', 'Pascal'])
    expect(result.dev[0]).toMatchObject({ name: 'Python', percentage: 70 })
    expect(result.dev.map((language) => language.name)).toEqual(['Python', 'JavaScript'])
  })

  it('takes up to two top GitLab languages then fills from GitHub', () => {
    const devData = {
      platforms: {
        github: {
          languages: [
            { name: 'Python', bytes: 50, percentage: 50 },
            { name: 'TypeScript', bytes: 30, percentage: 30 },
            { name: 'Rust', bytes: 20, percentage: 20 },
            { name: 'C', bytes: 10, percentage: 10 },
          ],
        },
        gitlab: {
          stats: {
            languages: [
              { name: 'TypeScript', percentage: 60 },
              { name: 'Go', percentage: 40 },
              { name: 'Shell', percentage: 0 },
            ],
          },
        },
      },
    } as unknown as DevActivityData

    const result = buildRecapLanguageBreakdown(devData)

    expect(result.dev.map((language) => language.name)).toEqual(['TypeScript', 'Go', 'Python', 'Rust', 'C'])
  })

  it('fills the remaining slots from GitHub when GitLab only has one language', () => {
    const devData = {
      platforms: {
        github: {
          languages: [
            { name: 'C++', bytes: 60, percentage: 60 },
            { name: 'C', bytes: 40, percentage: 40 },
            { name: 'Python', bytes: 30, percentage: 30 },
            { name: 'Dart', bytes: 20, percentage: 20 },
            { name: 'Vue', bytes: 10, percentage: 10 },
          ],
        },
        gitlab: {
          stats: {
            languages: [
              { name: 'TypeScript', percentage: 100 },
              { name: 'Dockerfile', percentage: 0 },
            ],
          },
        },
      },
    } as unknown as DevActivityData

    const result = buildRecapLanguageBreakdown(devData)

    expect(result.dev.map((language) => language.name)).toEqual(['TypeScript', 'C++', 'C', 'Python', 'Dart'])
  })

  it('ignores a negligible second GitLab language so GitHub can fill the slots', () => {
    const devData = {
      platforms: {
        github: {
          languages: [
            { name: 'Vue', bytes: 50, percentage: 50 },
            { name: 'Python', bytes: 30, percentage: 30 },
            { name: 'Dart', bytes: 20, percentage: 20 },
            { name: 'JavaScript', bytes: 10, percentage: 10 },
          ],
        },
        gitlab: {
          stats: {
            languages: [
              { name: 'TypeScript', percentage: 99.9 },
              { name: 'Shell', percentage: 0.1 },
              { name: 'Dockerfile', percentage: 0 },
            ],
          },
        },
      },
    } as unknown as DevActivityData

    const result = buildRecapLanguageBreakdown(devData)

    expect(result.dev.map((language) => language.name)).toEqual(['TypeScript', 'Vue', 'Python', 'Dart', 'JavaScript'])
  })
})

describe('period-scoped dev languages', () => {
  const now = new Date('2027-01-01T12:00:00.000Z')
  const devData = {
    platforms: {
      github: {
        languages: [
          { name: 'C++', bytes: 80, percentage: 80 },
          { name: 'C', bytes: 20, percentage: 20 },
        ],
        languagesByYear: {
          '2026': [
            { name: 'Python', percentage: 70 },
            { name: 'Go', percentage: 30 },
          ],
        },
        languagesLastYear: [
          { name: 'Rust', percentage: 60 },
          { name: 'Go', percentage: 40 },
        ],
      },
      gitlab: {
        stats: {
          languages: [{ name: 'TypeScript', percentage: 100 }],
          languagesByYear: {
            '2026': [{ name: 'TypeScript', percentage: 100 }],
          },
          languagesLastYear: [{ name: 'TypeScript', percentage: 100 }],
        },
      },
    },
  } as unknown as DevActivityData

  it('uses year-specific dev languages for year recaps', () => {
    const period = resolveRecapPeriod('2026', now)!
    const model = buildRecapViewModel(period, { devData })

    expect(model.languageScopes.dev).toBe('period')
    expect(model.languages.dev.map((language) => language.name)).toEqual(['TypeScript', 'Python', 'Go'])
    expect(model.topLanguages.dev).toMatchObject({ name: 'TypeScript' })
  })

  it('uses rolling 365-day dev languages for past-year recaps', () => {
    const period = resolveRecapPeriod('past-year', now)!
    const model = buildRecapViewModel(period, { devData })

    expect(model.languageScopes.dev).toBe('period')
    expect(model.languages.dev.map((language) => language.name)).toEqual(['TypeScript', 'Rust', 'Go'])
    expect(model.sections.devLanguages).toBe(true)
  })

  it('falls back to all-time languages when period data is missing', () => {
    const allTimeOnly = {
      platforms: {
        github: {
          languages: [
            { name: 'C++', bytes: 80, percentage: 80 },
            { name: 'C', bytes: 20, percentage: 20 },
          ],
        },
      },
    } as unknown as DevActivityData
    const period = resolveRecapPeriod('2026', now)!
    const model = buildRecapViewModel(period, { devData: allTimeOnly })

    expect(model.languageScopes.dev).toBe('all-time')
    expect(model.languages.dev.map((language) => language.name)).toEqual(['C++', 'C'])
  })
})

describe('buildRecapViewModel', () => {
  it('aggregates period stats and heatmaps from dev and CP maps', () => {
    const now = new Date('2027-01-01T12:00:00.000Z')
    const period = resolveRecapPeriod('2026', now)!
    const devData = {
      platforms: {
        github: {
          overview: {
            heatmap: {
              '2026-01-01': { count: 2, level: 1 },
              '2026-01-03': { count: 1, level: 1 },
              '2025-12-31': { count: 9, level: 4 },
            },
          },
        },
        gitlab: {
          heatmap: {
            '2026-01-02': 4,
          },
        },
      },
    } as unknown as DevActivityData
    const cpData = {
      overview: {
        heatmap: {
          '2026-01-01': { tries: 3, ac: 2 },
          '2026-01-03': { tries: 1, ac: 1 },
        },
      },
    } as unknown as CpData
    const achievements = [{ date: '2026' }, { date: '2025' }] as unknown as Achievement[]

    const model = buildRecapViewModel(period, { devData, cpData, achievements })

    expect(model.summary).toMatchObject({
      devContributions: 7,
      cpTries: 4,
      cpAc: 3,
      activeDays: 3,
      longestStreak: 3,
      achievements: 1,
    })
    expect(model.heatmaps.activity.weeks).toHaveLength(53)
    expect(model.heatmaps.activity.total).toBe(11)
    expect(model.heatmaps.dev.total).toBe(7)
    expect(model.heatmaps.cp.total).toBe(4)
    expect(model.heatmaps.cp.activeDays).toBe(2)

    expect(model.monthly).toHaveLength(12)
    expect(model.monthly[0]).toEqual({ month: '2026-01', total: 11, dev: 7, cp: 4 })
    expect(model.highlights.busiestDay).toEqual({ date: '2026-01-01', count: 5 })
    expect(model.highlights.longestStreakRange).toEqual({
      start: '2026-01-01',
      end: '2026-01-03',
      length: 3,
    })
    expect(model.highlights.firstActiveDate).toBe('2026-01-01')
    expect(model.highlights.lastActiveDate).toBe('2026-01-03')
    expect(model.highlights.averagePerActiveDay).toBeNull()
    expect(model.sections).toMatchObject({
      monthly: false,
      cpBreakdown: false,
      cpComparison: false,
      cpLanguages: false,
      devLanguages: false,
      projects: false,
    })
  })

  it('builds period CP stats and shows sections above thresholds', () => {
    const now = new Date('2027-01-01T12:00:00.000Z')
    const period = resolveRecapPeriod('2026', now)!
    const devData = {
      platforms: {
        github: {
          overview: {
            heatmap: {
              '2026-01-05': 6,
              '2026-02-10': 6,
              '2026-03-15': 6,
            },
          },
          languages: [
            { name: 'C++', bytes: 80, percentage: 80 },
            { name: 'Go', bytes: 20, percentage: 20 },
          ],
        },
      },
    } as unknown as DevActivityData
    const cpData = {
      overview: {
        heatmap: {
          '2026-01-05': { tries: 20, ac: 15 },
        },
      },
    } as unknown as CpData
    const problems = Array.from({ length: 12 }, (_, index) => ({
      platform: index < 8 ? 'tlx' : 'codeforces',
      category: index < 10 ? 'GEMASTIK 2026' : 'TOKI',
      language: index < 10 ? 'Cpp20' : 'Python',
      solvedAt: index % 2 === 0 ? '2026-01-05T10:00:00.000Z' : '2026-01-06T10:00:00.000Z',
    }))
    const projects = [
      { title: { en: 'A', id: 'A' }, description: { en: 'A', id: 'A' }, year: 2026 },
      { title: { en: 'B', id: 'B' }, description: { en: 'B', id: 'B' }, year: 2025 },
    ]

    const model = buildRecapViewModel(period, {
      devData,
      cpData,
      problems: { problems },
      projects: projects as unknown as Project[],
    })

    expect(model.cp.solved).toBe(12)
    expect(model.cp.accepted).toBe(12)
    expect(model.summary.cpAc).toBe(12)
    expect(model.cp.tries).toBe(26)
    expect(model.cp.acceptanceRate).toBe(46)
    expect(model.cp.platforms).toEqual([
      { name: 'TLX', count: 8, percentage: 66.7 },
      { name: 'Codeforces', count: 4, percentage: 33.3 },
    ])
    expect(model.topLanguages.cp).toMatchObject({ name: 'C++', percentage: 83.3 })
    expect(model.languageScopes.cp).toBe('period')
    expect(model.summary.projects).toBe(1)
    expect(model.sections).toMatchObject({
      monthly: true,
      cpBreakdown: true,
      cpComparison: false,
      cpLanguages: true,
      devLanguages: true,
      projects: true,
    })
  })

  it('compares solved problems with the previous period', () => {
    const now = new Date('2027-01-01T12:00:00.000Z')
    const period = resolveRecapPeriod('2026', now)!
    const problems = [
      ...Array.from({ length: 10 }, (_, index) => ({
        solvedAt: `2026-03-${String(index + 1).padStart(2, '0')}T10:00:00.000Z`,
      })),
      ...Array.from({ length: 5 }, (_, index) => ({
        solvedAt: `2025-03-${String(index + 1).padStart(2, '0')}T10:00:00.000Z`,
      })),
    ]

    const model = buildRecapViewModel(period, { problems: { problems } })

    expect(model.comparison.cpSolved).toEqual({
      current: 10,
      previous: 5,
      delta: 5,
      percentChange: 100,
    })
    expect(model.sections.cpComparison).toBe(true)
  })
})

describe('filterProblemsForPeriod', () => {
  const now = new Date('2027-01-01T12:00:00.000Z')

  it('keeps only problems solved inside the period', () => {
    const period = resolveRecapPeriod('2026', now)!
    const problems = [
      { id: 'a', solvedAt: '2025-12-31T23:59:59.000Z' },
      { id: 'b', solvedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'c', solvedAt: '2026-12-31T10:00:00.000Z' },
      { id: 'd', solvedAt: '2027-01-01T00:00:00.000Z' },
      { id: 'e' },
    ]

    expect(filterProblemsForPeriod(problems, period).map((problem) => problem.id)).toEqual(['b', 'c'])
  })
})

describe('computeRecapYAxis', () => {
  it('produces clean integer ticks covering the max value', () => {
    expect(computeRecapYAxis(0)).toEqual({ max: 4, ticks: [4, 3, 2, 1, 0] })
    expect(computeRecapYAxis(7)).toEqual({ max: 8, ticks: [8, 6, 4, 2, 0] })
    expect(computeRecapYAxis(10)).toEqual({ max: 20, ticks: [20, 15, 10, 5, 0] })
    expect(computeRecapYAxis(88)).toEqual({ max: 100, ticks: [100, 75, 50, 25, 0] })
    expect(computeRecapYAxis(135)).toEqual({ max: 200, ticks: [200, 150, 100, 50, 0] })
  })
})
