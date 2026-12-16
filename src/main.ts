import './style.css';
import { icon } from './icons';
import {
  CHAPTERS,
  KIND_LABELS,
  MAX_LEVEL,
  RUSH_BONUS,
  RUSH_SECONDS,
  applyHint,
  cellMask,
  chapterFor,
  createChallenge,
  createLevel,
  createProgress,
  dailyKey,
  earnedStars,
  starTargets,
  formatTime,
  hintCell,
  maskDirections,
  parseProgress,
  recordDaily,
  recordWin,
  rotateCell,
  waterState,
  type GameMode,
  type Cell,
  type Dir,
  type Level,
  type Progress,
} from './engine';
import { Session } from './session';
import { awardGamePoints, mountPointsPanel } from './points';

const SAVE_KEY = 'joke-bear-pipe-progress-v1';
const appElement = document.querySelector<HTMLDivElement>('#app');
if (!appElement) throw new Error('缺少应用挂载节点');
const app: HTMLDivElement = appElement;
mountPointsPanel('接水管');

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let progress: Progress = loadProgress();
let mode: GameMode = 'campaign';
let baseLevel = createLevel(progress.unlocked);
let level = cloneLevel(baseLevel);
let session = new Session(mode, level);
let runId = crypto.randomUUID();
let generatedBoards = 0;
let currentDay = dailyKey();
let overlayOpener: HTMLElement | null = null;
let timer: number | undefined;
let toastTimer: number | undefined;
const MODE_LABELS: Record<GameMode, string> = {
  campaign: '60 关主线', rush: '180 秒冲刺', daily: '每日挑战', endless: '无限练习',
};
const MODE_NOTES: Record<GameMode, string> = {
  campaign: '六章六十关，难度逐步升级。',
  rush: `限时 ${formatTime(RUSH_SECONDS)}，每通一盘奖励 ${RUSH_BONUS} 秒！`,
  daily: '每天一张全球统一谜题，挑战最佳成绩。',
  endless: '没有时间和步数限制，随机水路逐盘升级，尽情练习。',
};

function loadProgress(): Progress {
  try {
    return parseProgress(localStorage.getItem(SAVE_KEY));
  } catch {
    return createProgress();
  }
}

function saveProgress(): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(progress));
  } catch {
    // The game remains playable when storage is unavailable.
  }
}

function cloneLevel(source: Level): Level {
  return {
    ...source, cells: source.cells.map(cell => ({ ...cell })), path: [...source.path],
    checkpoints: [...source.checkpoints], frozen: [...source.frozen],
  };
}

function elapsedSeconds(): number {
  return session.elapsed(Date.now());
}

function startClock(): void {
  if (session.status !== 'ready') return;
  session.start(Date.now());
  timer = window.setInterval(() => {
    session.tick(Date.now());
    updateStats();
    if (session.status === 'lost') finishFailure();
  }, 250);
}

function stopClock(): void {
  if (timer !== undefined) window.clearInterval(timer);
  timer = undefined;
}

