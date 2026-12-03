import { useState, type CSSProperties } from 'react'
import { db, uid, setSetting } from './db'
import { accountBalances, budgetSplit, fmt } from './logic'
import { weekSummary } from './plan'
import { useToast, type Data } from './ui'

/** Weekly check-in: clear Inbox, match balances with the bank, look back at the week. */
export function CheckIn({ data, done }: { data: Data; done: () => void }) {
  const toast = useToast()
  const [step, setStep] = useState(0)
  const [real, setReal] = useState<Record<string, string>>({})
  const inbox = data.txs.filter((t) => t.status === 'inbox').length
  const acc = accountBalances(data.accounts, data.txs)
  const budgetId = data.prefs.budgetAccount
  const free = budgetSplit(data.accounts, data.txs, budgetId, acc).free
  const shown = (id: string) => (id === budgetId ? free : acc.get(id) ?? 0)
  const week = weekSummary(data)
  const count = (data.settings.checkinCount as number) ?? 0

  async function finish() {
    const now = new Date().toISOString()
    for (const a of data.accounts) {
      const v = real[a.id]
      if (!v) continue
      const diff = (Number(v.replace(/\D/g, '')) || 0) - shown(a.id)
      if (diff) await db.txs.add({ id: uid(), date: now, type: 'adjust', amount: diff, status: 'done', source: 'manual', accountId: a.id, note: 'Weekly check-in' })
    }
    await setSetting('lastCheckin', now)
    await setSetting('checkinCount', count + 1)
    toast(`Check-in #${count + 1} done`)
    done()
  }

  const steps = [
    <>
      <h3>1. Inbox</h3>
      {inbox ? <p className="muted">{inbox} payments are waiting. Sort them first so the week adds up.</p> : <p className="muted">Inbox is empty. Nice.</p>}
      {inbox > 0 && <a className="btn ghost wide" href="#/inbox" onClick={done}>Open Inbox</a>}
    </>,
    <>
      <h3>2. Match your bank apps</h3>
      <p className="muted" style={{ fontSize: 14 }}>Type what each app shows. Leave empty if it matches.</p>
      {data.accounts.map((a) => (
        <label key={a.id} className="between">
          <span>{a.emoji} {a.name}<br /><span className="dim num" style={{ fontSize: 13 }}>here: {fmt(shown(a.id))}{a.id === budgetId ? ' on the main card' : ''}</span></span>
          <input className="input num" inputMode="numeric" style={{ width: 130, height: 42 }} placeholder="In bank" value={real[a.id] ?? ''} onChange={(e) => setReal({ ...real, [a.id]: e.target.value })} />
        </label>
      ))}
    </>,
    <>
      <h3>3. Your week</h3>
      <div className="between"><span className="muted">You spent</span><span className="num" style={{ fontSize: 22 }}>{fmt(week.total)}</span></div>
      {week.totalBefore > 0 && <p className="muted" style={{ margin: 0, fontSize: 14 }}>{week.total <= week.totalBefore ? `${fmt(week.totalBefore - week.total)} less than the week before.` : `${fmt(week.total - week.totalBefore)} more than the week before.`}</p>}
      <div className="legend">
        {week.rows.map((r) => (
          <div key={r.env.id} className="between" style={{ '--c': r.env.color } as CSSProperties}>
            <span>{r.env.name}</span>
            <span className="num" style={{ fontSize: 14 }}>{fmt(r.week)}{r.before ? <span className="dim"> / {fmt(r.before)}</span> : null}</span>
          </div>
        ))}
      </div>
      {week.rows.length === 0 && <p className="empty-note">No spending recorded this week.</p>}
    </>,
  ]

  return (
    <div className="stack">
      <div className="row" style={{ gap: 6 }}>{steps.map((_, i) => <i key={i} style={{ flex: 1, height: 4, borderRadius: 4, background: i <= step ? 'var(--good)' : 'var(--line)' }} />)}</div>
      {steps[step]}
      {step < steps.length - 1
        ? <button className="btn wide" onClick={() => setStep(step + 1)}>Next</button>
        : <button className="btn wide" onClick={finish}>Finish check-in</button>}
    </div>
  )
}
