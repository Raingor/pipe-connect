export const POINTS_KEY = ['cc-playground', 'points-v1'].join('-');
export interface PointsAward { key: string; game: string; points: number; at: string }
export interface PointsLedger { version: 1; points: number; awards: PointsAward[]; updatedAt: string }

const empty = (): PointsLedger => ({ version: 1, points: 0, awards: [], updatedAt: new Date(0).toISOString() });
const dateAtUtc8 = (date: Date) => new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
export function readPoints(): PointsLedger {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(POINTS_KEY) ?? 'null');
    if (!parsed || typeof parsed !== 'object') return empty();
    const value = parsed as Partial<PointsLedger>;
    if (value.version !== 1 || !Number.isSafeInteger(value.points) || (value.points ?? -1) < 0 || !Array.isArray(value.awards)) return empty();
    const awards = value.awards.filter((item): item is PointsAward => !!item && typeof item.key === 'string' && typeof item.game === 'string' && item.points === 1 && typeof item.at === 'string' && Number.isFinite(Date.parse(item.at)));
    return { version: 1, points: value.points!, awards, updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date(0).toISOString() };
  } catch { return empty(); }
}

export function awardGamePoints(game: string, runId: string): boolean {
  const ledger = readPoints();
  const key = `${game}:${runId}`;
  if (ledger.awards.some(award => award.key === key)) return false;
  const today = dateAtUtc8(new Date());
  const earnedToday = ledger.awards.filter(award => award.game === game && dateAtUtc8(new Date(award.at)) === today).reduce((sum, award) => sum + award.points, 0);
  if (earnedToday >= 100) return false;
  const now = new Date().toISOString();
  const next: PointsLedger = { version: 1, points: ledger.points + 10, awards: [...ledger.awards, { key, game, points: 10, at: now }], updatedAt: now };
  try { localStorage.setItem(POINTS_KEY, JSON.stringify(next)); } catch { return false; }
  window.dispatchEvent(new CustomEvent('cc-points-updated', { detail: next }));
  return true;
}

export function mountPointsPanel(game: string): void {
  const old = document.querySelector('#cc-points-panel');
  if (old) old.remove();
  const panel = document.createElement('details');
  panel.id = 'cc-points-panel';
  panel.innerHTML = `<summary><span aria-hidden="true">✦</span> <strong><span data-points>0</span> 积分</strong></summary><div class="cc-points-rules"><b>游戏积分</b><p>每完成一局至少 +10 积分；每款游戏每日最多 100 积分。</p><p>100 积分记作 1 元价值</p><small>余额保存在本机浏览器。积分仅为本地记录，不提供兑换或提现。</small></div>`;
  const style = document.createElement('style');
  style.textContent = '#cc-points-panel{position:fixed;z-index:1000;right:12px;bottom:12px;font:14px/1.45 system-ui,sans-serif;color:#26332b}#cc-points-panel summary{list-style:none;cursor:pointer;border:1px solid #d9cba5;border-radius:999px;background:#fffaf0;padding:9px 14px;box-shadow:0 3px 14px #0002}#cc-points-panel summary::-webkit-details-marker{display:none}#cc-points-panel summary span{color:#ae7c20}.cc-points-rules{width:min(280px,calc(100vw - 32px));margin-bottom:8px;padding:14px;border:1px solid #d9cba5;border-radius:14px;background:#fffaf0;box-shadow:0 5px 20px #0002}.cc-points-rules p{margin:7px 0}.cc-points-rules small{color:#68716a}';
  document.head.append(style);
  document.body.append(panel);
  const balance = panel.querySelector<HTMLElement>('[data-points]')!;
  const update = (ledger = readPoints()) => { balance.textContent = String(ledger.points); panel.setAttribute('aria-label', `${game}，当前 ${ledger.points} 积分`); };
  update();
  window.addEventListener('cc-points-updated', (event) => update((event as CustomEvent<PointsLedger>).detail));
  window.addEventListener('storage', event => { if (event.key === POINTS_KEY) update(); });
}
