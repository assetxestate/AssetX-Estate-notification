// เทสต์สรุปรายได้สุทธิ (หน้า /finance) — ข้อมูลสมมติทั้งหมด ไม่ใช้ชื่อ/ยอดของลูกค้าจริง
import test from 'node:test'
import assert from 'node:assert/strict'
import { expenseDocTags, hasExpenseItems } from './financeSummary.js'
import {
  ADVANCE_RATE, DEFAULT_PREFS, EXPENSE_BASES, INCOME_TYPE_LABEL, buildContracts, buildFinanceSummary, describeFormula, inPeriod, matchReceipts,
  monthEnd, monthRange, normalizeName, excludedReasonLine, formatAmount, pnlExpensesForPeriod, resolvePeriod, thaiDate, thaiMonth, validateSnapshot,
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

// ไม่ติ๊กส่วน "ดอกเบี้ยจากสัญญาเงินทุนบริษัท" = กติกาก่อน 22 ธ.ค. 2569 (ไม่นับสัญญาเงินทุนบริษัท) ยังต้องได้ผลเดิม
const NO_COMPANY = { ...DEFAULT_PREFS, parts: { ...DEFAULT_PREFS.parts, company: false } }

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
    { serial: 'RE3', date: '2025-11-20', contact: 'นาย สมชาย ทุนบริษัท', total: 70000, status: 'paid' },   // B ใบเสร็จค่าดอกเบี้ยที่หักล่วงหน้า = upfront 70,000 (ไม่นับ)
    { serial: 'RE4', date: '2026-11-17', contact: 'นาย สมชาย ทุนบริษัท', total: 280000, status: 'paid' },  // B ใบเสร็จค่าดอกเบี้ยรายปี = สลิป 280,000 (ไม่นับ)
    { serial: 'RE5', date: '2026-05-07', contact: 'นางสาว สุดา ซ่อน', total: 1187500, status: 'paid' },    // D ซ่อนในระบบ
    { serial: 'RE6', date: '2026-06-01', contact: 'ไม่มีในระบบ', total: 5000, status: 'paid' },           // ไม่ตรงใคร
    { serial: 'RE7', date: '2026-06-02', contact: 'นางสาว สมหญิง ใจดี', total: 999, status: 'void' },      // ยกเลิก
  ],
  expenses: [
    { serial: 'EXP1', date: '2025-12-06', contact: 'ค่าเช่า', total: 30000, status: 'paid' },
    // สองใบนี้มีรายการในใบ (รูปแบบสำเนาตั้งแต่ 12 ธ.ค. 2569) · EXP1 ไม่มี = สำเนาแบบเก่า
    { serial: 'EXP2', date: '2026-01-08', contact: 'ค่าเช่า', total: 30000, status: 'paid', items: [{ desc: 'ค่าเช่าอาคารสำนักงาน เดือน มกราคม', qty: 1, unit: 'เดือน', total: 30000, category: 'ค่าเช่าออฟฟิศ', account: '53032.02' }], vat: 0, wht: true, payment: 'transfer' },
    { serial: 'EXP3', date: '2026-01-30', contact: 'ค่าโทรศัพท์', total: 1603.93, status: 'paid', items: [{ desc: 'รอบค่าใช้บริการเดือน มกราคม', qty: 1, unit: '', total: 1499, category: 'ค่าใช้จ่ายทั่วไป', account: '59910' }], vat: 104.93, wht: true, payment: 'cash', reference: 'INV-X1', note: 'กรรมการสำรองจ่าย' },
    { serial: 'EXP4', date: '2026-02-03', contact: 'ค่าเช่า', total: 30000, status: 'void' },
  ],
  // งบกำไรขาดทุนสมมติ: รายปี 2 ปี + รายเดือน 4 เดือน (ผลรวมรายเดือนของแต่ละปีเท่ากับรายปี เหมือนไฟล์จริง)
  pnl: [
    { period: '2025', totalRevenue: 100000, totalExpenses: 30000, netProfit: 70000, revenue: [{ code: '41200', name: 'รายได้จากการให้บริการ', value: 100000 }], expenses: [{ code: '53030', name: 'ค่าสาธารณูปโภคและค่าใช้จ่ายสำนักงาน', value: 25000 }, { code: '59900', name: 'ค่าใช้จ่ายอื่นและเบ็ดเตล็ด', value: 5000 }] },
    { period: '2026', totalRevenue: 600000, totalExpenses: 70000, netProfit: 530000, revenue: [{ code: '41200', name: 'รายได้จากการให้บริการ', value: 600000 }], expenses: [{ code: '53030', name: 'ค่าสาธารณูปโภคและค่าใช้จ่ายสำนักงาน', value: 60000 }, { code: '59900', name: 'ค่าใช้จ่ายอื่นและเบ็ดเตล็ด', value: 10000 }] },
    { period: '2025-11', totalRevenue: 100000, totalExpenses: 10000, netProfit: 90000, revenue: [], expenses: [{ code: '53030', name: 'ค่าสาธารณูปโภคและค่าใช้จ่ายสำนักงาน', value: 8000 }, { code: '59900', name: 'ค่าใช้จ่ายอื่นและเบ็ดเตล็ด', value: 2000 }] },
    { period: '2025-12', totalRevenue: 0, totalExpenses: 20000, netProfit: -20000, revenue: [], expenses: [{ code: '53030', name: 'ค่าสาธารณูปโภคและค่าใช้จ่ายสำนักงาน', value: 17000 }, { code: '59900', name: 'ค่าใช้จ่ายอื่นและเบ็ดเตล็ด', value: 3000 }] },
    { period: '2026-01', totalRevenue: 300000, totalExpenses: 30000, netProfit: 270000, revenue: [], expenses: [{ code: '53030', name: 'ค่าสาธารณูปโภคและค่าใช้จ่ายสำนักงาน', value: 25000 }, { code: '59900', name: 'ค่าใช้จ่ายอื่นและเบ็ดเตล็ด', value: 5000 }] },
    { period: '2026-02', totalRevenue: 300000, totalExpenses: 40000, netProfit: 260000, revenue: [], expenses: [{ code: '53030', name: 'ค่าสาธารณูปโภคและค่าใช้จ่ายสำนักงาน', value: 35000 }, { code: '59900', name: 'ค่าใช้จ่ายอื่นและเบ็ดเตล็ด', value: 5000 }] },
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

test('ค่าเริ่มต้น (เจ้าของสั่ง 22 ธ.ค. 2569): สัญญาเงินทุนบริษัทนับเฉพาะดอกเบี้ย · ดอกเบี้ยของนายทุนไม่ถูกนับ', () => {
  assert.deepEqual(DEFAULT_PREFS.parts, { fee: true, company: true })
  const s = buildFinanceSummary(input, DEFAULT_PREFS)
  const b = s.rows.find((r) => r.id === 'B')
  assert.equal(b.included, true)
  assert.equal(b.excludeReason, '')
  assert.equal(b.note, '')
  assert.equal(b.fee, 0)
  assert.equal(b.companyInterest, 350000)
  assert.equal(b.counted, 350000)
  assert.equal(s.totals.company, 350000)
  assert.equal(s.totals.income, 600000 + 5000 + 350000)
  assert.equal(s.totals.upfront, 150000, 'ยอดหักล่วงหน้าเป็นของนายทุนล้วน')
  assert.equal(s.totals.interest, 160800, 'ยอดสลิปเป็นของนายทุนล้วน')
  assert.equal(s.rows.filter((r) => r.id !== 'B').every((r) => r.companyInterest === 0), true)
  assert.match(describeFormula(s), /ค่าบริการตามใบเสร็จ FlowAccount \+ ดอกเบี้ยจากสัญญาเงินทุนบริษัท − /)
  // รายปี: ใบเสร็จปี 2568 หลุดช่วง
  const y = buildFinanceSummary(input, { ...DEFAULT_PREFS, preset: 'year', year: 2026 })
  assert.equal(y.totals.company, 280000)
  // ตัวเลือกที่จำไว้ก่อนมีส่วนนี้ (ไม่มีช่อง company) = นับ
  assert.equal(buildFinanceSummary(input, { ...DEFAULT_PREFS, parts: { fee: true, upfront: false, interest: false } }).totals.income, s.totals.income)
  // เจ้าของเอาติ๊กรายสัญญาออก = ไม่นับ
  const off = buildFinanceSummary(input, { ...DEFAULT_PREFS, include: { B: false } })
  assert.equal(off.totals.company, 0)
  assert.equal(off.totals.income, 605000)
  // สัญญาเงินทุนบริษัทที่ยกเลิกไม่นับ แม้ติ๊กส่วนนี้
  const voided = buildFinanceSummary({ ...input, statuses: { ...statuses, B: { status: 'ยกเลิก' } } }, DEFAULT_PREFS)
  assert.equal(voided.totals.company, 0)
  assert.equal(voided.rows.find((r) => r.id === 'B').excludeReason, 'สัญญายกเลิก')
  // รับดอกเบี้ยแล้วแต่สำเนายังไม่มีใบเสร็จ: ไม่เดา ไม่นับ แต่เตือน
  const noReceipt = buildFinanceSummary({ ...input, snapshot: { ...snapshot, receipts: snapshot.receipts.filter((r) => !['RE3', 'RE4'].includes(r.serial)) } }, DEFAULT_PREFS)
  assert.equal(noReceipt.totals.company, 0)
  assert.match(noReceipt.rows.find((r) => r.id === 'B').note, /ใบเสร็จค่าดอกเบี้ยรวม 0 ไม่เท่ากับดอกเบี้ยในระบบ 350,000/)
})

test('ไม่ติ๊กดอกเบี้ยเงินทุนบริษัท: นับใบเสร็จ FlowAccount ยกเว้นสัญญาเงินทุนบริษัท · ใบเสร็จยกเลิกไม่นับ · แถวซ่อนที่มีใบเสร็จแสดงแต่ไม่นับ', () => {
  const s = buildFinanceSummary(input, NO_COMPANY)
  const byId = Object.fromEntries(s.rows.map((r) => [r.id, r]))
  assert.equal(s.hasSnapshot, true)
  assert.equal(byId.E, undefined, 'ร่างซ่อนที่ไม่มีเงินไม่ต้องแสดง')
  assert.equal(byId.V.included, false)
  assert.equal(byId.V.excludeReason, 'สัญญายกเลิก')
  assert.equal(byId.B.included, false)
  assert.match(byId.B.excludeReason, /เงินทุนของบริษัท/)
  assert.equal(byId.B.fee, 0, 'สัญญาเงินทุนบริษัทไม่มีค่านายหน้า — ใบเสร็จเป็นใบเสร็จค่าดอกเบี้ย')
  assert.equal(byId.B.receiptTotal, 350000, 'ใบเสร็จค่าดอกเบี้ยยังเก็บไว้แสดง')
  assert.equal(byId.B.interestReceipts, true)
  assert.equal(byId.A.interestReceipts, false)
  assert.equal(byId.B.upfront, 70000)
  assert.equal(byId.A.fee, 300000)
  assert.equal(byId.A.advanceEstimate, 134000, 'Advance 2% ของวงเงินรวมวงเงินเพิ่ม')
  assert.equal(byId.A.serviceEstimate, 300000 - 134000)
  assert.equal(byId.A2.advanceEstimate, 0, 'ประเภทรับดอกเบี้ยแทน ไม่มี Advance')
  assert.equal(byId.A.upfront, 150000)
  assert.equal(byId.A.interest, 75000 + 50000 + 25000 + 8400 + 2400, 'สลิปปกติ + ชำระเพิ่ม (ไม่นับยกเว้น/ยกเลิก) + วงเงินเพิ่ม')
  // แถวที่ซ่อนในระบบ = ดีลที่ไม่ได้ทำจริง (เจ้าของยืนยัน 12 ธ.ค. 2569): ไม่นับเป็นค่าเริ่มต้น แต่ยังแสดงพร้อมเตือนว่า FlowAccount มีใบเสร็จค้าง
  assert.equal(byId.D.included, false)
  assert.match(byId.D.excludeReason, /ซ่อน\/ยกเลิกในระบบ/)
  assert.match(byId.D.note, /FlowAccount ยังมีใบเสร็จ/)
  assert.equal(byId.D.fee, 1187500, 'ยอดใบเสร็จของแถวที่ไม่นับยังแสดง')
  assert.equal(byId.V.note, '', 'สัญญายกเลิกที่ไม่มีใบเสร็จไม่ต้องเตือน')
  assert.equal(s.unmatchedReceipts.length, 1)
  assert.equal(s.totals.fee, 300000 + 300000)
  assert.equal(s.totals.unmatched, 5000)
  assert.equal(s.totals.income, 600000 + 5000)
  assert.equal(s.totals.expenses, 61603.93)
  assert.equal(s.totals.net, 543396.07)
  assert.equal(s.expenseBasis, 'docs', 'ค่าเริ่มต้นหักตามเอกสาร EXP')
  assert.equal(s.totals.expenseDocs, 61603.93)
  assert.equal(s.totals.expensePnl, 100000, 'ยอดตามงบคำนวณไว้ให้ดูแม้ไม่ได้เลือก')
  assert.equal(s.counts.included, 2)
  assert.equal(s.counts.receipts, 3)
  assert.deepEqual(s.expensesByMonth.map((m) => [m.month, m.total, m.count]), [['2025-12', 30000, 1], ['2026-01', 31603.93, 2]])
  assert.equal(s.expensesByVendor[0].vendor, 'ค่าเช่า')
  assert.equal(s.expensesByVendor[0].total, 60000)
  assert.equal(s.pnl.length, 2, 'รายการเทียบมีเฉพาะงบรายปี')
  assert.equal(s.pnlMonthly.length, 4)
  // แถวที่นับมาก่อน แถวที่ไม่นับอยู่ท้าย
  assert.equal(s.rows.at(-1).included, false)
})

test('เงินของนายทุนนับไม่ได้แม้มีติ๊กค้าง (เจ้าของสั่ง 22 ธ.ค. 2569) · ทับค่าเริ่มต้นรายสัญญา · ไม่นับใบเสร็จนอกระบบ', () => {
  const prefs = {
    ...DEFAULT_PREFS,
    parts: { fee: true, upfront: true, interest: true },
    include: { B: true, D: true, A2: false },
    includeUnmatched: false,
  }
  const s = buildFinanceSummary(input, prefs)
  const byId = Object.fromEntries(s.rows.map((r) => [r.id, r]))
  assert.equal(byId.B.included, true)
  assert.equal(byId.B.excludeReason, '')
  assert.equal(byId.B.note, '', 'สัญญาเงินทุนบริษัทที่ติ๊กนับเอง ไม่มีหมายเหตุ "(เจ้าของสั่งนับเอง)" (เจ้าของสั่ง 17 ธ.ค. 2569) · ใบเสร็จตรงกับดอกเบี้ย จึงไม่มีคำเตือน')
  assert.equal(byId.D.included, true, 'แถวซ่อนสั่งนับเองได้')
  assert.equal(byId.D.excludeReason, '')
  assert.match(byId.D.note, /เจ้าของสั่งนับเอง.*FlowAccount ยังมีใบเสร็จ/, 'เหตุผลและคำเตือนอยู่ครบ')
  assert.equal(byId.A2.included, false)
  assert.equal(byId.A2.excludeReason, 'เจ้าของไม่นับ')
  assert.equal(s.totals.unmatched, 0)
  const fee = 300000 + 1187500   // ใบเสร็จของ B เป็นค่าดอกเบี้ย ไม่อยู่ในยอดค่าบริการ
  const upfront = 150000
  const interest = 160800
  const company = 70000 + 280000   // นับจากใบเสร็จทางเดียว แยกจากสองส่วนของนายทุน
  assert.equal(s.totals.fee, fee)
  assert.equal(s.totals.upfront, upfront)
  assert.equal(s.totals.interest, interest)
  assert.equal(s.totals.company, company)
  assert.equal(s.totals.income, fee + company, 'หักล่วงหน้าและดอกเบี้ยตามสลิปของนายทุนไม่ถูกนับ แม้ส่ง upfront/interest: true')
  assert.equal(byId.A.counted, byId.A.fee)
  assert.deepEqual(s.parts, { fee: true, company: true })
  assert.equal(byId.B.counted, 70000 + 280000, 'นับดอกเบี้ยครั้งเดียว เท่ายอดใบเสร็จค่าดอกเบี้ย')
  assert.equal(byId.B.counted, byId.B.receiptTotal)
  assert.match(describeFormula(s), /ค่าบริการตามใบเสร็จ FlowAccount \+ ดอกเบี้ยจากสัญญาเงินทุนบริษัท − /)
  assert.doesNotMatch(describeFormula(s), /หักล่วงหน้า|ตามสลิป/)
})

test('กรองช่วงเวลา: ปี 2569 ตัดใบเสร็จและค่าใช้จ่ายปี 2568 · งบเฉพาะปีที่อยู่ในช่วง', () => {
  const s = buildFinanceSummary(input, { ...DEFAULT_PREFS, preset: 'year', year: 2026, parts: { fee: true, company: false, upfront: true, interest: false }, include: { B: true } })
  const byId = Object.fromEntries(s.rows.map((r) => [r.id, r]))
  assert.equal(byId.B.receiptTotal, 280000, 'ใบเสร็จ 20 พ.ย. 2568 หลุดช่วง')
  assert.equal(byId.B.fee, 0)
  assert.equal(byId.B.counted, 0, 'สั่งนับสัญญา แต่ไม่ได้ติ๊กส่วนดอกเบี้ยเงินทุนบริษัท')
  assert.match(byId.B.note, /นับเมื่อติ๊กดอกเบี้ยจากสัญญาเงินทุนบริษัท/)
  assert.equal(byId.B.upfront, 0, 'หักล่วงหน้า 20 พ.ย. 2568 หลุดช่วง')
  assert.equal(s.totals.expenses, 31603.93)
  assert.deepEqual(s.pnl.map((p) => p.period), ['2026'])
  assert.equal(s.period.label, 'ปี 2569')
  const q = buildFinanceSummary(input, { ...DEFAULT_PREFS, preset: 'custom', from: '2026-05', to: '2026-06' })
  const qa = q.rows.find((r) => r.id === 'A')
  assert.equal(qa.fee, 0)
  assert.equal(q.rows.find((r) => r.id === 'D').fee, 1187500, 'ใบเสร็จของแถวซ่อนอยู่ในช่วง แสดงแต่ไม่นับ')
  assert.equal(q.totals.fee, 0)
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
    assert.equal(r.receiptTotal, sum, r.id)
    assert.equal(r.fee, r.interestReceipts ? 0 : sum, r.id)
    assert.ok(r.feeDocs.every((d) => d.status !== 'void'))
  }
})