function renderShell(): void {
  app.innerHTML = `
    <div class="paper-shell">
      <header class="topbar">
        <a class="brand" href="./" aria-label="接水管首页">
          <span class="brand-mark">${icon('arrowTurn')}</span>
          <span class="brand-copy">
            <strong>接水管</strong>
            <small>JOKE BEAR'S WATERWORKS</small>
          </span>
        </a>
        <div class="topbar-tools">
          <label class="mode-picker"><span class="sr-only">选择玩法</span>
            <select id="mode-select" aria-label="选择玩法">
              <option value="campaign">🌱 60 关主线</option>
              <option value="rush">⏱️ 180 秒冲刺</option>
              <option value="daily">📅 每日挑战</option>
              <option value="endless">♾️ 无限练习</option>
            </select>
          </label>
          <div class="level-nav" aria-label="关卡选择">
            <button class="round-button" type="button" data-action="prev-level" aria-label="上一关">${icon('chevronLeft')}</button>
            <button class="level-label" type="button" data-action="levels-open" aria-label="打开关卡目录">第 <strong id="level-number">${level.level}</strong> 关 <span>/ ${MAX_LEVEL}</span></button>
            <button class="round-button" type="button" data-action="next-level" aria-label="下一关">${icon('chevronRight')}</button>
          </div>
        </div>
      </header>

      <main class="layout">
        <section class="game-card" aria-labelledby="game-title">
          <div class="game-heading">
            <div>
              <p class="eyebrow" id="mode-eyebrow">小熊的花圃水路 · 六章六十关</p>
              <h1 id="game-title">把清水送到花圃</h1>
              <p class="lede" id="mode-note">点一下管道，它就会顺时针转 90 度。让水从左边出发，顺利抵达右边。</p>
            </div>
            <div class="stat-strip" aria-label="本关数据">
              <div class="stat">
                <span id="moves-label">${icon('steps')} 步数</span>
                <strong id="stat-moves">0</strong>
              </div>
              <div class="stat">
                <span id="time-label">${icon('timer')} 用时</span>
                <strong id="stat-time">00:00</strong>
              </div>
              <div class="stat">
                <span id="third-label">${icon('bulb')} 提示</span>
                <strong id="stat-hints">0</strong>
              </div>
            </div>
          </div>

          <div class="challenge-brief">
            <div class="chapter-line"><span id="chapter-name"></span><button type="button" class="text-button" data-action="levels-open">关卡目录 ${icon('chevronRight')}</button></div>
            <p id="rule-note" class="rule-note"></p>
            <div id="rule-tags" class="rule-tags" aria-label="本关规则"></div>
          </div>
          <div class="board-card">
            <div class="board-caption">
              <span class="caption-side source">${icon('drop')} 水源</span>
              <span class="caption-note">水源在左，花圃在右</span>
              <span class="caption-side sink">花圃 ${icon('flower')}</span>
            </div>
            <div class="board-frame">
              <div id="board" class="board" aria-label="水管棋盘"></div>
            </div>
            <div class="board-legend">
              <span><i class="legend-swatch dry"></i>未通水</span>
              <span><i class="legend-swatch wet"></i>已通水</span>
              <span id="special-legend"></span>
              <span class="legend-tip">${icon('rotate')} 点击旋转</span>
            </div>
          </div>

          <div class="action-row">
            <button class="secondary-button" type="button" data-action="reset">${icon('reset')} 重置本关</button>
            <button class="primary-button" type="button" data-action="hint">${icon('bulb')} 提示一格</button>
            <button class="success-button" type="button" data-action="next-level" data-overlay-next hidden>下一关 ${icon('chevronRight')}</button>
          </div>
        </section>

        <aside class="bear-aside" aria-label="小熊陪伴">
          <div class="bear-card">
            <div class="bear-halo"></div>
            <img class="bear-image" src="./characters/classic.webp" alt="Joke Bear 小熊" width="320" height="320" />
            <span class="tape tape-one" aria-hidden="true"></span>
            <span class="tape tape-two" aria-hidden="true"></span>
          </div>
          <div class="bear-side-copy">
            <p class="speech-kicker">小熊说</p>
            <p id="bear-bubble" class="bear-bubble">水管都歪掉了。别担心，我们可以一格一格慢慢转回来。</p>
            <div class="mini-progress">
              <span class="mini-progress-top"><span>已解锁关卡</span><strong id="progress-text">1 / ${MAX_LEVEL}</strong></span>
              <div class="progress-track" role="progressbar" aria-label="通关进度" aria-valuemin="0" aria-valuemax="${MAX_LEVEL}" aria-valuenow="1">
                <span id="progress-fill"></span>
              </div>
            </div>
            <div class="best-note">
              ${icon('spark')}
              <span id="best-note">这一关还没有最好成绩，慢慢来就好。</span>
            </div>
          </div>
        </aside>
      </main>

      <footer class="footer">
        <span>Joke Bear 的水路冒险</span>
        <span class="footer-dot" aria-hidden="true"></span>
        <span>无需登录，进度保存在本机</span>
      </footer>
    </div>
    <div id="win-root"></div>
    <div id="toast" class="toast" role="status"></div>
    <div id="live" class="sr-only" aria-live="polite"></div>
  `;
  document.addEventListener('click', onClick);
  app.addEventListener('change', event => {
    const target = event.target as HTMLSelectElement | null;
    if (target?.id === 'mode-select') setMode(target.value as GameMode);
  });
  document.addEventListener('keydown', onKeyDown);
  renderLevel();
}

function onClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  const cell = target.closest<HTMLButtonElement>('[data-index]');
  if (cell) {
    handleRotate(Number(cell.dataset.index));
    return;
  }
  const levelChoice = target.closest<HTMLButtonElement>('[data-level-choice]');
  if (levelChoice) {
    selectLevel(Number(levelChoice.dataset.levelChoice));
    return;
  }
  const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
  if (!action) return;
  if (action === 'reset') resetLevel();
  if (action === 'hint') useHint();
  if (action === 'levels-open') showLevelPicker();
  if (action === 'overlay-advance') advanceChallenge();
  if (action === 'prev-level') changeLevel(-1);
  if (action === 'next-level') changeLevel(1);
  if (action === 'overlay-close') closeOverlay();
  if (action === 'overlay-replay') {
    closeOverlay();
    resetLevel();
  }
  if (action === 'overlay-next') {
    closeOverlay();
    changeLevel(1);
  }
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const dialog = document.querySelector<HTMLElement>('#win-root [role="dialog"]');
  if (dialog) {
    if (event.key === 'Escape') closeOverlay();
    if (event.key === 'Tab') {
      const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const first = buttons[0];
      const last = buttons.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    return;
  }
  if ((event.target as HTMLElement | null)?.closest('select, input, textarea, [contenteditable="true"]')) return;
  if (event.key.toLowerCase() === 'r') {
    event.preventDefault();
    resetLevel();
  }
  if (event.key.toLowerCase() === 'h') {
    event.preventDefault();
    useHint();
  }
}

function renderLevel(): void {
  stopClock();
  session = new Session(mode, level);
  document.querySelector('#win-root')!.innerHTML = '';
  const shell = document.querySelector<HTMLElement>('.paper-shell');
  if (shell) shell.inert = false;
  overlayOpener = null;
  const levelNumber = document.querySelector('#level-number');
  if (levelNumber) levelNumber.textContent = String(level.level);
  const modeSelect = document.querySelector<HTMLSelectElement>('#mode-select');
  if (modeSelect) modeSelect.value = mode;
  const note = document.querySelector('#mode-note');
  if (note) note.textContent = mode === 'campaign'
    ? `点击旋转管道，让水穿过所有 ◇ 阀门抵达花圃。首次操作才开始计时；提示计一步，使用后本关可得一星。三星：无提示、${starTargets(level).moves} 步内且 ${starTargets(level).seconds} 秒内完成。`
    : `${MODE_NOTES[mode]} 首次操作开始计时，可随时重开或切换玩法。`;
  renderBoard();
  updateStats();
  updateBear();
  updateControls();
}

function renderBoard(focusIndex?: number): void {
  const board = document.querySelector<HTMLDivElement>('#board');
  if (!board) return;
  const water = waterState(level);
  const sourceId = level.sourceRow * level.size;
  const sinkId = level.sinkRow * level.size + level.size - 1;
  board.style.setProperty('--size', String(level.size));
  board.innerHTML = level.cells
    .map(cell => {
      const wet = water.watered.has(cell.id);
      const sourceMark = cell.id === sourceId
        ? `<span class="cell-mark source-mark" aria-hidden="true">${icon('drop')}</span>`
        : '';
      const sinkMark = cell.id === sinkId
        ? `<span class="cell-mark sink-mark" aria-hidden="true">${icon('flower')}</span>`
        : '';
      const checkpoint = level.checkpoints.includes(cell.id);
      const frozen = level.frozen.includes(cell.id);
      const specialMark = checkpoint
        ? `<span class="valve-mark" aria-hidden="true">${wet ? '✓' : '◇'}</span>`
        : frozen ? `<span class="fixed-mark" aria-hidden="true">${icon('lock')}</span>` : '';
      const classes = [
        'cell',
        wet ? 'watered' : '',
        checkpoint ? 'valve-cell' : '',
        frozen ? 'fixed-cell' : '',
        cell.id === sourceId ? 'source-cell' : '',
        cell.id === sinkId ? 'sink-cell' : '',
      ].filter(Boolean).join(' ');
      return `<button
        type="button"
        class="${classes}"
        data-index="${cell.id}"
        data-kind="${cell.kind}"
        data-rotation="${cell.rotation}"
        ${frozen || session.status === 'won' || session.status === 'lost' ? 'disabled' : ''}
        aria-label="第 ${cell.row + 1} 行第 ${cell.col + 1} 列，${KIND_LABELS[cell.kind]}，旋转 ${cell.rotation * 90} 度${wet ? '，已通水' : ''}${checkpoint ? '，必经阀门' : ''}${frozen ? '，固定不可旋转' : ''}"
      >${pipeSvg(cell, wet)}${sourceMark}${sinkMark}${specialMark}</button>`;
    })
    .join('');
  board.setAttribute(
    'aria-label',
    `第 ${level.level} 关水管棋盘，${level.size} 行 ${level.size} 列。水源在第 ${level.sourceRow + 1} 行左侧，花圃在第 ${level.sinkRow + 1} 行右侧。`,
  );
  if (focusIndex !== undefined) {
    board.querySelector<HTMLButtonElement>(`[data-index="${focusIndex}"]`)?.focus({ preventScroll: true });
  }
}

