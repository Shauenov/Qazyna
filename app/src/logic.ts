import { parseNotification, type Parsed } from './parse'
import { effectivePlan, expectedIncome, lastOccurrence, nextPayday } from './budget'
import { db, uid, getSetting, setSetting, ALL_TABLES, type Account, type Envelope, type Tx, type Owner, type ClassKind, type IncomeSource } from './db'

const DAY = 86_400_000

export const fmt = (n: number) =>
  `${n < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString('ru-RU').replace(/ /g, ' ')} ₸`

export const fmtShort = (n: number) => {
  const a = Math.abs(n)
  const s = a >= 1000 ? `${(a / 1000).toFixed(a % 1000 === 0 || a >= 100_000 ? 0 : 1)}k` : `${Math.round(a)}`
  return `${n < 0 ? '−' : ''}${s}`
}

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/* ---------- balances ---------- */

export function envelopeBalances(txs: Tx[]): Map<string, number> {
  const m = new Map<string, number>()
  const add = (id: string | undefined, v: number) => id && m.set(id, (m.get(id) ?? 0) + v)
  for (const t of txs) {
    if (t.status !== 'done') continue
    switch (t.type) {
      case 'opening':
      case 'adjust':
        if (t.envelopeId) add(t.envelopeId, t.amount)
        break
      case 'income':
        t.allocations?.forEach((a) => add(a.envelopeId, a.amount))
        break
      case 'expense':
        add(t.envelopeId, -t.amount)
        break
      case 'move':
        add(t.envelopeId, -t.amount)
        add(t.toEnvelopeId, t.amount)
        break
    }
  }
  return m
}

/** Account balances include inbox items: the money has physically moved even if unsorted. */
export function accountBalances(accounts: Account[], txs: Tx[]): Map<string, number> {
  const m = new Map<string, number>(accounts.map((a) => [a.id, a.opening]))
  const add = (id: string | undefined, v: number) => id && m.set(id, (m.get(id) ?? 0) + v)
  for (const t of txs) {
    switch (t.type) {
      case 'opening':
      case 'adjust':
        if (t.accountId) add(t.accountId, t.amount)
        break
      case 'income':
        add(t.accountId, t.amount)
        break
      case 'expense':
        add(t.accountId, -t.amount)
        break
      case 'transfer':
        add(t.accountId, -t.amount)
        add(t.toAccountId, t.amount)
        break
    }
  }
  return m
}

/* ---------- period (payday to payday) ---------- */

export interface Period {
  start: Date
  nextPay: Date
  daysLeft: number
  daysTotal: number
  elapsed: number // 0..1
}

/**
 * Budget period. With a main income: from its last arrival (or its usual day) to its next usual day.
 * Without one: the calendar month.
 */
export function period(startIso: string | null, mainDay: number | null, now = new Date()): Period {
  let start: Date, nextPay: Date
  if (mainDay) {
    start = startIso ? new Date(startIso) : lastOccurrence(mainDay, now)
    nextPay = nextPayday(start, mainDay)
  } else {
    start = new Date(now.getFullYear(), now.getMonth(), 1)
    nextPay = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  }
  const daysTotal = Math.max(1, Math.round((nextPay.getTime() - start.getTime()) / DAY))
  const daysLeft = Math.max(1, Math.ceil((nextPay.getTime() - now.getTime()) / DAY))
  const elapsed = Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / (nextPay.getTime() - start.getTime())))
  return { start, nextPay, daysLeft, daysTotal, elapsed }
}

type Budgety = { settings: Record<string, unknown>; incomes: IncomeSource[]; envs: Envelope[] }

export const mainIncome = (d: { incomes: IncomeSource[] }) => d.incomes.find((s) => s.main && s.target === 'me')
export const classIncome = (d: { incomes: IncomeSource[] }) => d.incomes.find((s) => s.target === 'class')
export const periodOf = (d: Budgety, now = new Date()) => period((d.settings.periodStart as string) ?? null, mainIncome(d)?.day ?? null, now)

