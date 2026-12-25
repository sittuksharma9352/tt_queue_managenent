import { DomainError } from './errors.js';
import type { PartnerChange, PartnerChangeReason, WaitingPlayer } from './types.js';

/**
 * Stable FIFO pairing of waiting players.
 *
 * - Existing pairs are never broken by automatic logic.
 * - Unpaired players are paired with each other in queue order.
 * - A pair's priority is the smaller queue number of its members, so a player whose partner
 *   left keeps their place.
 *
 * All functions are pure: they return new arrays and never mutate their inputs.
 */

export interface PendingTeam {
  players: [WaitingPlayer, WaitingPlayer]; // sorted by queue number
  priority: number;
}

export interface TeamsView {
  teams: PendingTeam[]; // sorted by priority
  unpaired: WaitingPlayer[]; // sorted by queue number
}

export interface PairingResult {
  players: WaitingPlayer[];
  changes: PartnerChange[];
}

export function sortByQueue(players: readonly WaitingPlayer[]): WaitingPlayer[] {
  return [...players].sort((a, b) => a.queueNumber - b.queueNumber);
}

/** Throws if partner links are not symmetric, duplicated or point outside the waiting list. */
export function assertConsistentPairs(players: readonly WaitingPlayer[]): void {
  const byId = new Map<string, WaitingPlayer>();
  const numbers = new Set<number>();
  for (const p of players) {
    if (byId.has(p.userId)) {
      throw new DomainError('INCONSISTENT_PAIRING', `Player ${p.userId} appears twice in the queue`);
    }
    if (numbers.has(p.queueNumber)) {
      throw new DomainError('INCONSISTENT_PAIRING', `Queue number ${p.queueNumber} is duplicated`);
    }
    byId.set(p.userId, p);
    numbers.add(p.queueNumber);
  }
  for (const p of players) {
    if (p.partnerId === null) continue;
    if (p.partnerId === p.userId) {
      throw new DomainError('INCONSISTENT_PAIRING', `Player ${p.userId} is paired with themself`);
    }
    const partner = byId.get(p.partnerId);
    if (!partner || partner.partnerId !== p.userId) {
      throw new DomainError('INCONSISTENT_PAIRING', `Pairing of ${p.userId} and ${p.partnerId} is not mutual`);
    }
  }
}

export function getTeams(players: readonly WaitingPlayer[]): TeamsView {
  assertConsistentPairs(players);
  const sorted = sortByQueue(players);
  const seen = new Set<string>();
  const teams: PendingTeam[] = [];
  const unpaired: WaitingPlayer[] = [];
  const byId = new Map(sorted.map((p) => [p.userId, p]));

  for (const p of sorted) {
    if (seen.has(p.userId)) continue;
    seen.add(p.userId);
    if (p.partnerId === null) {
      unpaired.push(p);
      continue;
    }
    const partner = byId.get(p.partnerId)!;
    seen.add(partner.userId);
    // p comes first because we iterate in queue order.
    teams.push({ players: [p, partner], priority: p.queueNumber });
  }
  return { teams, unpaired };
}

/** Pairs all unpaired players FIFO (1st with 2nd, 3rd with 4th, ...). */
export function pairUnpaired(
  players: readonly WaitingPlayer[],
  reason: PartnerChangeReason = 'AUTO_PAIR',
): PairingResult {
  const { unpaired } = getTeams(players);
  const newPartner = new Map<string, string>();
  const changes: PartnerChange[] = [];

  for (let i = 0; i + 1 < unpaired.length; i += 2) {
    const a = unpaired[i]!;
    const b = unpaired[i + 1]!;
    newPartner.set(a.userId, b.userId);
    newPartner.set(b.userId, a.userId);
    changes.push(
      { userId: a.userId, previousPartnerId: null, newPartnerId: b.userId, reason },
      { userId: b.userId, previousPartnerId: null, newPartnerId: a.userId, reason },
    );
  }

  const result = players.map((p) =>
    newPartner.has(p.userId) ? { ...p, partnerId: newPartner.get(p.userId)! } : { ...p },
  );
  return { players: sortByQueue(result), changes };
}

/**
 * Removes the given players from the waiting list. Their partners (if still waiting) become
 * unpaired, keeping their queue number. Does NOT auto-pair; call pairUnpaired afterwards.
 */
export function detachPlayers(
  players: readonly WaitingPlayer[],
  userIds: readonly string[],
  reason: PartnerChangeReason,
): PairingResult {
  assertConsistentPairs(players);
  const removed = new Set(userIds);
  const changes: PartnerChange[] = [];
  const remaining: WaitingPlayer[] = [];

  for (const p of players) {
    if (removed.has(p.userId)) continue;
    if (p.partnerId !== null && removed.has(p.partnerId)) {
      changes.push({ userId: p.userId, previousPartnerId: p.partnerId, newPartnerId: null, reason });
      remaining.push({ ...p, partnerId: null });
    } else {
      remaining.push({ ...p });
    }
  }
  return { players: sortByQueue(remaining), changes };
}

