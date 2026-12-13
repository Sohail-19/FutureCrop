import { i18n } from './index'

export function navigationText(path: string, english: string) {
  return i18n.t('route_' + (path === '/' ? 'dashboard' : path.slice(1).replaceAll('-', '_')), { defaultValue: english })
}
