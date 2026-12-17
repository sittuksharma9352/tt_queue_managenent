import { addWaitingPlayer, type WaitingPlayer } from '../../src/domain/index.js';

/** Builds a waiting list by joining players one by one, exactly like real QR scans. */
export function joinAll(names: string[], start = 1): WaitingPlayer[] {
  let players: WaitingPlayer[] = [];
  names.forEach((userId, i) => {
    players = addWaitingPlayer(players, { userId, queueNumber: start + i, partnerId: null }).players;
  });
  return players;
}

export function partnerOf(players: WaitingPlayer[], userId: string): string | null {
  return players.find((p) => p.userId === userId)?.partnerId ?? null;
}
