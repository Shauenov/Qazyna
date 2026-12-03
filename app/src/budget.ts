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

/** The next expected payday after `start`: the same day of the main income, one month on. */
export const nextPayday = (start: Date, day: number) => dayIn(start.getFullYear(), start.getMonth() + 1, day)
