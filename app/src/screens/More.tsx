import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { setSetting } from '../db'
import { accountBalances, budgetSplit, exportBackup, fmt, fmtDate, importBackup, intakeFromHash, mainIncome, periodOf } from '../logic'
import { EnvelopeEditor } from '../envelopes'
import { AccountEditor, IncomeEditor, PrefsEditor } from '../settings'
import { IconChevron, ScreenHeader, useToast, type Data } from '../ui'

/** Settings: a grouped list; each row opens its own page (#/more/<page>) with a back button. */
export default function More({ data }: { data: Data }) {
  const page = location.hash.split('/')[2]?.split('?')[0]
  const pages: Record<string, () => ReactNode> = {
    income: () => <IncomePage data={data} />,
    accounts: () => <AccountsPage data={data} />,
    envelopes: () => <EnvelopesPage data={data} />,
    rules: () => <RulesPage data={data} />,
    statement: () => <StatementPage />,
    notifications: () => <NotificationsPage />,
    backup: () => <BackupPage data={data} />,
    period: () => <PeriodPage data={data} />,
  }
  if (page && pages[page]) return <>{pages[page]()}</>
  return <SettingsList data={data} />
}

function Row({ to, icon, color, label, hint, value }: { to: string; icon: string; color?: string; label: string; hint?: string; value?: string }) {
  return (
    <a className="group-row" href={`#/more/${to}`} style={{ '--c': color } as CSSProperties}>
      <span className="group-icon" aria-hidden>{icon}</span>
      <span className="group-label">{label}{hint && <small>{hint}</small>}</span>
      <span className="group-value">{value}</span>
      <IconChevron />
    </a>
  )
}

function SettingsList({ data }: { data: Data }) {
  const acc = accountBalances(data.allAccounts, data.txs)
  const split = budgetSplit(data.allAccounts, data.txs, data.prefs.budgetAccount, acc)
  const total = [...acc.values()].reduce((s, v) => s + v, 0)
  const main = mainIncome(data)
  const lastBackup = data.settings.lastBackup as string | undefined
  const p = periodOf(data)
  const backupOld = !lastBackup || Date.now() - new Date(lastBackup).getTime() > 14 * 86_400_000
  return (
    <>
      <ScreenHeader title="Settings" back />
      <div className="group">
        <div className="group-title">Money</div>
        <div className="group-list">
          <Row to="income" icon="🎓" color="#3FD0B4" label="Income" hint={main ? `Main: ${main.name}, around the ${main.day}th` : 'No main income yet'} value={`${data.incomes.length}`} />
          <Row to="accounts" icon="🏦" color="#4FA8FF" label="Accounts" hint={`${fmt(split.free)} free on ${data.allAccounts.find((a) => a.id === data.prefs.budgetAccount)?.name ?? '—'}`} value={fmt(total)} />
          <Row to="envelopes" icon="✉️" color="#F5B53D" label="Envelopes" hint="Names, icons, plans, order" value={fmt(split.inEnvelopes)} />
          <Row to="period" icon="🗓️" color="#B28DFF" label="Budget period" hint={`Payday ${fmtDate(p.nextPay.toISOString())}`} value={`${p.daysLeft} d`} />
        </div>
      </div>
      <div className="group">
        <div className="group-title">Getting payments in</div>
        <div className="group-list">
          <Row to="statement" icon="📄" color="#FF6F91" label="Import Kaspi statement" hint="Catches Kaspi QR and transfers" />
          <Row to="notifications" icon="🔔" color="#A6E36A" label="Bank notifications" hint="Set up once with MacroDroid" />
        </div>
      </div>
      <div className="group">
        <div className="group-title">App</div>
        <div className="group-list">
          <Row to="rules" icon="🧭" color="#C9B79C" label="Rules" hint="Cooling-off, check-in day, reminders" />
          <Row to="backup" icon="💾" color={backupOld ? '#FF8A5B' : '#5CC48A'} label="Backup" hint={lastBackup ? `Last saved ${fmtDate(lastBackup)}` : 'Never saved — do it now'} />
        </div>
      </div>
      <p className="dim" style={{ fontSize: 12, textAlign: 'center', margin: '24px 0 0' }}>Qazyna keeps everything on this phone.</p>
    </>
  )
}

