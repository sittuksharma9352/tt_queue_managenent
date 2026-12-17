import { describe, expect, it } from 'vitest';
import {
  applyMatchResult,
  classifyQuit,
  DomainError,
  forfeitWinnerSide,
  playersReturningOnCancel,
  removeChampion,
  assertMatchTransition,
  assertEntryTransition,
  type MatchSnapshot,
} from '../../src/domain/index.js';

const rules = { winnerStreakLimit: null, autoRequeueLosers: false, requeueRetiredChampions: true };
const first: MatchSnapshot = { matchType: 'DOUBLES', teamA: ['P1', 'P2'], teamB: ['P3', 'P4'], championSide: null };

describe('winner stays', () => {
  it('Team A wins → stays as champions with streak 1, losers leave', () => {
    const r = applyMatchResult(first, 'A', 0, rules);
    expect(r.champions).toEqual({ players: ['P1', 'P2'], format: 'DOUBLES', streak: 1 });
    expect(r.losers).toEqual(['P3', 'P4']);
    expect(r.requeue).toEqual([]);
  });

  it('champions win again → streak grows', () => {
    const second: MatchSnapshot = { matchType: 'DOUBLES', teamA: ['P1', 'P2'], teamB: ['P5', 'P6'], championSide: 'A' };
    expect(applyMatchResult(second, 'A', 1, rules).champions?.streak).toBe(2);
  });

  it('challenger wins → challengers become champions with streak 1, old champions exit', () => {
    const second: MatchSnapshot = { matchType: 'DOUBLES', teamA: ['P1', 'P2'], teamB: ['P5', 'P6'], championSide: 'A' };
    const r = applyMatchResult(second, 'B', 4, rules);
    expect(r.champions).toEqual({ players: ['P5', 'P6'], format: 'DOUBLES', streak: 1 });
    expect(r.losers).toEqual(['P1', 'P2']);
  });

  it('singles retains the individual winner', () => {
    const s: MatchSnapshot = { matchType: 'SINGLES', teamA: ['P1'], teamB: ['P2'], championSide: null };
    expect(applyMatchResult(s, 'B', 0, rules).champions).toEqual({ players: ['P2'], format: 'SINGLES', streak: 1 });
  });

  it('auto re-queue losers when enabled', () => {
    expect(applyMatchResult(first, 'A', 0, { ...rules, autoRequeueLosers: true }).requeue).toEqual(['P3', 'P4']);
  });

  it('streak limit reached → champions retire and are re-queued, table empty', () => {
    const second: MatchSnapshot = { ...first, championSide: 'A' };
    const r = applyMatchResult(second, 'A', 2, { ...rules, winnerStreakLimit: 3 });
    expect(r.champions).toBeNull();
    expect(r.retired).toEqual(['P1', 'P2']);
    expect(r.requeue).toEqual(['P1', 'P2']);
  });

  it('rejects malformed matches', () => {
    expect(() => applyMatchResult({ ...first, teamB: ['P1', 'P3'] }, 'A', 0, rules)).toThrow(DomainError);
    expect(() => applyMatchResult({ ...first, matchType: 'SINGLES' }, 'A', 0, rules)).toThrow(DomainError);
  });
});

describe('cancel / forfeit / champion leaving', () => {
  it('cancel returns only challengers to the queue', () => {
    expect(playersReturningOnCancel({ ...first, championSide: 'A' })).toEqual(['P3', 'P4']);
    expect(playersReturningOnCancel(first)).toEqual(['P1', 'P2', 'P3', 'P4']);
  });

  it('forfeit: the quitter side loses', () => {
    expect(forfeitWinnerSide(first, 'P2')).toBe('B');
    expect(forfeitWinnerSide(first, 'P4')).toBe('A');
  });

  it('a winning player quits → partner keeps the table in doubles format', () => {
    expect(removeChampion({ players: ['P1', 'P2'], format: 'DOUBLES', streak: 2 }, 'P2')).toEqual({
      players: ['P1'],
      format: 'DOUBLES',
      streak: 2,
    });
    expect(removeChampion({ players: ['P1'], format: 'SINGLES', streak: 1 }, 'P1')).toBeNull();
  });
});

describe('quit classification', () => {
  it.each([
    [{ entryStatus: 'WAITING', activeMatchStatus: null, inActiveMatch: false }, 'QUIT_QUEUE'],
    [{ entryStatus: 'CALLED', activeMatchStatus: 'READY', inActiveMatch: true }, 'QUIT_BEFORE_MATCH'],
    [{ entryStatus: 'ON_TABLE', activeMatchStatus: 'READY', inActiveMatch: true }, 'QUIT_BEFORE_MATCH'],
    [{ entryStatus: 'ON_TABLE', activeMatchStatus: 'IN_PROGRESS', inActiveMatch: true }, 'QUIT_DURING_MATCH'],
    [{ entryStatus: 'ON_TABLE', activeMatchStatus: null, inActiveMatch: false }, 'QUIT_AFTER_MATCH'],
  ] as const)('%o → %s', (ctx, expected) => {
    expect(classifyQuit(ctx)).toBe(expected);
  });

  it('inactive player cannot quit', () => {
    expect(() => classifyQuit({ entryStatus: 'LOST', activeMatchStatus: null, inActiveMatch: false })).toThrow(DomainError);
  });
});

describe('state machines', () => {
  it('allows valid and blocks invalid transitions', () => {
    expect(() => assertMatchTransition('READY', 'IN_PROGRESS')).not.toThrow();
    expect(() => assertMatchTransition('COMPLETED', 'IN_PROGRESS')).toThrow(DomainError);
    expect(() => assertMatchTransition('READY', 'COMPLETED')).toThrow(DomainError);
    expect(() => assertEntryTransition('WAITING', 'ON_TABLE')).toThrow(DomainError);
    expect(() => assertEntryTransition('LOST', 'WAITING')).toThrow(DomainError);
  });
});
