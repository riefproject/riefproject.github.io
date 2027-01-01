#!/usr/bin/env node
// Scheduled data crawler — replaces the runtime Netlify functions.
// Crawls GitHub (optional least-privilege tokens for private metrics), GitLab
// (token via env) and CP platforms, then writes the merged payloads that the
// site reads at build time:
//   src/data/dev-activity.json
//   src/data/cp-data.json
// Runs standalone with plain Node 18+ (global fetch) — no dependencies.
// Generated JSON is formatted with the repo's Prettier config when available.
// On any hard failure the previous JSON file is left untouched.

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

// ---------------------------------------------------------------------------
// Minimal .env loader (no dependency) — same format as dotenv.
// ---------------------------------------------------------------------------
function loadEnv(file) {
  try {
    const content = fs.readFileSync(file, 'utf8')
    for (const line of content.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq === -1) continue
      const key = trimmed.slice(0, eq).trim()
      const raw = trimmed.slice(eq + 1).trim()
      let value = raw
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1)
      }
      if (!(key in process.env)) process.env[key] = value
    }
  } catch {
    // ignore missing .env
  }
}

loadEnv(path.join(__dirname, '..', '.env'))

// ---------------------------------------------------------------------------
// Helpers
const DEV_FILE = path.join(__dirname, '..', 'src', 'data', 'dev-activity.json')
const CP_FILE = path.join(__dirname, '..', 'src', 'data', 'cp-data.json')
const CP_PROBLEMS_FILE = path.join(__dirname, '..', 'src', 'data', 'cp-problems.json')
const ARCHIVES_FILE = path.join(__dirname, '..', 'src', 'data', 'dev-activity-archives.json')

const nowIso = () => new Date().toISOString()

function readExisting(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

// Format the generated JSON with the repo's Prettier config so committed
// snapshots stay `format:check` clean. Falls back to plain JSON when Prettier
// is unavailable (the crawler also runs standalone in CI).
async function formatJson(file, payload) {
  const raw = JSON.stringify(payload, null, 2) + '\n'
  try {
    const prettier = await import('prettier')
    const config = (await prettier.resolveConfig(file)) || {}
    return await prettier.format(raw, { ...config, filepath: file })
  } catch {
    return raw
  }
}

async function writeJson(file, payload) {
  const next = await formatJson(file, payload)
  const prev = readExisting(file) !== null ? fs.readFileSync(file, 'utf8') : null
  if (prev === next) {
    console.log(`  unchanged: ${file}`)
    return false
  }
  fs.writeFileSync(file, next)
  console.log(`  updated:   ${file}`)
  return true
}

// ---------------------------------------------------------------------------
// 1. GitHub activity (public APIs + optional least-privilege tokens)
//    GH_ACTIVITY_TOKEN: classic PAT, read:user only (Level 1 private contributions)
//    GH_REPOS_TOKEN: fine-grained PAT, read-only selected repos (Level 2 metrics)
// ---------------------------------------------------------------------------
const GH_USERNAME = 'riefproject'
const GITHUB_API = 'https://api.github.com'
const GITHUB_GRAPHQL_API = `${GITHUB_API}/graphql`
const CONTRIB_API = 'https://github-contributions-api.jogruber.de/v4'
const GH_ACTIVITY_TOKEN = (process.env.GH_ACTIVITY_TOKEN || '').trim()
const GH_REPOS_TOKEN = (process.env.GH_REPOS_TOKEN || '').trim()

async function ghFetchJson(url, token, init = {}) {
  const headers = {
    'User-Agent': 'portfolio-dev-activity',
    Accept: 'application/vnd.github+json',
    ...((init && init.headers) || {}),
  }
  if (token) {
    if (!url.startsWith(`${GITHUB_API}/`)) {
      throw new Error('Refusing to send a GitHub token to a non-GitHub URL')
    }
    headers.Authorization = `Bearer ${token}`
  }
  const res = await fetch(url, { ...(init || {}), headers })
  if (!res.ok) {
    const pathname = new URL(url).pathname
    throw new Error(`GitHub API responded with ${res.status} for ${pathname}`)
  }
  return res.json()
}

const GH_CONTRIBUTIONS_QUERY = `
  query Contributions($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
    }
  }
`

const GH_LANGUAGE_ACTIVITY_QUERY = `
  query LanguageActivity($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        commitContributionsByRepository(maxRepositories: 100) {
          repository {
            languages(first: 1, orderBy: { field: SIZE, direction: DESC }) {
              nodes {
                name
              }
            }
          }
          contributions(first: 1) {
            totalCount
          }
        }
      }
    }
  }
`

const GH_LEVEL_THRESHOLDS = [2, 6, 14]

function ghContributionLevel(count) {
  if (count <= 0) return 0
  const index = GH_LEVEL_THRESHOLDS.findIndex((max) => count <= max)
  return index === -1 ? 4 : index + 1
}

function ghSummarizeContributions(contributions) {
  const heatmap = {}
  const yearlyTotal = {}
  let total = 0

  contributions.forEach((c) => {
    if (!c || !c.date) return
    const count = Number(c.count) || 0
    heatmap[c.date] = { count, level: ghContributionLevel(count) }
    yearlyTotal[c.date.slice(0, 4)] = (yearlyTotal[c.date.slice(0, 4)] || 0) + count
    total += count
  })

  const sortedDates = contributions
    .filter((c) => c && c.date && (Number(c.count) || 0) > 0)
    .map((c) => c.date)
    .sort()

  let longestStreak = 0
  let run = 0
  const msPerDay = 86400000
  let prev = null
  sortedDates.forEach((dateStr) => {
    const d = new Date(dateStr + 'T00:00:00Z')
    if (prev && d.getTime() - prev.getTime() === msPerDay) {
      run += 1
    } else {
      run = 1
    }
    longestStreak = Math.max(longestStreak, run)
    prev = d
  })

  const activeDays = new Set(sortedDates)
  const today = new Date()
  let cur = 0
  for (let i = 0; i < 365; i++) {
    const d = new Date(today)
    d.setUTCDate(d.getUTCDate() - i)
    const key = d.toISOString().slice(0, 10)
    if (activeDays.has(key)) {
      cur += 1
    } else if (i !== 0) {
      break
    } else if (!activeDays.has(key)) {
      cur = 0
      break
    }
  }
  const currentStreak = cur

  const cutoff = new Date(today)
  cutoff.setUTCDate(cutoff.getUTCDate() - 364)
  let lastYear = 0
  contributions.forEach((c) => {
    if (!c || !c.date) return
    const cd = new Date(c.date + 'T00:00:00Z')
    if (cd >= cutoff && cd <= today) lastYear += Number(c.count) || 0
  })

  return { heatmap, yearlyTotal, totalContributions: total, currentStreak, longestStreak, lastYear }
}

async function ghGraphqlContributions(username, token, createdAt) {
  const now = new Date()
  const created = createdAt ? new Date(createdAt) : now
  const startYear = Math.max(2008, created.getUTCFullYear())
  const endYear = now.getUTCFullYear()
  const contributions = []
  const seenDates = new Set()

  for (let year = startYear; year <= endYear; year += 1) {
    const yearStart = new Date(Date.UTC(year, 0, 1))
    const yearEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59))
    const from = year === startYear && created > yearStart ? created : yearStart
    const to = year === endYear && now < yearEnd ? now : yearEnd
    if (to < from) continue

    const data = await ghFetchJson(GITHUB_GRAPHQL_API, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: GH_CONTRIBUTIONS_QUERY,
        variables: { login: username, from: from.toISOString(), to: to.toISOString() },
      }),
    })
    if (Array.isArray(data?.errors) && data.errors.length > 0) {
      throw new Error(`GitHub GraphQL returned ${data.errors.length} error(s) for ${year}`)
    }

    const collection = data?.data?.user?.contributionsCollection
    const weeks = collection?.contributionCalendar?.weeks
    if (!Array.isArray(weeks)) {
      throw new Error(`GitHub GraphQL response missing contributions for ${year}`)
    }
    weeks.forEach((week) => {
      ;(week.contributionDays || []).forEach((day) => {
        if (!day || !day.date || seenDates.has(day.date)) return
        seenDates.add(day.date)
        contributions.push({ date: day.date, count: Number(day.contributionCount) || 0 })
      })
    })
  }

  return ghSummarizeContributions(contributions)
}

