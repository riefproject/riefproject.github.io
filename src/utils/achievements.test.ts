import { describe, expect, it } from 'vitest'
import { isParticipantAchievement, parseAchievementDateScore, sortAchievements } from './achievements'

describe('isParticipantAchievement', () => {
  it('identifies participant-only achievements in EN and ID', () => {
    expect(isParticipantAchievement({ highlight: { en: 'Participant', id: 'Peserta' } })).toBe(true)
    expect(
      isParticipantAchievement({
        highlight: { en: 'Participant · Senior Division', id: 'Peserta · Divisi Senior' },
      })
    ).toBe(true)
  })

  it('keeps awards, finalists, and OSN contestants in primary tier', () => {
    expect(isParticipantAchievement({ highlight: { en: 'Finalist', id: 'Finalis' } })).toBe(false)
    expect(isParticipantAchievement({ highlight: { en: 'District Contestant', id: 'Peserta Kabupaten' } })).toBe(false)
    expect(
      isParticipantAchievement({
        highlight: {
          en: 'District Champion · Provincial Contestant',
          id: 'Juara Kabupaten · Peserta Provinsi',
        },
      })
    ).toBe(false)
    expect(isParticipantAchievement({})).toBe(false)
  })
})

describe('parseAchievementDateScore', () => {
  it('parses year and ISO date strings into comparable numeric scores', () => {
    expect(parseAchievementDateScore('2026')).toBe(20260000)
    expect(parseAchievementDateScore('2026-11')).toBe(20261100)
    expect(parseAchievementDateScore('2026-11-29')).toBe(20261129)
    expect(parseAchievementDateScore('2026-11-29')).toBeGreaterThan(parseAchievementDateScore('2026-10-25'))
    expect(parseAchievementDateScore('2026')).toBeGreaterThan(parseAchievementDateScore('2025'))
  })
})

describe('sortAchievements', () => {
  it('places participants last while sorting each tier newest-first and preserving tie order', () => {
    const input = [
      { id: 'icpc-2026', date: '2026', highlight: { en: 'Honorable Mention', id: 'Honorable Mention' } },
      { id: 'compfest-2026', date: '2026', highlight: { en: 'Participant', id: 'Peserta' } },
      { id: 'gemastik-2026', date: '2026', highlight: { en: 'Finalist', id: 'Finalis' } },
      { id: 'osn-2022', date: '2022', highlight: { en: 'District Champion', id: 'Juara Kabupaten' } },
      { id: 'osn-2023', date: '2023', highlight: { en: 'District Contestant', id: 'Peserta Kabupaten' } },
      { id: 'old-participant-2024', date: '2024', highlight: { en: 'Participant', id: 'Peserta' } },
      { id: 'icpc-2025', date: '2025', highlight: { en: 'Honorable Mention', id: 'Honorable Mention' } },
    ]

    const sorted = sortAchievements(input).map((x) => x.id)
    expect(sorted).toEqual(['icpc-2026', 'gemastik-2026', 'icpc-2025', 'osn-2023', 'osn-2022', 'compfest-2026', 'old-participant-2024'])
  })
})
