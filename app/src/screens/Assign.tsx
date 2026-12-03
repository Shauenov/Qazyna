import { motion, type PanInfo } from 'framer-motion'
import { useRef, useState, type CSSProperties } from 'react'
import { db, uid, type Envelope } from '../db'
import { allocate } from '../budget'
import { accountBalances, budgetSplit, envelopeBalances, fmt, planOf } from '../logic'
import { AmountPad, Sheet, useToast, type Data } from '../ui'

const COIN = 'coin'
type Move = { from: string; to: string }

/** Element id under a pointer, for drop targets marked with data-drop. */
function dropUnder(e: MouseEvent | TouchEvent | PointerEvent): string | null {
  const p = 'changedTouches' in e ? e.changedTouches[0] : (e as PointerEvent)
  if (!p) return null
  for (const el of document.elementsFromPoint(p.clientX, p.clientY)) {
    const id = (el as HTMLElement).closest?.('[data-drop]')?.getAttribute('data-drop')
    if (id) return id
  }
  return null
}

export default function Assign({ data }: { data: Data }) {
  const toast = useToast()
  const bal = envelopeBalances(data.txs)
  const acc = accountBalances(data.allAccounts, data.txs)
  const home = data.allAccounts.find((a) => a.id === data.prefs.budgetAccount)
  const { free, total, inEnvelopes } = budgetSplit(data.allAccounts, data.txs, data.prefs.budgetAccount, acc, bal)
  const others = data.accounts.filter((a) => a.id !== data.prefs.budgetAccount && acc.get(a.id))
  const [hover, setHover] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [move, setMove] = useState<Move | null>(null)
  const [plan, setPlan] = useState(false)
  // the browser also fires a click when a drag ends, sometimes before onDragEnd: ignore taps while a drag is on
  const dragActive = useRef(false)
  const groups: [string, Envelope[]][] = [
    ['Envelopes', data.envs.filter((e) => e.owner === 'me' && !e.goal)],
    ['Goals', data.envs.filter((e) => e.goal)],
    ['Class', data.envs.filter((e) => e.owner === 'class')],
  ]

  const dragProps = (from: string) => ({
    drag: true as const,
    dragSnapToOrigin: true,
    dragElastic: 0.9,
    whileDrag: { scale: 1.12, zIndex: 50 },
    onDragStart: () => { dragActive.current = true; setDragging(from); navigator.vibrate?.(8) },
    onDrag: (e: MouseEvent | TouchEvent | PointerEvent) => { const t = dropUnder(e); setHover(t && t !== from ? t : null) },
    onDragEnd: (e: MouseEvent | TouchEvent | PointerEvent, _: PanInfo) => {
      setTimeout(() => { dragActive.current = false }, 250)
      const to = dropUnder(e)
      setDragging(null); setHover(null)
      if (to && to !== from && !(from === COIN && to === COIN)) setMove({ from, to })
    },
  })

  return (
    <>
      <div className="between">
        <h1>Assign money</h1>
        <a className="link" href="#/">Done</a>
      </div>
      <p className="muted" style={{ fontSize: 14, margin: '6px 0 0' }}>
        Your envelopes live inside {home?.name ?? 'your budget account'}, like its sub-accounts. Drag the coin onto an envelope to move free money into it; drag an envelope's icon onto another, or back onto the coin. Or just tap an envelope.
      </p>

      <div className={`coin-zone${hover === COIN ? ' hot' : ''}`} data-drop={COIN}>
        <motion.div className={`coin${free <= 0 ? ' empty' : ''}`} {...(free > 0 ? dragProps(COIN) : {})} aria-label={`${fmt(free)} not in any envelope. Drag onto an envelope.`} role="button">
          <span className="coin-label">Free on {home?.name ?? 'account'}</span>
          <span className="coin-amount num">{fmt(free)}</span>
        </motion.div>
        <div className="coin-accounts">
          <span>{home?.emoji} {home?.name} total {fmt(total)}</span><span>✉️ in envelopes {fmt(inEnvelopes)}</span>
        </div>
        {others.length > 0 && <p className="dim" style={{ fontSize: 12, margin: 0, textAlign: 'center' }}>{others.map((a) => `${a.name} ${fmt(acc.get(a.id) ?? 0)}`).join(' · ')} stay separate. Transfer to {home?.name} to distribute them.</p>}
        {free > 0 && <button className="btn small ghost" onClick={() => setPlan(true)}>Fill by plan</button>}
        {free < 0 && <p className="dim" style={{ fontSize: 13, margin: 0 }}>Envelopes hold more than {home?.name} has. Drag money from an envelope onto the coin, or fix balances in Settings.</p>}
      </div>

      {groups.filter(([, list]) => list.length).map(([title, list]) => (
        <section key={title} className="section">
          <h2 style={{ marginBottom: 10 }}>{title}</h2>
          <div className="drop-grid">
            {list.map((e) => {
              const b = bal.get(e.id) ?? 0
              const p = planOf(e, data)
              return (
                <motion.button
                  key={e.id}
                  layout
                  data-drop={e.id}
                  className={`drop-tile${hover === e.id ? ' hot' : ''}${dragging === e.id ? ' lifting' : ''}`}
                  style={{ '--c': e.color } as CSSProperties}
                  onClick={() => !dragActive.current && free > 0 && setMove({ from: COIN, to: e.id })}
                  animate={{ scale: hover === e.id ? 1.06 : 1 }}
                  transition={{ type: 'spring', damping: 18, stiffness: 300 }}
                >
                  <motion.span className="drop-emoji" {...dragProps(e.id)} aria-label={`Drag ${e.name}`}>{e.emoji}</motion.span>
                  <span className="drop-name">{e.name}</span>
                  <span className={`drop-bal num${b < 0 ? ' neg' : ''}`}>{fmt(b)}</span>
                  {p > 0 && <span className="drop-bar" aria-hidden><i style={{ width: `${Math.min(100, Math.max(0, (b / p) * 100))}%` }} /></span>}
                  {p > 0 && <span className="drop-plan">{b >= p ? 'plan reached' : `${fmt(p - b)} to plan`}</span>}
                </motion.button>
              )
            })}
          </div>
        </section>
      ))}

      <Sheet open={!!move} onClose={() => setMove(null)} title={move ? title(move, data) : ''}>
        {move && <AmountForm key={`${move.from}>${move.to}`} data={data} move={move} free={free} bal={bal} done={(msg) => { setMove(null); if (msg) toast(msg) }} />}
      </Sheet>
      <Sheet open={plan} onClose={() => setPlan(false)} title="Fill by plan">
        {plan && <PlanFill data={data} free={free} bal={bal} done={(msg) => { setPlan(false); if (msg) toast(msg) }} />}
      </Sheet>
    </>
  )
}

