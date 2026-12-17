export const DOMAIN_ERROR_CODES = [
  'INVALID_TRANSITION',
  'INCONSISTENT_PAIRING',
  'PLAYER_NOT_FOUND',
  'NOT_ACTIVE',
  'INVALID_MATCH',
] as const;
export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[number];

/** Thrown when a business rule is violated. The HTTP layer maps it to 409/422. */
export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
