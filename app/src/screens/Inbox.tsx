import { AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from 'framer-motion'
import { useEffect, useState } from 'react'
import { db, setSetting, type ClassKind, type Tx } from '../db'
import { fmt, fmtDate, fmtTime, learnRule, normMerchant, suggestFor } from '../logic'
import { splitClass, useSheets } from '../sheets'
import { EnvelopeChips, KindChips, Sheet, useToast, type Data } from '../ui'

/** Inbox income + expense of the same amount within a week: money that only passed through. */
function findPairs(items: Tx[], dismissed: string[]) {
  const used = new Set<string>()
  const pairs: [Tx, Tx][] = []
  const ins = items.filter((t) => t.type === 'income' && t.incomeKind !== 'stipend').sort((a, b) => a.date.localeCompare(b.date))
  for (const i of ins) {
    const o = items.find((t) => t.type === 'expense' && !used.has(t.id) && t.amount === i.amount
      && new Date(t.date).getTime() - new Date(i.date).getTime() > -86_400_000
      && new Date(t.date).getTime() - new Date(i.date).getTime() < 7 * 86_400_000)
    if (o && !dismissed.includes(`${i.id}:${o.id}`)) { used.add(o.id); pairs.push([i, o]) }
  }
  return pairs
}

export default function Inbox({ data }: { data: Data }) {
  const toast = useToast()
  const { openDistribute } = useSheets()
  const items = data.txs.filter((t) => t.status === 'inbox').reverse()
  const [pick, setPick] = useState<{ tx: Tx; side: 'me' | 'class' | 'in' } | null>(null)
  const [mode, setMode] = useState<'cards' | 'list'>(items.length > 15 ? 'list' : 'cards')
  const dismissed = (data.settings.pairsDismissed as string[] | undefined) ?? []
  const pairs = findPairs(items, dismissed)
  const top = items[0]

  function onSwipe(tx: Tx, dir: 'left' | 'right') {
    if (tx.type === 'income') {
      if (tx.incomeKind === 'stipend') return openDistribute(tx.id)
      return setPick({ tx, side: 'in' })
    }
    setPick({ tx, side: dir === 'left' ? 'me' : 'class' })
  }
  async function passThrough(...txs: Tx[]) {
    await db.transaction('rw', db.txs, async () => { for (const t of txs) await db.txs.update(t.id, { status: 'done', passthrough: true }) })
    toast(txs.length === 2 ? 'Both marked as passed through' : 'Marked as passed through')
  }

  return (
    <>
      <div className="between">
        <h1>Inbox</h1>
        {items.length > 0 && (
          <div className="seg small-seg" role="tablist" aria-label="View">
            <button aria-pressed={mode === 'cards'} onClick={() => setMode('cards')}>Cards</button>
            <button aria-pressed={mode === 'list'} onClick={() => setMode('list')}>By place</button>
          </div>
        )}
      </div>
      <p className="muted" style={{ margin: '6px 0 0', fontSize: 14 }}>
        {items.length ? `${items.length} to sort. ${mode === 'cards' ? 'Swipe left if it was yours, right if it was for the class.' : 'Sort a whole place at once. The app remembers it next time.'}` : ''}
      </p>

      <AnimatePresence>
        {pairs.slice(0, 1).map(([i, o]) => (
          <motion.div key={i.id + o.id} className="card pair-card" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, marginTop: 0 }}>
            <div className="muted" style={{ fontSize: 13, fontWeight: 700 }}>Looks like money that only passed through{pairs.length > 1 ? ` · ${pairs.length} pairs` : ''}</div>
            <div className="pair-flow">
              <span><b className="num in">+{fmt(i.amount)}</b><small>{i.merchant || 'Incoming'} · {fmtDate(i.date)}</small></span>
              <span aria-hidden>→</span>
              <span><b className="num">−{fmt(o.amount)}</b><small>{o.merchant || 'Outgoing'} · {fmtDate(o.date)}</small></span>
            </div>
            <div className="deck-actions" style={{ marginTop: 10 }}>
              <button className="btn small ghost" onClick={() => setSetting('pairsDismissed', [...dismissed, `${i.id}:${o.id}`])}>Not this time</button>
              <button className="btn small" onClick={() => passThrough(i, o)}>Not my budget</button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>

      {top && mode === 'list' && <PlaceList data={data} items={items} onOne={(t) => onSwipe(t, 'left')} />}
      {top && mode === 'cards' ? (
        <>
          <div className="deck">
            <AnimatePresence>
              {items.slice(0, 3).reverse().map((t, i, arr) => (
                <SwipeCard key={t.id} tx={t} depth={arr.length - 1 - i} onSwipe={(d) => onSwipe(t, d)} accounts={data.accounts} />
              ))}
            </AnimatePresence>
          </div>
          {top.type === 'income'
            ? <div className="deck-actions"><button className="btn ghost" onClick={() => passThrough(top)}>Passed through</button><button className="btn" onClick={() => onSwipe(top, 'left')}>Sort incoming</button></div>
            : <div className="deck-actions three">
              <button className="btn ghost" onClick={() => onSwipe(top, 'left')}>← Mine</button>
              <button className="btn ghost" onClick={() => passThrough(top)} title="Money that wasn't from your budget">Not budget</button>
              <button className="btn ghost" onClick={() => onSwipe(top, 'right')}>Class →</button>
            </div>}
        </>
      ) : !top && (
        <div className="card section" style={{ textAlign: 'center', padding: '36px 18px' }}>
          <div style={{ fontSize: 44 }} aria-hidden>🌙</div>
          <h2 style={{ marginTop: 10 }}>All sorted</h2>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 14 }}>New Kaspi payments land here from notifications and statement imports.</p>
        </div>
      )}

      <Sheet open={!!pick} onClose={() => setPick(null)} title={pick?.side === 'class' ? 'For the class' : pick?.side === 'in' ? 'Incoming money' : 'Mine'}>
        {pick && <SortForm data={data} tx={pick.tx} side={pick.side} done={(msg) => { setPick(null); if (msg) toast(msg) }} />}
      </Sheet>
    </>
  )
}

