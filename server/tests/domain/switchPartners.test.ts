import { describe, expect, it } from 'vitest';
import { fillLoneTurn, findLoneTurn, getTeams, joinLonePlayer, switchPartners } from '../../src/domain/pairing.js';
import { joinAll, partnerOf } from './helpers.js';

const order = (players: ReturnType<typeof joinAll>) => getTeams(players).teams.map((t) => t.players.map((p) => p.userId).sort().join('+'));

describe('switchPartners', () => {
  const queue = () => joinAll(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']); // A+B, C+D, E+F, G+H

  it('the new pair takes the later turn, the two left behind the earlier one', () => {
    const r = switchPartners(queue(), 'A', 'E');
    expect(order(r.players)).toEqual(['B+F', 'C+D', 'A+E', 'G+H']);
    expect(r.changes).toHaveLength(4);
  });

  it('gives the same result whoever asks', () => {
    expect(switchPartners(queue(), 'E', 'A').players).toEqual(switchPartners(queue(), 'A', 'E').players);
  });

  it('for every possible switch: neither player moves up and no other pair moves', () => {
    const before = queue();
    const turn = (ps: typeof before, id: string) => getTeams(ps).teams.findIndex((t) => t.players.some((p) => p.userId === id));
    for (const a of before) {
      for (const b of before) {
        if (a.userId === b.userId || partnerOf(before, a.userId) === b.userId) continue;
        const after = switchPartners(before, a.userId, b.userId).players;
        const later = Math.max(turn(before, a.userId), turn(before, b.userId));
        expect(turn(after, a.userId)).toBe(later);
        expect(turn(after, b.userId)).toBe(later);
        const involved = new Set([a.userId, b.userId, a.partnerId, b.partnerId]);
        for (const p of before) if (!involved.has(p.userId)) expect(after.find((x) => x.userId === p.userId)).toEqual(p);
        expect(after.map((p) => p.queueNumber)).toEqual(before.map((p) => p.queueNumber));
      }
    }
  });

  it('refuses current partners, yourself, and a missing fresh number for a solo player', () => {
    const odd = joinAll(['A', 'B', 'C']);
    expect(() => switchPartners(odd, 'A', 'C')).toThrow();
    expect(() => switchPartners(odd, 'A', 'C', 3)).toThrow();
    expect(() => switchPartners(odd, 'A', 'B')).toThrow();
    expect(() => switchPartners(odd, 'A', 'A')).toThrow();
  });
});

describe('switching with the partnerless last player', () => {
  const queue = () => joinAll(['Pankaj', 'Sandeep', 'Mayank', 'Gambhir', 'Deependra']);
  const turns = (ps: ReturnType<typeof joinAll>) => {
    const { teams, unpaired } = getTeams(ps);
    return [...teams.map((t) => ({ n: t.priority, who: t.players.map((p) => p.userId).sort().join('+') })), ...unpaired.map((p) => ({ n: p.queueNumber, who: p.userId }))]
      .sort((a, b) => a.n - b.n)
      .map((x) => x.who);
  };

  it('same result whoever asks: the one left behind keeps the turn, the new pair plays last', () => {
    for (const [a, b] of [['Sandeep', 'Deependra'], ['Deependra', 'Sandeep'], ['Deependra', 'Pankaj']] as const) {
      const left = a === 'Deependra' && b === 'Pankaj' ? 'Sandeep' : 'Pankaj';
      const r = switchPartners(queue(), a, b, 6).players;
      expect(turns(r)).toEqual([left, 'Gambhir+Mayank', ['Deependra', a === 'Deependra' ? b : a].sort().join('+')]);
      expect(findLoneTurn(r)?.userId).toBe(left);
    }
  });

  it('a volunteer takes the free place; their old partner keeps the old turn', () => {
    const r = switchPartners(queue(), 'Sandeep', 'Deependra', 6).players;
    for (const [mover, mate] of [['Mayank', 'Gambhir'], ['Gambhir', 'Mayank']] as const) {
      expect(turns(joinLonePlayer(r, 'Pankaj', mover).players)).toEqual([['Pankaj', mover].sort().join('+'), mate, 'Deependra+Sandeep']);
    }
  });

  it('the random fill takes from the last pair, only when the turn would be skipped', () => {
    const r = switchPartners(queue(), 'Sandeep', 'Deependra', 6).players;
    expect(turns(fillLoneTurn(r, 1, (c) => c[0]!)!.players)).toEqual(['Deependra+Pankaj', 'Gambhir+Mayank', 'Sandeep']);
    expect(fillLoneTurn(r, 3, (c) => c[0]!)).toBeNull(); // no match can form yet
    expect(fillLoneTurn(queue(), 1, (c) => c[0]!)).toBeNull(); // last in line: nothing to rescue
  });
});
