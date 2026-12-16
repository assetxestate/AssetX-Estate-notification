// เทสต์ช่องติ๊ก "ไม่นับค่าเช่าอาคารสำนักงานเป็นค่าใช้จ่าย" ของหน้า /finance (เจ้าของขอ 16 ธ.ค. 2569) — ข้อมูลสมมติทั้งหมด ไม่ใช้ชื่อ/ยอดจริง
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PREFS, RENT_ACCOUNT, RENT_LABEL, buildFinanceSummary, describeFormula, rentForPeriod, rentOfDoc } from './financeSummary.js'
import { buildManagerReport, renderManagerReportHtml } from './financeReport.js'
import { describeReportOptions, sameReportOptions, validateReportModel } from './financeShare.js'

const LANDLORD = 'ผู้ให้เช่า ทดสอบ'
const rentItem = (total, desc = 'ค่าเช่าอาคารสำนักงาน') => ({ desc, qty: 1, unit: 'เดือน', total, category: 'ค่าเช่าออฟฟิศ', account: RENT_ACCOUNT })

// เอกสาร EXP ปี 2569: ค่าเช่า ม.ค. · ค่าน้ำไฟของผู้ให้เช่ารายเดียวกัน (ต้องนับ) · เครื่องเขียน · ค่าเช่าสองเดือนในใบเดียว · ใบค่าเช่าที่ยกเลิก (ไม่นับอยู่แล้ว) · ใบผสม (หักเฉพาะบรรทัดค่าเช่า)
const expenses = [
  { serial: 'EXP1', date: '2026-01-05', contact: LANDLORD, total: 30000, status: 'paid', wht: true, items: [rentItem(30000)] },
  { serial: 'EXP2', date: '2026-01-25', contact: LANDLORD, total: 8000, status: 'paid', items: [{ desc: 'ค่าไฟ', total: 7900, account: '53031.01' }, { desc: 'ค่าน้ำ', total: 100, account: '53031.02' }] },
  { serial: 'EXP3', date: '2026-02-03', contact: 'ร้านเครื่องเขียน ทดสอบ', total: 500, status: 'paid', items: [{ desc: 'กระดาษ', total: 500, account: '53032.03' }] },
  { serial: 'EXP4', date: '2026-03-02', contact: LANDLORD, total: 60000, status: 'paid', items: [rentItem(30000, 'ค่าเช่า ก.พ.'), rentItem(30000, 'ค่าเช่า มี.ค.')] },
  { serial: 'EXP5', date: '2026-03-10', contact: LANDLORD, total: 30000, status: 'voided', items: [rentItem(30000)] },
  { serial: 'EXP6', date: '2026-03-15', contact: 'ร้านผสม ทดสอบ', total: 1200, status: 'paid', items: [rentItem(1000, 'ค่าเช่าที่จอด'), { desc: 'อื่น ๆ', total: 200, account: '59910' }] },
]
const office = (value) => ({ code: '53030', name: 'ค่าใช้จ่ายสำนักงาน', value })
const other = (value) => ({ code: '59910', name: 'ค่าใช้จ่ายทั่วไป', value })
const snapshot = {
  version: 1,
  fetched_at: '2026-12-16T10:00:00+07:00',
  receipts: [{ serial: 'RE1', date: '2026-02-20', contact: 'ลูกค้า ทดสอบ', total: 200000, status: 'paid' }],
  expenses,
  pnl: [
    { period: '2026', totalRevenue: 200000, totalExpenses: 99700, netProfit: 100300, expenses: [office(99500), other(200)] },
    { period: '2026-01', totalRevenue: 0, totalExpenses: 38000, netProfit: -38000, expenses: [office(38000)] },
    { period: '2026-02', totalRevenue: 200000, totalExpenses: 500, netProfit: 199500, expenses: [office(500)] },
    { period: '2026-03', totalRevenue: 0, totalExpenses: 61200, netProfit: -61200, expenses: [office(61000), other(200)] },
  ],
}
const input = { customers: [], statuses: {}, paymentRecords: {}, paymentAdditions: [], topups: [], snapshot, today: '2026-12-16' }
const prefs = (extra) => ({ ...DEFAULT_PREFS, preset: 'year', year: 2026, ...extra })

test('rentOfDoc: นับเฉพาะบรรทัดบัญชีค่าเช่าออฟฟิศ · ใบไม่มีรายการ = null (บอกไม่ได้) ไม่ใช่ 0', () => {
  assert.equal(rentOfDoc(expenses[0]), 30000)
  assert.equal(rentOfDoc(expenses[1]), 0, 'ค่าน้ำค่าไฟของผู้ให้เช่ารายเดียวกันไม่ใช่ค่าเช่า')
  assert.equal(rentOfDoc(expenses[3]), 60000)
  assert.equal(rentOfDoc(expenses[5]), 1000, 'ใบผสม: หักเฉพาะบรรทัดค่าเช่า')
  assert.equal(rentOfDoc({ serial: 'X', total: 30000 }), null)
  assert.equal(rentOfDoc({ serial: 'X', total: 30000, items: [] }), null)
  assert.equal(DEFAULT_PREFS.excludeRent, false, 'ค่าเริ่มต้น = นับค่าเช่าตามบัญชี')
})