test('สัญญาเงินทุนบริษัท (เจ้าของแจ้ง 17 ธ.ค. 2569): ใบเสร็จค่าดอกเบี้ยไม่ถูกนับซ้ำกับดอกเบี้ยในระบบ', () => {
  // ค่าเริ่มต้น: ไม่มีค่านายหน้า ใบเสร็จตรงกับดอกเบี้ยในระบบ (70,000 + 280,000) จึงไม่มีคำเตือน
  const s = buildFinanceSummary(input, DEFAULT_PREFS)
  const b = s.rows.find((r) => r.id === 'B')
  assert.equal(b.fee, 0)
  assert.equal(b.upfront + b.interest, b.receiptTotal)
  assert.doesNotMatch(b.note, /ไม่เท่ากับดอกเบี้ยในระบบ/)
  // สั่งนับ + ติ๊กทุกส่วน: นับเงินก้อนนี้ครั้งเดียว ยอดค่าบริการรวมไม่มีใบเสร็จของ B
  const all = buildFinanceSummary(input, { ...DEFAULT_PREFS, parts: { fee: true, upfront: true, interest: true }, include: { B: true } })
  const b2 = all.rows.find((r) => r.id === 'B')
  assert.equal(b2.counted, 350000)
  assert.equal(all.totals.fee, 300000 + 300000, 'ยอดค่าบริการเท่าเดิม ไม่มีใบเสร็จค่าดอกเบี้ย')
  assert.equal(all.totals.income, all.rows.filter((r) => r.included).reduce((t, r) => t + r.counted, 0) + all.totals.unmatched)
  // สั่งนับแต่ติ๊กแค่ใบเสร็จ: นับได้ศูนย์ พร้อมบอกว่าต้องติ๊กส่วนดอกเบี้ย
  const feeOnly = buildFinanceSummary(input, { ...NO_COMPANY, include: { B: true } })
  const b3 = feeOnly.rows.find((r) => r.id === 'B')
  assert.equal(b3.counted, 0)
  assert.equal(b3.note, 'ดอกเบี้ยของสัญญานี้นับเมื่อติ๊กดอกเบี้ยจากสัญญาเงินทุนบริษัท')
  assert.doesNotMatch(b3.note, /เจ้าของสั่งนับเอง|เงินทุนของบริษัท/)
  // สลิปหาย: ยอดไม่ตรงกัน → เตือนให้ตรวจ ระบบไม่เลือกตัวเลขเอง
  const noSlip = buildFinanceSummary({ ...input, paymentRecords: { ...input.paymentRecords, B: {} } }, DEFAULT_PREFS)
  const b4 = noSlip.rows.find((r) => r.id === 'B')
  assert.match(b4.note, /ใบเสร็จค่าดอกเบี้ยรวม 350,000 ไม่เท่ากับดอกเบี้ยในระบบ 70,000 \(หักล่วงหน้า \+ สลิป\) — ตรวจเอกสาร/)
  assert.equal(b4.fee, 0)
  // สัญญาค่านายหน้า/รับดอกเบี้ยแทน ไม่ถูกแตะ
  for (const r of s.rows.filter((x) => x.incomeType !== 'company')) assert.equal(r.fee, r.receiptTotal, r.id)
})

