import { DomainError } from './errors.js';
import type { AllocationRules, Champions, MatchType, Side } from './types.js';

export interface MatchSnapshot {
  matchType: MatchType;
  teamA: string[];
  teamB: string[];
  championSide: Side | null;
}

export interface MatchOutcome {
  winners: string[];
  losers: string[];
  /** Champions holding the table after this result (null = table is empty). */
  champions: Champions | null;
  /** Winners who retired because of the streak limit. */
  retired: string[];
  /** Players to put back at the END of the queue, in this order. */
  requeue: string[];
}

export function validateMatchSnapshot(match: MatchSnapshot): void {
  const size = match.matchType === 'SINGLES' ? 1 : 2;
  if (match.teamA.length !== size || match.teamB.length !== size) {
    throw new DomainError('INVALID_MATCH', `${match.matchType} teams must have ${size} player(s) each`);
  }
  const all = new Set([...match.teamA, ...match.teamB]);
  if (all.size !== size * 2) throw new DomainError('INVALID_MATCH', 'A player cannot be on both teams');
}

/**
 * Winner-stays rule.
 * - Winners keep the table; their streak grows if they were already champions, else starts at 1.
 * - Losers leave (optionally re-queued).
 * - If the streak limit is enabled and reached, winners retire and the table becomes empty.
 */
export function applyMatchResult(
  match: MatchSnapshot,
  winnerSide: Side,
  previousStreak: number,
  rules: Pick<AllocationRules, 'winnerStreakLimit' | 'autoRequeueLosers' | 'requeueRetiredChampions'>,
): MatchOutcome {
  validateMatchSnapshot(match);
  const winners = winnerSide === 'A' ? [...match.teamA] : [...match.teamB];
  const losers = winnerSide === 'A' ? [...match.teamB] : [...match.teamA];
  const streak = match.championSide === winnerSide ? previousStreak + 1 : 1;

  const requeue: string[] = rules.autoRequeueLosers ? [...losers] : [];
  const limit = rules.winnerStreakLimit;

  if (limit !== null && limit > 0 && streak >= limit) {
    if (rules.requeueRetiredChampions) requeue.push(...winners);
    return { winners, losers, champions: null, retired: winners, requeue };
  }

  return {
    winners,
    losers,
    champions: { players: winners, format: match.matchType, streak },
    retired: [],
    requeue,
  };
}

/**
 * Cancelling a match: champions keep the table (streak unchanged); challengers go back to the
 * queue with their ORIGINAL queue numbers (no loss of priority).
 */
export function playersReturningOnCancel(match: MatchSnapshot): string[] {
  validateMatchSnapshot(match);
  if (match.championSide === 'A') return [...match.teamB];
  if (match.championSide === 'B') return [...match.teamA];
  return [...match.teamA, ...match.teamB];
}

/** Forfeit: the side of the player who quit loses. */
export function forfeitWinnerSide(match: MatchSnapshot, quitterId: string): Side {
  if (match.teamA.includes(quitterId)) return 'B';
  if (match.teamB.includes(quitterId)) return 'A';
  throw new DomainError('PLAYER_NOT_FOUND', `Player ${quitterId} is not part of this match`);
}

/**
 * A champion leaves the table between matches. The remaining partner (if any) keeps the table
 * and the original format, so a doubles team is never silently turned into a singles team.
 */
export function removeChampion(champions: Champions, userId: string): Champions | null {
  if (!champions.players.includes(userId)) {
    throw new DomainError('PLAYER_NOT_FOUND', `Player ${userId} is not holding the table`);
  }
  const remaining = champions.players.filter((id) => id !== userId);
  if (remaining.length === 0) return null;
  return { ...champions, players: remaining };
}