function ghLanguagePercentages(counts) {
  const entries = Object.entries(counts).filter(([, count]) => Number(count) > 0)
  const total = entries.reduce((sum, [, count]) => sum + Number(count), 0)
  if (total <= 0) return []
  return entries
    .map(([name, count]) => ({
      name,
      percentage: Math.round((Number(count) / total) * 1000) / 10,
    }))
    .sort((a, b) => b.percentage - a.percentage || a.name.localeCompare(b.name))
}

async function ghFetchLanguageActivityRange(username, token, from, to) {
  const data = await ghFetchJson(GITHUB_GRAPHQL_API, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: GH_LANGUAGE_ACTIVITY_QUERY,
      variables: { login: username, from: from.toISOString(), to: to.toISOString() },
    }),
  })
  const errors = Array.isArray(data?.errors) ? data.errors : []
  const repos = data?.data?.user?.contributionsCollection?.commitContributionsByRepository
  if (!Array.isArray(repos)) {
    if (errors.length > 0) {
      throw new Error(`GitHub GraphQL returned ${errors.length} error(s) for language activity`)
    }
    return {}
  }
  if (errors.length > 0) {
    console.warn(`  [github] language activity partial response (${errors.length} GraphQL error(s)) — using available repos`)
  }

  const counts = {}
  repos.forEach((item) => {
    const total = Number(item?.contributions?.totalCount || 0)
    const language = item?.repository?.languages?.nodes?.[0]?.name
    if (total > 0 && typeof language === 'string' && language.trim()) {
      counts[language] = (counts[language] || 0) + total
    }
  })
  return counts
}

async function ghGraphqlLanguageActivity(username, token, createdAt) {
  const now = new Date()
  const created = createdAt ? new Date(createdAt) : now
  const startYear = Math.max(2008, created.getUTCFullYear())
  const endYear = now.getUTCFullYear()
  const languagesByYear = {}

  for (let year = startYear; year <= endYear; year += 1) {
    const yearStart = new Date(Date.UTC(year, 0, 1))
    const yearEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59))
    const from = year === startYear && created > yearStart ? created : yearStart
    const to = year === endYear && now < yearEnd ? now : yearEnd
    if (to < from) continue

    try {
      const counts = await ghFetchLanguageActivityRange(username, token, from, to)
      const list = ghLanguagePercentages(counts)
      if (list.length > 0) languagesByYear[String(year)] = list
    } catch (err) {
      console.warn(`  [github] language activity unavailable for ${year} (${err.message})`)
    }
  }

  let languagesLastYear = []
  try {
    const end = new Date()
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - 364))
    const counts = await ghFetchLanguageActivityRange(username, token, start, end)
    languagesLastYear = ghLanguagePercentages(counts)
  } catch (err) {
    console.warn(`  [github] rolling language activity unavailable (${err.message})`)
  }

  return { languagesByYear, languagesLastYear }
}

async function ghPeriodLanguages(username, createdAt) {
  if (!GH_ACTIVITY_TOKEN) return null
  return ghGraphqlLanguageActivity(username, GH_ACTIVITY_TOKEN, createdAt)
}

async function ghPublicContributions(username) {
  const data = await ghFetchJson(`${CONTRIB_API}/${username}`, null)
  const contributions = Array.isArray(data && data.contributions) ? data.contributions : []
  return ghSummarizeContributions(contributions)
}

async function ghContributions(username, createdAt) {
  if (GH_ACTIVITY_TOKEN) {
    try {
      const summary = await ghGraphqlContributions(username, GH_ACTIVITY_TOKEN, createdAt)
      return { ...summary, source: 'github-graphql' }
    } catch (err) {
      console.warn(`  [github] GraphQL contributions unavailable (${err.message}) — using public fallback`)
    }
  }
  const summary = await ghPublicContributions(username)
  return { ...summary, source: 'github-public-api' }
}

async function ghUser(username) {
  const u = await ghFetchJson(`${GITHUB_API}/users/${username}`, null)
  return {
    login: u.login,
    name: u.name || u.login,
    avatarUrl: u.avatar_url || `https://avatars.githubusercontent.com/${username}`,
    url: u.html_url,
    bio: u.bio,
    company: u.company,
    location: u.location,
    blog: u.blog,
    followers: u.followers || 0,
    following: u.following || 0,
    publicRepos: u.public_repos || 0,
    publicGists: u.public_gists || 0,
    createdAt: u.created_at,
  }
}

async function ghPublicRepos(username) {
  const repos = []
  let page = 1
  while (true) {
    const pageData = await ghFetchJson(`${GITHUB_API}/users/${username}/repos?per_page=100&page=${page}&sort=updated`, null)
    if (!Array.isArray(pageData) || pageData.length === 0) break
    repos.push(...pageData)
    if (pageData.length < 100) break
    page += 1
    if (page > 3) break
  }
  return repos
}

async function ghPrivateRepos() {
  if (!GH_REPOS_TOKEN) return []
  const repos = []
  let page = 1
  while (true) {
    const pageData = await ghFetchJson(
      `${GITHUB_API}/user/repos?visibility=private&affiliation=owner,organization_member,collaborator&per_page=100&sort=updated&page=${page}`,
      GH_REPOS_TOKEN
    )
    if (!Array.isArray(pageData) || pageData.length === 0) break
    repos.push(...pageData.filter((repo) => repo && repo.private === true))
    if (pageData.length < 100) break
    page += 1
    if (page > 5) break
  }
  return repos
}

async function ghRepos(username) {
  const publicRepos = await ghPublicRepos(username)
  if (!GH_REPOS_TOKEN) return publicRepos
  try {
    const privateRepos = await ghPrivateRepos()
    const seen = new Set(publicRepos.map((repo) => repo.id || repo.full_name))
    const merged = [...publicRepos]
    privateRepos.forEach((repo) => {
      const key = repo.id || repo.full_name
      if (!key || seen.has(key)) return
      seen.add(key)
      merged.push(repo)
    })
    if (privateRepos.length > 0) {
      console.log(`  [github] included ${privateRepos.length} accessible private repo(s)`)
    }
    return merged
  } catch (err) {
    console.warn(`  [github] private repositories unavailable (${err.message}) — using public repositories only`)
    return publicRepos
  }
}

