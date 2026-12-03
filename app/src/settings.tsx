import { useState } from 'react'
import { db, setSetting, uid, type Account, type IncomeSource, type Prefs } from './db'
import { percentTotal } from './budget'
import { accountBalances, budgetSplit, fmt, fmtDate } from './logic'
import { AccountSeg, IconChevron, Sheet, useToast, type Data } from './ui'

const num = (s: string) => Number(s.replace(/\D/g, '')) || 0
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`

/* ---------- income sources ---------- */

export function IncomeEditor({ data }: { data: Data }) {
  const [edit, setEdit] = useState<IncomeSource | 'new' | null>(null)
  const personal = data.incomes.filter((s) => s.target === 'me').reduce((t, s) => t + s.amount, 0)
  const pct = percentTotal(data.envs.filter((e) => e.owner === 'me'))
  return (
    <>
      <div className="group-list">
        {data.incomes.map((s) => (
          <button key={s.id} className="group-row" onClick={() => setEdit(s)}>
            <span className="group-icon" aria-hidden style={{ '--c': s.target === 'class' ? '#A6E36A' : '#3FD0B4' } as React.CSSProperties}>{s.emoji}</span>
            <span className="group-label"><span>{s.name}{s.main && <em className="tag">main</em>}</span><small>Around the {ordinal(s.day)} · {data.allAccounts.find((a) => a.id === s.accountId)?.name ?? '—'}{s.target === 'class' ? ' · class' : ''}</small></span>
            <span className="group-value">{s.amount ? fmt(s.amount) : 'varies'}</span>
            <IconChevron />
          </button>
        ))}
      </div>
      <div className="between" style={{ marginTop: 8 }}>
        <button className="btn ghost small" onClick={() => setEdit('new')}>+ Add income</button>
        <span className="muted" style={{ fontSize: 13 }}>Yours per period <span className="num">{fmt(personal)}</span></span>
      </div>
      {pct > 100 && <p className="dim" style={{ fontSize: 13, color: 'var(--warn)' }}>Percent envelopes add up to {pct}%. Anything above 100% can't be paid out.</p>}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'New income' : 'Edit income'}>
        {edit && <IncomeForm data={data} src={edit === 'new' ? undefined : edit} done={() => setEdit(null)} />}
      </Sheet>
    </>
  )
}

const INCOME_EMOJI = ['🎓', '💼', '👪', '🎳', '💰', '🏦', '🧑‍🏫', '🎁']

function IncomeForm({ data, src, done }: { data: Data; src?: IncomeSource; done: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(src?.name ?? '')
  const [emoji, setEmoji] = useState(src?.emoji ?? '💰')
  const [amount, setAmount] = useState(src?.amount ? String(src.amount) : '')
  const [day, setDay] = useState(String(src?.day ?? 1))
  const [accountId, setAccountId] = useState(src?.accountId ?? data.accounts[0]?.id ?? 'bcc')
  const [target, setTarget] = useState<'me' | 'class'>(src?.target ?? 'me')
  const [main, setMain] = useState(src?.main ?? !data.incomes.some((s) => s.main))
  const [confirm, setConfirm] = useState(false)
  const used = !!src && data.txs.some((t) => t.sourceId === src.id)

  async function save() {
    const d = Math.min(31, Math.max(1, num(day)))
    const isMain = target === 'me' && main
    await db.transaction('rw', db.incomes, async () => {
      if (isMain) for (const s of data.incomes) if (s.main && s.id !== src?.id) await db.incomes.update(s.id, { main: false })
      const patch = { name: name.trim(), emoji, amount: num(amount), day: d, accountId, target, main: isMain }
      if (src) await db.incomes.update(src.id, patch)
      else await db.incomes.add({ id: uid(), order: data.incomes.length, ...patch })
    })
    toast(src ? 'Income saved' : 'Income added')
    done()
  }
  async function remove() {
    if (!src) return
    if (used) await db.incomes.update(src.id, { archived: true, main: false }); else await db.incomes.delete(src.id)
    toast(`${src.name} removed`)
    done()
  }

  return (
    <div className="stack">
      <div className="chips">{INCOME_EMOJI.map((e) => <button key={e} className="chip" aria-pressed={emoji === e} onClick={() => setEmoji(e)} aria-label={`Icon ${e}`}>{e}</button>)}</div>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Stipend" maxLength={24} /></label>
      <label className="field"><span>Usual amount (leave empty if it varies)</span><input className="input num" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></label>
      <label className="field"><span>Usually arrives on day of month</span><input className="input num" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value)} /></label>
      <div className="field"><span>Arrives to</span><AccountSeg accounts={data.accounts} value={accountId} onChange={setAccountId} /></div>
      <div className="field"><span>Whose money</span>
        <div className="seg">
          <button aria-pressed={target === 'me'} onClick={() => setTarget('me')}>Mine — into my envelopes</button>
          <button aria-pressed={target === 'class'} onClick={() => setTarget('class')}>Class fund</button>
        </div>
      </div>
      {target === 'me' && <label className="toggle"><span>Main income — a new budget period starts when it arrives</span><input type="checkbox" checked={main} onChange={(e) => setMain(e.target.checked)} /></label>}
      <button className="btn wide" disabled={!name.trim()} onClick={save}>{src ? 'Save' : 'Add income'}</button>
      {src && (confirm
        ? <button className="btn wide" style={{ background: 'var(--warn)' }} onClick={remove}>Tap again to remove</button>
        : <button className="btn ghost wide" onClick={() => setConfirm(true)}>Remove income</button>)}
    </div>
  )
}

/* ---------- accounts ---------- */

export function AccountEditor({ data }: { data: Data }) {
  const acc = accountBalances(data.allAccounts, data.txs)
  const [edit, setEdit] = useState<Account | 'new' | null>(null)
  const budgetId = data.prefs.budgetAccount
  const split = budgetSplit(data.allAccounts, data.txs, budgetId, acc)
  /** what the bank shows as this account's own balance: for the budget account that's the free part (the main card) */
  const shown = (id: string) => (id === budgetId ? split.free : acc.get(id) ?? 0)

  return (
    <>
      <div className="group-list">
        {data.accounts.map((a) => (
          <button key={a.id} className="group-row" onClick={() => setEdit(a)}>
            <span className="group-icon" aria-hidden>{a.emoji}</span>
            <span className="group-label">
              <span>{a.name}{a.id === budgetId && <em className="tag">envelopes</em>}</span>
              <small>{a.id === budgetId ? `free · ${fmt(split.inEnvelopes)} in envelopes` : 'Tap to rename or match'}</small>
            </span>
            <span className={`group-value${shown(a.id) < 0 ? ' neg' : ''}`}>{fmt(shown(a.id))}</span>
            <IconChevron />
          </button>
        ))}
      </div>
      <button className="btn ghost small" style={{ marginTop: 10 }} onClick={() => setEdit('new')}>+ Add account</button>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'New account' : edit ? edit.name : ''}>
        {edit && <AccountForm data={data} account={edit === 'new' ? undefined : edit} shownBalance={edit === 'new' ? 0 : shown(edit.id)} rawBalance={edit === 'new' ? 0 : acc.get(edit.id) ?? 0} isBudget={edit !== 'new' && edit.id === budgetId} done={() => setEdit(null)} />}
      </Sheet>
    </>
  )
}

function AccountForm({ data, account, shownBalance, rawBalance, isBudget, done }: { data: Data; account?: Account; shownBalance: number; rawBalance: number; isBudget: boolean; done: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(account?.name ?? '')
  const [emoji, setEmoji] = useState(account?.emoji ?? '🏦')
  const [opening, setOpening] = useState('')
  const seen = account ? data.settings[`available:${account.id}`] as { amount: number; at: string } | undefined : undefined
  const [bank, setBank] = useState('')

  async function match() {
    if (!account || !bank) return
    const diff = num(bank) - shownBalance
    if (diff) await db.txs.add({ id: uid(), date: new Date().toISOString(), type: 'adjust', amount: diff, status: 'done', source: 'manual', accountId: account.id, note: 'Matched to bank' })
    toast(diff ? `${account.name} corrected by ${fmt(diff)}` : `${account.name} already matches`)
    done()
  }

  return (
    <div className="stack">
      {account && (
        <div className="card match-card">
          <div className="between"><span className="muted">{isBudget ? 'Free on the main card' : 'Balance here'}</span><span className="num" style={{ fontSize: 20 }}>{fmt(shownBalance)}</span></div>
          <label className="field"><span>{isBudget ? 'Main card in the bank app (not sub-accounts)' : 'What the bank app shows'}</span>
            <input className="input num" inputMode="numeric" enterKeyHint="done" value={bank} onChange={(e) => setBank(e.target.value)} placeholder={String(shownBalance)} />
          </label>
          {seen && <button className="link" onClick={() => setBank(String(seen.amount))}>Use {fmt(seen.amount)} from the last notification ({fmtDate(seen.at)})</button>}
          <button className="btn wide" disabled={!bank} onClick={match}>Match balance</button>
        </div>
      )}
      <div className="chips">{['🏦', '💳', '💵', '🪙', '📱', '🐷'].map((e) => <button key={e} className="chip" aria-pressed={emoji === e} onClick={() => setEmoji(e)} aria-label={`Icon ${e}`}>{e}</button>)}</div>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Halyk" maxLength={20} /></label>
      {!account && <label className="field"><span>Balance right now</span><input className="input num" inputMode="numeric" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0" /></label>}
      <button className={`btn wide${account ? ' ghost' : ''}`} disabled={!name.trim() || (!!account && name.trim() === account.name && emoji === account.emoji)} onClick={async () => {
        if (account) await db.accounts.update(account.id, { name: name.trim(), emoji })
        else await db.accounts.add({ id: uid(), name: name.trim(), emoji, opening: num(opening), order: data.allAccounts.length })
        toast(account ? 'Account saved' : 'Account added'); done()
      }}>{account ? 'Save name and icon' : 'Add account'}</button>
      {account && !isBudget && (rawBalance === 0
        ? <button className="btn ghost wide" onClick={async () => { await db.accounts.update(account.id, { archived: true }); toast(`${account.name} hidden`); done() }}>Hide account</button>
        : <p className="dim" style={{ fontSize: 13, margin: 0 }}>To hide {account.name}, bring its balance to 0 first.</p>)}
    </div>
  )
}

/* ---------- preferences ---------- */

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function PrefsEditor({ data }: { data: Data }) {
  const p = data.prefs
  const set = (patch: Partial<Prefs>) => setSetting('prefs', { ...p, ...patch })
  const n = (v: string, min: number, max: number) => Math.min(max, Math.max(min, num(v)))
  return (
    <div className="stack" style={{ gap: 10 }}>
      <label className="between"><span>Wishlist cooling-off, hours</span>
        <input className="input num" inputMode="numeric" style={{ width: 90, height: 40, textAlign: 'right' }} defaultValue={p.coolingHours} onBlur={(e) => set({ coolingHours: n(e.target.value, 1, 720) })} /></label>
      <label className="between"><span>Weekly check-in on</span>
        <select className="input" style={{ width: 150, height: 40 }} value={p.checkinDay} onChange={(e) => set({ checkinDay: Number(e.target.value) })}>
          {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
        </select></label>
      <label className="between"><span>Warn before a subscription, days</span>
        <input className="input num" inputMode="numeric" style={{ width: 90, height: 40, textAlign: 'right' }} defaultValue={p.subWarnDays} onBlur={(e) => set({ subWarnDays: n(e.target.value, 0, 14) })} /></label>
      <label className="between"><span>Remind who owes me after, days</span>
        <input className="input num" inputMode="numeric" style={{ width: 90, height: 40, textAlign: 'right' }} defaultValue={p.debtRemindDays} onBlur={(e) => set({ debtRemindDays: n(e.target.value, 1, 365) })} /></label>
      <label className="between"><span>Envelopes live in</span>
        <select className="input" style={{ width: 170, height: 40 }} value={p.budgetAccount} onChange={(e) => set({ budgetAccount: e.target.value })}>
          {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.emoji} {a.name}</option>)}
        </select></label>
      <label className="between"><span>At payday, leftovers go to</span>
        <select className="input" style={{ width: 170, height: 40 }} value={p.leftoverTo} onChange={(e) => set({ leftoverTo: e.target.value })}>
          {data.envs.filter((e) => e.owner === 'me').map((e) => <option key={e.id} value={e.id}>{e.emoji} {e.name}</option>)}
        </select></label>
    </div>
  )
}