/* ---------- pages ---------- */

function IncomePage({ data }: { data: Data }) {
  return (
    <>
      <ScreenHeader title="Income" back />
      <p className="page-note">Money you expect regularly. The main one starts each budget period; the app reminds you when something is due.</p>
      <IncomeEditor data={data} />
    </>
  )
}

function AccountsPage({ data }: { data: Data }) {
  const acc = accountBalances(data.allAccounts, data.txs)
  const split = budgetSplit(data.allAccounts, data.txs, data.prefs.budgetAccount, acc)
  const total = [...acc.values()].reduce((s, v) => s + v, 0)
  return (
    <>
      <ScreenHeader title="Accounts" back />
      <p className="page-note">Tap an account to rename it or match it with your bank app. For the envelope account, match the main card: the money that isn't in a sub-account.</p>
      <AccountEditor data={data} />
      <div className="totals">
        <div className="between"><span className="muted">All accounts</span><span className="num">{fmt(total)}</span></div>
        <div className="between"><span className="muted">of it in envelopes</span><span className="num">{fmt(split.inEnvelopes)}</span></div>
      </div>
    </>
  )
}

function EnvelopesPage({ data }: { data: Data }) {
  return (
    <>
      <ScreenHeader title="Envelopes" back right={<a className="link" href="#/assign">Assign</a>} />
      <p className="page-note">Tap to change name, icon, colour and plan (fixed ₸ or % of income). Drag the handle to reorder Home.</p>
      <a className="btn wide" href="#/assign" style={{ marginBottom: 14 }}>Assign money to envelopes</a>
      <EnvelopeEditor data={data} />
    </>
  )
}

function RulesPage({ data }: { data: Data }) {
  return (
    <>
      <ScreenHeader title="Rules" back />
      <p className="page-note">Small habits the app nudges you about.</p>
      <PrefsEditor data={data} />
    </>
  )
}

function PeriodPage({ data }: { data: Data }) {
  const toast = useToast()
  const p = periodOf(data)
  return (
    <>
      <ScreenHeader title="Budget period" back />
      <p className="page-note">Runs from {fmtDate(p.start.toISOString())} to payday on {fmtDate(p.nextPay.toISOString())}. It restarts each time you distribute your main income. If the start is off, set it here.</p>
      <label className="field"><span>Period started on</span>
        <input className="input" type="date" aria-label="Period start date" defaultValue={p.start.toISOString().slice(0, 10)}
          onChange={(e) => e.target.value && setSetting('periodStart', new Date(e.target.value + 'T09:00').toISOString()).then(() => toast('Period start changed'))} />
      </label>
    </>
  )
}

function BackupPage({ data }: { data: Data }) {
  const toast = useToast()
  const file = useRef<HTMLInputElement>(null)
  const lastBackup = data.settings.lastBackup as string | undefined
  return (
    <>
      <ScreenHeader title="Backup" back />
      <p className="page-note">Your data lives only on this phone. {lastBackup ? `Last backup ${fmtDate(lastBackup)}.` : 'No backup yet.'} Save the file to Google Drive every week or two.</p>
      <div className="stack">
        <button className="btn wide" onClick={() => exportBackup().then(() => toast('Backup saved'))}>Save backup</button>
        <button className="btn ghost wide" onClick={() => file.current?.click()}>Restore from a file</button>
      </div>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return
        if (!confirm('Restoring replaces everything in the app with the backup. Continue?')) return
        try { await importBackup(f); toast('Backup restored') } catch (err) { toast((err as Error).message) }
      }} />
    </>
  )
}