/** A player leaves the queue: partner becomes unpaired and is re-paired FIFO if possible. */
export function removeWaitingPlayer(players: readonly WaitingPlayer[], userId: string): PairingResult {
  if (!players.some((p) => p.userId === userId)) {
    throw new DomainError('PLAYER_NOT_FOUND', `Player ${userId} is not waiting in the queue`);
  }
  const detached = detachPlayers(players, [userId], 'PARTNER_LEFT');
  const paired = pairUnpaired(detached.players);
  return { players: paired.players, changes: [...detached.changes, ...paired.changes] };
}

/** A new player joins at the end of the queue and is paired with the earliest unpaired player. */
export function addWaitingPlayer(players: readonly WaitingPlayer[], newcomer: WaitingPlayer): PairingResult {
  if (players.some((p) => p.userId === newcomer.userId)) {
    throw new DomainError('INCONSISTENT_PAIRING', `Player ${newcomer.userId} is already in the queue`);
  }
  return pairUnpaired([...players, { ...newcomer, partnerId: null }]);
}

/** Admin manual reassignment: makes `a` and `b` partners, unpairing their old partners. */
export function reassignPartners(players: readonly WaitingPlayer[], a: string, b: string): PairingResult {
  if (a === b) throw new DomainError('INCONSISTENT_PAIRING', 'A player cannot partner themself');
  assertConsistentPairs(players);
  const pa = players.find((p) => p.userId === a);
  const pb = players.find((p) => p.userId === b);
  if (!pa || !pb) throw new DomainError('PLAYER_NOT_FOUND', 'Both players must be waiting in the queue');
  if (pa.partnerId === b) return { players: sortByQueue(players), changes: [] };

  const changes: PartnerChange[] = [];
  const orphaned = [pa.partnerId, pb.partnerId].filter((x): x is string => x !== null);
  const result = players.map((p) => {
    if (p.userId === a) {
      changes.push({ userId: a, previousPartnerId: p.partnerId, newPartnerId: b, reason: 'ADMIN_REASSIGN' });
      return { ...p, partnerId: b };
    }
    if (p.userId === b) {
      changes.push({ userId: b, previousPartnerId: p.partnerId, newPartnerId: a, reason: 'ADMIN_REASSIGN' });
      return { ...p, partnerId: a };
    }
    if (orphaned.includes(p.userId)) {
      changes.push({ userId: p.userId, previousPartnerId: p.partnerId, newPartnerId: null, reason: 'ADMIN_REASSIGN' });
      return { ...p, partnerId: null };
    }
    return { ...p };
  });
  // Orphans are re-paired FIFO so the "max one unpaired" invariant holds again.
  const paired = pairUnpaired(result);
  return { players: paired.players, changes: [...changes, ...paired.changes] };
}

/**
 * The waiting player whose turn is at risk: no partner, while complete pairs wait behind them.
 * (A partnerless player at the very end is simply the newest one and not at risk.)
 */
export function findLoneTurn(players: readonly WaitingPlayer[]): WaitingPlayer | null {
  const { teams, unpaired } = getTeams(players);
  const lone = unpaired[0];
  return lone && teams.some((t) => t.priority > lone.queueNumber) ? lone : null;
}

/**
 * `moverId` leaves their partner to play with the partnerless `loneId` on the lone player's
 * earlier turn. The mover's old partner keeps the old pair's place.
 */
export function joinLonePlayer(
  players: readonly WaitingPlayer[],
  loneId: string,
  moverId: string,
  reason: PartnerChangeReason = 'PLAYER_SWITCH',
): PairingResult {
  const lone = findLoneTurn(players);
  if (!lone || lone.userId !== loneId) throw new DomainError('PLAYER_NOT_FOUND', 'That player already has a partner');
  const team = getTeams(players).teams.find((t) => t.players.some((p) => p.userId === moverId));
  if (!team || team.priority < lone.queueNumber) throw new DomainError('PLAYER_NOT_FOUND', 'Only players waiting behind can join');
  const mate = team.players.find((p) => p.userId !== moverId)!;
  const [low, high] = [team.players[0].queueNumber, team.players[1].queueNumber];
  const result = players.map((p) => {
    if (p.userId === loneId) return { ...p, partnerId: moverId };
    if (p.userId === moverId) return { ...p, partnerId: loneId, queueNumber: high };
    if (p.userId === mate.userId) return { ...p, partnerId: null, queueNumber: low };
    return { ...p };
  });
  return {
    players: sortByQueue(result),
    changes: [
      { userId: loneId, previousPartnerId: null, newPartnerId: moverId, reason },
      { userId: moverId, previousPartnerId: mate.userId, newPartnerId: loneId, reason },
      { userId: mate.userId, previousPartnerId: moverId, newPartnerId: null, reason },
    ],
  };
}

/**
 * Last resort before a match forms: if the next match (needing `teamsNeeded` waiting pairs) would
 * skip a partnerless player, give them a player of the LAST pair (chosen by `pick`), which delays nobody.
 */
