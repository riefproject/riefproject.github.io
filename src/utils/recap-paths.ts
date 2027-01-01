import devData from '../data/dev-activity.json'
import cpData from '../data/cp-data.json'
import { getSortedAchievements, getSortedProjects } from './content-collections'
import { listRecapYears } from './recap'
import type { DevActivityData } from '../types/dev.types'
import type { CpData } from '../types/cp.types'

export interface RecapRouteProps {
  period: string
}

export const getRecapStaticPaths = async () => {
  const [achievements, projects] = await Promise.all([getSortedAchievements(), getSortedProjects()])
  const years = listRecapYears({
    devData: devData as unknown as DevActivityData,
    cpData: cpData as unknown as CpData,
    achievements,
    projects,
  })

  const periods = ['past-year', ...years.map((year) => String(year))]

  return periods.map((period) => ({
    params: { period },
    props: { period } satisfies RecapRouteProps,
  }))
}
