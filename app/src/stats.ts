import { envelopeBalances, normMerchant, period, spentInPeriod } from './logic'
import { goalForecast, streak } from './plan'
import type { Tx } from './db'
import type { Data } from './ui'

const DAY = 86_400_000
const dayKey = (d: Date) => d.toDateString()

/** Personal spending only (class money is not "your" spending). */
const personal = (t: Tx) => t.type === 'expense' && t.status === 'done' && !t.passthrough && !t.envelopeId?.startsWith('class-')

/* ---------- calendar ---------- */

export function dailySpend(txs: Tx[], from: Date, to: Date) {
  const m = new Map<string, number>()
  for (const t of txs) {
    if (!personal(t)) continue
    const d = new Date(t.date)
    if (d < from || d >= to) continue
    m.set(dayKey(d), (m.get(dayKey(d)) ?? 0) + t.amount)
  }
  return m
}

/** Days with zero personal spending, counting only days since tracking began. */
export function noSpendDays(txs: Tx[], from: Date, to: Date, now = new Date()) {
  const first = txs.reduce<Date | null>((min, t) => { const d = new Date(t.date); return !min || d < min ? d : min }, null)
  if (!first) return { days: 0, best: 0, current: 0 }
  const spend = dailySpend(txs, from, to)
  const start = new Date(Math.max(from.getTime(), new Date(first.toDateString()).getTime()))
  const end = new Date(Math.min(to.getTime(), now.getTime()))
  let days = 0, run = 0, best = 0
  for (let d = new Date(start); d <= end; d = new Date(d.getTime() + DAY)) {
    const isToday = dayKey(d) === dayKey(now)
    if (!spend.get(dayKey(d))) { if (!isToday) { days++; run++; best = Math.max(best, run) } }
    else run = 0
  }
  return { days, best, current: run }
}

/* ---------- wrapped ---------- */

export interface Wrapped {
  label: string
  from: Date
  to: Date
  spent: number
  prevSpent: number
  hasHistory: boolean
  income: number
  byEnvelope: { name: string; emoji: string; color: string; spent: number; plan: number }[]
  biggest?: Tx
  topMerchant?: { name: string; visits: number; total: number }
  noSpend: { days: number; best: number }
  emergencyIn: number
  emergencyNow: number
  classSpent: number
  classEvents: number
  letGo: number
  family: number
  totalDays: number
}

export function periodBounds(data: Data, which: 'current' | 'previous', now = new Date()) {
  const p = period((data.settings.periodStart as string) ?? null, now)
  if (which === 'current') return { from: p.start, to: now }
  const from = new Date(p.start); from.setMonth(from.getMonth() - 1)
  return { from, to: p.start }
}

export function wrapped(data: Data, from: Date, to: Date): Wrapped {
  const inRange = (t: { date: string }) => { const d = new Date(t.date); return d >= from && d < to }
  const txs = data.txs.filter(inRange)
  const mine = txs.filter(personal)
  const spent = mine.reduce((s, t) => s + t.amount, 0)
  const len = to.getTime() - from.getTime()
  // compare with the same stretch of the period before (same number of days from its start)
  const prevFrom = new Date(from); prevFrom.setMonth(prevFrom.getMonth() - 1)
  const prevTo = new Date(Math.min(prevFrom.getTime() + len, from.getTime()))
  const prevSpent = data.txs.filter((t) => personal(t) && new Date(t.date) >= prevFrom && new Date(t.date) < prevTo).reduce((s, t) => s + t.amount, 0)
  const hasHistory = data.txs.some((t) => personal(t) && new Date(t.date) < from)
  const income = txs.filter((t) => t.type === 'income' && t.status === 'done').reduce((s, t) => s + (t.allocations ?? []).filter((a) => !a.envelopeId.startsWith('class-')).reduce((x, a) => x + a.amount, 0), 0)
  const byEnvelope = data.envs.filter((e) => e.owner === 'me' && !e.goal)
    .map((e) => ({ name: e.name, emoji: e.emoji, color: e.color, spent: spentInPeriod(data.txs, e.id, from, to), plan: e.plan }))
    .filter((e) => e.spent > 0).sort((a, b) => b.spent - a.spent)
  const biggest = [...mine].sort((a, b) => b.amount - a.amount)[0]
  const merchants = new Map<string, { name: string; visits: number; total: number }>()
  for (const t of mine) {
    const k = normMerchant(t.merchant)
    if (!k) continue
    const m = merchants.get(k) ?? { name: t.merchant!, visits: 0, total: 0 }
    m.visits++; m.total += t.amount
    merchants.set(k, m)
  }
  const topMerchant = [...merchants.values()].sort((a, b) => b.visits - a.visits || b.total - a.total)[0]
  const emergencyIn = txs.reduce((s, t) => {
    if (t.status !== 'done') return s
    if (t.type === 'income') return s + (t.allocations?.filter((a) => a.envelopeId === 'emergency').reduce((x, a) => x + a.amount, 0) ?? 0)
    if (t.type === 'move' && t.toEnvelopeId === 'emergency') return s + t.amount
    if (t.type === 'move' && t.envelopeId === 'emergency') return s - t.amount
    if (t.type === 'expense' && t.envelopeId === 'emergency') return s - t.amount
    return s
  }, 0)
  return {
    label: `${from.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${new Date(to.getTime() - 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`,
    from, to, spent, prevSpent, hasHistory, income, byEnvelope, biggest, topMerchant,
    noSpend: noSpendDays(data.txs, from, to),
    emergencyIn,
    emergencyNow: envelopeBalances(data.txs).get('emergency') ?? 0,
    classSpent: txs.filter((t) => t.type === 'expense' && t.status === 'done' && t.envelopeId?.startsWith('class-')).reduce((s, t) => s + t.amount, 0),
    classEvents: data.events.filter((e) => e.status === 'done' && inRange(e)).length,
    letGo: data.wishes.filter((w) => w.status === 'dropped' && w.decidedAt && inRange({ date: w.decidedAt })).reduce((s, w) => s + w.price, 0),
    family: mine.filter((t) => t.family).reduce((s, t) => s + t.amount, 0),
    totalDays: Math.round(len / DAY),
  }
}

