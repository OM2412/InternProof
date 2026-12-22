import type { Pool, PoolClient } from 'pg'
import { normalizedName } from '../../../contracts/v1/research-validation.ts'
import type { FeedbackRecord, SubjectRef } from '../../../contracts/v1/research.ts'
import { ApiError } from '../application/errors.ts'
import type { ResearchRepository } from '../domain/research.ts'
import { researchViews } from './pg-research-views.ts'
import { publishRevision } from './report-queries.ts'

async function transaction<T>(pool: Pool, work: (tx: PoolClient) => Promise<T>) {
  const tx = await pool.connect()
  try {
    await tx.query('BEGIN')
    const result = await work(tx)
    await tx.query('COMMIT')
    return result
  } catch (error) {
    await tx.query('ROLLBACK').catch(() => {})
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') throw new ApiError('conflict')
    throw error
  } finally { tx.release() }
}

async function exists(tx: PoolClient, ref: SubjectRef) {
  const statement = ref.type === 'company' ? 'SELECT 1 FROM company_profiles WHERE company_id=$1' : 'SELECT 1 FROM public_campaign_catalog WHERE id=$1'
  if (!(await tx.query(statement, [ref.id])).rowCount) throw new ApiError('not_found')
}

async function audit(tx: PoolClient, actor: string, kind: string, id: string, version: number, record: object) {
  await tx.query('INSERT INTO research_versions(kind,entity_id,version,actor_id,record) VALUES($1,$2,$3,$4,$5)', [kind,id,version,actor,JSON.stringify(record)])
}
const feedbackColumns = `id, owner_id, operation_id AS "operationId", kind, body, version, status, note, consented_at AS "createdAt", true AS consent,
  CASE WHEN company_id IS NOT NULL THEN jsonb_build_object('type','company','id',company_id) ELSE jsonb_build_object('type','campaign','id',campaign_id) END AS subject`
type FeedbackRow = FeedbackRecord & { owner_id: string }
const privateFeedback = ({ owner_id: _owner, ...data }: FeedbackRow) => data

