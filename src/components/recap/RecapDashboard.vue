<template>
  <div class="recap-dashboard">
    <StatsGrid
      class="recap-top-stats"
      :class="`recap-top-stats--${stats.length}`"
      appearance="dev"
      :items="stats" />

    <ActivityHeatmap
      :weeks="viewModel.heatmaps.activity.weeks"
      :months="viewModel.heatmaps.activity.months"
      :title="copy.activityTitle"
      :countBadge="activityBadge"
      :isId="isId"
      :getMetrics="resolveActivityMetrics" />

    <div class="recap-toggles" role="group" :aria-label="copy.togglesLabel">
      <span class="recap-toggles__title">{{ copy.togglesTitle }}</span>
      <label class="recap-toggle">
        <input v-model="showCpHeatmap" type="checkbox" />
        <span>{{ copy.cpToggle }}</span>
      </label>
      <label class="recap-toggle">
        <input v-model="showDevHeatmap" type="checkbox" />
        <span>{{ copy.devToggle }}</span>
      </label>
    </div>

    <ActivityHeatmap
      v-if="showCpHeatmap"
      :weeks="viewModel.heatmaps.cp.weeks"
      :months="viewModel.heatmaps.cp.months"
      :title="copy.cpTitle"
      :countBadge="cpBadge"
      :isId="isId"
      :getMetrics="resolveCpMetrics" />

    <ActivityHeatmap
      v-if="showDevHeatmap"
      :weeks="viewModel.heatmaps.dev.weeks"
      :months="viewModel.heatmaps.dev.months"
      :title="copy.devTitle"
      :countBadge="devBadge"
      :isId="isId"
      :getMetrics="devHeatmapMetrics" />

    <StatsGrid
      v-if="highlights.length"
      class="recap-highlights"
      appearance="dev"
      :items="highlights" />

    <RecapMonthlyChart
      v-if="viewModel.sections.monthly"
      :points="viewModel.monthly"
      :initialLocale="initialLocale" />

    <RecapBreakdown
      v-if="hasBreakdown"
      :cp="viewModel.cp"
      :devLanguages="viewModel.languages.dev"
      :sections="viewModel.sections"
      :comparison="viewModel.comparison.cpSolved"
      :period="viewModel.period"
      :languageScopes="viewModel.languageScopes"
      :initialLocale="initialLocale" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useLocale } from '../../composables/useLocale'
import { cpHeatmapMetrics } from '../../utils/cp/stats'
import { devHeatmapMetrics, type HeatmapDay, type HeatmapTooltipMetric } from '../../utils/heatmap'
import type { LanguageScope, RecapViewModel } from '../../utils/recap'
import type { StatItem } from '../../types/ui.types'
import ActivityHeatmap from '../shared/ActivityHeatmap.vue'
import StatsGrid from '../shared/StatsGrid.vue'
import RecapBreakdown from './RecapBreakdown.vue'
import RecapMonthlyChart from './RecapMonthlyChart.vue'

const props = defineProps<{
  viewModel: RecapViewModel
  initialLocale?: 'en' | 'id'
}>()

const { isId } = useLocale(props.initialLocale)

const showCpHeatmap = ref(false)
const showDevHeatmap = ref(false)