function SwipeCard({ tx, depth, onSwipe, accounts }: { tx: Tx; depth: number; onSwipe: (d: 'left' | 'right') => void; accounts: Data['accounts'] }) {
  const x = useMotionValue(0)
  const rotate = useTransform(x, [-200, 200], [-12, 12])
  const meOpacity = useTransform(x, [-120, -30], [1, 0])
  const clsOpacity = useTransform(x, [30, 120], [0, 1])
  const acc = accounts.find((a) => a.id === tx.accountId)
  const isIn = tx.type === 'income'

  function end(_: unknown, info: PanInfo) {
    if (info.offset.x < -110 || info.velocity.x < -500) onSwipe('left')
    else if (info.offset.x > 110 || info.velocity.x > 500) onSwipe('right')
  }

  return (
    <motion.div
      className="swipe-card"
      style={{ x: depth === 0 ? x : 0, rotate: depth === 0 ? rotate : 0, zIndex: 10 - depth }}
      initial={{ scale: 0.9, y: 30, opacity: 0 }}
      animate={{ scale: 1 - depth * 0.05, y: depth * 14, opacity: depth > 1 ? 0.5 : 1 }}
      exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.2 } }}
      drag={depth === 0 ? 'x' : false}
      dragSnapToOrigin
      onDragEnd={end}
    >
      {depth === 0 && !isIn && (
        <>
          <motion.div className="stamp me" style={{ opacity: meOpacity }}>MINE</motion.div>
          <motion.div className="stamp cls" style={{ opacity: clsOpacity }}>CLASS</motion.div>
        </>
      )}
      <div className="dim" style={{ fontSize: 14, fontWeight: 700 }}>{acc?.emoji} {acc?.name} · {fmtDate(tx.date)}, {fmtTime(tx.date)}</div>
      <div>
        <div className="merchant">{tx.merchant || (isIn ? 'Incoming transfer' : 'Payment')}</div>
        <div className="big" style={{ color: isIn ? 'var(--good)' : undefined }}>{isIn ? '+' : '−'}{fmt(tx.amount)}</div>
      </div>
      <div className="hint">{isIn ? <span>Tap below to sort</span> : <><span>← Mine</span><span>Class →</span></>}</div>
    </motion.div>
  )
}

