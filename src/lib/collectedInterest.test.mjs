import test from 'node:test'
import assert from 'node:assert/strict'
import { collectedInterestEntries, sumCollected, collectedByMonth } from './collectedInterest.js'
import { ADVANCE_DEDUCTION_SLIP_ID } from './advanceDeduction.js'

// ลูกค้าสมมติ: สัญญาหลักงวดละ 24,000 มีวงเงินเพิ่มหนึ่งรายการงวดละ 8,400 (ไม่ใช่ข้อมูลจริง)
const customers = [
  {
    id: 'C1', amount: 24000,
    topups: [{
      id: 'T1', interestAmount: 8400,
      records: {
        1: { amountPaid: 8400, paidDate: '2026-10-09' },
        2: { amountPaid: 6000, paidDate: '2026-11-04' },   // จ่ายไม่ครบ แล้วมาจ่ายเพิ่มในเดือนถัดไป
        3: { amountPaid: 8400, paidDate: '2026-12-17' },
      },
    }],
  },
  { id: 'C2', amount: 10000, topups: [] },
  { id: 'C3', amount: 5000 }, // ไม่มีช่อง topups เลย
]
const paymentRecords = {
  C1: {
    1: { amountPaid: 24000, paidAt: '2026-03-30', slipId: ADVANCE_DEDUCTION_SLIP_ID }, // หักล่วงหน้า ไม่ใช่เงินโอน
    2: { amountPaid: 24000, paidAt: '2026-11-04' },
    3: { amountPaid: 24000, paidAt: '2026-12-17' },
  },
  C2: { 1: { amountPaid: 10000, paidAt: '2026-12-01' }, 2: { amountPaid: 0, paidAt: '2026-12-02' } },
  C9: { 1: { amountPaid: 700, paidAt: '2026-11-15' } }, // ไม่พบในรายชื่อ ยังนับ (พฤติกรรมเดิม)
}
const paymentAdditions = [
  { customerId: 'C1', topupId: 'T1', installment: 2, kind: 'payment', amount: 2400, paidAt: '2026-11-20' },
  { customerId: 'C1', topupId: 'T1', installment: 2, kind: 'payment', amount: 999, paidAt: '2026-11-21', voidedAt: '2026-11-22' },
  { customerId: 'C2', topupId: null, installment: 2, kind: 'payment', amount: 3000, paidAt: '2026-12-05' },
  { customerId: 'C2', topupId: null, installment: 2, kind: 'waiver', amount: 7000, paidAt: '2026-12-06' },
]

test('นับบันทึกแรกของสัญญาหลัก (ไม่นับหักล่วงหน้า/ยอดศูนย์) บันทึกแรกของวงเงินเพิ่ม และชำระเพิ่มทั้งสองแบบ', () => {
  const entries = collectedInterestEntries({ customers, paymentRecords, paymentAdditions })
  const main = entries.filter((e) => !e.topupId)
  const topup = entries.filter((e) => e.topupId === 'T1')
  assert.deepEqual(main.map((e) => [e.customerId, e.installment, e.source, e.amount]), [
    ['C1', 2, 'record', 24000], ['C1', 3, 'record', 24000], ['C2', 1, 'record', 10000], ['C9', 1, 'record', 700], ['C2', 2, 'addition', 3000],
  ])
  assert.deepEqual(topup.map((e) => [e.installment, e.source, e.amount]), [
    [1, 'record', 8400], [2, 'record', 6000], [3, 'record', 8400], [2, 'addition', 2400],
  ])
})

test('ยอดรวมคิดเป็นสตางค์ และจำนวนงวดนับเฉพาะบันทึกแรก (รวมงวดวงเงินเพิ่ม)', () => {
  const entries = collectedInterestEntries({ customers, paymentRecords, paymentAdditions })
  const { total, count } = sumCollected(entries)
  assert.equal(total, 24000 + 24000 + 10000 + 700 + 3000 + 8400 + 6000 + 8400 + 2400)
  assert.equal(count, 7) // สัญญาหลัก 4 งวด + วงเงินเพิ่ม 3 งวด
  assert.equal(sumCollected([{ source: 'record', amount: 0.1 }, { source: 'addition', amount: 0.2 }]).total, 0.3)
})

test('ยอดต่อเดือนตามวันที่จ่ายจริง: ชำระเพิ่มของงวดเดือนก่อนอยู่ในเดือนที่จ่าย วงเงินเพิ่มรวมอยู่ในเดือนเดียวกับสัญญาหลัก', () => {
  const entries = collectedInterestEntries({ customers, paymentRecords, paymentAdditions })
  const byMonth = collectedByMonth(entries, ['2026-10', '2026-11', '2026-12', '2027-01'])
  assert.deepEqual(byMonth, {
    '2026-10': 8400,
    '2026-11': 24000 + 700 + 6000 + 2400,
    '2026-12': 24000 + 10000 + 3000 + 8400,
    '2027-01': 0,
  })
})

test('ไม่มีข้อมูลหรือรูปแบบขาด → ว่าง ไม่พัง', () => {
  assert.deepEqual(collectedInterestEntries(), [])
  assert.deepEqual(collectedInterestEntries({ customers: [{ id: 'X', topups: [{ id: 'T', records: null }] }], paymentRecords: { X: null }, paymentAdditions: [null] }), [])
  assert.deepEqual(sumCollected([]), { total: 0, count: 0 })
  assert.deepEqual(collectedByMonth([], []), {})
})
