import type { Achievement, Project } from '../types/profile.types'
import type { CpData } from '../types/cp.types'
import type { DevActivityData, DevPlatformProfile } from '../types/dev.types'
import { cleanLanguage } from './cp/formatting'
import { buildMonths, getHeatmapLevel, mergeActivityHeatmaps, toWeeks, type HeatmapDay, type HeatmapMap } from './heatmap'

export interface RecapPeriod {
  slug: string
  mode: 'past-year' | 'year'
  year?: number
  startDate: string
  endDate: string
}

export interface RecapHeatmap {
  weeks: HeatmapDay[][]
  months: Array<{ name: string; percent: number }>
  activeDays: number
  total: number
}

export interface RecapLanguageStat {
  name: string
  percentage: number
}

export interface RecapSummary {
  devContributions: number
  cpTries: number
  cpAc: number
  activeDays: number
  longestStreak: number
  achievements: number
  projects: number
}

export interface RecapMonthlyActivity {
  month: string
  total: number
  dev: number
  cp: number
}

export interface RecapHighlights {
  busiestDay: { date: string; count: number } | null
  averagePerActiveDay: number | null
  longestStreakRange: { start: string; end: string; length: number } | null
  firstActiveDate: string | null
  lastActiveDate: string | null
}

export interface RecapProblem {
  id?: string | number
  platform?: string
  title?: string
  category?: string
  language?: string
  difficulty?: string | number
  url?: string
  solvedAt?: string
}

export interface CpProblemsData {
  problems?: RecapProblem[]
}

export interface RecapCpStats {
  solved: number
  tries: number
  accepted: number
  acceptanceRate: number | null
  platforms: Array<{ name: string; count: number; percentage: number }>
  languages: RecapLanguageStat[]
}

export interface RecapComparison {
  current: number
  previous: number
  delta: number
  percentChange: number | null
}

export type LanguageScope = 'period' | 'all-time'

export interface RecapSections {
  monthly: boolean
  cpBreakdown: boolean
  cpComparison: boolean
  cpLanguages: boolean
  devLanguages: boolean
  projects: boolean
}

export interface RecapViewModel {
  period: RecapPeriod
  summary: RecapSummary
  topLanguages: {
    cp: RecapLanguageStat | null
    dev: RecapLanguageStat | null
  }
  languages: {
    cp: RecapLanguageStat[]
    dev: RecapLanguageStat[]
  }
  languageScopes: {
    cp: LanguageScope
    dev: LanguageScope
  }
  heatmaps: {
    activity: RecapHeatmap
    cp: RecapHeatmap
    dev: RecapHeatmap
  }
  monthly: RecapMonthlyActivity[]
  highlights: RecapHighlights
  cp: RecapCpStats
  comparison: {
    cpSolved: RecapComparison
  }
  projects: Project[]
  sections: RecapSections
}

export interface RecapDataSources {
  devData?: DevActivityData | null
  cpData?: CpData | null
  problems?: CpProblemsData | null
  achievements?: Achievement[] | null
  projects?: Project[] | null
}

export const RECAP_THRESHOLDS = {
  monthlyTotal: 10,
  monthlyActiveMonths: 2,
  cpSolved: 10,
  cpLanguageSolved: 10,
  cpAcceptanceTries: 10,
  cpComparisonMinPrevious: 5,
  topLanguageMinSolved: 5,
  busiestDayCount: 3,
  averageActiveDays: 10,
  longestStreakLength: 3,
  languageSecondShare: 2,
  projectCount: 1,
} as const

const padNumber = (value: number): string => String(value).padStart(2, '0')

const toUtcDateKey = (date: Date): string => `${date.getUTCFullYear()}-${padNumber(date.getUTCMonth() + 1)}-${padNumber(date.getUTCDate())}`

const addUtcDays = (date: Date, amount: number): Date => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + amount))

const parseDateKey = (date: string): Date => new Date(`${date}T00:00:00.000Z`)

const eachDateKey = (startDate: string, endDate: string): string[] => {
  const dates: string[] = []
  const end = parseDateKey(endDate)

  for (let current = parseDateKey(startDate); current <= end; current = addUtcDays(current, 1)) {
    dates.push(toUtcDateKey(current))
  }

  return dates
}

