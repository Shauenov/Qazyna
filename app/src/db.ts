import Dexie, { type EntityTable } from 'dexie'

export type Owner = 'me' | 'class'

export interface Account {
  id: string
  name: string
  emoji: string
  opening: number
  order: number
  archived?: boolean
}

/** Money you expect regularly: a stipend, an allowance, the class fund. */
export interface IncomeSource {
  id: string
  name: string
  emoji: string
  /** expected amount; 0 = varies */
  amount: number
  /** day of month it usually arrives */
  day: number
  accountId: string
  /** the main income starts a new budget period */
  main: boolean
  /** personal money is distributed into your envelopes; class money is split between class envelopes */
  target: 'me' | 'class'
  order: number
  archived?: boolean
}

export interface Envelope {
  id: string
  name: string
  emoji: string
  color: string
  owner: Owner
  /** fixed amount per period, or a percent — see planType. Class envelopes: share of class income in % */
  plan: number
  /** 'fixed' (default): this many ₸ each period. 'percent': this % of what's left after fixed amounts */
  planType?: 'fixed' | 'percent'
  /** what happens to leftover at period end */
  leftover: 'keep' | 'ask'
  /** counts toward "safe to spend today" */
  daily: boolean
  order: number
  /** savings goal: shown in Plan, not on Home */
  goal?: boolean
  target?: number
  deadline?: string
  /** hidden from lists; history still shows its name */
  archived?: boolean
}

/** assign: money already in an account given to an envelope (negative = handed back to unassigned) */
export type TxType = 'expense' | 'income' | 'transfer' | 'move' | 'opening' | 'adjust' | 'assign'
export type ClassKind = 'activities' | 'items' | 'food' | 'other'
export type IncomeKind = 'stipend' | 'class' | 'buffer' | 'refund' | 'debt'

export interface Allocation {
  envelopeId: string
  amount: number
}

export interface Tx {
  id: string
  /** ISO datetime */
  date: string
  type: TxType
  /** always positive, whole tenge */
  amount: number
  status: 'inbox' | 'done'
  source: 'manual' | 'notification' | 'statement'
  accountId?: string
  toAccountId?: string
  envelopeId?: string
  toEnvelopeId?: string
  /** income split into envelopes */
  allocations?: Allocation[]
  incomeKind?: IncomeKind
  classKind?: ClassKind
  family?: boolean
  borrowed?: boolean
  repaidById?: string
  merchant?: string
  note?: string
  /** raw notification text, for re-parsing */
  raw?: string
  /** class event this payment or contribution belongs to */
  eventId?: string
  subId?: string
  /** which income source this money came from */
  sourceId?: string
  /** money that only passed through (received, then sent on) — not budget, not stats */
  passthrough?: boolean
}

export interface Student {
  id: string
  name: string
  /** 'MM-DD' */
  birthday?: string
}

export interface ClassIdea {
  id: string
  name: string
  emoji: string
  cost: number
  createdAt: string
  doneAt?: string
}

export interface Wish {
  id: string
  name: string
  price: number
  envelopeId: string
  createdAt: string
  status: 'cooling' | 'bought' | 'dropped'
  decidedAt?: string
}

export interface Debt {
  id: string
  person: string
  amount: number
  /** 'theyOwe' = someone owes me, 'iOwe' = I owe someone */
  direction: 'theyOwe' | 'iOwe'
  date: string
  note?: string
  settledAt?: string
}

export interface Sub {
  id: string
  name: string
  amount: number
  envelopeId: string
  /** day of month it charges */
  day: number
  active: boolean
}

export interface ClassEvent {
  id: string
  name: string
  emoji: string
  date: string
  total: number
  /** how much the class fund covers; the rest comes from students */
  fromFund: number
  status: 'planned' | 'done'
  /** student ids who have paid their share */
  paidBy?: string[]
}

export interface Rule {
  /** normalized merchant */
  key: string
  owner: Owner
  envelopeId?: string
  classKind?: ClassKind
  hits: number
}

export interface Setting {
  key: string
  value: unknown
}

export const db = new Dexie('qazyna') as Dexie & {
  accounts: EntityTable<Account, 'id'>
  envelopes: EntityTable<Envelope, 'id'>
  txs: EntityTable<Tx, 'id'>
  rules: EntityTable<Rule, 'key'>
  settings: EntityTable<Setting, 'key'>
  wishes: EntityTable<Wish, 'id'>
  debts: EntityTable<Debt, 'id'>
  subs: EntityTable<Sub, 'id'>
  events: EntityTable<ClassEvent, 'id'>
  students: EntityTable<Student, 'id'>
  ideas: EntityTable<ClassIdea, 'id'>
  incomes: EntityTable<IncomeSource, 'id'>
}

db.version(1).stores({
  accounts: 'id, order',
  envelopes: 'id, owner, order',
  txs: 'id, date, type, status, envelopeId, accountId',
  rules: 'key',
  settings: 'key',
})