/** ₸ an envelope can expect per period: fixed amount, or its percent of expected income; class: share of class income. */
export function planOf(env: Envelope, d: Budgety) {
  if (env.owner === 'class') return Math.round(((classIncome(d)?.amount ?? 0) * env.plan) / 100)
  const personal = d.envs.filter((e) => e.owner === 'me')
  return effectivePlan(env, personal, expectedIncome(d.incomes))
}

export const planLabel = (env: Envelope) => env.owner === 'class' || env.planType === 'percent' ? `${env.plan}%` : fmt(env.plan)

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()

export function safeToSpendToday(envs: Envelope[], bal: Map<string, number>, txs: Tx[], p: Period, now = new Date()) {
  const daily = envs.filter((e) => e.daily).map((e) => e.id)
  const balance = daily.reduce((s, id) => s + (bal.get(id) ?? 0), 0)
  const spentToday = txs
    .filter((t) => t.type === 'expense' && t.status === 'done' && daily.includes(t.envelopeId ?? '') && sameDay(new Date(t.date), now) && new Date(t.date) >= p.start)
    .reduce((s, t) => s + t.amount, 0)
  const perDay = (balance + spentToday) / p.daysLeft
  return { left: Math.floor(perDay - spentToday), perDay: Math.floor(perDay), spentToday, balance }
}

export function spentInPeriod(txs: Tx[], envelopeId: string, from: Date, to = new Date(8.64e15)) {
  return txs
    .filter((t) => t.type === 'expense' && t.status === 'done' && t.envelopeId === envelopeId)
    .filter((t) => { const d = new Date(t.date); return d >= from && d < to })
    .reduce((s, t) => s + t.amount, 0)
}

/* ---------- advice (rule based) ---------- */

export interface Advice {
  id: string
  tone: 'warn' | 'good' | 'info'
  title: string
  body: string
  action?: { label: string; href: string }
}