test('validateSnapshot: ไฟล์ดีผ่าน · เลขที่ซ้ำ/ไม่มีวันที่ไม่ผ่าน · งบต้องเป็นงวด YYYY หรือ YYYY-MM ไม่ซ้ำ', () => {
  assert.deepEqual(validateSnapshot(snapshot), [])
  const bad = { ...snapshot, receipts: [...snapshot.receipts, { serial: 'RE1', date: 'x', total: 'y' }] }
  const errors = validateSnapshot(bad)
  assert.ok(errors.some((e) => e.includes('ซ้ำ')))
  assert.ok(errors.some((e) => e.includes('วันที่')))
  assert.ok(errors.some((e) => e.includes('ยอด')))
  assert.deepEqual(validateSnapshot(null), ['ไม่มีข้อมูล'])
  assert.ok(validateSnapshot({ ...snapshot, version: 2 }).length > 0)
  const badPnl = validateSnapshot({ ...snapshot, pnl: [...snapshot.pnl, { period: 'abc', totalExpenses: 1 }, { period: '2026', totalExpenses: 'x' }] })
  assert.ok(badPnl.some((e) => e.includes('งวดต้องเป็น')))
  assert.ok(badPnl.some((e) => e.includes('งวด 2026 ซ้ำ')))
  assert.ok(badPnl.some((e) => e.includes('ค่าใช้จ่ายรวมไม่ถูกต้อง')))
  assert.deepEqual(validateSnapshot({ ...snapshot, pnl: undefined }), [], 'ไม่มีงบก็ยังใช้ได้')
  // รายการในใบเป็นช่องเสริม: ไม่มีผ่าน · มีแต่ไม่ใช่รายการ หรือยอดในรายการไม่ใช่ตัวเลข = ไม่ผ่าน
  const badItems = validateSnapshot({ ...snapshot, expenses: [...snapshot.expenses,
    { serial: 'EXP9', date: '2026-03-01', total: 1, items: 'x' },
    { serial: 'EXP10', date: '2026-03-02', total: 1, items: [{ desc: 'a', total: 'nan' }, 7] },
  ] })
  assert.ok(badItems.some((e) => e.includes('expenses[4] items ต้องเป็นรายการ')))
  assert.ok(badItems.some((e) => e.includes('expenses[5].items[0] ยอดไม่ถูกต้อง')))
  assert.ok(badItems.some((e) => e.includes('expenses[5].items[1] ไม่ใช่รายการ')))
  assert.deepEqual(validateSnapshot({ ...snapshot, expenses: [{ serial: 'EXP8', date: '2026-03-01', total: 1, items: [] }] }), [], 'รายการว่างก็ผ่าน')
})

