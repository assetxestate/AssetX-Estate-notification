// เทสต์สรุปรายได้สุทธิ (หน้า /finance) — ข้อมูลสมมติทั้งหมด ไม่ใช้ชื่อ/ยอดของลูกค้าจริง
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ADVANCE_RATE, DEFAULT_PREFS, buildContracts, buildFinanceSummary, describeFormula, inPeriod, matchReceipts,
  monthEnd, normalizeName, resolvePeriod, thaiDate, thaiMonth, validateSnapshot,
} from './financeSummary.js'

test('normalizeName ตัดคำนำหน้าและช่องว่าง', () => {
  assert.equal(normalizeName('นางสาว สมหญิง  ใจดี'), 'สมหญิงใจดี')
  assert.equal(normalizeName('นางสาวสมหญิง ใจดี'), 'สมหญิงใจดี')
  assert.equal(normalizeName('นาย สมชาย ใจดี'), 'สมชายใจดี')
  assert.equal(normalizeName('คุณ นาย สมชาย ใจดี'), 'สมชายใจดี')
  assert.equal(normalizeName('  '), '')
  // ชื่อที่ขึ้นต้นด้วยพยางค์เหมือนคำนำหน้าแต่ไม่มีช่องว่าง เช่น "นางรอง" ถูกตัด "นาง" — ยอมรับ เพราะเทียบทั้งสองฝั่งด้วยกติกาเดียวกัน
  assert.equal(normalizeName('นางรอง ทดสอบ'), normalizeName('นางสาว นางรอง ทดสอบ'))
})

test('ช่วงเวลา: ปี · กำหนดเอง · ทั้งหมด · วันสิ้นเดือน', () => {
  assert.equal(resolvePeriod({ preset: 'all' }), null)
  assert.deepEqual(resolvePeriod({ preset: 'year', year: 2026 }), { from: '2026-01-01', to: '2026-12-31', label: 'ปี 2569' })
  assert.equal(resolvePeriod({ preset: 'year', year: 'abc' }), null)
  const custom = resolvePeriod({ preset: 'custom', from: '2026-02', to: '2026-04' })
  assert.equal(custom.from, '2026-02-01')
  assert.equal(custom.to, '2026-04-30')
  assert.equal(resolvePeriod({ preset: 'custom', from: '', to: '' }), null)
  assert.equal(resolvePeriod({ preset: 'custom', from: '2026-02', to: '' }).to, '9999-12-31')
  assert.equal(monthEnd('2028-02'), '2028-02-29')
  assert.equal(monthEnd('2026-13'), '')
  assert.equal(inPeriod('2026-04-30T10:00:00Z', custom), true)
  assert.equal(inPeriod('2026-05-01', custom), false)
  assert.equal(inPeriod('', custom), false)
  assert.equal(inPeriod('', null), true)
  assert.equal(thaiMonth('2026-03'), 'มี.ค. 69')
  assert.equal(thaiDate('2026-03-06'), '6 มี.ค. 69')
})

