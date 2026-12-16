import { describe, expect, it } from 'vitest';
import { createLevel, earnedStars, isSolved, maskFor, rotateCell, solutionMoves } from './engine';

describe('scramble-aware campaign budgets', () => {
  it('solves 1200 boards by normal rotations within step and three-star budgets', () => {
    const chapters = Array.from({ length: 6 }, () => ({ min: Infinity, max: 0, oldStarMisses: 0, timeMisses: 0 }));
    for (let number = 1; number <= 60; number++) {
      for (let sample = 1; sample <= 20; sample++) {
        let seed = number * 9283 + sample;
        const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
        const initial = createLevel(number, random);
        let current = initial;
        let moves = 0;
        for (const cell of initial.cells.filter(cell => cell.onPath && !initial.frozen.includes(cell.id))) {
          while (maskFor(cell.kind, current.cells[cell.id].rotation) !== maskFor(cell.kind, cell.solvedRotation)) {
            current = rotateCell(current, cell.id);
            moves++;
          }
        }
        expect(isSolved(current)).toBe(true);
        expect(moves).toBe(solutionMoves(initial));
        expect(moves).toBe(initial.parMoves);
        expect(current.parMoves).toBe(initial.parMoves);
        if (initial.moveLimit !== null) expect(moves).toBeLessThan(initial.moveLimit);
        const chapter = chapters[Math.floor((number - 1) / 10)];
        chapter.min = Math.min(chapter.min, moves);
        chapter.max = Math.max(chapter.max, moves);
        if (moves > initial.path.length * 2) chapter.oldStarMisses++;
        if (earnedStars({ moves, seconds: moves * 1.5, hints: 0 }, current) !== 3) chapter.timeMisses++;
      }
    }
    console.log('Campaign balance samples:', JSON.stringify(chapters));
    expect(chapters.every(chapter => chapter.timeMisses === 0)).toBe(true);
  });
});