test('กดดูรายการในใบ: เดือน/ผู้รับเงินถือเอกสารของตัวเอง (docs) เรียงตามวัน · รายการตามสำเนาไม่คำนวณเพิ่ม · ป้ายใบ · สำเนาเก่าไม่มีรายการ', () => {
  const s = buildFinanceSummary(input)
  const jan = s.expensesByMonth.find((m) => m.month === '2026-01')
  assert.deepEqual(jan.docs.map((d) => d.serial), ['EXP2', 'EXP3'])
  assert.equal(jan.count, jan.docs.length)
  assert.equal(jan.total, 31603.93, 'ยอดเดือนยังเป็นผลบวกของยอดใบ ไม่ใช่ผลบวกของรายการ (VAT อยู่นอกรายการ)')
  assert.equal(jan.docs[1].items[0].total, 1499)
  assert.equal(jan.docs[1].vat, 104.93)
  const rent = s.expensesByVendor.find((v) => v.vendor === 'ค่าเช่า')
  assert.deepEqual(rent.docs.map((d) => d.serial), ['EXP1', 'EXP2'], 'ใบที่ยกเลิก (EXP4) ไม่อยู่ในผู้รับเงิน')
  assert.equal(s.counts.expensesWithItems, 2)
  assert.deepEqual(s.expenses.map((e) => e.serial), ['EXP1', 'EXP2', 'EXP3'])
  assert.equal(hasExpenseItems(jan.docs[0]), true)
  assert.equal(hasExpenseItems(s.expenses[0]), false, 'EXP1 เป็นสำเนาเก่า ไม่มีรายการ')
  assert.equal(hasExpenseItems(null), false)
  assert.deepEqual(expenseDocTags(jan.docs[1]), ['VAT 104.93', 'หัก ณ ที่จ่าย', 'เงินสด', 'อ้างอิง INV-X1'])
  assert.deepEqual(expenseDocTags(jan.docs[0]), ['หัก ณ ที่จ่าย', 'โอนเงิน'])
  assert.deepEqual(expenseDocTags({ payment: 'somethingNew', vat: 70000 }), ['VAT 70,000.00', 'somethingNew'], 'ช่องทางที่ไม่รู้จักแสดงตามเดิม')
  assert.deepEqual(expenseDocTags(s.expenses[0]), [])
  assert.deepEqual(expenseDocTags(null), [])
  // สำเนาที่ไม่มีรายการเลย: นับได้ 0 ให้หน้าเว็บบอกให้ซิงก์ใหม่ · ยอดและจำนวนใบไม่เปลี่ยน
  const old = buildFinanceSummary({ ...input, snapshot: { ...snapshot, expenses: snapshot.expenses.map(({ items, vat, wht, payment, reference, note, ...rest }) => rest) } })
  assert.equal(old.counts.expensesWithItems, 0)
  assert.equal(old.counts.expenses, s.counts.expenses)
  assert.equal(old.totals.expenseDocs, s.totals.expenseDocs)
})

