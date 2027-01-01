<template>
  <div v-if="hasContent" class="recap-breakdown">
    <section v-if="hasCpDetails" class="recap-panel">
      <h3>{{ copy.cpTitle }}</h3>

      <RecapComparisonChart
        v-if="sections.cpComparison"
        :label="copy.comparisonLabel"
        :current="comparison.current"
        :previous="comparison.previous"
        :currentLabel="currentLabel"
        :previousLabel="previousLabel"
        :deltaText="comparisonDelta"
        :tone="comparisonTone" />

      <div v-if="cp.platforms.length > 1" class="recap-block">
        <span class="recap-block__label">{{ copy.platforms }}</span>
        <div class="recap-platform-list">
          <div v-for="platform in cp.platforms" :key="platform.name" class="recap-platform-row">
            <span class="recap-platform-name">{{ platform.name }}</span>
            <div class="recap-platform-track">
              <div class="recap-platform-fill" :style="{ width: `${platform.percentage}%` }"></div>
            </div>
            <span class="recap-platform-count">{{ platform.count }}</span>
          </div>
        </div>
      </div>
    </section>

    <section v-if="sections.cpLanguages || sections.devLanguages" class="recap-panel">
      <h3>{{ copy.languagesTitle }}</h3>
      <div
        class="recap-languages"
        :class="{ 'recap-languages--split': sections.cpLanguages && sections.devLanguages }">
        <div v-if="sections.cpLanguages" class="recap-language-col">
          <span class="recap-block__label">{{ copy.cpLabel }}</span>
          <LanguageBars
            :languages="cpLanguages"
            :isId="isId"
            :showHeader="false"
            :showPercentage="false" />
        </div>
        <div v-if="sections.devLanguages" class="recap-language-col">
          <span class="recap-block__label">{{ copy.devLabel }}</span>
          <LanguageBars
            :languages="devLanguagesTop"
            :isId="isId"
            :showHeader="false"
            :showPercentage="false" />
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from '../../composables/useLocale'
import type {
  LanguageScope,
  RecapComparison,
  RecapCpStats,
  RecapLanguageStat,
  RecapPeriod,
  RecapSections,
} from '../../utils/recap'
import LanguageBars from '../shared/LanguageBars.vue'
import RecapComparisonChart from './RecapComparisonChart.vue'

const props = defineProps<{
  cp: RecapCpStats
  devLanguages: RecapLanguageStat[]
  sections: RecapSections
  comparison: RecapComparison
  period: RecapPeriod
  languageScopes: { cp: LanguageScope; dev: LanguageScope }
  initialLocale?: 'en' | 'id'
}>()

const { isId } = useLocale(props.initialLocale)

const copy = computed(() => {
  const id = isId.value
  return {
    cpTitle: 'Competitive Programming',
    comparisonLabel: id ? 'Soal Berhasil AC' : 'Problems Accepted',
    platforms: id ? 'Platform' : 'Platforms',
    languagesTitle: id ? 'Bahasa' : 'Languages',
    cpLabel:
      props.languageScopes.cp === 'period' ? 'Competitive Programming'
      : id ? 'Competitive Programming (sepanjang waktu)'
      : 'Competitive Programming (all-time)',
    devLabel:
      props.languageScopes.dev === 'period' ? 'Development'
      : id ? 'Development (sepanjang waktu)'
      : 'Development (all-time)',
  }
})

const hasCpDetails = computed(
  () => props.sections.cpBreakdown && (props.sections.cpComparison || props.cp.platforms.length > 1)
)

const hasContent = computed(
  () => hasCpDetails.value || props.sections.cpLanguages || props.sections.devLanguages
)

const currentLabel = computed(() => {
  if (props.period.mode === 'year' && props.period.year) return String(props.period.year)
  return isId.value ? 'Periode ini' : 'This period'
})

const previousLabel = computed(() => {
  if (props.period.mode === 'year' && props.period.year) return String(props.period.year - 1)
  return isId.value ? 'Tahun lalu' : 'Last year'
})

const comparisonTone = computed<'positive' | 'negative' | 'neutral'>(() => {
  if (props.comparison.delta > 0) return 'positive'
  if (props.comparison.delta < 0) return 'negative'
  return 'neutral'
})

const comparisonDelta = computed(() => {
  const comparison = props.comparison
  const sign = comparison.delta > 0 ? '+' : ''
  if (comparison.percentChange === null) return `${sign}${comparison.delta}`
  return `${sign}${comparison.percentChange}%`
})

const cpLanguages = computed(() => props.cp.languages.slice(0, 5))
const devLanguagesTop = computed(() => props.devLanguages.slice(0, 5))
</script>

<style scoped>
.recap-breakdown {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 1.5rem;
}

.recap-panel {
  --recap-bar: #f59e0b;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1.5rem;
  border-radius: var(--radius-2xl);
  background: var(--bg-soft);
  min-width: 0;
}

.recap-panel h3 {
  margin: 0;
  font-size: var(--type-lg);
  font-weight: 700;
  color: var(--text);
}

.recap-block__label {
  display: block;
  font-size: var(--type-xs);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
}

.recap-block {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.recap-platform-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.recap-platform-row {
  display: grid;
  grid-template-columns: 6rem minmax(0, 1fr) 2rem;
  align-items: center;
  gap: 0.65rem;
  font-size: var(--type-sm);
}

.recap-platform-name {
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recap-platform-track {
  height: 8px;
  border-radius: var(--radius-full);
  background: var(--chip-bg);
  overflow: hidden;
}

.recap-platform-fill {
  height: 100%;
  border-radius: var(--radius-full);
  background: var(--recap-bar);
}

.recap-platform-count {
  text-align: right;
  color: var(--muted);
  font-weight: 700;
}

.recap-languages {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.5rem;
}

.recap-languages--split {
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}

.recap-language-col {
  min-width: 0;
}

.recap-language-col :deep(.mt-8) {
  margin-top: 0.75rem;
}

.recap-language-col :deep(.lang-bar-fill) {
  background: #34d399;
}

:root.light .recap-panel {
  --recap-bar: #d97706;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}

:root.light .recap-language-col :deep(.lang-bar-fill) {
  background: #059669;
}

@media (max-width: 767px) {
  .recap-panel {
    padding: 1rem;
    gap: 0.75rem;
  }
}
</style>
