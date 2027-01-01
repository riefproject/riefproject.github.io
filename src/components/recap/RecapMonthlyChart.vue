<template>
  <section class="recap-chart">
    <div class="recap-chart__head">
      <h3>{{ copy.title }}</h3>
      <div class="recap-chart__legend">
        <span class="recap-legend-item">
          <i class="recap-legend-dot recap-legend-dot--dev"></i>
          {{ copy.dev }}
        </span>
        <span class="recap-legend-item">
          <i class="recap-legend-dot recap-legend-dot--cp"></i>
          {{ copy.cp }}
        </span>
      </div>
    </div>

    <div class="recap-chart__bars" role="img" :aria-label="copy.title">
      <div
        v-for="point in points"
        :key="point.month"
        class="recap-bar-col"
        :title="barTitle(point)">
        <div class="recap-bar-track">
          <div v-if="point.total > 0" class="recap-bar" :style="{ height: barHeight(point) }">
            <div
              v-if="point.dev > 0"
              class="recap-bar__seg recap-bar__seg--dev"
              :style="{ flexGrow: point.dev }"></div>
            <div
              v-if="point.cp > 0"
              class="recap-bar__seg recap-bar__seg--cp"
              :style="{ flexGrow: point.cp }"></div>
          </div>
        </div>
        <span class="recap-bar-label">{{ monthLabel(point.month) }}</span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from '../../composables/useLocale'
import type { RecapMonthlyActivity } from '../../utils/recap'

const props = defineProps<{
  points: RecapMonthlyActivity[]
  initialLocale?: 'en' | 'id'
}>()

const { isId } = useLocale(props.initialLocale)

const copy = computed(() => {
  const id = isId.value
  return {
    title: id ? 'Aktivitas Bulanan' : 'Monthly Activity',
    dev: 'Development',
    cp: 'Competitive Programming',
    activity: id ? 'aktivitas' : 'activity',
  }
})

const maxTotal = computed(() => Math.max(1, ...props.points.map((point) => point.total)))

const barHeight = (point: RecapMonthlyActivity): string =>
  `${Math.max(4, (point.total / maxTotal.value) * 100)}%`

const monthDate = (month: string): Date => new Date(`${month}-01T00:00:00.000Z`)

const monthLabel = (month: string): string =>
  new Intl.DateTimeFormat(isId.value ? 'id-ID' : 'en-US', {
    month: 'short',
    timeZone: 'UTC',
  }).format(monthDate(month))

const barTitle = (point: RecapMonthlyActivity): string => {
  const full = new Intl.DateTimeFormat(isId.value ? 'id-ID' : 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(monthDate(point.month))
  return `${full}: ${point.total} ${copy.value.activity}`
}
</script>

<style scoped>
.recap-chart {
  --recap-dev: #34d399;
  --recap-cp: #f59e0b;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1.5rem;
  border-radius: var(--radius-2xl);
  background: var(--bg-soft);
}

.recap-chart__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.recap-chart__head h3 {
  margin: 0;
  font-size: var(--type-lg);
  font-weight: 700;
  color: var(--text);
}

.recap-chart__legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  font-size: var(--type-xs);
  color: var(--muted);
}

.recap-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}

.recap-legend-dot {
  width: 0.55rem;
  height: 0.55rem;
  border-radius: var(--radius-full);
  display: inline-block;
}

.recap-legend-dot--dev,
.recap-bar__seg--dev {
  background: var(--recap-dev);
}

.recap-legend-dot--cp,
.recap-bar__seg--cp {
  background: var(--recap-cp);
}

.recap-chart__bars {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 0.35rem;
  align-items: end;
}

.recap-bar-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.35rem;
  min-width: 0;
}

.recap-bar-track {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  width: 100%;
  height: 8rem;
}

.recap-bar {
  display: flex;
  flex-direction: column-reverse;
  width: 100%;
  max-width: 1.5rem;
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.recap-bar__seg {
  flex-basis: 0;
  min-height: 2px;
}

.recap-bar-label {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--type-xs);
  color: var(--muted);
}

:root.light .recap-chart {
  --recap-dev: #059669;
  --recap-cp: #d97706;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}

@media (max-width: 767px) {
  .recap-chart {
    padding: 1rem;
    gap: 0.75rem;
  }

  .recap-bar-track {
    height: 6.5rem;
  }
}
</style>