function pipeSvg(cell: Cell, wet: boolean): string {
  const directions = maskDirections(cellMask(cell));
  const ends: Record<Dir, [number, number]> = {
    N: [50, 5],
    E: [95, 50],
    S: [50, 95],
    W: [5, 50],
  };
  const segments = directions
    .map(direction => {
      const [x, y] = ends[direction];
      return `<line class="pipe-body" x1="50" y1="50" x2="${x}" y2="${y}"/><line class="pipe-core" x1="50" y1="50" x2="${x}" y2="${y}"/>`;
    })
    .join('');
  return `<svg class="pipe-art${wet ? ' wet' : ''}" viewBox="0 0 100 100" aria-hidden="true">
    <g>${segments}</g>
    <circle class="pipe-hub-body" cx="50" cy="50" r="13"/>
    <circle class="pipe-hub-core" cx="50" cy="50" r="6"/>
  </svg>`;
}

function canInteract(): boolean {
  if (mode === 'daily' && session.status === 'ready' && currentDay !== dailyKey()) {
    currentDay = dailyKey();
    baseLevel = createChallenge('daily', 1, currentDay);
    level = cloneLevel(baseLevel);
    renderLevel();
    showToast('新的一天到了！今日谜题已更新。');
    return false;
  }
  if (document.querySelector('#win-root')?.children.length) return false;
  if (!session.canAct(Date.now())) {
    if (session.status === 'lost') finishFailure();
    return false;
  }
  return true;
}

function handleRotate(index: number): void {
  if (!canInteract() || level.frozen.includes(index) || !level.cells[index]) return;
  const now = Date.now();
  startClock();
  const kind = level.cells[index].kind;
  const rotated = rotateCell(level, index);
  const solved = waterState(rotated).solved;
  if (!session.commit(now, solved)) return;
  level = rotated;
  afterAction(index);
  announce(`${KIND_LABELS[kind]}已旋转。${solved ? '水路接通了。' : '继续连接水路。'}`);
}

function useHint(): void {
  if (!canInteract()) return;
  if (mode === 'rush') {
    showToast('冲刺模式不能使用提示，靠你自己啦！');
    return;
  }
  const target = hintCell(level);
  if (!target) return;
  const now = Date.now();
  startClock();
  const result = applyHint(level);
  if (!session.commit(now, waterState(result.level).solved, true)) return;
  level = result.level;
  afterAction(result.cell?.id, true);
  showToast(`提示：第 ${target.row + 1} 行第 ${target.col + 1} 列的${KIND_LABELS[target.kind]}转正了。`);
  announce('提示已使用，计入一步。');
}

function afterAction(index?: number, afterHint = false): void {
  renderBoard(index);
  updateStats();
  updateBear(afterHint);
  updateControls();
  if (session.status === 'won') finishLevel();
  else if (session.status === 'lost') finishFailure();
}

function finishLevel(): void {
  awardGamePoints('pipe-connect', runId);
  const result = { moves: session.moves, seconds: elapsedSeconds(), hints: session.hints };
  if (mode === 'campaign') {
    progress = recordWin(progress, level.level, result, new Date(), earnedStars(result, level));
  } else if (mode === 'daily') {
    progress = recordDaily(progress, currentDay, result);
  } else if (mode === 'endless') {
    progress.endlessBest = Math.max(progress.endlessBest, generatedBoards + 1);
  } else {
    progress.rushBest = Math.max(progress.rushBest, session.cleared);
  }
  saveProgress();
  if (mode === 'rush') {
    generatedBoards += 1;
    const next = createChallenge('rush', generatedBoards + 1);
    baseLevel = next;
    level = cloneLevel(next);
    session.advanceRush(level, Date.now());
    runId = crypto.randomUUID();
    showToast(`第 ${session.cleared} 盘接通！奖励 +${RUSH_BONUS} 秒，下一盘继续！`);
    renderBoard();
    updateStats();
    updateControls();
    updateBear();
    announce(`已接通 ${session.cleared} 盘，奖励 ${RUSH_BONUS} 秒。`);
    return;
  }
  stopClock();
  renderBoard();
  updateStats();
  updateBear();
  updateControls();
  announce('水路接通！成绩已记录。');
  showWin();
}