export function createResearchRepository(pool: Pool): ResearchRepository {
  return {
    ...researchViews(pool),
    async ready() { return (await pool.query('SELECT 1 FROM schema_migrations WHERE version=$1', ['004_company_research'])).rowCount === 1 },
    saveCompany(actor, id, input) {
      return transaction(pool, async (tx) => {
        if (input.version === 0) await tx.query(`INSERT INTO company_identities(id,normalized_name,display_name) VALUES($1,$2,$3)
          ON CONFLICT(id) DO NOTHING`, [id,normalizedName(input.name), input.name])
        const args = [id, input.name, normalizedName(input.name), input.domain, input.careersUrl, input.aliases]
        const result = input.version === 0
          ? await tx.query(`INSERT INTO company_profiles(company_id,public_name,canonical_name,domain,careers_url,aliases,version) VALUES($1,$2,$3,$4,$5,$6,1)`, args)
          : await tx.query(`UPDATE company_profiles SET public_name=$2,canonical_name=$3,domain=$4,careers_url=$5,aliases=$6,version=version+1,updated_at=now()
            WHERE company_id=$1 AND version=$7`, [...args,input.version])
        if (result.rowCount !== 1) throw new ApiError('conflict')
        await audit(tx,actor,'company',id,input.version+1,{ ...input, version: input.version+1 })
        await publishRevision(tx)
      })
    },
    saveCampaign(actor, id, input) {
      return transaction(pool, async (tx) => {
        const previous = (await tx.query<{ label: string; attribution: string; company: string }>(`SELECT c.public_label AS label,c.attribution,r.company_identity_id AS company
          FROM public_campaign_catalog c JOIN recruitment_campaigns r ON r.id=c.id WHERE c.id=$1 FOR UPDATE OF c`, [id])).rows[0]
        if (input.companyId) await exists(tx, { type: 'company', id: input.companyId })
        if (!previous) {
          if (input.version || !input.companyId) throw new ApiError('invalid')
          await tx.query('INSERT INTO recruitment_campaigns(id,company_identity_id,internal_label) VALUES($1,$2,$3)', [id,input.companyId,id])
          await tx.query('INSERT INTO public_campaign_catalog(id,public_label,attribution) VALUES($1,$2,$3)', [id,input.label,input.attribution])
        }
        const result = input.version === 0 ? await tx.query('INSERT INTO campaign_research(campaign_id,aliases,version) VALUES($1,$2,1)', [id,input.aliases])
          : await tx.query('UPDATE campaign_research SET aliases=$2,version=version+1,updated_at=now() WHERE campaign_id=$1 AND version=$3', [id,input.aliases,input.version])
        if (result.rowCount !== 1) throw new ApiError('conflict')
        if (previous) {
          await tx.query('UPDATE public_campaign_catalog SET public_label=$2,attribution=$3 WHERE id=$1',[id,input.label,input.attribution])
          if (input.companyId) await tx.query('UPDATE recruitment_campaigns SET company_identity_id=$2,updated_at=now() WHERE id=$1',[id,input.companyId])
        }
        await audit(tx,actor,'campaign',id,input.version+1,{ ...input, companyId: input.companyId ?? previous?.company, version: input.version+1,
          ...(input.version === 0 && previous ? { priorCatalog: previous } : {}) })
        await publishRevision(tx)
      })
    },
    saveSource(actor, id, input) {
      return transaction(pool, async (tx) => {
        const { subject } = input
        await exists(tx, subject)
        const previous = input.version ? (await tx.query<{ status: string; report_id: string | null }>('SELECT status,report_id FROM research_sources WHERE id=$1 FOR UPDATE',[id])).rows[0] : undefined
        if (input.reportId && (input.status === 'reviewed' || input.reportId !== previous?.report_id) && !(await tx.query(`SELECT 1 FROM reports WHERE id=$1 AND published_campaign_id=$2 AND operation_id IS NOT NULL AND state IN ('reviewed','corrected') FOR SHARE`, [input.reportId,subject.id])).rowCount) throw new ApiError('invalid')
        const values = [id, subject.type === 'company' ? subject.id : null, subject.type === 'campaign' ? subject.id : null,
          input.category,input.url,input.observedAt,input.status,input.claim,input.domain,input.reportId,input.reviewNote,input.provenance,input.reviewedAt]
        const result = input.version === 0 ? await tx.query(`INSERT INTO research_sources(id,company_id,campaign_id,category,url,observed_at,status,claim,domain,report_id,review_note,provenance,reviewed_at,version)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,1)`, values)
          : await tx.query(`UPDATE research_sources SET category=$4,url=$5,observed_at=$6,status=$7,claim=$8,domain=$9,report_id=$10,review_note=$11,provenance=$12,reviewed_at=$13,version=version+1
          WHERE id=$1 AND company_id IS NOT DISTINCT FROM $2::uuid AND campaign_id IS NOT DISTINCT FROM $3::uuid AND version=$14`, [...values,input.version])
        if (result.rowCount !== 1) throw new ApiError('conflict')
        await audit(tx,actor,'source',id,input.version+1,{ ...input, version: input.version+1 })
        if (previous?.status === 'reviewed' || previous?.status === 'inaccessible' || input.status === 'reviewed' || input.status === 'inaccessible') await publishRevision(tx)
      })
    },
    submitFeedback(owner, input) {
      return transaction(pool, async (tx) => {
        await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [owner])
        const previous = (await tx.query<FeedbackRow>(`SELECT ${feedbackColumns} FROM research_feedback WHERE owner_id=$1 AND operation_id=$2`, [owner,input.operationId])).rows[0]
        if (previous) {
          if (previous.kind !== input.kind || previous.body !== input.body || previous.subject.id !== input.subject.id || previous.subject.type !== input.subject.type) throw new ApiError('conflict')
          return privateFeedback(previous)
        }
        if ((await tx.query(`SELECT 1 FROM research_feedback WHERE owner_id=$1 AND consented_at>=now()-interval '1 day' OFFSET 4 LIMIT 1`, [owner])).rowCount) throw new ApiError('rate_limited')
        await exists(tx, input.subject)
        const result = await tx.query<FeedbackRow>(`INSERT INTO research_feedback(owner_id,operation_id,company_id,campaign_id,kind,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING ${feedbackColumns}`,
          [owner,input.operationId,input.subject.type === 'company' ? input.subject.id : null,input.subject.type === 'campaign' ? input.subject.id : null,input.kind,input.body])
        const record = privateFeedback(result.rows[0]!)
        await audit(tx,owner,'feedback',record.id,record.version,record)
        return record
      })
    },
    async feedback(owner, after) {
      const { rows } = await pool.query<FeedbackRow>(`SELECT ${feedbackColumns} FROM research_feedback
        WHERE ($1::uuid IS NULL OR owner_id=$1) AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT 31`, [owner,after])
      return { items: rows.slice(0,30).map(privateFeedback), next: rows.length > 30 ? rows[29]!.id : null }
    },
    reviewFeedback(actor, id, input) {
      return transaction(pool, async (tx) => {
        const prior = (await tx.query<FeedbackRow>(`SELECT ${feedbackColumns} FROM research_feedback WHERE id=$1 FOR UPDATE`, [id])).rows[0]
        if (!prior) throw new ApiError('not_found')
        if (prior.owner_id === actor) throw new ApiError('forbidden')
        if (prior.status !== 'pending' || prior.version !== input.version) throw new ApiError('conflict')
        const saved = (await tx.query<FeedbackRow>(`UPDATE research_feedback SET status=$2,note=$3,version=version+1 WHERE id=$1 RETURNING ${feedbackColumns}`,
          [id,input.status,input.note])).rows[0]!
        const record = privateFeedback(saved)
        await audit(tx,actor,'feedback',id,record.version,record)
        return record
      })
    },
    async audit(kind, id) {
      return (await pool.query(`SELECT version,actor_id AS actor,recorded_at AS at,record FROM research_versions WHERE kind=$1 AND entity_id=$2 ORDER BY version DESC`, [kind,id])).rows
    },
  }
}
