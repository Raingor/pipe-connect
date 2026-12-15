import { describe, expect, it } from 'vitest';
import { createChallenge, createLevel, dailyKey, mulberry32 } from './engine';
import { Session } from './session';

const level = createLevel(1, mulberry32(41));

describe('game session rules', () => {
  it('starts once and enforces a level countdown at its exact deadline', () => {
    const timed = { ...level, timeLimit: 60 };
    const session = new Session('campaign', timed);
    session.start(1_000);
    expect(session.start(10_000)).toBeUndefined();
    expect(session.remaining(1_000)).toBe(60);
    expect(session.tick(60_999)).toBe('playing');
    expect(session.tick(61_000)).toBe('lost');
    expect(session.failure).toBe('time');
    expect(session.remaining(61_000)).toBe(0);
  });

  it('checks a solved final rotation before applying the last-move penalty', () => {
    const limited = { ...level, moveLimit: 1 };
    const session = new Session('campaign', limited);
    expect(session.commit(5_000, true)).toBe(true);
    expect(session.status).toBe('won');
    expect(session.failure).toBeNull();
  });

  it('ends the puzzle when the move limit is reached without a solution', () => {
    const limited = { ...level, moveLimit: 1 };
    const session = new Session('campaign', limited);
    session.commit(5_000, false);
    expect(session.status).toBe('lost');
    expect(session.failure).toBe('moves');
    expect(session.canAct(6_000)).toBe(false);
  });

  it('rewards a rush clear with bonus time and preserves the run score', () => {
    const session = new Session('rush', level);
    session.start(0);
    session.commit(1_200, true);
    session.advanceRush(createChallenge('rush', 2), 1_200);
    expect(session.cleared).toBe(1);
    expect(session.moves).toBe(0);
    expect(session.status).toBe('playing');
    expect(session.deadline).toBe(200_000);
    expect(session.tick(199_999)).toBe('playing');
    expect(session.tick(200_000)).toBe('lost');
  });

  it('generates the same daily board for a UTC+8 calendar day', () => {
    const date = '2026-12-14';
    const first = createChallenge('daily', 1, date);
    const second = createChallenge('daily', 1, date);
    expect(first).toEqual(second);
    expect(dailyKey(new Date('2026-12-13T16:00:00.000Z'))).toBe(date);
  });
});
