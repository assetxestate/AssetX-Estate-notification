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

// สรุปของลูกค้าหนึ่งราย สำหรับบรรทัดรวมยอดบนการ์ดลูกค้า (เจ้าของขอ 17 ธ.ค. 2569: "แต่ละคนเก็บดอกเบี้ยมาเท่าไหร่แล้ว")
// กติกาเดียวกับ Dashboard ทุกข้อ · แยกให้เห็นว่าเป็นสัญญาหลัก / วงเงินเพิ่ม / ชำระเพิ่ม และบอกยอดหักล่วงหน้าที่ไม่ได้นับ
// customer.topups[].records มาจากหน้าหลัก · paymentRecords/paymentAdditions เป็นชุดของทุกลูกค้า (กรองให้เอง)
export function customerCollectedSummary(customer, { paymentRecords = {}, paymentAdditions = [] } = {}) {
  const id = String(customer?.id ?? '')
  const records = paymentRecords?.[id] || paymentRecords?.[customer?.id] || {}
  const entries = collectedInterestEntries({
    customers: [customer || {}],
    paymentRecords: { [id]: records },
    paymentAdditions: (paymentAdditions || []).filter((a) => String(a?.customerId) === id),
  })
  const all = sumCollected(entries)
  const main = sumCollected(entries.filter((e) => !e.topupId))
  const topup = sumCollected(entries.filter((e) => e.topupId))
  const additionsTotal = entries.filter((e) => e.source === 'addition').reduce((s, e) => s + satang(e.amount), 0) / 100
  let upfrontSat = 0
  let upfrontCount = 0
  for (const rec of Object.values(records || {})) {
    if (!isAdvanceDeductionRecord(rec) || !(amountOf(rec) > 0)) continue
    upfrontSat += satang(rec.amountPaid)
    upfrontCount += 1
  }
  const lastPaidAt = entries.reduce((max, e) => (String(e.paidAt || '') > max ? String(e.paidAt) : max), '')
  return {
    total: all.total,            // เงินดอกเบี้ยที่รับจริงทั้งหมดของลูกค้ารายนี้ (ไม่รวมหักล่วงหน้า)
    count: all.count,            // จำนวนงวดที่มีสลิป (สัญญาหลัก + วงเงินเพิ่ม)
    main,                        // { total, count } ส่วนสัญญาหลัก (รวมชำระเพิ่มของงวดสัญญาหลัก)
    topup,                       // { total, count } ส่วนวงเงินเพิ่ม (รวมชำระเพิ่มของงวดวงเงินเพิ่ม)
    additionsTotal,              // เงินที่มาจ่ายเพิ่มทีหลัง (อยู่ใน total แล้ว แค่บอกให้รู้)
    upfront: { total: upfrontSat / 100, count: upfrontCount }, // งวดหักล่วงหน้าวันทำสัญญาในตารางชำระ ไม่นับใน total
    lastPaidAt,                  // วันที่จ่ายล่าสุด (YYYY-MM-DD) หรือ ''
  }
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
