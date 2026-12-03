import { useState, type CSSProperties } from 'react'
import { db, uid, type Debt, type Envelope } from '../db'
import { envelopeBalances, fmt, fmtDate, planOf } from '../logic'
import { daysUntil, detectSubs, goalForecast, nextCharge } from '../plan'
import { useSheets } from '../sheets'
import { BADGES, dailySpend, earnedBadges, noSpendDays } from '../stats'
import { EnvelopeChips, ScreenHeader, Sheet, useToast, type Data } from '../ui'

type Form = 'goal' | 'wish' | 'debt' | 'sub' | null
const GOAL_COLORS = ['#FFD166', '#4FA8FF', '#FF6F91', '#3FD0B4', '#B28DFF', '#A6E36A']
const GOAL_EMOJI = ['💻', '📱', '✈️', '🎧', '👟', '🎓', '🏍️', '🎯']
const num = (s: string) => Number(s.replace(/\D/g, '')) || 0

export default function Plan({ data }: { data: Data }) {
  const [form, setForm] = useState<Form>(null)
  const bal = envelopeBalances(data.txs)
  const goals = data.envs.filter((e) => e.goal)
  return (
    <>
      <ScreenHeader title="Plan" />
      <a className="card wrapped-card section-link" href="#/wrapped?which=current">
        <span><strong>This period so far</strong><br /><span className="muted" style={{ fontSize: 14 }}>Your spending story, slide by slide</span></span>
        <span aria-hidden style={{ fontSize: 26 }}>✨</span>
      </a>
      <Goals data={data} goals={goals} bal={bal} onNew={() => setForm('goal')} />
      <Calendar data={data} />
      <Wishlist data={data} onNew={() => setForm('wish')} />
      <Subscriptions data={data} onNew={() => setForm('sub')} />
      <Debts data={data} onNew={() => setForm('debt')} />
      <Badges data={data} />
      <Sheet open={!!form} onClose={() => setForm(null)} title={{ goal: 'New goal', wish: 'Add to wishlist', debt: 'New debt', sub: 'New subscription' }[form ?? 'goal']}>
        {form === 'goal' && <GoalForm data={data} done={() => setForm(null)} />}
        {form === 'wish' && <WishForm data={data} done={() => setForm(null)} />}
        {form === 'debt' && <DebtForm done={() => setForm(null)} />}
        {form === 'sub' && <SubForm data={data} done={() => setForm(null)} />}
      </Sheet>
    </>
  )
}

function Head({ title, action, onAction }: { title: string; action: string; onAction: () => void }) {
  return <div className="between"><h2>{title}</h2><button className="link" onClick={onAction}>{action}</button></div>
}

/* ---------- goals ---------- */

