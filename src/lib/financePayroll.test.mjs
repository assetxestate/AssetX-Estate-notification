// เทสต์ค่าจ้างพนักงานจากไฟล์เงินเดือน (นอก FlowAccount) ในหน้า /finance — ข้อมูลสมมติทั้งหมด ไม่ใช้ยอดจริงของพนักงาน
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PREFS, PAYROLL_LABEL, buildFinanceSummary, describeFormula, payrollForPeriod, resolvePeriod, validatePayroll,
} from './financeSummary.js'
import { buildManagerReport, renderManagerReportHtml } from './financeReport.js'
import { validateReportModel } from './financeShare.js'

const month = (m, over = {}) => ({
  month: m,
  period_start: `${m}-01`,
  period_end: `${m}-28`,
  pay_date: `${m}-28`,
  headcount: 2,
  salary: 30000,
  ot: 0,
  other_income: 0,
  gross: 30000,
  sso_employee: 1500,
  pnd1: 0,
  other_deductions: 0,
  deductions: 1500,
  net: 28500,
  booked_in_flowaccount: false,
  flowaccount_salary: 0,
  ...over,
})

const payroll = {
  version: 1,
  kind: 'payroll',
  generated_at: '2026-12-14T19:00:00+07:00',
  source: 'ไฟล์ทดสอบ',
  booked_through: '2026-01',
  months: [
    month('2025-12', { booked_in_flowaccount: true, flowaccount_salary: 30000 }),
    month('2026-01', { booked_in_flowaccount: true, flowaccount_salary: 30000 }),
    month('2026-02'),
    month('2026-03', { headcount: 3, salary: 50000, gross: 50000, deductions: 2500, sso_employee: 2500, net: 47500 }),
    month('2026-12', { pay_date: '2026-12-30' }),   // ยังไม่ถึงวันจ่าย ณ วันที่ทดสอบ
  ],
  warnings: ['เดือนหนึ่งวันที่จ่ายอยู่ผิดเดือน (ตัวอย่าง)'],
}
const today = '2026-12-14'

const customers = [
  { id: 'A', name: 'สมหญิง ใจดี', fullLabel: 'ขายฝาก A', type: 'ขายฝาก', principal: 6000000, amount: 75000, freq: 'รายเดือน', incomeType: 'commission', payments: [{ dateStr: '2026-03-06' }], disbursement: {} },
]
const snapshot = {
  version: 1,
  fetched_at: '2026-12-12T10:00:00+07:00',
  receipts: [{ serial: 'RE1', date: '2026-02-20', contact: 'สมหญิง ใจดี', total: 300000, status: 'paid' }],
  expenses: [
    { serial: 'EXP1', date: '2026-01-08', contact: 'ค่าเช่า', total: 30000, status: 'paid' },
    { serial: 'EXP2', date: '2026-03-01', contact: 'ค่าเช่า', total: 30000, status: 'paid' },
  ],
  pnl: [
    { period: '2026', totalRevenue: 300000, totalExpenses: 100000, netProfit: 200000, revenue: [], expenses: [{ code: '53010', name: 'ค่าใช้จ่ายเกี่ยวกับพนักงาน', value: 30000 }, { code: '53030', name: 'สำนักงาน', value: 70000 }] },
  ],
}
const input = { customers, statuses: {}, paymentRecords: {}, paymentAdditions: [], topups: [], snapshot, payroll, today }

