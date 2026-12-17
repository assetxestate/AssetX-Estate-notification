import test from 'node:test'
import assert from 'node:assert/strict'
import { overdueInstallments, pastDueInfo, topupInstallmentBalance } from './overdueInstallments.js'

const today = new Date(2026, 11, 17) // 17 ธ.ค. 2569

test('เลยกำหนดเทียบวันครบเดิม: ครบวันนี้ไม่เคยเลื่อน = ยังไม่ค้าง · เคยเลื่อน = ค้างตั้งแต่วันครบเดิม · ไม่มีวัน/วันเสีย = ไม่นับ', () => {
  assert.equal(pastDueInfo({ dateStr: '2026-12-17' }, today), null)
  assert.deepEqual(pastDueInfo({ dateStr: '2026-12-16' }, today), { originalDueStr: '2026-12-16', originalDiff: -1 })
  assert.deepEqual(pastDueInfo({ dateStr: '2026-12-17', postponedFrom: '2026-11-30' }, today), { originalDueStr: '2026-11-30', originalDiff: -17 })
  assert.deepEqual(pastDueInfo({ dateStr: '2026-12-25', postponedFrom: '2026-12-17' }, today), { originalDueStr: '2026-12-17', originalDiff: 0 })
  assert.equal(pastDueInfo({ dateStr: '2026-12-30' }, today), null)
  assert.equal(pastDueInfo({}, today), null)
  assert.equal(pastDueInfo({ dateStr: 'ไม่ใช่วัน' }, today), null)
})

// ลูกค้าสมมติ: สัญญาหลักงวดละ 24,000 (งวดจากหน้าหลักมี balance แล้ว) · วงเงินเพิ่มงวดละ 8,400 (ไม่ใช่ข้อมูลจริง)
const topup = {
  id: 'T1', interestAmount: 8400,
  payments: [
    { installment: 1, dateStr: '2026-09-30' },                                // จ่ายครบ
    { installment: 2, dateStr: '2026-11-15', postponedFrom: '2026-10-30' },   // 6,000 + ชำระเพิ่ม 2,400 = ครบ
    { installment: 3, dateStr: '2026-12-17', postponedFrom: '2026-11-30' },   // จ่ายครบวันนี้
    { installment: 4, dateStr: '2026-12-30' },                                // ยังไม่ถึง
    { installment: 5, dateStr: '2026-12-10' },                                // จ่าย 6,000 แต่รายการชำระเพิ่มถูกยกเลิก → ขาด 2,400
    { installment: 6, dateStr: '2026-12-01' },                                // ไม่มีบันทึกเลย
  ],
  records: { 1: { amountPaid: 8400 }, 2: { amountPaid: 6000 }, 3: { amountPaid: 8400 }, 5: { amountPaid: 6000 } },
  additions: [
    { installment: 2, kind: 'payment', amount: 2400 },
    { installment: 5, kind: 'payment', amount: 2400, voidedAt: '2026-12-12' },
  ],
}
const customer = {
  id: 'C1', name: 'ลูกค้าทดสอบ', amount: 24000,
  payments: [
    { installment: 7, dateStr: '2026-11-06', postponedFrom: '2026-10-30', balance: { state: 'paid' } },
    { installment: 8, dateStr: '2026-12-17', postponedFrom: '2026-11-30', balance: { state: 'partial', outstanding: 4000 } },
    { installment: 9, dateStr: '2026-12-17', balance: { state: 'unpaid' } },
    { installment: 10, dateStr: '2027-01-30', balance: { state: 'unpaid' } },
  ],
  topups: [topup],
}

test('ยอดงวดวงเงินเพิ่มคิดจากบันทึกแรก + ชำระเพิ่มของงวดนั้น (ไม่นับที่ยกเลิก)', () => {
  assert.equal(topupInstallmentBalance(topup, { installment: 2 }).state, 'paid')
  const b5 = topupInstallmentBalance(topup, { installment: 5 })
  assert.equal(b5.state, 'partial')
  assert.equal(b5.outstanding, 2400)
  assert.equal(topupInstallmentBalance(topup, { installment: 6 }).state, 'unpaid')
  // ยังโหลดรายการชำระเพิ่มไม่ได้ = งวดที่ดูเหมือนขาดถือว่าจบไว้ก่อน (ไม่ทวง)
  assert.equal(topupInstallmentBalance(topup, { installment: 5 }, false).state, 'paid')
})

test('รายการค้างรวมงวดสัญญาหลักและงวดวงเงินเพิ่ม ใช้ยอดที่ยังขาด และวันครบเดิม', () => {
  const items = overdueInstallments(customer, { today })
  assert.deepEqual(items.map((i) => [i.topup ? i.topup.id : null, i.p.installment, i.amount, i.originalDueStr, i.originalDiff]), [
    [null, 8, 4000, '2026-11-30', -17],   // สัญญาหลักจ่ายไม่ครบ เลื่อนมาครบวันนี้ → ค้างส่วนที่ขาด
    ['T1', 5, 2400, '2026-12-10', -7],    // วงเงินเพิ่มจ่ายไม่ครบ
    ['T1', 6, 8400, '2026-12-01', -16],   // วงเงินเพิ่มไม่มีบันทึก
  ])
  assert.equal(items.reduce((s, i) => s + i.amount, 0), 4000 + 2400 + 8400)
  assert.equal(items[1].p.balance.state, 'partial') // งวดวงเงินเพิ่มได้ balance ติดมาด้วย
})

test('ยังโหลดรายการชำระเพิ่มไม่ได้ → งวดวงเงินเพิ่มที่ดูเหมือนขาดไม่นับค้าง งวดที่ไม่มีบันทึกยังค้าง', () => {
  const items = overdueInstallments(customer, { today, additionsKnown: false })
  assert.deepEqual(items.filter((i) => i.topup).map((i) => i.p.installment), [6])
})

test('งวดสัญญาหลักที่ไม่มี balance ใช้บันทึกใน paymentRecords ตัดสินแบบเดิม · ไม่มีวงเงินเพิ่มก็ทำงานได้', () => {
  const plain = { id: 'C2', amount: 5000, payments: [{ installment: 1, dateStr: '2026-12-01' }, { installment: 2, dateStr: '2026-12-02' }] }
  const items = overdueInstallments(plain, { today, paymentRecords: { C2: { 1: { amountPaid: 5000 } } } })
  assert.deepEqual(items.map((i) => [i.p.installment, i.amount]), [[2, 5000]])
  assert.deepEqual(overdueInstallments(undefined, { today }), [])
})
