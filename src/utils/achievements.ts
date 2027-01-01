import type { Achievement } from '../types/profile.types'
import { parseHighlightTags } from './tags'

const PARTICIPANT_TAG_RE = /^(participant|peserta)$/i
const DISTINCTION_TAG_RE =
  /\b(champion|winner|juara|medal|medalist|gold|silver|bronze|finalist|finalis|semifinalist|semifinalis|honorable|ranked|qualified|lolos|contestant|top\s+\d|1st|2nd|3rd)\b/i

export function isParticipantAchievement(item: Pick<Achievement, 'highlight'>): boolean {
  const tags = [...parseHighlightTags(item.highlight?.en), ...parseHighlightTags(item.highlight?.id)]
  if (!tags.length) return false
  const hasParticipantTag = tags.some((tag) => PARTICIPANT_TAG_RE.test(tag))
  if (!hasParticipantTag) return false
  return !tags.some((tag) => DISTINCTION_TAG_RE.test(tag))
}

export function parseAchievementDateScore(date?: string): number {
  if (!date) return 0
  const isoMatch = date.match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/)
  if (isoMatch) {
    const year = Number(isoMatch[1])
    const month = isoMatch[2] ? Number(isoMatch[2]) : 0
    const day = isoMatch[3] ? Number(isoMatch[3]) : 0
    return year * 10000 + month * 100 + day
  }
  const yearMatch = date.match(/(\d{4})/)
  return yearMatch ? Number(yearMatch[1]) * 10000 : 0
}

/**
 * Sorts achievements with participant-only records placed last,
 * ordered newest-first within each tier while preserving prior order on ties.
 */
export function sortAchievements<T extends Pick<Achievement, 'date' | 'highlight'>>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      isParticipant: isParticipantAchievement(item) ? 1 : 0,
      dateScore: parseAchievementDateScore(item.date),
    }))
    .sort((a, b) => {
      if (a.isParticipant !== b.isParticipant) return a.isParticipant - b.isParticipant
      if (a.dateScore !== b.dateScore) return b.dateScore - a.dateScore
      return a.index - b.index
    })
    .map((entry) => entry.item)
}
