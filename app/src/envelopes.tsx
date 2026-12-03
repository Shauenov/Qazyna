import { Reorder, useDragControls } from 'framer-motion'
import { useEffect, useState, type CSSProperties } from 'react'
import { db, uid, type Envelope } from './db'
import { envelopeBalances, fmt } from './logic'
import { Sheet, useToast, type Data } from './ui'

/** Envelopes the code relies on by id: they can be edited but not removed. */
const SYSTEM = new Set(['emergency', 'buffer', 'class-spend', 'class-reserve'])

const COLORS = ['#3FD0B4', '#F5B53D', '#FF6F91', '#B28DFF', '#4FA8FF', '#C9B79C', '#A6E36A', '#FF8A5B', '#5CC48A', '#E879F9', '#FACC15', '#94A3B8']
const EMOJI = ['🛡️', '🍜', '🛍️', '🎁', '🚀', '🧩', '🚕', '🏠', '📱', '💊', '🎮', '📚', '☕', '👕', '💇', '🎬', '✈️', '🐾', '💡', '🧾', '🏋️', '🎵', '💻', '❤️']

/** Personal envelopes in Home order, drag the handle to reorder. */
export function EnvelopeEditor({ data }: { data: Data }) {
  const mine = data.envs.filter((e) => e.owner === 'me' && !e.goal)
  const [items, setItems] = useState(mine)
  const [edit, setEdit] = useState<Envelope | 'new' | null>(null)
  const bal = envelopeBalances(data.txs)
  const key = mine.map((e) => `${e.id}:${e.order}:${e.name}:${e.emoji}:${e.color}:${e.plan}`).join('|')
  useEffect(() => setItems(mine), [key]) // eslint-disable-line react-hooks/exhaustive-deps

  async function saveOrder() {
    await db.transaction('rw', db.envelopes, async () => {
      for (const [i, e] of items.entries()) if (e.order !== i) await db.envelopes.update(e.id, { order: i })
    })
  }

  return (
    <>
      <Reorder.Group axis="y" values={items} onReorder={setItems} className="env-list">
        {items.map((e) => <EnvRow key={e.id} env={e} balance={bal.get(e.id) ?? 0} onEdit={() => setEdit(e)} onDrop={saveOrder} />)}
      </Reorder.Group>
      <div className="between" style={{ marginTop: 8 }}>
        <button className="btn ghost small" onClick={() => setEdit('new')}>+ New envelope</button>
        <span className="muted" style={{ fontSize: 13 }}>Plan total <span className="num">{fmt(items.reduce((s, e) => s + e.plan, 0))}</span></span>
      </div>
      <h3 style={{ margin: '18px 0 6px' }}>Class</h3>
      {data.envs.filter((e) => e.owner === 'class').map((e) => (
        <button key={e.id} className="env-row static" onClick={() => setEdit(e)} style={{ '--c': e.color } as CSSProperties}>
          <span className="env-dot" aria-hidden>{e.emoji}</span>
          <span className="env-name">{e.name}<small>{e.plan}% of class income</small></span>
          <span className="num muted" style={{ fontSize: 14 }}>{fmt(bal.get(e.id) ?? 0)}</span>
        </button>
      ))}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'New envelope' : 'Edit envelope'}>
        {edit && <EnvForm data={data} env={edit === 'new' ? undefined : edit} balance={edit === 'new' ? 0 : bal.get(edit.id) ?? 0} done={() => setEdit(null)} />}
      </Sheet>
    </>
  )
}

function EnvRow({ env, balance, onEdit, onDrop }: { env: Envelope; balance: number; onEdit: () => void; onDrop: () => void }) {
  const controls = useDragControls()
  return (
    <Reorder.Item
      value={env}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      className="env-row"
      style={{ '--c': env.color } as CSSProperties}
      whileDrag={{ scale: 1.03, boxShadow: '0 12px 30px rgba(0,0,0,.45)', zIndex: 5 }}
      layout
    >
      <button className="env-main" onClick={onEdit}>
        <span className="env-dot" aria-hidden>{env.emoji}</span>
        <span className="env-name">{env.name}<small>{fmt(env.plan)} per payday{env.daily ? ' · daily' : ''}</small></span>
        <span className={`num${balance < 0 ? ' neg' : ''}`} style={{ fontSize: 14 }}>{fmt(balance)}</span>
      </button>
      <span className="drag-handle" onPointerDown={(e) => controls.start(e)} aria-label={`Drag to reorder ${env.name}`} role="button" tabIndex={0}>
        <svg viewBox="0 0 24 24" aria-hidden><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
      </span>
    </Reorder.Item>
  )
}

