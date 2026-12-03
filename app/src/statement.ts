import { db, getSetting, uid, type Tx } from './db'
import { applyRule, suggestFor } from './logic'
import { parseStatement, type StatementRow } from './parse'

/** Read a PDF into text lines, rebuilding rows from text items that share a baseline. */
export async function pdfLines(file: File): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  const lines: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const rows: { y: number; items: { x: number; s: string }[] }[] = []
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue
      const x = it.transform[4], y = it.transform[5]
      const row = rows.find((r) => Math.abs(r.y - y) < 3)
      if (row) row.items.push({ x, s: it.str }); else rows.push({ y, items: [{ x, s: it.str }] })
    }
    rows.sort((a, b) => b.y - a.y)
    for (const r of rows) lines.push(r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim())
  }
  return lines
}

export interface ImportResult { rows: number; added: number; duplicates: number; transfers: number; autoSorted: number; older: number; from?: string; to?: string }

const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString()

/** Turn statement rows into transactions, skipping ones already captured from notifications. */
export async function importRows(rows: StatementRow[]): Promise<ImportResult> {
  const existing = await db.txs.toArray()
  const used = new Set<string>()
  const res: ImportResult = { rows: rows.length, added: 0, duplicates: 0, transfers: 0, autoSorted: 0, older: 0 }
  const fresh: Tx[] = []
  // starting balances already include everything before tracking began — importing it would count it twice
  const start = await trackingStart(existing)
  for (const r of rows) {
    if (start && new Date(r.date) < start) { res.older++; continue }
    const type = r.fromOtherBank ? 'transfer' : r.direction === 'in' ? 'income' : 'expense'
    const twin = existing.find((t) => !used.has(t.id) && t.amount === r.amount && sameDay(t.date, r.date)
      && (t.type === type || (type === 'transfer' && t.type === 'income'))
      && (t.accountId === 'kaspi' || t.toAccountId === 'kaspi'))
    if (twin) { used.add(twin.id); res.duplicates++; continue }
    const base = { id: uid(), date: r.date, amount: r.amount, source: 'statement' as const, raw: `${r.operation} ${r.detail}`.trim() }
    if (type === 'transfer') { fresh.push({ ...base, type, status: 'done', accountId: 'bcc', toAccountId: 'kaspi', merchant: 'BCC → Kaspi' }); res.transfers++; continue }
    const tx: Tx = { ...base, type, status: 'inbox', accountId: 'kaspi', merchant: r.detail || r.operation }
    if (type === 'expense') {
      const rule = await suggestFor(tx.merchant)
      if (rule && rule.hits >= 3) { applyRule(tx, rule); res.autoSorted++ }
    }
    fresh.push(tx)
  }
  await db.txs.bulkAdd(fresh)
  res.added = fresh.length
  const dates = rows.map((r) => r.date).sort()
  res.from = dates[0]; res.to = dates[dates.length - 1]
  return res
}

/** Day the user entered starting balances (saved at onboarding; older installs: first recorded transaction). */
async function trackingStart(existing: Tx[]) {
  const saved = await getSetting<string | null>('trackingStart', null)
  const first = saved ?? existing.reduce<string | null>((min, t) => (!min || t.date < min ? t.date : min), null)
  if (!first) return null
  const d = new Date(first)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export async function importKaspiStatement(file: File): Promise<ImportResult> {
  const lines = await pdfLines(file)
  const rows = parseStatement(lines)
  if (!rows.length) throw new Error("Couldn't find any operations in this PDF. Is it a Kaspi Gold statement?")
  return importRows(rows)
}
