import { useState, type CSSProperties } from 'react'
import { CLASS_KINDS, db, uid, type ClassEvent } from '../db'
import { envelopeBalances, fmt } from '../logic'
import { useSheets } from '../sheets'
import { Capsule, Sheet, TxRow, useToast, type Data } from '../ui'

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
  const [newEvent, setNewEvent] = useState(false)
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

      <section className="section no-print">
        <div className="between"><h2>Events</h2><button className="link" onClick={() => setNewEvent(true)}>Plan event</button></div>
        {data.events.filter((e) => e.status === 'planned').length === 0 && <p className="empty-note">Planning bowling or a trip? Set the price and how much the fund covers. Students' transfers get linked to it from the Inbox.</p>}
        <div className="stack">{data.events.filter((e) => e.status === 'planned').map((ev) => <EventCard key={ev.id} ev={ev} data={data} />)}</div>
      </section>
      <Sheet open={newEvent} onClose={() => setNewEvent(false)} title="Plan an event">
        {newEvent && <EventForm done={() => setNewEvent(false)} />}
      </Sheet>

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

export function eventStats(ev: ClassEvent, data: Data) {
  const collected = data.txs.filter((t) => t.eventId === ev.id && t.type === 'income' && t.status === 'done').reduce((s, t) => s + t.amount, 0)
  const paid = data.txs.filter((t) => t.eventId === ev.id && t.type === 'expense' && t.status === 'done').reduce((s, t) => s + t.amount, 0)
  const fromStudents = Math.max(0, ev.total - ev.fromFund)
  return { collected, paid, fromStudents, missing: Math.max(0, fromStudents - collected) }
}

function EventCard({ ev, data }: { ev: ClassEvent; data: Data }) {
  const { openAdd } = useSheets()
  const toast = useToast()
  const st = eventStats(ev, data)
  const pct = st.fromStudents ? Math.min(1, st.collected / st.fromStudents) : 1
  return (
    <div className="card">
      <div className="between">
        <span className="row"><span style={{ fontSize: 26 }} aria-hidden>{ev.emoji}</span><span><strong>{ev.name}</strong><br /><span className="dim" style={{ fontSize: 13 }}>{fmtDateLong(ev.date)}</span></span></span>
        <span className="num">{fmt(ev.total)}</span>
      </div>
      <div className="goal-bar" style={{ '--c': '#A6E36A' } as CSSProperties}><i style={{ width: `${pct * 100}%` }} /></div>
      <div className="ev-rows">
        <div className="between"><span className="muted">Fund covers</span><span className="num">{fmt(ev.fromFund)}</span></div>
        <div className="between"><span className="muted">From students</span><span className="num">{fmt(st.collected)} / {fmt(st.fromStudents)}</span></div>
        {st.paid > 0 && <div className="between"><span className="muted">Paid so far</span><span className="num">{fmt(st.paid)}</span></div>}
      </div>
      <div className="deck-actions" style={{ marginTop: 12 }}>
        <button className="btn small ghost" onClick={() => openAdd({ mode: 'expense', owner: 'class', eventId: ev.id, merchant: ev.name })}>Record payment</button>
        <button className="btn small" onClick={() => db.events.update(ev.id, { status: 'done' }).then(() => toast(`${ev.name} closed`))}>Mark done</button>
      </div>
    </div>
  )
}

const fmtDateLong = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

function EventForm({ done }: { done: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('🎳')
  const [date, setDate] = useState('')
  const [total, setTotal] = useState('')
  const [fund, setFund] = useState('')
  const n = (s: string) => Number(s.replace(/\D/g, '')) || 0
  return (
    <div className="stack">
      <div className="chips">{['🎳', '🍕', '🎬', '⚽', '🏔️', '🎤', '☕', '🎉'].map((e) => <button key={e} className="chip" aria-pressed={emoji === e} onClick={() => setEmoji(e)} aria-label={`Icon ${e}`}>{e}</button>)}</div>
      <label className="field"><span>What</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Bowling" /></label>
      <label className="field"><span>When</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="field"><span>Total cost</span><input className="input num" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="40000" /></label>
      <label className="field"><span>Class fund covers</span><input className="input num" inputMode="numeric" value={fund} onChange={(e) => setFund(e.target.value)} placeholder="10000" /></label>
      {n(total) > 0 && <p className="muted" style={{ margin: 0, fontSize: 14 }}>Students chip in {fmt(Math.max(0, n(total) - n(fund)))} together.</p>}
      <button className="btn wide" disabled={!name.trim() || !n(total) || !date} onClick={async () => {
        await db.events.add({ id: uid(), name: name.trim(), emoji, date: new Date(date + 'T12:00').toISOString(), total: n(total), fromFund: Math.min(n(fund), n(total)), status: 'planned' })
        toast('Event planned'); done()
      }}>Plan event</button>
    </div>
  )
}
