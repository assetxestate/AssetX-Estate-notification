import test from 'node:test'
import assert from 'node:assert/strict'
import { msgPaymentGroup, msgPayment, msgPostponeApprovalFor } from './messages.js'
import { isPostponed } from './postponeMessages.js'
import { planPaymentReminders } from './paymentReminderPlan.js'
import { buildPaymentGroupMsg } from '../../api/daily-notify.js'

const customer = { name: 'ทดสอบ ระบบ', type: 'จำนอง', amount: 20000 }
const topup = { id: 't1', topupAmount: 500000, interestAmount: 9000 }
const dateStr = '2026-12-17'
const from = '2026-11-30'
const group = (over = {}) => ({
  dateStr, diff: 5,
  mains: [{ installment: 8, dateStr, diff: 5, postponedFrom: from }],
  extras: [{ topup, payment: { installment: 3, dateStr, postponedFrom: from } }],
  ...over,
})

test('ข้อความเตือนของงวดที่เลื่อนตรงกับแบบของเจ้าของทุกตัวอักษร', () => {
  assert.equal(msgPaymentGroup(customer, group(), 'early'), `📢 แจ้งเตือนชำระเงินล่วงหน้า 5 วัน

เรียน คุณทดสอบ ระบบ

บริษัท แอสเสท เอ็กซ์ เอสเตท จำกัด ขอแจ้งให้ทราบว่า
ครบกำหนดชำระดอกจำนองงวดที่ 8 ในอีก 5 วันข้างหน้า

📌 รายละเอียด:
• สัญญาหลัก งวดที่ 8: 20,000 บาท
• วงเงินเพิ่ม 500,000 บาท งวดที่ 3: 9,000 บาท
• กำหนดชำระเดิม : วันที่ 30 พฤศจิกายน 2569
• กำหนดชำระใหม่ : ไม่เกินวันที่ 17 ธันวาคม 2569

💰 รวมยอดที่ต้องชำระ
𝟐𝟗,𝟎𝟎𝟎 บาท

💳 ช่องทางชำระเงิน:
ธนาคาร กสิกรไทย
ชื่อบัญชี: กิตติชัย โสมทัตถ์
เลขบัญชี: 194-8-33331-3

📩 เพื่อรักษาสถานะสัญญา รบกวนดำเนินการภายในวันที่กำหนด
และกรุณาแจ้งหลักฐานการโอนเงินเพื่อยืนยันรายการครับ

ขอบคุณครับ🙏
บริษัท แอสเสท เอ็กซ์ เอสเตท จำกัด 🏠`)
})

test('ขายฝากใช้ดอกเบี้ยขายฝาก · วงเงินเพิ่มอย่างเดียวบอกว่าเป็นวงเงินเพิ่ม · ครบวันนี้และเกินกำหนดมีกำหนดเดิมด้วย', () => {
  const sale = { ...customer, type: 'ขายฝาก' }
  assert.match(msgPaymentGroup(sale, group({ extras: [] }), 'early'), /ครบกำหนดชำระดอกเบี้ยขายฝากงวดที่ 8 ในอีก 5 วัน/)
  assert.match(msgPaymentGroup(sale, group({ mains: [] }), 'early'), /ดอกเบี้ยวงเงินเพิ่มงวดที่ 3 ในอีก 5 วัน/)
  assert.match(msgPaymentGroup(sale, group({ diff: 0 }), 'due'), /วันนี้ครบกำหนดชำระ[\s\S]*กำหนดชำระเดิม : วันที่ 30 พฤศจิกายน 2569/)
  assert.match(msgPaymentGroup(sale, group({ diff: -3 }), 'overdue'), /เกินกำหนดชำระ 3 วัน[\s\S]*กำหนดชำระเดิม/)
})

test('เลื่อนมาชนงวดปกติหรือมาจากคนละวัน: บอกกำหนดเดิมต่อท้ายเฉพาะรายการที่เลื่อน', () => {
  const msg = msgPaymentGroup(customer, group({ extras: [], mains: [{ installment: 7, dateStr, postponedFrom: from }, { installment: 8, dateStr }] }), 'early')
  assert.match(msg, /งวดที่ 7: 20,000 บาท \(กำหนดเดิม 30 พฤศจิกายน 2569\)/)
  assert.match(msg, /งวดที่ 8: 20,000 บาท\n/)
  assert.doesNotMatch(msg, /กำหนดชำระเดิม/)
})