test('หักตามงบกำไรขาดทุน: ทั้งหมด/ปีเต็มใช้งบรายปี · กำหนดเองใช้งบรายเดือน · สูตรบอกว่าหักตามงบ', () => {
  assert.deepEqual(EXPENSE_BASES.map((b) => b.key), ['docs', 'pnl'])
  const all = buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl' })
  assert.equal(all.expenseBasis, 'pnl')
  assert.equal(all.expenseReason, '')
  assert.equal(all.totals.expenses, 100000, 'งบรายปี 2025 + 2026')
  assert.equal(all.totals.expenseDocs, 61603.93, 'ยอดเอกสาร EXP ยังคำนวณไว้ให้เทียบ')
  assert.equal(all.totals.net, 605000 + 350000 - 100000)
  assert.equal(all.pnlBasis.basis, 'annual')
  assert.deepEqual(all.pnlBasis.entries.map((p) => p.period), ['2025', '2026'])
  assert.deepEqual(all.pnlBasis.groups.map((g) => [g.code, g.value]), [['53030', 85000], ['59900', 15000]], 'กลุ่มบัญชีรวมข้ามปี เรียงมากไปน้อย')
  assert.match(describeFormula(all), /− ค่าใช้จ่ายตามงบกำไรขาดทุนใน FlowAccount$/)
  assert.match(describeFormula(buildFinanceSummary(input, DEFAULT_PREFS)), /− ค่าใช้จ่ายตามเอกสาร EXP ใน FlowAccount$/)

  const year = buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'year', year: 2026 })
  assert.equal(year.totals.expenses, 70000, 'ปีเต็มใช้งบรายปี ไม่ใช่ผลบวกรายเดือน')
  assert.equal(year.pnlBasis.basis, 'annual')
  assert.deepEqual(year.pnlMonthly.map((p) => p.period), ['2026-01', '2026-02'], 'งบรายเดือนในช่วงไว้แสดง')

  const custom = buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'custom', from: '2025-12', to: '2026-01' })
  assert.equal(custom.totals.expenses, 50000, 'ธ.ค. 68 + ม.ค. 69 จากงบรายเดือน')
  assert.equal(custom.pnlBasis.basis, 'monthly')
  assert.equal(custom.pnlBasis.entries.length, 2)
  assert.deepEqual(custom.pnlBasis.groups.map((g) => [g.code, g.value]), [['53030', 42000], ['59900', 8000]])
  assert.equal(custom.totals.net, custom.totals.income - 50000)

  // ปลายเปิดยึดเดือนที่สำเนามี: "ตั้งแต่ต้น" = เดือนแรกที่มีงบ · "ปัจจุบัน" = เดือนสุดท้ายที่มีงบ
  assert.equal(buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'custom', from: '', to: '2025-12' }).totals.expenses, 30000)
  assert.equal(buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'custom', from: '2026-02', to: '' }).totals.expenses, 40000)
})