const nameOf = (id: string, data: Data) => (id === COIN ? `Free on ${data.allAccounts.find((a) => a.id === data.prefs.budgetAccount)?.name ?? 'account'}` : data.envs.find((e) => e.id === id)?.name ?? '?')
const title = (m: Move, data: Data) => `${nameOf(m.from, data)} → ${nameOf(m.to, data)}`

function AmountForm({ data, move, free, bal, done }: { data: Data; move: Move; free: number; bal: Map<string, number>; done: (msg?: string) => void }) {
  const available = Math.max(0, move.from === COIN ? free : bal.get(move.from) ?? 0)
  const target = data.envs.find((e) => e.id === move.to)
  const need = target ? Math.max(0, planOf(target, data) - (bal.get(target.id) ?? 0)) : 0
  // suggest what the plan still needs; otherwise start at 0 so one stray tap can't move everything
  const [amount, setAmount] = useState(need > 0 ? Math.min(need, available) : 0)
  const busy = useRef(false)
  const quick = [
    ...(need > 0 && need < available ? [{ label: `To plan · ${fmt(need)}`, v: need }] : []),
    { label: `All · ${fmt(available)}`, v: available },
    ...[1000, 5000, 10000].filter((v) => v < available).map((v) => ({ label: fmt(v), v })),
  ]

  async function save() {
    if (busy.current || amount <= 0 || amount > available) return
    busy.current = true
    const base = { id: uid(), date: new Date().toISOString(), status: 'done' as const, source: 'manual' as const }
    if (move.from === COIN) await db.txs.add({ ...base, type: 'assign', amount, envelopeId: move.to, accountId: data.prefs.budgetAccount })
    else if (move.to === COIN) await db.txs.add({ ...base, type: 'assign', amount: -amount, envelopeId: move.from, accountId: data.prefs.budgetAccount })
    else await db.txs.add({ ...base, type: 'move', amount, envelopeId: move.from, toEnvelopeId: move.to })
    navigator.vibrate?.([10, 40, 10])
    done(`${fmt(amount)} → ${nameOf(move.to, data)}`)
  }

  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>Available in {nameOf(move.from, data)}: <span className="num">{fmt(available)}</span></p>
      <AmountPad value={amount} onChange={setAmount} />
      <div className="chips">{quick.map((q) => <button key={q.label} className="chip" aria-pressed={amount === q.v} onClick={() => setAmount(q.v)}>{q.label}</button>)}</div>
      {amount > available && <p style={{ color: 'var(--warn)', fontSize: 14, margin: 0 }}>Only {fmt(available)} is available.</p>}
      <button className="btn wide" disabled={amount <= 0 || amount > available} onClick={save}>{move.to === COIN ? 'Return' : move.from === COIN ? 'Assign' : 'Move'} {fmt(amount)}</button>
    </div>
  )
}

