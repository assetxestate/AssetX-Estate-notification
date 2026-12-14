// รวมวงเงินเพิ่ม (top-up) เข้ากับเงินต้นของสัญญา เพื่อให้ยอดรวมทุกหน้าตรงกัน

// แปลงยอดต่องวด → ต่อเดือน ตามรอบชำระ (ใช้กฎเดียวกับ Dashboard)
export function toMonthlyAmount(amount, freq) {
  const amt = Number(amount) || 0
  const f = String(freq || '')
  if (f.includes('ปี') || f === 'รายปี') return amt / 12
  if (f.includes('2 สัปดาห์') || f.includes('สองสัปดาห์') || f.includes('2 ครั้ง')) return amt * 2
  if (f.includes('สัปดาห์')) return amt * 52 / 12 // รายสัปดาห์
  if (f.includes('วัน')) return amt * 30
  return amt // รายเดือน (ค่าเริ่มต้น)
}

export function sumTopupPrincipal(topups) {
  return (Array.isArray(topups) ? topups : []).reduce((s, t) => s + (Number(t?.topupAmount) || 0), 0)
}

export function sumTopupMonthlyInterest(topups) {
  return (Array.isArray(topups) ? topups : []).reduce((s, t) => s + toMonthlyAmount(t?.interestAmount, t?.freq), 0)
}

// เงินต้นตามสัญญา + วงเงินเพิ่มทั้งหมดของลูกค้ารายนั้น
export function principalWithTopups(customer) {
  return (Number(customer?.principal) || 0) + (Number(customer?.topupPrincipal) || 0)
}

// "Advance 2%" ค่านายหน้าที่จ่ายล่วงหน้าเข้าบริษัท ของสัญญาประเภทรับค่าคอมมิชชั่น
// คิดจากวงเงินรวมวงเงินเพิ่ม เพราะวงเงินเพิ่มมีใบเสร็จค่าบริการ 5% ของตัวเอง (เจ้าของยืนยัน 14 ธ.ค. 2569 ว่าเป็นยอดจริง ไม่ใช่ค่าประมาณ)
// Dashboard และหน้า /finance ต้องได้เลขเดียวกัน — ห้ามกลับไปคิดจาก principal อย่างเดียว
export const ADVANCE_RATE = 0.02
export function advanceCommission(customer) {
  return principalWithTopups(customer) * ADVANCE_RATE
}

// จัดกลุ่มรายการวงเงินเพิ่มตามรหัสลูกค้า → { [customerId]: Topup[] }
export function groupTopupsByCustomer(topups) {
  const grouped = {}
  for (const t of Array.isArray(topups) ? topups : []) {
    const key = String(t?.customerId ?? '')
    if (!key) continue
    if (!grouped[key]) grouped[key] = []
    grouped[key].push(t)
  }
  return grouped
}
