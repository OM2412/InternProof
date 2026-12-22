import { createRemoteJWKSet, errors, jwtVerify } from 'jose'
import type { JWTVerifyGetKey } from 'jose'
import { ApiError } from '../application/errors.ts'
import type { IdentityVerifier } from '../domain/ports.ts'

export interface OidcConfig { issuer: string; audience: string; jwksUrl: string; scope: string; tokenType: string; moderatorScope?: string }

export function createOidcVerifier(config: OidcConfig | null, key?: JWTVerifyGetKey): IdentityVerifier {
  const keys = config ? (key ?? createRemoteJWKSet(new URL(config.jwksUrl), { timeoutDuration: 3000, cooldownDuration: 30_000 })) : null
  return {
    async verify(token) {
      if (!config || !keys) throw new ApiError('unavailable')
      let payload
      try {
        ({ payload } = await jwtVerify(token, keys, {
          issuer: config.issuer, audience: config.audience, typ: config.tokenType,
          algorithms: ['RS256', 'ES256'], requiredClaims: ['exp', 'iat', 'sub'], maxTokenAge: '1 hour',
        }))
      } catch (error) {
        if (error instanceof errors.JWKSTimeout || !(error instanceof errors.JOSEError)) throw new ApiError('unavailable')
        throw new ApiError('unauthorized')
      }
      if (typeof payload.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/u.test(payload.sub)) throw new ApiError('unauthorized')
      const scopes: unknown[] = typeof payload.scope === 'string' ? payload.scope.split(/\s+/u) : Array.isArray(payload.scp) ? payload.scp : []
      if (!scopes.includes(config.scope)) throw new ApiError('forbidden')
      return { issuer: config.issuer, subject: payload.sub, moderator: !!config.moderatorScope && config.moderatorScope !== config.scope && scopes.includes(config.moderatorScope) }
    },
  }
}