export function fillLoneTurn(
  players: readonly WaitingPlayer[],
  teamsNeeded: number,
  pick: (candidates: string[]) => string,
): PairingResult | null {
  const lone = findLoneTurn(players);
  const { teams } = getTeams(players);
  const lastCalled = teams[teamsNeeded - 1];
  if (!lone || !lastCalled || lastCalled.priority < lone.queueNumber) return null;
  const lastTeam = teams[teams.length - 1]!;
  return joinLonePlayer(players, lone.userId, pick(lastTeam.players.map((p) => p.userId)), 'TURN_FILL');
}

/** True if this player may take part in a partner switch (see switchPartners). */
export function canSwitch(players: readonly WaitingPlayer[], userId: string): boolean {
  return players.some((p) => p.userId === userId) && findLoneTurn(players)?.userId !== userId;
}

/**
 * Two waiting players from different pairs agree to become partners.
 *
 * Fairness: the new pair plays at the LATER of the two turns and the two players left behind
 * become partners on the EARLIER turn. The player coming from the earlier pair trades queue
 * numbers with the later player's old partner, so each turn keeps exactly the same two queue
 * numbers and no other pair in the queue moves.
 *
 * One of them may be the partnerless player at the END of the queue: they play together on that
 * last turn, and the partner left behind keeps the old pair's turn (see findLoneTurn). The player
 * who leaves the pair gets `newNumber`, a fresh number from the end of the queue.
 */
export function switchPartners(players: readonly WaitingPlayer[], a: string, b: string, newNumber?: number): PairingResult {
  if (a === b) throw new DomainError('INCONSISTENT_PAIRING', 'A player cannot partner themself');
  const { teams } = getTeams(players);
  const solo = players.find((p) => (p.userId === a || p.userId === b) && p.partnerId === null);
  if (solo) return switchWithSolo(players, solo, solo.userId === a ? b : a, newNumber);
  const teamA = teams.find((t) => t.players.some((p) => p.userId === a));
  const teamB = teams.find((t) => t.players.some((p) => p.userId === b));
  if (!teamA || !teamB) throw new DomainError('PLAYER_NOT_FOUND', 'Both players must be waiting with a partner');
  if (teamA === teamB) throw new DomainError('INCONSISTENT_PAIRING', 'These players are already partners');

  const aIsEarlier = teamA.priority < teamB.priority;
  const [earlyTeam, lateTeam] = aIsEarlier ? [teamA, teamB] : [teamB, teamA];
  const [early, late] = aIsEarlier ? [a, b] : [b, a];
  const earlyPlayer = earlyTeam.players.find((p) => p.userId === early)!;
  const earlyMate = earlyTeam.players.find((p) => p.userId !== early)!;
  const latePlayer = lateTeam.players.find((p) => p.userId === late)!;
  const lateMate = lateTeam.players.find((p) => p.userId !== late)!;

  const next = new Map<string, WaitingPlayer>([
    [early, { ...earlyPlayer, queueNumber: lateMate.queueNumber, partnerId: late }],
    [late, { ...latePlayer, partnerId: early }],
    [earlyMate.userId, { ...earlyMate, partnerId: lateMate.userId }],
    [lateMate.userId, { ...lateMate, queueNumber: earlyPlayer.queueNumber, partnerId: earlyMate.userId }],
  ]);
  const changes: PartnerChange[] = [earlyPlayer, latePlayer, earlyMate, lateMate].map((p) => ({
    userId: p.userId,
    previousPartnerId: p.partnerId,
    newPartnerId: next.get(p.userId)!.partnerId,
    reason: 'PLAYER_SWITCH',
  }));
  return { players: sortByQueue(players.map((p) => next.get(p.userId) ?? { ...p })), changes };
}

function switchWithSolo(players: readonly WaitingPlayer[], solo: WaitingPlayer, leaverId: string, newNumber?: number): PairingResult {
  const leaver = players.find((p) => p.userId === leaverId);
  const mate = players.find((p) => p.userId === leaver?.partnerId);
  if (!leaver || !mate) throw new DomainError('PLAYER_NOT_FOUND', 'Both players must be waiting in the queue');
  if (!canSwitch(players, solo.userId)) throw new DomainError('INCONSISTENT_PAIRING', 'This player keeps their own turn');
  if (newNumber === undefined || players.some((p) => p.queueNumber >= newNumber)) {
    throw new DomainError('INCONSISTENT_PAIRING', 'A fresh queue number is needed');
  }
  const next = new Map<string, WaitingPlayer>([
    [solo.userId, { ...solo, partnerId: leaverId }],
    [leaverId, { ...leaver, partnerId: solo.userId, queueNumber: newNumber }],
    [mate.userId, { ...mate, partnerId: null, queueNumber: Math.min(leaver.queueNumber, mate.queueNumber) }],
  ]);
  const changes: PartnerChange[] = [solo, leaver, mate].map((p) => ({
    userId: p.userId,
    previousPartnerId: p.partnerId,
    newPartnerId: next.get(p.userId)!.partnerId,
    reason: 'PLAYER_SWITCH',
  }));
  return { players: sortByQueue(players.map((p) => next.get(p.userId) ?? { ...p })), changes };
}
