export type PipeKind = 'straight' | 'elbow' | 'tee' | 'cross';
export type Dir = 'N' | 'E' | 'S' | 'W';

export interface Cell {
  id: number;
  row: number;
  col: number;
  kind: PipeKind;
  rotation: number;
  solvedRotation: number;
  onPath: boolean;
}

export interface Level {
  level: number;
  size: number;
  sourceRow: number;
  sinkRow: number;
  cells: Cell[];
  path: number[];
  checkpoints: number[];
  frozen: number[];
  timeLimit: number | null;
  moveLimit: number | null;
  parMoves?: number;
}

export interface WaterResult {
  watered: Set<number>;
  sourceConnected: boolean;
  solved: boolean;
}

export interface LevelResult {
  moves: number;
  seconds: number;
  hints: number;
}

export interface BestRecord extends LevelResult {
  at: string;
}

export interface Progress {
  unlocked: number;
  best: Record<string, BestRecord>;
  stars: Record<string, number>;
  rushBest: number;
  endlessBest: number;
  daily: Record<string, BestRecord>;
}

export type GameMode = 'campaign' | 'rush' | 'endless' | 'daily';
export interface LevelRules {
  size: number;
  timeLimit: number | null;
  moveLimited: boolean;
  checkpoints: number;
  frozen: number;
}
export interface Chapter {
  name: string;
  subtitle: string;
  start: number;
  end: number;
}

export const MAX_LEVEL = 60;
export const RUSH_SECONDS = 180;
export const RUSH_BONUS = 20;
export const CHAPTERS: Chapter[] = [
  { name: '花圃初醒', subtitle: '熟悉水路 · 自由思考', start: 1, end: 10 },
  { name: '日落之前', subtitle: '倒计时开启 · 与时间赛跑', start: 11, end: 20 },
  { name: '阀门迷径', subtitle: '点亮阀门 · 别漏掉支路', start: 21, end: 30 },
  { name: '精打细算', subtitle: '旋转限步 · 每一步都算数', start: 31, end: 40 },
  { name: '古老水渠', subtitle: '固定管道 · 找到突破口', start: 41, end: 50 },
  { name: '暴风抢修', subtitle: '混合挑战 · 花园终极考验', start: 51, end: 60 },
];

export function campaignRules(levelNumber: number): LevelRules {
  const level = Math.max(1, Math.min(MAX_LEVEL, Math.floor(levelNumber) || 1));
  const chapter = Math.floor((level - 1) / 10);
  return {
    size: chapter === 0 ? 5 : chapter === 1 ? 6 : chapter < 4 ? 7 : 8,
    timeLimit: chapter === 1 ? 180 - ((level - 11) % 10) * 6
      : chapter === 2 ? 180 : chapter === 4 ? 210 : chapter === 5 ? 150 : null,
    moveLimited: chapter === 3 || chapter === 5,
    checkpoints: chapter >= 2 ? (chapter === 5 ? 3 : 2) : 0,
    frozen: chapter >= 4 ? (chapter === 5 ? 6 : 4) : 0,
  };
}

export function chapterFor(level: number): Chapter {
  return CHAPTERS[Math.floor((Math.max(1, Math.min(MAX_LEVEL, level)) - 1) / 10)];
}
export const PIPE_KINDS: PipeKind[] = ['straight', 'elbow', 'tee', 'cross'];
export const KIND_LABELS: Record<PipeKind, string> = {
  straight: '直管',
  elbow: '弯管',
  tee: '三通',
  cross: '十字管',
};

const BASE_MASK: Record<PipeKind, number> = {
  straight: 1 | 4,
  elbow: 1 | 2,
  tee: 1 | 2 | 4,
  cross: 1 | 2 | 4 | 8,
};

const BITS: Record<Dir, number> = { N: 1, E: 2, S: 4, W: 8 };
const DIRECTIONS: Dir[] = ['N', 'E', 'S', 'W'];
const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };
const DELTA: Record<Dir, [number, number]> = {
  N: [-1, 0],
  E: [0, 1],
  S: [1, 0],
  W: [0, -1],
};