function showWin(): void {
  const isFinal = mode === 'campaign' && level.level >= MAX_LEVEL;
  const result = { moves: session.moves, seconds: elapsedSeconds(), hints: session.hints };
  const stars = earnedStars(result, level);
  const record = mode === 'daily' ? progress.daily[currentDay] : progress.best[String(level.level)];
  openOverlay(`
    <section class="win-card" role="dialog" aria-modal="true" aria-labelledby="win-title">
      <button class="win-close" type="button" data-action="overlay-close" aria-label="关闭成绩卡">${icon('close')}</button>
      <div class="win-badge">${icon('drop')}</div>
      <p class="eyebrow">WATER REACHED THE GARDEN</p>
      <h2 id="win-title">${isFinal ? '六十关，全部接通！' : mode === 'daily' ? '今日挑战完成！' : '花圃喝到水啦'}</h2>
      ${mode === 'campaign' ? `<div class="earned-stars" aria-label="本次 ${stars} 星">${'★'.repeat(stars)}<span>${'☆'.repeat(3 - stars)}</span></div>` : ''}
      <p class="win-copy">${isFinal ? '你已经成为花园的水路大师。试试限时冲刺，或者去无限练习中发现新的水路。' : mode === 'daily' ? `${currentDay} · 每日谜题已解开。明天 UTC+8 零点会换新题，也可以重试刷新纪录。` : '每一道弯，都通向一朵花。继续深入花园，还有新的机关等你发现。'}</p>
      <div class="win-grid">
        <div><span>本关步数</span><strong>${session.moves}</strong></div>
        <div><span>完成时间</span><strong>${formatTime(elapsedSeconds())}</strong></div>
        <div><span>使用提示</span><strong>${session.hints}</strong></div>
      </div>
      <div class="win-best">${icon('spark')} ${mode === 'endless' ? `已完成 ${generatedBoards + 1} 盘练习` : `本关最佳：${record ? `${record.moves} 步，${formatTime(record.seconds)}` : '刚刚记录'}`}</div>
      <div class="win-actions">
        ${mode === 'endless'
          ? `<button class="primary-button" type="button" data-action="overlay-advance">再来一盘 ${icon('chevronRight')}</button>`
          : mode === 'campaign' && !isFinal
            ? `<button class="primary-button" type="button" data-action="overlay-next">下一关 ${icon('chevronRight')}</button>`
            : `<button class="primary-button" type="button" data-action="overlay-replay">${icon('reset')} 再挑战一次</button>`}
        <button class="secondary-button" type="button" data-action="overlay-close">看看水路</button>
      </div>
    </section>`);
}

function openOverlay(content: string): void {
  const root = document.querySelector<HTMLDivElement>('#win-root');
  if (!root) return;
  overlayOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const shell = document.querySelector<HTMLElement>('.paper-shell');
  if (shell) shell.inert = true;
  root.innerHTML = `<div class="win-overlay">${content}</div>`;
  root.querySelector<HTMLButtonElement>('button')?.focus();
}

function closeOverlay(): void {
  const root = document.querySelector<HTMLDivElement>('#win-root');
  if (root) root.innerHTML = '';
  const shell = document.querySelector<HTMLElement>('.paper-shell');
  if (shell) shell.inert = false;
  updateControls();
  if (overlayOpener?.isConnected) overlayOpener.focus({ preventScroll: true });
  else document.querySelector<HTMLButtonElement>('#board .cell')?.focus({ preventScroll: true });
  overlayOpener = null;
}

function finishFailure(): void {
  if (session.status !== 'lost') return;
  stopClock();
  renderBoard();
  updateStats();
  updateControls();
  updateBear();
  const reason = mode === 'rush' ? '冲刺结束，辛苦啦！'
    : session.failure === 'time' ? '时间到，再试一次吧！' : '步数用完，再试一次吧！';
  const remaining = session.remaining(Date.now());
  announce(mode === 'rush' ? `冲刺结束，共接通 ${session.cleared} 盘。` : reason);
  openOverlay(`
    <section class="win-card failure-card" role="dialog" aria-modal="true" aria-labelledby="win-title">
      <button class="win-close" type="button" data-action="overlay-close" aria-label="查看棋盘">${icon('close')}</button>
      <div class="win-badge failure-badge">${icon('timer')}</div>
      <p class="eyebrow">NOT THIS TIME · TRY AGAIN</p>
      <h2 id="win-title">${reason}</h2>
      <p class="win-copy">${mode === 'rush' ? `本轮接通 ${session.cleared} 盘，历史最佳 ${progress.rushBest} 盘。重开一轮，试试刷新纪录！` : '别担心，已解锁关卡不受影响。再看一眼水源和出口，下一次一定接得上！'}</p>
      <div class="win-grid"><div><span>本盘步数</span><strong>${session.moves}</strong></div><div><span>${mode === 'rush' ? '接通盘数' : '本盘用时'}</span><strong>${mode === 'rush' ? session.cleared : formatTime(elapsedSeconds())}</strong></div><div><span>剩余时间</span><strong>${remaining === null ? '不限时' : formatTime(remaining)}</strong></div></div>
      <div class="win-actions"><button class="primary-button" type="button" data-action="overlay-replay">${icon('reset')} 立刻重试</button><button class="secondary-button" type="button" data-action="overlay-close">检查管道</button></div>
    </section>`);
}

