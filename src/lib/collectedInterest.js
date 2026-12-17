// ดอกเบี้ยที่รับจริงตามสลิป — กติกาชุดเดียวของหน้า Dashboard
// (การ์ด "ดอกเบี้ยที่ชำระแล้ว" · กราฟรายได้ที่เก็บได้ 6 เดือน · การ์ดรายรับแยกเจ้าของเงินทุน)
//
// นับ: บันทึกแรกของงวดสัญญาหลัก (ไม่นับงวดหักล่วงหน้าวันทำสัญญา)
//      + บันทึกแรกของงวดวงเงินเพิ่ม
//      + ชำระเพิ่มของทั้งสองแบบ (ไม่นับการยกเว้นส่วนที่ขาด และรายการที่ยกเลิก)
// ทุกสัญญา รวมที่ปิดแล้ว — เงินที่เคยรับยังเป็นเงินที่รับ
//
// ก่อน 17 ธ.ค. 2569 Dashboard ไม่นับวงเงินเพิ่มเลย (ทั้งบันทึกแรกและชำระเพิ่ม) ทั้งที่การ์ดวงเงินรวมและรายได้/เดือน
// นับวงเงินเพิ่มแล้ว และหน้า /finance ก็นับ — เจ้าของสั่งให้นับ หลังพบว่าสลิปที่จ่ายสัญญาหลัก + วงเงินเพิ่มขึ้นบนแดชบอร์ดไม่ครบ
import { isAdvanceDeductionRecord } from './advanceDeduction.js'

const satang = (value) => Math.round((Number(value) || 0) * 100)
const amountOf = (rec) => Number(rec?.amountPaid) || 0
const paidAtOf = (rec) => rec?.paidAt || rec?.paidDate || ''

// รายการเงินรับทีละก้อน: { customerId, topupId (null = สัญญาหลัก), installment, source: 'record' | 'addition', amount, paidAt }
// paymentRecords = { [customerId]: { [installment]: record } } ของสัญญาหลัก (ไล่ทุกราย แม้ไม่พบในรายชื่อ — พฤติกรรมเดิม)
// customers[].topups[].records = { [installment]: record } ของวงเงินเพิ่ม (หน้าหลักโหลดมาแนบให้แล้ว)
// paymentAdditions = รายการชำระเพิ่ม/ยกเว้น ทุกแบบ (มี topupId เมื่อเป็นงวดวงเงินเพิ่ม)
export function collectedInterestEntries({ customers = [], paymentRecords = {}, paymentAdditions = [] } = {}) {
  const entries = []
  for (const [customerId, records] of Object.entries(paymentRecords || {})) {
    for (const [installment, rec] of Object.entries(records || {})) {
      const amount = amountOf(rec)
      if (!(amount > 0) || isAdvanceDeductionRecord(rec)) continue
      entries.push({ customerId: String(customerId), topupId: null, installment: Number(installment), source: 'record', amount, paidAt: paidAtOf(rec) })
    }
  }
  for (const c of customers || []) {
    for (const t of c?.topups || []) {
      for (const [installment, rec] of Object.entries(t?.records || {})) {
        const amount = amountOf(rec)
        if (!(amount > 0) || isAdvanceDeductionRecord(rec)) continue
        entries.push({ customerId: String(c.id), topupId: t.id, installment: Number(installment), source: 'record', amount, paidAt: paidAtOf(rec) })
      }
    }
  }
  for (const a of paymentAdditions || []) {
    if (!a || a.voidedAt || a.kind === 'waiver') continue
    const amount = Number(a.amount) || 0
    if (!(amount > 0)) continue
    entries.push({ customerId: String(a.customerId), topupId: a.topupId || null, installment: Number(a.installment), source: 'addition', amount, paidAt: a.paidAt || '' })
  }
  return entries
}

// ยอดรวม (คิดเป็นสตางค์) และจำนวนงวดที่มีสลิป — ชำระเพิ่มเป็นเงินของงวดเดิม ไม่นับเป็นงวดใหม่
export function sumCollected(entries) {
  let totalSat = 0
  let count = 0
  for (const e of entries || []) {
    totalSat += satang(e.amount)
    if (e.source === 'record') count += 1
  }
  return { total: totalSat / 100, count }
}

// ยอดรับต่อเดือนตามวันที่จ่ายจริง (คีย์ YYYY-MM) — เงินส่วนที่ขาดที่มาจ่ายเดือนถัดไปอยู่ในเดือนที่จ่ายจริง
export function collectedByMonth(entries, monthKeys) {
  const sat = Object.fromEntries((monthKeys || []).map((k) => [k, 0]))
  for (const e of entries || []) {
    const key = String(e.paidAt || '').slice(0, 7)
    if (key in sat) sat[key] += satang(e.amount)
  }
  return Object.fromEntries(Object.entries(sat).map(([k, v]) => [k, v / 100]))
}
