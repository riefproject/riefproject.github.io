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

    <div class="recap-chart__body" role="img" :aria-label="copy.title">
      <!-- Y-axis tick labels -->
      <div class="recap-chart__y-axis" aria-hidden="true">
        <span v-for="tick in yAxis.ticks" :key="tick" class="recap-y-tick">{{ tick }}</span>
      </div>

      <!-- Plot area: gridlines + bars -->
      <div class="recap-chart__plot" :class="{ 'has-active': Boolean(activePoint) }">
        <div class="recap-chart__gridlines" aria-hidden="true">
          <span v-for="tick in yAxis.ticks" :key="tick" class="recap-gridline"></span>
        </div>

        <div class="recap-chart__bars">
          <button
            v-for="point in points"
            :key="point.month"
            type="button"
            class="recap-bar-col"
            :class="{ 'is-active': activePoint?.month === point.month }"
            :aria-label="barAriaLabel(point)"
            @mouseenter="showTooltip($event, point)"
            @mouseleave="hideTooltip"
            @focus="showTooltip($event, point)"
            @blur="hideTooltip"
            @click="showTooltip($event, point)">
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
          </button>
        </div>
      </div>

      <!-- Bottom-left spacer + X-axis month labels -->
      <div class="recap-chart__corner" aria-hidden="true"></div>
      <div class="recap-chart__x-axis">
        <span
          v-for="point in points"
          :key="point.month"
          class="recap-bar-label"
          :class="{ 'is-active': activePoint?.month === point.month }">
          {{ monthLabel(point.month) }}
        </span>
      </div>
    </div>

    <Teleport v-if="activePoint" to="body">
      <div
        class="recap-chart-tooltip"
        role="tooltip"
        :style="{ top: `${tooltipPos.top}px`, left: `${tooltipPos.left}px` }">
        <div class="recap-tip__head">
          <span class="recap-tip__month">{{ monthFullLabel(activePoint.month) }}</span>
          <strong class="recap-tip__total">{{ activePoint.total }} {{ copy.activity }}</strong>
        </div>
        <div class="recap-tip__metrics">
          <template v-if="activePoint.total > 0">
            <span v-if="activePoint.dev > 0" class="recap-tip__badge recap-tip__badge--dev">
              <i class="recap-tip__dot recap-tip__dot--dev"></i>
              <strong>{{ activePoint.dev }}</strong>
              <span>{{ copy.dev }}</span>
            </span>
            <span v-if="activePoint.cp > 0" class="recap-tip__badge recap-tip__badge--cp">
              <i class="recap-tip__dot recap-tip__dot--cp"></i>
              <strong>{{ activePoint.cp }}</strong>
              <span>{{ copy.cpShort }}</span>
            </span>
          </template>
          <span v-else class="recap-tip__badge recap-tip__badge--empty">
            {{ copy.noActivity }}
          </span>
        </div>
      </div>
    </Teleport>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useLocale } from '../../composables/useLocale'
import { computeRecapYAxis, type RecapMonthlyActivity } from '../../utils/recap'

const TOOLTIP_GAP_PX = 10
const TOOLTIP_EDGE_PADDING_PX = 115

const props = defineProps<{
  points: RecapMonthlyActivity[]
  initialLocale?: 'en' | 'id'
}>()

const { isId } = useLocale(props.initialLocale)

const activePoint = ref<RecapMonthlyActivity | null>(null)
const tooltipPos = ref({ top: 0, left: 0 })

const copy = computed(() => {
  const id = isId.value
  return {
    title: id ? 'Aktivitas Bulanan' : 'Monthly Activity',
    dev: 'Development',
    cp: 'Competitive Programming',
    cpShort: 'CP',
    activity: id ? 'aktivitas' : 'activity',
    noActivity: id ? 'Tidak ada aktivitas' : 'No activity',
  }
})

const rawMaxTotal = computed(() => Math.max(0, ...props.points.map((point) => point.total)))
const yAxis = computed(() => computeRecapYAxis(rawMaxTotal.value, 4))

