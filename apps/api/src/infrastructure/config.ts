import type { OidcConfig } from './oidc.ts'

function secureUrl(value: string): URL {
  const url = new URL(value)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (!(url.protocol === 'https:' || (loopback && url.protocol === 'http:')) || url.username || url.password || url.hash || url.search) {
    throw new Error('Use HTTPS, or a loopback HTTP URL for development.')
  }
  return url
}

function allowedOrigin(value: string): string {
  if (/^chrome-extension:\/\/[a-p]{32}$/u.test(value)) return value
  if (secureUrl(value).origin !== value) throw new Error('CORS entries must be exact origins without a path.')
  return value
}

export function readConfig(env: NodeJS.ProcessEnv) {
  if (!env.DATABASE_URL) throw new Error('Set DATABASE_URL before starting the API.')
  const database = new URL(env.DATABASE_URL)
  if (database.protocol !== 'postgres:' && database.protocol !== 'postgresql:') throw new Error('DATABASE_URL must use PostgreSQL.')
  const port = Number(env.PORT || '8787')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set a valid API port.')
  const { OIDC_ISSUER: issuer, OIDC_AUDIENCE: audience, OIDC_JWKS_URL: jwksUrl } = env
  let oidc: OidcConfig | null = null
  if (issuer || audience || jwksUrl) {
    if (!issuer || !audience || !jwksUrl) throw new Error('Set all three OIDC settings or leave them all unset.')
    secureUrl(issuer); secureUrl(jwksUrl)
    oidc = { issuer, audience, jwksUrl, scope: env.OIDC_SYNC_SCOPE || 'internproof:sync', tokenType: env.OIDC_ACCESS_TOKEN_TYPE || 'at+jwt', moderatorScope: env.OIDC_MODERATOR_SCOPE || 'internproof:moderate' }
  }
  const origins = new Set((env.CORS_ORIGINS || '').split(',').map((value) => value.trim()).filter(Boolean).map(allowedOrigin))
  return { databaseUrl: env.DATABASE_URL, port, host: env.HOST || '127.0.0.1', origins, oidc, reportsEnabled: env.ENABLE_COMMUNITY_REPORTS === '1' && oidc !== null }
}
