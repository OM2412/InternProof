import type { WorkspaceRecords } from './repository.ts'

export function serializeWorkspaceExport(records: WorkspaceRecords, exportedAt: string): string {
  return JSON.stringify({ schemaVersion: 1, exportedAt, scans: records.scans, applications: records.applications }, null, 2)
}

export function downloadWorkspaceExport(records: WorkspaceRecords, date = new Date()) {
  const exportedAt = date.toISOString()
  const blob = new Blob([serializeWorkspaceExport(records, exportedAt)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `internproof-workspace-${exportedAt.slice(0, 10)}.json`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
