import type { SourceProvider } from '../domain/research.ts'

export function manualSourceProvider(now = () => new Date()): SourceProvider {
  return {
    async capture(input) {
      // A moderator records what they observed. Never fetch, follow redirects, or ingest remote HTML.
      return { provenance: input.category === 'community' ? 'moderated_community' : 'manual_url_review',
        reviewedAt: input.status === 'reviewed' || input.status === 'inaccessible' ? now().toISOString() : null }
    },
  }
}