function SortForm({ data, tx, side, done }: { data: Data; tx: Tx; side: 'me' | 'class' | 'in'; done: (msg?: string) => void }) {
  const { openDistribute } = useSheets()
  const mine = data.envs.filter((e) => e.owner === 'me')
  const [envelopeId, setEnvelopeId] = useState<string>()
  const [classKind, setClassKind] = useState<ClassKind>()
  const [family, setFamily] = useState(false)
  const [merchant, setMerchant] = useState(tx.merchant ?? '')

  useEffect(() => {
    suggestFor(tx.merchant).then((r) => {
      if (r?.owner === 'me' && r.envelopeId) setEnvelopeId(r.envelopeId)
      if (r?.owner === 'class' && r.classKind) setClassKind(r.classKind)
    })
  }, [tx.merchant])

  async function finish(patch: Partial<Tx>, rule?: () => Promise<void>, msg?: string) {
    await db.txs.update(tx.id, { ...patch, merchant: merchant.trim() || tx.merchant, status: 'done' })
    await rule?.()
    done(msg)
  }

  if (side === 'in') {
    const bcc = data.accounts.find((a) => a.id === 'bcc')
    return (
      <div className="stack">
        <input className="input" value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="From whom?" />
        <button className="btn ghost wide" onClick={() => finish({ allocations: [{ envelopeId: 'buffer', amount: tx.amount }], incomeKind: 'buffer' }, undefined, 'Added to Buffer')}>Income → Buffer</button>
        <button className="btn ghost wide" onClick={() => finish({ passthrough: true }, undefined, 'Marked as passed through')}>Not my budget — I'll pass it on</button>
        {data.incomes.filter((src) => src.target === 'me').map((src) => (
          <button key={src.id} className="btn ghost wide" onClick={async () => { await db.txs.update(tx.id, { incomeKind: 'stipend', sourceId: src.id, merchant: merchant.trim() || tx.merchant }); done(); openDistribute(tx.id) }}>{src.emoji} It's my {src.name.toLowerCase()} → distribute</button>
        ))}
        {data.incomes.filter((src) => src.target === 'class').map((src) => (
          <button key={src.id} className="btn ghost wide" onClick={() => finish({ allocations: splitClass(tx.amount, data.envs.filter((e) => e.owner === 'class')), incomeKind: 'class', sourceId: src.id }, undefined, `${src.name} split`)}>{src.emoji} {src.name} (split by shares)</button>
        ))}
        {data.events.filter((e) => e.status === 'planned').map((ev) => (
          <button key={ev.id} className="btn ghost wide" onClick={() => finish({ allocations: [{ envelopeId: 'class-spend', amount: tx.amount }], incomeKind: 'class', eventId: ev.id }, undefined, `Linked to ${ev.name}`)}>{ev.emoji} Student paid for {ev.name}</button>
        ))}
        <button className="btn ghost wide" onClick={() => finish({ allocations: [{ envelopeId: 'class-spend', amount: tx.amount }], incomeKind: 'class' }, undefined, 'Added to Class: Spend')}>Student contribution → Class: Spend</button>
        {bcc && tx.accountId !== 'bcc' && (
          <button className="btn ghost wide" onClick={() => finish({ type: 'transfer', accountId: 'bcc', toAccountId: tx.accountId, allocations: undefined }, undefined, 'Recorded as transfer from BCC')}>Transfer from my BCC</button>
        )}
        <div className="field"><span>Refund — back into envelope</span>
          <EnvelopeChips envs={mine} value={envelopeId} onChange={(id) => finish({ allocations: [{ envelopeId: id, amount: tx.amount }], incomeKind: 'refund' }, undefined, 'Refund recorded')} />
        </div>
      </div>
    )
  }

  if (side === 'class') {
    return (
      <div className="stack">
        <input className="input" value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="What was it?" />
        <KindChips value={classKind} onChange={setClassKind} />
        <button className="btn wide" disabled={!classKind} onClick={() => finish({ envelopeId: 'class-spend', classKind }, () => learnRule(merchant || tx.merchant, 'class', undefined, classKind), 'Sorted to Class: Spend')}>Take from Class: Spend</button>
      </div>
    )
  }

  return (
    <div className="stack">
      <input className="input" value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="Where?" />
      <EnvelopeChips envs={mine} value={envelopeId} onChange={setEnvelopeId} />
      <label className="toggle"><span>Money for family</span><input type="checkbox" checked={family} onChange={(e) => setFamily(e.target.checked)} /></label>
      <button className="btn wide" disabled={!envelopeId} onClick={() => finish({ envelopeId, family: family || undefined }, () => learnRule(merchant || tx.merchant, 'me', envelopeId), `Sorted to ${mine.find((e) => e.id === envelopeId)?.name}`)}>Sort</button>
    </div>
  )
}

/* ---------- bulk: sort a whole place at once ---------- */

const dateRange = (txs: Tx[]) => {
  const ds = txs.map((t) => t.date).sort()
  const a = fmtDate(ds[0]), b = fmtDate(ds[ds.length - 1])
  return a === b ? a : `${a} – ${b}`
}

interface Group { key: string; name: string; txs: Tx[]; total: number; dir: 'in' | 'out' }

