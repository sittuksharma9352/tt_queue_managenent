/**
 * Shared domain vocabulary. These constants are also used by the Mongoose models so the
 * database and the business logic can never drift apart.
 */

export const MATCH_TYPES = ['SINGLES', 'DOUBLES'] as const;
export type MatchType = (typeof MATCH_TYPES)[number];

export const ENTRY_STATUSES = [
  'WAITING', // in the queue (paired or unpaired)
  'CALLED', // assigned to the READY match, waiting for check-in / start
  'ON_TABLE', // playing, or a champion holding the table between matches
  'LEFT', // player quit
  'LOST', // lost a match and left the table
  'RETIRED', // champion retired because of the winner-streak limit
  'NO_SHOW', // did not check in on time
  'REMOVED', // removed by an admin
  'EXPIRED', // session closed (daily reset)
] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export const ACTIVE_ENTRY_STATUSES: readonly EntryStatus[] = ['WAITING', 'CALLED', 'ON_TABLE'];

export const MATCH_STATUSES = [
  'READY',
  'IN_PROGRESS',
  'PAUSED',
  'RESULT_PENDING',
  'DISPUTED',
  'COMPLETED',
  'CANCELLED',
] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const ACTIVE_MATCH_STATUSES: readonly MatchStatus[] = [
  'READY',
  'IN_PROGRESS',
  'PAUSED',
  'RESULT_PENDING',
  'DISPUTED',
];

export const SESSION_STATUSES = ['OPEN', 'CLOSED'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const TEAM_STATUSES = ['PLAYING', 'CHAMPION', 'WON', 'LOST', 'RETIRED', 'CANCELLED'] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

export const ROLES = ['PLAYER', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export type Side = 'A' | 'B';

/** A waiting player as seen by the allocation logic. Identity = userId (one active entry per user). */
export interface WaitingPlayer {
  userId: string;
  queueNumber: number;
  partnerId: string | null;
}

/** The player(s) currently holding the table under the winner-stays rule. */
export interface Champions {
  players: string[]; // 1 (singles winner or doubles winner whose partner left) or 2
  format: MatchType; // the format they won in
  streak: number; // consecutive wins
}

export interface AllocationRules {
  allowSingles: boolean;
  winnerStreakLimit: number | null; // null = disabled
  autoRequeueLosers: boolean;
  requeueRetiredChampions: boolean;
}

export const PARTNER_CHANGE_REASONS = [
  'AUTO_PAIR', // two unpaired waiting players paired FIFO
  'PARTNER_LEFT', // partner quit / removed / no-show
  'PARTNER_CALLED_FOR_SINGLES', // partner was taken into a singles match
  'PARTNER_PROMOTED_TO_TABLE', // partner taken to complete a champion's team
  'ADMIN_REASSIGN',
  'PLAYER_SWITCH', // two waiting players agreed to become partners
  'TURN_FILL', // a random waiting player was moved to a player whose turn came without a partner
] as const;
export type PartnerChangeReason = (typeof PARTNER_CHANGE_REASONS)[number];

export interface PartnerChange {
  userId: string;
  previousPartnerId: string | null;
  newPartnerId: string | null;
  reason: PartnerChangeReason;
}

export const QUIT_TYPES = [
  'QUIT_QUEUE',
  'QUIT_BEFORE_MATCH',
  'QUIT_DURING_MATCH',
  'QUIT_AFTER_MATCH',
] as const;
export type QuitType = (typeof QUIT_TYPES)[number];