/** Hand out the unassigned money by the plan: fixed envelopes up to their amount, percents of the rest, remainder to Buffer. */
function PlanFill({ data, free, bal, done }: { data: Data; free: number; bal: Map<string, number>; done: (msg?: string) => void }) {
  const mine = data.envs.filter((e) => e.owner === 'me')
  const [alloc, setAlloc] = useState<Record<string, number>>(() => {
    const r = allocate(free, mine, new Map(mine.map((e) => [e.id, Math.max(0, bal.get(e.id) ?? 0)])))
    // savings bigger than the plan: Buffer gets only its own plan, the rest stays unassigned for you to place
    const buffer = mine.find((e) => e.id === 'buffer')
    if (buffer && (buffer.planType ?? 'fixed') === 'fixed') r.buffer = Math.min(r.buffer ?? 0, Math.max(0, buffer.plan - Math.max(0, bal.get('buffer') ?? 0)))
    return r
  })
  const used = Object.values(alloc).reduce((s, v) => s + (v || 0), 0)
  const rest = free - used
  return (
    <div className="stack">
      <p className="dim" style={{ margin: 0, fontSize: 13 }}>Fixed envelopes are topped up to their plan, counting what they already hold; percents split the rest. Whatever is left stays unassigned. Change any number.</p>
      {mine.map((e) => (
        <label key={e.id} className="between">
          <span className="row"><span aria-hidden>{e.emoji}</span><span>{e.name}</span></span>
          <input className="input num" inputMode="numeric" style={{ width: 120, textAlign: 'right', height: 42 }} value={alloc[e.id] || ''} placeholder="0"
            onChange={(ev) => setAlloc({ ...alloc, [e.id]: Number(ev.target.value.replace(/\D/g, '')) || 0 })} />
        </label>
      ))}
      <div className="between"><span style={{ color: rest < 0 ? 'var(--warn)' : undefined }}>{rest === 0 ? 'Every tenge has a job' : rest > 0 ? 'Left unassigned' : 'Over by'}</span><span className="num">{fmt(Math.abs(rest))}</span></div>
      <button className="btn wide" disabled={rest < 0 || used <= 0} onClick={async () => {
        const date = new Date().toISOString()
        await db.txs.bulkAdd(Object.entries(alloc).filter(([, v]) => v > 0).map(([envelopeId, amount]) => ({ id: uid(), date, type: 'assign' as const, amount, envelopeId, accountId: data.prefs.budgetAccount, status: 'done' as const, source: 'manual' as const })))
        done(`${fmt(used)} assigned`)
      }}>Assign {fmt(used)}</button>
    </div>
  )
}
