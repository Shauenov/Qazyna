import assert from 'node:assert/strict'
import { parseNotification, parseStatementLine } from '../src/parse.ts'

const cases: [string, string, Partial<ReturnType<typeof parseNotification>>][] = [
  // real sample from the user's phone (multi-line)
  ['Пополнение: 120 000 ₸\nС карты другого банка\nДоступно: 345 678,90 ₸', 'Kaspi Gold', { amount: 120000, direction: 'in', kind: 'topup', fromOtherBank: true, available: 345679, merchant: undefined }],
  // same, lines collapsed by MacroDroid
  ['Пополнение: 120 000 ₸ С карты другого банка Доступно: 345 678,90 ₸', 'Kaspi Gold', { amount: 120000, direction: 'in', fromOtherBank: true, available: 345679 }],
  // likely purchase shape
  ['Покупка: 2 350 ₸\nMAGNUM CASH&CARRY\nДоступно: 12 000 ₸', 'Kaspi Gold', { amount: 2350, direction: 'out', kind: 'purchase', merchant: 'MAGNUM CASH&CARRY', available: 12000 }],
  ['Перевод: 1 500 ₸\nАйдар С.\nДоступно: 10 500 ₸', 'Kaspi Gold', { amount: 1500, direction: 'out', kind: 'transfer', merchant: 'Айдар С.' }],
  ['Пополнение: 3 000 ₸\nОт Арман К.\nДоступно: 13 500 ₸', 'Kaspi Gold', { amount: 3000, direction: 'in', fromOtherBank: undefined, merchant: 'От Арман К.' }],
  ['Покупка 990,50 тг YANDEX.GO', '', { amount: 991, direction: 'out', merchant: 'YANDEX.GO' }],
  ['Kaspi Gold\nПокупка: 12 990 ₸\nWildberries', '', { amount: 12990, kind: 'purchase', merchant: 'Wildberries' }],
]
for (const [text, title, exp] of cases) {
  const r = parseNotification(text, title)
  assert.ok(r, `parsed: ${text}`)
  for (const [k, v] of Object.entries(exp)) assert.deepEqual((r as Record<string, unknown>)[k], v, `${k} for ${JSON.stringify(text)} → ${JSON.stringify(r)}`)
}
assert.equal(parseNotification('Ваш код: 1234'), null)

const s1 = parseStatementLine('01.12.25  - 2 350,00 ₸  Покупка  MAGNUM CASH&CARRY')!
assert.equal(s1.amount, 2350); assert.equal(s1.direction, 'out'); assert.equal(s1.kind, 'purchase'); assert.equal(s1.detail, 'MAGNUM CASH&CARRY')
assert.equal(new Date(s1.date).getDate(), 1); assert.equal(new Date(s1.date).getMonth(), 11)
const s2 = parseStatementLine('28.11.25 + 120 000,00 ₸ Пополнение С карты другого банка')!
assert.equal(s2.direction, 'in'); assert.equal(s2.fromOtherBank, true)
const s3 = parseStatementLine('15.11.2025 - 1 000,00 ₸ Переводы Айдар С.')!
assert.equal(s3.kind, 'transfer'); assert.equal(s3.detail, 'Айдар С.')
assert.equal(parseStatementLine('Дата Сумма Операция Детали'), null)
console.log('parse tests passed')
