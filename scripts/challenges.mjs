import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = process.env.GAME_URL || 'http://127.0.0.1:4309/';
const output = fileURLToPath(new URL('../artifacts/challenges/', import.meta.url));
const saveKey = 'joke-bear-pipe-progress-v1';
const checks = [];
const errors = [];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const check = (name, value) => {
  assert.ok(value, name);
  checks.push(name);
  console.log('PASS', name);
};

async function open({ progress, width = 1440, clock = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: width < 600 ? 844 : 1000 },
    isMobile: width < 600, hasTouch: width < 600,
  });
  if (progress) await context.addInitScript(({ key, progress }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(progress));
  }, { key: saveKey, progress });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  if (clock) await page.clock.install({ time: new Date('2026-12-14T00:00:00Z') });
  await page.goto(base, { waitUntil: 'networkidle' });
  return { context, page };
}

const snapshot = page => page.locator('.cell').evaluateAll(cells => cells.map(cell => ({
  kind: cell.dataset.kind, rotation: cell.dataset.rotation, fixed: cell.classList.contains('fixed-cell'),
})));
const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), saveKey);
const seconds = text => text.split(':').reduce((total, value) => total * 60 + Number(value), 0);

async function solveWithHints(page) {
  for (let attempt = 0; attempt < 65; attempt += 1) {
    if (await page.locator('.win-card').count()) {
      assert.equal(await page.locator('.failure-card').count(), 0, 'a solvable puzzle must not fail');
      return;
    }
    await page.locator('[data-action="hint"]').click();
  }
  throw new Error('Hint-assisted solution did not reach a win screen');
}

async function chooseLevel(page, number) {
  await page.locator('[data-action="levels-open"]').first().click();
  await page.locator(`[data-level-choice="${number}"]`).click();
}

// This solver reads only the visible pipe shapes. It does not change game state
// or expose hidden solutions; rotations are performed through actual UI clicks.
async function solveFirstRushBoard(page) {
  const board = await page.locator('#board').evaluate(element => ({
    size: Number(element.style.getPropertyValue('--size')),
    cells: [...element.querySelectorAll('.cell')].map(cell => ({
      id: Number(cell.dataset.index), kind: cell.dataset.kind,
      rotation: Number(cell.dataset.rotation),
    })),
    source: Number(element.querySelector('.source-cell').dataset.index),
    sink: Number(element.querySelector('.sink-cell').dataset.index),
  }));
  const masks = { straight: 5, elbow: 3, tee: 7, cross: 15 };
  const rotated = (mask, turns) => {
    for (let index = 0; index < turns % 4; index += 1) mask = ((mask << 1) & 15) | (mask >> 3);
    return mask;
  };
  const directions = [
    { dr: -1, dc: 0, bit: 1, opposite: 4 },
    { dr: 0, dc: 1, bit: 2, opposite: 8 },
    { dr: 1, dc: 0, bit: 4, opposite: 1 },
    { dr: 0, dc: -1, bit: 8, opposite: 2 },
  ];
  const visited = new Set();
  const rotationFor = (cell, required) => [0, 1, 2, 3]
    .map(turn => (cell.rotation + turn) % 4)
    .find(rotation => (rotated(masks[cell.kind], rotation) & required) === required);
  const walk = (id, incoming) => {
    if (visited.has(id)) return null;
    const cell = board.cells[id];
    if (id === board.sink) {
      const rotation = rotationFor(cell, incoming | 2);
      return rotation === undefined ? null : [{ id, rotation }];
    }
    visited.add(id);
    const row = Math.floor(id / board.size), col = id % board.size;
    for (const direction of directions) {
      const nr = row + direction.dr, nc = col + direction.dc;
      if (nr < 0 || nr >= board.size || nc < 0 || nc >= board.size) continue;
      const next = nr * board.size + nc;
      if (visited.has(next)) continue;
      const rotation = rotationFor(cell, incoming | direction.bit);
      if (rotation === undefined) continue;
      const rest = walk(next, direction.opposite);
      if (rest) return [{ id, rotation }, ...rest];
    }
    visited.delete(id);
    return null;
  };
  const solution = walk(board.source, 8);
  assert.ok(solution, 'the first rush board has a visible-shape solution');
  for (const step of solution) {
    for (let turn = 0; turn < 4; turn += 1) {
      if (await page.locator('#stat-hints').textContent() === '1') return;
      const cell = page.locator(`[data-index="${step.id}"]`);
      if (Number(await cell.getAttribute('data-rotation')) === step.rotation) break;
      await cell.click();
    }
  }
}