const asHeatmapMap = (value: unknown): HeatmapMap => (value && typeof value === 'object' ? (value as HeatmapMap) : {})

const getGithubHeatmapMap = (devData?: DevActivityData | null): HeatmapMap => {
  const github = devData?.platforms?.github || devData?.github
  const platformMap = github?.overview?.heatmap || github?.heatmap
  if (platformMap && Object.keys(platformMap).length > 0) return asHeatmapMap(platformMap)
  return asHeatmapMap(devData?.overview?.heatmap)
}

const getGitlabHeatmapMap = (devData?: DevActivityData | null): HeatmapMap => {
  const gitlab = devData?.platforms?.gitlab || devData?.gitlab
  const platformMap = gitlab?.heatmap || gitlab?.stats?.heatmap || gitlab?.overview?.heatmap
  return asHeatmapMap(platformMap)
}

const getCpHeatmapMap = (cpData?: CpData | null): HeatmapMap => asHeatmapMap(cpData?.overview?.heatmap)

export const resolveRecapPeriod = (slug: string, now: Date = new Date()): RecapPeriod | null => {
  const value = slug.trim()
  const todayKey = toUtcDateKey(now)
  const currentYear = now.getUTCFullYear()

  if (value === 'past-year') {
    const end = parseDateKey(todayKey)
    const start = addUtcDays(end, -364)
    return {
      slug: value,
      mode: 'past-year',
      startDate: toUtcDateKey(start),
      endDate: todayKey,
    }
  }

  const yearMatch = /^(\d{4})$/.exec(value)
  if (!yearMatch) return null

  const year = Number(yearMatch[1])
  if (year < 2000 || year > currentYear) return null

  const startDate = `${year}-01-01`
  const endDate = year === currentYear ? todayKey : `${year}-12-31`
  if (endDate < startDate) return null

  return { slug: value, mode: 'year', year, startDate, endDate }
}

export const listRecapYears = (sources: RecapDataSources = {}, now: Date = new Date()): number[] => {
  const currentYear = now.getUTCFullYear()
  const years = new Set<number>()

  const addYear = (year: number) => {
    if (Number.isInteger(year) && year >= 2000 && year <= currentYear) years.add(year)
  }

  const addHeatmapYears = (map: HeatmapMap) => {
    Object.keys(map).forEach((date) => addYear(Number(date.slice(0, 4))))
  }

  addHeatmapYears(getGithubHeatmapMap(sources.devData))
  addHeatmapYears(getGitlabHeatmapMap(sources.devData))
  addHeatmapYears(getCpHeatmapMap(sources.cpData))
  ;(sources.achievements || []).forEach((item) => {
    const match = /\b(\d{4})\b/.exec(item.date)
    if (match) addYear(Number(match[1]))
  })
  ;(sources.projects || []).forEach((item) => addYear(Number(item.year)))
  addYear(currentYear)

  if (years.size === 0) return [currentYear]

  const minYear = Math.min(...years)
  const result: number[] = []
  for (let year = minYear; year <= currentYear; year += 1) result.push(year)
  return result
}

const matchesPeriodDate = (dateValue: string, period: RecapPeriod): boolean => {
  const trimmed = dateValue.trim()
  if (!trimmed) return false

  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const key = trimmed.slice(0, 10)
    return key >= period.startDate && key <= period.endDate
  }

  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    const startMonth = period.startDate.slice(0, 7)
    const endMonth = period.endDate.slice(0, 7)
    return trimmed >= startMonth && trimmed <= endMonth
  }

  const yearMatch = /\b(\d{4})\b/.exec(trimmed)
  if (!yearMatch) return false

  const year = Number(yearMatch[1])
  const startYear = Number(period.startDate.slice(0, 4))
  const endYear = Number(period.endDate.slice(0, 4))
  return year >= startYear && year <= endYear
}

export const filterAchievementsForPeriod = (items: Achievement[] = [], period: RecapPeriod): Achievement[] =>
  items.filter((item) => matchesPeriodDate(item.date, period))

export const filterProjectsForPeriod = (items: Project[] = [], period: RecapPeriod): Project[] => {
  const startYear = Number(period.startDate.slice(0, 4))
  const endYear = Number(period.endDate.slice(0, 4))
  return items.filter((item) => item.year >= startYear && item.year <= endYear)
}