db.version(2).stores({
  txs: 'id, date, type, status, envelopeId, accountId, eventId',
  wishes: 'id, status',
  debts: 'id',
  subs: 'id',
  events: 'id, date',
})

db.version(3).stores({
  students: 'id, name',
  ideas: 'id',
})

export const DEFAULT_INCOMES: IncomeSource[] = [
  { id: 'main', name: 'Stipend', emoji: '🎓', amount: 0, day: 22, accountId: 'bcc', main: true, target: 'me', order: 0 },
  { id: 'class', name: 'Class fund', emoji: '🎳', amount: 0, day: 5, accountId: 'bcc', main: false, target: 'class', order: 1 },
]

db.version(4).stores({ incomes: 'id, order' }).upgrade(async (tx) => {
  if ((await tx.table('incomes').count()) === 0) await tx.table('incomes').bulkPut(DEFAULT_INCOMES)
})

export const ALL_TABLES = () => [db.accounts, db.envelopes, db.txs, db.rules, db.settings, db.wishes, db.debts, db.subs, db.events, db.students, db.ideas, db.incomes]

/* ---------- preferences: every rule of thumb can be changed in Settings ---------- */

export interface Prefs {
  /** wishlist cooling-off, hours */
  coolingHours: number
  /** weekly check-in day, 0 = Sunday */
  checkinDay: number
  /** warn this many days before a subscription charges */
  subWarnDays: number
  /** remind about money owed to you after this many days */
  debtRemindDays: number
  /** where leftovers go at payday */
  leftoverTo: string
  /** the account your envelopes live in; money there not in an envelope is "free" */
  budgetAccount: string
}

export const DEFAULT_PREFS: Prefs = { coolingHours: 48, checkinDay: 0, subWarnDays: 3, debtRemindDays: 14, leftoverTo: 'emergency', budgetAccount: 'bcc' }
export const prefsOf = (settings: Record<string, unknown>): Prefs => ({ ...DEFAULT_PREFS, ...((settings.prefs as Partial<Prefs>) ?? {}) })

export const uid = () => crypto.randomUUID()

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key)
  return s ? (s.value as T) : fallback
}
export const setSetting = (key: string, value: unknown) => db.settings.put({ key, value })

export const DEFAULT_ACCOUNTS: Account[] = [
  { id: 'bcc', name: 'BCC', emoji: '🏦', opening: 0, order: 0 },
  { id: 'kaspi', name: 'Kaspi Gold', emoji: '💳', opening: 0, order: 1 },
  { id: 'cash', name: 'Cash', emoji: '💵', opening: 0, order: 2 },
]

export const DEFAULT_ENVELOPES: Envelope[] = [
  { id: 'emergency', name: 'Emergency Fund', emoji: '🛡️', color: '#3FD0B4', owner: 'me', plan: 20, planType: 'percent', leftover: 'keep', daily: false, order: 0 },
  { id: 'food', name: 'Food', emoji: '🍜', color: '#F5B53D', owner: 'me', plan: 30, planType: 'percent', leftover: 'ask', daily: true, order: 1 },
  { id: 'personal', name: 'Personal', emoji: '🛍️', color: '#FF6F91', owner: 'me', plan: 20, planType: 'percent', leftover: 'ask', daily: true, order: 2 },
  { id: 'gifts', name: 'Gifts', emoji: '🎁', color: '#B28DFF', owner: 'me', plan: 5, planType: 'percent', leftover: 'keep', daily: false, order: 3 },
  { id: 'growth', name: 'Growth', emoji: '🚀', color: '#4FA8FF', owner: 'me', plan: 10, planType: 'percent', leftover: 'keep', daily: false, order: 4 },
  { id: 'buffer', name: 'Buffer', emoji: '🧩', color: '#C9B79C', owner: 'me', plan: 0, planType: 'fixed', leftover: 'keep', daily: false, order: 5 },
  { id: 'class-spend', name: 'Class: Spend', emoji: '🎳', color: '#A6E36A', owner: 'class', plan: 50, leftover: 'keep', daily: false, order: 6 },
  { id: 'class-reserve', name: 'Class: Reserve', emoji: '🏺', color: '#5CC48A', owner: 'class', plan: 50, leftover: 'keep', daily: false, order: 7 },
]

export const CLASS_KINDS: { id: ClassKind; label: string; emoji: string }[] = [
  { id: 'activities', label: 'Activities', emoji: '🎳' },
  { id: 'items', label: 'Items', emoji: '☕' },
  { id: 'food', label: 'Food & Treats', emoji: '🍰' },
  { id: 'other', label: 'Other', emoji: '📦' },
]

export async function seedIfEmpty() {
  if ((await db.incomes.count()) === 0) await db.incomes.bulkPut(DEFAULT_INCOMES)
  if ((await db.envelopes.count()) === 0) {
    await db.transaction('rw', db.accounts, db.envelopes, async () => {
      await db.accounts.bulkPut(DEFAULT_ACCOUNTS)
      await db.envelopes.bulkPut(DEFAULT_ENVELOPES)
    })
  }
}