function StatementPage() {
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState('')
  const pdf = useRef<HTMLInputElement>(null)
  return (
    <>
      <ScreenHeader title="Kaspi statement" back />
      <p className="page-note">Kaspi doesn't notify about Kaspi QR payments and transfers to Kaspi clients. Import the statement once a week to catch everything; payments already captured are skipped.</p>
      <ol className="steps">
        <li>In Kaspi.kz open Kaspi Gold → Выписка, pick the dates, save the PDF.</li>
        <li>Tap the button and choose that file.</li>
        <li>New payments land in the Inbox; known shops sort themselves.</li>
      </ol>
      <button className="btn wide" disabled={busy} onClick={() => pdf.current?.click()}>{busy ? 'Reading the statement…' : 'Choose statement PDF'}</button>
      <input ref={pdf} type="file" accept="application/pdf,.pdf" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return
        setBusy(true)
        try {
          const { importKaspiStatement } = await import('../statement')
          const r = await importKaspiStatement(f)
          setReport(`${r.rows} operations from ${fmtDate(r.from!)} to ${fmtDate(r.to!)}. Added ${r.added}: ${r.added - r.autoSorted - r.transfers} to sort in Inbox, ${r.autoSorted} sorted automatically, ${r.transfers} BCC → Kaspi transfers. ${r.duplicates} were already here${r.older ? `, ${r.older} are from before you started Qazyna and were skipped` : ''}.`)
        } catch (err) { setReport((err as Error).message) } finally { setBusy(false) }
      }} />
      {report && <div className="card" role="status" style={{ marginTop: 14, fontSize: 14 }}>{report}{' '}<a className="link" href="#/inbox">Open Inbox</a></div>}
    </>
  )
}

function NotificationsPage() {
  const toast = useToast()
  const [test, setTest] = useState('Покупка: 2 350 ₸\nMAGNUM CASH&CARRY\nДоступно: 12 000 ₸')
  const intakeUrl = `${location.origin}${location.pathname}#/intake?src=kaspi&title={notification_title}&text={notification}`
  return (
    <>
      <ScreenHeader title="Bank notifications" back />
      <p className="page-note">Card payments and top-ups can reach the Inbox the moment they happen. Set it up once in the free MacroDroid app.</p>
      <ol className="steps">
        <li>Install Qazyna on the home screen (Chrome menu → Install app).</li>
        <li>MacroDroid → Add macro → Triggers +. Tap the search icon and type “Notification”, or open Applications → Notification. Choose “Notification received”, select the Kaspi.kz app, any content. Allow notification access when asked.</li>
        <li>Actions + → Web Interactions → <b>Open Website</b> (not HTTP GET: that runs in the background and never reaches the app). Paste the address below as is — {'{notification_title}'} and {'{notification}'} are MacroDroid's own variables.</li>
        <li>For BCC, repeat with its app and change src=kaspi to src=bcc.</li>
      </ol>
      <code className="url">{intakeUrl}</code>
      <button className="btn ghost wide" style={{ marginTop: 10 }} onClick={() => navigator.clipboard.writeText(intakeUrl).then(() => toast('Address copied'))}>Copy address</button>
      <p className="dim" style={{ fontSize: 13 }}>Everything after # never leaves the phone. Top-ups “С карты другого банка” are recorded as BCC → Kaspi transfers.</p>
      <label className="field" style={{ marginTop: 10 }}><span>Try a notification</span><textarea className="input" rows={3} style={{ height: 'auto', padding: 12 }} value={test} onChange={(e) => setTest(e.target.value)} /></label>
      <button className="btn ghost wide" style={{ marginTop: 10 }} onClick={async () => {
        const t = await intakeFromHash(`#/intake?src=kaspi&title=Kaspi%20Gold&text=${encodeURIComponent(test)}`)
        toast(!t ? 'No amount found in that text' : t.type === 'transfer' ? `Recorded BCC → Kaspi, ${fmt(t.amount)}` : `Got ${fmt(t.amount)}${t.status === 'inbox' ? ', sent to Inbox' : ', sorted by rule'}`)
      }}>Send test</button>
    </>
  )
}
