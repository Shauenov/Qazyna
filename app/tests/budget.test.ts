import assert from 'node:assert/strict'
import { allocate, effectivePlan, incomeArrived, incomeDue, lastOccurrence, nextPayday, period } from '../src/budget.ts'

const envs = [
  { id: 'emergency', plan: 20000, planType: 'fixed' as const },
  { id: 'food', plan: 40, planType: 'percent' as const },
  { id: 'fun', plan: 25, planType: 'percent' as const },
  { id: 'buffer', plan: 0 },
]
// fixed first, then percents of the rest, remainder to buffer
let r = allocate(100000, envs)
assert.deepEqual(r, { emergency: 20000, food: 32000, fun: 20000, buffer: 28000 })
// second income in the same period: emergency already got its 20 000
r = allocate(30000, envs, new Map([['emergency', 20000]]))
assert.deepEqual(r, { emergency: 0, food: 12000, fun: 7500, buffer: 10500 })
// income smaller than the fixed amounts
r = allocate(15000, envs)
assert.deepEqual(r, { emergency: 15000, food: 0, fun: 0, buffer: 0 })
// percents over 100 never hand out more than there is
r = allocate(10000, [{ id: 'a', plan: 80, planType: 'percent' }, { id: 'b', plan: 80, planType: 'percent' }, { id: 'buffer', plan: 0 }])
assert.equal(r.a + r.b + r.buffer, 10000)
// totals always add up
for (const inc of [0, 1, 999, 64321, 123457]) assert.equal(Object.values(allocate(inc, envs)).reduce((s, v) => s + v, 0), inc)

assert.equal(effectivePlan(envs[1], envs, 100000), 32000)
assert.equal(effectivePlan(envs[0], envs, 100000), 20000)

assert.equal(nextPayday(new Date(2026, 0, 31), 31).getDate(), 28) // Feb has no 31st
const last = lastOccurrence(22, new Date(2026, 11, 3))
assert.equal(last.getMonth(), 10); assert.equal(last.getDate(), 22)
assert.equal(lastOccurrence(3, new Date(2026, 11, 3, 12)).getMonth(), 11)

/* ---------- period ---------- */
const D = (m: number, d: number, h = 12) => new Date(2026, m, d, h)
// normal: distributed on the 22nd → runs to the next 22nd
let p = period(D(10, 22).toISOString(), 22, D(11, 3))
assert.equal(p.nextPay.getMonth(), 11); assert.equal(p.nextPay.getDate(), 22); assert.equal(p.daysLeft, 19)
// income late by 2 days: still waiting, 1 day left, no roll-over
p = period(D(10, 22).toISOString(), 22, D(11, 24))
assert.equal(p.daysLeft, 1); assert.equal(p.start.getMonth(), 10)
// never distributed for weeks: rolls over to the latest usual day instead of sticking at "1 day"
p = period(D(9, 22).toISOString(), 22, D(11, 3))
assert.equal(p.start.getMonth(), 10); assert.equal(p.start.getDate(), 22); assert.ok(p.daysLeft > 1)
// no start saved: last usual day
p = period(null, 22, D(11, 3))
assert.equal(p.start.getMonth(), 10); assert.equal(p.start.getDate(), 22)
// no main income: calendar month
p = period(null, null, D(11, 3))
assert.equal(p.start.getDate(), 1); assert.equal(p.nextPay.getMonth(), 0)
// elapsed stays within 0..1
for (const now of [D(10, 1), D(11, 3), D(11, 30)]) { const q = period(D(10, 22).toISOString(), 22, now); assert.ok(q.elapsed >= 0 && q.elapsed <= 1) }

/* ---------- expected income ---------- */
const src = { id: 's', amount: 50000, day: 22, accountId: 'bcc' }
const now = D(10, 25)
assert.equal(incomeDue(src, [], now), true, 'due when nothing arrived')
assert.equal(incomeDue(src, [], D(10, 20)), false, 'not due long after (last occurrence a month back, past window)')
assert.equal(incomeArrived(src, [{ type: 'income', date: D(10, 22).toISOString(), amount: 50000, sourceId: 's' }], now), true, 'labelled')
assert.equal(incomeArrived(src, [{ type: 'income', date: D(10, 23).toISOString(), amount: 51000, accountId: 'bcc' }], now), true, 'unlabelled, similar amount, same account')
assert.equal(incomeArrived(src, [{ type: 'income', date: D(10, 23).toISOString(), amount: 51000, accountId: 'kaspi' }], now), false, 'other account')
assert.equal(incomeArrived(src, [{ type: 'income', date: D(10, 23).toISOString(), amount: 5000, accountId: 'bcc' }], now), false, 'different amount')
assert.equal(incomeArrived(src, [{ type: 'income', date: D(10, 23).toISOString(), amount: 50000, sourceId: 'other' }], now), false, 'labelled as another source')
assert.equal(incomeArrived(src, [{ type: 'income', date: D(9, 22).toISOString(), amount: 50000, sourceId: 's' }], now), false, 'last month does not count')
assert.equal(incomeArrived(src, [{ type: 'income', date: D(10, 23).toISOString(), amount: 50000, accountId: 'bcc', passthrough: true }], now), false, 'pass-through is not income')
// usual day 30, today the 2nd: last occurrence is last month's 30th → still due
assert.equal(incomeDue({ ...src, day: 30 }, [], D(11, 2)), true)

// started tracking after the usual day: that money was in the starting balance, no reminder
assert.equal(incomeDue(src, [], now, 12, D(10, 24)), false)
assert.equal(incomeDue(src, [], now, 12, D(10, 1)), true)

// next payday after the money actually arrived
const np = (m: number, d: number) => { const x = nextPayday(D(m, d), 20); return `${x.getMonth()}-${x.getDate()}` }
assert.equal(np(10, 20), '11-20', 'on time')
assert.equal(np(11, 3), '11-20', 'late: 3 Dec for the 20 Nov payment → 20 Dec')
assert.equal(np(10, 18), '11-20', 'early: 18 Nov → 20 Dec')
assert.equal(np(10, 25), '11-20', 'a few days late')
p = period(D(11, 3).toISOString(), 20, D(11, 3, 13))
assert.equal(p.daysLeft, 17)

console.log('budget tests passed')