test('งวดที่ไม่ได้เลื่อน หรือเลื่อนกลับมาวันเดิม ใช้ข้อความเดิม · จ่ายไม่ครบใช้ยอดที่ยังขาด', () => {
  const p = { installment: 8, dateStr, diff: 5 }
  assert.equal(msgPaymentGroup(customer, group({ mains: [p], extras: [] }), 'early'), msgPayment(customer, p, 'early'))
  assert.equal(isPostponed(dateStr, dateStr), false)
  const partial = { ...p, postponedFrom: from, balance: { state: 'partial', outstanding: 4000, paid: 16000, due: 20000 } }
  assert.match(msgPaymentGroup(customer, group({ mains: [partial], extras: [] }), 'early'), /งวดที่ 8: 4,000 บาท \(ส่วนที่ยังขาด\)/)
})

test('ข้อความอนุมัติตรงกับแบบของเจ้าของ: รายการเดียว · หลายรายการแยกยอดและรวม · ขายฝากกับจำนองเหมือนกัน', () => {
  const one = group({ extras: [], mains: [{ installment: 7, dateStr, postponedFrom: from, postponeNote: 'บันทึกภายใน' }, { installment: 8, dateStr }] })
  assert.equal(msgPostponeApprovalFor(customer, one, from), `เรียน คุณทดสอบ ระบบ

อนุมัติการเลื่อนชำระดอกเบี้ยตามที่แจ้งมาครับ ขอสรุปเงื่อนไขดังนี้

• งวดที่: 7
• ยอดดอกเบี้ยที่ต้องชำระ : 20,000 บาท
• กำหนดชำระเดิม : 30 พฤศจิกายน 2569
• กำหนดชำระใหม่ : ไม่เกินวันที่ 17 ธันวาคม 2569

กรุณาชำระภายในกำหนดดังกล่าวนะครับ เพื่อไม่ให้กระทบต่อสัญญา

ขอบคุณครับ 🙏
AssetX Estate Co., Ltd.`)
  assert.equal(msgPostponeApprovalFor({ ...customer, type: 'ขายฝาก' }, one, from), msgPostponeApprovalFor(customer, one, from))
  assert.match(msgPostponeApprovalFor(customer, group(), from), /• สัญญาหลัก งวดที่ 8 : 20,000 บาท\n• วงเงินเพิ่ม 500,000 บาท งวดที่ 3 : 9,000 บาท\n• ยอดดอกเบี้ยที่ต้องชำระรวม : 29,000 บาท\n• กำหนดชำระเดิม : 30 พฤศจิกายน 2569/)
  assert.match(msgPostponeApprovalFor(customer, group({ mains: [] }), from), /• วงเงินเพิ่ม 500,000 บาท งวดที่: 3\n• ยอดดอกเบี้ยที่ต้องชำระ : 9,000 บาท/)
  assert.equal(msgPostponeApprovalFor(customer, group({ mains: [], extras: [] }), from), '')
})

test('งานเตือนตอนเช้าส่งข้อความชุดเดียวกับหน้าเว็บ และงวดที่ไม่เลื่อนยังเป็นแบบเดิม', () => {
  const row = { id: 'C1', name: customer.name, type: 'จำนอง', amount: 20000, freq: 'รายเดือน' }
  const topups = [{ id: 't1', customer_id: 'C1', topup_amount: 500000, interest_amount: 9000, freq: 'รายเดือน', payments: [{ installment: 3, dateStr, postponedFrom: from }] }]
  const run = (payments, tops) => planPaymentReminders({ customers: [row], payments, topups: tops, today: new Date(2026, 11, 10) }).groups
  const [g] = run([{ customer_id: 'C1', installment: 8, date_str: dateStr, postponed_from: from }], topups)
  assert.equal(buildPaymentGroupMsg(g), msgPaymentGroup(customer, group({ diff: 7 }), 'early'))
  const [plain] = run([{ customer_id: 'C1', installment: 8, date_str: dateStr, postponed_from: null }], [])
  assert.match(buildPaymentGroupMsg(plain), /^🔔 แจ้งเตือนล่วงหน้า 7 วัน/)
  assert.doesNotMatch(buildPaymentGroupMsg(plain), /กำหนดชำระเดิม/)
})
