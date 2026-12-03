import { useState } from 'react'
import { db, setSetting, uid, type Account, type IncomeSource, type Prefs } from './db'
import { percentTotal } from './budget'
import { accountBalances, budgetSplit, fmt, fmtDate } from './logic'
import { AccountSeg, Sheet, useToast, type Data } from './ui'

const num = (s: string) => Number(s.replace(/\D/g, '')) || 0
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`

/* ---------- income sources ---------- */

export function IncomeEditor({ data }: { data: Data }) {
  const [edit, setEdit] = useState<IncomeSource | 'new' | null>(null)
  const personal = data.incomes.filter((s) => s.target === 'me').reduce((t, s) => t + s.amount, 0)
  const pct = percentTotal(data.envs.filter((e) => e.owner === 'me'))
  return (
    <>
      <div className="stack" style={{ gap: 8 }}>
        {data.incomes.map((s) => (
          <button key={s.id} className="env-row static" onClick={() => setEdit(s)}>
            <span className="env-dot" aria-hidden style={{ '--c': s.target === 'class' ? '#A6E36A' : '#3FD0B4' } as React.CSSProperties}>{s.emoji}</span>
            <span className="env-name">{s.name}{s.main && <em className="tag">main</em>}<small>{s.amount ? fmt(s.amount) : 'amount varies'} · around the {ordinal(s.day)} · {data.allAccounts.find((a) => a.id === s.accountId)?.name ?? '—'}{s.target === 'class' ? ' · class' : ''}</small></span>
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
  const toast = useToast()
  const acc = accountBalances(data.allAccounts, data.txs)
  const [fix, setFix] = useState<Record<string, string>>({})
  const [edit, setEdit] = useState<Account | 'new' | null>(null)
  const seen = (id: string) => data.settings[`available:${id}`] as { amount: number; at: string } | undefined
  const budgetId = data.prefs.budgetAccount
  const split = budgetSplit(data.allAccounts, data.txs, budgetId, acc)
  /** what the bank shows as this account's own balance: for the budget account that's the free part (the main card) */
  const shown = (id: string) => (id === budgetId ? split.free : acc.get(id) ?? 0)

  async function reconcile(id: string) {
    if (!fix[id]) return
    const diff = num(fix[id]) - shown(id)
    if (diff) await db.txs.add({ id: uid(), date: new Date().toISOString(), type: 'adjust', amount: diff, status: 'done', source: 'manual', accountId: id, note: 'Matched to bank' })
    setFix({ ...fix, [id]: '' })
    toast(diff ? `Corrected by ${fmt(diff)}` : 'Already matches')
  }

  return (
    <>
      {data.accounts.map((a) => (
        <div key={a.id} className="between" style={{ padding: '6px 0' }}>
          <button style={{ textAlign: 'left' }} onClick={() => setEdit(a)} aria-label={`Edit ${a.name}`}>
            {a.emoji} {a.name}{a.id === budgetId && <em className="tag">envelopes</em>}<br /><span className="num" style={{ fontSize: 15 }}>{fmt(shown(a.id))}</span>
            {a.id === budgetId && <span className="dim" style={{ display: 'block', fontSize: 12 }}>free · +{fmt(split.inEnvelopes)} in envelopes = {fmt(split.total)}</span>}
            {seen(a.id) && <span className="link" style={{ display: 'block', fontSize: 12 }} onClick={(e) => { e.stopPropagation(); setFix({ ...fix, [a.id]: String(seen(a.id)!.amount) }) }}>Bank said {fmt(seen(a.id)!.amount)} on {fmtDate(seen(a.id)!.at)}</span>}
          </button>
          <span className="row">
            <input className="input num" inputMode="numeric" style={{ width: 110, height: 40 }} placeholder={a.id === budgetId ? 'Main card' : 'In bank'} value={fix[a.id] ?? ''} onChange={(e) => setFix({ ...fix, [a.id]: e.target.value })} aria-label={`Balance in ${a.name}`} />
            <button className="btn small" disabled={!fix[a.id]} onClick={() => reconcile(a.id)}>Match</button>
          </span>
        </div>
      ))}
      <button className="btn ghost small" style={{ marginTop: 8 }} onClick={() => setEdit('new')}>+ Add account</button>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'New account' : 'Edit account'}>
        {edit && <AccountForm data={data} account={edit === 'new' ? undefined : edit} balance={edit === 'new' ? 0 : acc.get(edit.id) ?? 0} done={() => setEdit(null)} />}
      </Sheet>
    </>
  )
}

function AccountForm({ data, account, balance, done }: { data: Data; account?: Account; balance: number; done: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(account?.name ?? '')
  const [emoji, setEmoji] = useState(account?.emoji ?? '🏦')
  const [opening, setOpening] = useState('')
  return (
    <div className="stack">
      <div className="chips">{['🏦', '💳', '💵', '🪙', '📱', '🐷'].map((e) => <button key={e} className="chip" aria-pressed={emoji === e} onClick={() => setEmoji(e)} aria-label={`Icon ${e}`}>{e}</button>)}</div>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Halyk" maxLength={20} /></label>
      {!account && <label className="field"><span>Balance right now</span><input className="input num" inputMode="numeric" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0" /></label>}
      <button className="btn wide" disabled={!name.trim()} onClick={async () => {
        if (account) await db.accounts.update(account.id, { name: name.trim(), emoji })
        else await db.accounts.add({ id: uid(), name: name.trim(), emoji, opening: num(opening), order: data.allAccounts.length })
        toast(account ? 'Account saved' : 'Account added'); done()
      }}>{account ? 'Save' : 'Add account'}</button>
      {account && (balance === 0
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
