import { useState, type CSSProperties } from 'react'
import { CheckIn } from '../checkin'
import { EnvelopeEditor } from '../envelopes'
import { advise, envelopeBalances, fmt, fmtDate, periodOf, planOf, safeToSpendToday, budgetSplit } from '../logic'
import { checkinDue, planAdvice, streak } from '../plan'
import { incomeDue } from '../budget'
import { setSetting } from '../db'
import { useSheets } from '../sheets'
import { Capsule, IconSettings, Sheet, TxRow, type Data } from '../ui'

const TONE = { warn: 'var(--warn)', good: 'var(--good)', info: 'var(--info)' }

export default function Home({ data }: { data: Data }) {
  const { openEnvelope, openTx, openAdd, openDistribute } = useSheets()
  const p = periodOf(data)
  const bal = envelopeBalances(data.txs)
  const budget = budgetSplit(data.allAccounts, data.txs, data.prefs.budgetAccount, undefined, bal)
  const free = budget.free
  const homeName = data.allAccounts.find((a) => a.id === data.prefs.budgetAccount)?.name ?? 'account'
  const safe = safeToSpendToday(data.envs, bal, data.txs, p)
  const mine = data.envs.filter((e) => e.owner === 'me' && !e.goal)
  const rank = { warn: 0, info: 1, good: 2 }
  const advice = [...advise(data.envs, data.accounts, data.txs, p, data.prefs.budgetAccount), ...planAdvice(data, bal)].sort((a, b) => rank[a.tone] - rank[b.tone]).slice(0, 5)
  const st = streak(data.settings.streakDays as string[] | undefined)
  const [checkin, setCheckin] = useState(false)
  const [editEnvs, setEditEnvs] = useState(false)
  const due = checkinDue(data.settings.lastCheckin as string | undefined, data.prefs.checkinDay)
  // Wrapped of the period that just ended: offered for a week after payday, once there's history before it
  const showWrapped = data.settings.wrappedSeen !== p.start.toISOString()
    && Date.now() - p.start.getTime() < 7 * 86_400_000
    && data.txs.some((t) => t.type === 'expense' && new Date(t.date) < p.start)
  const pendingIncome = data.txs.find((t) => t.type === 'income' && t.status === 'inbox' && t.incomeKind === 'stipend')
  // personal incomes whose usual day has passed with nothing recorded from them yet
  const tracking = data.settings.trackingStart ? new Date(data.settings.trackingStart as string) : undefined
  const dueIncomes = data.incomes.filter((src) => src.target === 'me' && incomeDue(src, data.txs, new Date(), 12, tracking))
  const recent = data.txs.filter((t) => t.status === 'done' && t.type !== 'opening').slice(0, 6)
  const hour = new Date().getHours()

  return (
    <>
      <div className="between">
        <span className="muted" style={{ fontWeight: 700 }}>{hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}</span>
        <span className="row">
          {st.n > 0 && <span className={`streak${st.today ? '' : ' cold'}`} title="Days in a row with the Inbox cleared">🔥 {st.n}</span>}
          <a href="#/more" className="icon-btn" aria-label="Settings"><IconSettings /></a>
        </span>
      </div>

      <section className="hero" aria-label="Safe to spend today">
        <div className="label" style={{ marginTop: 14 }}>Safe to spend today</div>
        <div className="amount" style={{ color: safe.left < 0 ? 'var(--warn)' : undefined }}>
          {fmt(safe.left).replace(' ₸', '')}<small>₸</small>
        </div>
        <div className="meta">
          {safe.spentToday > 0 ? `${fmt(safe.spentToday)} spent today of ${fmt(safe.perDay)}` : `${fmt(safe.perDay)} a day from Food and Personal`} · {p.daysLeft} {p.daysLeft === 1 ? 'day' : 'days'} to payday on {fmtDate(p.nextPay.toISOString())}
        </div>
        <div className="daybar" role="progressbar" aria-label="Period progress" aria-valuenow={Math.round(p.elapsed * 100)}><i style={{ width: `${p.elapsed * 100}%` }} /></div>
      </section>

      {showWrapped && (
        <div className="card section wrapped-card">
          <div className="between">
            <div><h3>Your last period, wrapped</h3><p className="muted" style={{ margin: '4px 0 0', fontSize: 14 }}>Where the money went, your records and new badges.</p></div>
            <a className="btn small" href="#/wrapped" onClick={() => setSetting('wrappedSeen', p.start.toISOString())}>Watch</a>
          </div>
        </div>
      )}
      {due && (
        <div className="card section checkin-card">
          <div className="between">
            <div><h3>Weekly check-in</h3><p className="muted" style={{ margin: '4px 0 0', fontSize: 14 }}>Two minutes: sort, match balances, see the week.</p></div>
            <button className="btn small" onClick={() => setCheckin(true)}>Start</button>
          </div>
        </div>
      )}
      <Sheet open={editEnvs} onClose={() => setEditEnvs(false)} title="Envelopes">
        {editEnvs && <EnvelopeEditor data={data} />}
      </Sheet>
      <Sheet open={checkin} onClose={() => setCheckin(false)} title="Weekly check-in">
        {checkin && <CheckIn data={data} done={() => setCheckin(false)} />}
      </Sheet>

      {dueIncomes.map((src) => (
        <div key={src.id} className="card section due-card">
          <div className="between">
            <div><h3>{src.emoji} {src.name} expected</h3><p className="muted" style={{ margin: '4px 0 0', fontSize: 14 }}>Usually around the {src.day}th{src.amount ? `, about ${fmt(src.amount)}` : ''}. Arrived?</p></div>
            <button className="btn small" onClick={() => openAdd({ mode: 'income', sourceId: src.id, amount: src.amount || undefined })}>Record</button>
          </div>
        </div>
      ))}
      {free >= 500 && (
        <a className="card section assign-card" href="#/assign">
          <span className="mini-coin" aria-hidden>₸</span>
          <span style={{ flex: 1 }}><h3>{fmt(free)} free on {homeName}</h3><span className="muted" style={{ fontSize: 14 }}>Not in any envelope yet. Drag it in to give it a job.</span></span>
          <span className="btn small">Assign</span>
        </a>
      )}
      {pendingIncome && (
        <div className="card section" style={{ borderColor: 'var(--good)' }}>
          <div className="between">
            <div><h3>{fmt(pendingIncome.amount)} {data.allIncomes.find((x) => x.id === pendingIncome.sourceId)?.name.toLowerCase() ?? 'income'} arrived</h3><p className="muted" style={{ margin: '4px 0 0', fontSize: 14 }}>Give every tenge a job.</p></div>
            <button className="btn small" onClick={() => openDistribute(pendingIncome.id)}>Distribute</button>
          </div>
        </div>
      )}

      <section className="section">
        <div className="between"><h2>Envelopes <span className="env-total num">{fmt(budget.inEnvelopes)}</span></h2><span className="row" style={{ gap: 16 }}><button className="link" onClick={() => setEditEnvs(true)}>Edit</button><a className="link" href="#/assign">Assign</a></span></div>
        <div className="capsules">
          {mine.map((e, i) => <Capsule key={e.id} index={i} env={e} full={planOf(e, data)} balance={bal.get(e.id) ?? 0} onClick={() => openEnvelope(e.id)} />)}
        </div>
      </section>

      {advice.length > 0 && (
        <section className="section">
          <div className="between"><h2>Worth a look</h2></div>
          <div className="stack">
            {advice.map((a) => (
              <div key={a.id} className="advice" style={{ '--tone': TONE[a.tone] } as CSSProperties}>
                <div>
                  <h3>{a.title}</h3>
                  <p>{a.body}</p>
                  {a.action && <a href={a.action.href}>{a.action.label}</a>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <div className="between"><h2>Recent</h2></div>
        {recent.length
          ? recent.map((t) => <TxRow key={t.id} tx={t} envs={data.allEnvs} accounts={data.accounts} onClick={() => openTx(t.id)} />)
          : <p className="empty-note">No spending yet. Tap + to add your first expense.</p>}
      </section>
    </>
  )
}
