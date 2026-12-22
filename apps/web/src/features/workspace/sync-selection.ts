import type { ApplicationCopy, ScanCopy } from '../../../../contracts/v1/contracts.ts'
import { applicationCopy, scanCopy } from '../../../../contracts/v1/validation.ts'
import type { WorkspaceRecords } from './repository.ts'

export type Selection =
  | { resource: 'applications'; local: string; title: string; data: ApplicationCopy | null }
  | { resource: 'scans'; local: string; title: string; data: ScanCopy | null }

export function syncSelections(records: WorkspaceRecords): Selection[] {
  return [
    ...records.applications.map((item): Selection => ({
      resource: 'applications', local: String(item.id), title: `${item.company} — ${item.position}`,
      data: applicationCopy({ company: item.company, position: item.position, deadline: item.deadline || null, status: item.status, archived: !!item.archivedAt }),
    })),
    ...records.scans.filter((item) => item.saved).map((item): Selection => {
      const text = item.analysis.evidence?.text
      return {
        resource: 'scans', local: String(item.id), title: `Saved scan #${item.id} — ${item.analysis.kind}`,
        data: scanCopy({ kind: item.analysis.kind, evidence: text ? { text, start: 0, end: text.length } : null }),
      }
    }),
  ]
}
