import { randomUUID } from 'node:crypto'
import { ApiError } from '../src/application/errors.ts'
import { canChallenge, canModerate } from '../src/domain/community.ts'

export const inventedCampaign = { id: randomUUID(), label: 'Synthetic deposit campaign', attribution: 'possible_impersonation' }
export const reportInput = (changes = {}) => ({ operationId: randomUUID(), consent: true, report: {
  target: 'campaign', label: 'Invented recruiting desk', category: 'payment_request', opportunityUrl: 'https://recruitment.example.invalid/listing',
  description: 'A recruiter requested a fee before an interview.', evidence: 'Pay a ₹500 joining fee.', publicCampaignId: null, ...changes,
} })

export function fixtureCommunity() {
  const items = new Map()
  const now = new Date().toISOString()
  let revision = 0
  function access(id, owner) {
    const row = items.get(id)
    if (!row || (owner && owner !== row.owner)) throw new ApiError('not_found')
    return row
  }
  function event(row, action, note = null) { row.history.push({ state: row.report.state, action, note, at: now, publishedCampaignId: action === 'moderate' ? row.report.publishedCampaignId : null, evidenceReviewed: action === 'moderate' && row.report.evidenceReviewed }) }
  return {
    async ready() { return true },
    async catalog() { return [inventedCampaign] },
    async submit(owner, input) {
      for (const existing of items.values()) {
        if (existing.owner !== owner) continue
        if (existing.operationId === input.operationId && existing.fingerprint === JSON.stringify(input.report)) return { ...existing.report }
        if (existing.operationId === input.operationId || (existing.report.opportunityUrl === input.report.opportunityUrl && existing.report.category === input.report.category)) throw new ApiError('conflict')
      }
      const id = randomUUID()
      const row = { owner, operationId: input.operationId, fingerprint: JSON.stringify(input.report), report: { ...input.report, id, state: 'pending', version: 1, evidenceReviewed: false, publishedCampaignId: null, createdAt: now, updatedAt: now }, history: [], challengeOpen: false, publish: false }
      event(row, 'submit'); items.set(id, row)
      return { ...row.report }
    },
    async page(owner, after, filter) {
      const rows = [...items.values()].filter((item) => (!owner || item.owner === owner) && (!after || item.report.id > after) &&
        (filter === 'all' || item.report.state === filter || (filter === 'challenged' && item.challengeOpen)))
      return { items: rows.map(({ report }) => report), next: null }
    },
    async detail(owner, id) {
      const { report, history, challengeOpen } = access(id, owner)
      return { report, history, challengeOpen }
    },
    async challenge(owner, id, input) {
      const row = access(id, owner)
      if (row.challengeOpen || !canChallenge(row.report.state, input.kind)) throw new ApiError('conflict')
      row.report.version++; row.challengeOpen = true; event(row, input.kind, input.description)
      return { ...row.report }
    },
    async moderate(actor, id, decision) {
      const row = access(id, null)
      if (row.owner === actor) throw new ApiError('forbidden')
      if (row.report.version !== decision.version || !canModerate(row.report.state, decision.state)) throw new ApiError('conflict')
      const publish = decision.publishCampaignId === inventedCampaign.id
      if (row.publish !== publish) revision++
      row.publish = publish
      row.report.publishedCampaignId = decision.publishCampaignId
      row.report.version++; row.report.state = decision.state; row.report.evidenceReviewed = decision.evidenceReviewed
      if (decision.state !== 'under_review') row.challengeOpen = false
      event(row, 'moderate', decision.note)
      return { ...row.report }
    },
    async snapshot(from, to) {
      const published = [...items.values()].filter((row) => row.publish && row.report.createdAt.slice(0, 10) >= from && row.report.createdAt.slice(0, 10) <= to)
      const totals = { reports: published.length, uniqueReporters: new Set(published.map((row) => row.owner)).size, evidenceReviewed: published.filter(({ report }) => report.evidenceReviewed).length }
      return { revision, from, to, totals, categories: [], trend: [], campaigns: published.length ? [{ ...inventedCampaign, ...totals, categories: [], trend: [] }] : [] }
    },
    async revisions(after) {
      return { head: revision, reset: after === null || after > revision, revisions: after !== null && after < revision ? Array.from({ length: revision - after }, (_, index) => after + index + 1) : [] }
    },
  }
}