function PlaceList({ data, items, onOne }: { data: Data; items: Tx[]; onOne: (t: Tx) => void }) {
  const toast = useToast()
  const [open, setOpen] = useState<Group | null>(null)
  const map = new Map<string, Group>()
  for (const t of items) {
    const dir = t.type === 'income' ? 'in' : 'out'
    const key = `${dir}:${normMerchant(t.merchant) || t.id}`
    const g = map.get(key) ?? { key, name: t.merchant || (dir === 'in' ? 'Incoming' : 'Payment'), txs: [], total: 0, dir }
    g.txs.push(t); g.total += t.amount
    map.set(key, g)
  }
  const groups = [...map.values()].sort((a, b) => b.txs.length - a.txs.length || b.total - a.total)
  return (
    <>
      <motion.div className="place-list" layout>
        <AnimatePresence initial={false}>
          {groups.map((g) => (
            <motion.button key={g.key} layout className="place" onClick={() => (g.txs.length === 1 && g.dir === 'in' ? onOne(g.txs[0]) : setOpen(g))}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, x: -40, transition: { duration: 0.2 } }}>
              <span className="place-count num">{g.txs.length}×</span>
              <span className="place-name">{g.name}<small>{dateRange(g.txs)}</small></span>
              <span className={`num${g.dir === 'in' ? ' in' : ''}`}>{g.dir === 'in' ? '+' : '−'}{fmt(g.total)}</span>
            </motion.button>
          ))}
        </AnimatePresence>
      </motion.div>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open ? `${open.name} · ${open.txs.length}×` : ''}>
        {open && <GroupForm data={data} group={open} done={(msg) => { setOpen(null); if (msg) toast(msg) }} />}
      </Sheet>
    </>
  )
}

function GroupForm({ data, group, done }: { data: Data; group: Group; done: (msg?: string) => void }) {
  const [owner, setOwner] = useState<'me' | 'class'>('me')
  const [envelopeId, setEnvelopeId] = useState<string>()
  const [classKind, setClassKind] = useState<ClassKind>('other')
  const mine = data.envs.filter((e) => e.owner === 'me' && !e.goal)
  useEffect(() => { suggestFor(group.name).then((r) => { if (r) { setOwner(r.owner); if (r.envelopeId) setEnvelopeId(r.envelopeId); if (r.classKind) setClassKind(r.classKind) } }) }, [group.name])

  async function apply(patch: Partial<Tx>, msg: string, learn?: () => Promise<void>) {
    await db.transaction('rw', db.txs, async () => { for (const t of group.txs) await db.txs.update(t.id, { ...patch, status: 'done' }) })
    await learn?.()
    done(msg)
  }
  const learnAll = (o: 'me' | 'class') => async () => {
    await learnRule(group.name, o, o === 'me' ? envelopeId : undefined, o === 'class' ? classKind : undefined)
    const key = normMerchant(group.name)
    if (key) await db.rules.update(key, { hits: Math.max(3, group.txs.length) }) // seen enough times: auto-sort from now on
  }

  if (group.dir === 'in') return (
    <div className="stack">
      <p className="muted" style={{ margin: 0 }}>{fmt(group.total)} came in from {group.name}.</p>
      <button className="btn ghost wide" onClick={() => apply({ allocations: undefined, passthrough: true }, 'Marked as passed through')}>Not my budget — passed on</button>
      <EnvelopeChips envs={mine} value={envelopeId} onChange={setEnvelopeId} />
      <button className="btn wide" disabled={!envelopeId} onClick={async () => {
        await db.transaction('rw', db.txs, async () => { for (const t of group.txs) await db.txs.update(t.id, { status: 'done', incomeKind: 'buffer', allocations: [{ envelopeId: envelopeId!, amount: t.amount }] }) })
        done('Added to envelope')
      }}>Add to envelope</button>
    </div>
  )

  return (
    <div className="stack">
      <div className="seg three-seg">
        <button aria-pressed={owner === 'me'} onClick={() => setOwner('me')}>Mine</button>
        <button aria-pressed={owner === 'class'} onClick={() => setOwner('class')}>Class</button>
      </div>
      {owner === 'me' ? <EnvelopeChips envs={mine} value={envelopeId} onChange={setEnvelopeId} /> : <KindChips value={classKind} onChange={setClassKind} />}
      <button className="btn wide" disabled={owner === 'me' && !envelopeId} onClick={() => owner === 'me'
        ? apply({ envelopeId }, `${group.txs.length} sorted to ${mine.find((e) => e.id === envelopeId)?.name}`, learnAll('me'))
        : apply({ envelopeId: 'class-spend', classKind }, `${group.txs.length} sorted to Class`, learnAll('class'))}>
        Sort all {group.txs.length} · {fmt(group.total)}
      </button>
      <button className="btn ghost wide" onClick={() => apply({ passthrough: true }, 'Marked as passed through')}>Not my budget</button>
      <p className="dim" style={{ fontSize: 13, margin: 0 }}>Future payments to {group.name} will be sorted the same way automatically.</p>
    </div>
  )
}