try {
  await mkdir(output, { recursive: true });
  {
    const { context, page } = await open();
    await page.locator('[data-action="levels-open"]').first().click();
    check('six chapters contain exactly sixty selectable level slots', await page.locator('.chapter-block').count() === 6 && await page.locator('.level-chip').count() === 60);
    check('new players unlock only the first level', await page.locator('.level-chip:disabled').count() === 59);
    await page.screenshot({ path: `${output}/chapter-map.png`, fullPage: true, animations: 'disabled' });
    await page.locator('[data-action="overlay-close"]').first().click();
    const initial = await snapshot(page);
    await page.reload({ waitUntil: 'networkidle' });
    check('campaign board is stable after reload', JSON.stringify(initial) === JSON.stringify(await snapshot(page)));
    check('next-level action stays hidden before victory', !(await page.locator('[data-overlay-next]').isVisible()));
    await context.close();
  }
  {
    const legacy = { unlocked: 8, best: { '8': { moves: 24, seconds: 52, hints: 1, at: '2026-01-01' } } };
    const { context, page } = await open({ progress: legacy });
    check('old eight-level completion opens level nine', await page.locator('#level-number').textContent() === '9');
    await solveWithHints(page);
    const progress = await saved(page);
    check('winning with an old save preserves level eight and unlocks level ten', progress.best['8'].seconds === 52 && progress.unlocked === 10);
    await context.close();
  }
  {
    const { context, page } = await open({ progress: { unlocked: 60, best: {} }, clock: true });
    for (const number of [11, 21, 31, 41, 51, 60]) {
      await chooseLevel(page, number);
      const initial = await snapshot(page);
      const frozen = await page.locator('.fixed-cell').count();
      if (number >= 41) check(`level ${number}: fixed pipes are disabled`, frozen > 0 && await page.locator('.fixed-cell:not(:disabled)').count() === 0);
      if (number >= 21) check(`level ${number}: required valves are visible`, await page.locator('.valve-cell').count() >= 2);
      await solveWithHints(page);
      check(`level ${number}: challenge reaches a real win`, await page.locator('#win-title').textContent().then(text => !text.includes('再试')));
      check(`level ${number}: a star and record are saved`, (await saved(page)).stars[String(number)] === 1);
      await page.locator('[data-action="overlay-close"]').first().click();
      if (number === 60) {
        check('final level has no inaccessible next-level action', !(await page.locator('[data-overlay-next]').isVisible()));
        await page.screenshot({ path: `${output}/final-win.png`, fullPage: true, animations: 'disabled' });
      }
      await page.locator('[data-action="reset"]').click();
      check(`level ${number}: reset restores the original puzzle`, JSON.stringify(initial) === JSON.stringify(await snapshot(page)));
    }
    await chooseLevel(page, 31);
    const previousRecord = (await saved(page)).best['31'];
    const limit = Number((await page.locator('#rule-tags').textContent()).match(/剩余\s+\d+\/(\d+)\s+步/)[1]);
    const cross = page.locator('.cell[data-kind="cross"]').first();
    for (let move = 0; move < limit; move += 1) await cross.click();
    check('running out of moves opens a failure screen and preserves the prior record', await page.locator('.failure-card').count() === 1 && (await page.locator('#stat-moves').textContent()) === String(limit) && JSON.stringify((await saved(page)).best['31']) === JSON.stringify(previousRecord));
    await page.locator('[data-action="overlay-replay"]').click();
    check('move-limit failure can be retried with a full budget', await page.locator('#stat-moves').textContent() === '0' && await page.locator('.failure-card').count() === 0);
    await context.close();
  }
  {
    const { context, page } = await open({ clock: true });
    await page.locator('#mode-select').selectOption('daily');
    const initial = await snapshot(page);
    check('daily challenge includes a three-minute limit, two valves and three fixed pipes', await page.locator('#stat-time').textContent() === '03:00' && await page.locator('.valve-cell').count() === 2 && await page.locator('.fixed-cell').count() === 3);
    await page.locator('.cell:not(:disabled)').first().click();
    await page.clock.fastForward('03:00');
    check('countdown expiry ends the challenge even after a background clock jump', await page.locator('.failure-card').count() === 1 && await page.locator('#stat-time').textContent() === '00:00');
    await page.locator('[data-action="overlay-close"]').first().click();
    check('failed board cannot be edited', await page.locator('.cell:not(:disabled)').count() === 0);
    await page.locator('[data-action="reset"]').click();
    check('daily retry keeps the same puzzle', JSON.stringify(initial) === JSON.stringify(await snapshot(page)));
    await solveWithHints(page);
    check('daily completion saves a date-specific result without unlocking campaign levels', (await saved(page)).daily['2026-12-14'] && (await saved(page)).unlocked === 1);
    await page.locator('[data-action="overlay-close"]').first().click();
    await page.locator('[data-action="reset"]').click();
    await page.clock.fastForward('24:00:00');
    await page.locator('.cell:not(:disabled)').first().click();
    check('an idle daily board refreshes at the next UTC+8 date', (await page.locator('#rule-note').textContent()).includes('2026-12-15') && await page.locator('#stat-moves').textContent() === '0');
    await context.close();
  }
  {
    const { context, page } = await open({ clock: true });
    await page.locator('#mode-select').selectOption('rush');
    check('rush disables hints and starts with three minutes', await page.locator('[data-action="hint"]').isDisabled() && await page.locator('#stat-time').textContent() === '03:00');
    await solveFirstRushBoard(page);
    check('rush automatically advances after a clear and adds twenty seconds', await page.locator('#stat-hints').textContent() === '1' && seconds(await page.locator('#stat-time').textContent()) > 180 && await page.locator('.win-card').count() === 0);
    check('rush record is saved independently', (await saved(page)).rushBest === 1 && (await saved(page)).unlocked === 1);
    await page.screenshot({ path: `${output}/rush-bonus.png`, fullPage: true, animations: 'disabled' });
    await page.clock.fastForward('04:00');
    check('rush expiry shows the actual cleared-board score', await page.locator('.failure-card').count() === 1 && (await page.locator('.win-copy').textContent()).includes('本轮接通 1 盘'));
    await page.locator('[data-action="overlay-replay"]').click();
    check('rush restart resets score and timer but retains personal best', await page.locator('#stat-hints').textContent() === '0' && await page.locator('#stat-time').textContent() === '03:00' && (await saved(page)).rushBest === 1);
    await page.locator('#mode-select').selectOption('endless');
    await solveWithHints(page);
    await page.locator('[data-action="overlay-close"]').first().click();
    await page.locator('[data-overlay-next]').click();
    check('closing an endless win card still allows playing the next board', await page.locator('#stat-hints').textContent() === '2' && await page.locator('#stat-moves').textContent() === '0');
    await context.close();
  }
  for (const width of [360, 390]) {
    const { context, page } = await open({ width });
    await page.locator('#mode-select').selectOption('daily');
    check(`${width}px: daily board has no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${output}/daily-${width}.png`, fullPage: true, animations: 'disabled' });
    await page.locator('.chapter-line .text-button').click();
    check(`${width}px: all sixty level buttons fit a scrollable map`, await page.locator('.level-chip').count() === 60 && await page.locator('.level-dialog').evaluate(element => element.scrollWidth <= element.clientWidth));
    await page.screenshot({ path: `${output}/map-${width}.png`, fullPage: true, animations: 'disabled' });
    await context.close();
  }
  check('new gameplay has no browser runtime errors', errors.length === 0);
  console.log(`Challenge checks passed: ${checks.length}`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await writeFile(`${output}/results.json`, JSON.stringify({ at: new Date().toISOString(), checks, errors, passed: !process.exitCode }, null, 2));
  await browser.close();
}
