import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Pool } from 'pg'

const versions = ['001_workspace', '002_moderation_foundation', '003_community_reporting', '004_company_research'] as const
export const latestMigration = versions[versions.length - 1]
const directory = new URL('../../migrations/', import.meta.url)

export async function migrate(pool: Pool, migrations = directory): Promise<void> {
  const tx = await pool.connect()
  try {
    await tx.query('BEGIN')
    await tx.query('SELECT pg_advisory_xact_lock(547018, 1)')
    await tx.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`)
    for (const version of versions) {
      const sql = await readFile(new URL(`${version}.sql`, migrations), 'utf8')
      const checksum = createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex')
      const applied = (await tx.query<{ checksum: string }>('SELECT checksum FROM schema_migrations WHERE version=$1', [version])).rows[0]
      if (applied && applied.checksum !== checksum) throw new Error('An applied migration was edited.')
      if (!applied) {
        await tx.query(sql)
        await tx.query('INSERT INTO schema_migrations(version,checksum) VALUES ($1,$2)', [version, checksum])
      }
    }
    await tx.query('COMMIT')
  } catch (error) {
    await tx.query('ROLLBACK').catch(() => {})
    throw error
  } finally { tx.release() }
}