const barHeight = (point: RecapMonthlyActivity): string =>
  `${Math.max(3, (point.total / yAxis.value.max) * 100)}%`

const monthDate = (month: string): Date => new Date(`${month}-01T00:00:00.000Z`)

const monthLabel = (month: string): string =>
  new Intl.DateTimeFormat(isId.value ? 'id-ID' : 'en-US', {
    month: 'short',
    timeZone: 'UTC',
  }).format(monthDate(month))

const monthFullLabel = (month: string): string =>
  new Intl.DateTimeFormat(isId.value ? 'id-ID' : 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(monthDate(month))

const barAriaLabel = (point: RecapMonthlyActivity): string => {
  const full = monthFullLabel(point.month)
  if (point.total <= 0) return `${full}: ${copy.value.noActivity}`
  return `${full}: ${point.total} ${copy.value.activity} (${point.dev} ${copy.value.dev}, ${point.cp} ${copy.value.cp})`
}

const showTooltip = (event: MouseEvent | FocusEvent, point: RecapMonthlyActivity) => {
  const target = event.currentTarget as HTMLElement | null
  if (!target) return
  const barEl = target.querySelector('.recap-bar') as HTMLElement | null
  const anchorRect = (barEl ?? target).getBoundingClientRect()
  const rawLeft = anchorRect.left + anchorRect.width / 2
  const clampedLeft =
    typeof window !== 'undefined' ?
      Math.min(
        Math.max(rawLeft, TOOLTIP_EDGE_PADDING_PX),
        Math.max(TOOLTIP_EDGE_PADDING_PX, window.innerWidth - TOOLTIP_EDGE_PADDING_PX)
      )
    : rawLeft

  activePoint.value = point
  tooltipPos.value = {
    top: anchorRect.top - TOOLTIP_GAP_PX,
    left: clampedLeft,
  }
}

const hideTooltip = () => {
  activePoint.value = null
}

onMounted(() => {
  window.addEventListener('scroll', hideTooltip, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', hideTooltip)
})
</script>

<style scoped>
.recap-chart {
  --recap-dev: #34d399;
  --recap-cp: #f59e0b;
  --recap-plot-height: 9.5rem;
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

.recap-chart__body {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: var(--recap-plot-height) auto;
  column-gap: 0.65rem;
  row-gap: 0.45rem;
  align-items: stretch;
}

.recap-chart__y-axis {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-end;
  height: var(--recap-plot-height);
  user-select: none;
}

.recap-y-tick {
  font-size: 0.7rem;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}

.recap-chart__plot {
  position: relative;
  height: var(--recap-plot-height);
  min-width: 0;
}

.recap-chart__gridlines {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  pointer-events: none;
}

.recap-gridline {
  display: block;
  width: 100%;
  border-top: 1px dashed var(--border);
  opacity: 0.75;
}

.recap-gridline:last-child {
  border-top-style: solid;
  opacity: 1;
}

.recap-chart__bars {
  position: relative;
  z-index: 1;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 0.35rem;
  height: 100%;
  align-items: end;
}

.recap-bar-col {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  width: 100%;
  height: 100%;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  cursor: pointer;
  min-width: 0;
  transition: background 0.15s ease;
}

.recap-bar-col:hover,
.recap-bar-col:focus-visible,
.recap-bar-col.is-active {
  background: var(--surface-muted);
  outline: none;
}

.recap-bar-col:focus-visible {
  box-shadow: inset 0 0 0 1px var(--border);
}

.recap-bar-track {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  width: 100%;
  height: 100%;
}

.recap-bar {
  display: flex;
  flex-direction: column-reverse;
  width: 100%;
  max-width: 1.5rem;
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
  overflow: hidden;
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;
}

.recap-chart__plot.has-active .recap-bar {
  opacity: 0.45;
}

.recap-chart__plot.has-active .recap-bar-col.is-active .recap-bar {
  opacity: 1;
  transform: scaleX(1.06);
}

.recap-bar__seg {
  flex-basis: 0;
  min-height: 2px;
}

.recap-chart__x-axis {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 0.35rem;
  min-width: 0;
}

.recap-bar-label {
  text-align: center;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--type-xs);
  color: var(--muted);
  transition: color 0.15s ease;
}

.recap-bar-label.is-active {
  color: var(--text);
  font-weight: 600;
}

:root.light .recap-chart {
  --recap-dev: #059669;
  --recap-cp: #d97706;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}

@media (max-width: 767px) {
  .recap-chart {
    --recap-plot-height: 7.5rem;
    padding: 1rem;
    gap: 0.75rem;
  }

  .recap-chart__body {
    column-gap: 0.45rem;
  }

  .recap-y-tick {
    font-size: 0.65rem;
  }
}

.recap-chart-tooltip {
  position: fixed;
  z-index: 99999;
  transform: translate(-50%, -100%);
  pointer-events: none;
  background: var(--bg-soft, #141414);
  border: 1px solid var(--border, rgba(255, 255, 255, 0.15));
  border-radius: var(--radius-md);
  padding: 0.5rem 0.75rem;
  box-shadow:
    0 10px 25px -5px rgba(0, 0, 0, 0.5),
    0 8px 10px -6px rgba(0, 0, 0, 0.5);
  font-size: var(--type-sm);
  white-space: nowrap;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  animation: recapTooltipFadeIn 0.12s ease-out;
}

@keyframes recapTooltipFadeIn {
  from {
    opacity: 0;
    transform: translate(-50%, -90%);
  }
  to {
    opacity: 1;
    transform: translate(-50%, -100%);
  }
}

.recap-tip__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: var(--type-xs);
  border-bottom: 1px solid var(--border, rgba(255, 255, 255, 0.08));
  padding-bottom: 0.25rem;
}

.recap-tip__month {
  color: var(--muted, #a3a3a3);
  font-weight: 500;
}

.recap-tip__total {
  color: var(--text, #ededed);
  font-weight: 700;
}

.recap-tip__metrics {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.recap-tip__badge {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.15rem 0.45rem;
  border-radius: var(--radius-sm);
  font-size: var(--type-xs);
  font-weight: 500;
}

.recap-tip__badge strong {
  font-weight: 700;
}

.recap-tip__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.recap-tip__badge--dev {
  background: rgba(16, 185, 129, 0.15);
  color: #34d399;
  border: 1px solid rgba(16, 185, 129, 0.3);
}

.recap-tip__dot--dev {
  background: #34d399;
}

.recap-tip__badge--cp {
  background: rgba(251, 191, 36, 0.15);
  color: #fbbf24;
  border: 1px solid rgba(251, 191, 36, 0.3);
}

.recap-tip__dot--cp {
  background: #fbbf24;
}

.recap-tip__badge--empty {
  background: rgba(255, 255, 255, 0.08);
  color: #a3a3a3;
  border: 1px solid rgba(255, 255, 255, 0.15);
}

:root.light .recap-chart-tooltip {
  background: #ffffff;
  border-color: #e2e8f0;
  box-shadow:
    0 10px 25px -5px rgba(0, 0, 0, 0.1),
    0 8px 10px -6px rgba(0, 0, 0, 0.05);
}

:root.light .recap-tip__head {
  border-color: #f1f5f9;
}

:root.light .recap-tip__month {
  color: #64748b;
}

:root.light .recap-tip__total {
  color: #0f172a;
}

:root.light .recap-tip__badge--dev {
  background: #ecfdf5;
  color: #047857;
  border-color: #a7f3d0;
}

:root.light .recap-tip__dot--dev {
  background: #059669;
}

:root.light .recap-tip__badge--cp {
  background: #fffbeb;
  color: #b45309;
  border-color: #fde68a;
}

:root.light .recap-tip__dot--cp {
  background: #d97706;
}

:root.light .recap-tip__badge--empty {
  background: #f8fafc;
  color: #64748b;
  border-color: #cbd5e1;
}
</style>
