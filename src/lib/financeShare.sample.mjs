// ก้อนรายงานตัวอย่างสำหรับเทสต์ลิงก์ชั่วคราว (ข้อมูลสมมติ ไม่ใช่ลูกค้าจริง) — ใช้ร่วมกันระหว่าง src/lib/financeShare.test.mjs และ server/finance-share.test.mjs
import { DEFAULT_PREFS, buildFinanceSummary } from './financeSummary.js'
import { buildManagerReport } from './financeReport.js'

export function sampleModel() {
  const customers = [
    { id: 'A', name: 'ลูกค้า ตัวอย่าง', fullLabel: 'ขายฝาก A', type: 'ขายฝาก', principal: 1000000, amount: 12500, freq: 'รายเดือน', incomeType: 'commission', payments: [{ dateStr: '2026-03-06' }], disbursement: {} },
  ]
  const snapshot = {
    version: 1,
    fetched_at: '2026-12-12T10:00:00+07:00',
    receipts: [{ serial: 'RE1', date: '2026-02-20', contact: 'นาย ลูกค้า ตัวอย่าง', total: 50000, status: 'paid' }],
    expenses: [{ serial: 'EXP1', date: '2026-01-08', contact: 'ค่าเช่า', total: 30000, status: 'paid' }],
    pnl: [],
  }
  const summary = buildFinanceSummary({ customers, statuses: {}, paymentRecords: {}, paymentAdditions: [], topups: [], snapshot }, DEFAULT_PREFS)
  return buildManagerReport(summary, { now: new Date(2026, 11, 14, 9, 30) })
}
