import { AnimatePresence, motion } from 'framer-motion'
import { useState, type CSSProperties } from 'react'
import { CLASS_KINDS, db, uid, type ClassEvent } from '../db'
import { classIncome, envelopeBalances, fmt, fmtDate, planOf } from '../logic'
import { splitClass, useSheets } from '../sheets'
import { Capsule, Sheet, TxRow, useToast, type Data } from '../ui'

const KIND_COLORS: Record<string, string> = { activities: '#A6E36A', items: '#4FA8FF', food: '#F5B53D', other: '#B28DFF' }

export default function ClassFund({ data }: { data: Data }) {
  const { openEnvelope, openAdd, openTx } = useSheets()
  const toast = useToast()
  const now = new Date()
  const [offset, setOffset] = useState(0)
  const from = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const to = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1)
  const label = from.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  const bal = envelopeBalances(data.txs)
  const cls = data.envs.filter((e) => e.owner === 'class')
  const r = classMonth(data, from, to)
  const [newEvent, setNewEvent] = useState(false)
  const byKind = CLASS_KINDS.map((k) => ({ ...k, sum: r.spends.filter((t) => (t.classKind ?? 'other') === k.id).reduce((s, t) => s + t.amount, 0) }))
  const n = data.students.length

  async function share() {
    const lines = [
      `Class fund — ${label}`,
      `Received: ${fmt(r.income)}`,
      `Spent: ${fmt(r.total)}`,
      ...byKind.filter((k) => k.sum).map((k) => `  ${k.label}: ${fmt(k.sum)}`),
      `Left in Spend: ${fmt(bal.get('class-spend') ?? 0)}`,
      `In Reserve: ${fmt(bal.get('class-reserve') ?? 0)}`,
      '',
      ...r.spends.map((t) => `${fmtDate(t.date)} — ${t.merchant || t.note || 'Expense'}: ${fmt(t.amount)}`),
    ].join('\n')
    if (navigator.share) { try { await navigator.share({ title: `Class fund — ${label}`, text: lines }); return } catch { /* cancelled */ } }
    await navigator.clipboard.writeText(lines)
    toast('Report copied as text')
  }

  return (
    <>
      <div className="between"><h1>Class fund</h1>{n > 0 && <span className="muted" style={{ fontSize: 14 }}>{n} students</span>}</div>

      <FundReminder data={data} />

      <section className="section no-print">
        <div className="capsules" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          {cls.map((e, i) => <Capsule key={e.id} index={i} env={e} full={planOf(e, data)} balance={bal.get(e.id) ?? 0} onClick={() => openEnvelope(e.id)} />)}
        </div>
        <div className="deck-actions">
          <button className="btn" onClick={() => openAdd({ mode: 'expense', owner: 'class' })}>Add expense</button>
          <button className="btn ghost" onClick={() => openAdd({ mode: 'income' })}>Add income</button>
        </div>
        <button className="link" style={{ marginTop: 12 }} onClick={() => openAdd({ mode: 'move', fromEnvelope: 'class-reserve', toEnvelope: 'class-spend' })}>Use Class: Reserve for something big</button>
      </section>

      <Birthdays data={data} />

      <section className="section no-print">
        <div className="between"><h2>Events</h2><button className="link" onClick={() => setNewEvent(true)}>Plan event</button></div>
        {data.events.filter((e) => e.status === 'planned').length === 0 && <p className="empty-note">Planning bowling or a trip? Set the price and how much the fund covers. Students' transfers get linked to it from the Inbox.</p>}
        <div className="stack">{data.events.filter((e) => e.status === 'planned').map((ev) => <EventCard key={ev.id} ev={ev} data={data} />)}</div>
      </section>
      <Sheet open={newEvent} onClose={() => setNewEvent(false)} title="Plan an event">
        {newEvent && <EventForm done={() => setNewEvent(false)} />}
      </Sheet>

      <Ideas data={data} spendLeft={bal.get('class-spend') ?? 0} />

      <section className="section card">
        <div className="between">
          <button className="link no-print" onClick={() => setOffset(offset - 1)} aria-label="Previous month">‹</button>
          <h2>{label}</h2>
          <button className="link no-print" onClick={() => setOffset(Math.min(0, offset + 1))} aria-label="Next month" disabled={offset === 0}>›</button>
        </div>
        <div className="class-stats">
          <div><span className="dim">Received</span><b className="num">{fmt(r.income)}</b></div>
          <div><span className="dim">Spent</span><b className="num">{fmt(r.total)}</b></div>
          <div><span className="dim">{n ? 'Per student' : 'Purchases'}</span><b className="num">{n ? fmt(r.total / n) : r.spends.length}</b></div>
        </div>
        <div className="between"><span className="muted">Left in Spend</span><span className="num">{fmt(bal.get('class-spend') ?? 0)}</span></div>
        <div className="between"><span className="muted">In Reserve</span><span className="num">{fmt(bal.get('class-reserve') ?? 0)}</span></div>
        {r.total > 0 && (
          <>
            <div className="kind-bar" aria-hidden>{byKind.filter((k) => k.sum).map((k) => <i key={k.id} style={{ width: `${(k.sum / r.total) * 100}%`, background: KIND_COLORS[k.id] }} />)}</div>
            <div className="legend">
              {byKind.filter((k) => k.sum).map((k) => (
                <div key={k.id} className="between" style={{ '--c': KIND_COLORS[k.id] } as CSSProperties}><span>{k.label}</span><span className="num">{fmt(k.sum)}</span></div>
              ))}
            </div>
          </>
        )}
        <Trend data={data} selected={offset} onPick={setOffset} />
        <div style={{ marginTop: 12 }}>
          {r.spends.length ? r.spends.map((t) => <TxRow key={t.id} tx={t} envs={data.allEnvs} accounts={data.accounts} onClick={() => openTx(t.id)} />) : <p className="empty-note">No class spending in {label}.</p>}
        </div>
        <div className="deck-actions no-print" style={{ marginTop: 10 }}>
          <button className="btn ghost" onClick={share}>Share as text</button>
          <button className="btn ghost" onClick={() => window.print()}>Save as PDF</button>
        </div>
      </section>

      <Roster data={data} />
    </>
  )
}

