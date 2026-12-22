import { applicationStages, findings } from './contracts.ts'
import type { ApplicationCopy, ApplicationStage, EvidenceExcerpt, Finding, Mutation, Resource, ScanCopy } from './contracts.ts'

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u.test(value)
}

export function objectWithKeys(value: unknown, keys: string[]): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const object = value as Record<string, unknown>
  return Object.keys(object).length === keys.length && keys.every((key) => Object.hasOwn(object, key)) ? object : null
}

const credentials = /\b(?:bearer\s+\S+|pass[\s-]?(?:word|code|phrase)|otps?|(?:one[\s-]?time|verification|security|login|recovery)\s+codes?|(?:api|private|secret)\s+keys?|session\s+(?:tokens?|cookies?)|[\w-]{12,}\.[\w-]{12,}\.[\w-]{12,})\b|पासवर्ड|ओटीपी|सत्यापन\s*कोड/iu
const singleCode = /^\s*[\p{Nd}](?:[\s-]*[\p{Nd}]){3,7}\s*$/u
const listed = <T extends string>(values: readonly T[], candidate: unknown): candidate is T => typeof candidate === 'string' && values.some((value) => value === candidate)

function safeText(value: unknown, limit: number): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\u0000-\u001f\u007f]/u.test(value)) return false
  const inspected = value.normalize('NFKC')
  return !credentials.test(inspected) && !singleCode.test(inspected) &&
    !/(?:\b(?:authorization|(?:set-)?cookie)\s*:|https?:\/\/|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b)/iu.test(inspected)
}

function dateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

export function applicationCopy(value: unknown): ApplicationCopy | null {
  const fields = objectWithKeys(value, ['company', 'position', 'status', 'deadline', 'archived'])
  if (!fields || !safeText(fields.company, 150) || !safeText(fields.position, 150) ||
    !listed<ApplicationStage>(applicationStages, fields.status) || typeof fields.archived !== 'boolean' ||
    !(fields.deadline === null || dateOnly(fields.deadline))) return null
  return { company: fields.company.trim(), position: fields.position.trim(), status: fields.status, deadline: fields.deadline, archived: fields.archived }
}

export function scanCopy(value: unknown): ScanCopy | null {
  const fields = objectWithKeys(value, ['kind', 'evidence'])
  if (!fields || !listed<Finding>(findings, fields.kind)) return null
  let evidence: EvidenceExcerpt | null = null
  if (fields.evidence !== null) {
    const span = objectWithKeys(fields.evidence, ['text', 'start', 'end'])
    if (!span || !safeText(span.text, 600) || span.start !== 0 || span.end !== span.text.length) return null
    evidence = { text: span.text, start: 0, end: span.text.length }
  }
  if (!evidence && fields.kind !== 'insufficient evidence') return null
  return { kind: fields.kind, evidence }
}

export function parseMutation<R extends Resource>(resource: R, input: unknown): Mutation<R> | null {
  const envelope = objectWithKeys(input, ['mutationId', 'expectedVersion', 'data'])
  if (!envelope || !isUuid(envelope.mutationId) || typeof envelope.expectedVersion !== 'number' ||
    !Number.isInteger(envelope.expectedVersion) || envelope.expectedVersion < 0 || envelope.expectedVersion >= 2_147_483_647) return null
  const data = envelope.data === null ? null : resource === 'applications' ? applicationCopy(envelope.data) : scanCopy(envelope.data)
  if (data === null && (envelope.data !== null || envelope.expectedVersion === 0)) return null
  return { mutationId: envelope.mutationId, expectedVersion: envelope.expectedVersion, data } as Mutation<R>
}
