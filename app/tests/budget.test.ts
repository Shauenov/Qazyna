import assert from 'node:assert/strict'
import { allocate, effectivePlan, lastOccurrence, nextPayday } from '../src/budget.ts'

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
console.log('budget tests passed')