/** Class money received and spent in [from, to). */
function classMonth(data: Data, from: Date, to: Date) {
  const inMonth = data.txs.filter((t) => { const d = new Date(t.date); return d >= from && d < to && t.status === 'done' })
  const spends = inMonth.filter((t) => t.type === 'expense' && t.envelopeId?.startsWith('class-'))
  const income = inMonth.filter((t) => t.type === 'income').reduce((s, t) => s + (t.allocations ?? []).filter((a) => a.envelopeId.startsWith('class-')).reduce((x, a) => x + a.amount, 0), 0)
  return { spends, income, total: spends.reduce((s, t) => s + t.amount, 0) }
}

/* ---------- monthly fund reminder ---------- */

function FundReminder({ data }: { data: Data }) {
  const toast = useToast()
  const src = classIncome(data)
  const now = new Date()
  const from = new Date(now.getFullYear(), now.getMonth(), 1)
  const got = data.txs.some((t) => t.type === 'income' && t.incomeKind === 'class' && !t.eventId && new Date(t.date) >= from && t.status === 'done')
  const [amount, setAmount] = useState(src?.amount ? String(src.amount) : '')
  if (!src || got || now.getDate() < Math.max(1, src.day - 2)) return null
  const month = now.toLocaleDateString('en-GB', { month: 'long' })
  async function record() {
    const value = Number(amount.replace(/\D/g, '')) || 0
    if (!value || !src) return
    if (!src.amount) await db.incomes.update(src.id, { amount: value })
    await db.txs.add({ id: uid(), date: new Date().toISOString(), type: 'income', amount: value, status: 'done', source: 'manual', accountId: src.accountId, incomeKind: 'class', sourceId: src.id, merchant: `${src.name}, ${month}`, allocations: splitClass(value, data.envs.filter((e) => e.owner === 'class')) })
    toast(`${fmt(value)} split into Spend and Reserve`)
  }
  return (
    <motion.div className="card section fund-card no-print" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
      <h3>{month}'s {src.name.toLowerCase()} isn't recorded yet</h3>
      <p className="muted" style={{ fontSize: 14, margin: '4px 0 10px' }}>Usually arrives around the {src.day}th. Once it's here, record it: it splits by your shares.</p>
      <div className="row">
        <input className="input num" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount received" placeholder="Amount" style={{ flex: 1 }} />
        <button className="btn" disabled={!amount} onClick={record}>Record</button>
      </div>
    </motion.div>
  )
}

/* ---------- six-month trend ---------- */

