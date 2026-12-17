import { DomainError } from './errors.js';
import type { EntryStatus, MatchStatus } from './types.js';

/** Allowed queue-entry transitions. Anything not listed is rejected. */
export const ENTRY_TRANSITIONS: Readonly<Record<EntryStatus, readonly EntryStatus[]>> = {
  WAITING: ['CALLED', 'LEFT', 'REMOVED', 'EXPIRED'],
  CALLED: ['ON_TABLE', 'WAITING', 'LEFT', 'NO_SHOW', 'REMOVED', 'EXPIRED'],
  ON_TABLE: ['LOST', 'RETIRED', 'LEFT', 'REMOVED', 'EXPIRED', 'WAITING'],
  LEFT: [],
  LOST: [],
  RETIRED: [],
  NO_SHOW: [],
  REMOVED: [],
  EXPIRED: [],
};

/** Allowed match transitions. */
export const MATCH_TRANSITIONS: Readonly<Record<MatchStatus, readonly MatchStatus[]>> = {
  READY: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['RESULT_PENDING', 'PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  // → IN_PROGRESS: an admin rejected the reported result; the players report again.
  RESULT_PENDING: ['COMPLETED', 'IN_PROGRESS', 'DISPUTED', 'PAUSED', 'CANCELLED'],
  DISPUTED: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionEntry(from: EntryStatus, to: EntryStatus): boolean {
  return ENTRY_TRANSITIONS[from].includes(to);
}

export function assertEntryTransition(from: EntryStatus, to: EntryStatus): void {
  if (!canTransitionEntry(from, to)) {
    throw new DomainError('INVALID_TRANSITION', `Queue entry cannot move from ${from} to ${to}`);
  }
}

export function canTransitionMatch(from: MatchStatus, to: MatchStatus): boolean {
  return MATCH_TRANSITIONS[from].includes(to);
}

export function assertMatchTransition(from: MatchStatus, to: MatchStatus): void {
  if (!canTransitionMatch(from, to)) {
    throw new DomainError('INVALID_TRANSITION', `Match cannot move from ${from} to ${to}`);
  }
}

/** Match states in which the players are physically at the table. */
export function isMatchUnderway(status: MatchStatus): boolean {
  return status === 'IN_PROGRESS' || status === 'PAUSED' || status === 'RESULT_PENDING' || status === 'DISPUTED';
}
