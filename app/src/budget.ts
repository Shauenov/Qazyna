/**
 * Pure budget maths (no DB, no DOM) — unit-tested in tests/budget.test.ts.
 *
 * Plan rules: each personal envelope is either
 *   fixed   — wants N ₸ per period (topped up across several incomes until reached), or
 *   percent — gets P % of what is left of each income after the fixed amounts.
 * Whatever is still left goes to the buffer envelope.
 */

export interface PlanEnv { id: string; plan: number; planType?: 'fixed' | 'percent' }
export interface Source { amount: number; day: number; main: boolean; target: 'me' | 'class'; archived?: boolean }

export function allocate(income: number, envs: PlanEnv[], already: Map<string, number> = new Map(), bufferId = 'buffer') {
  const r: Record<string, number> = {}
  let left = Math.max(0, Math.round(income))
  for (const e of envs) r[e.id] = 0
  for (const e of envs) {
    if (e.id === bufferId || (e.planType ?? 'fixed') !== 'fixed') continue
    const need = Math.max(0, e.plan - (already.get(e.id) ?? 0))
    const a = Math.min(need, left)
    r[e.id] = a
    left -= a
  }
  const base = left
  for (const e of envs) {
    if (e.id === bufferId || e.planType !== 'percent') continue
    const a = Math.min(left, Math.floor((base * e.plan) / 100))
    r[e.id] += a
    left -= a
  }
  r[bufferId] = (r[bufferId] ?? 0) + left
  return r
}

/** Total personal income expected in one period. */
export const expectedIncome = (sources: Source[]) => sources.filter((s) => !s.archived && s.target === 'me').reduce((t, s) => t + s.amount, 0)

/** How many ₸ an envelope can expect per period, whatever its plan type. */
export function effectivePlan(env: PlanEnv, envs: PlanEnv[], income: number) {
  if ((env.planType ?? 'fixed') === 'fixed') return env.plan
  const fixed = envs.filter((e) => (e.planType ?? 'fixed') === 'fixed').reduce((t, e) => t + e.plan, 0)
  return Math.floor((Math.max(0, income - fixed) * env.plan) / 100)
}

export const percentTotal = (envs: PlanEnv[]) => envs.filter((e) => e.planType === 'percent').reduce((t, e) => t + e.plan, 0)

/** The date of `day` in the given month, clamped to the month's length (31 → 28 Feb). */
export const dayIn = (y: number, m: number, day: number) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 9)

/** The most recent occurrence of `day` on or before `now`. */
export function lastOccurrence(day: number, now: Date) {
  const d = dayIn(now.getFullYear(), now.getMonth(), day)
  return d.getTime() <= now.getTime() ? d : dayIn(now.getFullYear(), now.getMonth() - 1, day)
}

/**
 * The next expected payday after money arrived on `start`: the first usual `day` at least 15 days later.
 * Arrived on time (20 Nov, day 20) → 20 Dec. Late (3 Dec for the 20 Nov one) → 20 Dec, not 20 Jan.
 * Early (18 Nov) → 20 Dec, not 20 Nov.
 */
export function nextPayday(start: Date, day: number) {
  const min = start.getTime() + 15 * 86_400_000
  for (let i = 0; i < 3; i++) {
    const d = dayIn(start.getFullYear(), start.getMonth() + i, day)
    if (d.getTime() >= min) return d
  }
  return dayIn(start.getFullYear(), start.getMonth() + 3, day)
}

/* ---------- budget period ---------- */

const DAY = 86_400_000
/** If the main income is this many days overdue and still not distributed, roll over to an estimated period. */
export const LATE_GRACE_DAYS = 5

export interface Period {
  start: Date
  nextPay: Date
  daysLeft: number
  daysTotal: number
  elapsed: number // 0..1
}

/**
 * With a main income: from its last distribution (or its usual day) to its next usual day.
 * A stale start (main income never distributed for over a month) rolls over to the usual day.
 * Without a main income: the calendar month.
 */
export function period(startIso: string | null, mainDay: number | null, now = new Date()): Period {
  let start: Date, nextPay: Date
  if (mainDay) {
    start = startIso ? new Date(startIso) : lastOccurrence(mainDay, now)
    nextPay = nextPayday(start, mainDay)
    if (now.getTime() > nextPay.getTime() + LATE_GRACE_DAYS * DAY) {
      start = lastOccurrence(mainDay, now)
      nextPay = nextPayday(start, mainDay)
    }
  } else {
    start = new Date(now.getFullYear(), now.getMonth(), 1)
    nextPay = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  }
  const daysTotal = Math.max(1, Math.round((nextPay.getTime() - start.getTime()) / DAY))
  const daysLeft = Math.max(1, Math.ceil((nextPay.getTime() - now.getTime()) / DAY))
  const elapsed = Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / (nextPay.getTime() - start.getTime())))
  return { start, nextPay, daysLeft, daysTotal, elapsed }
}

/* ---------- expected income ---------- */

export interface IncomeLike { id: string; amount: number; day: number; accountId: string }
export interface TxLike { type: string; date: string; amount: number; sourceId?: string; accountId?: string; eventId?: string; passthrough?: boolean }

/** Did money from this source arrive since a few days before its last usual day? Unlabeled income of a similar amount on the same account counts too. */
export function incomeArrived(src: IncomeLike, txs: TxLike[], now = new Date()) {
  const since = lastOccurrence(src.day, now).getTime() - 6 * DAY
  return txs.some((t) => {
    if (t.type !== 'income' || t.eventId || t.passthrough || new Date(t.date).getTime() < since) return false
    if (t.sourceId) return t.sourceId === src.id
    return src.amount > 0 && t.accountId === src.accountId && Math.abs(t.amount - src.amount) <= src.amount * 0.1
  })
}

/** The source's usual day has passed (within `windowDays`) and nothing from it is recorded yet. */
export function incomeDue(src: IncomeLike, txs: TxLike[], now = new Date(), windowDays = 12, trackingStart?: Date) {
  const expected = lastOccurrence(src.day, now)
  // money due before the user started tracking was already in the starting balances
  if (trackingStart && expected.getTime() < new Date(trackingStart.toDateString()).getTime()) return false
  const late = (now.getTime() - expected.getTime()) / DAY
  return late <= windowDays && !incomeArrived(src, txs, now)
}
