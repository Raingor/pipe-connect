import { RUSH_BONUS, RUSH_SECONDS, type GameMode, type Level } from './engine';

export type RunStatus = 'ready' | 'playing' | 'won' | 'lost';
export type FailureReason = 'time' | 'moves' | null;

/** One authoritative wall clock. Tab throttling and open dialogs never pause a run. */
export class Session {
  status: RunStatus = 'ready';
  failure: FailureReason = null;
  moves = 0;
  hints = 0;
  cleared = 0;
  startedAt: number | null = null;
  roundStartedAt: number | null = null;
  deadline: number | null = null;
  endedAt: number | null = null;

  constructor(public mode: GameMode, public level: Level) {}

  start(now: number): void {
    if (this.status !== 'ready') return;
    this.status = 'playing';
    this.startedAt = now;
    this.roundStartedAt = now;
    const seconds = this.mode === 'rush' ? RUSH_SECONDS : this.level.timeLimit;
    this.deadline = seconds === null ? null : now + seconds * 1000;
  }

  tick(now: number): RunStatus {
    if (this.status === 'playing' && this.deadline !== null && now >= this.deadline) {
      this.status = 'lost';
      this.failure = 'time';
      this.endedAt = this.deadline;
    }
    return this.status;
  }

  canAct(now: number): boolean {
    this.tick(now);
    return this.status === 'ready' || this.status === 'playing';
  }

  /** Call after a legal rotation/hint, checking victory before the last-step loss. */
  commit(now: number, solved: boolean, hint = false): boolean {
    if (!this.canAct(now)) return false;
    this.start(now);
    this.moves += 1;
    if (hint) this.hints += 1;
    if (solved) {
      this.status = 'won';
      this.endedAt = now;
      this.cleared += 1;
    } else if (this.level.moveLimit !== null && this.moves >= this.level.moveLimit) {
      this.status = 'lost';
      this.failure = 'moves';
      this.endedAt = now;
    }
    return true;
  }

  remaining(now: number): number | null {
    if (this.deadline === null) return this.mode === 'rush' ? RUSH_SECONDS : this.level.timeLimit;
    return Math.max(0, Math.ceil((this.deadline - (this.endedAt ?? now)) / 1000));
  }

  elapsed(now: number): number {
    return this.roundStartedAt === null ? 0 : Math.max(0, Math.floor(((this.endedAt ?? now) - this.roundStartedAt) / 1000));
  }

  /** Rush rolls straight into the next puzzle; no result screen can stop the clock. */
  advanceRush(level: Level, now: number): void {
    if (this.mode !== 'rush' || this.status !== 'won') return;
    this.deadline = this.deadline! + RUSH_BONUS * 1000;
    this.level = level;
    this.status = 'playing';
    this.moves = 0;
    this.hints = 0;
    this.failure = null;
    this.endedAt = null;
    this.roundStartedAt = now;
    this.tick(now);
  }
}
