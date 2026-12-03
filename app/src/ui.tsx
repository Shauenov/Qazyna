import { AnimatePresence, motion, useDragControls } from 'framer-motion'
import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { db, CLASS_KINDS, prefsOf, type Envelope, type Tx, type Account } from './db'
import { fmt, fmtDate, fmtTime } from './logic'

/* ---------- data ---------- */

export function useData() {
  const allEnvs = useLiveQuery(() => db.envelopes.orderBy('order').toArray(), [])
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), [])
  const txs = useLiveQuery(() => db.txs.orderBy('date').reverse().toArray(), [])
  const settings = useLiveQuery(() => db.settings.toArray(), [])
  const wishes = useLiveQuery(() => db.wishes.toArray(), [])
  const debts = useLiveQuery(() => db.debts.toArray(), [])
  const subs = useLiveQuery(() => db.subs.toArray(), [])
  const events = useLiveQuery(() => db.events.orderBy('date').toArray(), [])
  const students = useLiveQuery(() => db.students.orderBy('name').toArray(), [])
  const ideas = useLiveQuery(() => db.ideas.toArray(), [])
  const allIncomes = useLiveQuery(() => db.incomes.orderBy('order').toArray(), [])
  if (!allEnvs || !accounts || !txs || !settings || !wishes || !debts || !subs || !events || !students || !ideas || !allIncomes) return null
  const s = Object.fromEntries(settings.map((x) => [x.key, x.value])) as Record<string, unknown>
  // envs = active envelopes for lists and pickers; allEnvs also resolves names in history
  return {
    envs: allEnvs.filter((e) => !e.archived), allEnvs,
    accounts: accounts.filter((a) => !a.archived), allAccounts: accounts,
    incomes: allIncomes.filter((i) => !i.archived), allIncomes,
    txs, settings: s, prefs: prefsOf(s), wishes, debts, subs, events, students, ideas,
  }
}
export type Data = NonNullable<ReturnType<typeof useData>>

/* ---------- toast ---------- */

const ToastCtx = createContext<(msg: string) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastHost({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null)
  const show = useCallback((m: string) => {
    setMsg(m)
    window.setTimeout(() => setMsg((cur) => (cur === m ? null : cur)), 2200)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <AnimatePresence>
        {msg && (
          <motion.div className="toast" role="status" initial={{ opacity: 0, y: 16, x: '-50%' }} animate={{ opacity: 1, y: 0, x: '-50%' }} exit={{ opacity: 0, y: 16, x: '-50%' }}>
            {msg}
          </motion.div>
        )}
      </AnimatePresence>
    </ToastCtx.Provider>
  )
}

/* ---------- sheet ---------- */

/**
 * Android back button / back gesture closes the topmost open sheet instead of leaving the screen.
 * Each open sheet pushes a history entry; closing it from the UI pops that entry again.
 */
const sheetStack: { id: number; close: () => void }[] = []
let sheetSeq = 0
let ignorePop = 0
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (ignorePop > 0) { ignorePop--; return }
    const top = sheetStack.pop()
    top?.close()
  })
}

function useBackCloses(open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const id = ++sheetSeq
    sheetStack.push({ id, close: () => closeRef.current() })
    history.pushState({ sheet: id }, '')
    return () => {
      const i = sheetStack.findIndex((x) => x.id === id)
      if (i >= 0) {
        // closed from the UI (tap outside, button, swipe): drop our history entry without triggering a close —
        // unless the user already navigated somewhere else from inside the sheet; then leave history alone
        sheetStack.splice(i, 1)
        if ((history.state as { sheet?: number } | null)?.sheet === id) { ignorePop++; history.back() }
      }
    }
  }, [open])
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  // drag to close only from the grab bar, so lists inside the sheet can scroll and be reordered
  const controls = useDragControls()
  // every opening is a fresh sheet: reopening while the last one is still sliding out must not reuse its form state
  const [opens, setOpens] = useState(0)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) { setWasOpen(open); if (open) setOpens(opens + 1) }
  useBackCloses(open, onClose)
  // portal to <body>: a parent with transform or backdrop-filter would otherwise trap the fixed sheet inside it
  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div key={`scrim${opens}`} className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.div
            key={`sheet${opens}`}
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}
            drag="y"
            dragListener={false}
            dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 600) onClose() }}
          >
            <div className="grab-zone" onPointerDown={(e) => controls.start(e)}><div className="grab" /></div>
            {title && <h2>{title}</h2>}
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/* ---------- capsule ---------- */

