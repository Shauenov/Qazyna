// Runs the same PDF → lines → rows pipeline as src/statement.ts, on a generated Kaspi-style PDF.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { parseStatement } from '../src/parse.ts'

const file = process.argv[2]
const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)) }).promise
const lines: string[] = []
for (let p = 1; p <= doc.numPages; p++) {
  const content = await (await doc.getPage(p)).getTextContent()
  const rows: { y: number; items: { x: number; s: string }[] }[] = []
  for (const it of content.items as { str: string; transform: number[] }[]) {
    if (!it.str?.trim()) continue
    const row = rows.find((r) => Math.abs(r.y - it.transform[5]) < 3)
    if (row) row.items.push({ x: it.transform[4], s: it.str }); else rows.push({ y: it.transform[5], items: [{ x: it.transform[4], s: it.str }] })
  }
  rows.sort((a, b) => b.y - a.y)
  for (const r of rows) lines.push(r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim())
}
const parsed = parseStatement(lines)
console.log(parsed.map((r) => `${r.date.slice(0, 10)} ${r.direction} ${r.amount} ${r.kind} ${r.detail}${r.fromOtherBank ? ' [BCC]' : ''}`).join('\n'))
assert.equal(parsed.length, 5)
assert.equal(parsed[0].fromOtherBank, true)
assert.equal(parsed[1].detail, 'MAGNUM CASH&CARRY')
assert.equal(parsed[4].direction, 'in')
console.log('statement pipeline passed')
