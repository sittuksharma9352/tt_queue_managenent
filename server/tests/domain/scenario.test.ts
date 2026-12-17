import { describe, expect, it } from 'vitest';
import {
  addWaitingPlayer,
  applyMatchResult,
  planNextMatch,
  removeWaitingPlayer,
  type Champions,
  type PlannedMatch,
  type Side,
  type WaitingPlayer,
} from '../../src/domain/index.js';

/** Tiny in-memory table that wires the pure functions together the way the service will. */
class Table {
  waiting: WaitingPlayer[] = [];
  champions: Champions | null = null;
  match: PlannedMatch | null = null;
  private seq = 0;
  constructor(private rules = { allowSingles: true, winnerStreakLimit: null as number | null, autoRequeueLosers: false, requeueRetiredChampions: true }) {}

  join(...ids: string[]) {
    this.enqueue(ids);
    this.tryPlan();
  }
  private enqueue(ids: string[]) {
    for (const id of ids) {
      this.waiting = addWaitingPlayer(this.waiting, { userId: id, queueNumber: ++this.seq, partnerId: null }).players;
    }
  }
  quit(id: string) {
    this.waiting = removeWaitingPlayer(this.waiting, id).players;
    this.tryPlan();
  }
  finish(winner: Side) {
    const m = this.match!;
    const out = applyMatchResult(m, winner, this.champions?.streak ?? 0, this.rules);
    this.champions = out.champions;
    this.match = null;
    // Apply ALL state changes first, then plan exactly once (same rule the service follows).
    this.enqueue(out.requeue);
    this.tryPlan();
    return out;
  }
  private tryPlan() {
    if (this.match) return;
    const r = planNextMatch({ champions: this.champions, waiting: this.waiting, allowSingles: this.rules.allowSingles });
    if (r.kind === 'MATCH') {
      this.match = r.match;
      this.waiting = r.match.waiting;
    }
  }
  get queue() {
    return this.waiting.map((p) => p.userId);
  }
}

describe('end-to-end allocation scenario from the requirements', () => {
  it('P1..P8: doubles, winner stays twice, then challenger takes over', () => {
    const t = new Table();
    t.join('P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8');
    expect([t.match!.teamA, t.match!.teamB]).toEqual([['P1', 'P2'], ['P3', 'P4']]);
    expect(t.queue).toEqual(['P5', 'P6', 'P7', 'P8']);

    const r1 = t.finish('A');
    expect(r1.losers).toEqual(['P3', 'P4']);
    expect([t.match!.teamA, t.match!.teamB]).toEqual([['P1', 'P2'], ['P5', 'P6']]);
    expect(t.queue).not.toContain('P1'); // champions never re-enter the normal queue

    t.join('P9'); // new player joins while match is running
    expect(t.queue).toEqual(['P7', 'P8', 'P9']);

    t.finish('A');
    expect(t.champions?.streak).toBe(2);
    expect([t.match!.teamA, t.match!.teamB]).toEqual([['P1', 'P2'], ['P7', 'P8']]);

    t.finish('B');
    expect(t.champions).toEqual({ players: ['P7', 'P8'], format: 'DOUBLES', streak: 1 });
    // only P9 waiting → champions wait for a full challenger team
    expect(t.match).toBeNull();
    t.join('P10');
    expect([t.match!.teamA, t.match!.teamB]).toEqual([['P7', 'P8'], ['P9', 'P10']]);
  });

  it('streak limit rotates the champions back into the queue', () => {
    const t = new Table({ allowSingles: true, winnerStreakLimit: 2, autoRequeueLosers: false, requeueRetiredChampions: true });
    t.join('P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8');
    t.finish('A'); // P1+P2 streak 1, vs P5+P6
    const out = t.finish('A'); // streak 2 → retire
    expect(out.retired).toEqual(['P1', 'P2']);
    expect([t.match!.teamA, t.match!.teamB]).toEqual([['P7', 'P8'], ['P1', 'P2']]);
  });

  it('three players then a fourth arrives: singles first, upgrade to doubles later', () => {
    const t = new Table();
    t.join('P1', 'P2', 'P3');
    expect(t.match!.matchType).toBe('SINGLES');
    t.join('P4'); // P3+P4 pair while P1 vs P2 plays
    t.finish('A'); // P1 champion (singles), waiting P3+P4 only → singles P1 vs P3
    expect(t.match!.matchType).toBe('SINGLES');
    expect([t.match!.teamA, t.match!.teamB]).toEqual([['P1'], ['P3']]);
    t.join('P5', 'P6');
    // P4 was left unpaired when P3 was called; stable FIFO pairing gives P4+P5, P6 unpaired.
    expect(t.waiting.find((p) => p.userId === 'P4')!.partnerId).toBe('P5');
    t.finish('A'); // P1 champion again → doubles upgrade: P1 + unpaired P6 vs pair P4+P5
    expect(t.match!.matchType).toBe('DOUBLES');
    expect([t.match!.teamA, t.match!.teamB]).toEqual([['P1', 'P6'], ['P4', 'P5']]);
  });

  it('a waiting partner quits before formation: no reshuffle of other teams', () => {
    const t = new Table();
    t.join('P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7');
    // match P1+P2 vs P3+P4; waiting P5+P6, P7
    t.quit('P6');
    expect(t.waiting).toEqual([
      { userId: 'P5', queueNumber: 5, partnerId: 'P7' },
      { userId: 'P7', queueNumber: 7, partnerId: 'P5' },
    ]);
  });
});
