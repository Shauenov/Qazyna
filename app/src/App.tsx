import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { seedIfEmpty } from './db'
import { fmt, intakeFromHash } from './logic'
import ClassFund from './screens/ClassFund'
import Home from './screens/Home'
import Inbox from './screens/Inbox'
import More from './screens/More'
import Onboarding from './screens/Onboarding'
import { SheetsHost, useSheets } from './sheets'
import { IconClass, IconHome, IconInbox, IconMore, IconPlus, ToastHost, useData, useToast, type Data } from './ui'

// one notification URL must create one transaction, even if effects re-run
const handledIntakes = new Set<string>()

type Route ='home' | 'inbox' | 'class' | 'more'
const routeOf = (h: string): Route => (['inbox', 'class', 'more'].find((r) => h.startsWith(`#/${r}`)) as Route) ?? 'home'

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
    const on = () => setHash(location.hash)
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
  const Screen = { home: Home, inbox: Inbox, class: ClassFund, more: More }[route]

  return (
    <>
      <AnimatePresence mode="wait">
        <motion.main key={route} className="app" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
          <Screen data={data} />
        </motion.main>
      </AnimatePresence>
      <nav className="nav" aria-label="Main">
        <a href="#/" aria-current={route === 'home' ? 'page' : undefined}><IconHome />Home</a>
        <a href="#/inbox" aria-current={route === 'inbox' ? 'page' : undefined}><IconInbox />Inbox{inbox > 0 && <span className="badge">{inbox}</span>}</a>
        <button className="fab" onClick={() => openAdd()} aria-label="Add"><IconPlus /></button>
        <a href="#/class" aria-current={route === 'class' ? 'page' : undefined}><IconClass />Class</a>
        <a href="#/more" aria-current={route === 'more' ? 'page' : undefined}><IconMore />More</a>
      </nav>
    </>
  )
}
