import { readConfig } from './config.ts'
import { migrate } from './migrations.ts'
import { createPool } from './pool.ts'

try {
  const pool = createPool(readConfig(process.env).databaseUrl)

  try {
    await migrate(pool)
    console.log('PostgreSQL migrations are current.')
  } finally {
    await pool.end()
  }
} catch (error: unknown) {
  const err = error instanceof Error ? error : new Error(String(error))

  const errorCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : undefined

  let safeMessage = err.message
  const databaseUrl = process.env.DATABASE_URL

  if (databaseUrl) {
    safeMessage = safeMessage.replaceAll(databaseUrl, '[DATABASE_URL REDACTED]')
  }

  safeMessage = safeMessage.replace(
    /(postgres(?:ql)?:\/\/)[^@\s]+@/gi,
    '$1[REDACTED]@'
  )

  console.error(
    JSON.stringify({
      event: 'migration_failed',
      error_name: err.name,
      error_code: errorCode,
      message: safeMessage
    })
  )

  process.exitCode = 1
}
