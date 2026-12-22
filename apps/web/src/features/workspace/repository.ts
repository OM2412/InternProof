import type { SyncState } from '../../../../contracts/v1/sync.ts'
import type { OpportunityAnalysis } from './analyzer-adapter.ts'
import type { ApplicationDraft, ApplicationRecord, ApplicationStatus } from './application.ts'

export interface ScanRecord {
  id: number
  source: string
  analysis: OpportunityAnalysis
  scannedAt: string
  saved: boolean
}

export interface WorkspaceRecords {
  scans: ScanRecord[]
  applications: ApplicationRecord[]
}

export interface WorkspaceRepository extends SyncState {
  load(): Promise<WorkspaceRecords>
  addScan(source: string, analysis: OpportunityAnalysis): Promise<ScanRecord>
  saveOpportunity(id: number, saved: boolean): Promise<void>
  addApplication(draft: ApplicationDraft): Promise<void>
  editApplication(id: number, draft: ApplicationDraft): Promise<void>
  moveApplication(id: number, status: ApplicationStatus): Promise<void>
  archiveApplication(id: number, archived: boolean): Promise<void>
  deleteApplication(id: number): Promise<void>
  clear(): Promise<void>
}

export class DuplicateApplicationError extends Error {
  constructor() {
    super('An application for this company and position already exists. Check both your active and archived applications.')
  }
}

export class MissingWorkspaceRecordError extends Error {
  constructor() {
    super('This record is no longer stored. Refresh the workspace and try again.')
  }
}
