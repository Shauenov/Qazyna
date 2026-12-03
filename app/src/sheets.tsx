import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { db, uid, setSetting, type ClassKind, type Tx, type Envelope } from './db'
import { allocate } from './budget'
import { envelopeBalances, fmt, learnRule, mainIncome, periodOf, planLabel, planOf, spentInPeriod, suggestFor } from './logic'
import { AccountSeg, AmountPad, EnvelopeChips, KindChips, Sheet, TxRow, useToast, type Data } from './ui'

export type AddMode = 'expense' | 'income' | 'move' | 'transfer'
export interface AddOpts { mode?: AddMode; fromEnvelope?: string; toEnvelope?: string; owner?: 'me' | 'class'; eventId?: string; merchant?: string; amount?: number; sourceId?: string }

interface SheetsApi {
  openAdd: (o?: AddOpts) => void
  openDistribute: (txId: string) => void
  openEnvelope: (id: string) => void
  openTx: (id: string) => void
}
const Ctx = createContext<SheetsApi>(null!)
export const useSheets = () => useContext(Ctx)

export function SheetsHost({ data, children }: { data: Data; children: React.ReactNode }) {
  const [add, setAdd] = useState<AddOpts | null>(null)
  const [dist, setDist] = useState<string | null>(null)
  const [env, setEnv] = useState<string | null>(null)
  const [tx, setTx] = useState<string | null>(null)
  const api = useMemo<SheetsApi>(() => ({
    openAdd: (o) => setAdd(o ?? {}),
    openDistribute: setDist,
    openEnvelope: setEnv,
    openTx: setTx,
  }), [])
  return (
    <Ctx.Provider value={api}>
      {children}
      <Sheet open={!!add} onClose={() => setAdd(null)}>
        {add && <AddForm data={data} opts={add} done={(distId) => { setAdd(null); if (distId) setDist(distId) }} />}
      </Sheet>
      <Sheet open={!!dist} onClose={() => setDist(null)} title="Distribute income">
        {dist && <DistributeForm data={data} txId={dist} done={() => setDist(null)} />}
      </Sheet>
      <Sheet open={!!env} onClose={() => setEnv(null)}>
        {env && <EnvelopeView data={data} id={env} onMove={() => { setEnv(null); setAdd({ mode: 'move', fromEnvelope: env }) }} onTx={(id) => { setEnv(null); setTx(id) }} />}
      </Sheet>
      <Sheet open={!!tx} onClose={() => setTx(null)}>
        {tx && <TxView data={data} id={tx} done={() => setTx(null)} onDistribute={(id) => { setTx(null); setDist(id) }} />}
      </Sheet>
    </Ctx.Provider>
  )
}

/* ---------- add ---------- */

