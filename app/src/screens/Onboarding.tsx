import { motion } from 'framer-motion'
import { useState } from 'react'
import { db, uid, setSetting } from '../db'
import { fmt } from '../logic'
import type { Data } from '../ui'
import { IncomeEditor } from '../settings'

const num = (s?: string) => Number((s ?? '').replace(/\D/g, '')) || 0

export default function Onboarding({ data }: { data: Data }) {
  const [step, setStep] = useState(0)
  const [acc, setAcc] = useState<Record<string, string>>({})
  const [env, setEnv] = useState<Record<string, string>>({})
  const [payday, setPayday] = useState('')
  const accTotal = data.accounts.reduce((s, a) => s + num(acc[a.id]), 0)
  const envTotal = data.envs.reduce((s, e) => s + num(env[e.id]), 0)

  async function finish() {
    const date = new Date().toISOString()
    await db.transaction('rw', db.accounts, db.txs, db.settings, async () => {
      for (const a of data.accounts) await db.accounts.update(a.id, { opening: num(acc[a.id]) })
      for (const e of data.envs) if (num(env[e.id])) await db.txs.add({ id: uid(), date, type: 'opening', amount: num(env[e.id]), status: 'done', source: 'manual', envelopeId: e.id })
      if (payday) await setSetting('periodStart', new Date(payday + 'T09:00').toISOString())
      await setSetting('onboarded', true)
      await setSetting('trackingStart', date)
    })
  }

  const steps = [
    <>
      <div style={{ fontSize: 56 }} aria-hidden>🌙</div>
      <h1 style={{ fontSize: 30, lineHeight: 1.15 }}>Every tenge gets a job.</h1>
      <p className="muted">Qazyna keeps your envelopes, your class fund and your Kaspi spending in one place. Everything stays on this phone.</p>
      <button className="btn wide" onClick={() => setStep(1)}>Set up in 2 minutes</button>
    </>,
    <>
      <h1>What's in your accounts right now?</h1>
      <p className="muted">Check your bank apps. For BCC, add up all sectors, class money included.</p>
      {data.accounts.map((a) => (
        <label key={a.id} className="field"><span>{a.emoji} {a.name}</span><input className="input num" inputMode="numeric" placeholder="0" value={acc[a.id] ?? ''} onChange={(e) => setAcc({ ...acc, [a.id]: e.target.value })} /></label>
      ))}
      <div className="between"><span className="muted">Total</span><span className="num">{fmt(accTotal)}</span></div>
      <button className="btn wide" onClick={() => setStep(2)}>Next</button>
    </>,
    <>
      <h1>And in each envelope?</h1>
      <p className="muted">Your BCC sectors map to these. Class money goes to Class: Spend and Class: Reserve.</p>
      {data.envs.map((e) => (
        <label key={e.id} className="field"><span>{e.emoji} {e.name}</span><input className="input num" inputMode="numeric" placeholder="0" value={env[e.id] ?? ''} onChange={(ev) => setEnv({ ...env, [e.id]: ev.target.value })} /></label>
      ))}
      <div className="between"><span className="muted">Envelopes / accounts</span><span className="num" style={{ color: envTotal === accTotal ? 'var(--good)' : undefined }}>{fmt(envTotal)} / {fmt(accTotal)}</span></div>
      {envTotal !== accTotal && <p className="dim" style={{ fontSize: 13, margin: 0 }}>{envTotal < accTotal ? `${fmt(accTotal - envTotal)} will show as not in any envelope. You can give it a job later.` : 'Envelopes hold more than your accounts. Double-check the numbers.'}</p>}
      <button className="btn wide" onClick={() => setStep(3)}>Next</button>
    </>,
    <>
      <h1>Where does your money come from?</h1>
      <p className="muted">Add each regular income: amount and the day it usually arrives. Mark one as main — your budget runs from one main payday to the next.</p>
      <IncomeEditor data={data} />
      <button className="btn wide" onClick={() => setStep(4)}>Next</button>
    </>,
    <>
      <h1>When did your main income last arrive?</h1>
      <p className="muted">This sets how many days the money has to last. Envelope plans start from a simple template — change them any time in Settings.</p>
      <input className="input" type="date" value={payday} onChange={(e) => setPayday(e.target.value)} aria-label="Last main income date" />
      <button className="btn wide" onClick={finish}>Start</button>
      <button className="link" onClick={finish}>Skip, use its usual day</button>
    </>,
  ]

  return (
    <div className="app" style={{ paddingBottom: 40 }}>
      <div className="row" style={{ gap: 6, marginBottom: 28 }} aria-label={`Step ${step + 1} of ${steps.length}`}>
        {steps.map((_, i) => <i key={i} style={{ flex: 1, height: 4, borderRadius: 4, background: i <= step ? 'var(--milk)' : 'var(--line)' }} />)}
      </div>
      <motion.div key={step} className="stack" style={{ gap: 18 }} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.25 }}>
        {steps[step]}
        {step > 0 && <button className="link" onClick={() => setStep(step - 1)}>Back</button>}
      </motion.div>
    </div>
  )
}
