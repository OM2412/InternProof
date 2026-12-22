import { readConfig } from './config.ts'
import { createPool } from './pool.ts'

try {
  if (process.env.ALLOW_SYNTHETIC_SEED !== '1' || process.env.NODE_ENV === 'production') throw new Error('Synthetic seeding is disabled.')
  const { databaseUrl } = readConfig(process.env)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(databaseUrl).hostname)) throw new Error('Only loopback fixtures are supported.')
  const pool = createPool(databaseUrl)
  try {
    await pool.query(`WITH company AS (
      INSERT INTO company_identities(normalized_name,display_name) VALUES ('synthetic-recruitment-lab','Synthetic Recruitment Lab')
      ON CONFLICT(normalized_name) DO UPDATE SET display_name=EXCLUDED.display_name RETURNING id
    ) INSERT INTO recruitment_campaigns(company_identity_id,internal_label)
      SELECT id,'Synthetic training example' FROM company ON CONFLICT DO NOTHING`)
    await pool.query(`INSERT INTO public_campaign_catalog(id,public_label,attribution)
      SELECT c.id,'Training deposit example (synthetic)','unverified' FROM recruitment_campaigns c
      JOIN company_identities i ON i.id=c.company_identity_id
      WHERE i.normalized_name='synthetic-recruitment-lab' AND c.internal_label='Synthetic training example' ON CONFLICT DO NOTHING`)
    await pool.query(`INSERT INTO company_profiles(company_id,public_name,canonical_name,aliases,version)
      SELECT id,'Synthetic Recruitment Lab','synthetic recruitment lab',ARRAY['Synthetic Lab'],1 FROM company_identities
      WHERE normalized_name='synthetic-recruitment-lab' ON CONFLICT(company_id) DO NOTHING`)
    console.log('Synthetic profiles are ready. No identity verification, accounts, reports, or credentials were seeded.')
  } finally { await pool.end() }
} catch {
  console.error('Could not seed. Use a migrated loopback database and opt in with ALLOW_SYNTHETIC_SEED=1 outside production.')
  process.exitCode = 1
}