function EnvForm({ data, env, balance, done }: { data: Data; env?: Envelope; balance: number; done: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(env?.name ?? '')
  const [emoji, setEmoji] = useState(env?.emoji ?? EMOJI[6])
  const [color, setColor] = useState(env?.color ?? COLORS[7])
  const [plan, setPlan] = useState(String(env?.plan ?? ''))
  const [daily, setDaily] = useState(env?.daily ?? false)
  const [ask, setAsk] = useState(env?.leftover === 'ask')
  const [confirm, setConfirm] = useState(false)
  const isClass = env?.owner === 'class'
  const used = env ? data.txs.some((t) => t.envelopeId === env.id || t.toEnvelopeId === env.id || t.allocations?.some((a) => a.envelopeId === env.id)) : false

  async function save() {
    const patch = { name: name.trim(), emoji: emoji.trim() || '•', color, plan: Number(plan.replace(/\D/g, '')) || 0, daily, leftover: ask ? 'ask' as const : 'keep' as const }
    if (env) await db.envelopes.update(env.id, patch)
    else {
      const order = data.envs.filter((e) => e.owner === 'me' && !e.goal).length
      await db.envelopes.add({ id: uid(), owner: 'me', order, ...patch })
    }
    toast(env ? 'Envelope saved' : 'Envelope created')
    done()
  }
  async function remove() {
    if (!env) return
    if (used) await db.envelopes.update(env.id, { archived: true })
    else await db.envelopes.delete(env.id)
    toast(used ? `${env.name} archived. Its history stays` : `${env.name} deleted`)
    done()
  }

  return (
    <div className="stack">
      <div className="env-preview" style={{ '--c': color } as CSSProperties}>
        <span className="env-dot big" aria-hidden>{emoji}</span>
        <strong>{name || 'New envelope'}</strong>
      </div>
      <label className="field"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Transport" maxLength={24} /></label>
      <div className="field"><span>Icon</span>
        <div className="emoji-grid">{EMOJI.map((x) => <button key={x} aria-pressed={emoji === x} onClick={() => setEmoji(x)} aria-label={`Icon ${x}`}>{x}</button>)}</div>
        <input className="input" style={{ marginTop: 8 }} value={emoji} onChange={(e) => setEmoji([...e.target.value].slice(-2).join(''))} aria-label="Or type any emoji" placeholder="Or type any emoji" />
      </div>
      <div className="field"><span>Colour</span>
        <div className="swatches">{COLORS.map((c) => <button key={c} aria-pressed={color === c} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Colour ${c}`} />)}</div>
      </div>
      <label className="field"><span>{isClass ? 'Share of class income, %' : 'Plan per payday'}</span><input className="input num" inputMode="numeric" value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="0" /></label>
      {!isClass && (
        <>
          <label className="toggle"><span>Counts toward “Safe to spend today”</span><input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} /></label>
          <label className="toggle"><span>At payday, offer to move what's left to Emergency Fund</span><input type="checkbox" checked={ask} onChange={(e) => setAsk(e.target.checked)} /></label>
        </>
      )}
      <button className="btn wide" disabled={!name.trim()} onClick={save}>{env ? 'Save' : 'Create envelope'}</button>
      {env && !SYSTEM.has(env.id) && (
        balance !== 0
          ? <p className="dim" style={{ fontSize: 13, margin: 0 }}>To remove {env.name}, first move its {fmt(balance)} to another envelope.</p>
          : confirm
            ? <button className="btn wide" style={{ background: 'var(--warn)' }} onClick={remove}>{used ? 'Tap again to archive' : 'Tap again to delete'}</button>
            : <button className="btn ghost wide" onClick={() => setConfirm(true)}>{used ? 'Archive envelope' : 'Delete envelope'}</button>
      )}
    </div>
  )
}
