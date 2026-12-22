import type { PoolClient } from 'pg'
import type { ReportState } from '../../../contracts/v1/reports.ts'

export const reportColumns = `r.id, r.state, r.version, r.target_kind AS target, r.target_label AS label,
  r.opportunity_url AS "opportunityUrl", r.category, r.private_summary AS description, r.evidence_excerpt AS evidence,
  r.submitted_campaign_id AS "publicCampaignId", r.published_campaign_id AS "publishedCampaignId", r.evidence_reviewed AS "evidenceReviewed", r.created_at AS "createdAt", r.updated_at AS "updatedAt"`

export function recordSelect(where: string) {
  return `SELECT ${reportColumns} FROM reports r WHERE r.operation_id IS NOT NULL AND ${where}`
}

export async function appendEvent(tx: PoolClient, id: string, version: number, actor: string, state: ReportState, action: string,
  note?: string, publication?: { campaign: string | null; evidenceReviewed: boolean }) {
  await tx.query(`INSERT INTO community_report_events(report_id,version,actor_id,state,action,note,published_campaign_id,evidence_reviewed)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, version, actor, state, action, note ?? null, publication?.campaign ?? null, publication?.evidenceReviewed ?? false])
}

export async function publishRevision(tx: PoolClient) {
  const head = await tx.query<{ revision: string }>('UPDATE public_aggregate_cursor SET revision=revision+1 WHERE singleton RETURNING revision')
  const revision = head.rows[0]?.revision
  if (!revision) throw new Error('Missing aggregate cursor')
  await tx.query('INSERT INTO public_aggregate_outbox(revision) VALUES ($1)', [revision])
  await tx.query('DELETE FROM public_aggregate_outbox WHERE revision <= $1::bigint - 500', [revision])
}