/** `full` = the amount that fills the capsule (the envelope's plan in ₸ for one period). */
export function Capsule({ env, balance, full, onClick, index = 0 }: { env: Envelope; balance: number; full: number; onClick?: () => void; index?: number }) {
  const ref = Math.max(full, balance, 1)
  const level = balance <= 0 ? 0 : Math.min(1, balance / ref)
  const style = { '--c': env.color, '--c-top': env.color } as CSSProperties
  return (
    <motion.button
      layout
      className="capsule-btn"
      onClick={onClick}
      aria-label={`${env.name}, ${fmt(balance)}`}
      initial={{ opacity: 0, y: 18, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', damping: 18, stiffness: 220, delay: index * 0.05 }}
      whileTap={{ scale: 0.93 }}
    >
      <div className={`capsule${balance < 0 ? ' empty' : ''}`} style={style}>
        <motion.div className="liquid" initial={{ height: 0 }} animate={{ height: `${Math.max(level * 100, balance > 0 ? 6 : 0)}%` }} transition={{ type: 'spring', damping: 14, stiffness: 60 }}>
          {level > 0 && <div className="wave" />}
        </motion.div>
        <div className="shine" />
        <div className="emoji" aria-hidden>{env.emoji}</div>
      </div>
      <div>
        <div className={`capsule-val${balance < 0 ? ' neg' : ''}`}>{fmt(balance)}</div>
        <div className="capsule-name">{env.name}</div>
      </div>
    </motion.button>
  )
}

/* ---------- transaction row ---------- */

export function TxRow({ tx, envs, accounts, onClick }: { tx: Tx; envs: Envelope[]; accounts: Account[]; onClick?: () => void }) {
  const env = envs.find((e) => e.id === tx.envelopeId)
  const to = envs.find((e) => e.id === tx.toEnvelopeId)
  const acc = accounts.find((a) => a.id === tx.accountId)
  const toAcc = accounts.find((a) => a.id === tx.toAccountId)
  let emoji = env?.emoji ?? '•'
  let title = tx.merchant || tx.note || env?.name || 'Expense'
  let sub = env?.name ?? (tx.status === 'inbox' ? 'Inbox' : '')
  let sign = '−'
  let cls = ''
  const c = env?.color
  if (tx.type === 'income') {
    emoji = '⬇️'; sign = '+'; cls = 'in'
    title = tx.merchant || (tx.incomeKind === 'stipend' ? 'Stipend' : tx.incomeKind === 'class' ? 'Class fund' : 'Income')
    sub = tx.status === 'inbox' ? 'Inbox' : tx.allocations?.length === 1 ? envs.find((e) => e.id === tx.allocations![0].envelopeId)?.name ?? '' : `Split into ${tx.allocations?.length ?? 0} envelopes`
  } else if (tx.type === 'move') {
    emoji = '↔️'; sign = ''; title = `${env?.name ?? '?'} → ${to?.name ?? '?'}`; sub = tx.borrowed ? (tx.repaidById ? 'Borrowed, repaid' : 'Borrowed') : 'Moved'
  } else if (tx.type === 'transfer') {
    emoji = '🔁'; sign = ''; title = `${acc?.name ?? '?'} → ${toAcc?.name ?? '?'}`; sub = 'Transfer between accounts'
  } else if (tx.type === 'assign') {
    emoji = tx.amount < 0 ? '↩️' : '📥'; sign = tx.amount < 0 ? '−' : '+'
    title = tx.amount < 0 ? `Back from ${env?.name ?? '?'}` : `Assigned to ${env?.name ?? '?'}`
    sub = tx.amount < 0 ? 'Returned to unassigned money' : 'From unassigned money'
  } else if (tx.type === 'opening' || tx.type === 'adjust') {
    emoji = '⚖️'; sign = tx.amount < 0 ? '−' : '+'; title = tx.type === 'opening' ? `Starting balance` : 'Balance correction'; sub = env?.name ?? acc?.name ?? ''
  } else if (tx.classKind) {
    const k = CLASS_KINDS.find((x) => x.id === tx.classKind)
    emoji = k?.emoji ?? emoji
    sub = `Class · ${k?.label ?? ''}`
  }
  if (tx.family) sub = `${sub} · Family`
  if (tx.passthrough) { sub = 'Passed through, not budget'; emoji = '↪️' }
  return (
    <button className="tx" onClick={onClick} style={{ '--c': c } as CSSProperties}>
      <div className="dot" aria-hidden>{emoji}</div>
      <div style={{ minWidth: 0 }}>
        <div className="t">{title}</div>
        <div className="s">{fmtDate(tx.date)}, {fmtTime(tx.date)}{sub ? ` · ${sub}` : ''}{acc && tx.type !== 'transfer' ? ` · ${acc.name}` : ''}</div>
      </div>
      <div className={`v ${cls}`}>{sign}{fmt(Math.abs(tx.amount)).replace('−', '')}</div>
    </button>
  )
}

/* ---------- keypad ---------- */

export function AmountPad({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const press = (k: string) => {
    if (k === '⌫') return onChange(Math.floor(value / 10))
    if (k === '000') return onChange(Math.min(value * 1000, 99_999_999))
    const next = value * 10 + Number(k)
    if (next <= 99_999_999) onChange(next)
  }
  return (
    <>
      <div className={`amount-display${value ? '' : ' zero'}`} aria-live="polite">{fmt(value)}</div>
      <div className="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'].map((k) => (
          <button key={k} onClick={() => press(k)} aria-label={k === '⌫' ? 'Delete digit' : k}>{k}</button>
        ))}
      </div>
    </>
  )
}