test('หักตามงบ: เดือนที่งบไม่มี = null ไม่ใช่ 0 พร้อมเหตุผล · ไม่มีสำเนา/ไม่มีงบก็ null · ปีที่ไม่มีงบก็ null', () => {
  const gap = buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'custom', from: '2026-02', to: '2026-03' })
  assert.equal(gap.totals.expenses, null)
  assert.equal(gap.totals.net, null)
  assert.equal(gap.totals.expensePnl, null)
  assert.ok(gap.totals.expenseDocs >= 0, 'ยอดเอกสารยังมี')
  assert.deepEqual(gap.pnlBasis.missing, ['2026-03'])
  assert.match(gap.expenseReason, /มี\.ค\. 69/)
  // ระบุต้นช่วงก่อนเดือนแรกที่มีงบ = ขาด ไม่ใช่ศูนย์
  const early = buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'custom', from: '2025-10', to: '2025-12' })
  assert.equal(early.totals.expenses, null)
  assert.deepEqual(early.pnlBasis.missing, ['2025-10'])
  // ปีที่ไม่มีงบรายปีและไม่มีรายเดือนเลย
  const y27 = buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'year', year: 2027 })
  assert.equal(y27.totals.expenses, null)
  assert.equal(y27.pnlBasis.missing.length, 12)
  // ไม่มีสำเนา: แบบงบ null (แบบเอกสารยังเป็น 0 ตามเดิม)
  const none = buildFinanceSummary({ ...input, snapshot: null }, { ...DEFAULT_PREFS, expenseBasis: 'pnl' })
  assert.equal(none.totals.expenses, null)
  assert.equal(none.totals.net, null)
  assert.match(none.expenseReason, /ไม่มีงบกำไรขาดทุน/)
  assert.equal(buildFinanceSummary({ ...input, snapshot: null }, DEFAULT_PREFS).totals.expenses, 0)
  // สำเนาที่มีแต่งบรายปี: ช่วงกำหนดเองคิดไม่ได้ แต่ปีเต็มยังได้
  const annualOnly = { ...snapshot, pnl: snapshot.pnl.filter((p) => /^\d{4}$/.test(p.period)) }
  const ao = buildFinanceSummary({ ...input, snapshot: annualOnly }, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'custom', from: '2026-01', to: '2026-02' })
  assert.equal(ao.totals.expenses, null)
  assert.match(ao.expenseReason, /มีแต่งบรายปี/)
  assert.equal(buildFinanceSummary({ ...input, snapshot: annualOnly }, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'year', year: 2025 }).totals.expenses, 30000)
  // ค่าแปลกใน prefs ถอยเป็นเอกสาร
  assert.equal(buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'weird' }).expenseBasis, 'docs')
})

