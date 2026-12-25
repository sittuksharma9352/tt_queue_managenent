import { describe, expect, it } from 'vitest';
import { getTeams, switchPartners } from '../../src/domain/pairing.js';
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

  it('refuses players without a partner, current partners and yourself', () => {
    const odd = joinAll(['A', 'B', 'C']);
    expect(() => switchPartners(odd, 'A', 'C')).toThrow();
    expect(() => switchPartners(odd, 'A', 'B')).toThrow();
    expect(() => switchPartners(odd, 'A', 'A')).toThrow();
  });
});
