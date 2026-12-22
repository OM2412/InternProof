import { createHash } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import type { ReportDetail, ReportRecord, ReportState } from '../../../contracts/v1/reports.ts'
import type { CommunityRepository } from '../domain/community.ts'
import { canChallenge, canModerate } from '../domain/community.ts'
import { ApiError } from '../application/errors.ts'
import { appendEvent, publishRevision, recordSelect } from './report-queries.ts'
import { readPublicViews } from './pg-public-views.ts'

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const normalized = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')
const pageSize = 30

async function transaction<T>(pool: Pool, work: (tx: PoolClient) => Promise<T>, readOnly = false): Promise<T> {
  const tx = await pool.connect()
  try {
    await tx.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN')
    const result = await work(tx)
    await tx.query('COMMIT')
    return result
  } catch (error) { await tx.query('ROLLBACK').catch(() => {}); throw error }
  finally { tx.release() }
}

async function readRecord(tx: PoolClient, id: string): Promise<ReportRecord> {
  const result = await tx.query<ReportRecord>(recordSelect('r.id=$1'), [id])
  if (!result.rows[0]) throw new ApiError('not_found')
  return result.rows[0]
}

export function createCommunityRepository(pool: Pool): CommunityRepository {
  return {
    ...readPublicViews(pool),
    async ready() { return (await pool.query('SELECT 1 FROM schema_migrations WHERE version=$1', ['003_community_reporting'])).rowCount === 1 },
    async submit(owner, { report, operationId }) {
      return transaction(pool, async (tx) => {
        await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [owner])
        const fingerprint = digest(report)
        const replay = (await tx.query<{ id: string; operation_fingerprint: string }>(
          'SELECT id,operation_fingerprint FROM reports WHERE owner_id=$1 AND operation_id=$2', [owner, operationId])).rows[0]
        if (replay) {
          if (replay.operation_fingerprint !== fingerprint) throw new ApiError('conflict')
          return readRecord(tx, replay.id)
        }
        // Match the same listing and category per account, regardless of reworded evidence.
        const duplicate = digest([report.category, report.opportunityUrl ?? report.publicCampaignId ?? normalized(report.label)])
        if ((await tx.query('SELECT 1 FROM reports WHERE owner_id=$1 AND duplicate_key=$2 AND operation_id IS NOT NULL', [owner, duplicate])).rowCount) throw new ApiError('conflict')
        const rate = await tx.query(`SELECT 1 FROM reports WHERE owner_id=$1 AND operation_id IS NOT NULL
          AND created_at >= now()-interval '1 day' OFFSET 9 LIMIT 1`, [owner])
        // Ten new submissions per rolling day, with successful retries exempt.
        if (rate.rowCount) throw new ApiError('rate_limited')
        if (report.publicCampaignId && !(await tx.query('SELECT 1 FROM public_campaign_catalog WHERE id=$1', [report.publicCampaignId])).rowCount) throw new ApiError('invalid')
        const inserted = await tx.query<{ id: string }>(`INSERT INTO reports(owner_id,state,private_summary,target_kind,target_label,
          opportunity_url,category,evidence_excerpt,submitted_campaign_id,operation_id,operation_fingerprint,duplicate_key,consented_at)
          VALUES ($1,'pending',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now()) RETURNING id`,
        [owner, report.description, report.target, report.label, report.opportunityUrl, report.category, report.evidence, report.publicCampaignId, operationId, fingerprint, duplicate])
        const id = inserted.rows[0]!.id
        await appendEvent(tx, id, 1, owner, 'pending', 'submit')
        return readRecord(tx, id)
      })
    },
    async page(owner, after, filter) {
      const { rows } = await pool.query<ReportRecord>(`${recordSelect(`($1::uuid IS NULL OR r.owner_id=$1) AND ($2::uuid IS NULL OR r.id>$2)
        AND ($3='all' OR r.state=$3 OR ($3='challenged' AND EXISTS (SELECT 1 FROM report_challenges c WHERE c.report_id=r.id AND c.resolved_at IS NULL)))`)}
        ORDER BY r.id LIMIT $4`, [owner, after, filter, pageSize + 1])
      return { items: rows.slice(0, pageSize), next: rows.length > pageSize ? rows[pageSize - 1]!.id : null }
    },
    async detail(owner, id) {
      return transaction(pool, async (tx) => {
        const report = (await tx.query<ReportRecord>(recordSelect('r.id=$1 AND ($2::uuid IS NULL OR r.owner_id=$2)'), [id, owner])).rows[0]
        if (!report) throw new ApiError('not_found')
        const history = (await tx.query<ReportDetail['history'][number]>(`SELECT state, action, note, created_at AS at, published_campaign_id AS "publishedCampaignId", evidence_reviewed AS "evidenceReviewed"
          FROM community_report_events WHERE report_id=$1 ORDER BY version`, [id])).rows
        const challengeOpen = !!(await tx.query('SELECT 1 FROM report_challenges WHERE report_id=$1 AND resolved_at IS NULL', [id])).rowCount
        return { report, history, challengeOpen }
      }, true)
    },
    async challenge(owner, id, input) {
      return transaction(pool, async (tx) => {
        const row = (await tx.query<{ state: ReportState; version: number }>(`SELECT state,version FROM reports
          WHERE id=$1 AND owner_id=$2 AND operation_id IS NOT NULL FOR UPDATE`, [id, owner])).rows[0]
        if (!row) throw new ApiError('not_found')
        if (!canChallenge(row.state, input.kind) || (await tx.query('SELECT 1 FROM report_challenges WHERE report_id=$1 AND resolved_at IS NULL', [id])).rowCount) throw new ApiError('conflict')
        const version = row.version + 1
        await appendEvent(tx, id, version, owner, row.state, input.kind, input.description)
        await tx.query('INSERT INTO report_challenges(report_id,version,kind) VALUES($1,$2,$3)', [id, version, input.kind])
        await tx.query('UPDATE reports SET version=$2,updated_at=now() WHERE id=$1', [id, version])
        return readRecord(tx, id)
      })
    },
    async moderate(actor, id, decision) {
      return transaction(pool, async (tx) => {
        const row = (await tx.query<{ owner_id: string; version: number; category: string; state: ReportState; evidence_excerpt: string | null; published_campaign_id: string | null; evidence_reviewed: boolean }>(
          `SELECT owner_id,version,category,state,evidence_excerpt,published_campaign_id,evidence_reviewed FROM reports WHERE id=$1 AND operation_id IS NOT NULL FOR UPDATE`, [id])).rows[0]
        if (!row) throw new ApiError('not_found')
        if (actor === row.owner_id) throw new ApiError('forbidden')
        if (row.version !== decision.version || !canModerate(row.state, decision.state)) throw new ApiError('conflict')
        if (decision.evidenceReviewed && !row.evidence_excerpt) throw new ApiError('invalid')
        const campaign = decision.publishCampaignId
        if (campaign && (row.category === 'campaign_correction' || !(await tx.query('SELECT 1 FROM public_campaign_catalog WHERE id=$1', [campaign])).rowCount)) throw new ApiError('invalid')
        const version = row.version + 1
        await tx.query(`UPDATE reports SET state=$2,version=$3,updated_at=now(),evidence_reviewed=$4,published_campaign_id=$5 WHERE id=$1`,
          [id, decision.state, version, decision.evidenceReviewed, campaign])
        await appendEvent(tx, id, version, actor, decision.state, 'moderate', decision.note, { campaign, evidenceReviewed: decision.evidenceReviewed })
        if (decision.state !== 'under_review') await tx.query('UPDATE report_challenges SET resolved_at=now() WHERE report_id=$1 AND resolved_at IS NULL', [id])
        if (row.published_campaign_id !== campaign || (campaign && row.evidence_reviewed !== decision.evidenceReviewed)) await publishRevision(tx)
        return readRecord(tx, id)
      })
    },
  }
}
