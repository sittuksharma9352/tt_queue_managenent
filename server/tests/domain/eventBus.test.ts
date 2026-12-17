import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../src/realtime/events.js';

describe('EventBus', () => {
  it('a failing listener never breaks publishing (state is already committed)', () => {
    const bus = new EventBus();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const received: string[] = [];
    bus.subscribe(() => {
      throw new Error('boom');
    });
    bus.subscribe((e) => received.push(e.name));
    expect(() =>
      bus.publish([
        { name: 'queue:updated', payload: {}, audience: { type: 'all' } },
        { name: 'match:ready', payload: {}, audience: { type: 'all' } },
      ]),
    ).not.toThrow();
    errorSpy.mockRestore();
    expect(received).toEqual(['queue:updated', 'match:ready']);
  });
});
