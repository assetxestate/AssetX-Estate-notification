// ข้อความของงวดที่เลื่อนนัด (เจ้าของกำหนดถ้อยคำ 30 ธ.ค. 2569) ใช้ร่วมกันทั้งปุ่มข้อความบนเว็บ (messages.js) และงานเตือนตอนเช้า (api/daily-notify.js)
// 1) แจ้งอนุมัติการเลื่อน — หน้าเว็บแสดงหลังบันทึกการเลื่อน ให้คนตรวจและคัดลอกไปส่งเอง ระบบไม่ส่งให้ลูกค้าเอง
// 2) แจ้งเตือนตามกำหนดใหม่ — บอกทั้งกำหนดชำระเดิมและกำหนดชำระใหม่
// ระบบเก็บวันเดิมไว้วันเดียวคือวันแรกตามสัญญา (postponedFrom) เลื่อนหลายครั้งจึงอ้างวันแรกเสมอ
// เหตุผลที่ขอเลื่อน (postponeNote) เป็นบันทึกภายใน ห้ามใส่ในข้อความถึงลูกค้า
import { formatThaiLong, formatMoney } from './utils.js'
import { boldAmount } from './combinedPayment.js'

const COMPANY = 'บริษัท แอสเสท เอ็กซ์ เอสเตท จำกัด'
const PAYMENT_BANK = '💳 ช่องทางชำระเงิน:\nธนาคาร กสิกรไทย\nชื่อบัญชี: กิตติชัย โสมทัตถ์\nเลขบัญชี: 194-8-33331-3'
export const PAYMENT_CLOSING = `📩 เพื่อรักษาสถานะสัญญา รบกวนดำเนินการภายในวันที่กำหนด
และกรุณาแจ้งหลักฐานการโอนเงินเพื่อยืนยันรายการครับ

ขอบคุณครับ🙏
${COMPANY} 🏠`

// เลื่อนแล้วย้ายกลับมาวันเดิม = ไม่ถือว่าเลื่อน (ไม่งั้นข้อความจะบอกกำหนดเดิมกับกำหนดใหม่เป็นวันเดียวกัน)
export function isPostponed(postponedFrom, dateStr) {
  return Boolean(postponedFrom) && Boolean(dateStr) && postponedFrom !== dateStr
}

// items: [{ installment, amount, balance?, postponedFrom?, topupAmount? }] — มี topupAmount = งวดของวงเงินเพิ่ม · amount = ยอดที่ต้องชำระจริง (ส่วนที่ยังขาดเมื่อจ่ายไม่ครบ)
const isTopup = (item) => item.topupAmount !== undefined && item.topupAmount !== null

export function hasPostponed(items, dateStr) {
  return items.some((item) => isPostponed(item.postponedFrom, dateStr))
}

function subjectOf(type, items) {
  const mains = items.filter((item) => !isTopup(item))
  const label = mains.length ? (type === 'จำนอง' ? 'ดอกจำนอง' : 'ดอกเบี้ยขายฝาก') : 'ดอกเบี้ยวงเงินเพิ่ม'
  return `${label}งวดที่ ${(mains.length ? mains : items).map((item) => item.installment).join(', ')}`
}

function detailLines(items, dateStr) {
  // ทุกรายการเลื่อนมาจากวันเดียวกัน → บอกกำหนดเดิมบรรทัดเดียว · ต่างวัน หรือมีงวดที่ไม่ได้เลื่อนปนอยู่ → บอกต่อท้ายรายการที่เลื่อน
  const origins = new Set(items.map((item) => (isPostponed(item.postponedFrom, dateStr) ? item.postponedFrom : '')))
  const sameOrigin = origins.size === 1 && !origins.has('')
  const lines = items.map((item) => {
    const name = isTopup(item) ? `วงเงินเพิ่ม ${formatMoney(item.topupAmount)} บาท งวดที่ ${item.installment}` : `สัญญาหลัก งวดที่ ${item.installment}`
    const partial = item.balance?.state === 'partial' ? ' (ส่วนที่ยังขาด)' : ''
    const origin = !sameOrigin && isPostponed(item.postponedFrom, dateStr) ? ` (กำหนดเดิม ${formatThaiLong(item.postponedFrom)})` : ''
    return `• ${name}: ${formatMoney(item.amount)} บาท${partial}${origin}`
  })
  if (sameOrigin) lines.push(`• กำหนดชำระเดิม : วันที่ ${formatThaiLong([...origins][0])}`)
  lines.push(`• กำหนดชำระใหม่ : ไม่เกินวันที่ ${formatThaiLong(dateStr)}`)
  return ['📌 รายละเอียด:', ...lines].join('\n')
}

const totalSection = (items) => `💰 รวมยอดที่ต้องชำระ\n${boldAmount(items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0))} บาท`

// kind: early | due | overdue · จำนวนวันนับจากกำหนดใหม่
export function msgPostponedReminder({ name, type, items, dateStr, diff }, kind) {
  const subject = subjectOf(type, items)
  const days = Math.abs(Number(diff) || 0)
  const head = kind === 'early'
    ? [`📢 แจ้งเตือนชำระเงินล่วงหน้า ${days} วัน`, `${COMPANY} ขอแจ้งให้ทราบว่า\nครบกำหนดชำระ${subject} ในอีก ${days} วันข้างหน้า`]
    : kind === 'overdue'
      ? ['⚠️ แจ้งเตือนเกินกำหนดชำระ', `${subject} เกินกำหนดชำระ ${days} วัน`]
      : ['⚠️ แจ้งเตือนครบกำหนดชำระ', `วันนี้ครบกำหนดชำระ${subject}`]
  return [head[0], `เรียน คุณ${name}`, head[1], detailLines(items, dateStr), totalSection(items), PAYMENT_BANK, PAYMENT_CLOSING].join('\n\n')
}

export function msgPostponeApproval({ name, type, items, dateStr }) {
  if (!items.length || !items.every((item) => isPostponed(item.postponedFrom, dateStr))) return ''
  const scope = items.length === 1 ? `งวดที่ ${items[0].installment}` : 'งวดดังกล่าว'
  return [
    '✅ แจ้งอนุมัติการเลื่อนกำหนดชำระ',
    `เรียน คุณ${name}`,
    `ตามที่ท่านแจ้งขอเลื่อนกำหนดชำระ${subjectOf(type, items)}\n${COMPANY} อนุมัติการเลื่อนเรียบร้อยแล้วครับ`,
    detailLines(items, dateStr),
    ...(items.length > 1 ? [totalSection(items)] : []),
    `การเลื่อนนี้เฉพาะ${scope} กำหนดชำระงวดอื่นและวันครบกำหนดสัญญายังคงเดิม\nรบกวนตอบกลับเพื่อยืนยันกำหนดชำระใหม่ด้วยครับ`,
    `ขอบคุณครับ🙏\n${COMPANY} 🏠`,
  ].join('\n\n')
}