const customers = [
  { id: 'A', name: 'สมหญิง ใจดี', fullLabel: 'ขายฝาก A', type: 'ขายฝาก', principal: 6000000, amount: 75000, freq: 'รายเดือน', incomeType: 'commission', payments: [{ dateStr: '2026-03-06' }, { dateStr: '2026-04-06' }], disbursement: {} },
  { id: 'A2', name: 'นางสาวสมหญิง  ใจดี', fullLabel: 'ขายฝาก A ฉบับใหม่', type: 'ขายฝาก', principal: 10000000, amount: 62500, freq: 'ราย 2 สัปดาห์', incomeType: 'interest', payments: [{ dateStr: '2026-09-04' }], disbursement: {} },
  { id: 'B', name: 'สมชาย ทุนบริษัท', fullLabel: 'จำนอง B', type: 'จำนอง', principal: 3500000, amount: 280000, freq: 'ปีละครั้ง', incomeType: 'company', payments: [{ dateStr: '2026-11-20' }], disbursement: { advanceTreatment: 'before_schedule', advanceMonths: 3, advanceTotal: 70000, advanceDeductedAt: '2025-11-20' } },
  { id: 'D', name: 'สุดา ซ่อน', fullLabel: '', type: 'ขายฝาก', principal: 25000000, amount: 312500, freq: 'รายเดือน', incomeType: 'commission', isCancelled: true, payments: [], disbursement: {} },
  { id: 'E', name: 'ร่างว่าง', fullLabel: '', type: 'ขายฝาก', principal: 1, amount: 1, freq: 'รายเดือน', incomeType: 'commission', isCancelled: true, payments: [], disbursement: {} },
  { id: 'V', name: 'ยกเลิก จริง', fullLabel: '', type: 'ขายฝาก', principal: 2000000, amount: 25000, freq: 'รายเดือน', incomeType: 'commission', isCancelled: true, payments: [], disbursement: {} },
]
const statuses = { B: { status: 'ยังมีผล' }, V: { status: 'ยกเลิก' } }
const paymentRecords = {
  A: {
    1: { paidAt: '2026-02-20', slipId: 'ADVANCE_DEDUCTION', amountPaid: 75000 },
    2: { paidAt: '2026-02-20', slipId: 'ADVANCE_DEDUCTION', amountPaid: 75000 },
    3: { paidAt: '2026-05-06', slipId: 'x1', amountPaid: 75000 },
    4: { paidAt: '2026-06-06', slipId: 'x2', amountPaid: 50000 },
    5: { paidAt: '2026-07-06', slipId: 'x3', amountPaid: 0 },
  },
  B: { 1: { paidAt: '2026-11-17', slipId: 'b1', amountPaid: 280000 } },
  V: { 1: { paidAt: '2026-01-10', slipId: 'v1', amountPaid: 25000 } },
}
const paymentAdditions = [
  { customerId: 'A', topupId: null, installment: 4, kind: 'payment', paidAt: '2026-06-20', amount: 25000, voidedAt: null },
  { customerId: 'A', topupId: null, installment: 4, kind: 'waiver', paidAt: '2026-06-21', amount: 1000, voidedAt: null },
  { customerId: 'A', topupId: null, installment: 3, kind: 'payment', paidAt: '2026-06-22', amount: 9999, voidedAt: '2026-06-23' },
  { customerId: 'A', topupId: 't1', installment: 1, kind: 'payment', paidAt: '2026-10-20', amount: 2400, voidedAt: null },
]
const topups = [
  { id: 't1', customerId: 'A', topupAmount: 700000, records: { 1: { paidDate: '2026-10-05', slipId: 'tp1', amountPaid: 8400 } } },
]
const snapshot = {
  version: 1,
  fetched_at: '2026-12-12T10:00:00+07:00',
  receipts: [
    { serial: 'RE1', date: '2026-02-20', contact: 'นางสาว สมหญิง ใจดี', total: 300000, status: 'paid' },   // สัญญา A (ค่าบริการ 5%)
    { serial: 'RE2', date: '2026-08-20', contact: 'นางสาว สมหญิง ใจดี', total: 300000, status: 'paid' },   // สัญญา A2 (3%)
    { serial: 'RE3', date: '2025-11-20', contact: 'นาย สมชาย ทุนบริษัท', total: 70000, status: 'paid' },   // B หักล่วงหน้า (ไม่นับ)
    { serial: 'RE4', date: '2026-11-17', contact: 'นาย สมชาย ทุนบริษัท', total: 280000, status: 'paid' },  // B ดอกเบี้ยรายปี (ไม่นับ)
    { serial: 'RE5', date: '2026-05-07', contact: 'นางสาว สุดา ซ่อน', total: 1187500, status: 'paid' },    // D ซ่อนในระบบ
    { serial: 'RE6', date: '2026-06-01', contact: 'ไม่มีในระบบ', total: 5000, status: 'paid' },           // ไม่ตรงใคร
    { serial: 'RE7', date: '2026-06-02', contact: 'นางสาว สมหญิง ใจดี', total: 999, status: 'void' },      // ยกเลิก
  ],
  expenses: [
    { serial: 'EXP1', date: '2025-12-06', contact: 'ค่าเช่า', total: 30000, status: 'paid' },
    { serial: 'EXP2', date: '2026-01-08', contact: 'ค่าเช่า', total: 30000, status: 'paid' },
    { serial: 'EXP3', date: '2026-01-30', contact: 'ค่าโทรศัพท์', total: 1603.93, status: 'paid' },
    { serial: 'EXP4', date: '2026-02-03', contact: 'ค่าเช่า', total: 30000, status: 'void' },
  ],
  pnl: [
    { period: '2025', totalRevenue: 100000, totalExpenses: 444722, netProfit: -344722, revenue: [], expenses: [] },
    { period: '2026', totalRevenue: 2967500, totalExpenses: 1762089.55, netProfit: 1205410.45, revenue: [], expenses: [] },
  ],
}
const input = { customers, statuses, paymentRecords, paymentAdditions, topups, snapshot }

test('buildContracts: สถานะและงวดแรก', () => {
  const list = buildContracts({ customers, statuses })
  const byId = Object.fromEntries(list.map((c) => [c.id, c]))
  assert.equal(byId.A.status, 'active')
  assert.equal(byId.A.firstDue, '2026-03-06')
  assert.equal(byId.B.status, 'active')
  assert.equal(byId.D.status, 'hidden')
  assert.equal(byId.V.status, 'voided')
  assert.equal(byId.A2.incomeType, 'interest')
})