const copy = computed(() => {
  const id = isId.value
  return {
    activityTitle: id ? 'Kalender Aktivitas' : 'Activity Calendar',
    cpTitle: id ? 'Kalender Competitive Programming' : 'Competitive Programming Calendar',
    devTitle: id ? 'Kalender Aktivitas Development' : 'Development Activity Calendar',
    togglesLabel: id ? 'Tampilkan heatmap detail' : 'Show detailed heatmaps',
    togglesTitle: id ? 'Heatmap detail' : 'Detailed heatmaps',
    cpToggle: id ? 'Competitive Programming' : 'Competitive Programming',
    devToggle: id ? 'Development' : 'Development',
    topLanguage: id ? 'Bahasa Utama' : 'Top Language',
    topLanguageHelper: (cpScope: LanguageScope, devScope: LanguageScope) => {
      if (cpScope === 'period' && devScope === 'period') {
        return id ? 'Teratas di CP dan development' : 'Top in CP and development'
      }
      if (cpScope === 'period') {
        return id ?
            'Teratas di CP dan dev (dev sepanjang waktu)'
          : 'Top in CP and dev (dev is all-time)'
      }
      if (devScope === 'period') {
        return id ?
            'Teratas di CP dan dev (CP sepanjang waktu)'
          : 'Top in CP and dev (CP is all-time)'
      }
      return id ? 'Teratas di CP dan dev (sepanjang waktu)' : 'Top in CP and dev (all-time)'
    },
    cpTopLanguage: id ? 'Bahasa CP' : 'CP Language',
    cpTopLanguageHelper: id ? 'Berdasarkan submisi CP' : 'Based on CP submissions',
    devTopLanguage: id ? 'Bahasa Dev' : 'Dev Language',
    devTopLanguageHelper: (scope: LanguageScope) =>
      scope === 'period' ?
        id ? 'Dari GitLab dan GitHub periode ini'
        : 'From GitLab and GitHub this period'
      : id ? 'Sepanjang waktu di GitLab dan GitHub'
      : 'All-time across GitLab and GitHub',
    cpAccepted: id ? 'Soal Berhasil AC' : 'Problems Accepted',
    cpAcceptedHelper: (tries: number) => (id ? `${tries} percobaan` : `${tries} attempts`),
    devContributions: id ? 'Kontribusi' : 'Contributions',
    devContributionsHelper: (days: number) => (id ? `${days} hari aktif` : `${days} active days`),
    activeDays: id ? 'Hari Aktif' : 'Active Days',
    activeDaysHelper: (streak: number) =>
      id ? `Streak terpanjang: ${streak} hari` : `Longest streak: ${streak} days`,
    activeDaysBadge: (total: number, days: number) => {
      const formattedTotal = total.toLocaleString(id ? 'id-ID' : 'en-US')
      return id ?
          `${formattedTotal} aktivitas · ${days} hari aktif`
        : `${formattedTotal} ${total === 1 ? 'activity' : 'activities'} · ${days} ${days === 1 ? 'active day' : 'active days'}`
    },
    cpBadge: (tries: number, ac: number) => `${tries} ${id ? 'percobaan' : 'tries'} · ${ac} AC`,
    devBadge: (count: number) => `${count} ${id ? 'kontribusi' : 'contributions'}`,
  }
})

const stats = computed<StatItem[]>(() => {
  const summary = props.viewModel.summary
  const cpLanguage = props.viewModel.topLanguages.cp
  const devLanguage = props.viewModel.topLanguages.dev
  const sameTopLanguage = Boolean(cpLanguage && devLanguage && cpLanguage.name === devLanguage.name)

  const languageStats: StatItem[] =
    sameTopLanguage ?
      [
        {
          label: copy.value.topLanguage,
          value: cpLanguage?.name || '—',
          variant: 'amber',
          helper: copy.value.topLanguageHelper(
            props.viewModel.languageScopes.cp,
            props.viewModel.languageScopes.dev
          ),
        },
      ]
    : [
        ...(cpLanguage ?
          [
            {
              label: copy.value.cpTopLanguage,
              value: cpLanguage.name,
              variant: 'amber',
              helper: copy.value.cpTopLanguageHelper,
            },
          ]
        : []),
        ...(devLanguage ?
          [
            {
              label: copy.value.devTopLanguage,
              value: devLanguage.name,
              variant: 'emerald',
              helper: copy.value.devTopLanguageHelper(props.viewModel.languageScopes.dev),
            },
          ]
        : []),
      ]

  return [
    ...languageStats,
    {
      label: copy.value.cpAccepted,
      value: summary.cpAc,
      variant: 'sky',
      helper: copy.value.cpAcceptedHelper(summary.cpTries),
    },
    {
      label: copy.value.devContributions,
      value: summary.devContributions,
      unit: '+',
      variant: 'purple',
      helper: copy.value.devContributionsHelper(props.viewModel.heatmaps.dev.activeDays),
    },
    {
      label: copy.value.activeDays,
      value: summary.activeDays,
      variant: 'purple',
      helper: copy.value.activeDaysHelper(summary.longestStreak),
    },
  ]
})

const activityBadge = computed(() =>
  copy.value.activeDaysBadge(
    props.viewModel.heatmaps.activity.total,
    props.viewModel.summary.activeDays
  )
)
const cpBadge = computed(() =>
  copy.value.cpBadge(props.viewModel.summary.cpTries, props.viewModel.summary.cpAc)
)
const devBadge = computed(() => copy.value.devBadge(props.viewModel.summary.devContributions))

const formatDay = (dateKey: string, withYear = false): string => {
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }
  if (withYear) options.year = 'numeric'
  return new Intl.DateTimeFormat(isId.value ? 'id-ID' : 'en-US', options).format(
    new Date(`${dateKey}T00:00:00.000Z`)
  )
}

const formatRange = (start: string, end: string): string => {
  const sameYear = start.slice(0, 4) === end.slice(0, 4)
  return `${formatDay(start, !sameYear)} – ${formatDay(end, !sameYear)}`
}

