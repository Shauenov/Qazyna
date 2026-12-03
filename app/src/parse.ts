/**
 * Pure parsers for bank texts (no DB, no DOM) so they can be unit-tested with plain Node.
 *
 * Kaspi Gold push, as seen on a real phone:
 *   title: "Kaspi Gold"
 *   text:  "Пополнение: 120 000 ₸\nС карты другого банка\nДоступно: 345 678,90 ₸"
 * MacroDroid may also hand the text over with the line breaks collapsed into spaces.
 *
 * Kaspi does NOT pop up notifications for Kaspi QR payments, transfers to Kaspi clients,
 * the Payments service or Kaspi Shop orders — those only come in via the statement import.
 */

export type Kind = 'purchase' | 'transfer' | 'topup' | 'withdrawal' | 'payment' | 'other'

export interface Parsed {
  amount: number
  direction: 'in' | 'out'
  kind: Kind
  merchant?: string
  /** balance shown in the notification ("Доступно") */
  available?: number
  /** "С карты другого банка" — in this app that means a move from BCC */
  fromOtherBank?: boolean
}

const AMOUNT = String.raw`(\d{1,3}(?:[   ]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(?:₸|тг\.?|kzt|т\.?(?=\s|$))`

export const toNumber = (int: string, frac?: string) => Number(int.replace(/[   ]/g, '') + (frac ? `.${frac}` : ''))

function kindOf(label: string): { kind: Kind; direction: 'in' | 'out' } {
  const l = label.toLowerCase()
  if (/пополнени|поступлени|зачислени|получен|входящ|вам перев|кешбэк|cashback|возврат|бонус/.test(l)) return { kind: 'topup', direction: 'in' }
  if (/покупк|purchase/.test(l)) return { kind: 'purchase', direction: 'out' }
  if (/перевод|transfer/.test(l)) return { kind: 'transfer', direction: 'out' }
  if (/снят|withdraw/.test(l)) return { kind: 'withdrawal', direction: 'out' }
  if (/оплат|платеж|платёж|списани|payment/.test(l)) return { kind: 'payment', direction: 'out' }
  return { kind: 'other', direction: 'out' }
}

const NOISE = /^(kaspi(\.kz)?( gold)?|bcc(\.kz)?|банк центркредит|сейчас|now)$/i

export function parseNotification(text: string, title = ''): Parsed | null {
  const amountRe = new RegExp(AMOUNT, 'i')
  let body = text.replace(/\r/g, '')

  // balance: "Доступно: 345 678,90 ₸" / "Баланс: ..." — remember it, then drop it
  let available: number | undefined
  const av = body.match(new RegExp(String.raw`(доступно|баланс|остаток)\s*:?\s*` + AMOUNT, 'i'))
  if (av) { available = Math.round(toNumber(av[2], av[3])); body = body.replace(av[0], '\n') }

  const m = body.match(amountRe)
  if (!m || m.index === undefined) return null
  const amount = Math.round(toNumber(m[1], m[2]))
  if (!amount) return null

  const label = body.slice(0, m.index).replace(/[:\-–—]+\s*$/, '').trim()
  const after = body.slice(m.index + m[0].length)
  const { kind, direction } = kindOf(label || `${title} ${body}`)

  const detail = after
    .split(/\n+/)
    .map((s) => s.replace(/^[\s:•|,.-]+|[\s:•|,-]+$/g, '').trim())
    .filter((s) => s && !NOISE.test(s))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

  const fromOtherBank = direction === 'in' && /с карты другого банка|из другого банка|from another bank/i.test(detail + ' ' + label)
  // a leftover word from the label (e.g. "Покупка" when text had no colon) is not a merchant
  const merchant = detail && !fromOtherBank ? detail.slice(0, 48) : undefined
  return { amount, direction, kind, merchant, available, fromOtherBank: fromOtherBank || undefined }
}

/* ---------- Kaspi Gold statement (PDF → text lines) ----------
 * Statement rows look like:  "01.12.25  - 2 350,00 ₸  Покупка  MAGNUM CASH&CARRY"
 *                            "28.11.25  + 120 000,00 ₸  Пополнение  С карты другого банка"
 * Text extraction may split a row into pieces; rows are re-joined by the caller per line.
 */

export interface StatementRow {
  date: string // ISO, noon local
  amount: number
  direction: 'in' | 'out'
  kind: Kind
  operation: string
  detail: string
  fromOtherBank?: boolean
}

const ROW = new RegExp(String.raw`^(\d{2})\.(\d{2})\.(\d{2,4})\s+([+\-−–])\s*` + AMOUNT + String.raw`\s+(\S+)\s*(.*)$`, 'i')

export function parseStatementLine(line: string): StatementRow | null {
  const m = line.replace(/\s+/g, ' ').trim().match(ROW)
  if (!m) return null
  const [, dd, mm, yy, sign, int, frac, operation, rest] = m
  const year = yy.length === 2 ? 2000 + Number(yy) : Number(yy)
  const date = new Date(year, Number(mm) - 1, Number(dd), 12).toISOString()
  const direction = sign === '+' ? 'in' : 'out'
  const { kind } = kindOf(operation)
  const detail = rest.trim()
  return {
    date, amount: Math.round(toNumber(int, frac)), direction, kind: direction === 'in' && kind !== 'topup' ? 'topup' : kind,
    operation, detail, fromOtherBank: direction === 'in' && /с карты другого банка|из другого банка/i.test(detail) ? true : undefined,
  }
}

export function parseStatement(lines: string[]): StatementRow[] {
  return lines.map(parseStatementLine).filter((r): r is StatementRow => !!r)
}
