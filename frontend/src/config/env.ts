type FrontendConfig = Readonly<{
  apiBaseUrl: string
}>

const developmentApiBaseUrl = 'http://127.0.0.1:8000'
const invalidApiBaseUrl = 'Invalid VITE_API_BASE_URL. Use an absolute HTTP(S) URL without credentials, a query, or a fragment.'
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i

export function resolveFrontendConfig(
  value: string | undefined,
  requireHttps: boolean,
): FrontendConfig {
  if (!value) {
    if (requireHttps) {
      throw new Error('VITE_API_BASE_URL is required for production. Configure an explicit HTTPS URL.')
    }
    return { apiBaseUrl: developmentApiBaseUrl }
  }

  if (
    !/^https?:\/\//i.test(value) ||
    /[\s\\?#]/u.test(value) ||
    [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  ) {
    throw new Error(invalidApiBaseUrl)
  }
  const authority = value.slice(value.indexOf('://') + 3).split('/', 1)[0]
  if (!authority || authority.includes('@') || authority.includes('%') || authority.endsWith(':')) {
    throw new Error(invalidApiBaseUrl)
  }

  let url: URL
  let decodedPath: string
  try {
    url = new URL(value)
    decodedPath = decodeURIComponent(url.pathname)
  } catch {
    throw new Error(invalidApiBaseUrl)
  }

  const hostname = url.hostname.replace(/\.$/, '')
  if (url.port === '0' || (
    !hostname.startsWith('[') &&
    (hostname.length > 253 || !hostname.split('.').every((label) => dnsLabel.test(label)))
  )) {
    throw new Error(invalidApiBaseUrl)
  }
  if (requireHttps && url.protocol !== 'https:') {
    throw new Error('VITE_API_BASE_URL must use HTTPS in production.')
  }
  if (/\/api\/v1(?:\/|$)/i.test(decodedPath)) {
    throw new Error('VITE_API_BASE_URL must exclude the /api/v1 route prefix.')
  }

  return { apiBaseUrl: url.origin + url.pathname.replace(/\/+$/, '') }
}

export function getFrontendConfig(): FrontendConfig {
  return resolveFrontendConfig(import.meta.env.VITE_API_BASE_URL, import.meta.env.PROD)
}
