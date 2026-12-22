import { applicationStatuses } from './application.ts'
import type { ApplicationRecord } from './application.ts'
import type { ScanRecord, WorkspaceRecords } from './repository.ts'

export function newestScans(scans: ScanRecord[]): ScanRecord[] {
  return [...scans].sort((a, b) => b.scannedAt.localeCompare(a.scannedAt) || b.id - a.id)
}

export function localDateKey(date: Date): string {
  const two = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

export function summarizeWorkspace({ scans, applications }: WorkspaceRecords, today: string) {
  const recent = newestScans(scans)
  const active = applications.filter((item) => !item.archivedAt)
  const deadlines = active
    .filter((item) => item.deadline >= today && item.status !== 'rejected' && item.status !== 'withdrawn')
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || a.id - b.id)
  return {
    recent: recent.slice(0, 5),
    saved: recent.filter((scan) => scan.saved),
    deadlines,
    activeCount: active.length,
    stages: applicationStatuses.map((status) => ({ status, count: active.filter((item) => item.status === status).length })),
  }
}

export function applicationGroups(applications: ApplicationRecord[]) {
  const ordered = [...applications].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id)
  return { active: ordered.filter((item) => !item.archivedAt), archived: ordered.filter((item) => item.archivedAt) }
}
