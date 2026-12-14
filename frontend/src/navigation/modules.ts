import type { ModuleId } from '../api/types'
import type { IconName } from '../components/Icon'

type NavigationItem = { path: string; name: string; icon: IconName }

export type ModuleNavigationItem<Id extends ModuleId = ModuleId> = NavigationItem & {
  id: Id
  path: `/${Id}`
  description: string
  capabilities: readonly string[]
}

export const dashboard = { path: '/', name: 'Dashboard', icon: 'dashboard' } as const
export const notFoundTitle = 'Page not found'

const modules = {
  crop: {
    id: 'crop', path: '/crop', name: 'Crop Intelligence', icon: 'crop',
    description: 'Crop recommendations, suitability comparisons, and soil health analysis.',
    capabilities: [
      'Compare ranked crop recommendations for your soil, season, and location.',
      'See which inputs influence each recommendation and why a crop may be suitable.',
      'Interpret soil measurements and review sourced fertilizer guidance.',
    ],
  },
  weather: {
    id: 'weather', path: '/weather', name: 'AgriWeather Intelligence', icon: 'weather',
    description: 'Local forecasts and weather-based guidance for farming activities.',
    capabilities: [
      'Review local hourly and seven-day forecasts, including rainfall and wind.',
      'Assess weather windows for irrigation, sowing, harvesting, spraying, and fertilizer application.',
      'Review soil estimates and weather-based indicators for disease risk and forecast extremes.',
    ],
  },
  market: {
    id: 'market', path: '/market', name: 'Market Intelligence', icon: 'market',
    description: 'Official mandi reports, historical evidence where permitted, and farm financial calculators.',
    capabilities: [
      'Browse verified mandi prices and compare historical and seasonal patterns within a market series.',
      'Review supported price forecasts and their uncertainty ranges.',
      'Compare selling scenarios and estimate profit using your own costs.',
    ],
  },
  schemes: {
    id: 'schemes', path: '/schemes', name: 'Government Schemes Advisor', icon: 'schemes',
    description: 'Find verified agricultural schemes and review eligibility and application steps.',
    capabilities: [
      'Browse verified central and selected state schemes with their last-reviewed dates.',
      'Check published eligibility rules and review potential benefits.',
      'Find required document checklists, application guidance, and official links.',
    ],
  },
  assistant: {
    id: 'assistant', path: '/assistant', name: 'AI Farming Assistant', icon: 'assistant',
    description: 'Ask farming questions and get AI guidance grounded in agricultural sources.',
    capabilities: [
      'Ask questions in Hindi, English, or Hinglish and review citations for factual guidance.',
      'Bring relevant weather, crop, market, and scheme information into the conversation.',
      'Use voice input and spoken answers where your browser supports them.',
    ],
  },
} satisfies { [Id in ModuleId]: ModuleNavigationItem<Id> }

export const moduleNavigation = [modules.weather, modules.crop, modules.market, modules.schemes, modules.assistant]
export const primaryNavigation = [dashboard, ...moduleNavigation]