test('validatePayroll: ไฟล์ดีผ่าน · ไม่ใช่ payroll / เดือนซ้ำ / ยอดไม่สอดคล้อง / มีช่องรายคน ไม่ผ่าน', () => {
  assert.deepEqual(validatePayroll(payroll), [])
  assert.ok(validatePayroll(null).length)
  assert.ok(validatePayroll({ ...payroll, kind: 'snapshot' }).some((e) => /kind/.test(e)))
  assert.ok(validatePayroll({ ...payroll, months: [month('2026-02'), month('2026-02')] }).some((e) => /ซ้ำ/.test(e)))
  assert.ok(validatePayroll({ ...payroll, months: [month('2026-02', { gross: 31000 })] }).some((e) => /รวมรายได้/.test(e)))
  assert.ok(validatePayroll({ ...payroll, months: [month('2026-02', { net: 1 })] }).some((e) => /จ่ายสุทธิ/.test(e)))
  assert.ok(validatePayroll({ ...payroll, months: [month('2026-02', { booked_in_flowaccount: true, flowaccount_salary: 99999 })] }).some((e) => /flowaccount_salary/.test(e)))
  assert.ok(validatePayroll({ ...payroll, months: [month('2026-02', { names: ['ก'] })] }).some((e) => /รายคน/.test(e)), 'ช่องรายคนต้องถูกปฏิเสธ')
  assert.ok(validatePayroll({ ...payroll, months: [month('2026-02', { pay_date: 'พรุ่งนี้' })] }).some((e) => /วันที่จ่าย/.test(e)))
})

test('payrollForPeriod: กรองตามเดือน · เดือนที่ยังไม่ถึงวันจ่ายไม่นับ · หักตามงบไม่นับเดือนที่ FlowAccount ลงแล้ว', () => {
  const all = payrollForPeriod(payroll, null, { today })
  assert.deepEqual(all.rows.map((r) => r.month), ['2025-12', '2026-01', '2026-02', '2026-03', '2026-12'])
  assert.equal(all.total, 28500 + 28500 + 28500 + 47500)   // แบบเอกสาร: ทุกเดือนที่จ่ายแล้วหักจ่ายสุทธิ (ไม่ใช่รวมรายได้) · ธ.ค. 69 รอวันจ่าย
  assert.equal(all.rows[2].amount, all.rows[2].net, 'ยอดที่หัก = จ่ายสุทธิ')
  assert.ok(all.rows[2].amount < all.rows[2].gross, 'ปกส. พนักงาน/ภ.ง.ด.1 ที่หักไว้ไม่ถูกนับ (อยู่ในใบนำส่งของ FlowAccount)')
  assert.equal(all.rows[2].withheld, 1500)
  assert.equal(all.rows[3].withheld, 2500)
  assert.equal(all.countedMonths, 4)
  assert.deepEqual(all.pendingMonths, ['2026-12'])
  assert.equal(all.rows[4].counted, false)
  assert.equal(all.rows[4].amount, 0)
  assert.equal(all.rows[4].reason, 'รอวันจ่าย')

  const pnl = payrollForPeriod(payroll, null, { basis: 'pnl', today })
  assert.equal(pnl.total, 28500 + 47500)   // ธ.ค. 68 และ ม.ค. 69 อยู่ในงบแล้ว
  assert.equal(pnl.rows[0].amount, 0)
  assert.equal(pnl.rows[0].reason, 'อยู่ในงบ FlowAccount แล้ว')
  assert.equal(pnl.rows[0].counted, true)
  // FlowAccount ลงไว้บางส่วน: หักเฉพาะจ่ายสุทธิส่วนที่เกิน
  const partialPnl = payrollForPeriod({ ...payroll, months: [month('2026-02', { booked_in_flowaccount: true, flowaccount_salary: 20000 })] }, null, { basis: 'pnl', today })
  assert.equal(partialPnl.rows[0].amount, 8500)
  assert.equal(partialPnl.rows[0].reason, 'อยู่ในงบ FlowAccount บางส่วน')

  const year = payrollForPeriod(payroll, resolvePeriod({ preset: 'year', year: 2026 }), { today })
  assert.deepEqual(year.rows.map((r) => r.month), ['2026-01', '2026-02', '2026-03', '2026-12'])
  const custom = payrollForPeriod(payroll, resolvePeriod({ preset: 'custom', from: '2026-02', to: '2026-02' }), { today })
  assert.deepEqual(custom.rows.map((r) => r.month), ['2026-02'])
  assert.equal(custom.total, 28500)

  // วันจ่ายวันนี้พอดี = จ่ายแล้ว
  assert.equal(payrollForPeriod(payroll, null, { today: '2026-12-30' }).countedMonths, 5)
  // ไม่มีไฟล์
  assert.deepEqual(payrollForPeriod(null, null, { today }), { rows: [], total: 0, countedMonths: 0, pendingMonths: [], basis: 'docs' })
})

