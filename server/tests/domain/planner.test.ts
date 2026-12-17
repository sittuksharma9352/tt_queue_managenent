import { describe, expect, it } from 'vitest';
import { planNextMatch, type PlannedMatch, type PlanResult } from '../../src/domain/index.js';
import { joinAll, partnerOf } from './helpers.js';

function expectMatch(r: PlanResult): PlannedMatch {
  expect(r.kind).toBe('MATCH');
  if (r.kind !== 'MATCH') throw new Error('expected a match');
  return r.match;
}

describe('empty table', () => {
  it('4+ players → doubles P1+P2 vs P3+P4, rest stay queued in order', () => {
    const m = expectMatch(planNextMatch({ champions: null, waiting: joinAll(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']), allowSingles: true }));
    expect(m.matchType).toBe('DOUBLES');
    expect(m.teamA).toEqual(['P1', 'P2']);
    expect(m.teamB).toEqual(['P3', 'P4']);
    expect(m.championSide).toBeNull();
    expect(m.waiting.map((p) => p.userId)).toEqual(['P5', 'P6', 'P7', 'P8']);
  });

  it('3 players → singles P1 vs P2, P3 waits', () => {
    const m = expectMatch(planNextMatch({ champions: null, waiting: joinAll(['P1', 'P2', 'P3']), allowSingles: true }));
    expect(m.matchType).toBe('SINGLES');
    expect(m.teamA).toEqual(['P1']);
    expect(m.teamB).toEqual(['P2']);
    expect(m.waiting.map((p) => p.userId)).toEqual(['P3']);
  });

  it('2 players → singles', () => {
    const m = expectMatch(planNextMatch({ champions: null, waiting: joinAll(['P1', 'P2']), allowSingles: true }));
    expect(m.matchType).toBe('SINGLES');
    expect(m.waiting).toEqual([]);
  });

  it('1 player → wait', () => {
    expect(planNextMatch({ champions: null, waiting: joinAll(['P1']), allowSingles: true })).toEqual({
      kind: 'WAIT',
      reason: 'NOT_ENOUGH_PLAYERS',
    });
  });

  it('singles disabled → 3 players wait for a 4th', () => {
    expect(planNextMatch({ champions: null, waiting: joinAll(['P1', 'P2', 'P3']), allowSingles: false })).toEqual({
      kind: 'WAIT',
      reason: 'SINGLES_DISABLED',
    });
  });

  it('is deterministic (no randomness)', () => {
    const input = { champions: null, waiting: joinAll(['P1', 'P2', 'P3', 'P4', 'P5']), allowSingles: true };
    expect(planNextMatch(input)).toEqual(planNextMatch(input));
  });
});

describe('doubles champions (winner stays)', () => {
  it('next pair challenges the champions', () => {
    const m = expectMatch(
      planNextMatch({
        champions: { players: ['P1', 'P2'], format: 'DOUBLES', streak: 1 },
        waiting: joinAll(['P5', 'P6', 'P7', 'P8'], 5),
        allowSingles: true,
      }),
    );
    expect(m.teamA).toEqual(['P1', 'P2']);
    expect(m.teamB).toEqual(['P5', 'P6']);
    expect(m.championSide).toBe('A');
    expect(m.called).toEqual(['P5', 'P6']);
  });

  it('never silently downgrades to singles when only one challenger waits', () => {
    expect(
      planNextMatch({
        champions: { players: ['P1', 'P2'], format: 'DOUBLES', streak: 1 },
        waiting: joinAll(['P5'], 5),
        allowSingles: true,
      }),
    ).toEqual({ kind: 'WAIT', reason: 'WAITING_FOR_CHALLENGER_TEAM' });
  });

  it('rejects a champion who is also in the queue', () => {
    expect(() =>
      planNextMatch({
        champions: { players: ['P1', 'P2'], format: 'DOUBLES', streak: 1 },
        waiting: joinAll(['P1', 'P5']),
        allowSingles: true,
      }),
    ).toThrow();
  });
});

describe('solo champion', () => {
  it('singles winner + 3 waiting → upgraded to doubles with the unpaired player as partner', () => {
    const m = expectMatch(
      planNextMatch({
        champions: { players: ['C'], format: 'SINGLES', streak: 2 },
        waiting: joinAll(['P3', 'P4', 'P5'], 3),
        allowSingles: true,
      }),
    );
    expect(m.matchType).toBe('DOUBLES');
    expect(m.teamA).toEqual(['C', 'P5']);
    expect(m.teamB).toEqual(['P3', 'P4']);
  });

  it('singles winner + 4 waiting (no unpaired) → partner is the earliest player of pair #2', () => {
    const m = expectMatch(
      planNextMatch({
        champions: { players: ['C'], format: 'SINGLES', streak: 1 },
        waiting: joinAll(['P3', 'P4', 'P5', 'P6'], 3),
        allowSingles: true,
      }),
    );
    expect(m.teamA).toEqual(['C', 'P5']);
    expect(m.teamB).toEqual(['P3', 'P4']);
    expect(m.waiting.map((p) => p.userId)).toEqual(['P6']);
    expect(partnerOf(m.waiting, 'P6')).toBeNull();
    expect(m.partnerChanges).toContainEqual({ userId: 'P6', previousPartnerId: 'P5', newPartnerId: null, reason: 'PARTNER_PROMOTED_TO_TABLE' });
  });

  it('singles winner + 2 waiting → singles vs first, the partner becomes unpaired', () => {
    const m = expectMatch(
      planNextMatch({
        champions: { players: ['C'], format: 'SINGLES', streak: 1 },
        waiting: joinAll(['P3', 'P4'], 3),
        allowSingles: true,
      }),
    );
    expect(m.matchType).toBe('SINGLES');
    expect(m.teamA).toEqual(['C']);
    expect(m.teamB).toEqual(['P3']);
    expect(m.waiting).toEqual([{ userId: 'P4', queueNumber: 4, partnerId: null }]);
  });

  it('doubles winner whose partner left + 2 waiting → waits (no silent downgrade)', () => {
    expect(
      planNextMatch({
        champions: { players: ['C'], format: 'DOUBLES', streak: 3 },
        waiting: joinAll(['P3', 'P4'], 3),
        allowSingles: true,
      }),
    ).toEqual({ kind: 'WAIT', reason: 'CHAMPION_NEEDS_PARTNER' });
  });

  it('doubles winner whose partner left + 3 waiting → gets the unpaired player', () => {
    const m = expectMatch(
      planNextMatch({
        champions: { players: ['C'], format: 'DOUBLES', streak: 3 },
        waiting: joinAll(['P3', 'P4', 'P5'], 3),
        allowSingles: true,
      }),
    );
    expect(m.teamA).toEqual(['C', 'P5']);
    expect(m.teamB).toEqual(['P3', 'P4']);
  });
});
