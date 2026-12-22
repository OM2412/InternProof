import { readConfig } from './config.ts'
import { migrate } from './migrations.ts'
import { createPool } from './pool.ts'

try {
  const pool = createPool(readConfig(process.env).databaseUrl)
  try { await migrate(pool); console.log('PostgreSQL migrations are current.') }
  finally { await pool.end() }
} catch {
  console.error('Could not run migrations. Check database connectivity, permissions, and applied migration checksums.')
  process.exitCode = 1
}
