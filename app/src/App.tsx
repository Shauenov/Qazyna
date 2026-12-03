import { motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { seedIfEmpty, setSetting } from './db'
import { fmt, intakeFromHash } from './logic'
import ClassFund from './screens/ClassFund'
import Home from './screens/Home'
import Inbox from './screens/Inbox'
import More from './screens/More'
import Plan from './screens/Plan'
import Wrapped from './screens/Wrapped'
import Assign from './screens/Assign'
import { BADGES, earnedBadges } from './stats'
import Onboarding from './screens/Onboarding'
import { SheetsHost, useSheets } from './sheets'
import { todayKey } from './plan'
import { IconClass, IconHome, IconInbox, IconPlan, IconPlus, ToastHost, useData, useToast, type Data } from './ui'

// one notification URL must create one transaction, even if effects re-run
const handledIntakes = new Set<string>()

type Route = 'home' | 'inbox' | 'class' | 'plan' | 'more' | 'wrapped' | 'assign'
const routeOf = (h: string): Route => (['inbox', 'class', 'plan', 'more', 'wrapped', 'assign'].find((r) => h.startsWith(`#/${r}`)) as Route) ?? 'home'

export default function App() {
  const [ready, setReady] = useState(false)
  useEffect(() => { seedIfEmpty().then(() => setReady(true)) }, [])
  const data = useData()
  if (!ready || !data) return <div className="sky" />
  return (
    <ToastHost>
      <div className="sky" />
      {data.settings.onboarded ? <SheetsHost data={data}><Shell data={data} /></SheetsHost> : <Onboarding data={data} />}
    </ToastHost>
  )
}

function Shell({ data }: { data: Data }) {
  const [hash, setHash] = useState(location.hash)
  const { openAdd } = useSheets()
  const toast = useToast()
  const route = routeOf(hash)

  useEffect(() => {
    const on = () => {
      const next = location.hash
      // a new screen starts at the top, like a native app (sheets don't change the hash, so they keep scroll)
      setHash((prev) => { if (prev.split('?')[0] !== next.split('?')[0]) window.scrollTo(0, 0); return next })
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  // deep links: #/add (app shortcut) and #/intake?... (notification forwarding)
  useEffect(() => {
    if (hash.startsWith('#/add')) { history.replaceState(null, '', '#/'); setHash('#/'); openAdd() }
    if (hash.startsWith('#/intake') && !handledIntakes.has(hash)) {
      handledIntakes.add(hash)
      setTimeout(() => handledIntakes.delete(hash), 5000)
      intakeFromHash(hash).then((t) => {
        if (t) toast(`${fmt(t.amount)} ${t.status === 'inbox' ? 'added to Inbox' : 'sorted automatically'}`)
        location.replace('#/inbox')
      })
    }
  }, [hash, openAdd, toast])

  const inbox = data.txs.filter((t) => t.status === 'inbox').length
  const Screen = { home: Home, inbox: Inbox, class: ClassFund, plan: Plan, more: More, wrapped: Home, assign: Assign }[route]

  // badges: unlock once, celebrate with a toast
  const earned = earnedBadges(data)
  useEffect(() => {
    const fresh = BADGES.filter((b) => !earned[b.id] && b.test(data))
    if (!fresh.length) return
    const now = new Date().toISOString()
    setSetting('badges', { ...earned, ...Object.fromEntries(fresh.map((b) => [b.id, now])) })
    toast(`${fresh[0].emoji} Badge unlocked: ${fresh[0].name}${fresh.length > 1 ? ` +${fresh.length - 1}` : ''}`)
  }, [data, earned, toast])

  // streak: a day counts once the Inbox is empty while you're in the app
  const days = data.settings.streakDays as string[] | undefined
  const doneToday = days?.includes(todayKey()) ?? false
  useEffect(() => {
    if (inbox === 0 && !doneToday) setSetting('streakDays', [...(days ?? []).slice(-400), todayKey()])
  }, [inbox, doneToday]) // eslint-disable-line react-hooks/exhaustive-deps

  if (route === 'wrapped') return <Wrapped data={data} />

  return (
    <>
      {/* no exit animation to wait for: switching screens must never stall (e.g. while the app is in the background) */}
      <motion.main key={route === 'more' ? hash.split('?')[0] : route} className="app" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
        <Screen data={data} />
      </motion.main>
      <nav className="nav" aria-label="Main">
        {([['home', '#/', IconHome, 'Home'], ['inbox', '#/inbox', IconInbox, 'Inbox']] as const).map(([r, href, Icon, label]) => (
          <a key={r} href={href} aria-current={route === r ? 'page' : undefined} onClick={() => route !== r && navigator.vibrate?.(5)}>
            {route === r && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', damping: 26, stiffness: 380 }} />}
            <Icon />{label}{r === 'inbox' && inbox > 0 && <span className="badge">{inbox > 99 ? '99+' : inbox}</span>}
          </a>
        ))}
        <button className="fab" onClick={() => { navigator.vibrate?.(8); openAdd() }} aria-label="Add"><IconPlus /></button>
        {([['class', '#/class', IconClass, 'Class'], ['plan', '#/plan', IconPlan, 'Plan']] as const).map(([r, href, Icon, label]) => (
          <a key={r} href={href} aria-current={route === r ? 'page' : undefined} onClick={() => route !== r && navigator.vibrate?.(5)}>
            {route === r && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', damping: 26, stiffness: 380 }} />}
            <Icon />{label}
          </a>
        ))}
      </nav>
    </>
  )
}