test('buildFinanceSummary: ค่าใช้จ่าย = FlowAccount + ค่าจ้าง · ไม่ติ๊ก = FlowAccount อย่างเดียว · ไม่มีไฟล์ = เหมือนเดิมและบอกว่าไม่มี', () => {
  const s = buildFinanceSummary(input, DEFAULT_PREFS)
  assert.equal(s.hasPayroll, true)
  assert.equal(s.includePayroll, true)
  assert.equal(s.totals.expenseFlowAccount, 60000)
  assert.equal(s.totals.payroll, 133000)
  assert.equal(s.totals.expenses, 193000)
  assert.equal(s.totals.net, 300000 - 193000)
  assert.equal(s.counts.payrollMonths, 4)
  assert.deepEqual(s.payroll.pendingMonths, ['2026-12'])
  assert.deepEqual(s.payroll.warnings, payroll.warnings)
  assert.match(describeFormula(s), /− ค่าจ้างพนักงานตามไฟล์เงินเดือน$/)

  const off = buildFinanceSummary(input, { ...DEFAULT_PREFS, includePayroll: false })
  assert.equal(off.totals.payroll, 0)
  assert.equal(off.totals.expenses, 60000)
  assert.equal(off.counts.payrollMonths, 0)
  assert.equal(off.payroll.total, 133000, 'ยอดในการ์ดยังแสดงให้เห็นแม้ไม่ติ๊ก')
  assert.doesNotMatch(describeFormula(off), /ค่าจ้าง/)

  const none = buildFinanceSummary({ ...input, payroll: null }, DEFAULT_PREFS)
  assert.equal(none.hasPayroll, false)
  assert.equal(none.totals.payroll, 0)
  assert.equal(none.totals.expenses, 60000)
  assert.deepEqual(none.payroll.rows, [])
  assert.doesNotMatch(describeFormula(none), /ค่าจ้าง/)

  // หักตามงบปีเต็ม: งบ 100,000 + ค่าจ้างเฉพาะเดือนที่ไม่อยู่ในงบ (ก.พ. + มี.ค. 69 · ม.ค. 69 ลงแล้ว) · ธ.ค. 68 นอกช่วง
  const pnl = buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'year', year: 2026 })
  assert.equal(pnl.totals.expenseFlowAccount, 100000)
  assert.equal(pnl.totals.payroll, 76000)
  assert.equal(pnl.totals.expenses, 176000)
  // งบไม่ครบ = null ทั้งก้อน แม้มีค่าจ้าง (ห้ามกลายเป็นตัวเลขค่าจ้างอย่างเดียว)
  const partial = buildFinanceSummary(input, { ...DEFAULT_PREFS, expenseBasis: 'pnl', preset: 'custom', from: '2026-02', to: '2026-03' })
  assert.equal(partial.totals.expenseFlowAccount, null)
  assert.equal(partial.totals.expenses, null)
  assert.equal(partial.totals.net, null)
})