/* ---------- badges ---------- */

export interface Badge { id: string; emoji: string; name: string; hint: string; test: (d: Data) => boolean }

const emergency = (d: Data) => envelopeBalances(d.txs).get('emergency') ?? 0

export const BADGES: Badge[] = [
  { id: 'first', emoji: '🌱', name: 'First step', hint: 'Record your first expense', test: (d) => d.txs.some((t) => t.type === 'expense' && t.status === 'done') },
  { id: 'streak7', emoji: '🔥', name: 'On fire', hint: 'Clear the Inbox 7 days in a row', test: (d) => streak(d.settings.streakDays as string[]).n >= 7 },
  { id: 'streak30', emoji: '☄️', name: 'Unstoppable', hint: 'Clear the Inbox 30 days in a row', test: (d) => streak(d.settings.streakDays as string[]).n >= 30 },
  { id: 'cushion100', emoji: '🛡️', name: 'Safety net', hint: 'Emergency Fund reaches 100 000 ₸', test: (d) => emergency(d) >= 100_000 },
  { id: 'cushion300', emoji: '🏰', name: 'Fortress', hint: 'Emergency Fund reaches 300 000 ₸', test: (d) => emergency(d) >= 300_000 },
  { id: 'nospend3', emoji: '🧘', name: 'Zen mode', hint: '3 no-spend days in a row', test: (d) => noSpendDays(d.txs, new Date(0), new Date()).best >= 3 },
  { id: 'letgo', emoji: '🪶', name: 'Let it go', hint: 'Drop a wish after cooling off', test: (d) => d.wishes.some((w) => w.status === 'dropped') },
  { id: 'letgo50', emoji: '💎', name: 'Iron will', hint: 'Let go of 50 000 ₸ in wishes', test: (d) => d.wishes.filter((w) => w.status === 'dropped').reduce((s, w) => s + w.price, 0) >= 50_000 },
  { id: 'goal', emoji: '🎯', name: 'Bullseye', hint: 'Reach a savings goal', test: (d) => { const b = envelopeBalances(d.txs); return d.envs.some((e) => e.goal && goalForecast(e, b.get(e.id) ?? 0, d.txs).done) } },
  { id: 'checkin4', emoji: '🗓️', name: 'Ritual', hint: 'Finish 4 weekly check-ins', test: (d) => ((d.settings.checkinCount as number) ?? 0) >= 4 },
  { id: 'curator', emoji: '🎳', name: 'Good curator', hint: 'Run a class event to the end', test: (d) => d.events.some((e) => e.status === 'done') },
  { id: 'debtfree', emoji: '🕊️', name: 'Clean slate', hint: 'Settle every debt you had', test: (d) => d.debts.length > 0 && d.debts.every((x) => x.settledAt) },
  { id: 'ontrack', emoji: '🏁', name: 'Made it to payday', hint: 'Finish a period with Food and Personal within plan', test: (d) => {
    const { from, to } = periodBounds(d, 'previous')
    if (!d.txs.some((t) => new Date(t.date) < from)) return false // need a full tracked period
    return d.envs.filter((e) => e.daily).every((e) => spentInPeriod(d.txs, e.id, from, to) <= e.plan)
  } },
]

export const earnedBadges = (d: Data) => (d.settings.badges as Record<string, string> | undefined) ?? {}
