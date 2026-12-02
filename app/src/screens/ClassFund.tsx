import { useState, type CSSProperties } from 'react'
import { CLASS_KINDS } from '../db'
import { envelopeBalances, fmt } from '../logic'
import { useSheets } from '../sheets'
import { Capsule, TxRow, type Data } from '../ui'

const KIND_COLORS: Record<string, string> = { activities: '#A6E36A', items: '#4FA8FF', food: '#F5B53D', other: '#B28DFF' }

export default function ClassFund({ data }: { data: Data }) {
  const { openEnvelope, openAdd, openTx } = useSheets()
  const now = new Date()
  const [offset, setOffset] = useState(0)
  const from = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const to = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1)
  const label = from.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  const bal = envelopeBalances(data.txs)
  const cls = data.envs.filter((e) => e.owner === 'class')
  const inMonth = data.txs.filter((t) => { const d = new Date(t.date); return d >= from && d < to && t.status === 'done' })
  const spends = inMonth.filter((t) => t.type === 'expense' && t.envelopeId?.startsWith('class-'))
  const income = inMonth.filter((t) => t.type === 'income').reduce((s, t) => s + (t.allocations ?? []).filter((a) => a.envelopeId.startsWith('class-')).reduce((x, a) => x + a.amount, 0), 0)
  const total = spends.reduce((s, t) => s + t.amount, 0)
  const byKind = CLASS_KINDS.map((k) => ({ ...k, sum: spends.filter((t) => (t.classKind ?? 'other') === k.id).reduce((s, t) => s + t.amount, 0) }))

  return (
    <>
      <h1>Class fund</h1>

      <section className="section no-print">
        <div className="capsules" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          {cls.map((e) => <Capsule key={e.id} env={e} balance={bal.get(e.id) ?? 0} onClick={() => openEnvelope(e.id)} />)}
        </div>
        <div className="deck-actions">
          <button className="btn" onClick={() => openAdd({ mode: 'expense', owner: 'class' })}>Add expense</button>
          <button className="btn ghost" onClick={() => openAdd({ mode: 'income' })}>Add income</button>
        </div>
        <button className="link" style={{ marginTop: 12 }} onClick={() => openAdd({ mode: 'move', fromEnvelope: 'class-reserve' })}>Use Class: Reserve for something big</button>
      </section>

      <section className="section card">
        <div className="between">
          <button className="link no-print" onClick={() => setOffset(offset - 1)} aria-label="Previous month">‹</button>
          <h2>{label}</h2>
          <button className="link no-print" onClick={() => setOffset(Math.min(0, offset + 1))} aria-label="Next month" disabled={offset === 0}>›</button>
        </div>
        <div className="between" style={{ marginTop: 14 }}><span className="muted">Received</span><span className="num">{fmt(income)}</span></div>
        <div className="between"><span className="muted">Spent</span><span className="num">{fmt(total)}</span></div>
        <div className="between"><span className="muted">Left in Spend</span><span className="num">{fmt(bal.get('class-spend') ?? 0)}</span></div>
        <div className="between"><span className="muted">In Reserve</span><span className="num">{fmt(bal.get('class-reserve') ?? 0)}</span></div>
        {total > 0 && (
          <>
            <div className="kind-bar" aria-hidden>{byKind.filter((k) => k.sum).map((k) => <i key={k.id} style={{ width: `${(k.sum / total) * 100}%`, background: KIND_COLORS[k.id] }} />)}</div>
            <div className="legend">
              {byKind.filter((k) => k.sum).map((k) => (
                <div key={k.id} className="between" style={{ '--c': KIND_COLORS[k.id] } as CSSProperties}><span>{k.label}</span><span className="num">{fmt(k.sum)}</span></div>
              ))}
            </div>
          </>
        )}
        <div style={{ marginTop: 12 }}>
          {spends.length ? spends.map((t) => <TxRow key={t.id} tx={t} envs={data.envs} accounts={data.accounts} onClick={() => openTx(t.id)} />) : <p className="empty-note">No class spending in {label}.</p>}
        </div>
        <button className="btn ghost wide no-print" style={{ marginTop: 10 }} onClick={() => window.print()}>Save report as PDF</button>
      </section>
    </>
  )
}
