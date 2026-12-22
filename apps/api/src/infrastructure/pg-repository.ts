import { createHash } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import type { ApplicationCopy, Copy, Mutation, Receipt, Resource, ScanCopy } from '../../../contracts/v1/contracts.ts'
import type { Repository } from '../domain/ports.ts'
import { latestMigration } from './migrations.ts'

type Metadata = { id: string; version: number; deleted: boolean; updated_at: Date }
type Replay = Metadata & { fingerprint: string }
const pageSize = 50
const receipt = (row: Metadata): Receipt => ({ id: row.id, version: row.version, deleted: row.deleted, updatedAt: row.updated_at.toISOString() })

const joins = {
  applications: `JOIN applications a ON (a.owner_id,a.id)=(s.owner_id,s.id)`,
  scans: `JOIN scan_results r ON (r.owner_id,r.id)=(s.owner_id,s.id)
    LEFT JOIN evidence_spans e ON (e.owner_id,e.scan_id)=(s.owner_id,s.id) AND e.ordinal=0`,
}
const projections = {
  applications: `jsonb_build_object('company',a.company,'position',a.position,'status',a.status,'deadline',to_char(a.deadline,'YYYY-MM-DD'),'archived',a.archived)`,
  scans: `jsonb_build_object('kind',r.kind,'evidence',CASE WHEN e.scan_id IS NULL THEN NULL ELSE
    jsonb_build_object('text',e.excerpt,'start',e.start_offset,'end',e.end_offset) END)`,
}

async function saveApplication(tx: PoolClient, owner: string, id: string, data: ApplicationCopy, version: number) {
  const previous = (await tx.query<{ status: string }>('SELECT status FROM applications WHERE owner_id=$1 AND id=$2', [owner, id])).rows[0]?.status
  await tx.query(`INSERT INTO applications (owner_id,id,company,position,status,deadline,archived) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (owner_id,id) DO UPDATE SET company=EXCLUDED.company,position=EXCLUDED.position,status=EXCLUDED.status,
    deadline=EXCLUDED.deadline,archived=EXCLUDED.archived`, [owner, id, data.company, data.position, data.status, data.deadline, data.archived])
  if (previous !== data.status) await tx.query(`INSERT INTO application_status_history (owner_id,application_id,version,previous_status,status)
    VALUES ($1,$2,$3,$4,$5)`, [owner, id, version, previous ?? null, data.status])
}

async function saveScan(tx: PoolClient, owner: string, id: string, data: ScanCopy) {
  await tx.query(`INSERT INTO scan_results(owner_id,id,kind) VALUES ($1,$2,$3)
    ON CONFLICT(owner_id,id) DO UPDATE SET kind=EXCLUDED.kind`, [owner, id, data.kind])
  await tx.query('DELETE FROM evidence_spans WHERE owner_id=$1 AND scan_id=$2', [owner, id])
  if (data.evidence) await tx.query(`INSERT INTO evidence_spans(owner_id,scan_id,ordinal,excerpt,start_offset,end_offset)
    VALUES ($1,$2,0,$3,$4,$5)`, [owner, id, data.evidence.text, data.evidence.start, data.evidence.end])
}

export function createPgRepository(pool: Pool): Repository {
  return {
    async ready() {
      const result = await pool.query('SELECT 1 FROM schema_migrations WHERE version=$1', [latestMigration])
      return result.rowCount === 1
    },
    async account({ issuer, subject }) {
      const added = await pool.query<{ id: string }>('INSERT INTO users(issuer,subject) VALUES ($1,$2) ON CONFLICT (issuer,subject) DO NOTHING RETURNING id', [issuer, subject])
      const user = added.rows[0] ?? (await pool.query<{ id: string }>('SELECT id FROM users WHERE issuer=$1 AND subject=$2', [issuer, subject])).rows[0]
      if (!user) throw new Error('Account could not be created')
      return user
    },
    async list(owner, resource, after) {
      const rows = (await pool.query(`SELECT s.id,s.version,s.deleted,s.updated_at,${projections[resource]} AS data
        FROM sync_records s ${joins[resource]} WHERE s.owner_id=$1 AND s.resource=$2 AND NOT s.deleted
        AND ($3::uuid IS NULL OR s.id>$3) ORDER BY s.id LIMIT $4`, [owner, resource, after, pageSize + 1])).rows
      const items = rows.slice(0, pageSize).map((row) => ({ ...receipt(row), data: row.data }))
      return { items, next: rows.length > pageSize ? items.at(-1)!.id : null }
    },
    async get<R extends Resource>(owner: string, resource: R, id: string): Promise<Copy<R> | null> {
      const row = (await pool.query(`SELECT s.id,s.version,s.deleted,s.updated_at,${projections[resource]} AS data
        FROM sync_records s ${joins[resource]} WHERE s.owner_id=$1 AND s.resource=$2 AND s.id=$3 AND NOT s.deleted`, [owner, resource, id])).rows[0]
      return row ? { ...receipt(row), data: row.data } : null
    },
    async mutate<R extends Resource>(owner: string, resource: R, id: string, mutation: Mutation<R>) {
      const tx = await pool.connect()
      try {
        await tx.query('BEGIN')
        await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [owner])
        const fingerprint = createHash('sha256').update(JSON.stringify(mutation)).digest('hex')
        const replay = (await tx.query<Replay>(`SELECT record_id AS id,version,deleted,created_at AS updated_at,fingerprint
          FROM sync_mutations WHERE owner_id=$1 AND resource=$2 AND record_id=$3 AND mutation_id=$4`, [owner, resource, id, mutation.mutationId])).rows[0]
        const prior = (await tx.query<Metadata>('SELECT id,version,deleted,updated_at FROM sync_records WHERE owner_id=$1 AND resource=$2 AND id=$3', [owner, resource, id])).rows[0]
        if (replay || (prior?.version ?? 0) !== mutation.expectedVersion) {
          await tx.query('COMMIT')
          if (replay?.fingerprint === fingerprint) return { receipt: receipt(replay) }
          return { conflict: true as const, current: prior && receipt(prior) }
        }
        const version = (prior?.version ?? 0) + 1
        const deleted = mutation.data === null
        const row = (await tx.query<Metadata>(`INSERT INTO sync_records(owner_id,resource,id,version,deleted) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (owner_id,resource,id) DO UPDATE SET version=EXCLUDED.version,deleted=EXCLUDED.deleted,updated_at=clock_timestamp()
          RETURNING id,version,deleted,updated_at`, [owner, resource, id, version, deleted])).rows[0]!
        if (mutation.data === null) {
          const table = resource === 'applications' ? 'applications' : 'scan_results'
          await tx.query(`DELETE FROM ${table} WHERE owner_id=$1 AND id=$2`, [owner, id])
        } else if (resource === 'applications') await saveApplication(tx, owner, id, mutation.data as ApplicationCopy, version)
        else await saveScan(tx, owner, id, mutation.data as ScanCopy)
        await tx.query(`INSERT INTO sync_mutations(owner_id,resource,record_id,mutation_id,fingerprint,version,deleted,created_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [owner, resource, id, mutation.mutationId, fingerprint, version, deleted, row.updated_at])
        await tx.query(`INSERT INTO audit_events(actor_id,resource,resource_id,action) VALUES ($1,$2,$3,$4)`, [owner, resource, id, deleted ? 'delete' : prior ? 'update' : 'create'])
        await tx.query('COMMIT')
        return { receipt: receipt(row) }
      } catch (error) {
        await tx.query('ROLLBACK').catch(() => {})
        throw error
      } finally { tx.release() }
    },
  }
}