test('matchReceipts: ชื่อซ้ำสองสัญญาเลือกตามวันที่ · ไม่ตรงใคร = null', () => {
  const contracts = buildContracts({ customers, statuses })
  const matched = matchReceipts(snapshot.receipts, contracts)
  const by = Object.fromEntries(matched.map((r) => [r.serial, r]))
  assert.equal(by.RE1.contractId, 'A')      // งวดแรก 6 มี.ค. หลังใบเสร็จ 20 ก.พ. 14 วัน
  assert.equal(by.RE1.matchMethod, 'name+date')
  assert.equal(by.RE2.contractId, 'A2')     // งวดแรก 4 ก.ย. หลังใบเสร็จ 20 ส.ค.
  assert.equal(by.RE3.contractId, 'B')
  assert.equal(by.RE5.contractId, 'D')
  assert.equal(by.RE6.contractId, null)
  assert.equal(by.RE6.matchMethod, 'none')
  // ใบเสร็จหลังงวดแรกของทุกสัญญา → เลือกที่ห่างน้อยสุด (ไม่ทิ้ง)
  const late = matchReceipts([{ serial: 'L', date: '2027-01-01', contact: 'สมหญิง ใจดี', total: 1 }], contracts)
  assert.equal(late[0].contractId, 'A2')
  assert.equal(late[0].matchMethod, 'name+nearest')
})

test('สรุปค่าเริ่มต้น: นับใบเสร็จ FlowAccount ยกเว้นสัญญาเงินทุนบริษัท · ใบเสร็จยกเลิกไม่นับ · แถวซ่อนที่มีใบเสร็จยังแสดง', () => {
  const s = buildFinanceSummary(input, DEFAULT_PREFS)
  const byId = Object.fromEntries(s.rows.map((r) => [r.id, r]))
  assert.equal(s.hasSnapshot, true)
  assert.equal(byId.E, undefined, 'ร่างซ่อนที่ไม่มีเงินไม่ต้องแสดง')
  assert.equal(byId.V.included, false)
  assert.equal(byId.V.excludeReason, 'สัญญายกเลิก')
  assert.equal(byId.B.included, false)
  assert.match(byId.B.excludeReason, /เงินทุนของบริษัท/)
  assert.equal(byId.B.fee, 350000, 'ยอดของแถวที่ไม่นับยังคำนวณให้ดู')
  assert.equal(byId.B.upfront, 70000)
  assert.equal(byId.A.fee, 300000)
  assert.equal(byId.A.advanceEstimate, 134000, 'Advance 2% ของวงเงินรวมวงเงินเพิ่ม')
  assert.equal(byId.A.serviceEstimate, 300000 - 134000)
  assert.equal(byId.A2.advanceEstimate, 0, 'ประเภทรับดอกเบี้ยแทน ไม่มี Advance')
  assert.equal(byId.A.upfront, 150000)
  assert.equal(byId.A.interest, 75000 + 50000 + 25000 + 8400 + 2400, 'สลิปปกติ + ชำระเพิ่ม (ไม่นับยกเว้น/ยกเลิก) + วงเงินเพิ่ม')
  assert.equal(byId.D.included, true)
  assert.match(byId.D.note, /ซ่อนในระบบ/)
  assert.equal(s.unmatchedReceipts.length, 1)
  assert.equal(s.totals.fee, 300000 + 300000 + 1187500)
  assert.equal(s.totals.unmatched, 5000)
  assert.equal(s.totals.income, 1787500 + 5000)
  assert.equal(s.totals.expenses, 61603.93)
  assert.equal(s.totals.net, 1730896.07)
  assert.equal(s.counts.included, 3)
  assert.equal(s.counts.receipts, 4)
  assert.deepEqual(s.expensesByMonth.map((m) => [m.month, m.total, m.count]), [['2025-12', 30000, 1], ['2026-01', 31603.93, 2]])
  assert.equal(s.expensesByVendor[0].vendor, 'ค่าเช่า')
  assert.equal(s.expensesByVendor[0].total, 60000)
  assert.equal(s.pnl.length, 2)
  // แถวที่นับมาก่อน แถวที่ไม่นับอยู่ท้าย
  assert.equal(s.rows.at(-1).included, false)
})