test('หักแบบเอกสาร EXP: ไม่ติ๊ก = ตัวเลขเดิม · ติ๊ก = หักค่าเช่าออก ยุบเข้าแถวเดือนและผู้รับเงินได้', () => {
  const off = buildFinanceSummary(input, prefs())
  assert.equal(off.excludeRent, false)
  assert.equal(off.totals.expenseFlowAccount, 99700)
  assert.equal(off.totals.expenseDocs, 99700)
  assert.equal(off.totals.rent, 0)
  assert.equal(off.counts.rentDocs, 3, 'นับใบค่าเช่าเสมอ ไม่ขึ้นกับช่องติ๊ก (ใบที่ยกเลิกไม่นับ)')
  assert.equal(off.rent.total, 91000)
  assert.ok(!describeFormula(off).includes(RENT_LABEL))

  const on = buildFinanceSummary(input, prefs({ excludeRent: true }))
  assert.equal(on.excludeRent, true)
  assert.equal(on.totals.rent, 91000)
  assert.equal(on.totals.expenseFlowAccount, 8700)
  assert.equal(on.totals.expenses, 8700)
  assert.equal(on.totals.expenseDocs, 99700, 'ยอดเอกสาร EXP ยังเป็นยอดตามเอกสาร')
  assert.equal(on.totals.net, 200000 - 8700)
  assert.deepEqual(on.rent.byMonth, [{ month: '2026-01', amount: 30000 }, { month: '2026-03', amount: 61000 }])
  const months = Object.fromEntries(on.expensesByMonth.map((m) => [m.month, m.rent]))
  assert.deepEqual(months, { '2026-01': 30000, '2026-02': 0, '2026-03': 61000 })
  const landlord = on.expensesByVendor.find((v) => v.vendor === LANDLORD)
  assert.equal(landlord.total - landlord.rent, 8000, 'เหลือค่าน้ำค่าไฟของผู้ให้เช่า')
  assert.ok(describeFormula(on).includes(`ไม่นับ${RENT_LABEL}`))
})

test('หักตามงบ: งบรายปีและรายเดือนหักค่าเช่าตามวันที่ใบ · งบมีค่าเช่าน้อยกว่าใบ = null พร้อมเหตุผล ไม่เดา', () => {
  const annual = buildFinanceSummary(input, prefs({ expenseBasis: 'pnl', excludeRent: true }))
  assert.equal(annual.pnlBasis.basis, 'annual')
  assert.equal(annual.totals.expenseFlowAccount, 99700 - 91000)
  const monthly = buildFinanceSummary(input, { ...DEFAULT_PREFS, preset: 'custom', from: '2026-02', to: '2026-03', expenseBasis: 'pnl', excludeRent: true })
  assert.equal(monthly.pnlBasis.basis, 'monthly')
  assert.equal(monthly.totals.expenseFlowAccount, 500 + 61200 - 61000)

  // สำเนาไม่ตรงกัน: งบ มี.ค. มีกลุ่ม 53030 น้อยกว่าค่าเช่าตามใบ
  const bad = { ...snapshot, pnl: snapshot.pnl.map((p) => (p.period === '2026-03' ? { ...p, totalExpenses: 50200, expenses: [office(50000), other(200)] } : p)) }
  const badOn = buildFinanceSummary({ ...input, snapshot: bad }, { ...DEFAULT_PREFS, preset: 'custom', from: '2026-03', to: '2026-03', expenseBasis: 'pnl', excludeRent: true })
  assert.equal(badOn.totals.expenses, null)
  assert.equal(badOn.totals.net, null)
  assert.equal(badOn.totals.rent, null)
  assert.match(badOn.expenseReason, /น้อยกว่าค่าเช่าตามใบ/)
  const badOff = buildFinanceSummary({ ...input, snapshot: bad }, { ...DEFAULT_PREFS, preset: 'custom', from: '2026-03', to: '2026-03', expenseBasis: 'pnl' })
  assert.equal(badOff.totals.expenses, 50200, 'ไม่ติ๊ก = ไม่เกี่ยวกับการตรวจค่าเช่า')

  // ใบค่าเช่าอยู่ในปีที่ไม่มีงบรายปี (ทั้งหมด → ใช้งบรายปีที่มี) = บอกไม่ได้ว่างบมีค่าเช่าก้อนนั้น
  const extra = { ...snapshot, expenses: [...expenses, { serial: 'EXP0', date: '2025-12-05', contact: LANDLORD, total: 30000, status: 'paid', items: [rentItem(30000)] }] }
  const outside = buildFinanceSummary({ ...input, snapshot: extra }, { ...DEFAULT_PREFS, expenseBasis: 'pnl', excludeRent: true })
  assert.equal(outside.totals.expenses, null)
  assert.match(outside.expenseReason, /EXP0 อยู่นอกงวดงบ/)
  // แบบเอกสาร EXP ไม่ต้องเทียบงบ
  assert.equal(buildFinanceSummary({ ...input, snapshot: extra }, { ...DEFAULT_PREFS, excludeRent: true }).totals.expenseFlowAccount, 99700 + 30000 - 121000)
})

