import { describe, expect, it } from 'vitest';
import {
  addWaitingPlayer,
  assertConsistentPairs,
  DomainError,
  getTeams,
  reassignPartners,
  removeWaitingPlayer,
} from '../../src/domain/index.js';
import { joinAll, partnerOf } from './helpers.js';

describe('FIFO pairing', () => {
  it('pairs players in joining order: P1+P2, P3+P4', () => {
    const q = joinAll(['P1', 'P2', 'P3', 'P4', 'P5']);
    const { teams, unpaired } = getTeams(q);
    expect(teams.map((t) => t.players.map((p) => p.userId))).toEqual([
      ['P1', 'P2'],
      ['P3', 'P4'],
    ]);
    expect(unpaired.map((p) => p.userId)).toEqual(['P5']);
  });

  it('a newcomer is paired with the earliest unpaired player', () => {
    const q = joinAll(['P1', 'P2', 'P3']);
    const { players, changes } = addWaitingPlayer(q, { userId: 'P4', queueNumber: 4, partnerId: null });
    expect(partnerOf(players, 'P3')).toBe('P4');
    expect(changes).toHaveLength(2);
    expect(changes.every((c) => c.reason === 'AUTO_PAIR')).toBe(true);
  });

  it('rejects joining twice', () => {
    const q = joinAll(['P1']);
    expect(() => addWaitingPlayer(q, { userId: 'P1', queueNumber: 2, partnerId: null })).toThrow(DomainError);
  });
});

describe('partner replacement', () => {
  it('P2 quits → P1 is paired with the next unpaired player, existing pairs untouched', () => {
    const q = joinAll(['P1', 'P2', 'P3', 'P4', 'P5']);
    const { players, changes } = removeWaitingPlayer(q, 'P2');
    expect(partnerOf(players, 'P1')).toBe('P5');
    expect(partnerOf(players, 'P3')).toBe('P4');
    expect(changes[0]).toEqual({ userId: 'P1', previousPartnerId: 'P2', newPartnerId: null, reason: 'PARTNER_LEFT' });
    // P1 keeps priority 1
    expect(getTeams(players).teams[0]!.priority).toBe(1);
  });

  it('no unpaired player → P1 waits, then pairs with the next newcomer', () => {
    const q = joinAll(['P1', 'P2', 'P3', 'P4']);
    const afterQuit = removeWaitingPlayer(q, 'P2').players;
    expect(partnerOf(afterQuit, 'P1')).toBeNull();
    expect(partnerOf(afterQuit, 'P3')).toBe('P4'); // never steals from another team

    const afterJoin = addWaitingPlayer(afterQuit, { userId: 'P9', queueNumber: 9, partnerId: null }).players;
    expect(partnerOf(afterJoin, 'P1')).toBe('P9');
    expect(getTeams(afterJoin).teams[0]!.players.map((p) => p.userId)).toEqual(['P1', 'P9']);
  });

  it('quitting immediately after joining leaves the queue consistent', () => {
    const q = joinAll(['P1']);
    const { players } = removeWaitingPlayer(q, 'P1');
    expect(players).toEqual([]);
  });

  it('removing an unknown player throws', () => {
    expect(() => removeWaitingPlayer(joinAll(['P1']), 'X')).toThrow(DomainError);
  });

  it('never leaves more than one unpaired player', () => {
    let q = joinAll(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']);
    for (const id of ['P2', 'P5', 'P8', 'P3']) {
      q = removeWaitingPlayer(q, id).players;
      expect(getTeams(q).unpaired.length).toBeLessThanOrEqual(1);
      assertConsistentPairs(q);
    }
  });
});

describe('admin manual reassignment', () => {
  it('swaps partners and re-pairs orphans', () => {
    const q = joinAll(['P1', 'P2', 'P3', 'P4']);
    const { players } = reassignPartners(q, 'P1', 'P3');
    expect(partnerOf(players, 'P1')).toBe('P3');
    expect(partnerOf(players, 'P2')).toBe('P4');
    assertConsistentPairs(players);
  });
});

describe('consistency guard', () => {
  it('detects non-mutual pairing', () => {
    expect(() =>
      assertConsistentPairs([
        { userId: 'A', queueNumber: 1, partnerId: 'B' },
        { userId: 'B', queueNumber: 2, partnerId: null },
      ]),
    ).toThrow(DomainError);
  });

  it('detects duplicate queue numbers', () => {
    expect(() =>
      assertConsistentPairs([
        { userId: 'A', queueNumber: 1, partnerId: null },
        { userId: 'B', queueNumber: 1, partnerId: null },
      ]),
    ).toThrow(DomainError);
  });
});