test('ติ๊กนับเพิ่ม: หักล่วงหน้า + ดอกเบี้ย · ทับค่าเริ่มต้นรายสัญญา · ไม่นับใบเสร็จนอกระบบ', () => {
  const prefs = {
    ...DEFAULT_PREFS,
    parts: { fee: true, upfront: true, interest: true },
    include: { B: true, D: false },
    includeUnmatched: false,
  }
  const s = buildFinanceSummary(input, prefs)
  const byId = Object.fromEntries(s.rows.map((r) => [r.id, r]))
  assert.equal(byId.B.included, true)
  assert.equal(byId.B.excludeReason, '')
  assert.match(byId.B.note, /เจ้าของสั่งนับเอง/)
  assert.equal(byId.D.included, false)
  assert.equal(byId.D.excludeReason, 'เจ้าของไม่นับ')
  assert.equal(s.totals.unmatched, 0)
  const fee = 300000 + 300000 + 350000
  const upfront = 150000 + 70000
  const interest = 160800 + 280000
  assert.equal(s.totals.fee, fee)
  assert.equal(s.totals.upfront, upfront)
  assert.equal(s.totals.interest, interest)
  assert.equal(s.totals.income, fee + upfront + interest)
  assert.equal(byId.B.counted, 350000 + 70000 + 280000)
  assert.match(describeFormula(s), /ค่าบริการตามใบเสร็จ FlowAccount \+ ดอกเบี้ยหักล่วงหน้า \+ ดอกเบี้ยรายงวดตามสลิป/)
})

test('กรองช่วงเวลา: ปี 2569 ตัดใบเสร็จและค่าใช้จ่ายปี 2568 · งบเฉพาะปีที่อยู่ในช่วง', () => {
  const s = buildFinanceSummary(input, { ...DEFAULT_PREFS, preset: 'year', year: 2026, parts: { fee: true, upfront: true, interest: false }, include: { B: true } })
  const byId = Object.fromEntries(s.rows.map((r) => [r.id, r]))
  assert.equal(byId.B.fee, 280000, 'ใบเสร็จ 20 พ.ย. 2568 หลุดช่วง')
  assert.equal(byId.B.upfront, 0, 'หักล่วงหน้า 20 พ.ย. 2568 หลุดช่วง')
  assert.equal(s.totals.expenses, 31603.93)
  assert.deepEqual(s.pnl.map((p) => p.period), ['2026'])
  assert.equal(s.period.label, 'ปี 2569')
  const q = buildFinanceSummary(input, { ...DEFAULT_PREFS, preset: 'custom', from: '2026-05', to: '2026-06' })
  const qa = q.rows.find((r) => r.id === 'A')
  assert.equal(qa.fee, 0)
  assert.equal(q.totals.fee, 1187500)
  assert.equal(q.totals.unmatched, 5000)
})

test('ไม่มีสำเนา FlowAccount: ยังสรุปฝั่งระบบได้ ค่าใช้จ่ายเป็นศูนย์และบอกว่าไม่มีสำเนา', () => {
  const s = buildFinanceSummary({ ...input, snapshot: null }, { ...DEFAULT_PREFS, parts: { fee: true, upfront: true, interest: false } })
  assert.equal(s.hasSnapshot, false)
  assert.equal(s.totals.fee, 0)
  assert.equal(s.totals.upfront, 150000)
  assert.equal(s.totals.expenses, 0)
  assert.equal(s.rows.find((r) => r.id === 'D'), undefined, 'ไม่มีใบเสร็จ แถวซ่อนจึงไม่แสดง')
})

test('ตัวเลขไม่ถูกแต่ง: ยอดใบเสร็จต่อสัญญาเท่ากับผลบวกของเอกสารที่จับคู่ได้', () => {
  const s = buildFinanceSummary(input, DEFAULT_PREFS)
  for (const r of s.rows) {
    const sum = r.feeDocs.reduce((t, d) => t + d.total, 0)
    assert.equal(r.fee, sum, r.id)
    assert.ok(r.feeDocs.every((d) => d.status !== 'void'))
  }
})

test('validateSnapshot: ไฟล์ดีผ่าน · เลขที่ซ้ำ/ไม่มีวันที่ไม่ผ่าน', () => {
  assert.deepEqual(validateSnapshot(snapshot), [])
  const bad = { ...snapshot, receipts: [...snapshot.receipts, { serial: 'RE1', date: 'x', total: 'y' }] }
  const errors = validateSnapshot(bad)
  assert.ok(errors.some((e) => e.includes('ซ้ำ')))
  assert.ok(errors.some((e) => e.includes('วันที่')))
  assert.ok(errors.some((e) => e.includes('ยอด')))
  assert.deepEqual(validateSnapshot(null), ['ไม่มีข้อมูล'])
  assert.ok(validateSnapshot({ ...snapshot, version: 2 }).length > 0)
})
