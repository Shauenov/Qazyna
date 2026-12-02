import { AnimatePresence, motion, useMotionValue, useTransform, type PanInfo } from 'framer-motion'
import { useEffect, useState } from 'react'
import { db, type ClassKind, type Tx } from '../db'
import { fmt, fmtDate, fmtTime, learnRule, suggestFor } from '../logic'
import { splitClass, useSheets } from '../sheets'
import { EnvelopeChips, KindChips, Sheet, useToast, type Data } from '../ui'

export default function Inbox({ data }: { data: Data }) {
  const toast = useToast()
  const { openDistribute } = useSheets()
  const items = data.txs.filter((t) => t.status === 'inbox').reverse()
  const [pick, setPick] = useState<{ tx: Tx; side: 'me' | 'class' | 'in' } | null>(null)
  const top = items[0]

  function onSwipe(tx: Tx, dir: 'left' | 'right') {
    if (tx.type === 'income') {
      if (tx.incomeKind === 'stipend') return openDistribute(tx.id)
      return setPick({ tx, side: 'in' })
    }
    setPick({ tx, side: dir === 'left' ? 'me' : 'class' })
  }

  return (
    <>
      <div className="between">
        <h1>Inbox</h1>
        <span className="muted num" style={{ fontSize: 14 }}>{items.length || ''}</span>
      </div>
      <p className="muted" style={{ margin: '6px 0 0', fontSize: 14 }}>
        {items.length ? 'Swipe left if it was yours, right if it was for the class.' : ''}
      </p>

      {top ? (
        <>
          <div className="deck">
            <AnimatePresence>
              {items.slice(0, 3).reverse().map((t, i, arr) => (
                <SwipeCard key={t.id} tx={t} depth={arr.length - 1 - i} onSwipe={(d) => onSwipe(t, d)} accounts={data.accounts} />
              ))}
            </AnimatePresence>
          </div>
          <div className="deck-actions">
            {top.type === 'income'
              ? <button className="btn wide" style={{ gridColumn: 'span 2' }} onClick={() => onSwipe(top, 'left')}>Sort incoming money</button>
              : <>
                <button className="btn ghost" onClick={() => onSwipe(top, 'left')}>← Mine</button>
                <button className="btn ghost" onClick={() => onSwipe(top, 'right')}>Class →</button>
              </>}
          </div>
        </>
      ) : (
        <div className="card section" style={{ textAlign: 'center', padding: '36px 18px' }}>
          <div style={{ fontSize: 44 }} aria-hidden>🌙</div>
          <h2 style={{ marginTop: 10 }}>All sorted</h2>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 14 }}>New Kaspi and BCC payments land here automatically once notification forwarding is set up in More.</p>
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
        <button className="btn ghost wide" onClick={() => finish({ allocations: splitClass(tx.amount, data.envs.filter((e) => e.owner === 'class')), incomeKind: 'class' }, undefined, 'Class fund split 50/50')}>Class fund (50/50)</button>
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