export function advise(envs: Envelope[], accounts: Account[], txs: Tx[], p: Period, now = new Date()): Advice[] {
  const out: Advice[] = []
  const bal = envelopeBalances(txs)
  const acc = accountBalances(accounts, txs)
  const byId = new Map(envs.map((e) => [e.id, e]))

  const inbox = txs.filter((t) => t.status === 'inbox').length
  if (inbox) out.push({ id: 'inbox', tone: 'info', title: `${inbox} to sort in Inbox`, body: 'Sorted spending keeps every envelope honest. It takes a few swipes.', action: { label: 'Open Inbox', href: '#/inbox' } })

  for (const e of envs) {
    const b = bal.get(e.id) ?? 0
    if (b < 0) out.push({ id: `neg-${e.id}`, tone: 'warn', title: `${e.name} is at ${fmt(b)}`, body: `Cover it by moving money from Buffer or another envelope so the hole doesn't follow you into next period.` })
  }

  for (const e of envs.filter((x) => x.daily)) {
    const spent = spentInPeriod(txs, e.id, p.start)
    const b = bal.get(e.id) ?? 0
    if (spent <= 0 || b <= 0) continue
    const daysIn = Math.max(1, p.daysTotal - p.daysLeft)
    const burn = spent / daysIn
    if (burn * p.daysLeft > b * 1.05) {
      const runOut = new Date(now.getTime() + (b / burn) * DAY)
      out.push({ id: `pace-${e.id}`, tone: 'warn', title: `${e.name} runs out around ${fmtDate(runOut.toISOString())}`, body: `You spend about ${fmt(burn)} a day. To reach payday on ${fmtDate(p.nextPay.toISOString())}, keep it under ${fmt(b / p.daysLeft)} a day.` })
    } else if (p.elapsed > 0.5 && burn * p.daysLeft < b * 0.7) {
      out.push({ id: `pace-good-${e.id}`, tone: 'good', title: `${e.name} is on track`, body: `At this pace about ${fmt(b - burn * p.daysLeft)} will be left on payday.` })
    }
  }

  // previous-period spike
  const prevStart = new Date(p.start); prevStart.setMonth(prevStart.getMonth() - 1)
  for (const e of envs.filter((x) => x.owner === 'me' && x.id !== 'emergency')) {
    const prev = spentInPeriod(txs, e.id, prevStart, p.start)
    const cur = spentInPeriod(txs, e.id, p.start)
    if (prev > 3000 && cur > prev * 1.3) out.push({ id: `spike-${e.id}`, tone: 'warn', title: `${e.name} is up ${Math.round((cur / prev - 1) * 100)}%`, body: `${fmt(cur)} this period against ${fmt(prev)} in the whole last one.` })
  }

  const emergencyIn = txs.some((t) => t.status === 'done' && new Date(t.date) >= p.start && (t.allocations?.some((a) => a.envelopeId === 'emergency') || t.toEnvelopeId === 'emergency'))
  if (!emergencyIn && p.elapsed > 0.15 && byId.has('emergency')) out.push({ id: 'emergency', tone: 'info', title: 'Emergency Fund got nothing this period', body: `Your plan is ${planLabel(byId.get('emergency')!)} each payday. Even part of it keeps the habit alive.` })

  const owed = txs.filter((t) => t.type === 'move' && t.borrowed && !t.repaidById && t.status === 'done')
  for (const t of owed) {
    const from = byId.get(t.envelopeId ?? '')
    const to = byId.get(t.toEnvelopeId ?? '')
    if (from && to) out.push({ id: `owe-${t.id}`, tone: 'info', title: `${to.name} owes ${from.name} ${fmt(t.amount)}`, body: `Borrowed on ${fmtDate(t.date)}. Pay it back at the next Distribute.` })
  }

  // unsorted Inbox items have left the account but not an envelope yet — don't count them as a mismatch
  const pending = txs.filter((t) => t.status === 'inbox').reduce((s, t) => s + (t.type === 'expense' ? t.amount : t.type === 'income' ? -t.amount : 0), 0)
  const totalAcc = [...acc.values()].reduce((s, v) => s + v, 0) + pending
  const totalEnv = [...bal.values()].reduce((s, v) => s + v, 0)
  const unassigned = totalAcc - totalEnv
  if (Math.abs(unassigned) >= 500) out.push({ id: 'unassigned', tone: unassigned > 0 ? 'info' : 'warn', title: unassigned > 0 ? `${fmt(unassigned)} isn't in any envelope` : `Envelopes hold ${fmt(-unassigned)} more than your accounts`, body: unassigned > 0 ? 'Give it a job: Buffer, Emergency Fund or a goal.' : 'Something was spent but not recorded, or a balance is off. Check your accounts in More.', action: { label: 'Check accounts', href: '#/more' } })

  // class pace
  const spendEnv = byId.get('class-spend')
  if (spendEnv) {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const classSpent = spentInPeriod(txs, 'class-spend', monthStart)
    const cb = bal.get('class-spend') ?? 0
    if (now.getDate() < 20 && classSpent > 0 && cb < classSpent * 0.25) out.push({ id: 'class-pace', tone: 'warn', title: 'Class: Spend is almost empty', body: `${fmt(classSpent)} spent since the 1st, ${fmt(cb)} left. Big plans can use Class: Reserve on purpose.` })
  }

  const rank = { warn: 0, info: 1, good: 2 }
  return out.sort((a, b) => rank[a.tone] - rank[b.tone])
}

/* ---------- merchant rules ---------- */

export const normMerchant = (s?: string) =>
  (s ?? '').toLowerCase().replace(/[^a-zа-яёәіңғүұқөһ ]/gi, ' ').replace(/\s+/g, ' ').trim()

export async function learnRule(merchant: string | undefined, owner: Owner, envelopeId?: string, classKind?: ClassKind) {
  const key = normMerchant(merchant)
  if (!key) return
  const prev = await db.rules.get(key)
  const same = prev && prev.owner === owner && prev.envelopeId === envelopeId && prev.classKind === classKind
  await db.rules.put({ key, owner, envelopeId, classKind, hits: same ? prev.hits + 1 : 1 })
}

export async function suggestFor(merchant?: string) {
  const key = normMerchant(merchant)
  return key ? db.rules.get(key) : undefined
}

/* ---------- intake (notifications via MacroDroid → #/intake?...) ---------- */

export { parseNotification } from './parse'

/**
 * Handle `#/intake?src=kaspi&title=...&text=...` (or `amount=&dir=&merchant=` for manual tests).
 * Returns the stored transaction, or null when nothing usable / a duplicate.
 */