test('สำเนาเก่าไม่มีรายการในใบ: ติ๊กไม่นับค่าเช่า = null (บอกไม่ได้) · ไม่ติ๊กยังได้ตัวเลขตามเอกสาร', () => {
  const old = { ...snapshot, expenses: expenses.map(({ items, ...e }) => e) }
  const on = buildFinanceSummary({ ...input, snapshot: old }, prefs({ excludeRent: true }))
  assert.equal(on.totals.expenses, null)
  assert.equal(on.totals.net, null)
  assert.equal(on.rent.unknownDocs, 5)
  assert.match(on.expenseReason, /ไม่มีรายการในเอกสาร/)
  const off = buildFinanceSummary({ ...input, snapshot: old }, prefs())
  assert.equal(off.totals.expenses, 99700)
  // ตรวจตรง: ใบที่ไม่มีค่าเช่าเลยแต่มีรายการ ไม่ทำให้ null
  assert.equal(rentForPeriod([expenses[1], expenses[2]]).total, 0)
})

test('รายงานผู้จัดการ: ติ๊กไม่นับค่าเช่า = แถวเดือนและผู้รับเงินหักแล้ว ผลบวกเท่ายอดรวม · หมายเหตุบอกจำนวน · ไม่ติ๊ก = เหมือนเดิม', () => {
  const now = new Date('2026-12-16T09:00:00+07:00')
  const off = buildManagerReport(buildFinanceSummary(input, prefs()), { now })
  assert.equal(off.rent.excluded, false)
  assert.equal(off.totals.rent, 0)
  assert.deepEqual(off.months.map((m) => m.total), [38000, 500, 61200])
  assert.ok(!off.notes.some((n) => n.includes(RENT_LABEL)))

  const on = buildManagerReport(buildFinanceSummary(input, prefs({ excludeRent: true })), { now })
  assert.equal(on.rent.excluded, true)
  assert.equal(on.rent.removed, 91000)
  assert.equal(on.rent.docs, 3)
  assert.deepEqual(on.months.map((m) => m.total), [8000, 500, 200])
  assert.equal(on.months.reduce((s, m) => s + m.total, 0), on.totals.expenseFlowAccount, 'ผลบวกรายเดือน = ยอดรวม FlowAccount')
  assert.equal(on.topVendors.find((v) => v.vendor === LANDLORD).total, 8000)
  assert.ok(on.notes.some((n) => n.includes(`ไม่นับ${RENT_LABEL} 91,000 บาท (3 ฉบับ)`)))
  const html = renderManagerReportHtml(on, { autoPrint: false })
  assert.ok(html.includes(`ไม่นับ${RENT_LABEL}`))
  assert.ok(html.includes('8,700'))

  const pnlOn = buildManagerReport(buildFinanceSummary(input, { ...DEFAULT_PREFS, preset: 'custom', from: '2026-01', to: '2026-03', expenseBasis: 'pnl', excludeRent: true }), { now })
  assert.deepEqual(pnlOn.months.map((m) => m.total), [8000, 500, 200])
  assert.equal(pnlOn.totals.expenseFlowAccount, 8700)
})

test('ลิงก์ผู้จัดการ: ตัวเลือกบอกว่าไม่นับค่าเช่า · ลิงก์รุ่นก่อน (ไม่มีช่อง rent) กับหน้าที่ไม่ติ๊กได้ข้อความเดียวกัน · ตรวจรูปก้อน', () => {
  const now = new Date('2026-12-16T09:00:00+07:00')
  const off = buildManagerReport(buildFinanceSummary(input, prefs()), { now })
  const on = buildManagerReport(buildFinanceSummary(input, prefs({ excludeRent: true })), { now })
  const { rent, ...legacy } = off
  assert.ok(rent)
  assert.ok(describeReportOptions(on).text.endsWith(' · ไม่นับค่าเช่าอาคาร'))
  assert.equal(describeReportOptions(on).rentExcluded, true)
  assert.equal(describeReportOptions(off).text, describeReportOptions(legacy).text)
  assert.ok(sameReportOptions(off, legacy))
  assert.ok(!sameReportOptions(on, off), 'ติ๊กไม่นับค่าเช่าแล้วลิงก์เดิมต้องถูกเตือนว่าต่างจากหน้า')
  assert.equal(validateReportModel(on).ok, true)
  assert.equal(validateReportModel(legacy).ok, true, 'ก้อนรุ่นก่อนไม่มีช่อง rent ยังผ่าน')
  assert.equal(validateReportModel({ ...on, rent: 'x' }).ok, false)
})