function Goals({ data, goals, bal, onNew }: { data: Data; goals: Envelope[]; bal: Map<string, number>; onNew: () => void }) {
  const { openEnvelope, openAdd } = useSheets()
  return (
    <section className="section">
      <Head title="Goals" action="New goal" onAction={onNew} />
      {goals.length === 0 && <p className="empty-note">Saving for a laptop or a trip? Make it a goal and see when you'll get there.</p>}
      <div className="stack">
        {goals.map((g) => {
          const b = bal.get(g.id) ?? 0
          const f = goalForecast(g, b, data.txs)
          return (
            <div key={g.id} className="card goal" style={{ '--c': g.color } as CSSProperties}>
              <button className="between" style={{ width: '100%', textAlign: 'left' }} onClick={() => openEnvelope(g.id)}>
                <span className="row"><span className="goal-emoji" aria-hidden>{g.emoji}</span><span><strong>{g.name}</strong><br /><span className="dim" style={{ fontSize: 13 }}>{fmt(b)} of {fmt(g.target ?? 0)}</span></span></span>
                <span className="num" style={{ color: g.color, fontSize: 18 }}>{Math.round(f.pct * 100)}%</span>
              </button>
              <div className="goal-bar"><i style={{ width: `${f.pct * 100}%` }} /></div>
              <div className="between" style={{ fontSize: 13 }}>
                <span className="muted">{f.done ? 'Reached. Time to buy it.' : f.eta ? `At ${fmt(f.perMonth)}/month: ${f.eta.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}` : 'Set a plan per payday to see a date'}</span>
                {!f.done && <button className="link" onClick={() => openAdd({ mode: 'move', fromEnvelope: 'buffer', toEnvelope: g.id })}>Add money</button>}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function GoalForm({ data, done }: { data: Data; done: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState(GOAL_EMOJI[0])
  const [target, setTarget] = useState('')
  const [plan, setPlan] = useState('')
  const [deadline, setDeadline] = useState('')
  async function save() {
    const order = Math.max(...data.envs.map((e) => e.order)) + 1
    await db.envelopes.add({ id: uid(), name: name.trim(), emoji, color: GOAL_COLORS[data.envs.filter((e) => e.goal).length % GOAL_COLORS.length], owner: 'me', plan: num(plan), leftover: 'keep', daily: false, order, goal: true, target: num(target), deadline: deadline || undefined })
    toast('Goal created')
    done()
  }
  return (
    <div className="stack">
      <div className="chips">{GOAL_EMOJI.map((e) => <button key={e} className="chip" aria-pressed={emoji === e} onClick={() => setEmoji(e)} aria-label={`Icon ${e}`}>{e}</button>)}</div>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="New laptop" /></label>
      <label className="field"><span>Target</span><input className="input num" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="300000" /></label>
      <label className="field"><span>Put in each payday (goes into Distribute)</span><input className="input num" inputMode="numeric" value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="0" /></label>
      <label className="field"><span>Deadline, if any</span><input className="input" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>
      <button className="btn wide" disabled={!name.trim() || !num(target)} onClick={save}>Create goal</button>
    </div>
  )
}

/* ---------- wishlist ---------- */

function Wishlist({ data, onNew }: { data: Data; onNew: () => void }) {
  const toast = useToast()
  const now = Date.now()
  const open = data.wishes.filter((w) => w.status === 'cooling').sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const saved = data.wishes.filter((w) => w.status === 'dropped').reduce((s, w) => s + w.price, 0)
  const bal = envelopeBalances(data.txs)

  async function buy(id: string) {
    const w = data.wishes.find((x) => x.id === id)!
    await db.transaction('rw', db.txs, db.wishes, async () => {
      await db.txs.add({ id: uid(), date: new Date().toISOString(), type: 'expense', amount: w.price, status: 'done', source: 'manual', accountId: data.accounts.find((a) => a.id === 'kaspi')?.id ?? data.accounts[0]?.id, envelopeId: data.envs.some((e) => e.id === w.envelopeId) ? w.envelopeId : 'buffer', merchant: w.name })
      await db.wishes.update(id, { status: 'bought', decidedAt: new Date().toISOString() })
    })
    toast(`Bought. ${fmt(w.price)} from ${data.envs.find((e) => e.id === w.envelopeId)?.name}`)
  }
  async function drop(id: string) {
    await db.wishes.update(id, { status: 'dropped', decidedAt: new Date().toISOString() })
    toast('Let go. That money stays yours')
  }

  return (
    <section className="section">
      <Head title="Wishlist" action="Add wish" onAction={onNew} />
      {saved > 0 && <p className="muted" style={{ margin: '-4px 0 10px', fontSize: 14 }}>Not buying on impulse has kept {fmt(saved)} in your pocket.</p>}
      {open.length === 0 && <p className="empty-note">Want something? Add it here first. In {data.prefs.coolingHours} hours you'll know if you really need it.</p>}
      <div className="stack">
        {open.map((w) => {
          const hoursLeft = Math.ceil(data.prefs.coolingHours - (now - new Date(w.createdAt).getTime()) / 3_600_000)
          const ready = hoursLeft <= 0
          const env = data.envs.find((e) => e.id === w.envelopeId)
          const afford = (bal.get(w.envelopeId) ?? 0) >= w.price
          return (
            <div key={w.id} className="card wish" data-ready={ready}>
              <div className="between">
                <span><strong>{w.name}</strong><br /><span className="dim" style={{ fontSize: 13 }}>{env?.emoji} {env?.name}{ready && !afford ? ' · not enough in it yet' : ''}</span></span>
                <span className="num">{fmt(w.price)}</span>
              </div>
              {ready ? (
                <div className="deck-actions" style={{ marginTop: 12 }}>
                  <button className="btn small ghost" onClick={() => drop(w.id)}>Let it go</button>
                  <button className="btn small" onClick={() => buy(w.id)}>Bought it</button>
                </div>
              ) : (
                <div className="cooling" aria-label={`${hoursLeft} hours left`}>
                  <i style={{ width: `${(1 - hoursLeft / data.prefs.coolingHours) * 100}%` }} />
                  <span>Cooling off · {hoursLeft} h left</span>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function WishForm({ data, done }: { data: Data; done: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const mineEnvs = data.envs.filter((e) => e.owner === 'me' && !e.goal)
  const [envelopeId, setEnvelopeId] = useState(mineEnvs.find((e) => e.id === 'personal')?.id ?? mineEnvs[0]?.id ?? 'buffer')
  return (
    <div className="stack">
      <label className="field"><span>What do you want?</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Headphones" /></label>
      <label className="field"><span>Price</span><input className="input num" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="25000" /></label>
      <div className="field"><span>Would come from</span><EnvelopeChips envs={data.envs.filter((e) => e.owner === 'me')} value={envelopeId} onChange={setEnvelopeId} /></div>
      <button className="btn wide" disabled={!name.trim() || !num(price)} onClick={async () => {
        await db.wishes.add({ id: uid(), name: name.trim(), price: num(price), envelopeId, createdAt: new Date().toISOString(), status: 'cooling' })
        toast(`Added. Check back in ${data.prefs.coolingHours} hours`); done()
      }}>Start cooling off</button>
    </div>
  )
}

/* ---------- subscriptions ---------- */

function Subscriptions({ data, onNew }: { data: Data; onNew: () => void }) {
  const toast = useToast()
  const active = data.subs.filter((s) => s.active).map((s) => ({ s, d: nextCharge(s) })).sort((a, b) => a.d.getTime() - b.d.getTime())
  const monthly = active.reduce((x, { s }) => x + s.amount, 0)
  const found = detectSubs(data.txs, data.subs)
  return (
    <section className="section">
      <Head title="Subscriptions" action="Add" onAction={onNew} />
      {active.length > 0 && <p className="muted" style={{ margin: '-4px 0 10px', fontSize: 14 }}>{fmt(monthly)} a month, {fmt(monthly * 12)} a year.</p>}
      {active.length === 0 && found.length === 0 && <p className="empty-note">Add your AI tools and other monthly payments. You'll get a heads-up before each charge.</p>}
      <div className="card" hidden={!active.length}>
        {active.map(({ s, d }) => {
          const n = daysUntil(d)
          const env = data.envs.find((e) => e.id === s.envelopeId)
          return (
            <div key={s.id} className="between" style={{ padding: '8px 0' }}>
              <span><strong>{s.name}</strong><br /><span className="dim" style={{ fontSize: 13 }}>{env?.emoji} {env?.name} · {n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days, ${fmtDate(d.toISOString())}`}</span></span>
              <span className="row"><span className="num" style={{ fontSize: 14, color: n <= 3 ? 'var(--warn)' : undefined }}>{fmt(s.amount)}</span>
                <button className="link" aria-label={`Remove ${s.name}`} onClick={() => db.subs.update(s.id, { active: false }).then(() => toast('Subscription removed'))}>✕</button></span>
            </div>
          )
        })}
      </div>
      {found.map((f) => (
        <div key={f.name} className="card" style={{ marginTop: 10, borderStyle: 'dashed' }}>
          <div className="between">
            <span><strong>{f.name}</strong> looks like a subscription<br /><span className="dim" style={{ fontSize: 13 }}>{fmt(f.amount)} around the {f.day}th each month</span></span>
            <button className="btn small" onClick={() => db.subs.add({ id: uid(), name: f.name, amount: f.amount, envelopeId: f.envelopeId, day: f.day, active: true }).then(() => toast('Subscription added'))}>Add</button>
          </div>
        </div>
      ))}
    </section>
  )
}

function SubForm({ data, done }: { data: Data; done: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [day, setDay] = useState('')
  const subEnvs = data.envs.filter((e) => e.owner === 'me' && !e.goal)
  const [envelopeId, setEnvelopeId] = useState(subEnvs.find((e) => e.id === 'growth')?.id ?? subEnvs[0]?.id ?? 'buffer')
  return (
    <div className="stack">
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Claude Pro" /></label>
      <label className="field"><span>Amount</span><input className="input num" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="10000" /></label>
      <label className="field"><span>Charges on day of month</span><input className="input num" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value)} placeholder="15" /></label>
      <div className="field"><span>Paid from</span><EnvelopeChips envs={data.envs.filter((e) => e.owner === 'me' && !e.goal)} value={envelopeId} onChange={setEnvelopeId} /></div>
      <button className="btn wide" disabled={!name.trim() || !num(amount) || num(day) < 1 || num(day) > 31} onClick={async () => {
        await db.subs.add({ id: uid(), name: name.trim(), amount: num(amount), day: num(day), envelopeId, active: true })
        toast('Subscription added'); done()
      }}>Add subscription</button>
    </div>
  )
}

/* ---------- debts ---------- */

function Debts({ data, onNew }: { data: Data; onNew: () => void }) {
  const toast = useToast()
  const open = data.debts.filter((d) => !d.settledAt).sort((a, b) => a.date.localeCompare(b.date))
  const owedToMe = open.filter((d) => d.direction === 'theyOwe').reduce((s, d) => s + d.amount, 0)
  const iOwe = open.filter((d) => d.direction === 'iOwe').reduce((s, d) => s + d.amount, 0)
  const row = (d: Debt) => (
    <div key={d.id} className="between" style={{ padding: '8px 0' }}>
      <span><strong>{d.person}</strong><br /><span className="dim" style={{ fontSize: 13 }}>{fmtDate(d.date)}{d.note ? ` · ${d.note}` : ''}</span></span>
      <span className="row"><span className="num" style={{ fontSize: 14, color: d.direction === 'theyOwe' ? 'var(--good)' : 'var(--warn)' }}>{fmt(d.amount)}</span>
        <button className="btn small ghost" onClick={() => db.debts.update(d.id, { settledAt: new Date().toISOString() }).then(() => toast(d.direction === 'theyOwe' ? `${d.person} paid you back` : `Paid back ${d.person}`))}>Settled</button></span>
    </div>
  )
  return (
    <section className="section">
      <Head title="Debts" action="Add" onAction={onNew} />
      {open.length === 0 ? <p className="empty-note">Lent someone money or borrowed some? Keep it here so nobody forgets.</p> : (
        <div className="card">
          <div className="deck-actions" style={{ marginTop: 0, marginBottom: 8 }}>
            <div><span className="dim" style={{ fontSize: 13 }}>Owed to you</span><div className="num" style={{ color: 'var(--good)' }}>{fmt(owedToMe)}</div></div>
            <div><span className="dim" style={{ fontSize: 13 }}>You owe</span><div className="num" style={{ color: 'var(--warn)' }}>{fmt(iOwe)}</div></div>
          </div>
          {open.map(row)}
        </div>
      )}
    </section>
  )
}

function DebtForm({ done }: { done: () => void }) {
  const toast = useToast()
  const [direction, setDirection] = useState<Debt['direction']>('theyOwe')
  const [person, setPerson] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  return (
    <div className="stack">
      <div className="seg">
        <button aria-pressed={direction === 'theyOwe'} onClick={() => setDirection('theyOwe')}>They owe me</button>
        <button aria-pressed={direction === 'iOwe'} onClick={() => setDirection('iOwe')}>I owe them</button>
      </div>
      <label className="field"><span>Who</span><input className="input" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Arman" /></label>
      <label className="field"><span>Amount</span><input className="input num" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="5000" /></label>
      <label className="field"><span>For what (optional)</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Taxi to the airport" /></label>
      <button className="btn wide" disabled={!person.trim() || !num(amount)} onClick={async () => {
        await db.debts.add({ id: uid(), person: person.trim(), amount: num(amount), direction, date: new Date().toISOString(), note: note.trim() || undefined })
        toast('Debt saved'); done()
      }}>Save debt</button>
    </div>
  )
}

/* ---------- no-spend calendar ---------- */

function Calendar({ data }: { data: Data }) {
  const now = new Date()
  const from = new Date(now.getFullYear(), now.getMonth(), 1)
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const spend = dailySpend(data.txs, from, to)
  const ns = noSpendDays(data.txs, from, to)
  const dailyPlan = data.envs.filter((e) => e.daily).reduce((s, e) => s + planOf(e, data), 0) / 30 || 1000
  const first = data.txs.reduce((min, t) => Math.min(min, new Date(t.date).getTime()), Infinity)
  const lead = (from.getDay() + 6) % 7 // Monday first
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const cells = []
  for (let k = 0; k < lead; k++) cells.push(<div key={`p${k}`} className="d pre" />)
  for (let day = 1; day <= days; day++) {
    const d = new Date(now.getFullYear(), now.getMonth(), day)
    const v = spend.get(d.toDateString()) ?? 0
    const isToday = d.toDateString() === now.toDateString()
    const future = d > now && !isToday
    const untracked = d.getTime() + 86_400_000 <= first
    const cls = future || untracked ? 'future' : v === 0 ? (isToday ? '' : 'zero') : v <= dailyPlan ? 'l1' : v <= dailyPlan * 2 ? 'l2' : 'l3'
    cells.push(<div key={day} className={`d ${cls}${isToday ? ' today' : ''}`} title={v ? fmt(v) : 'No spending'} aria-label={`${day}: ${future ? 'upcoming' : v ? fmt(v) : 'no spending'}`}>{day}</div>)
  }
  return (
    <section className="section">
      <div className="between"><h2>{now.toLocaleDateString('en-GB', { month: 'long' })}</h2><span className="muted" style={{ fontSize: 14 }}>{ns.days} no-spend {ns.days === 1 ? 'day' : 'days'}{ns.current >= 2 ? ` · ${ns.current} in a row` : ''}</span></div>
      <div className="cal">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, k) => <div key={k} className="dow" aria-hidden>{x}</div>)}
        {cells}
      </div>
      <p className="dim" style={{ fontSize: 13, margin: '10px 0 0' }}>Green days cost you nothing. Darker pink means a bigger day. Class spending doesn't count.</p>
    </section>
  )
}

/* ---------- badges ---------- */

function Badges({ data }: { data: Data }) {
  const toast = useToast()
  const earned = earnedBadges(data)
  const n = BADGES.filter((b) => earned[b.id]).length
  return (
    <section className="section">
      <div className="between"><h2>Badges</h2><span className="muted num" style={{ fontSize: 14 }}>{n} / {BADGES.length}</span></div>
      <div className="badges">
        {BADGES.map((b) => (
          <button key={b.id} className={`badge-tile${earned[b.id] ? '' : ' locked'}`} onClick={() => toast(earned[b.id] ? `${b.name}: unlocked ${fmtDate(earned[b.id])}` : b.hint)} aria-label={`${b.name}. ${earned[b.id] ? 'Unlocked' : b.hint}`}>
            <span aria-hidden>{b.emoji}</span>{b.name}
          </button>
        ))}
      </div>
    </section>
  )
}
