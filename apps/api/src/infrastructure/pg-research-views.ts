import type { Pool, PoolClient } from 'pg'
import type { CampaignProfile, CompanyProfile, PrivateSource, SubjectRef } from '../../../contracts/v1/research.ts'
import type { ResearchRepository } from '../domain/research.ts'
import { domainConflicts, projectSource } from '../domain/research.ts'
import { ApiError } from '../application/errors.ts'

type Query = Pool | PoolClient
const companyColumns = `p.company_id AS id,p.public_name AS name,p.domain,p.careers_url AS "careersUrl",p.aliases,p.version,
  CASE WHEN (SELECT count(DISTINCT s.domain) FROM research_sources s WHERE s.company_id=p.company_id AND s.status='reviewed' AND s.claim='official_domain') > 1
    THEN 'conflicting_sources'
    WHEN EXISTS (SELECT 1 FROM research_sources s WHERE s.company_id=p.company_id AND s.status='reviewed' AND s.claim='official_domain' AND s.domain=p.domain)
    THEN 'source_supported' ELSE 'unverified' END AS verification`
const campaignColumns = `c.id,c.public_label AS label,c.attribution,coalesce(r.aliases,'{}') AS aliases,coalesce(r.version,0) AS version,
  CASE WHEN p.company_id IS NOT NULL THEN jsonb_build_object('id',p.company_id,'name',p.public_name,'domain',p.domain) END AS company`
const campaignJoins = `FROM public_campaign_catalog c JOIN recruitment_campaigns a ON a.id=c.id
  LEFT JOIN company_profiles p ON p.company_id=a.company_identity_id LEFT JOIN campaign_research r ON r.campaign_id=c.id`

async function readSources(db: Query, ref: SubjectRef, publicOnly = false) {
  const key = ref.type === 'company' ? 's.company_id' : 's.campaign_id'
  const { rows } = await db.query<PrivateSource>(`SELECT s.id,s.version,s.category,s.url,s.status,s.claim,s.domain,s.report_id AS "reportId", s.review_note AS "reviewNote",s.provenance,
      to_char(s.observed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "observedAt",s.reviewed_at AS "reviewedAt"
    FROM research_sources s WHERE ${key}=$1 ${publicOnly ? `AND s.status IN ('reviewed','inaccessible') AND
      (s.category<>'community' OR EXISTS (SELECT 1 FROM reports r WHERE r.id=s.report_id AND r.published_campaign_id=s.campaign_id
        AND r.state IN ('reviewed','corrected') AND r.operation_id IS NOT NULL AND r.category<>'campaign_correction'))` : ''}
    ORDER BY s.observed_at DESC,s.id`, [ref.id])
  return rows.map((row) => ({ ...row, subject: ref }))
}

export function researchViews(pool: Pool): Pick<ResearchRepository, 'directory' | 'detail' | 'sources'> {
  return {
    async directory(search) {
      const match = `%${search.replace(/[\\%_]/gu, (part) => `\\${part}`)}%`
      const [companies, campaigns] = await Promise.all([
        pool.query<CompanyProfile>(`SELECT ${companyColumns} FROM company_profiles p WHERE p.public_name ILIKE $1 OR p.domain ILIKE $1
          OR EXISTS(SELECT 1 FROM unnest(p.aliases) AS name WHERE name ILIKE $1) ORDER BY p.public_name,p.company_id LIMIT 51`, [match]),
        pool.query<CampaignProfile>(`SELECT ${campaignColumns} ${campaignJoins} WHERE c.public_label ILIKE $1 OR p.public_name ILIKE $1 OR p.domain ILIKE $1
          OR EXISTS(SELECT 1 FROM unnest(r.aliases) AS name WHERE name ILIKE $1) ORDER BY c.public_label,c.id LIMIT 51`, [match]),
      ])
      return { companies: companies.rows.slice(0,50), campaigns: campaigns.rows.slice(0,50), limited: companies.rows.length > 50 || campaigns.rows.length > 50 }
    },
    sources: (ref) => readSources(pool, ref),
    async detail(ref) {
      const tx = await pool.connect()
      try {
        await tx.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
        const sources = (await readSources(tx, ref, true)).map(projectSource)
        const company = ref.type === 'company' ? (await tx.query<CompanyProfile>(`SELECT ${companyColumns} FROM company_profiles p WHERE p.company_id=$1`, [ref.id])).rows[0] : undefined
        const campaign = ref.type === 'campaign' ? (await tx.query<CampaignProfile>(`SELECT ${campaignColumns} ${campaignJoins} WHERE c.id=$1`, [ref.id])).rows[0] : undefined
        if (!company && !campaign) throw new ApiError('not_found')
        const related = company ? (await tx.query<CampaignProfile>(`SELECT ${campaignColumns} ${campaignJoins} WHERE a.company_identity_id=$1 ORDER BY c.public_label,c.id LIMIT 50`, [company.id])).rows : []
        const official = campaign?.company ? (await readSources(tx, { type: 'company', id: campaign.company.id }, true)).map(projectSource) : []
        const conflicts = company ? domainConflicts(sources) : domainConflicts(official, sources)
        await tx.query('COMMIT')
        return { company, campaign, campaigns: related, sources, conflicts }
      } catch (error) { await tx.query('ROLLBACK').catch(() => {}); throw error }
      finally { tx.release() }
    },
  }
}
