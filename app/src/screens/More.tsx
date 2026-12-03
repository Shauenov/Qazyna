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
  const [test, setTest] = useState('Покупка: 2 350 ₸\nMAGNUM CASH&CARRY\nДоступно: 12 000 ₸')
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState('')
  const pdf = useRef<HTMLInputElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const lastBackup = data.settings.lastBackup as string | undefined
  const intakeUrl = `${location.origin}${location.pathname}#/intake?src=kaspi&title=[notification_title]&text=[notification]`

  const seen = (id: string) => data.settings[`available:${id}`] as { amount: number; at: string } | undefined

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
            <span>{a.emoji} {a.name}<br /><span className="num" style={{ fontSize: 15 }}>{fmt(acc.get(a.id) ?? 0)}</span>
              {seen(a.id) && <button className="link" style={{ display: 'block', fontSize: 12 }} onClick={() => setFix({ ...fix, [a.id]: String(seen(a.id)!.amount) })}>Bank said {fmt(seen(a.id)!.amount)} on {fmtDate(seen(a.id)!.at)}</button>}</span>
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
        <h2>Kaspi statement</h2>
        <p className="muted" style={{ fontSize: 14, margin: '6px 0 10px' }}>
          Kaspi doesn't send notifications for Kaspi QR payments and transfers to Kaspi clients, so import the statement once a week to catch everything. Payments already captured from notifications are skipped.
        </p>
        <ol className="steps">
          <li>In Kaspi.kz open Kaspi Gold → Выписка, pick the dates and save the PDF.</li>
          <li>Tap the button below and choose that file.</li>
          <li>New payments land in the Inbox, known shops get sorted automatically.</li>
        </ol>
        <button className="btn wide" disabled={busy} onClick={() => pdf.current?.click()}>{busy ? 'Reading the statement…' : 'Import Kaspi statement (PDF)'}</button>
        <input ref={pdf} type="file" accept="application/pdf,.pdf" hidden onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = ''; if (!f) return
          setBusy(true)
          try {
            const { importKaspiStatement } = await import('../statement')
            const r = await importKaspiStatement(f)
            setReport(`${r.rows} operations from ${fmtDate(r.from!)} to ${fmtDate(r.to!)}. Added ${r.added}: ${r.added - r.autoSorted - r.transfers} to sort in Inbox, ${r.autoSorted} sorted automatically, ${r.transfers} BCC → Kaspi transfers. ${r.duplicates} were already here${r.older ? `, ${r.older} are from before you started Qazyna and were skipped` : ''}.`)
          } catch (err) { setReport((err as Error).message) } finally { setBusy(false) }
        }} />
        {report && <p className="muted" role="status" style={{ fontSize: 14, margin: '10px 0 0' }}>{report}</p>}
      </section>

      <section className="section card">
        <h2>Bank notifications</h2>
        <p className="muted" style={{ fontSize: 14, margin: '6px 0 10px' }}>Card payments and top-ups can reach the Inbox the moment they happen. Set it up once in the free MacroDroid app:</p>
        <ol className="steps">
          <li>Install the Qazyna app on the home screen first (Chrome menu → Install app).</li>
          <li>MacroDroid → Add macro → Trigger: Notification → Notification received → app Kaspi.kz. Allow notification access when asked.</li>
          <li>Action: Web interactions → Open website, with the address below. Insert the variables from the “…” menu: notification title and notification text.</li>
          <li>Repeat with the BCC app if you want its notifications too, and change src=kaspi to src=bcc.</li>
        </ol>
        <code className="url">{intakeUrl}</code>
        <button className="btn ghost small" style={{ marginTop: 8 }} onClick={() => navigator.clipboard.writeText(intakeUrl).then(() => toast('Address copied'))}>Copy address</button>
        <p className="dim" style={{ fontSize: 13 }}>Everything after # never leaves the phone. Top-ups “С карты другого банка” are recorded as BCC → Kaspi transfers on their own.</p>
        <div className="field" style={{ marginTop: 6 }}><span>Try a notification</span><textarea className="input" rows={3} style={{ height: 'auto', padding: 12 }} value={test} onChange={(e) => setTest(e.target.value)} /></div>
        <button className="btn ghost wide" style={{ marginTop: 10 }} onClick={async () => {
          const t = await intakeFromHash(`#/intake?src=kaspi&title=Kaspi%20Gold&text=${encodeURIComponent(test)}`)
          toast(!t ? 'No amount found in that text' : t.type === 'transfer' ? `Recorded BCC → Kaspi, ${fmt(t.amount)}` : `Got ${fmt(t.amount)}${t.status === 'inbox' ? ', sent to Inbox' : ', sorted by rule'}`)
        }}>Send test</button>
      </section>

      <section className="section card">
        <h2>Period</h2>
        <p className="muted" style={{ fontSize: 14, margin: '6px 0 10px' }}>Current period started {data.settings.periodStart ? fmtDate(data.settings.periodStart as string) : 'on the 22nd (estimated)'}. It restarts each time you distribute a stipend.</p>
        <input className="input" type="date" aria-label="Period start date" onChange={(e) => e.target.value && setSetting('periodStart', new Date(e.target.value + 'T09:00').toISOString()).then(() => toast('Period start changed'))} />
      </section>
    </>
  )
}
