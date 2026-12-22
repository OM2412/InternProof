import pg from 'pg'

export function createPool(databaseUrl: string) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10, connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 15_000, statement_timeout: 5000, lock_timeout: 3000, idle_in_transaction_session_timeout: 5000 })
  pool.on('error', () => { process.stderr.write('{"event":"postgres_idle_connection_error"}\n') })
  return pool
}
