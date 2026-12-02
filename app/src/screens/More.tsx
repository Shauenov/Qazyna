import { useRef, useState } from 'react'
import { db, uid, setSetting } from '../db'
import { accountBalances, envelopeBalances, exportBackup, fmt, fmtDate, importBackup, intakeFromHash } from '../logic'
import { useSheets } from '../sheets'
import { useToast, type Data } from '../ui'

export default function More({ data }: { data: Data }) {
  const toast = useToast()
  const { openEnvelope } = useSheets()
  const acc = accountBalances(data.accounts, data.txs)
  const env = envelopeBalances(data.txs)
  const totalAcc = [...acc.values()].reduce((s, v) => s + v, 0)
  const totalEnv = [...env.values()].reduce((s, v) => s + v, 0)
  const [fix, setFix] = useState<Record<string, string>>({})
  const [test, setTest] = useState('Покупка 2 350 ₸ MAGNUM CASH&CARRY')
  const file = useRef<HTMLInputElement>(null)
  const lastBackup = data.settings.lastBackup as string | undefined
  const base = `${location.origin}${location.pathname}`

  async function reconcile(id: string) {
    const real = Number((fix[id] ?? '').replace(/\D/g, ''))
    if (!fix[id]) return
    const diff = real - (acc.get(id) ?? 0)
    if (diff) await db.txs.add({ id: uid(), date: new Date().toISOString(), type: 'adjust', amount: diff, status: 'done', source: 'manual', accountId: id, note: 'Matched to bank' })
    setFix({ ...fix, [id]: '' })
    toast(diff ? `Corrected by ${fmt(diff)}` : 'Already matches')
  }

  return (
    <>
      <h1>More</h1>

      <section className="section card">
        <h2>Accounts</h2>
        <p className="muted" style={{ fontSize: 14, margin: '6px 0 10px' }}>Type what your bank app shows to correct a balance.</p>
        {data.accounts.map((a) => (
          <div key={a.id} className="between" style={{ padding: '6px 0' }}>
            <span>{a.emoji} {a.name}<br /><span className="num" style={{ fontSize: 15 }}>{fmt(acc.get(a.id) ?? 0)}</span></span>
            <span className="row">
              <input className="input num" inputMode="numeric" style={{ width: 110, height: 40 }} placeholder="In bank" value={fix[a.id] ?? ''} onChange={(e) => setFix({ ...fix, [a.id]: e.target.value })} />
              <button className="btn small" disabled={!fix[a.id]} onClick={() => reconcile(a.id)}>Match</button>
            </span>
          </div>
        ))}
        <div className="between" style={{ marginTop: 10 }}><span className="muted">In accounts / in envelopes</span><span className="num">{fmt(totalAcc)} / {fmt(totalEnv)}</span></div>
      </section>

      <section className="section card">
        <h2>Envelope plans</h2>
        <p className="muted" style={{ fontSize: 14, margin: '6px 0 10px' }}>Tap an envelope to change its plan.</p>
        {data.envs.map((e) => (
          <button key={e.id} className="between" style={{ width: '100%', padding: '8px 0' }} onClick={() => openEnvelope(e.id)}>
            <span>{e.emoji} {e.name}</span><span className="num muted" style={{ fontSize: 14 }}>{e.owner === 'class' ? `${e.plan}%` : fmt(e.plan)}</span>
          </button>
        ))}
        <div className="between" style={{ marginTop: 6 }}><span className="muted">Personal plan total</span><span className="num">{fmt(data.envs.filter((e) => e.owner === 'me').reduce((s, e) => s + e.plan, 0))}</span></div>
      </section>

      <section className="section card">
        <h2>Backup</h2>
        <p className="muted" style={{ fontSize: 14, margin: '6px 0 12px' }}>Your data lives only on this phone. {lastBackup ? `Last backup ${fmtDate(lastBackup)}.` : 'No backup yet.'} Save the file to Google Drive.</p>
        <div className="deck-actions" style={{ marginTop: 0 }}>
          <button className="btn" onClick={() => exportBackup().then(() => toast('Backup saved'))}>Save backup</button>
          <button className="btn ghost" onClick={() => file.current?.click()}>Restore</button>
        </div>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return
          if (!confirm('Restoring replaces everything in the app with the backup. Continue?')) return
          try { await importBackup(f); toast('Backup restored') } catch (err) { toast((err as Error).message) }
        }} />
      </section>

      <section className="section card">
        <h2>Bank notifications</h2>
        <p className="muted" style={{ fontSize: 14, margin: '6px 0 10px' }}>
          In MacroDroid, make a macro: trigger “Notification received” from Kaspi.kz (and BCC), action “Open website” with this address. Replace the end with the notification text variable.
        </p>
        <code style={{ display: 'block', fontSize: 12, wordBreak: 'break-all', background: 'var(--ink-3)', padding: 10, borderRadius: 10 }}>{base}#/intake?src=kaspi&amp;text=[notification]</code>
        <p className="dim" style={{ fontSize: 13 }}>The text stays on your phone: everything after # is never sent to the internet.</p>
        <div className="field"><span>Try a notification</span><input className="input" value={test} onChange={(e) => setTest(e.target.value)} /></div>
        <button className="btn ghost wide" style={{ marginTop: 10 }} onClick={async () => {
          const t = await intakeFromHash(`#/intake?src=kaspi&text=${encodeURIComponent(test)}`)
          toast(t ? `Got ${fmt(t.amount)}${t.status === 'inbox' ? ', sent to Inbox' : ', sorted by rule'}` : 'No amount found in that text')
        }}>Send to Inbox</button>
      </section>

      <section className="section card">
        <h2>Period</h2>
        <p className="muted" style={{ fontSize: 14, margin: '6px 0 10px' }}>Current period started {data.settings.periodStart ? fmtDate(data.settings.periodStart as string) : 'on the 22nd (estimated)'}. It restarts each time you distribute a stipend.</p>
        <input className="input" type="date" aria-label="Period start date" onChange={(e) => e.target.value && setSetting('periodStart', new Date(e.target.value + 'T09:00').toISOString()).then(() => toast('Period start changed'))} />
      </section>
    </>
  )
}