export function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rotateMask(mask: number, turns: number): number {
  let result = mask & 15;
  const count = ((turns % 4) + 4) % 4;
  for (let turn = 0; turn < count; turn += 1) {
    result = ((result << 1) & 15) | (result >> 3);
  }
  return result;
}

export function maskFor(kind: PipeKind, rotation: number): number {
  return rotateMask(BASE_MASK[kind], rotation);
}

export function cellMask(cell: Cell): number {
  return maskFor(cell.kind, cell.rotation);
}

export function maskDirections(mask: number): Dir[] {
  return DIRECTIONS.filter(direction => (mask & BITS[direction]) !== 0);
}

export function rotationForMask(kind: PipeKind, target: number): number {
  for (let rotation = 0; rotation < 4; rotation += 1) {
    if (maskFor(kind, rotation) === target) return rotation;
  }
  return 0;
}

function pathDirection(from: { row: number; col: number }, to: { row: number; col: number }): Dir {
  if (to.row < from.row) return 'N';
  if (to.row > from.row) return 'S';
  if (to.col > from.col) return 'E';
  return 'W';
}

function kindForMask(mask: number): PipeKind {
  const count = maskDirections(mask).length;
  if (count === 4) return 'cross';
  if (count === 3) return 'tee';
  if (count === 2) {
    const [first, second] = maskDirections(mask);
    return OPPOSITE[first] === second ? 'straight' : 'elbow';
  }
  return 'straight';
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function randomPath(
  size: number,
  sourceRow: number,
  sinkRow: number,
  random: () => number,
): Array<{ row: number; col: number }> {
  const start = { row: sourceRow, col: 0 };
  const target = { row: sinkRow, col: size - 1 };
  const visited = new Set<string>();
  const path: Array<{ row: number; col: number }> = [];
  let attempts = 0;

  const walk = (row: number, col: number): boolean => {
    attempts += 1;
    if (attempts > 120000) return false;
    const key = `${row}:${col}`;
    if (visited.has(key)) return false;
    visited.add(key);
    path.push({ row, col });
    if (row === target.row && col === target.col) return true;

    const options = shuffle(DIRECTIONS, random)
      .map(direction => {
        const [dr, dc] = DELTA[direction];
        return { row: row + dr, col: col + dc };
      })
      .filter(next => next.row >= 0 && next.row < size && next.col >= 0 && next.col < size)
      .filter(next => !visited.has(`${next.row}:${next.col}`));

    for (const next of options) {
      if (walk(next.row, next.col)) return true;
    }
    path.pop();
    visited.delete(key);
    return false;
  };

  if (walk(start.row, start.col) && path.length >= size + 1) return path;

  path.length = 0;
  if (sourceRow === sinkRow) {
    for (let col = 0; col < size; col += 1) path.push({ row: sourceRow, col });
    return path;
  }

  path.push({ row: sourceRow, col: 0 }, { row: sourceRow, col: 1 });
  const step = sinkRow > sourceRow ? 1 : -1;
  for (let row = sourceRow + step; row !== sinkRow + step; row += step) {
    path.push({ row, col: 1 });
  }
  for (let col = 2; col < size; col += 1) path.push({ row: sinkRow, col });
  return path;
}

function makePathCells(size: number, path: Array<{ row: number; col: number }>): Map<number, number> {
  const masks = new Map<number, number>();
  path.forEach((point, index) => {
    let mask = 0;
    if (index > 0) mask |= BITS[pathDirection(point, path[index - 1])];
    if (index < path.length - 1) mask |= BITS[pathDirection(point, path[index + 1])];
    if (index === 0) mask |= BITS.W;
    if (index === path.length - 1) mask |= BITS.E;
    masks.set(point.row * size + point.col, mask);
  });
  return masks;
}

export function createLevel(
  levelNumber: number,
  random: () => number = mulberry32(20261214 + Math.max(1, Math.min(MAX_LEVEL, Math.floor(levelNumber) || 1)) * 7919),
  rules: LevelRules = campaignRules(levelNumber),
): Level {
  const level = Math.max(1, Math.min(MAX_LEVEL, Math.floor(levelNumber) || 1));
  const size = Math.max(5, Math.min(8, Math.floor(rules.size)));
  const sourceRow = Math.floor(random() * size);
  const sinkRow = Math.floor(random() * size);
  const path = randomPath(size, sourceRow, sinkRow, random);
  const pathMasks = makePathCells(size, path);
  const pathIds = path.map(point => point.row * size + point.col);
  const checkpointCount = Math.min(rules.checkpoints, Math.max(0, pathIds.length - 3));
  const checkpoints = Array.from({ length: checkpointCount }, (_, index) =>
    pathIds[Math.round(((index + 1) * (pathIds.length - 1)) / (checkpointCount + 1))],
  );
  const frozenCandidates = shuffle(pathIds.slice(2, -1).filter(id => !checkpoints.includes(id)), random);
  const frozen = frozenCandidates.slice(0, Math.min(rules.frozen, frozenCandidates.length));
  const decoyPositions: number[] = [];

  for (let id = 0; id < size * size; id += 1) {
    if (!pathMasks.has(id)) decoyPositions.push(id);
  }

  const decoyKinds = shuffle(PIPE_KINDS, random);
  const cells: Cell[] = [];
  for (let id = 0; id < size * size; id += 1) {
    const row = Math.floor(id / size);
    const col = id % size;
    const controlledMask = pathMasks.get(id);
    if (controlledMask !== undefined) {
      const kind = kindForMask(controlledMask);
      const solvedRotation = rotationForMask(kind, controlledMask);
      const alternatives = [0, 1, 2, 3].filter(
        rotation => maskFor(kind, rotation) !== controlledMask,
      );
      const rotation = alternatives.length
        ? alternatives[Math.floor(random() * alternatives.length)]
        : solvedRotation;
      cells.push({
        id,
        row,
        col,
        kind,
        rotation,
        solvedRotation,
        onPath: true,
      });
      continue;
    }

    const decoyIndex = decoyPositions.indexOf(id);
    const kind = decoyIndex < 4
      ? decoyKinds[decoyIndex]
      : PIPE_KINDS[Math.floor(random() * PIPE_KINDS.length)];
    const rotation = Math.floor(random() * 4);
    cells.push({
      id,
      row,
      col,
      kind,
      rotation,
      solvedRotation: rotation,
      onPath: false,
    });
  }

  for (const id of frozen) cells[id].rotation = cells[id].solvedRotation;
  const moveLimit = rules.moveLimited
    ? Math.ceil(pathIds.length * 2.8 + size * 2)
    : null;
  const result: Level = {
    level, size, sourceRow, sinkRow, cells, path: pathIds, checkpoints, frozen,
    timeLimit: rules.timeLimit, moveLimit,
  };
  if (isSolved(result)) {
    // Disconnect the inlet, not an arbitrary path tile: a decoy bypass may still carry water.
    const source = cells[pathIds[0]];
    source.rotation = [0, 1, 2, 3].find(rotation => !(maskFor(source.kind, rotation) & BITS.W))!;
  }
  result.parMoves = solutionMoves(result);
  if (rules.moveLimited) result.moveLimit = result.parMoves + Math.max(size, Math.ceil(result.parMoves * 0.5));
  if (result.timeLimit !== null) result.timeLimit = Math.max(result.timeLimit, Math.ceil(result.parMoves * 2.5));
  return result;
}

export function solutionMoves(level: Level): number {
  return level.cells.filter(cell => cell.onPath && !level.frozen.includes(cell.id)).reduce((total, cell) => {
    const target = maskFor(cell.kind, cell.solvedRotation);
    const turns = [0, 1, 2, 3].find(turn => maskFor(cell.kind, cell.rotation + turn) === target)!;
    return total + turns;
  }, 0);
}

export function rotateCell(level: Level, id: number): Level {
  if (level.frozen.includes(id) || !level.cells[id]) return level;
  return {
    ...level,
    cells: level.cells.map(cell =>
      cell.id === id ? { ...cell, rotation: (cell.rotation + 1) % 4 } : cell,
    ),
  };
}

export function waterState(level: Level): WaterResult {
  const source = level.cells[level.sourceRow * level.size];
  const sink = level.cells[level.sinkRow * level.size + level.size - 1];
  const watered = new Set<number>();
  if (!(cellMask(source) & BITS.W)) {
    return { watered, sourceConnected: false, solved: false };
  }

  const queue: Cell[] = [source];
  watered.add(source.id);
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const cell = queue[cursor];
    const open = maskDirections(cellMask(cell));
    for (const direction of open) {
      const [dr, dc] = DELTA[direction];
      const row = cell.row + dr;
      const col = cell.col + dc;
      if (row < 0 || row >= level.size || col < 0 || col >= level.size) continue;
      const neighbour = level.cells[row * level.size + col];
      if (!(cellMask(neighbour) & BITS[OPPOSITE[direction]])) continue;
      if (watered.has(neighbour.id)) continue;
      watered.add(neighbour.id);
      queue.push(neighbour);
    }
  }

  return {
    watered,
    sourceConnected: true,
    solved: watered.has(sink.id) && (cellMask(sink) & BITS.E) !== 0 &&
      level.checkpoints.every(id => watered.has(id)),
  };
}