type RangeHeatmap = {
  heatmap: RecapHeatmap
  days: HeatmapDay[]
}

const buildRangeHeatmap = (map: ReturnType<typeof mergeActivityHeatmaps>, startDate: string, endDate: string): RangeHeatmap => {
  const days = eachDateKey(startDate, endDate).map((date) => {
    const entry = map[date]
    const count = Number(entry?.count || 0)
    const day: HeatmapDay = {
      date,
      count,
      level: getHeatmapLevel(count),
    }

    if (entry?.github && entry.github > 0) day.github = entry.github
    if (entry?.gitlab && entry.gitlab > 0) day.gitlab = entry.gitlab
    if (entry?.ac && entry.ac > 0) day.ac = entry.ac
    if (entry?.tries && entry.tries > 0) day.tries = entry.tries

    return day
  })

  const weeks = toWeeks(days)

  return {
    heatmap: {
      weeks,
      months: buildMonths(weeks),
      activeDays: days.filter((day) => day.count > 0 || (day.ac ?? 0) > 0).length,
      total: days.reduce((sum, day) => sum + day.count, 0),
    },
    days,
  }
}

const calculateLongestStreak = (days: HeatmapDay[]): number => {
  let longest = 0
  let current = 0

  days.forEach((day) => {
    const active = day.count > 0 || (day.ac ?? 0) > 0
    if (active) {
      current += 1
      if (current > longest) longest = current
    } else {
      current = 0
    }
  })

  return longest
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const normalizeLanguageName = (raw?: string): string => {
  if (!raw) return ''
  const cleaned = cleanLanguage(raw)
  if (/^c\+\+/i.test(cleaned) || /^cpp$/i.test(cleaned)) return 'C++'
  return cleaned.trim()
}

const addLanguageCount = (counts: Record<string, number>, rawName: string | undefined, count: number) => {
  const name = normalizeLanguageName(rawName)
  if (!name || !Number.isFinite(count) || count <= 0) return
  counts[name] = (counts[name] || 0) + count
}

const collectCpLanguageCounts = (cpData?: CpData | null): Record<string, number> => {
  const counts: Record<string, number> = {}

  Object.values(cpData?.platforms || {}).forEach((platform) => {
    if (!platform) return

    const languages = platform.languages as unknown
    if (isRecord(languages)) {
      Object.entries(languages).forEach(([name, value]) => addLanguageCount(counts, name, Number(value)))
    } else if (Array.isArray(languages)) {
      languages.forEach((item) => {
        if (!isRecord(item) || typeof item.name !== 'string') return
        addLanguageCount(counts, item.name, Number(item.count ?? item.percentage ?? 0))
      })
    }

    if (Array.isArray(platform.recentSolved)) {
      platform.recentSolved.forEach((item) => {
        if (item?.language) addLanguageCount(counts, item.language, 1)
      })
    }
  })

  if (Object.keys(counts).length === 0 && cpData?.overview?.topLanguage?.name) {
    addLanguageCount(counts, cpData.overview.topLanguage.name, Number(cpData.overview.topLanguage.count) || 1)
  }

  return counts
}

const distributionFromLanguageItems = (items: unknown): Record<string, number> | null => {
  if (!Array.isArray(items)) return null

  const counts: Record<string, number> = {}
  let total = 0

  items.forEach((item) => {
    if (!isRecord(item) || typeof item.name !== 'string') return
    const weight = Number(item.bytes ?? item.percentage ?? 0)
    if (!Number.isFinite(weight) || weight <= 0) return
    const name = normalizeLanguageName(item.name)
    if (!name) return
    counts[name] = (counts[name] || 0) + weight
    total += weight
  })

  if (total <= 0) return null

  const distribution: Record<string, number> = {}
  Object.entries(counts).forEach(([name, value]) => {
    distribution[name] = (value / total) * 100
  })
  return distribution
}

const distributionFromCounts = (counts: Record<string, number>): Record<string, number> | null => {
  const entries = Object.entries(counts).filter(([, value]) => value > 0)
  const total = entries.reduce((sum, [, value]) => sum + value, 0)
  if (total <= 0) return null

  const distribution: Record<string, number> = {}
  entries.forEach(([name, value]) => {
    distribution[name] = (value / total) * 100
  })
  return distribution
}

const toLanguageStats = (distribution: Record<string, number> | null): RecapLanguageStat[] => {
  if (!distribution) return []
  return Object.entries(distribution)
    .map(([name, percentage]) => ({
      name,
      percentage: Math.round(percentage * 10) / 10,
    }))
    .filter((item) => item.percentage > 0)
    .sort((a, b) => b.percentage - a.percentage || a.name.localeCompare(b.name))
}

const GITLAB_LANGUAGE_SLOTS = 2
const DEV_LANGUAGE_LIMIT = 5

interface DevLanguageResult {
  languages: RecapLanguageStat[]
  scope: LanguageScope
}

const getPeriodLanguageItems = (platform: DevPlatformProfile | undefined, period?: RecapPeriod): unknown => {
  if (!platform || !period) return null
  if (period.mode === 'year' && period.year) {
    const byYear = platform.stats?.languagesByYear || platform.languagesByYear
    return byYear?.[String(period.year)] ?? null
  }
  return platform.stats?.languagesLastYear ?? platform.languagesLastYear ?? null
}

const mergeDevLanguageStats = (gitlabStats: RecapLanguageStat[], githubStats: RecapLanguageStat[]): RecapLanguageStat[] => {
  if (gitlabStats.length === 0) return githubStats.slice(0, DEV_LANGUAGE_LIMIT)
  if (githubStats.length === 0) return gitlabStats.slice(0, DEV_LANGUAGE_LIMIT)

  const result: RecapLanguageStat[] = []
  const seen = new Set<string>()

  const takeFrom = (items: RecapLanguageStat[], limit: number) => {
    let taken = 0
    for (const item of items) {
      if (taken >= limit || result.length >= DEV_LANGUAGE_LIMIT) break
      if (seen.has(item.name)) continue
      result.push(item)
      seen.add(item.name)
      taken += 1
    }
  }

  const gitlabPicks = [
    ...gitlabStats.slice(0, 1),
    ...gitlabStats.slice(1, GITLAB_LANGUAGE_SLOTS).filter((item) => item.percentage >= RECAP_THRESHOLDS.languageSecondShare),
  ]
  takeFrom(gitlabPicks, GITLAB_LANGUAGE_SLOTS)
  takeFrom(githubStats, DEV_LANGUAGE_LIMIT - result.length)
  if (result.length < DEV_LANGUAGE_LIMIT) takeFrom(gitlabPicks, DEV_LANGUAGE_LIMIT - result.length)

  return result
}

const buildDevLanguageResult = (devData?: DevActivityData | null, period?: RecapPeriod): DevLanguageResult => {
  const github = devData?.platforms?.github || devData?.github
  const gitlab = devData?.platforms?.gitlab || devData?.gitlab

  const githubPeriodStats = toLanguageStats(distributionFromLanguageItems(getPeriodLanguageItems(github, period)))
  const gitlabPeriodStats = toLanguageStats(distributionFromLanguageItems(getPeriodLanguageItems(gitlab, period)))
  const hasPeriodStats = Boolean(period) && (githubPeriodStats.length > 0 || gitlabPeriodStats.length > 0)

  const gitlabStats =
    hasPeriodStats ? gitlabPeriodStats : toLanguageStats(distributionFromLanguageItems(gitlab?.stats?.languages || gitlab?.languages))
  const githubStats = hasPeriodStats ? githubPeriodStats : toLanguageStats(distributionFromLanguageItems(github?.languages))

  return {
    languages: mergeDevLanguageStats(gitlabStats, githubStats),
    scope: hasPeriodStats ? 'period' : 'all-time',
  }
}

const buildDevLanguageStats = (devData?: DevActivityData | null, period?: RecapPeriod): RecapLanguageStat[] =>
  buildDevLanguageResult(devData, period).languages

export interface RecapLanguageBreakdown {
  cp: RecapLanguageStat[]
  dev: RecapLanguageStat[]
}

export const buildRecapLanguageBreakdown = (
  devData?: DevActivityData | null,
  cpData?: CpData | null,
  period?: RecapPeriod
): RecapLanguageBreakdown => ({
  cp: toLanguageStats(distributionFromCounts(collectCpLanguageCounts(cpData))),
  dev: buildDevLanguageStats(devData, period),
})

export const filterProblemsForPeriod = (problems: RecapProblem[] = [], period: RecapPeriod): RecapProblem[] =>
  problems.filter((problem) => {
    if (!problem.solvedAt) return false
    const key = problem.solvedAt.slice(0, 10)
    return /^\d{4}-\d{2}-\d{2}$/.test(key) && key >= period.startDate && key <= period.endDate
  })

const listMonthKeys = (startDate: string, endDate: string): string[] => {
  const keys: string[] = []
  const startYear = Number(startDate.slice(0, 4))
  const startMonth = Number(startDate.slice(5, 7))
  const endYear = Number(endDate.slice(0, 4))
  const endMonth = Number(endDate.slice(5, 7))
  let year = startYear
  let month = startMonth

  while (year < endYear || (year === endYear && month <= endMonth)) {
    keys.push(`${year}-${padNumber(month)}`)
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }

  return keys
}

const buildMonthlyActivity = (days: HeatmapDay[], startDate: string, endDate: string): RecapMonthlyActivity[] => {
  const months = listMonthKeys(startDate, endDate)
  const byMonth = new Map<string, RecapMonthlyActivity>()
  months.forEach((month) => {
    byMonth.set(month, { month, total: 0, dev: 0, cp: 0 })
  })

  days.forEach((day) => {
    const bucket = byMonth.get(day.date.slice(0, 7))
    if (!bucket) return
    bucket.total += day.count
    bucket.dev += (day.github ?? 0) + (day.gitlab ?? 0)
    bucket.cp += day.tries ?? 0
  })

  return months.map((month) => byMonth.get(month)!)
}

const calculateLongestStreakRange = (days: HeatmapDay[]): { start: string; end: string; length: number } | null => {
  let best: { start: string; end: string; length: number } | null = null
  let currentStart: string | null = null
  let currentLength = 0

  for (const day of days) {
    const active = day.count > 0 || (day.ac ?? 0) > 0
    if (active) {
      if (!currentStart) currentStart = day.date
      currentLength += 1
      if (!best || currentLength > best.length) {
        best = { start: currentStart, end: day.date, length: currentLength }
      }
    } else {
      currentStart = null
      currentLength = 0
    }
  }

  return best
}

const buildHighlights = (days: HeatmapDay[], activeDaysCount: number, total: number): RecapHighlights => {
  let busiestDay: { date: string; count: number } | null = null
  let firstActiveDate: string | null = null
  let lastActiveDate: string | null = null

  for (const day of days) {
    const active = day.count > 0 || (day.ac ?? 0) > 0
    if (active) {
      if (!firstActiveDate) firstActiveDate = day.date
      lastActiveDate = day.date
    }
    if (day.count > 0 && (!busiestDay || day.count > busiestDay.count)) {
      busiestDay = { date: day.date, count: day.count }
    }
  }

  if (busiestDay && busiestDay.count < RECAP_THRESHOLDS.busiestDayCount) busiestDay = null

  const averagePerActiveDay = activeDaysCount >= RECAP_THRESHOLDS.averageActiveDays ? Math.round((total / activeDaysCount) * 10) / 10 : null

  const longest = calculateLongestStreakRange(days)
  const longestStreakRange = longest && longest.length >= RECAP_THRESHOLDS.longestStreakLength ? longest : null

  return {
    busiestDay,
    averagePerActiveDay,
    longestStreakRange,
    firstActiveDate,
    lastActiveDate,
  }
}

const PLATFORM_NAMES: Record<string, string> = {
  tlx: 'TLX',
  codeforces: 'Codeforces',
  leetcode: 'LeetCode',
  hackerrank: 'HackerRank',
}

const formatPlatformName = (raw?: string): string => {
  const value = (raw || '').trim()
  if (!value) return ''
  return PLATFORM_NAMES[value.toLowerCase()] || value
}

const buildCpStats = (problems: RecapProblem[], cpDays: HeatmapDay[]): RecapCpStats => {
  const platformCounts: Record<string, number> = {}
  const languageCounts: Record<string, number> = {}

  problems.forEach((problem) => {
    const platform = formatPlatformName(problem.platform)
    if (platform) platformCounts[platform] = (platformCounts[platform] || 0) + 1

    addLanguageCount(languageCounts, problem.language, 1)
  })

  const solved = problems.length
  const tries = cpDays.reduce((sum, day) => sum + (day.tries ?? 0), 0)
  const accepted = cpDays.reduce((sum, day) => sum + (day.ac ?? 0), 0)
  const acceptanceRate = tries >= RECAP_THRESHOLDS.cpAcceptanceTries ? Math.round((accepted / tries) * 100) : null

  const platforms = Object.entries(platformCounts)
    .map(([name, count]) => ({
      name,
      count,
      percentage: Math.round((count / solved) * 1000) / 10,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

  return {
    solved,
    tries,
    accepted,
    acceptanceRate,
    platforms,
    languages: toLanguageStats(distributionFromCounts(languageCounts)),
  }
}

const isLeapYear = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

const resolvePreviousPeriod = (period: RecapPeriod): RecapPeriod => {
  if (period.mode === 'year' && period.year) {
    const previousYear = period.year - 1
    let endDate = `${previousYear}-${period.endDate.slice(5)}`
    if (endDate.endsWith('-02-29') && !isLeapYear(previousYear)) {
      endDate = `${previousYear}-02-28`
    }
    return {
      slug: `${period.slug}-previous`,
      mode: 'year',
      year: previousYear,
      startDate: `${previousYear}-01-01`,
      endDate,
    }
  }

  const start = parseDateKey(period.startDate)
  const end = parseDateKey(period.endDate)
  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1
  const previousEnd = addUtcDays(start, -1)
  const previousStart = addUtcDays(previousEnd, -(days - 1))

  return {
    slug: `${period.slug}-previous`,
    mode: period.mode,
    startDate: toUtcDateKey(previousStart),
    endDate: toUtcDateKey(previousEnd),
  }
}

const buildCpMapFromSolved = (cpMap: HeatmapMap, problems: RecapProblem[]): HeatmapMap => {
  const solvedByDate: Record<string, number> = {}
  problems.forEach((problem) => {
    const date = problem.solvedAt?.slice(0, 10)
    if (!date) return
    solvedByDate[date] = (solvedByDate[date] || 0) + 1
  })

  const dates = new Set([...Object.keys(cpMap), ...Object.keys(solvedByDate)])
  const result: HeatmapMap = {}

  dates.forEach((date) => {
    const entry = cpMap[date]
    let rawTries = 0
    if (typeof entry === 'number') rawTries = entry
    else if (entry && typeof entry === 'object') rawTries = Number(entry.tries ?? entry.count ?? 0)
    const ac = solvedByDate[date] ?? 0
    const tries = Math.max(rawTries, ac)
    if (tries > 0 || ac > 0) result[date] = { tries, ac }
  })

  return result
}

export const computeRecapYAxis = (maxValue: number, intervals = 4): { max: number; ticks: number[] } => {
  const safeMax = Math.max(1, Math.ceil(maxValue))
  const rawStep = safeMax / intervals
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)))
  const normalized = rawStep / magnitude
  const niceFactor =
    normalized <= 1 ? 1
    : normalized <= 2 ? 2
    : normalized <= 2.5 && magnitude >= 10 ? 2.5
    : normalized <= 5 ? 5
    : 10
  const step = Math.max(1, Math.round(niceFactor * magnitude))
  const max = step * intervals
  const ticks = Array.from({ length: intervals + 1 }, (_, i) => max - i * step)
  return { max, ticks }
}

export const buildRecapViewModel = (period: RecapPeriod, data: RecapDataSources): RecapViewModel => {
  const githubMap = getGithubHeatmapMap(data.devData)
  const gitlabMap = getGitlabHeatmapMap(data.devData)
  const rawCpMap = getCpHeatmapMap(data.cpData)
  const problemList = data.problems?.problems
  const periodProblems = filterProblemsForPeriod(problemList || [], period)
  const hasProblemsData = Array.isArray(problemList) && problemList.length > 0
  const cpMap = hasProblemsData ? buildCpMapFromSolved(rawCpMap, periodProblems) : rawCpMap

  const activity = buildRangeHeatmap(mergeActivityHeatmaps(githubMap, gitlabMap, cpMap, 'all'), period.startDate, period.endDate)
  const cp = buildRangeHeatmap(mergeActivityHeatmaps({}, {}, cpMap, 'cp'), period.startDate, period.endDate)
  const dev = buildRangeHeatmap(mergeActivityHeatmaps(githubMap, gitlabMap, {}, 'dev'), period.startDate, period.endDate)

  const cpAc = cp.days.reduce((sum, day) => sum + (day.ac ?? 0), 0)
  const achievements = filterAchievementsForPeriod(data.achievements || [], period)
  const projects = filterProjectsForPeriod(data.projects || [], period)
  const devLanguageResult = buildDevLanguageResult(data.devData, period)
  const devLanguageStats = devLanguageResult.languages
  const cpFallbackLanguages = toLanguageStats(distributionFromCounts(collectCpLanguageCounts(data.cpData)))

  const cpStats = buildCpStats(periodProblems, cp.days)
  const previousPeriod = resolvePreviousPeriod(period)
  const previousProblems = filterProblemsForPeriod(problemList || [], previousPeriod)
  const previousSolved = previousProblems.length
  const cpComparison: RecapComparison = {
    current: cpStats.solved,
    previous: previousSolved,
    delta: cpStats.solved - previousSolved,
    percentChange: previousSolved > 0 ? Math.round(((cpStats.solved - previousSolved) / previousSolved) * 100) : null,
  }
  const usePeriodCpLanguages = cpStats.solved >= RECAP_THRESHOLDS.topLanguageMinSolved && cpStats.languages.length > 0
  const cpLanguageStats = usePeriodCpLanguages ? cpStats.languages : cpFallbackLanguages

  const monthly = buildMonthlyActivity(activity.days, period.startDate, period.endDate)
  const highlights = buildHighlights(activity.days, activity.heatmap.activeDays, activity.heatmap.total)
  const activeMonths = monthly.filter((month) => month.total > 0).length
  const cpPeriodLanguageBars =
    cpStats.solved >= RECAP_THRESHOLDS.cpLanguageSolved &&
    cpStats.languages.length >= 2 &&
    (cpStats.languages[1]?.percentage ?? 0) >= RECAP_THRESHOLDS.languageSecondShare
  const devLanguageShares = devLanguageStats.map((language) => language.percentage).sort((a, b) => b - a)
  const devLanguageBars = devLanguageShares.length >= 2 && devLanguageShares[1] >= RECAP_THRESHOLDS.languageSecondShare

  return {
    period,
    summary: {
      devContributions: dev.heatmap.total,
      cpTries: cp.heatmap.total,
      cpAc,
      activeDays: activity.heatmap.activeDays,
      longestStreak: calculateLongestStreak(activity.days),
      achievements: achievements.length,
      projects: projects.length,
    },
    topLanguages: {
      cp: cpLanguageStats[0] ?? null,
      dev: devLanguageStats[0] ?? null,
    },
    languages: {
      cp: cpLanguageStats,
      dev: devLanguageStats,
    },
    languageScopes: {
      cp: usePeriodCpLanguages ? 'period' : 'all-time',
      dev: devLanguageResult.scope,
    },
    heatmaps: {
      activity: activity.heatmap,
      cp: cp.heatmap,
      dev: dev.heatmap,
    },
    monthly,
    highlights,
    cp: cpStats,
    comparison: {
      cpSolved: cpComparison,
    },
    projects,
    sections: {
      monthly: activity.heatmap.total >= RECAP_THRESHOLDS.monthlyTotal && activeMonths >= RECAP_THRESHOLDS.monthlyActiveMonths,
      cpBreakdown: cpStats.solved >= RECAP_THRESHOLDS.cpSolved,
      cpComparison: cpStats.solved >= RECAP_THRESHOLDS.cpSolved && previousSolved >= RECAP_THRESHOLDS.cpComparisonMinPrevious,
      cpLanguages: cpPeriodLanguageBars,
      devLanguages: devLanguageBars,
      projects: projects.length >= RECAP_THRESHOLDS.projectCount,
    },
  }
}