const highlights = computed<StatItem[]>(() => {
  const id = isId.value
  const data = props.viewModel.highlights
  const items: StatItem[] = []

  if (data.busiestDay) {
    items.push({
      label: id ? 'Hari Tersibuk' : 'Busiest Day',
      value: formatDay(data.busiestDay.date, true),
      variant: 'amber',
      helper: `${data.busiestDay.count} ${id ? 'aktivitas' : 'activity'}`,
    })
  }
  if (data.longestStreakRange) {
    items.push({
      label: id ? 'Streak Terpanjang' : 'Longest Streak',
      value: `${data.longestStreakRange.length} ${id ? 'hari' : 'days'}`,
      variant: 'emerald',
      helper: formatRange(data.longestStreakRange.start, data.longestStreakRange.end),
    })
  }
  if (data.averagePerActiveDay !== null) {
    items.push({
      label: id ? 'Rata-rata Harian' : 'Daily Average',
      value: `${data.averagePerActiveDay}`,
      variant: 'sky',
      helper: id ? 'per hari aktif' : 'per active day',
    })
  }
  if (data.firstActiveDate && data.lastActiveDate && data.firstActiveDate !== data.lastActiveDate) {
    items.push({
      label: id ? 'Rentang Aktif' : 'Active Span',
      value: formatRange(data.firstActiveDate, data.lastActiveDate),
      variant: 'purple',
    })
  }

  return items
})

const hasBreakdown = computed(
  () =>
    props.viewModel.sections.cpBreakdown ||
    props.viewModel.sections.cpLanguages ||
    props.viewModel.sections.devLanguages
)

const resolveActivityMetrics = (day: HeatmapDay, isIdState: boolean): HeatmapTooltipMetric[] => {
  const metrics: HeatmapTooltipMetric[] = []

  if (day.github && day.github > 0) {
    metrics.push({
      value: day.github,
      label: 'GitHub',
      logo: '/img/stacks/github-dark.svg',
      logoLight: '/img/stacks/github-light.svg',
      color: 'slate',
    })
  }
  if (day.gitlab && day.gitlab > 0) {
    metrics.push({
      value: day.gitlab,
      label: 'GitLab',
      logo: '/img/stacks/gitlab-dark.svg',
      logoLight: '/img/stacks/gitlab-light.svg',
      color: 'orange',
    })
  }
  if (day.ac && day.ac > 0) {
    metrics.push({
      value: day.ac,
      label: 'AC',
      color: 'emerald',
    })
  }
  if (day.tries && day.tries > 0) {
    metrics.push({
      value: day.tries,
      label: isIdState ? 'Try' : 'Tries',
      color: 'amber',
    })
  }

  if (metrics.length === 0) {
    return [
      {
        value: isIdState ? 'Tidak ada aktivitas' : 'No activity',
        color: 'slate',
      },
    ]
  }
  return metrics
}

const resolveCpMetrics = (day: HeatmapDay, isIdState: boolean): HeatmapTooltipMetric[] =>
  cpHeatmapMetrics({ ...day, tries: day.tries ?? 0, ac: day.ac ?? 0 }, isIdState)
</script>

<style scoped>
.recap-dashboard {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  width: 100%;
  min-width: 0;
}

.recap-top-stats {
  grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-template-rows: auto auto auto;
}

.recap-top-stats--4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.recap-top-stats--3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.recap-highlights {
  grid-template-rows: auto auto auto;
}

.recap-top-stats :deep(.stat-card),
.recap-highlights :deep(.stat-card) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: subgrid;
  grid-row: span 3;
  justify-content: stretch;
}

@media (max-width: 1023px) {
  .recap-top-stats,
  .recap-top-stats--4,
  .recap-top-stats--3 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 359px) {
  .recap-top-stats,
  .recap-top-stats--4,
  .recap-top-stats--3 {
    grid-template-columns: minmax(0, 1fr);
  }
}

.recap-toggles {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem 1.25rem;
  padding: 1rem 1.5rem;
  border-radius: var(--radius-2xl);
  background: var(--bg-soft);
}

.recap-toggles__title {
  font-size: var(--type-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
}

.recap-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-size: var(--type-sm);
  color: var(--muted);
  cursor: pointer;
}

.recap-toggle input {
  width: 1rem;
  height: 1rem;
  margin: 0;
  accent-color: var(--color-success);
  cursor: pointer;
}

.recap-toggle input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

:root.light .recap-toggles {
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}

@media (max-width: 767px) {
  .recap-toggles {
    padding: 1rem;
  }
}
</style>