export function isSolved(level: Level): boolean {
  return waterState(level).solved;
}

export function isPathCell(level: Level, id: number): boolean {
  return level.path.includes(id);
}

export function hintCell(level: Level): Cell | null {
  const water = waterState(level);
  const wrong = level.cells.filter(cell =>
    cell.onPath && cellMask(cell) !== maskFor(cell.kind, cell.solvedRotation),
  );
  if (!wrong.length) return null;
  return (
    wrong.find(cell => !water.watered.has(cell.id)) ??
    wrong.find(cell => water.watered.has(cell.id)) ??
    null
  );
}

export function applyHint(level: Level): { level: Level; cell: Cell | null } {
  const target = hintCell(level);
  if (!target) return { level, cell: null };
  return {
    level: {
      ...level,
      cells: level.cells.map(cell =>
        cell.id === target.id ? { ...cell, rotation: cell.solvedRotation } : cell,
      ),
    },
    cell: target,
  };
}

export function solvedPathCount(level: Level): number {
  return level.cells.filter(
    cell => cell.onPath && cellMask(cell) === maskFor(cell.kind, cell.solvedRotation),
  ).length;
}

export function pathLength(level: Level): number {
  return level.path.length;
}

export function createChallenge(mode: Exclude<GameMode, 'campaign'>, round = 1, date = dailyKey()): Level {
  const stage = Math.max(1, Math.floor(round) || 1);
  const rules: LevelRules = mode === 'daily'
    ? { size: 7, timeLimit: 180, moveLimited: true, checkpoints: 2, frozen: 3 }
    : {
      size: Math.min(8, 5 + Math.floor((stage - 1) / 3)),
      timeLimit: null,
      moveLimited: false,
      checkpoints: stage >= 4 ? Math.min(3, Math.floor(stage / 4)) : 0,
      frozen: stage >= 7 ? Math.min(5, Math.floor(stage / 3)) : 0,
    };
  const random = mode === 'daily' ? mulberry32(hashSeed(`waterworks:${date}`)) : Math.random;
  return createLevel(Math.min(MAX_LEVEL, stage), random, rules);
}