test('รายงานผู้จัดการ: มีส่วนค่าจ้างรายเดือน ยอดรวมแยกจาก FlowAccount และหมายเหตุ · ก้อนรายงานผ่านด่านลิงก์ชั่วคราว', () => {
  const now = new Date(2026, 11, 14, 19, 30)
  const m = buildManagerReport(buildFinanceSummary(input, DEFAULT_PREFS), { now })
  assert.equal(m.payroll.included, true)
  assert.equal(m.payroll.total, 133000)
  assert.equal(m.payroll.countedMonths, 4)
  assert.deepEqual(m.payroll.months.map((r) => [r.month, r.amount, r.counted]), [['2025-12', 28500, true], ['2026-01', 28500, true], ['2026-02', 28500, true], ['2026-03', 47500, true], ['2026-12', 0, false]])
  assert.equal(m.payroll.label, PAYROLL_LABEL)
  assert.equal(m.totals.expenseFlowAccount, 60000)
  assert.equal(m.totals.payroll, 133000)
  assert.equal(m.totals.expenses, 193000)
  assert.equal(m.counts.payrollMonths, 4)
  assert.ok(m.notes.some((n) => /ค่าจ้างพนักงาน 133,000 บาท \(4 เดือน\)/.test(n)))
  assert.ok(m.notes.some((n) => /ยังไม่ถึงวันจ่าย ธ\.ค\. 69/.test(n)))
  assert.match(m.formula, /− ค่าจ้างพนักงานตามไฟล์เงินเดือน$/)
  assert.equal(validateReportModel(m).ok, true)

  const html = renderManagerReportHtml(m)
  assert.ok(html.includes('ค่าจ้างพนักงาน · ไฟล์เงินเดือน (นอก FlowAccount)'))
  assert.ok(html.includes('รวมค่าจ้างพนักงาน (4 เดือน)'))
  assert.ok(html.includes('฿133,000'))
  assert.ok(html.includes('FlowAccount 60,000 + ค่าจ้างพนักงาน 133,000'))
  assert.ok(html.includes('รวมค่าใช้จ่าย FlowAccount'))
  assert.ok(html.includes('฿193,000'))
  assert.ok(html.includes('รอวันจ่าย'))
  const paySection = html.slice(html.indexOf('ค่าจ้างพนักงาน · ไฟล์เงินเดือน'), html.indexOf('รวมค่าจ้างพนักงาน ('))
  assert.ok(paySection.includes('28,500') && paySection.includes('47,500'), 'รายเดือนในรายงานผู้จัดการ = จ่ายสุทธิ')
  assert.ok(!paySection.includes('50,000') && !/\b1,500\b/.test(paySection), 'รวมรายได้และส่วนที่หักไว้ไม่อยู่ในรายงานผู้จัดการ')

  // ไม่ติ๊ก: ไม่มีตารางค่าจ้าง แต่หมายเหตุบอกว่ายังไม่รวม
  const off = buildManagerReport(buildFinanceSummary(input, { ...DEFAULT_PREFS, includePayroll: false }), { now })
  assert.equal(off.payroll.included, false)
  assert.deepEqual(off.payroll.months, [])
  assert.equal(off.totals.payroll, 0)
  assert.ok(off.notes.some((n) => /ยังไม่รวมค่าจ้างพนักงาน/.test(n)))
  assert.ok(!renderManagerReportHtml(off).includes('ค่าจ้างพนักงาน · ไฟล์เงินเดือน'))
  assert.equal(validateReportModel(off).ok, true)

  // ไม่มีไฟล์: หมายเหตุบอกว่าไม่มีไฟล์เงินเดือน
  const none = buildManagerReport(buildFinanceSummary({ ...input, payroll: null }, DEFAULT_PREFS), { now })
  assert.ok(none.notes.some((n) => /ยังไม่มีไฟล์เงินเดือน/.test(n)))
  assert.equal(validateReportModel(none).ok, true)

  // ก้อนรายงานรุ่นก่อน (ไม่มี payroll / expenseFlowAccount) ยังพิมพ์ได้ — ลิงก์ที่แช่แข็งไว้ก่อนวันนี้ต้องเปิดได้
  const { payroll: _p, ...legacy } = none
  const legacyTotals = { ...legacy.totals }
  delete legacyTotals.expenseFlowAccount
  delete legacyTotals.payroll
  const legacyHtml = renderManagerReportHtml({ ...legacy, totals: legacyTotals })
  assert.ok(legacyHtml.includes('รวมค่าใช้จ่าย FlowAccount'))
  assert.ok(legacyHtml.includes('฿60,000'))
})
