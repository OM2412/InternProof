import type { Account, Copy, Mutation, Receipt, Resource } from '../../../contracts/v1/contracts.ts'

export interface Identity { issuer: string; subject: string; moderator?: boolean }
export interface IdentityVerifier { verify(token: string): Promise<Identity> }
export type WriteOutcome = { receipt: Receipt } | { conflict: true; current?: Receipt }

export interface Repository {
  ready(): Promise<boolean>
  account(identity: Identity): Promise<Account>
  list<R extends Resource>(owner: string, resource: R, after: string | null): Promise<{ items: Copy<R>[]; next: string | null }>
  get<R extends Resource>(owner: string, resource: R, id: string): Promise<Copy<R> | null>
  mutate<R extends Resource>(owner: string, resource: R, id: string, mutation: Mutation<R>): Promise<WriteOutcome>
}