function hashSeed(value: string): number {
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

/** A shared UTC+8 day, independent of the player's device timezone. */
export function dailyKey(now = new Date()): string {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

export function earnedStars(result: LevelResult, level: Level): number {
  if (result.hints > 0) return 1;
  const target = starTargets(level);
  const efficient = result.moves <= target.moves;
  const quick = result.seconds <= target.seconds;
  return efficient && quick ? 3 : 2;
}

export function starTargets(level: Level): { moves: number; seconds: number } {
  const par = level.parMoves ?? Math.ceil(level.path.length * 2);
  return { moves: par + Math.max(2, Math.ceil(par * 0.25)), seconds: Math.floor((level.timeLimit ?? 180) * 0.65) };
}

export function createProgress(): Progress {
  return { unlocked: 1, best: {}, stars: {}, rushBest: 0, endlessBest: 0, daily: {} };
}

function parseRecords(value: unknown, validKey: (key: string) => boolean): Record<string, BestRecord> {
  const records: Record<string, BestRecord> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return records;
  for (const [key, item] of Object.entries(value)) {
    if (!validKey(key) || !item || typeof item !== 'object') continue;
    const record = item as Partial<BestRecord>;
    if (![record.moves, record.seconds, record.hints].every(number => typeof number === 'number' && Number.isFinite(number) && number >= 0)) continue;
    records[key] = {
      moves: Math.max(1, Math.floor(record.moves!)),
      seconds: Math.floor(record.seconds!),
      hints: Math.floor(record.hints!),
      at: typeof record.at === 'string' ? record.at : '',
    };
  }
  return records;
}

export function parseProgress(raw: string | null): Progress {
  if (!raw) return createProgress();
  try {
    const parsed = JSON.parse(raw) as Partial<Progress>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return createProgress();
    const levelKey = (key: string) => /^(?:[1-9]|[1-5]\d|60)$/.test(key);
    const best = parseRecords(parsed.best, levelKey);
    const stars: Record<string, number> = {};
    for (const key of Object.keys(best)) {
      const value = parsed.stars?.[key];
      stars[key] = typeof value === 'number' && Number.isFinite(value)
        ? Math.max(1, Math.min(3, Math.floor(value))) : 1;
    }
    const safeCount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    return {
      unlocked: Math.max(
        Number.isFinite(parsed.unlocked) ? Math.max(1, Math.min(MAX_LEVEL, Math.floor(parsed.unlocked!))) : 1,
        ...Object.keys(best).map(key => Math.min(MAX_LEVEL, Number(key) + 1)),
      ),
      best, stars,
      rushBest: safeCount(parsed.rushBest),
      endlessBest: safeCount(parsed.endlessBest),
      daily: parseRecords(parsed.daily, key => /^\d{4}-\d{2}-\d{2}$/.test(key)),
    };
  } catch {
    return createProgress();
  }
}

function betterThan(candidate: LevelResult, previous: BestRecord | undefined): boolean {
  if (!previous) return true;
  if (candidate.seconds !== previous.seconds) return candidate.seconds < previous.seconds;
  return candidate.moves < previous.moves;
}

export function recordDaily(
  progress: Progress,
  day: string,
  result: LevelResult,
  now = new Date(),
): Progress {
  const previous = progress.daily[day];
  const best = betterThan(result, previous) ? { ...result, at: now.toISOString() } : previous;
  return best === previous ? progress : { ...progress, daily: { ...progress.daily, [day]: best } };
}

export function recordWin(
  progress: Progress,
  level: number,
  result: LevelResult,
  now = new Date(),
  stars = 1,
): Progress {
  const key = String(level);
  const previous = progress.best[key];
  const best = betterThan(result, previous)
    ? { ...result, at: now.toISOString() }
    : previous;
  return {
    ...progress,
    unlocked: Math.max(progress.unlocked, Math.min(MAX_LEVEL, level + 1)),
    best: best === previous ? progress.best : { ...progress.best, [key]: best },
    stars: { ...progress.stars, [key]: Math.max(progress.stars[key] ?? 0, Math.max(1, Math.min(3, stars))) },
  };
}

export function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}