test('pnlExpensesForPeriod / monthRange โดยตรง', () => {
  const monthlyOnly = snapshot.pnl.filter((p) => /^\d{4}-\d{2}$/.test(p.period))
  const r = pnlExpensesForPeriod(monthlyOnly, null)
  assert.equal(r.total, 100000, 'ไม่มีรายปีจึงรวมรายเดือนทั้งหมด')
  assert.equal(r.basis, 'monthly')
  // ปีเต็มที่ไม่มีงบรายปี แต่รายเดือนครบ 12 เดือน → ใช้รายเดือน
  const full = []
  for (const m of monthRange('2026-01', '2026-12')) full.push({ period: m, totalExpenses: 100, expenses: [] })
  const y = pnlExpensesForPeriod(full, resolvePeriod({ preset: 'year', year: 2026 }))
  assert.equal(y.total, 1200)
  assert.equal(y.basis, 'monthly')
  assert.equal(pnlExpensesForPeriod([], null).total, null)
  assert.equal(pnlExpensesForPeriod([{ period: '2026', totalExpenses: 'x' }], null).total, null, 'ยอดไม่เป็นตัวเลขไม่นับ')
  assert.deepEqual(monthRange('2025-11', '2026-02'), ['2025-11', '2025-12', '2026-01', '2026-02'])
  assert.deepEqual(monthRange('2026-02', '2026-01'), [])
  assert.deepEqual(monthRange('x', '2026-01'), [])
})

