import { DomainError } from './errors.js';
import { detachPlayers, getTeams, pairUnpaired, sortByQueue } from './pairing.js';
import type { Champions, MatchType, PartnerChange, PartnerChangeReason, Side, WaitingPlayer } from './types.js';

export interface PlannerInput {
  champions: Champions | null;
  waiting: readonly WaitingPlayer[];
  allowSingles: boolean;
}

export interface PlannedMatch {
  matchType: MatchType;
  teamA: string[]; // champions are always Team A when present
  teamB: string[];
  championSide: Side | null;
  /** Players taken from the waiting list into this match. */
  called: string[];
  /** Waiting list after the match is formed (re-paired). */
  waiting: WaitingPlayer[];
  partnerChanges: PartnerChange[];
}

export type WaitReason =
  | 'NOT_ENOUGH_PLAYERS'
  | 'WAITING_FOR_CHALLENGER_TEAM'
  | 'CHAMPION_NEEDS_PARTNER'
  | 'SINGLES_DISABLED';

export type PlanResult = { kind: 'MATCH'; match: PlannedMatch } | { kind: 'WAIT'; reason: WaitReason };

/**
 * Decides the next match. Pure and deterministic: same input → same output.
 * Must only be called when no active match exists on the table.
 */
export function planNextMatch(input: PlannerInput): PlanResult {
  const champions = input.champions?.players ?? [];
  if (champions.length > 2) throw new DomainError('INVALID_MATCH', 'At most 2 champions can hold the table');
  if (input.waiting.some((p) => champions.includes(p.userId))) {
    throw new DomainError('INCONSISTENT_PAIRING', 'A champion cannot also be waiting in the queue');
  }

  // Step 1: normalize – make sure unpaired players are paired FIFO.
  const normalized = pairUnpaired(input.waiting);
  const changes: PartnerChange[] = [...normalized.changes];
  const waiting = normalized.players;
  const { teams, unpaired } = getTeams(waiting);
  const n = waiting.length;

  const build = (
    matchType: MatchType,
    teamA: string[],
    teamB: string[],
    championSide: Side | null,
    detachReason: PartnerChangeReason,
  ): PlanResult => {
    const called = [...teamA, ...teamB].filter((id) => !champions.includes(id));
    const detached = detachPlayers(waiting, called, detachReason);
    const repaired = pairUnpaired(detached.players);
    return {
      kind: 'MATCH',
      match: {
        matchType,
        teamA,
        teamB,
        championSide,
        called,
        waiting: repaired.players,
        partnerChanges: [...changes, ...detached.changes, ...repaired.changes],
      },
    };
  };

  const ids = (team: { players: readonly WaitingPlayer[] }) => team.players.map((p) => p.userId);

  // Step 2: empty table.
  if (champions.length === 0) {
    if (teams.length >= 2) {
      return build('DOUBLES', ids(teams[0]!), ids(teams[1]!), null, 'PARTNER_CALLED_FOR_SINGLES');
    }
    if (n >= 2) {
      if (!input.allowSingles) return { kind: 'WAIT', reason: 'SINGLES_DISABLED' };
      const [a, b] = sortByQueue(waiting);
      return build('SINGLES', [a!.userId], [b!.userId], null, 'PARTNER_CALLED_FOR_SINGLES');
    }
    return { kind: 'WAIT', reason: 'NOT_ENOUGH_PLAYERS' };
  }

  // Step 3: doubles champions.
  if (champions.length === 2) {
    if (teams.length >= 1) {
      return build('DOUBLES', [...champions], ids(teams[0]!), 'A', 'PARTNER_CALLED_FOR_SINGLES');
    }
    return { kind: 'WAIT', reason: 'WAITING_FOR_CHALLENGER_TEAM' };
  }

  // Step 4: solo champion.
  const champ = champions[0]!;
  const format = input.champions!.format;
  if (n >= 3 && teams.length >= 1) {
    const challenger = teams[0]!;
    // Prefer an unpaired player; otherwise take the earliest player of the next pair.
    const partner = unpaired[0] ?? teams[1]?.players[0];
    if (!partner) return { kind: 'WAIT', reason: 'CHAMPION_NEEDS_PARTNER' };
    return build('DOUBLES', [champ, partner.userId], ids(challenger), 'A', 'PARTNER_PROMOTED_TO_TABLE');
  }
  if (format === 'SINGLES' && n >= 1) {
    if (!input.allowSingles) return { kind: 'WAIT', reason: 'SINGLES_DISABLED' };
    const opponent = sortByQueue(waiting)[0]!;
    return build('SINGLES', [champ], [opponent.userId], 'A', 'PARTNER_CALLED_FOR_SINGLES');
  }
  return {
    kind: 'WAIT',
    reason: format === 'DOUBLES' ? 'CHAMPION_NEEDS_PARTNER' : 'NOT_ENOUGH_PLAYERS',
  };
}
