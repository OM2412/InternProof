import { createResearchService } from './application/research-service.ts'
import { createResearchRepository } from './infrastructure/pg-research.ts'
import { manualSourceProvider } from './infrastructure/manual-source-provider.ts'
import { createCommunityService } from './application/community-service.ts'
import { createCommunityRepository } from './infrastructure/pg-community.ts'
import { createSyncService } from './application/sync-service.ts'
import { createServer } from './http/server.ts'
import { readConfig } from './infrastructure/config.ts'
import { createOidcVerifier } from './infrastructure/oidc.ts'
import { createPgRepository } from './infrastructure/pg-repository.ts'
import { createPool } from './infrastructure/pool.ts'

try {
  const { databaseUrl, oidc, origins, host, port, reportsEnabled } = readConfig(process.env)
  const pool = createPool(databaseUrl)
  const community = createCommunityService(createCommunityRepository(pool), reportsEnabled)
  const research = createResearchService(createResearchRepository(pool), manualSourceProvider(), community.available)
  const app = createServer(createSyncService(createPgRepository(pool), createOidcVerifier(oidc)), {
    origins, community, research, log: (entry) => { process.stdout.write(`${JSON.stringify(entry)}\n`) },
  })
  try { await app.listen({ port, host }) } catch (error) { await pool.end(); throw error }
  process.stdout.write(`${JSON.stringify({ event: 'api_listening', port, oidcConfigured: oidc !== null })}\n`)
  let closing = false
  const stop = () => {
    if (closing) return
    closing = true
    void app.close().then(() => pool.end()).catch(() => { process.exitCode = 1 })
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
} catch {
  process.stderr.write('{"event":"api_start_failed","hint":"Check API environment variables and the listen address."}\n')
  process.exitCode = 1
}