// 16 ธ.ค. 2569: การ์ด สัญญาที่ไม่นับ บอกเหตุตามจริง (เดิมเขียนตายตัวว่า เงินทุนของบริษัท / ยกเลิก) · เงินมีสตางค์แสดง 2 หลัก
test('excludedReasonLine สรุปเหตุที่ไม่นับเป็นบรรทัดสั้น · formatAmount มีสตางค์ 2 หลัก เต็มบาทไม่มีทศนิยม', () => {
  const rows = [
    { included: true, excludeReason: '' },
    { included: false, excludeReason: 'เงินทุนของบริษัท' },
    { included: false, excludeReason: 'เงินทุนของบริษัท' },
  ]
  assert.equal(excludedReasonLine(rows), 'เงินทุนของบริษัท 2 ฉบับ')
  assert.equal(excludedReasonLine([...rows, { included: false, excludeReason: 'ซ่อน/ยกเลิกในระบบ — ไม่ใช่สัญญาที่มีผล' }, { included: false, excludeReason: '' }]), 'เงินทุนของบริษัท 2 ฉบับ · ซ่อน/ยกเลิกในระบบ 1 ฉบับ · ไม่นับ 1 ฉบับ')
  assert.equal(excludedReasonLine([{ included: true }]), 'นับครบทุกสัญญา')
  assert.equal(excludedReasonLine(undefined), 'นับครบทุกสัญญา')
  assert.equal(formatAmount(111591.9), '111,591.90')
  assert.equal(formatAmount(60000), '60,000')
  assert.equal(formatAmount(0), '0')
  assert.equal(formatAmount(0.1 + 0.2), '0.30')
  assert.equal(formatAmount(1000.004), '1,000')
  assert.equal(formatAmount(null), '0')
})

test('รับค่าคอมมิชชั่น (ไม่มี Advance): ใบเสร็จเป็นค่านายหน้าทั้งก้อน ไม่แยก 2% และดอกเบี้ยหักล่วงหน้าไม่ใช่รายได้บริษัท', () => {
  const make = (incomeType) => buildFinanceSummary({
    customers: [{ id: 'N', name: 'สมศรี ตัวอย่าง', fullLabel: 'จำนอง N', type: 'จำนอง', principal: 1000000, amount: 12500, freq: 'รายเดือน', incomeType, payments: [{ dateStr: '2026-07-01' }], disbursement: {} }],
    statuses: {},
    paymentRecords: { N: { 1: { amountPaid: 12500, paidAt: '2026-06-01', slipId: 'ADVANCE_DEDUCTION' } } },
    paymentAdditions: [],
    topups: [],
    snapshot: { ...snapshot, receipts: [{ serial: 'REN', date: '2026-06-01', contact: 'สมศรี ตัวอย่าง', total: 30000 }] },
  }).rows.find((r) => r.id === 'N')
  const row = make('commission_no_advance')
  assert.equal(row.fee, 30000)
  assert.equal(row.advanceEstimate, 0)
  assert.equal(row.serviceEstimate, 30000)
  assert.equal(row.included, true)
  assert.equal(row.counted, 30000)
  assert.equal(row.upfront, 12500)
  assert.equal(make('commission').advanceEstimate, 20000, 'ประเภทเดิมยังแยก Advance 2%')
  assert.equal(INCOME_TYPE_LABEL.commission_no_advance, 'รับค่าคอมมิชชั่น (ไม่มี Advance)')
})
