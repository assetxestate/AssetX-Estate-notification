// งวดที่เลยกำหนดของลูกค้าหนึ่งราย ทั้งงวดสัญญาหลักและงวดวงเงินเพิ่ม — ใช้บนหน้า Dashboard (การ์ดค้างชำระ · รายการทรัพย์เสี่ยงหลุด)
//
// กติกาเดิมของ Dashboard: เทียบกับ "วันครบกำหนดเดิม" ก่อนถูกเลื่อน เพราะยอดยังค้างจริงจนกว่าจะชำระ
//   งวดที่ครบวันนี้พอดีและไม่เคยเลื่อน ยังไม่นับค้าง (ให้เวลาถึงสิ้นวัน) · เคยเลื่อนแล้วนับค้างตั้งแต่วันครบเดิม
//   (แท็บการชำระนับจากวันนัดใหม่ — ต่างกันโดยรู้ ดู docs/partial-payments.md ข้อจำกัดที่รู้แล้ว)
// งวด "จบ" = ยอดที่จ่ายจริง (บันทึกแรก + ชำระเพิ่ม/ยกเว้น) ถึงยอดงวด · ไม่มีผลคิดยอดมาด้วย = มีบันทึก = จบ (กติกาเดิม)
//
// วงเงินเพิ่มเพิ่งถูกนับ 17 ธ.ค. 2569 (เจ้าของสั่ง) — ก่อนหน้านี้การ์ดค้างชำระดูเฉพาะงวดสัญญาหลัก
import { getDiff } from './utils.js'
import { installmentBalance } from './installmentBalance.js'
import { amountDue } from './combinedPayment.js'

// เลยกำหนดไหม เทียบกับวันครบเดิม → { originalDueStr, originalDiff } หรือ null (ไม่เลย / ไม่มีวัน / วันอ่านไม่ออก)
export function pastDueInfo(payment, today) {
  const originalDueStr = payment?.postponedFrom || payment?.dateStr
  if (!originalDueStr) return null
  const originalDiff = getDiff(originalDueStr, today)
  if (!Number.isFinite(originalDiff)) return null
  const overdue = payment.postponedFrom ? originalDiff <= 0 : originalDiff < 0
  return overdue ? { originalDueStr, originalDiff } : null
}

const recordOf = (paymentRecords, customerId, installment) =>
  paymentRecords?.[customerId]?.[installment] || paymentRecords?.[String(customerId)]?.[installment]

// ยอดของงวดวงเงินเพิ่ม: บันทึกแรกอยู่ใน topup.records · ชำระเพิ่ม/ยกเว้นอยู่ใน topup.additions (หน้าหลักแนบมาให้)
export function topupInstallmentBalance(topup, payment, additionsKnown = true) {
  const n = Number(payment?.installment)
  return installmentBalance({
    due: topup?.interestAmount,
    record: topup?.records?.[n] || null,
    additions: (topup?.additions || []).filter((a) => Number(a?.installment) === n),
    additionsKnown,
  })
}

// คืนรายการ { c, p, topup (null = สัญญาหลัก), amount (ยอดที่ยังขาดของงวด), originalDueStr, originalDiff }
// customer.payments ต้องเป็นงวดที่คิด balance แล้ว (จากหน้าหลัก) · ไม่มี balance = ใช้ paymentRecords ตัดสินแบบเดิม
export function overdueInstallments(customer, { today = new Date(), paymentRecords = {}, additionsKnown = true } = {}) {
  const items = []
  for (const p of customer?.payments || []) {
    const settled = p.balance ? p.balance.state === 'paid' : Boolean(recordOf(paymentRecords, customer.id, p.installment))
    if (settled) continue
    const past = pastDueInfo(p, today)
    if (!past) continue
    items.push({ c: customer, p, topup: null, amount: amountDue(customer.amount, p.balance), ...past })
  }
  for (const t of customer?.topups || []) {
    for (const p of t?.payments || []) {
      const balance = topupInstallmentBalance(t, p, additionsKnown)
      if (balance.state === 'paid') continue
      const past = pastDueInfo(p, today)
      if (!past) continue
      items.push({ c: customer, p: { ...p, balance }, topup: t, amount: amountDue(t.interestAmount, balance), ...past })
    }
  }
  return items
}
