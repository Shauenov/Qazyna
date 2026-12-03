import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useState, type ReactNode } from 'react'
import { fmt, fmtDate } from '../logic'
import { BADGES, earnedBadges, periodBounds, wrapped } from '../stats'
import type { Data } from '../ui'

interface Slide { bg: string; body: ReactNode }

const pct = (a: number, b: number) => (b ? Math.round((a / b - 1) * 100) : 0)

export default function Wrapped({ data }: { data: Data }) {
  const which = location.hash.includes('which=current') ? 'current' : 'previous'
  const { from, to } = periodBounds(data, which)
  const w = wrapped(data, from, to)
  const earned = earnedBadges(data)
  const newBadges = BADGES.filter((b) => earned[b.id] && new Date(earned[b.id]) >= from && new Date(earned[b.id]) < to)
  const [i, setI] = useState(0)
  const close = () => { location.hash = '#/' }

  const slides: Slide[] = [
    {
      bg: 'linear-gradient(160deg, #2A1F6E, #0F1433 70%)',
      body: <>
        <p className="w-kicker">{which === 'current' ? 'This period so far' : 'Your period, wrapped'}</p>
        <h1 className="w-title">{w.label}</h1>
        <p className="w-sub">{which === 'current' ? `${w.totalDays} days since payday` : `${w.totalDays} days, payday to payday`}. Tap to go on.</p>
      </>,
    },
    {
      bg: 'linear-gradient(160deg, #5B1F4E, #0F1433 75%)',
      body: <>
        <p className="w-kicker">You spent</p>
        <div className="w-big">{fmt(w.spent)}</div>
        {w.prevSpent > 0
          ? <p className="w-sub">{w.spent <= w.prevSpent ? `${Math.abs(pct(w.spent, w.prevSpent))}% less than the same days of the period before. Well done.` : `${w.spent >= w.prevSpent * 2 ? `${(w.spent / w.prevSpent).toFixed(1)}×` : `${pct(w.spent, w.prevSpent)}%`} more than the same days of the period before.`}</p>
          : <p className="w-sub">{w.hasHistory ? 'Nothing was recorded in the same days of the period before.' : "Your first tracked period. Next time you'll see how it compares."}</p>}
        {w.income > 0 && <p className="w-sub">Out of {fmt(w.income)} that came in.</p>}
      </>,
    },
    ...(w.byEnvelope.length ? [{
      bg: 'linear-gradient(160deg, #1C4A5E, #0F1433 75%)',
      body: <>
        <p className="w-kicker">Where it went</p>
        <div className="w-bars">
          {w.byEnvelope.map((e, k) => (
            <div key={e.name} className="w-bar">
              <div className="between"><span>{e.emoji} {e.name}</span><span className="num">{fmt(e.spent)}</span></div>
              <div className="w-track"><motion.i style={{ background: e.color }} initial={{ width: 0 }} animate={{ width: `${(e.spent / w.byEnvelope[0].spent) * 100}%` }} transition={{ delay: 0.15 + k * 0.08, type: 'spring', damping: 20 }} /></div>
              {e.plan > 0 && <span className="w-note">{e.spent <= e.plan ? `within plan of ${fmt(e.plan)}` : `${fmt(e.spent - e.plan)} over plan`}</span>}
            </div>
          ))}
        </div>
      </>,
    }] : []),
    ...(w.topMerchant || w.biggest ? [{
      bg: 'linear-gradient(160deg, #6E4A1F, #0F1433 75%)',
      body: <>
        {w.topMerchant && <>
          <p className="w-kicker">Your regular spot</p>
          <div className="w-big w-word">{w.topMerchant.name}</div>
          <p className="w-sub">{w.topMerchant.visits} visits, {fmt(w.topMerchant.total)} in total.</p>
        </>}
        {w.biggest && <>
          <p className="w-kicker" style={{ marginTop: 34 }}>Biggest single purchase</p>
          <div className="w-mid">{fmt(w.biggest.amount)}</div>
          <p className="w-sub">{w.biggest.merchant || 'Unnamed'} on {fmtDate(w.biggest.date)}.</p>
        </>}
      </>,
    }] : []),
    {
      bg: 'linear-gradient(160deg, #1F5E4A, #0F1433 75%)',
      body: <>
        <p className="w-kicker">No-spend days</p>
        <div className="w-big">{w.noSpend.days}</div>
        <p className="w-sub">{w.noSpend.best >= 2 ? `Longest run: ${w.noSpend.best} days in a row.` : 'Days when you spent nothing on yourself.'}</p>
        {w.letGo > 0 && <p className="w-sub">And you let go of {fmt(w.letGo)} in wishes after cooling off.</p>}
      </>,
    },
    {
      bg: 'linear-gradient(160deg, #18605A, #0F1433 75%)',
      body: <>
        <p className="w-kicker">Emergency Fund</p>
        <div className="w-big">{w.emergencyIn >= 0 ? '+' : ''}{fmt(w.emergencyIn)}</div>
        <p className="w-sub">It now holds {fmt(w.emergencyNow)}. {w.emergencyNow >= 100_000 ? 'That is real peace of mind.' : 'Every payday makes it sturdier.'}</p>
      </>,
    },
    ...(w.classSpent > 0 || w.classEvents > 0 ? [{
      bg: 'linear-gradient(160deg, #3F5E1F, #0F1433 75%)',
      body: <>
        <p className="w-kicker">For your class</p>
        <div className="w-big">{fmt(w.classSpent)}</div>
        <p className="w-sub">{w.classEvents ? `${w.classEvents} ${w.classEvents === 1 ? 'event' : 'events'} done. ` : ''}Spent on the people you look after.</p>
      </>,
    }] : []),
    {
      bg: 'linear-gradient(160deg, #4A2A6E, #0F1433 75%)',
      body: <>
        <p className="w-kicker">{newBadges.length ? 'Badges unlocked' : 'Next period'}</p>
        {newBadges.length
          ? <div className="w-badges">{newBadges.map((b) => <div key={b.id}><span>{b.emoji}</span>{b.name}</div>)}</div>
          : <p className="w-sub" style={{ fontSize: 20 }}>Clear the Inbox daily, keep Food in plan, and feed the Emergency Fund first.</p>}
        <button className="btn" style={{ marginTop: 34 }} onClick={(e) => { e.stopPropagation(); close() }}>Done</button>
      </>,
    },
  ]

  const last = slides.length - 1
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || i === last) return
    const t = setTimeout(() => setI((x) => Math.min(last, x + 1)), 7000)
    return () => clearTimeout(t)
  }, [i, last])

  return (
    <div className="wrapped" onClick={(e) => { const left = e.clientX < window.innerWidth / 3; setI((x) => (left ? Math.max(0, x - 1) : Math.min(last, x + 1))) }}>
      <AnimatePresence initial={false}>
        <motion.div key={`bg${i}`} className="w-bg" style={{ background: slides[i].bg }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5 }} />
      </AnimatePresence>
      <div className="w-progress">{slides.map((_, k) => <i key={k}><b style={{ width: k < i || (k === i && i === last) ? '100%' : k === i ? undefined : 0 }} className={k === i && i !== last ? 'run' : ''} /></i>)}</div>
      <button className="w-close" aria-label="Close" onClick={(e) => { e.stopPropagation(); close() }}>✕</button>
      <AnimatePresence mode="wait">
        <motion.div key={i} className="w-slide" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}>
          {slides[i].body}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
