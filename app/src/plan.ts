import type { Envelope, Sub, Tx } from './db'
import { fmt, fmtDate, normMerchant, type Advice } from './logic'
import type { Data } from './ui'

const DAY = 86_400_000

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`

/* ---------- goals ---------- */

/** Average monthly inflow over the last 90 days, falling back to the payday plan. */
export function goalForecast(env: Envelope, balance: number, txs: Tx[], now = new Date()) {
  const target = env.target ?? 0
  const left = Math.max(0, target - balance)
  const since = new Date(now.getTime() - 90 * DAY)
  let inflow = 0
  for (const t of txs) {
    if (t.status !== 'done' || new Date(t.date) < since) continue
    if (t.type === 'income') inflow += t.allocations?.filter((a) => a.envelopeId === env.id).reduce((s, a) => s + a.amount, 0) ?? 0
    if (t.type === 'move' && t.toEnvelopeId === env.id) inflow += t.amount
    if (t.type === 'opening' && t.envelopeId === env.id) continue
  }
  const perMonth = Math.max(env.plan, Math.round(inflow / 3))
  const months = perMonth > 0 ? Math.ceil(left / perMonth) : Infinity
  const eta = Number.isFinite(months) ? new Date(now.getFullYear(), now.getMonth() + months, now.getDate()) : null
  let needPerMonth: number | null = null
  if (env.deadline) {
    const d = new Date(env.deadline)
    const m = Math.max(1, (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth())
    needPerMonth = Math.ceil(left / m)
  }
  return { left, perMonth, eta, needPerMonth, done: target > 0 && balance >= target, pct: target ? Math.min(1, balance / target) : 0 }
}

/* ---------- subscriptions ---------- */

export function nextCharge(sub: Sub, now = new Date()) {
  const clamp = (y: number, m: number) => new Date(y, m, Math.min(sub.day, new Date(y, m + 1, 0).getDate()), 12)
  let d = clamp(now.getFullYear(), now.getMonth())
  if (d.getTime() < now.getTime() - DAY / 2) d = clamp(now.getFullYear(), now.getMonth() + 1)
  return d
}

export const daysUntil = (d: Date, now = new Date()) => Math.round((new Date(d.toDateString()).getTime() - new Date(now.toDateString()).getTime()) / DAY)

/** Merchants charged a similar amount in 2+ different months — likely subscriptions. */
export function detectSubs(txs: Tx[], subs: Sub[]) {
  const known = new Set(subs.map((s) => normMerchant(s.name)))
  const groups = new Map<string, Tx[]>()
  for (const t of txs) {
    if (t.type !== 'expense' || t.status !== 'done' || t.passthrough || !t.merchant || t.envelopeId?.startsWith('class-')) continue
    const k = normMerchant(t.merchant)
    if (!k || known.has(k)) continue
    groups.set(k, [...(groups.get(k) ?? []), t])
  }
  const out: { name: string; amount: number; day: number; envelopeId: string }[] = []
  for (const list of groups.values()) {
    const months = new Set(list.map((t) => t.date.slice(0, 7)))
    if (months.size < 2) continue
    const amounts = list.map((t) => t.amount).sort((a, b) => a - b)
    const mid = amounts[Math.floor(amounts.length / 2)]
    if (amounts.every((a) => Math.abs(a - mid) <= mid * 0.15)) {
      const last = list[0]
      out.push({ name: last.merchant!, amount: mid, day: new Date(last.date).getDate(), envelopeId: last.envelopeId ?? 'growth' })
    }
  }
  return out
}

/* ---------- streak: days in a row with the Inbox cleared ---------- */

export function streak(days: string[] = [], now = new Date()) {
  const set = new Set(days)
  const d = new Date(now)
  if (!set.has(dayKey(d))) d.setDate(d.getDate() - 1) // today not done yet doesn't break it
  let n = 0
  while (set.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1) }
  return { n, today: set.has(dayKey(now)) }
}
export const todayKey = () => dayKey(new Date())

/* ---------- weekly check-in ---------- */

/** Due on the chosen weekday and the day after, unless done in the last 4 days. */
export function checkinDue(last: string | undefined, day: number, now = new Date()) {
  const dow = now.getDay()
  const since = last ? (now.getTime() - new Date(last).getTime()) / DAY : Infinity
  return (dow === day || dow === (day + 1) % 7) && since > 4
}

export function weekSummary(data: Data, now = new Date()) {
  const start = new Date(now.getTime() - 7 * DAY)
  const prev = new Date(now.getTime() - 14 * DAY)
  const rows = data.envs.filter((e) => !e.goal).map((e) => {
    const sum = (a: Date, b: Date) => data.txs.filter((t) => t.type === 'expense' && t.status === 'done' && t.envelopeId === e.id && new Date(t.date) >= a && new Date(t.date) < b).reduce((s, t) => s + t.amount, 0)
    return { env: e, week: sum(start, now), before: sum(prev, start) }
  }).filter((r) => r.week || r.before)
  const total = rows.filter((r) => r.env.owner === 'me').reduce((s, r) => s + r.week, 0)
  const totalBefore = rows.filter((r) => r.env.owner === 'me').reduce((s, r) => s + r.before, 0)
  return { rows, total, totalBefore }
}

/* ---------- extra advice ---------- */

export function planAdvice(data: Data, balances: Map<string, number>, now = new Date()): Advice[] {
  const out: Advice[] = []
  for (const s of data.subs.filter((x) => x.active)) {
    const d = nextCharge(s, now)
    const n = daysUntil(d, now)
    if (n < 0 || n > data.prefs.subWarnDays) continue
    const env = data.envs.find((e) => e.id === s.envelopeId)
    const bal = balances.get(s.envelopeId) ?? 0
    const short = bal < s.amount
    out.push({ id: `sub-${s.id}`, tone: short ? 'warn' : 'info', title: `${s.name} charges ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}`, body: `${fmt(s.amount)} from ${env?.name ?? 'an envelope'}${short ? `, which has only ${fmt(bal)}. Top it up first.` : '.'}`, action: { label: 'Subscriptions', href: '#/plan' } })
  }
  const ready = data.wishes.filter((w) => w.status === 'cooling' && now.getTime() - new Date(w.createdAt).getTime() >= data.prefs.coolingHours * 3_600_000)
  if (ready.length) out.push({ id: 'wish', tone: 'info', title: ready.length === 1 ? `Still want ${ready[0].name}?` : `${ready.length} wishes finished cooling off`, body: `The ${data.prefs.coolingHours} hours are up. Decide with a clear head: buy it or let it go.`, action: { label: 'Open wishlist', href: '#/plan' } })
  const oldDebts = data.debts.filter((d) => !d.settledAt && d.direction === 'theyOwe' && now.getTime() - new Date(d.date).getTime() > data.prefs.debtRemindDays * DAY)
  for (const d of oldDebts.slice(0, 2)) out.push({ id: `debt-${d.id}`, tone: 'info', title: `${d.person} owes you ${fmt(d.amount)}`, body: `Since ${fmtDate(d.date)}. A friendly reminder usually does it.`, action: { label: 'Debts', href: '#/plan' } })
  for (const s of data.students.filter((x) => x.birthday)) {
    const [m, d] = s.birthday!.split('-').map(Number)
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    let next = new Date(now.getFullYear(), m - 1, d)
    if (next < today) next = new Date(now.getFullYear() + 1, m - 1, d)
    const n = Math.round((next.getTime() - today.getTime()) / DAY)
    if (n <= 3) out.push({ id: `bday-${s.id}`, tone: 'info', title: n === 0 ? `${s.name}'s birthday is today 🎂` : `${s.name}'s birthday ${n === 1 ? 'tomorrow' : `in ${n} days`}`, body: 'A small gift from Class: Spend?', action: { label: 'Class fund', href: '#/class' } })
  }
  for (const g of data.envs.filter((e) => e.goal && e.deadline && e.target)) {
    const f = goalForecast(g, balances.get(g.id) ?? 0, data.txs, now)
    if (!f.done && f.needPerMonth && f.needPerMonth > f.perMonth * 1.1) out.push({ id: `goal-${g.id}`, tone: 'warn', title: `${g.name} needs ${fmt(f.needPerMonth)} a month`, body: `To make it by ${fmtDate(g.deadline!)}. Right now it gets about ${fmt(f.perMonth)}.`, action: { label: 'Goals', href: '#/plan' } })
  }
  return out
}
