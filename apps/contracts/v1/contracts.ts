export const apiVersion = '/v1'
export const applicationStages = ['saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'] as const
export type ApplicationStage = typeof applicationStages[number]
export const findings = ['payment demand', 'no-fee statement', 'stipend offer', 'paid course', 'insufficient evidence'] as const
export type Finding = typeof findings[number]

export interface ApplicationCopy {
  company: string
  position: string
  status: ApplicationStage
  deadline: string | null
  archived: boolean
}

// Offsets are UTF-16 indexes into the reviewed excerpt, not the original message.
export interface EvidenceExcerpt { text: string; start: number; end: number }
export interface ScanCopy { kind: Finding; evidence: EvidenceExcerpt | null }
export interface CopyTypes { applications: ApplicationCopy; scans: ScanCopy }
export type Resource = keyof CopyTypes
export interface Mutation<R extends Resource> { mutationId: string; expectedVersion: number; data: CopyTypes[R] | null }
export interface Receipt { id: string; version: number; updatedAt: string; deleted: boolean }
export interface Copy<R extends Resource> extends Receipt { data: CopyTypes[R] }
export interface Account { id: string }
export type ErrorCode = 'invalid' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'too_large' | 'unsupported_media' | 'rate_limited' | 'unavailable' | 'internal'
export interface ErrorResponse { error: { code: ErrorCode; message: string; requestId: string; current?: Receipt } }
