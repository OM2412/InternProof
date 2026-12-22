import type { ErrorCode, Receipt } from '../../../contracts/v1/contracts.ts'

const defaults: Record<ErrorCode, [number, string]> = {
  invalid: [400, 'The request does not match the v1 contract.'], unauthorized: [401, 'A valid API access token is required.'],
  forbidden: [403, 'This request is not permitted.'], not_found: [404, 'The resource was not found.'],
  conflict: [409, 'This copy changed or this operation identifier was reused.'], too_large: [413, 'The request body is too large.'],
  unsupported_media: [415, 'Use application/json for requests with a body.'], rate_limited: [429, 'Too many requests. Try again in a minute.'],
  unavailable: [503, 'The service is temporarily unavailable.'], internal: [500, 'The request could not be completed.'],
}

export class ApiError extends Error {
  readonly code: ErrorCode
  readonly status: number
  readonly current?: Receipt

  constructor(code: ErrorCode, current?: Receipt) {
    super(defaults[code][1])
    this.code = code
    this.status = defaults[code][0]
    this.current = current
  }
}