async function ghLanguages(repos) {
  const eligible = repos.filter((r) => !r.fork)
  const source = [...eligible.filter((r) => r.private), ...eligible.filter((r) => !r.private)].slice(0, 25)
  const totals = {}
  const batchSize = 8
  for (let i = 0; i < source.length; i += batchSize) {
    const batch = source.slice(i, i + batchSize)
    const results = await Promise.allSettled(
      batch.map(async (repo) => ghFetchJson(`${GITHUB_API}/repos/${repo.full_name}/languages`, repo.private ? GH_REPOS_TOKEN : null))
    )
    results.forEach((res) => {
      if (res.status === 'fulfilled' && res.value) {
        Object.entries(res.value).forEach(([lang, bytes]) => {
          totals[lang] = (totals[lang] || 0) + Number(bytes)
        })
      }
    })
  }

  const totalBytes = Object.values(totals).reduce((sum, v) => sum + v, 0)
  return Object.entries(totals)
    .map(([name, bytes]) => ({
      name,
      bytes,
      percentage: totalBytes > 0 ? Math.round((bytes / totalBytes) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 10)
}

async function ghSearchCount(query, token) {
  const attempt = async (authToken) => {
    const data = await ghFetchJson(`${GITHUB_API}/search/issues?q=${encodeURIComponent(query)}&per_page=1`, authToken)
    return Number(data && data.total_count) || 0
  }
  try {
    return await attempt(token)
  } catch {
    if (token) {
      try {
        return await attempt(null)
      } catch {
        return null
      }
    }
    return null
  }
}

function ghRepoActivityTime(repo) {
  const date = repo && (repo.pushed_at || repo.updated_at)
  const time = date ? Date.parse(date) : 0
  return Number.isFinite(time) ? time : 0
}

function ghBuildTopRepos(repos) {
  const eligible = repos.filter((r) => !r.fork)
  const byStars = [...eligible].sort((a, b) => {
    const starDiff = (b.stargazers_count || 0) - (a.stargazers_count || 0)
    if (starDiff !== 0) return starDiff
    return ghRepoActivityTime(b) - ghRepoActivityTime(a)
  })
  const privateRecent = eligible
    .filter((r) => r.private)
    .sort((a, b) => ghRepoActivityTime(b) - ghRepoActivityTime(a))
    .slice(0, 2)
  const publicPicks = byStars.filter((r) => !r.private).slice(0, 8 - privateRecent.length)
  return [...publicPicks, ...privateRecent].map((r) => ({
    name: r.name,
    fullName: r.full_name,
    url: r.html_url,
    description: r.description,
    language: r.language,
    stars: r.stargazers_count || 0,
    forks: r.forks_count || 0,
    updatedAt: r.updated_at,
    archived: r.archived,
    private: Boolean(r.private),
    topics: r.topics || [],
  }))
}

async function crawlGithub(prevGithub = {}) {
  let userData = prevGithub.user || {
    login: GH_USERNAME,
    name: GH_USERNAME,
    avatarUrl: `https://avatars.githubusercontent.com/${GH_USERNAME}`,
    url: `https://github.com/${GH_USERNAME}`,
  }
  let createdAt = prevGithub.user?.createdAt
  try {
    userData = await ghUser(GH_USERNAME)
    createdAt = userData.createdAt
  } catch {
    // Keep the previous profile snapshot when the public profile call fails.
  }

  const [contrib, repos, languageActivityResult] = await Promise.allSettled([
    ghContributions(GH_USERNAME, createdAt),
    ghRepos(GH_USERNAME),
    ghPeriodLanguages(GH_USERNAME, createdAt),
  ])

  const contributions =
    contrib.status === 'fulfilled' ?
      contrib.value
    : prevGithub.overview || { heatmap: {}, yearlyTotal: {}, totalContributions: 0, currentStreak: 0, longestStreak: 0, lastYear: 0 }
  const contributionSource =
    contrib.status === 'fulfilled' && contrib.value.source ? contrib.value.source : prevGithub.meta?.source || 'github-public-api'

  const repoList = repos.status === 'fulfilled' ? repos.value : []
  const searchToken = GH_REPOS_TOKEN || null

  const [languages, prStats, mergedPrs, issueStats] = await Promise.allSettled([
    ghLanguages(repoList),
    ghSearchCount(`author:${GH_USERNAME} type:pr`, searchToken),
    ghSearchCount(`author:${GH_USERNAME} type:pr is:merged`, searchToken),
    ghSearchCount(`author:${GH_USERNAME} type:issue`, searchToken),
  ])

  const fallbackTopRepos = Array.isArray(prevGithub.topRepos) && prevGithub.topRepos.length > 0 ? prevGithub.topRepos : []

  const topRepos = repos.status === 'fulfilled' && repoList.length > 0 ? ghBuildTopRepos(repoList) : fallbackTopRepos

  const fallbackLanguages = Array.isArray(prevGithub.languages) && prevGithub.languages.length > 0 ? prevGithub.languages : []
  const languagesValue =
    languages.status === 'fulfilled' && Array.isArray(languages.value) && languages.value.length > 0 ? languages.value : fallbackLanguages
  const languageActivity = languageActivityResult.status === 'fulfilled' && languageActivityResult.value ? languageActivityResult.value : null
  const languagesByYear = {
    ...(prevGithub.languagesByYear || {}),
    ...((languageActivity && languageActivity.languagesByYear) || {}),
  }
  const languagesLastYear =
    languageActivity && Array.isArray(languageActivity.languagesLastYear) && languageActivity.languagesLastYear.length > 0 ?
      languageActivity.languagesLastYear
    : Array.isArray(prevGithub.languagesLastYear) ? prevGithub.languagesLastYear
    : []

  return {
    meta: { updatedAt: nowIso(), username: GH_USERNAME, source: contributionSource },
    overview: {
      totalContributions: contributions.totalContributions,
      lastYearContributions: contributions.lastYear ?? contributions.lastYearContributions ?? 0,
      currentStreak: contributions.currentStreak,
      longestStreak: contributions.longestStreak,
      heatmap: contributions.heatmap,
      yearlyTotal: contributions.yearlyTotal,
    },
    user: userData,
    languages: languagesValue,
    languagesByYear,
    languagesLastYear,
    topRepos,
    prStats: {
      total: prStats.status === 'fulfilled' && prStats.value !== null ? prStats.value : prevGithub.prStats?.total || 0,
      merged: mergedPrs.status === 'fulfilled' && mergedPrs.value !== null ? mergedPrs.value : prevGithub.prStats?.merged || 0,
    },
    issueStats: {
      total: issueStats.status === 'fulfilled' && issueStats.value !== null ? issueStats.value : prevGithub.issueStats?.total || 0,
    },
  }
}

// ---------------------------------------------------------------------------
// 2. GitLab activity (private instance, token + URL via env)
// ---------------------------------------------------------------------------
const GITLAB_URL = process.env.GITLAB_URL
const GITLAB_USER_ID = process.env.GITLAB_USER_ID

function getGitlabFingerprint(url, userId) {
  if (!url || !userId) return null
  const cleanUrl = String(url).trim().toLowerCase().replace(/\/+$/, '')
  const cleanUserId = String(userId).trim()
  return crypto.createHash('sha256').update(`${cleanUrl}:${cleanUserId}`).digest('hex').slice(0, 12)
}

async function crawlGitlab() {
  const token = process.env.GITLAB_PERSONAL_ACCESS_TOKEN
  if (!token || !GITLAB_URL || !GITLAB_USER_ID) {
    console.log('  [gitlab] missing or revoked env (GITLAB_PERSONAL_ACCESS_TOKEN / GITLAB_URL / GITLAB_USER_ID) — using archived snapshot')
    return null
  }

  const since = new Date()
  since.setDate(since.getDate() - 365)
  const after = since.toISOString()

  const events = []
  let page = 1
  const maxPages = 30
  try {
    while (page <= maxPages) {
      const response = await fetch(
        `${GITLAB_URL}/api/v4/users/${GITLAB_USER_ID}/events?after=${encodeURIComponent(after)}&per_page=100&page=${page}`,
        { headers: { 'PRIVATE-TOKEN': token } }
      )
      if (!response.ok) {
        console.warn(`  [gitlab] API returned status ${response.status} (token expired/revoked) — using archived snapshot`)
        return null
      }
      const pageData = await response.json()
      if (!Array.isArray(pageData) || pageData.length === 0) break
      events.push(...pageData)
      if (pageData.length < 100) break
      page += 1
    }
  } catch (err) {
    console.warn(`  [gitlab] fetch error (${err.message}) — using archived snapshot`)
    return null
  }

  const heatmap = {}
  const projectIds = new Set()
  const projectWindowCounts = {}
  const projectYearCounts = {}
  let mrOpened = 0
  events.forEach((ev) => {
    if (!ev.created_at) return
    const date = ev.created_at.slice(0, 10)
    heatmap[date] = (heatmap[date] || 0) + 1
    if (ev.project_id) {
      const projectId = String(ev.project_id)
      projectIds.add(projectId)
      projectWindowCounts[projectId] = (projectWindowCounts[projectId] || 0) + 1
      const year = date.slice(0, 4)
      if (!projectYearCounts[year]) projectYearCounts[year] = {}
      projectYearCounts[year][projectId] = (projectYearCounts[year][projectId] || 0) + 1
    }
    if (ev.target_type === 'MergeRequest' && ev.action_name === 'opened') mrOpened += 1
  })

  let mrMerged = 0
  try {
    const mrRes = await fetch(`${GITLAB_URL}/api/v4/merge_requests?author_id=${GITLAB_USER_ID}&scope=all&state=merged&per_page=100`, {
      headers: { 'PRIVATE-TOKEN': token },
    })
    if (mrRes.ok) {
      const mrList = await mrRes.json()
      mrMerged = Array.isArray(mrList) ? mrList.length : 0
    }
  } catch (err) {
    console.error('Failed to fetch merged MRs:', err)
  }

  const uniqueProjectIds = Array.from(projectIds).slice(0, 20)
  const languageTotals = {}
  const projectLanguages = {}
  await Promise.all(
    uniqueProjectIds.map(async (pid) => {
      try {
        const langRes = await fetch(`${GITLAB_URL}/api/v4/projects/${pid}/languages`, {
          headers: { 'PRIVATE-TOKEN': token },
        })
        if (langRes.ok) {
          const langs = await langRes.json()
          projectLanguages[pid] = langs
          Object.entries(langs).forEach(([lang, val]) => {
            languageTotals[lang] = (languageTotals[lang] || 0) + val
          })
        }
      } catch (err) {
        console.error(`Failed to fetch languages for project ${pid}:`, err)
      }
    })
  )

  const totalLangValue = Object.values(languageTotals).reduce((sum, val) => sum + val, 0)
  const languages = Object.entries(languageTotals)
    .map(([name, value]) => ({
      name,
      percentage: totalLangValue > 0 ? Math.round((value / totalLangValue) * 100) : 0,
    }))
    .sort((a, b) => b.percentage - a.percentage)

  const weightedProjectLanguages = (countsByProject) => {
    const totals = {}
    Object.entries(countsByProject).forEach(([pid, eventCount]) => {
      const langs = projectLanguages[pid]
      if (!langs || !Number.isFinite(eventCount) || eventCount <= 0) return
      Object.entries(langs).forEach(([lang, val]) => {
        const percentage = Number(val)
        if (!Number.isFinite(percentage) || percentage <= 0) return
        totals[lang] = (totals[lang] || 0) + percentage * eventCount
      })
    })
    const total = Object.values(totals).reduce((sum, value) => sum + value, 0)
    if (total <= 0) return []
    return Object.entries(totals)
      .map(([name, value]) => ({
        name,
        percentage: Math.round((value / total) * 1000) / 10,
      }))
      .sort((a, b) => b.percentage - a.percentage || a.name.localeCompare(b.name))
  }

  const languagesByYear = {}
  Object.entries(projectYearCounts).forEach(([year, counts]) => {
    const list = weightedProjectLanguages(counts)
    if (list.length > 0) languagesByYear[year] = list
  })
  const languagesLastYear = weightedProjectLanguages(projectWindowCounts)

  return {
    heatmap,
    stats: {
      totalEvents: events.length,
      daysActive: Object.keys(heatmap).length,
      mergeRequests: { opened: mrOpened, merged: mrMerged },
      languages,
      languagesByYear,
      languagesLastYear,
    },
  }
}

function combineDevHeatmap(ghPayload, glPayload) {
  const out = {}
  const ghMap = (ghPayload && ghPayload.overview && ghPayload.overview.heatmap) || {}
  const glMap = (glPayload && glPayload.heatmap) || {}
  const keys = new Set([...Object.keys(ghMap), ...Object.keys(glMap)])
  keys.forEach((k) => {
    const ghV = ghMap[k]
    const glV = glMap[k]
    out[k] =
      (typeof ghV === 'object' ? Number((ghV && ghV.count) || 0) : Number(ghV || 0)) +
      (typeof glV === 'object' ? Number((glV && glV.count) || 0) : Number(glV || 0))
  })
  return out
}

async function mergeGitlabWithArchives(activeGitlab) {
  let archives = readExisting(ARCHIVES_FILE) || []
  if (!Array.isArray(archives)) archives = []

  const activeFingerprint = getGitlabFingerprint(GITLAB_URL, GITLAB_USER_ID)

  // If we fetched fresh data from an active token
  if (activeGitlab && activeGitlab.stats && activeGitlab.stats.totalEvents > 0 && activeFingerprint) {
    const existingIndex = archives.findIndex((a) => a.fingerprint === activeFingerprint)
    if (existingIndex !== -1) {
      // MATCH FOUND: Same workplace/user — update in-place without duplicating
      console.log(`  [gitlab-archive] matched existing archive entry (${archives[existingIndex].id}) — updating snapshot`)
      const existing = archives[existingIndex]
      if ((activeGitlab.stats.totalEvents || 0) >= (existing.stats?.totalEvents || 0)) {
        const activeStats = activeGitlab.stats || {}
        const mergedLanguagesByYear = {
          ...((existing.stats && existing.stats.languagesByYear) || {}),
          ...(activeStats.languagesByYear || {}),
        }
        const mergedLanguagesLastYear =
          Array.isArray(activeStats.languagesLastYear) && activeStats.languagesLastYear.length > 0 ?
            activeStats.languagesLastYear
          : (existing.stats && existing.stats.languagesLastYear) || []
        archives[existingIndex] = {
          ...existing,
          label: 'GitLab',
          stats: {
            ...activeStats,
            languagesByYear: mergedLanguagesByYear,
            languagesLastYear: mergedLanguagesLastYear,
          },
          heatmap: { ...existing.heatmap, ...activeGitlab.heatmap },
        }
      }
    } else {
      // NO MATCH: New workplace/instance detected!
      const newId = `gitlab-archive-${archives.length + 1}`
      console.log(`  [gitlab-archive] new workplace detected (fingerprint: ${activeFingerprint}) — registering ${newId}`)
      archives.push({
        id: newId,
        fingerprint: activeFingerprint,
        platform: 'gitlab',
        label: 'GitLab',
        stats: activeGitlab.stats,
        heatmap: activeGitlab.heatmap,
      })
    }

    // Persist to disk so historical snapshot is always preserved even if token is revoked later
    await writeJson(ARCHIVES_FILE, archives)
  }

  // If no archives exist and no active data, return empty
  if (archives.length === 0) {
    return (
      activeGitlab || {
        heatmap: {},
        stats: {
          totalEvents: 0,
          daysActive: 0,
          mergeRequests: { opened: 0, merged: 0 },
          languages: [],
          languagesByYear: {},
          languagesLastYear: [],
        },
      }
    )
  }

  // Aggregate across ALL archives (archive-1 + archive-2 + ...)
  // This guarantees ZERO double-counting between active crawl and archives
  const combinedHeatmap = {}
  let totalEvents = 0
  let mrOpened = 0
  let mrMerged = 0
  const langTotals = {}
  const yearLangTotals = {}
  const lastYearLangTotals = {}

  archives.forEach((arch) => {
    Object.entries(arch.heatmap || {}).forEach(([date, count]) => {
      combinedHeatmap[date] = (combinedHeatmap[date] || 0) + Number(count || 0)
    })
    totalEvents += Number((arch.stats && arch.stats.totalEvents) || 0)
    mrOpened += Number((arch.stats && arch.stats.mergeRequests && arch.stats.mergeRequests.opened) || 0)
    mrMerged += Number((arch.stats && arch.stats.mergeRequests && arch.stats.mergeRequests.merged) || 0)
    ;((arch.stats && arch.stats.languages) || []).forEach((l) => {
      if (!l || !l.name) return
      langTotals[l.name] = (langTotals[l.name] || 0) + (l.percentage || 0)
    })
    Object.entries((arch.stats && arch.stats.languagesByYear) || {}).forEach(([year, list]) => {
      if (!Array.isArray(list)) return
      if (!yearLangTotals[year]) yearLangTotals[year] = {}
      list.forEach((l) => {
        if (!l || !l.name) return
        yearLangTotals[year][l.name] = (yearLangTotals[year][l.name] || 0) + (Number(l.percentage) || 0)
      })
    })
    ;((arch.stats && arch.stats.languagesLastYear) || []).forEach((l) => {
      if (!l || !l.name) return
      lastYearLangTotals[l.name] = (lastYearLangTotals[l.name] || 0) + (Number(l.percentage) || 0)
    })
  })

  const totalLangSum = Object.values(langTotals).reduce((s, v) => s + v, 0)
  const languages = Object.entries(langTotals)
    .map(([name, val]) => ({
      name,
      percentage: totalLangSum > 0 ? Math.round((val / totalLangSum) * 100) : 0,
    }))
    .sort((a, b) => b.percentage - a.percentage)

  const normalizePeriodTotals = (totals) => {
    const total = Object.values(totals).reduce((sum, value) => sum + value, 0)
    if (total <= 0) return []
    return Object.entries(totals)
      .map(([name, value]) => ({
        name,
        percentage: Math.round((value / total) * 1000) / 10,
      }))
      .sort((a, b) => b.percentage - a.percentage || a.name.localeCompare(b.name))
  }

  const languagesByYear = {}
  Object.entries(yearLangTotals).forEach(([year, totals]) => {
    const list = normalizePeriodTotals(totals)
    if (list.length > 0) languagesByYear[year] = list
  })

  return {
    heatmap: combinedHeatmap,
    stats: {
      totalEvents,
      daysActive: Object.keys(combinedHeatmap).length,
      mergeRequests: { opened: mrOpened, merged: mrMerged },
      languages,
      languagesByYear,
      languagesLastYear: normalizePeriodTotals(lastYearLangTotals),
    },
  }
}

// ---------------------------------------------------------------------------
// 3. CP stats (TLX, Codeforces, LeetCode, HackerRank)
// ---------------------------------------------------------------------------
const CP_HANDLES = {
  tlx: 'aycaaa',
  codeforces: 'feeera',
  leetcode: 'fsaree',
  hackerrank: 'areee',
}

async function cpTlx(username, prev = {}) {
  let allSubmissions = []
  let beforeId = null
  let isFinished = false
  let pageCount = 0

  while (!isFinished && pageCount < 50) {
    pageCount++
    const url = `https://api.tlx.toki.id/v2/submissions/programming?username=${username}${beforeId ? `&beforeId=${beforeId}` : ''}`
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Portfolio CP Dashboard)' } })
      if (!res.ok) break
      const json = await res.json()
      const page = (json.data && json.data.page) || []
      if (page.length === 0) break

      const mapped = page.map((item) => ({
        id: item.id,
        problemJid: item.problemJid,
        containerName: (json.containerNamesMap && json.containerNamesMap[item.containerJid]) || 'Latihan',
        problemName: (json.problemNamesMap && json.problemNamesMap[item.problemJid]) || 'Soal TLX',
        problemAlias: (json.problemAliasesMap && json.problemAliasesMap[`${item.containerJid}-${item.problemJid}`]) || '-',
        language: item.gradingLanguage || 'Cpp20',
        verdict: (item.latestGrading && item.latestGrading.verdict && item.latestGrading.verdict.code) || 'N/A',
        score: (item.latestGrading && item.latestGrading.score) || 0,
        time: item.time,
        submittedAt: new Date(item.time).toISOString(),
      }))

      allSubmissions.push(...mapped)
      const lastId = page[page.length - 1].id
      beforeId = lastId - 1
      if (page.length < 20) isFinished = true
    } catch (err) {
      console.error('Error fetching TLX:', err)
      break
    }
  }

  const acSubmissions = allSubmissions.filter((s) => s.verdict === 'AC' || s.score === 100)
  const uniqueProblems = new Map()
  acSubmissions.forEach((s) => {
    if (!uniqueProblems.has(s.problemName)) uniqueProblems.set(s.problemName, s)
  })

  const languages = {}
  allSubmissions.forEach((s) => {
    let langKey = s.language
    if (langKey === 'Cpp' || langKey === 'C++') {
      langKey = 'Cpp20'
    }
    languages[langKey] = (languages[langKey] || 0) + 1
  })

  const dailyCalendar = {}
  allSubmissions.forEach((s) => {
    const day = s.submittedAt.slice(0, 10)
    if (!dailyCalendar[day]) dailyCalendar[day] = { tries: 0, ac: 0 }
    dailyCalendar[day].tries += 1
    if (s.verdict === 'AC' || s.score === 100) dailyCalendar[day].ac += 1
  })

  const recentSolved = Array.from(uniqueProblems.values()).map((s) => ({
    id: `tlx-${s.id}`,
    platform: 'tlx',
    title: s.problemName,
    category: s.containerName,
    language: s.language,
    difficulty: '-',
    url: `https://tlx.toki.id/submissions/${s.id}`,
    solvedAt: s.submittedAt,
  }))

  let totalSolved = prev?.totalSolved || 0
  let totalAcSubmissions = prev?.totalAcSubmissions || 0
  try {
    const statsRes = await fetch(`https://api.tlx.toki.id/v2/stats/users/?username=${username}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Portfolio CP Dashboard)' },
    })
    if (statsRes.ok) {
      const statsJson = await statsRes.json()
      if (statsJson.totalProblemsTried) totalSolved = statsJson.totalProblemsTried
      if (statsJson.totalProblemVerdictsMap && statsJson.totalProblemVerdictsMap.AC) {
        totalAcSubmissions = statsJson.totalProblemVerdictsMap.AC
      }
    }
  } catch (err) {
    console.error('Error fetching TLX user stats:', err)
  }

  return {
    handle: username,
    url: `https://tlx.toki.id/profiles/${username}`,
    totalSubmissions: allSubmissions.length,
    totalSolved: totalSolved,
    uniqueProblemsSolved: uniqueProblems.size || totalSolved,
    totalAcSubmissions: totalAcSubmissions,
    languages: {
      Cpp20: languages['Cpp20'] || prev?.languages?.Cpp20 || 0,
      Pascal: languages['Pascal'] || prev?.languages?.Pascal || 0,
      C: languages['C'] || prev?.languages?.C || 0,
      ...languages,
    },
    dailyCalendar,
    recentSolved,
  }
}

async function cpCodeforces(handle, prev = {}) {
  const [infoRes, statusRes, ratingRes] = await Promise.allSettled([
    fetch(`https://codeforces.com/api/user.info?handles=${handle}`),
    fetch(`https://codeforces.com/api/user.status?handle=${handle}&from=1&count=10000`),
    fetch(`https://codeforces.com/api/user.rating?handle=${handle}`),
  ])

  let userInfo = {
    rating: prev?.rating || 0,
    maxRating: prev?.maxRating || prev?.rating || 0,
    rank: prev?.rank || 'unrated',
    maxRank: prev?.maxRank || prev?.rank || 'unrated',
  }
  if (infoRes.status === 'fulfilled' && infoRes.value.ok) {
    const data = await infoRes.value.json()
    if (data.status === 'OK' && data.result && data.result[0]) userInfo = data.result[0]
  }

  let contestsCount = 0
  if (ratingRes.status === 'fulfilled' && ratingRes.value.ok) {
    const data = await ratingRes.value.json()
    if (data.status === 'OK') contestsCount = (data.result && data.result.length) || 0
  }

  let allSubs = []
  if (statusRes.status === 'fulfilled' && statusRes.value.ok) {
    const data = await statusRes.value.json()
    if (data.status === 'OK') allSubs = data.result || []
  }

  const acSubs = allSubs.filter((s) => s.verdict === 'OK')
  const uniqueProblems = new Map()
  const tagsCount = {}
  const ratingDistribution = {}
  const dailyCalendar = {}

  allSubs.forEach((s) => {
    const day = new Date(s.creationTimeSeconds * 1000).toISOString().slice(0, 10)
    if (!dailyCalendar[day]) dailyCalendar[day] = { tries: 0, ac: 0 }
    dailyCalendar[day].tries += 1
    if (s.verdict === 'OK') dailyCalendar[day].ac += 1
  })

  acSubs.forEach((s) => {
    const key = `${s.problem.contestId || 'gym'}-${s.problem.index}`
    if (!uniqueProblems.has(key)) {
      uniqueProblems.set(key, s)
      ;(s.problem.tags || []).forEach((t) => {
        tagsCount[t] = (tagsCount[t] || 0) + 1
      })
      if (s.problem.rating) {
        ratingDistribution[s.problem.rating] = (ratingDistribution[s.problem.rating] || 0) + 1
      }
    }
  })

  const recentSolved = Array.from(uniqueProblems.values()).map((s) => {
    const p = s.problem
    const problemUrl = p.contestId ? `https://codeforces.com/contest/${p.contestId}/problem/${p.index}` : `https://codeforces.com/problemset`
    return {
      id: `cf-${s.id}`,
      platform: 'codeforces',
      title: `${s.problem.name} (${s.problem.contestId}${s.problem.index})`,
      category: (p.tags && p.tags[0]) || 'Problem Solving',
      language: s.programmingLanguage,
      difficulty: p.rating ? `${p.rating}` : '800',
      url: problemUrl,
      solvedAt: new Date(s.creationTimeSeconds * 1000).toISOString(),
    }
  })

  const languages = {}
  allSubs.forEach((s) => {
    let lang = s.programmingLanguage || ''
    if (lang.includes('C++20') || lang.includes('Cpp20')) lang = 'C++20'
    else if (lang.includes('C++23') || lang.includes('Cpp23')) lang = 'C++23'
    else if (lang.includes('C++17') || lang.includes('Cpp17')) lang = 'C++17'
    else if (lang.includes('C++11') || lang.includes('Cpp11')) lang = 'C++11'
    else if (lang.includes('C++') || lang.includes('Cpp')) lang = 'C++20'
    else if (lang.includes('Rust')) lang = 'Rust'
    else if (lang.includes('Python')) lang = 'Python'
    else if (lang.includes('Java')) lang = 'Java'
    if (lang) languages[lang] = (languages[lang] || 0) + 1
  })

  return {
    handle,
    url: `https://codeforces.com/profile/${handle}`,
    rating: userInfo.rating || prev?.rating || 0,
    maxRating: userInfo.maxRating || prev?.maxRating || 0,
    rank: userInfo.rank || prev?.rank || 'unrated',
    maxRank: userInfo.maxRank || prev?.maxRank || 'unrated',
    contestsCount,
    totalSubmissions: allSubs.length || prev?.totalSubmissions || 0,
    totalSolved: uniqueProblems.size || prev?.totalSolved || 0,
    totalAcSubmissions: acSubs.length || prev?.totalAcSubmissions || 0,
    tagsCount,
    ratingDistribution,
    languages,
    dailyCalendar,
    recentSolved,
  }
}

// LeetCode question difficulty & topic metadata fetcher via GraphQL
async function fetchLeetCodeQuestionMetadata(slug) {
  try {
    const res = await fetch('https://leetcode.com/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      },
      body: JSON.stringify({
        query: `query questionData($titleSlug: String!) {
          question(titleSlug: $titleSlug) {
            difficulty
            topicTags {
              name
            }
          }
        }`,
        variables: { titleSlug: slug },
      }),
    })
    if (!res.ok) return null
    const json = await res.json()
    const q = json?.data?.question
    if (!q) return null
    return {
      difficulty: q.difficulty || null,
      category: q.topicTags?.[0]?.name || null,
    }
  } catch {
    return null
  }
}

async function cpLeetCode(username, prevLc = {}) {
  try {
    const [profileRes, solvedRes, acRes] = await Promise.allSettled([
      fetch(`https://alfa-leetcode-api.onrender.com/${username}`),
      fetch(`https://alfa-leetcode-api.onrender.com/${username}/solved`),
      fetch(`https://alfa-leetcode-api.onrender.com/${username}/acSubmission?limit=50`),
    ])

    let ranking = prevLc?.ranking || 0
    if (profileRes.status === 'fulfilled' && profileRes.value.ok) {
      const pJson = await profileRes.value.json()
      if (pJson.ranking) ranking = pJson.ranking
    }

    let easySolved = prevLc?.easySolved || 0
    let mediumSolved = prevLc?.mediumSolved || 0
    let hardSolved = prevLc?.hardSolved || 0
    let totalSolved = prevLc?.totalSolved || 0
    if (solvedRes.status === 'fulfilled' && solvedRes.value.ok) {
      const sJson = await solvedRes.value.json()
      if (sJson.solvedProblem) totalSolved = sJson.solvedProblem
      if (sJson.easySolved) easySolved = sJson.easySolved
      if (sJson.mediumSolved) mediumSolved = sJson.mediumSolved
      if (sJson.hardSolved) hardSolved = sJson.hardSolved
    }

    let recentSolved = []
    const dailyCalendar = {}

    if (acRes.status === 'fulfilled' && acRes.value.ok) {
      const acJson = await acRes.value.json()
      const submissionList = acJson.submission || []

      // Extract existing difficulty cache from previous snapshot
      const metaCache = new Map()
      if (prevLc && Array.isArray(prevLc.recentSolved)) {
        prevLc.recentSolved.forEach((item) => {
          const slug = item.url ? item.url.split('/problems/')[1]?.replace('/', '') : null
          if (slug && item.difficulty && item.difficulty !== '-') {
            metaCache.set(slug, { difficulty: item.difficulty, category: item.category })
          }
        })
      }

      // Fetch metadata for any uncached slugs in parallel
      const uncachedSlugs = [...new Set(submissionList.map((s) => s.titleSlug).filter((slug) => slug && !metaCache.has(slug)))]
      if (uncachedSlugs.length > 0) {
        await Promise.allSettled(
          uncachedSlugs.map(async (slug) => {
            const meta = await fetchLeetCodeQuestionMetadata(slug)
            if (meta) metaCache.set(slug, meta)
          })
        )
      }

      recentSolved = submissionList.map((item) => {
        const langMap = {
          cpp: 'C++20',
          c: 'C',
          csharp: 'C#',
          golang: 'Go',
          python: 'Python',
          python3: 'Python',
          java: 'Java',
          javascript: 'JavaScript',
          typescript: 'TypeScript',
          rust: 'Rust',
          kotlin: 'Kotlin',
          swift: 'Swift',
          ruby: 'Ruby',
          scala: 'Scala',
          php: 'PHP',
          postgresql: 'PostgreSQL',
          mysql: 'MySQL',
          mssql: 'MS SQL',
          oraclesql: 'Oracle SQL',
          pythondata: 'Pandas',
        }
        const rawLang = item.lang || ''
        const lang =
          langMap[rawLang.toLowerCase()] ||
          (rawLang ?
            rawLang.toLowerCase() === 'cpp' ?
              'C++20'
            : rawLang.toUpperCase()
          : 'C++20')
        const solvedAt = new Date(parseInt(item.timestamp, 10) * 1000).toISOString()

        const day = solvedAt.slice(0, 10)
        if (!dailyCalendar[day]) dailyCalendar[day] = { tries: 0, ac: 0 }
        dailyCalendar[day].tries += 1
        dailyCalendar[day].ac += 1

        const meta = metaCache.get(item.titleSlug) || {}
        const isDbLang = ['postgresql', 'mysql', 'mssql', 'oraclesql'].includes(rawLang.toLowerCase())
        const isDbTitle = /table|database|query|join|select|department|employee|salary/i.test(item.title)
        const category = meta.category || (isDbLang || isDbTitle ? 'Database' : 'Algorithms')
        const difficulty = meta.difficulty || '-'

        return {
          id: `lc-${item.timestamp || item.titleSlug}`,
          platform: 'leetcode',
          title: item.title,
          category,
          language: lang,
          difficulty,
          url: `https://leetcode.com/problems/${item.titleSlug}/`,
          solvedAt,
        }
      })
    }

    return {
      handle: username,
      url: `https://leetcode.com/u/${username}`,
      ranking,
      totalSolved,
      easySolved,
      mediumSolved,
      hardSolved,
      dailyCalendar,
      recentSolved,
    }
  } catch (err) {
    console.error('Failed to fetch LeetCode data via API:', err)
    return {
      handle: username,
      url: `https://leetcode.com/u/${username}`,
      ranking: 2367686,
      totalSolved: 59,
      easySolved: 32,
      mediumSolved: 24,
      hardSolved: 3,
      dailyCalendar: {},
      recentSolved: [],
    }
  }
}

async function cpHackerRank(handle, prev = {}) {
  const [badgeRes, scoreRes, chalRes, histRes] = await Promise.allSettled([
    fetch(`https://www.hackerrank.com/rest/hackers/${handle}/badges`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
    fetch(`https://www.hackerrank.com/rest/hackers/${handle}/scores_elo`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
    fetch(`https://www.hackerrank.com/rest/hackers/${handle}/recent_challenges?limit=50&response_version=v2`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    }),
    fetch(`https://www.hackerrank.com/rest/hackers/${handle}/submission_histories`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
  ])

  let badges = []
  if (badgeRes.status === 'fulfilled' && badgeRes.value.ok) {
    const data = await badgeRes.value.json()
    badges = (data.models || [])
      .filter((b) => b.stars > 0 || b.current_points > 0 || b.solved > 0)
      .map((b) => ({
        name: b.badge_name,
        stars: b.stars,
        points: b.current_points,
        solved: b.solved,
        category: b.category_name || b.badge_type,
      }))
  }

  let trackScores = []
  if (scoreRes.status === 'fulfilled' && scoreRes.value.ok) {
    const data = await scoreRes.value.json()
    trackScores = (data || [])
      .filter((t) => t.practice && t.practice.score > 0)
      .map((t) => ({
        name: t.name,
        slug: t.slug,
        score: Math.round(t.practice.score * 100) / 100,
        rank: t.practice.rank,
      }))
  }

  let totalHrSubmissions = prev?.totalSubmissions || 0
  const dailyCalendar = {}
  if (histRes.status === 'fulfilled' && histRes.value.ok) {
    const histData = await histRes.value.json()
    let sum = 0
    for (const [date, count] of Object.entries(histData)) {
      dailyCalendar[date] = { tries: Number(count), ac: 0 }
      sum += Number(count)
    }
    if (sum > 0) totalHrSubmissions = sum
  }

  let recentChallenges = []
  if (chalRes.status === 'fulfilled' && chalRes.value.ok) {
    const data = await chalRes.value.json()
    recentChallenges = (data.models || []).map((c) => {
      const solvedAt = c.created_at || nowIso()
      const titleLower = (c.name || '').toLowerCase()
      const isSql = /weather observation|aggregations|population|salary|salaries|select|join|query|table|station/i.test(titleLower)
      const isJava = /java/i.test(titleLower)
      const isC = /\bin c\b|c program/i.test(titleLower)

      let language = 'C++20'
      let category = 'Algorithms & Problem Solving'
      if (isSql) {
        language = 'SQL'
        category = 'Database / SQL'
      } else if (isJava) {
        language = 'Java'
        category = 'Language Proficiency'
      } else if (isC) {
        language = 'C'
        category = 'Language Proficiency'
      }

      return {
        id: `hr-${c.ch_slug}`,
        platform: 'hackerrank',
        title: c.name,
        category,
        language,
        difficulty: 'Practice',
        url: `https://www.hackerrank.com${c.url}`,
        solvedAt,
      }
    })
  }

  recentChallenges.forEach((c) => {
    if (c.solvedAt) {
      const day = c.solvedAt.slice(0, 10)
      if (!dailyCalendar[day]) dailyCalendar[day] = { tries: 0, ac: 0 }
      dailyCalendar[day].ac += 1
      if (dailyCalendar[day].tries < dailyCalendar[day].ac) {
        dailyCalendar[day].tries = dailyCalendar[day].ac
      }
    }
  })

  const badgeSolvedTotal = badges.reduce((acc, b) => acc + (b.solved || 0), 0) || prev?.totalSolved || 0

  return {
    handle,
    url: `https://www.hackerrank.com/profile/${handle}`,
    totalSolved: badgeSolvedTotal,
    totalSubmissions: totalHrSubmissions,
    badges,
    trackScores,
    dailyCalendar,
    recentSolved: recentChallenges,
  }
}

async function crawlCp() {
  const prevCp = readExisting(CP_FILE)
  const prevPlatforms = (prevCp && prevCp.platforms) || {}

  // Keep the previous snapshot for a platform when the fresh crawl looks
  // degraded (e.g. an upstream API failed and returned empty/fallback data).
  const mergePlatform = (fresh, key) => {
    const prev = prevPlatforms[key]
    if (!fresh) return prev || null
    if (!prev) return fresh
    const freshRecent = (fresh.recentSolved && fresh.recentSolved.length) || 0
    const prevRecent = (prev.recentSolved && prev.recentSolved.length) || 0
    if (freshRecent === 0 && prevRecent > 0) return prev
    if ((fresh.totalSolved || 0) < (prev?.totalSolved || 0)) return prev
    return fresh
  }

  const [tlxRes, cfRes, lcRes, hrRes] = await Promise.allSettled([
    cpTlx(CP_HANDLES.tlx, prevPlatforms.tlx),
    cpCodeforces(CP_HANDLES.codeforces, prevPlatforms.codeforces),
    cpLeetCode(CP_HANDLES.leetcode, prevPlatforms.leetcode),
    cpHackerRank(CP_HANDLES.hackerrank, prevPlatforms.hackerrank),
  ])

  const tlx = mergePlatform(tlxRes.status === 'fulfilled' ? tlxRes.value : null, 'tlx')
  const cf = mergePlatform(cfRes.status === 'fulfilled' ? cfRes.value : null, 'codeforces')
  const lc = mergePlatform(lcRes.status === 'fulfilled' ? lcRes.value : null, 'leetcode')
  const hr = mergePlatform(hrRes.status === 'fulfilled' ? hrRes.value : null, 'hackerrank')

  const combinedHeatmap = {}
  ;[tlx && tlx.dailyCalendar, cf && cf.dailyCalendar, lc && lc.dailyCalendar, hr && hr.dailyCalendar].forEach((cal) => {
    if (!cal) return
    Object.entries(cal).forEach(([day, entry]) => {
      if (!combinedHeatmap[day]) combinedHeatmap[day] = { tries: 0, ac: 0 }
      combinedHeatmap[day].tries += entry.tries || 0
      combinedHeatmap[day].ac += entry.ac || 0
    })
  })

  const recentGlobalFeed = [
    ...((tlx && tlx.recentSolved) || []),
    ...((cf && cf.recentSolved) || []),
    ...((lc && lc.recentSolved) || []),
    ...((hr && hr.recentSolved) || []),
  ].sort((a, b) => new Date(b.solvedAt).getTime() - new Date(a.solvedAt).getTime())

  const totalSolved = ((tlx && tlx.totalSolved) || 0) + ((cf && cf.totalSolved) || 0) + ((lc && lc.totalSolved) || 0) + ((hr && hr.totalSolved) || 0)

  const totalSubmissions =
    ((tlx && tlx.totalSubmissions) || 0) + ((cf && cf.totalSubmissions) || 0) + ((lc && lc.totalSolved) || 0) + ((hr && hr.totalSubmissions) || 0)

  const languageTotals = {}
  if (tlx && tlx.languages) {
    Object.entries(tlx.languages).forEach(([l, cnt]) => {
      let key = l
      if (key === 'Cpp20' || key === 'Cpp' || key === 'C++') key = 'C++20'
      else if (key === 'Cpp17') key = 'C++17'
      else if (key === 'Cpp11') key = 'C++11'
      else if (key === 'Rust2021') key = 'Rust'
      languageTotals[key] = (languageTotals[key] || 0) + Number(cnt || 0)
    })
  }
  if (cf && cf.languages) {
    Object.entries(cf.languages).forEach(([l, cnt]) => {
      languageTotals[l] = (languageTotals[l] || 0) + Number(cnt || 0)
    })
  }
  if (lc && lc.recentSolved) {
    lc.recentSolved.forEach((s) => {
      const l = s.language || 'C++20'
      languageTotals[l] = (languageTotals[l] || 0) + 1
    })
  }
  if (hr && hr.recentSolved) {
    hr.recentSolved.forEach((s) => {
      const l = s.language || 'C++20'
      languageTotals[l] = (languageTotals[l] || 0) + 1
    })
  }

  let topLangName = 'C++20'
  let topLangCount = 0
  Object.entries(languageTotals).forEach(([l, cnt]) => {
    if (cnt > topLangCount) {
      topLangCount = cnt
      topLangName = l
    }
  })

  return {
    meta: { updatedAt: nowIso(), handles: CP_HANDLES },
    overview: {
      totalSolved,
      totalSubmissions,
      activePlatformsCount: 4,
      heatmap: combinedHeatmap,
      topLanguage: {
        name: topLangName,
        count: topLangCount,
      },
    },
    platforms: { tlx, codeforces: cf, leetcode: lc, hackerrank: hr },
    recentGlobalFeed,
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log('Crawling activity data...')

  // Development activity (GitHub + GitLab)
  try {
    console.log('· GitHub...')
    const existingDev = readExisting(DEV_FILE) || {}
    const prevGithub = (existingDev.platforms && existingDev.platforms.github) || {}
    const github = await crawlGithub(prevGithub)
    console.log('· GitLab...')
    const rawGitlab = await crawlGitlab()
    const gitlab = await mergeGitlabWithArchives(rawGitlab)

    const devPayload = {
      meta: { updatedAt: nowIso(), source: 'scheduled-crawl' },
      overview: { ...github.overview, heatmap: combineDevHeatmap(github, gitlab) },
      platforms: { github, gitlab },
    }
    await writeJson(DEV_FILE, devPayload)
  } catch (err) {
    console.error('Failed to crawl development activity — keeping existing file.', err)
  }

  // Competitive programming
  try {
    console.log('· CP platforms (TLX, Codeforces, LeetCode, HackerRank)...')
    const cp = await crawlCp()

    // 1. Accumulate problems into permanent archive (merging with existing so historical LeetCode/HackerRank are preserved)
    const existingProblemsData = readExisting(CP_PROBLEMS_FILE) || {}
    const existingList = Array.isArray(existingProblemsData.problems) ? existingProblemsData.problems : readExisting(CP_FILE)?.recentGlobalFeed || []

    const problemMap = new Map()
    // Insert existing problems first
    existingList.forEach((p) => {
      const key = `${p.platform || ''}::${p.title || p.id}`
      problemMap.set(key, p)
    })
    // Overlay newly crawled problems
    ;(cp.recentGlobalFeed || []).forEach((p) => {
      const key = `${p.platform || ''}::${p.title || p.id}`
      problemMap.set(key, p)
    })

    const mergedProblems = Array.from(problemMap.values()).sort((a, b) => new Date(b.solvedAt).getTime() - new Date(a.solvedAt).getTime())

    const problemsPayload = {
      lastUpdated: nowIso(),
      totalProblems: mergedProblems.length,
      problems: mergedProblems,
    }
    await writeJson(CP_PROBLEMS_FILE, problemsPayload)

    // 2. Write CP overview/summary (retaining full merged feed for rich browsing)
    const summaryPayload = {
      ...cp,
      recentGlobalFeed: mergedProblems,
    }
    await writeJson(CP_FILE, summaryPayload)
  } catch (err) {
    console.error('Failed to crawl CP stats — keeping existing file.', err)
  }

  console.log('Done.')
}

main()