function AddForm({ data, opts, done }: { data: Data; opts: AddOpts; done: (distributeTxId?: string) => void }) {
  const toast = useToast()
  const [mode, setMode] = useState<AddMode>(opts.mode ?? 'expense')
  const [amount, setAmount] = useState(opts.amount ?? 0)
  const [owner, setOwner] = useState<'me' | 'class'>(opts.owner ?? 'me')
  const [envelopeId, setEnvelopeId] = useState<string | undefined>(opts.fromEnvelope)
  const [toEnvelopeId, setToEnvelopeId] = useState<string | undefined>(opts.toEnvelope)
  const [classKind, setClassKind] = useState<ClassKind>('activities')
  const [accountId, setAccountId] = useState('kaspi')
  const [toAccountId, setToAccountId] = useState('kaspi')
  // income: one of the user's income sources, or 'other'
  const [sourceId, setSourceId] = useState<string>(opts.sourceId ?? mainIncome(data)?.id ?? 'other')
  const source = data.incomes.find((x) => x.id === sourceId)
  const [merchant, setMerchant] = useState(opts.merchant ?? '')
  const [family, setFamily] = useState(false)
  const [borrowed, setBorrowed] = useState(true)

  const mine = data.envs.filter((e) => e.owner === 'me' && !e.goal)
  const cls = data.envs.filter((e) => e.owner === 'class')

  // amount filled in from the chosen income source; replaced when the source changes, unless the user typed their own
  const [autoAmount, setAutoAmount] = useState<number | null>(opts.amount ?? null)
  useEffect(() => {
    if (mode === 'income') {
      setAccountId(source?.accountId ?? 'bcc')
      if (!amount || amount === autoAmount) { const next = source?.amount ?? 0; setAmount(next); setAutoAmount(next) }
    }
    if (mode === 'transfer') { setAccountId('bcc'); setToAccountId('kaspi') }
  }, [mode, sourceId]) // eslint-disable-line react-hooks/exhaustive-deps

  // suggest envelope from learned merchant rules
  useEffect(() => {
    if (mode !== 'expense' || !merchant) return
    const t = setTimeout(async () => {
      const r = await suggestFor(merchant)
      if (r) { setOwner(r.owner); if (r.envelopeId) setEnvelopeId(r.envelopeId); if (r.classKind) setClassKind(r.classKind) }
    }, 250)
    return () => clearTimeout(t)
  }, [merchant, mode])

  const valid = amount > 0 && (
    mode === 'expense' ? (owner === 'class' || !!envelopeId)
    : mode === 'move' ? !!envelopeId && !!toEnvelopeId && envelopeId !== toEnvelopeId
    : mode === 'transfer' ? accountId !== toAccountId
    : true)

  async function save() {
    const base = { id: uid(), date: new Date().toISOString(), amount, status: 'done' as const, source: 'manual' as const }
    if (mode === 'expense') {
      const t: Tx = { ...base, type: 'expense', accountId, merchant: merchant.trim() || undefined }
      if (owner === 'class') { t.envelopeId = 'class-spend'; t.classKind = classKind; t.eventId = opts.eventId }
      else { t.envelopeId = envelopeId; t.family = family || undefined }
      await db.txs.add(t)
      await learnRule(t.merchant, owner, owner === 'me' ? envelopeId : undefined, owner === 'class' ? classKind : undefined)
      toast(`Added ${fmt(amount)}`)
      return done()
    }
    if (mode === 'move') {
      await db.txs.add({ ...base, type: 'move', envelopeId, toEnvelopeId, borrowed: borrowed || undefined })
      toast(borrowed ? 'Moved, marked as borrowed' : 'Moved')
      return done()
    }
    if (mode === 'transfer') {
      await db.txs.add({ ...base, type: 'transfer', accountId, toAccountId })
      toast('Transfer recorded')
      return done()
    }
    // income
    if (source?.target === 'class') {
      const allocations = splitClass(amount, cls)
      await db.txs.add({ ...base, type: 'income', incomeKind: 'class', sourceId, accountId, allocations, merchant: merchant.trim() || source.name })
      toast(`Split into ${cls.map((e) => e.name).join(' and ')}`)
      return done()
    }
    if (source) {
      await db.txs.add({ ...base, status: 'inbox', type: 'income', incomeKind: 'stipend', sourceId, accountId, merchant: merchant.trim() || source.name })
      return done(base.id)
    }
    await db.txs.add({ ...base, type: 'income', incomeKind: 'buffer', accountId, allocations: [{ envelopeId: envelopeId ?? 'buffer', amount }], merchant: merchant.trim() || undefined })
    toast(`Added to ${data.envs.find((e) => e.id === (envelopeId ?? 'buffer'))?.name}`)
    done()
  }

  return (
    <div className="stack">
      <div className="seg" role="tablist">
        {(['expense', 'income', 'move', 'transfer'] as AddMode[]).map((m) => (
          <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{{ expense: 'Expense', income: 'Income', move: 'Move', transfer: 'Transfer' }[m]}</button>
        ))}
      </div>
      <AmountPad value={amount} onChange={setAmount} />

      {mode === 'expense' && (
        <>
          <input className="input" placeholder="Where? (Magnum, Yandex Go…)" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
          <div className="seg">
            <button aria-pressed={owner === 'me'} onClick={() => setOwner('me')}>Mine</button>
            <button aria-pressed={owner === 'class'} onClick={() => setOwner('class')}>Class</button>
          </div>
          {owner === 'me' ? (
            <>
              <EnvelopeChips envs={mine} value={envelopeId} onChange={setEnvelopeId} />
              <label className="toggle"><span>Money for family</span><input type="checkbox" checked={family} onChange={(e) => setFamily(e.target.checked)} /></label>
            </>
          ) : <KindChips value={classKind} onChange={setClassKind} />}
          <div className="field"><span>Paid from</span><AccountSeg accounts={data.accounts} value={accountId} onChange={setAccountId} /></div>
        </>
      )}

      {mode === 'income' && (
        <>
          <div className="chips">
            {data.incomes.map((x) => (
              <button key={x.id} className="chip" aria-pressed={sourceId === x.id} onClick={() => setSourceId(x.id)}><span aria-hidden>{x.emoji}</span>{x.name}</button>
            ))}
            <button className="chip" aria-pressed={sourceId === 'other'} onClick={() => setSourceId('other')}><span aria-hidden>➕</span>Other</button>
          </div>
          {source?.target === 'me' && <p className="muted" style={{ margin: 0, fontSize: 14 }}>Next you'll split it into envelopes.{source.main ? ' This is your main income, so it starts a new period.' : ' It tops up the current period.'}</p>}
          {source?.target === 'class' && <p className="muted" style={{ margin: 0, fontSize: 14 }}>Split between {cls.map((e) => `${e.name} (${e.plan}%)`).join(' and ')}.</p>}
          {!source && (
            <>
              <input className="input" placeholder="From whom? (Mom, refund…)" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
              <EnvelopeChips envs={mine} value={envelopeId ?? 'buffer'} onChange={setEnvelopeId} />
            </>
          )}
          <div className="field"><span>Arrived to</span><AccountSeg accounts={data.accounts} value={accountId} onChange={setAccountId} /></div>
        </>
      )}

      {mode === 'move' && (
        <>
          <div className="field"><span>From</span><EnvelopeChips envs={data.envs} value={envelopeId} onChange={setEnvelopeId} /></div>
          <div className="field"><span>To</span><EnvelopeChips envs={data.envs.filter((e) => e.id !== envelopeId)} value={toEnvelopeId} onChange={setToEnvelopeId} /></div>
          <label className="toggle"><span>Borrowed — remind me to pay it back</span><input type="checkbox" checked={borrowed} onChange={(e) => setBorrowed(e.target.checked)} /></label>
        </>
      )}

      {mode === 'transfer' && (
        <>
          <div className="field"><span>From</span><AccountSeg accounts={data.accounts} value={accountId} onChange={setAccountId} /></div>
          <div className="field"><span>To</span><AccountSeg accounts={data.accounts} value={toAccountId} onChange={setToAccountId} /></div>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>Moving money between banks doesn't change any envelope.</p>
        </>
      )}

      <button className="btn wide" disabled={!valid} onClick={save}>
        {mode === 'income' && source?.target === 'me' ? 'Next: distribute' : { expense: 'Add expense', income: 'Add income', move: 'Move money', transfer: 'Record transfer' }[mode]}
      </button>
    </div>
  )
}

export function splitClass(amount: number, cls: Envelope[]) {
  const total = cls.reduce((s, e) => s + e.plan, 0) || 1
  let left = amount
  return cls.map((e, i) => {
    const a = i === cls.length - 1 ? left : Math.round((amount * e.plan) / total)
    left -= a
    return { envelopeId: e.id, amount: a }
  })
}

/* ---------- distribute ---------- */

function DistributeForm({ data, txId, done }: { data: Data; txId: string; done: () => void }) {
  const toast = useToast()
  const tx = data.txs.find((t) => t.id === txId)
  const mine = data.envs.filter((e) => e.owner === 'me')
  const bal = envelopeBalances(data.txs)
  const source = data.allIncomes.find((x) => x.id === tx?.sourceId)
  // the newest main income starts a new period; any other income (or an older main one) tops up the current period
  const periodStart = data.settings.periodStart as string | undefined
  const isMain = (source ? source.main : true) && (!periodStart || !tx || tx.date > periodStart)
  const already = new Map<string, number>()
  if (!isMain && periodStart) for (const t of data.txs) if (t.type === 'income' && t.status === 'done' && t.id !== txId && t.date >= periodStart) t.allocations?.forEach((a) => already.set(a.envelopeId, (already.get(a.envelopeId) ?? 0) + a.amount))
  const [alloc, setAlloc] = useState<Record<string, number>>(() => allocate(tx?.amount ?? 0, mine, already))
  const target = data.envs.find((e) => e.id === data.prefs.leftoverTo)
  const sweepable = !isMain || !target ? [] : mine.filter((e) => e.leftover === 'ask' && e.id !== target.id && (bal.get(e.id) ?? 0) > 0)
  const [sweep, setSweep] = useState<Record<string, boolean>>(() => Object.fromEntries(sweepable.map((e) => [e.id, true])))
  const owed = data.txs.filter((t) => t.type === 'move' && t.borrowed && !t.repaidById && t.status === 'done')
  const [repay, setRepay] = useState<Record<string, boolean>>(() => Object.fromEntries(owed.map((t) => [t.id, true])))

  if (!tx) return <p className="muted">This income no longer exists.</p>
  const used = Object.values(alloc).reduce((s, v) => s + (v || 0), 0)
  const rest = tx.amount - used

  async function save() {
    const now = new Date().toISOString()
    await db.transaction('rw', db.txs, db.settings, async () => {
      for (const e of sweepable) if (sweep[e.id]) {
        await db.txs.add({ id: uid(), date: now, type: 'move', amount: bal.get(e.id)!, status: 'done', source: 'manual', envelopeId: e.id, toEnvelopeId: target!.id, note: 'Leftover from last period' })
      }
      await db.txs.update(tx!.id, { status: 'done', allocations: Object.entries(alloc).filter(([, v]) => v > 0).map(([envelopeId, amount]) => ({ envelopeId, amount })) })
      for (const t of owed) if (repay[t.id]) {
        const id = uid()
        await db.txs.add({ id, date: now, type: 'move', amount: t.amount, status: 'done', source: 'manual', envelopeId: t.toEnvelopeId, toEnvelopeId: t.envelopeId, note: 'Paid back' })
        await db.txs.update(t.id, { repaidById: id })
      }
      if (isMain) await setSetting('periodStart', tx!.date)
    })
    toast(isMain ? 'Distributed. New period started' : 'Distributed')
    done()
  }

  return (
    <div className="stack">
      <div className="between"><span className="muted">{source ? `${source.emoji} ${source.name}` : 'Income'}</span><span className="num">{fmt(tx.amount)}</span></div>
      {!isMain && <p className="dim" style={{ margin: 0, fontSize: 13 }}>Fixed amounts already filled this period are skipped; the rest goes by your percentages.</p>}
      {mine.map((e) => (
        <label key={e.id} className="between" style={{ '--c': e.color } as CSSProperties}>
          <span className="row"><span aria-hidden>{e.emoji}</span><span>{e.name}</span>{e.id !== 'buffer' && <span className="dim" style={{ fontSize: 13 }}>{planLabel(e)}</span>}</span>
          <input className="input num" inputMode="numeric" style={{ width: 120, textAlign: 'right', height: 42 }} value={alloc[e.id] || ''} placeholder="0"
            onChange={(ev) => setAlloc({ ...alloc, [e.id]: Number(ev.target.value.replace(/\D/g, '')) || 0 })} />
        </label>
      ))}
      <div className="between">
        <span className={rest === 0 ? 'muted' : ''} style={{ color: rest < 0 ? 'var(--warn)' : undefined }}>{rest === 0 ? 'Every tenge has a job' : rest > 0 ? 'Not distributed yet' : 'Over by'}</span>
        <span className="num">{fmt(Math.abs(rest))}</span>
      </div>
      {rest > 0 && <button className="btn ghost small" onClick={() => setAlloc({ ...alloc, buffer: (alloc.buffer || 0) + rest })}>Put the rest in Buffer</button>}

      {sweepable.length > 0 && (
        <div className="card">
          <h3>Left from last period</h3>
          {sweepable.map((e) => (
            <label key={e.id} className="toggle"><span>{e.emoji} {e.name}: {fmt(bal.get(e.id)!)} → {target?.name}</span><input type="checkbox" checked={!!sweep[e.id]} onChange={(ev) => setSweep({ ...sweep, [e.id]: ev.target.checked })} /></label>
          ))}
          <p className="dim" style={{ margin: 0, fontSize: 13 }}>Untick to keep it in the envelope.</p>
        </div>
      )}
      {owed.length > 0 && (
        <div className="card">
          <h3>Pay back what you borrowed</h3>
          {owed.map((t) => {
            const from = data.envs.find((e) => e.id === t.envelopeId); const to = data.envs.find((e) => e.id === t.toEnvelopeId)
            return <label key={t.id} className="toggle"><span>{to?.name} → {from?.name}: {fmt(t.amount)}</span><input type="checkbox" checked={!!repay[t.id]} onChange={(ev) => setRepay({ ...repay, [t.id]: ev.target.checked })} /></label>
          })}
        </div>
      )}
      <button className="btn wide" disabled={rest < 0} onClick={save}>Distribute {fmt(used)}</button>
    </div>
  )
}

/* ---------- envelope detail ---------- */

function EnvelopeView({ data, id, onMove, onTx }: { data: Data; id: string; onMove: () => void; onTx: (id: string) => void }) {
  const env = data.envs.find((e) => e.id === id)
  if (!env) return null
  const bal = envelopeBalances(data.txs).get(id) ?? 0
  const p = periodOf(data)
  const spent = spentInPeriod(data.txs, id, p.start)
  const hist = data.txs.filter((t) => t.envelopeId === id || t.toEnvelopeId === id || t.allocations?.some((a) => a.envelopeId === id)).slice(0, 30)
  return (
    <div className="stack">
      <div className="row"><span style={{ fontSize: 30 }} aria-hidden>{env.emoji}</span><h2 style={{ margin: 0 }}>{env.name}</h2></div>
      <div className="num" style={{ fontSize: 40, fontWeight: 700, color: bal < 0 ? 'var(--warn)' : env.color }}>{fmt(bal)}</div>
      <div className="between"><span className="muted">Spent this period</span><span className="num">{fmt(spent)}</span></div>
      <div className="between"><span className="muted">Plan</span><span className="num">{planLabel(env)}{env.planType === 'percent' || env.owner === 'class' ? ` ≈ ${fmt(planOf(env, data))}` : ''}</span></div>
      <button className="btn ghost wide" onClick={onMove}>Move money from {env.name}</button>
      <div>
        <h3 style={{ marginBottom: 6 }}>History</h3>
        {hist.length ? hist.map((t) => <TxRow key={t.id} tx={t} envs={data.allEnvs} accounts={data.accounts} onClick={() => onTx(t.id)} />) : <p className="empty-note">Nothing here yet.</p>}
      </div>
    </div>
  )
}

/* ---------- transaction detail ---------- */

function TxView({ data, id, done, onDistribute }: { data: Data; id: string; done: () => void; onDistribute: (id: string) => void }) {
  const toast = useToast()
  const tx = data.txs.find((t) => t.id === id)
  const [confirm, setConfirm] = useState(false)
  if (!tx) return null
  const mine = data.envs.filter((e) => e.owner === 'me')
  return (
    <div className="stack">
      <TxRow tx={tx} envs={data.allEnvs} accounts={data.accounts} />
      {tx.raw && <p className="dim" style={{ fontSize: 13, margin: 0 }}>Notification: {tx.raw}</p>}
      {tx.type === 'expense' && (
        <>
          <div className="field"><span>Envelope</span>
            <EnvelopeChips envs={[...mine, data.envs.find((e) => e.id === 'class-spend')!].filter(Boolean)} value={tx.envelopeId}
              onChange={async (envelopeId) => { await db.txs.update(id, { envelopeId, status: 'done', classKind: envelopeId === 'class-spend' ? tx.classKind ?? 'other' : undefined }); toast('Updated') }} />
          </div>
          {tx.envelopeId === 'class-spend' && <KindChips value={tx.classKind} onChange={(classKind) => db.txs.update(id, { classKind })} />}
        </>
      )}
      {tx.type === 'income' && tx.status === 'inbox' && <button className="btn wide" onClick={() => onDistribute(id)}>Distribute</button>}
      {confirm
        ? <button className="btn wide" style={{ background: 'var(--warn)' }} onClick={async () => { await db.txs.delete(id); toast('Deleted'); done() }}>Tap again to delete for good</button>
        : <button className="btn ghost wide" onClick={() => setConfirm(true)}>Delete</button>}
    </div>
  )
}
