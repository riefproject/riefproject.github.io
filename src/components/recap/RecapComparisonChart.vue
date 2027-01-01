<template>
  <div class="recap-compare">
    <div class="recap-compare__head">
      <span class="recap-compare__label">{{ label }}</span>
      <strong class="recap-compare__delta" :class="`recap-compare__delta--${tone}`">
        {{ deltaText }}
      </strong>
    </div>

    <div
      class="recap-compare__bars"
      role="img"
      :aria-label="`${label}: ${currentLabel} ${current}, ${previousLabel} ${previous}`">
      <div class="recap-compare__row">
        <span class="recap-compare__name">{{ currentLabel }}</span>
        <div class="recap-compare__track">
          <div
            class="recap-compare__fill recap-compare__fill--current"
            :style="{ width: barWidth(current) }"></div>
        </div>
        <span class="recap-compare__value">{{ current }}</span>
      </div>
      <div class="recap-compare__row">
        <span class="recap-compare__name">{{ previousLabel }}</span>
        <div class="recap-compare__track">
          <div
            class="recap-compare__fill recap-compare__fill--previous"
            :style="{ width: barWidth(previous) }"></div>
        </div>
        <span class="recap-compare__value">{{ previous }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  label: string
  current: number
  previous: number
  currentLabel: string
  previousLabel: string
  deltaText: string
  tone: 'positive' | 'negative' | 'neutral'
}>()

const maxValue = computed(() => Math.max(1, props.current, props.previous))

const barWidth = (value: number): string => {
  if (value <= 0) return '0%'
  return `${Math.max(2, (value / maxValue.value) * 100)}%`
}
</script>

<style scoped>
.recap-compare {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.recap-compare__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
}

.recap-compare__label {
  font-size: var(--type-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
}

.recap-compare__delta {
  font-size: var(--type-xl);
  font-weight: 800;
  line-height: 1;
}

.recap-compare__delta--positive {
  color: var(--color-success);
}

.recap-compare__delta--negative {
  color: var(--color-danger);
}

.recap-compare__delta--neutral {
  color: var(--text);
}

.recap-compare__bars {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.recap-compare__row {
  display: grid;
  grid-template-columns: 5.5rem minmax(0, 1fr) 2.5rem;
  align-items: center;
  gap: 0.65rem;
  font-size: var(--type-sm);
}

.recap-compare__name {
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recap-compare__track {
  height: 8px;
  border-radius: var(--radius-full);
  background: var(--chip-bg);
  overflow: hidden;
}

.recap-compare__fill {
  height: 100%;
  border-radius: var(--radius-full);
  transition: width 0.4s ease;
}

.recap-compare__fill--current {
  background: var(--recap-bar, #f59e0b);
}

.recap-compare__fill--previous {
  background: var(--color-neutral);
  opacity: 0.55;
}

.recap-compare__value {
  text-align: right;
  font-weight: 700;
  color: var(--text);
}

@media (max-width: 480px) {
  .recap-compare__row {
    grid-template-columns: 4.75rem minmax(0, 1fr) 2rem;
    gap: 0.5rem;
  }
}
</style>
