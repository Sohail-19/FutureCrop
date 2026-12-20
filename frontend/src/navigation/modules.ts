import type { ModuleId } from '../api/types'
import type { IconName } from '../components/Icon'

type NavigationItem = { path: string; name: string; icon: IconName }

export type ModuleNavigationItem<Id extends ModuleId = ModuleId> = NavigationItem & {
  id: Id
  path: `/${Id}`
  description: string
}

export const dashboard = { path: '/', name: 'Dashboard', icon: 'dashboard' } as const
export const notFoundTitle = 'Page not found'

const modules = {
  crop: {
    id: 'crop', path: '/crop', name: 'Crop Intelligence', icon: 'crop',
    description: 'Crop recommendations, suitability comparisons, and soil health analysis.',
  },
  weather: {
    id: 'weather', path: '/weather', name: 'AgriWeather Intelligence', icon: 'weather',
    description: 'Local forecasts and weather-based guidance for farming activities.',
  },
  market: {
    id: 'market', path: '/market', name: 'Market Intelligence', icon: 'market',
    description: 'Official mandi reports, historical evidence where permitted, and farm financial calculators.',
  },
  schemes: {
    id: 'schemes', path: '/schemes', name: 'Government Schemes Advisor', icon: 'schemes',
    description: 'Browse verified schemes, check eligibility, and keep a private shortlist.',
  },
  assistant: {
    id: 'assistant', path: '/assistant', name: 'AI Farming Assistant', icon: 'assistant',
    description: 'Ask farming questions and get AI guidance grounded in agricultural sources.',
  },
} satisfies { [Id in ModuleId]: ModuleNavigationItem<Id> }

export const moduleNavigation = [modules.weather, modules.crop, modules.market, modules.schemes, modules.assistant]
export const primaryNavigation = [dashboard, ...moduleNavigation]