function Trend({ data, selected, onPick }: { data: Data; selected: number; onPick: (o: number) => void }) {
  const now = new Date()
  const months = [-5, -4, -3, -2, -1, 0].map((o) => {
    const from = new Date(now.getFullYear(), now.getMonth() + o, 1)
    const to = new Date(now.getFullYear(), now.getMonth() + o + 1, 1)
    const r = classMonth(data, from, to)
    return { o, label: from.toLocaleDateString('en-GB', { month: 'short' }), spent: r.total, income: r.income }
  })
  const max = Math.max(1, ...months.map((m) => Math.max(m.spent, m.income)))
  if (!months.some((m) => m.spent || m.income)) return null
  return (
    <div className="trend no-print" role="group" aria-label="Last six months">
      {months.map((m) => (
        <button key={m.o} className="trend-col" aria-pressed={selected === m.o} onClick={() => onPick(m.o)} aria-label={`${m.label}: spent ${fmt(m.spent)}, received ${fmt(m.income)}`}>
          <span className="trend-bars">
            <motion.i className="in" initial={{ height: 0 }} animate={{ height: `${(m.income / max) * 100}%` }} transition={{ type: 'spring', damping: 18 }} />
            <motion.i className="out" initial={{ height: 0 }} animate={{ height: `${(m.spent / max) * 100}%` }} transition={{ type: 'spring', damping: 18, delay: 0.05 }} />
          </span>
          <span className="trend-label">{m.label}</span>
        </button>
      ))}
    </div>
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
      {data.students.length > 0 && st.fromStudents > 0 && (
        <details className="paid">
          <summary>Who paid · {(ev.paidBy ?? []).length}/{data.students.length}</summary>
          <div className="chips" style={{ marginTop: 8 }}>
            {data.students.map((s) => {
              const on = (ev.paidBy ?? []).includes(s.id)
              return <button key={s.id} className="chip" aria-pressed={on} style={{ '--c': '#A6E36A' } as CSSProperties}
                onClick={() => db.events.update(ev.id, { paidBy: on ? (ev.paidBy ?? []).filter((x) => x !== s.id) : [...(ev.paidBy ?? []), s.id] })}>{on ? '✓ ' : ''}{s.name}</button>
            })}
          </div>
          <p className="dim" style={{ fontSize: 13, margin: '8px 0 0' }}>Each pays about {fmt(st.fromStudents / data.students.length)}.</p>
        </details>
      )}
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

/* ---------- birthdays (from the roster) ---------- */

export function upcomingBirthdays(data: Data, days = 30, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return data.students.filter((s) => s.birthday).map((s) => {
    const [m, d] = s.birthday!.split('-').map(Number)
    let next = new Date(now.getFullYear(), m - 1, d)
    if (next < today) next = new Date(now.getFullYear() + 1, m - 1, d)
    return { s, next, inDays: Math.round((next.getTime() - today.getTime()) / 86_400_000) }
  }).filter((b) => b.inDays <= days).sort((a, b) => a.inDays - b.inDays)
}

function Birthdays({ data }: { data: Data }) {
  const { openAdd } = useSheets()
  const list = upcomingBirthdays(data)
  if (!list.length) return null
  return (
    <section className="section no-print">
      <div className="between"><h2>Birthdays soon</h2></div>
      <div className="stack">
        {list.map(({ s, next, inDays }) => (
          <div key={s.id} className="card bday">
            <span className="bday-cake" aria-hidden>🎂</span>
            <span style={{ flex: 1 }}><strong>{s.name}</strong><br /><span className="dim" style={{ fontSize: 13 }}>{inDays === 0 ? 'Today!' : inDays === 1 ? 'Tomorrow' : `In ${inDays} days, ${next.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`}</span></span>
            <button className="btn small ghost" onClick={() => openAdd({ mode: 'expense', owner: 'class', merchant: `Birthday: ${s.name}` })}>Gift</button>
          </div>
        ))}
      </div>
    </section>
  )
}

/* ---------- ideas: things to buy or do for the class ---------- */

function Ideas({ data, spendLeft }: { data: Data; spendLeft: number }) {
  const { openAdd } = useSheets()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [cost, setCost] = useState('')
  const [emoji, setEmoji] = useState('☕')
  const open = data.ideas.filter((i) => !i.doneAt)
  const planned = open.reduce((s, i) => s + i.cost, 0)
  async function add() {
    await db.ideas.add({ id: uid(), name: name.trim(), cost: Number(cost.replace(/\D/g, '')) || 0, emoji, createdAt: new Date().toISOString() })
    setName(''); setCost(''); setAdding(false)
    toast('Idea saved')
  }
  return (
    <section className="section no-print">
      <div className="between"><h2>Ideas</h2><button className="link" onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add idea'}</button></div>
      {open.length > 0 && <p className="muted" style={{ fontSize: 14, margin: '-4px 0 10px' }}>Planned {fmt(planned)} · Spend has {fmt(spendLeft)}{planned > spendLeft ? `. ${fmt(planned - spendLeft)} short — wait for next month or use Reserve.` : ''}</p>}
      <AnimatePresence>
        {adding && (
          <motion.div className="card stack" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden', marginBottom: 10 }}>
            <div className="chips">{['☕', '🍰', '🎳', '🎁', '📚', '🎬', '🍕', '🧩'].map((e) => <button key={e} className="chip" aria-pressed={emoji === e} onClick={() => setEmoji(e)} aria-label={`Icon ${e}`}>{e}</button>)}</div>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Mugs for one-to-one talks" />
            <input className="input num" inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Rough cost, e.g. 8000" />
            <button className="btn wide" disabled={!name.trim()} onClick={add}>Save idea</button>
          </motion.div>
        )}
      </AnimatePresence>
      {open.length === 0 && !adding && <p className="empty-note">Mugs, a cheesecake, a movie night — keep ideas here and see if Spend can cover them.</p>}
      <motion.div className="stack" layout>
        <AnimatePresence initial={false}>
          {open.map((i) => (
            <motion.div key={i.id} layout className="idea" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 60 }}>
              <span className="idea-emoji" aria-hidden>{i.emoji}</span>
              <span style={{ flex: 1, minWidth: 0 }}><strong>{i.name}</strong>{i.cost > 0 && <><br /><span className="dim num" style={{ fontSize: 13 }}>~{fmt(i.cost)}</span></>}</span>
              <button className="btn small" onClick={async () => { await db.ideas.update(i.id, { doneAt: new Date().toISOString() }); openAdd({ mode: 'expense', owner: 'class', merchant: i.name, amount: i.cost }) }}>Bought</button>
              <button className="link" aria-label={`Remove ${i.name}`} onClick={() => db.ideas.delete(i.id)}>✕</button>
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.div>
    </section>
  )
}

/* ---------- roster ---------- */

function Roster({ data }: { data: Data }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [bulk, setBulk] = useState('')
  const [name, setName] = useState('')
  const [bday, setBday] = useState('')
  async function addMany() {
    const names = bulk.split(/\n|,/).map((x) => x.trim()).filter(Boolean)
    await db.students.bulkAdd(names.map((n) => ({ id: uid(), name: n })))
    setBulk('')
    toast(`${names.length} students added`)
  }
  return (
    <section className="section no-print">
      <button className="between" style={{ width: '100%' }} onClick={() => setOpen(!open)} aria-expanded={open}>
        <h2>Students</h2><span className="muted" style={{ fontSize: 14 }}>{data.students.length ? `${data.students.length} · ${open ? 'hide' : 'show'}` : 'Add your class'}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}>
            <p className="muted" style={{ fontSize: 14 }}>Optional. Names let you tick who paid for an event; birthdays show up on time.</p>
            {data.students.length === 0 && (
              <div className="stack" style={{ marginBottom: 12 }}>
                <textarea className="input" rows={5} style={{ height: 'auto', padding: 12 }} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'Paste the list, one name per line'} />
                <button className="btn wide" disabled={!bulk.trim()} onClick={addMany}>Add students</button>
              </div>
            )}
            <div className="card">
              {data.students.map((s) => (
                <div key={s.id} className="between" style={{ padding: '6px 0' }}>
                  <span>{s.name}</span>
                  <span className="row">
                    <input className="input" type="date" aria-label={`Birthday of ${s.name}`} style={{ height: 36, width: 150, fontSize: 13 }}
                      value={s.birthday ? `2000-${s.birthday}` : ''} onChange={(e) => db.students.update(s.id, { birthday: e.target.value ? e.target.value.slice(5) : undefined })} />
                    <button className="link" aria-label={`Remove ${s.name}`} onClick={() => db.students.delete(s.id)}>✕</button>
                  </span>
                </div>
              ))}
              <div className="row" style={{ marginTop: 8 }}>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a student" style={{ flex: 1 }} />
                <input className="input" type="date" aria-label="Birthday" value={bday} onChange={(e) => setBday(e.target.value)} style={{ width: 150 }} />
                <button className="btn small" disabled={!name.trim()} onClick={async () => { await db.students.add({ id: uid(), name: name.trim(), birthday: bday ? bday.slice(5) : undefined }); setName(''); setBday('') }}>Add</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