/* ---------- pickers ---------- */

export function EnvelopeChips({ envs, value, onChange }: { envs: Envelope[]; value?: string; onChange: (id: string) => void }) {
  return (
    <div className="chips">
      {envs.map((e) => (
        <button key={e.id} className="chip" aria-pressed={value === e.id} style={{ '--c': e.color } as CSSProperties} onClick={() => onChange(e.id)}>
          <span aria-hidden>{e.emoji}</span>{e.name}
        </button>
      ))}
    </div>
  )
}

export function AccountSeg({ accounts, value, onChange }: { accounts: Account[]; value?: string; onChange: (id: string) => void }) {
  return (
    <div className="seg">
      {accounts.map((a) => (
        <button key={a.id} aria-pressed={value === a.id} onClick={() => onChange(a.id)}>{a.name}</button>
      ))}
    </div>
  )
}

export function KindChips({ value, onChange }: { value?: string; onChange: (k: (typeof CLASS_KINDS)[number]['id']) => void }) {
  return (
    <div className="chips">
      {CLASS_KINDS.map((k) => (
        <button key={k.id} className="chip" aria-pressed={value === k.id} style={{ '--c': '#A6E36A' } as CSSProperties} onClick={() => onChange(k.id)}>
          <span aria-hidden>{k.emoji}</span>{k.label}
        </button>
      ))}
    </div>
  )
}

/* ---------- icons ---------- */

const I = (d: string) => () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
)
export const IconHome = I('M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z')
export const IconInbox = I('M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z')
export const IconClass = I('M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M21 19v-1a3 3 0 0 0-3-3M17 5a3 3 0 0 1 0 6M3 19v-1a3 3 0 0 1 3-3M7 5a3 3 0 0 0 0 6')
export const IconMore = I('M4 6h16M4 12h16M4 18h10')
export const IconPlus = I('M12 5v14M5 12h14')
export const IconPlan = I('M4 20V10M10 20V4M16 20v-7M22 20H2')
export const IconSettings = I('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z')

/* ---------- screen header: large title that collapses into a compact bar on scroll ---------- */

function useScrolledPast(px: number) {
  const [past, setPast] = useState(() => typeof window !== 'undefined' && window.scrollY > px)
  useEffect(() => {
    const on = () => setPast(window.scrollY > px)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [px])
  return past
}

export function ScreenHeader({ title, back, right }: { title: string; back?: boolean; right?: ReactNode }) {
  const compact = useScrolledPast(44)
  const goBack = () => (history.length > 1 ? history.back() : (location.hash = '#/more'))
  return (
    <>
      <div className={`topbar${compact ? ' on' : ''}`} aria-hidden={!compact}>
        {back ? <button className="topbar-back" onClick={goBack} aria-label="Back" tabIndex={compact ? 0 : -1}><IconBack /></button> : <span />}
        <span className="topbar-title">{title}</span>
        <span className="topbar-right">{compact ? right : null}</span>
      </div>
      <header className="screen-head">
        {back && <button className="head-back" onClick={goBack} aria-label="Back"><IconBack /></button>}
        <h1>{title}</h1>
        {right && <span className="head-right">{right}</span>}
      </header>
    </>
  )
}

export const IconBack = I('M15 5l-7 7 7 7')
export const IconChevron = I('M9 5l7 7-7 7')