export async function intakeFromHash(hash: string): Promise<Tx | null> {
  const query = hash.split('?').slice(1).join('?')
  // text goes last and may contain raw "&" (e.g. "MAGNUM CASH&CARRY") when MacroDroid doesn't encode it
  const ti = query.indexOf('text=')
  const q = new URLSearchParams(ti >= 0 ? query.slice(0, ti) : query)
  const src = (q.get('src') ?? 'kaspi').toLowerCase()
  const title = q.get('title') ?? ''
  const rawText = ti >= 0 ? query.slice(ti + 5) : ''
  let text = rawText
  try { text = decodeURIComponent(rawText.replace(/\+/g, ' ')) } catch { /* not encoded: keep as is */ }
  let parsed: Parsed | null = null
  if (q.get('amount')) parsed = { amount: Math.round(Number(q.get('amount'))), direction: q.get('dir') === 'in' ? 'in' : 'out', kind: 'other', merchant: q.get('merchant') ?? undefined }
  else if (text) parsed = parseNotification(text, title)
  if (!parsed || !parsed.amount) return null

  const accountId = src.includes('bcc') || /bcc|центркредит/i.test(title) ? 'bcc' : src.includes('cash') ? 'cash' : 'kaspi'
  if (parsed.available !== undefined) await setSetting(`available:${accountId}`, { amount: parsed.available, at: new Date().toISOString() })

  // de-dupe the same notification arriving twice within 3 minutes
  const since = new Date(Date.now() - 3 * 60_000).toISOString()
  const recent = await db.txs.where('date').above(since).toArray()
  if (recent.some((t) => t.amount === parsed!.amount && (t.raw === text || (!!parsed!.merchant && normMerchant(t.merchant) === normMerchant(parsed!.merchant))))) return null

  const base = { id: uid(), date: new Date().toISOString(), amount: parsed.amount, source: 'notification' as const, raw: text || undefined }

  // top-up of Kaspi from another bank's card = the user moving money from BCC
  if (parsed.fromOtherBank && accountId === 'kaspi') {
    const tx: Tx = { ...base, type: 'transfer', status: 'done', accountId: 'bcc', toAccountId: 'kaspi', merchant: 'BCC → Kaspi' }
    await db.txs.add(tx)
    return tx
  }

  const tx: Tx = { ...base, type: parsed.direction === 'in' ? 'income' : 'expense', status: 'inbox', accountId, merchant: parsed.merchant }
  const rule = parsed.direction === 'out' ? await suggestFor(tx.merchant) : undefined
  if (rule && rule.hits >= 3) applyRule(tx, rule)
  await db.txs.add(tx)
  return tx
}

export function applyRule(tx: Tx, rule: { owner: Owner; envelopeId?: string; classKind?: ClassKind }) {
  tx.status = 'done'
  if (rule.owner === 'class') { tx.envelopeId = 'class-spend'; tx.classKind = rule.classKind ?? 'other' }
  else tx.envelopeId = rule.envelopeId
}

/* ---------- backup ---------- */

export async function exportBackup() {
  const data: Record<string, unknown> = { app: 'qazyna', version: 2, exportedAt: new Date().toISOString() }
  for (const t of ALL_TABLES()) data[t.name] = await t.toArray()
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
  const name = `qazyna-backup-${new Date().toISOString().slice(0, 10)}.json`
  const file = new File([blob], name, { type: 'application/json' })
  let shared = false
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Qazyna backup' }); shared = true }
    catch { /* share cancelled — fall back to download */ }
  }
  if (!shared) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  await setSetting('lastBackup', new Date().toISOString())
}

export async function importBackup(file: File) {
  const data = JSON.parse(await file.text())
  if (data.app !== 'qazyna') throw new Error('This file is not a Qazyna backup.')
  await db.transaction('rw', ALL_TABLES(), async () => {
    for (const t of ALL_TABLES()) {
      await t.clear()
      if (Array.isArray(data[t.name])) await (t as unknown as { bulkPut: (x: unknown[]) => Promise<unknown> }).bulkPut(data[t.name])
    }
  })
}

export const periodStartSetting = () => getSetting<string | null>('periodStart', null)
