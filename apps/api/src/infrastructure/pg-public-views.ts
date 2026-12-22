import type { Pool } from 'pg'
import type { CampaignActivity, PublicCampaign, PublicSnapshot, ReportCategory } from '../../../contracts/v1/reports.ts'
import type { CommunityRepository } from '../domain/community.ts'

type AggregateRow = {
  revision: string; campaign: string | null; label: string | null; attribution: PublicCampaign['attribution'] | null
  day: string | null; category: ReportCategory | null; reports: string; reporters: string; reviewed: string
}
const count = (row: AggregateRow) => ({ reports: Number(row.reports), uniqueReporters: Number(row.reporters), evidenceReviewed: Number(row.reviewed) })
const replayLimit = 100

export function readPublicViews(pool: Pool): Pick<CommunityRepository, 'catalog' | 'snapshot' | 'revisions'> {
  return {
    async catalog() {
      return (await pool.query<PublicCampaign>('SELECT id,public_label AS label,attribution FROM public_campaign_catalog ORDER BY public_label,id')).rows
    },
    async snapshot(from, to) {
      // One SQL statement: cursor and every projection see the same committed snapshot.
      const { rows } = await pool.query<AggregateRow>(`WITH eligible AS (
        SELECT c.id AS campaign,c.public_label,c.attribution,r.owner_id,r.category,r.evidence_reviewed,(r.created_at AT TIME ZONE 'UTC')::date AS day
        FROM reports r JOIN public_campaign_catalog c ON c.id=r.published_campaign_id
        WHERE r.state IN ('reviewed','corrected') AND r.category <> 'campaign_correction' AND r.operation_id IS NOT NULL
          AND r.created_at >= ($1::date::timestamp AT TIME ZONE 'UTC') AND r.created_at < (($2::date+1)::timestamp AT TIME ZONE 'UTC')
      ), rollup AS (
        SELECT campaign, max(public_label) AS label,max(attribution) AS attribution,to_char(day,'YYYY-MM-DD') AS day,category,
          count(*) AS reports,count(DISTINCT owner_id) AS reporters,count(*) FILTER (WHERE evidence_reviewed) AS reviewed
        FROM eligible GROUP BY GROUPING SETS ((),(category),(day),(campaign),(campaign,category),(campaign,day))
      ) SELECT rollup.*,cursor.revision FROM rollup CROSS JOIN public_aggregate_cursor cursor
        ORDER BY campaign NULLS FIRST,day NULLS FIRST,category NULLS FIRST`, [from, to])
      const total = rows.find((row) => !row.campaign && !row.day && !row.category)
      if (!total) throw new Error('Missing aggregate cursor')
      const result: PublicSnapshot = { revision: Number(total.revision), from, to, totals: count(total), categories: [], trend: [], campaigns: [] }
      const campaigns = new Map<string, CampaignActivity>()
      for (const row of rows) {
        if (row.campaign && !row.category && !row.day && row.attribution !== null && row.label !== null) {
          const campaign = { id: row.campaign, label: row.label, attribution: row.attribution, ...count(row), categories: [], trend: [] }
          campaigns.set(row.campaign, campaign)
          result.campaigns.push(campaign)
        }
        const target = row.campaign ? campaigns.get(row.campaign) : result
        if (row.category) target?.categories.push({ category: row.category, reports: Number(row.reports) })
        if (row.day) target?.trend.push({ day: row.day, reports: Number(row.reports) })
      }
      return result
    },
    async revisions(after) {
      const result = await pool.query<{ head: string; oldest: string | null; revisions: string[] }>(`SELECT revision AS head,
        (SELECT min(revision) FROM public_aggregate_outbox) AS oldest,
        ARRAY(SELECT revision FROM public_aggregate_outbox WHERE revision>$1 ORDER BY revision LIMIT $2) AS revisions
        FROM public_aggregate_cursor WHERE singleton`, [after, replayLimit + 1])
      const row = result.rows[0]
      if (!row) throw new Error('Missing aggregate cursor')
      const head = Number(row.head)
      const reset = after === null || after > head || (after < head && (row.oldest === null || after < Number(row.oldest) - 1)) || row.revisions.length > replayLimit
      return { head, reset, revisions: reset ? [] : row.revisions.map(Number) }
    },
  }
}