function resetLevel(): void {
  runId = crypto.randomUUID();
  if (document.querySelector('#win-root')?.children.length) closeOverlay();
  if (mode === 'rush') {
    generatedBoards = 0;
    baseLevel = createChallenge('rush', 1);
  }
  level = cloneLevel(baseLevel);
  renderLevel();
  showToast(mode === 'rush' ? '冲刺记录已清零，准备再次挑战！' : '本关已重置。水管回到了最初的样子。');
  announce('本关已重置。');
}

function changeLevel(delta: number): void {
  if (mode !== 'campaign') {
    showToast('只有六十关主线可以切换关卡。');
    return;
  }
  const next = Math.max(1, Math.min(MAX_LEVEL, level.level + delta));
  if (next === level.level) {
    showToast(delta > 0 ? '先完成本关，就能继续往花园深处走。' : '已经是第一关了。');
    return;
  }
  if (next > progress.unlocked) {
    showToast('先完成本关，就能继续往花园深处走。');
    return;
  }
  baseLevel = createLevel(next);
  runId = crypto.randomUUID();
  level = cloneLevel(baseLevel);
  renderLevel();
  showToast(`来到第 ${next} 关：${chapterFor(next).name}`);
  announce(`已切换至第 ${next} 关。`);
}

function setMode(nextMode: GameMode): void {
  if (!['campaign', 'rush', 'daily', 'endless'].includes(nextMode)) return;
  if (nextMode === mode) return;
  if (document.querySelector('#win-root')?.children.length) closeOverlay();
  stopClock();
  mode = nextMode;
  runId = crypto.randomUUID();
  generatedBoards = 0;
  currentDay = dailyKey();
  baseLevel = mode === 'campaign' ? createLevel(progress.unlocked)
    : mode === 'daily' ? createChallenge('daily', 1, currentDay)
      : createChallenge(mode, 1);
  level = cloneLevel(baseLevel);
  renderLevel();
  const eyebrow = document.querySelector('#mode-eyebrow');
  if (eyebrow) eyebrow.textContent = mode === 'campaign'
    ? '小熊的花圃水路 · 六章六十关'
    : `小熊的花圃水路 · ${MODE_LABELS[mode]}`;
  if (nextMode === 'rush') showToast(`冲刺开始！${formatTime(RUSH_SECONDS)} 内接通尽可能多的水路。`);
  else if (nextMode === 'daily' && progress.daily[currentDay]) showToast('今日挑战已完成，可重试刷新最佳成绩。');
  else showToast(`${MODE_LABELS[nextMode]}已准备好。`);
}

function selectLevel(number: number): void {
  if (mode !== 'campaign' || number < 1 || number > progress.unlocked || number > MAX_LEVEL) return;
  if (document.querySelector('#win-root')?.children.length) closeOverlay();
  baseLevel = createLevel(number);
  runId = crypto.randomUUID();
  level = cloneLevel(baseLevel);
  renderLevel();
  showToast(`第 ${number} 关 · ${chapterFor(number).name}`);
}

function showLevelPicker(): void {
  if (mode !== 'campaign') setMode('campaign');
  const chapters = CHAPTERS.map(chapter => {
    const cards = Array.from({ length: chapter.end - chapter.start + 1 }, (_, index) => {
      const number = chapter.start + index;
      const unlocked = number <= progress.unlocked;
      const stars = progress.stars[String(number)] ?? 0;
      return `<button class="level-chip ${number === level.level ? 'is-current' : ''}" type="button" data-level-choice="${number}" ${unlocked ? '' : 'disabled'} aria-label="第 ${number} 关${unlocked ? `，${stars} 星` : '，未解锁'}">
        <strong>${number}</strong><span>${unlocked ? stars ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}` : '开始' : '锁定'}</span></button>`;
    }).join('');
    return `<section class="chapter-block"><div class="chapter-header"><span class="chapter-index">${String(Math.floor((chapter.start - 1) / 10) + 1).padStart(2, '0')}</span><div><h3>${chapter.name}</h3><p>${chapter.subtitle}</p></div><span class="chapter-range">${chapter.start}—${chapter.end}</span></div><div class="level-grid">${cards}</div></section>`;
  }).join('');
  openOverlay(`<section class="level-dialog" role="dialog" aria-modal="true" aria-labelledby="levels-title">
    <button class="win-close" type="button" data-action="overlay-close" aria-label="关闭关卡目录">${icon('close')}</button>
    <p class="eyebrow">SIX CHAPTERS · SIXTY PIPE PUZZLES</p><h2 id="levels-title">花园探险地图</h2>
    <p class="win-copy">已开放 ${progress.unlocked} / ${MAX_LEVEL} 关 · ${Object.values(progress.stars).reduce((sum, stars) => sum + stars, 0)} / ${MAX_LEVEL * 3} 颗星</p>
    <div class="chapter-list">${chapters}</div>
  </section>`);
}

function advanceChallenge(): void {
  if (mode !== 'endless' || session.status !== 'won') return;
  generatedBoards += 1;
  runId = crypto.randomUUID();
  baseLevel = createChallenge('endless', generatedBoards + 1);
  level = cloneLevel(baseLevel);
  renderLevel();
  showToast(`练习第 ${generatedBoards + 1} 盘 · 水路机关升级！`);
}

function updateStats(): void {
  const movesElement = document.querySelector('#stat-moves');
  const timeElement = document.querySelector('#stat-time');
  const hintsElement = document.querySelector('#stat-hints');
  const movesLabel = document.querySelector('#moves-label');
  const timeLabel = document.querySelector('#time-label');
  const thirdLabel = document.querySelector('#third-label');
  if (movesElement) movesElement.textContent = String(session.moves);
  if (movesLabel) movesLabel.innerHTML = `${icon('steps')} ${mode === 'rush' ? '本盘步数' : '步数'}`;
  if (timeLabel) timeLabel.innerHTML = `${icon('timer')} ${level.timeLimit !== null || mode === 'rush' ? '剩余时间' : '用时'}`;
  const remaining = session.remaining(Date.now());
  if (timeElement) {
    timeElement.textContent = formatTime(remaining ?? elapsedSeconds());
    timeElement.classList.toggle('timer-urgent', remaining !== null && remaining <= 20);
  }
  if (hintsElement) hintsElement.textContent = mode === 'rush' ? String(session.cleared)
    : mode === 'endless' ? String(generatedBoards + 1) : String(session.hints);
  if (thirdLabel) thirdLabel.innerHTML = mode === 'rush'
    ? `${icon('spark')} 已通关` : mode === 'endless' ? `${icon('spark')} 当前盘数` : `${icon('bulb')} 使用提示`;
  const levelNumber = document.querySelector('#level-number');
  if (levelNumber) levelNumber.textContent = mode === 'campaign' ? String(level.level) : MODE_LABELS[mode];
  const chapter = document.querySelector('#chapter-name');
  const ruleNote = document.querySelector('#rule-note');
  const ruleTags = document.querySelector('#rule-tags');
  const specialLegend = document.querySelector('#special-legend');
  if (chapter) chapter.textContent = mode === 'campaign'
    ? `第 ${Math.floor((level.level - 1) / 10) + 1} 章 · ${chapterFor(level.level).name}`
    : MODE_LABELS[mode];
  const checkpointRemaining = level.checkpoints.filter(id => !waterState(level).watered.has(id)).length;
  if (ruleNote) ruleNote.textContent = mode === 'campaign'
    ? chapterFor(level.level).subtitle
    : mode === 'daily' ? `${currentDay} · UTC+8 每日更新 · 最佳 ${progress.daily[currentDay] ? formatTime(progress.daily[currentDay].seconds) : '待挑战'}`
      : mode === 'rush' ? `全程 ${formatTime(RUSH_SECONDS)}，接通一盘奖励 ${RUSH_BONUS} 秒。历史最佳 ${progress.rushBest} 盘。`
        : `当前第 ${generatedBoards + 1} 盘 · 历史最佳 ${progress.endlessBest} 盘 · 难度逐盘加码`;
  if (ruleTags) {
    const tags = [
      `${level.size} × ${level.size} 网格`,
      level.timeLimit !== null ? `倒计时 ${formatTime(session.remaining(Date.now()) ?? level.timeLimit)}` : '',
      level.moveLimit !== null ? `剩余 ${Math.max(0, level.moveLimit - session.moves)}/${level.moveLimit} 步` : '',
      level.checkpoints.length ? `待过阀门 ${checkpointRemaining}/${level.checkpoints.length}` : '',
      level.frozen.length ? `${level.frozen.length} 根固定管` : '',
      mode === 'rush' ? `连通奖励 +${RUSH_BONUS} 秒` : '',
      mode === 'daily' ? '全球同题' : '',
      mode === 'endless' ? '自动升难度' : '',
    ].filter(Boolean);
    ruleTags.innerHTML = tags.map(tag => `<span class="rule-tag">${tag}</span>`).join('');
  }
  if (specialLegend) specialLegend.innerHTML = [
    level.checkpoints.length ? '<span><i class="legend-valve">◇</i>必经阀门</span>' : '',
    level.frozen.length ? '<span><i class="legend-lock">⌑</i>固定管道</span>' : '',
  ].filter(Boolean).join('');
}

function updateControls(): void {
  const previous = document.querySelector<HTMLButtonElement>('[data-action="prev-level"]');
  const next = document.querySelector<HTMLButtonElement>('[data-action="next-level"]');
  const hint = document.querySelector<HTMLButtonElement>('[data-action="hint"]');
  const reset = document.querySelector<HTMLButtonElement>('[data-action="reset"]');
  const inlineNext = document.querySelector<HTMLButtonElement>('[data-overlay-next]');
  if (inlineNext) {
    inlineNext.hidden = session.status !== 'won' || !(mode === 'endless' || mode === 'campaign' && level.level < MAX_LEVEL);
    inlineNext.dataset.action = mode === 'endless' ? 'overlay-advance' : 'next-level';
    inlineNext.innerHTML = `${mode === 'endless' ? '再来一盘' : '下一关'} ${icon('chevronRight')}`;
  }
  if (previous) previous.disabled = mode !== 'campaign' || level.level <= 1;
  if (next) next.disabled = mode !== 'campaign' || level.level >= MAX_LEVEL || level.level + 1 > progress.unlocked;
  if (hint) hint.disabled = session.status === 'won' || session.status === 'lost' || mode === 'rush';
  if (reset) {
    reset.disabled = false;
    reset.innerHTML = `${icon('reset')} ${mode === 'rush' ? '重新冲刺' : '重置本关'}`;
  }
  const nav = document.querySelector<HTMLElement>('.level-nav');
  if (nav) nav.hidden = mode !== 'campaign';
  const directoryButton = document.querySelector<HTMLButtonElement>('.chapter-line .text-button');
  if (directoryButton) directoryButton.innerHTML = `${mode === 'campaign' ? '关卡目录' : '返回主线'} ${icon('chevronRight')}`;
  const progressText = document.querySelector('#progress-text');
  const fill = document.querySelector<HTMLElement>('#progress-fill');
  const track = document.querySelector('.progress-track');
  if (progressText) progressText.textContent = `${progress.unlocked} / ${MAX_LEVEL}`;
  if (fill) fill.style.width = `${(progress.unlocked / MAX_LEVEL) * 100}%`;
  if (track) track.setAttribute('aria-valuenow', String(progress.unlocked));
  const best = mode === 'daily' ? progress.daily[currentDay] : progress.best[String(level.level)];
  const note = document.querySelector('#best-note');
  if (note) {
    note.textContent = mode === 'rush' ? `冲刺历史最佳：${progress.rushBest} 盘。`
      : mode === 'endless' ? `连续练习纪录：${progress.endlessBest} 盘。`
        : best ? `${mode === 'daily' ? '今日' : '本关'}最佳：${best.moves} 步，${formatTime(best.seconds)}${mode === 'campaign' ? ` · ${progress.stars[String(level.level)] ?? 1} 星` : ''}。`
          : '这一关还没有最好成绩，慢慢来就好。';
  }
}

function updateBear(afterHint = false): void {
  const bubble = document.querySelector('#bear-bubble');
  if (!bubble) return;
  const water = waterState(level);
  let message = mode === 'rush' ? '三分钟！顺手接通管道，每成功一盘就多二十秒。' : '水管都歪掉了。别担心，我们可以一格一格慢慢转回来。';
  if (session.status === 'won') message = '花圃喝到水啦。你听，叶子正在轻轻拍手。';
  else if (session.status === 'lost') message = '先喘口气，再来一次。水管一直在这里等你。';
  else if (afterHint) message = '就顺着这个方向。先把靠近水源的地方接稳，再往右边看。';
  else if (water.solved) message = '水到了，花圃今天不会口渴了。';
  else if (water.watered.size > 1) {
    const cup = Math.min(4, 1 + Math.floor(water.watered.size / Math.max(4, level.path.length / 2)));
    message = ['水已经走了一小段。', '水流在管道里唱歌。', '快到花圃了，再检查一下转弯。', '最后几格，慢一点也没关系。'][cup - 1];
  } else if (session.moves > 10) message = '别急，先找从水源出发的那一格。水路要一格一格接过去。';
  bubble.textContent = message;
}

function showToast(message: string): void {
  window.clearTimeout(toastTimer);
  const toast = document.querySelector<HTMLDivElement>('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2400);
}

function announce(message: string): void {
  const live = document.querySelector('#live');
  if (live) live.textContent = message;
}

renderShell();
if (reduceMotion) document.documentElement.classList.add('reduce-motion');
