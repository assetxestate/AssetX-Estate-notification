// สรุปรายได้สุทธิของบริษัท (หน้า /finance) — ตรรกะล้วน ไม่แตะ React/DOM
// โจทย์ (ผู้จัดการมอบหมายเจ้าของ 12 ธ.ค. 2569): รายได้ทุกสัญญา ยกเว้นสัญญาจำนองที่ใช้เงินทุนของบริษัท 2 ฉบับ
// รวมยอดแอดวานซ์ แล้วหักค่าใช้จ่ายบริษัทจาก FlowAccount = รายได้สุทธิ
//
// แหล่งข้อมูลสองทาง:
// - FlowAccount (สำเนาที่ Claude ซิงก์ไว้ใน bucket ปิด finance-snapshots): ใบเสร็จรับเงิน (RE) = รายได้ที่บริษัทบันทึกจริง
//   (ค่าบริการนายหน้าและประสานงาน ออกหนึ่งใบต่อสัญญาวันทำสัญญา) · เอกสารค่าใช้จ่าย (EXP) · งบกำไรขาดทุนรายปีและรายเดือน
// - ระบบนี้ (ตาราง customers / payment_records / payment_additions / contract_topups): ดอกเบี้ยที่หักล่วงหน้าวันทำสัญญา
//   และดอกเบี้ยรายงวดตามสลิป — ให้เลือกนับเพิ่มได้ เพราะคำว่า "แอดวานซ์" ของเจ้าของอาจหมายถึงส่วนนี้
//
// ค่าใช้จ่ายเลือกหักได้สองแบบ (เจ้าของขอ 12 ธ.ค. 2569): เอกสาร EXP ทุกใบ (เงินออกจริง · ค่าเริ่มต้น) หรือตามงบกำไรขาดทุน
// (ทรัพย์สินคิดเป็นค่าเสื่อม) — แบบงบใช้งบรายปีเมื่อช่วงเป็นปีเต็ม งบรายเดือนเมื่อกำหนดเอง ช่วงที่งบไม่ครบทุกเดือน = null ไม่ใช่ 0
//
// ค่าจ้างพนักงาน (เจ้าของแจ้ง 14 ธ.ค. 2569 ว่าไม่ได้ลงใน FlowAccount แต่ทำไฟล์แยกไว้): ไฟล์ "รายงานจ่ายเงินเดือน" รายเดือนของเจ้าของ
// ถูกอ่านเป็นยอดรวมรายเดือน (scripts/finance-payroll-import.py → bucket เดียวกัน โฟลเดอร์ payroll/) แล้วหักเพิ่มจากค่าใช้จ่าย FlowAccount
// ยอดที่หัก = "จ่ายสุทธิ" (net · เงินที่จ่ายให้พนักงานจริง) ของเดือน — เจ้าของสั่ง 15 ธ.ค. 2569: ประกันสังคมส่วนพนักงานและ ภ.ง.ด.1 ที่หักไว้ไม่เอามาคิด
// เพราะใบนำส่งอยู่ใน FlowAccount ทุกเดือนแล้ว (53012.01 = ส่วนพนักงาน + ส่วนนายจ้าง · ภ.ง.ด.1 ใน 53739) หักจาก gross จะนับส่วนที่หักไว้ซ้ำ
// · ทุกเดือนในไฟล์นับเลย รวมเดือนที่ยังไม่ถึงวันจ่าย (เจ้าของ 15 ธ.ค. 2569: "ยังไงก็ใช้ตัวเลขเดิม" · แถวติดป้าย นับล่วงหน้าตามไฟล์ · aheadMonths)
// · เมื่อหักตามงบ เดือนที่ FlowAccount ลงเงินเดือนไว้แล้ว (booked_in_flowaccount) หักเงินเดือนที่ลงไว้ (flowaccount_salary) ออกจากงบ แล้วใช้ยอดจากไฟล์แทน
//   (เจ้าของ 15 ธ.ค. 2569: "ใน FlowAccount ไม่ต้องเอามาคิด" · งบรวมกลุ่ม 53010 แยกบรรทัดเงินเดือนไม่ได้ จึงใช้ยอดใบสำคัญที่จดไว้ในไฟล์) · ประกันสังคมส่วนนายจ้างอยู่ใน FlowAccount แล้ว ไม่อยู่ในไฟล์นี้
// · เดือนที่ติด in_pnl (เจ้าของ 16 ธ.ค. 2569: "ให้โหมดหักตามงบใช้ยอดเงินเดือนจาก FlowAccount"): โมดูลเงินเดือนลงงบไว้ครบ (เงินเดือนเต็ม + ประกันสังคมนายจ้าง)
//   และ JV ปรับปรุงให้ใบนำส่งประกันสังคม/ภ.ง.ด.1 ล้างหนี้สินแทนการเป็นค่าใช้จ่ายแล้ว → หักตามงบใช้ยอดในงบตรง ๆ ไม่หักจากไฟล์และไม่หักออกจากงบ
//   (ติดธงด้วย finance-payroll-import.py --in-pnl หลังเจ้าของอนุมัติ JV ปรับปรุงเท่านั้น ไม่งั้นงบยังนับส่วนที่หักไว้ซ้ำ)
//
// กติกา: ไม่แต่งตัวเลข ทุกยอดมาจากเอกสาร/สลิปจริง · ใบเสร็จที่ยกเลิก (void) ไม่นับ · สัญญาที่ไม่นับยังแสดงพร้อมเหตุผล
// เงินเป็นบาท (ทศนิยม 2 ตำแหน่งตาม FlowAccount) · ปัดเศษเฉพาะตอนแสดง

import { isAdvanceDeductionRecord } from './advanceDeduction.js'

export const ADVANCE_RATE = 0.02 // "Advance 2%" ค่านายหน้าที่จ่ายล่วงหน้าเข้าบริษัท ของสัญญาประเภทรับค่าคอมมิชชั่น (ตามการ์ด Dashboard)

// ส่วนประกอบรายได้ที่เลือกนับได้ — ค่าเริ่มต้นนับเฉพาะใบเสร็จ FlowAccount (รายได้บริษัทตามที่เจ้าของบอก)
export const INCOME_PARTS = Object.freeze([
  {
    key: 'fee',
    label: 'ค่าบริการตามใบเสร็จ FlowAccount',
    source: 'FlowAccount',
    note: 'ใบเสร็จรับเงินที่บริษัทออกให้ลูกค้าวันทำสัญญา (ค่าบริการนายหน้าและประสานงาน) · สัญญาที่รับค่าคอมมิชชั่นแสดงส่วน Advance 2% ของวงเงินแยกไว้',
    defaultOn: true,
  },
  {
    // เจ้าของสั่ง 22 ธ.ค. 2569: สัญญาที่ใช้เงินทุนบริษัทนับเป็นรายได้เฉพาะค่าดอกเบี้ย (เดิมไม่นับทั้งสัญญาตามโจทย์ 12 ธ.ค.)
    // แยกจาก INVESTOR_PARTS ซึ่งเป็นเงินของนายทุน · ไม่ติ๊ก = ไม่นับสัญญาเหล่านี้แบบเดิม
    key: 'company',
    label: 'ดอกเบี้ยจากสัญญาเงินทุนบริษัท',
    source: 'FlowAccount',
    note: 'ใบเสร็จค่าดอกเบี้ยของสัญญาที่บริษัทใช้เงินทุนของตัวเอง ดอกเบี้ยเป็นของบริษัท ไม่มีค่านายหน้า',
    defaultOn: true,
  },
])

// เงินของนายทุน — แสดงให้ดูเท่านั้น นับเป็นรายได้บริษัทไม่ได้ (เจ้าของสั่ง 22 ธ.ค. 2569: ยอดหักล่วงหน้าของสัญญาที่ไม่ใช่เงินทุนบริษัท
// "ไม่สามารถนำมาคิดเป็นรายได้บริษัทได้" · ดอกเบี้ยตามสลิปเป็นเงินของนายทุนเช่นกัน) · เดิมติ๊กนับได้ ค่าที่ติ๊กค้างในเครื่องถูกเพิกเฉย
export const INVESTOR_PARTS = Object.freeze([
  {
    key: 'upfront',
    label: 'ดอกเบี้ย/ค่าตอบแทนที่หักล่วงหน้าวันทำสัญญา',
    source: 'ระบบ',
    note: 'งวดที่ระบุว่าหักล่วงหน้าในตารางชำระ และยอดหักล่วงหน้าที่บันทึกในใบเบิกจ่าย ไม่รวมสัญญาเงินทุนบริษัท',
  },
  {
    key: 'interest',
    label: 'ดอกเบี้ยรายงวดตามสลิป (รวมชำระเพิ่มและวงเงินเพิ่ม)',
    source: 'ระบบ',
    note: 'ยอดที่ลูกค้าโอนจริงตามสลิป ไม่รวมงวดหักล่วงหน้าและสัญญาเงินทุนบริษัท',
  },
])

// วิธีหักค่าใช้จ่าย — ค่าเริ่มต้นเอกสาร EXP (เงินออกจริง) · ตามงบกำไรขาดทุนเป็นตัวเลือกที่เจ้าของขอ 12 ธ.ค. 2569
export const EXPENSE_BASES = Object.freeze([
  {
    key: 'docs',
    label: 'เอกสารค่าใช้จ่าย EXP ทุกฉบับ',
    note: 'เงินที่จ่ายออกจริงตามเอกสารที่ไม่ถูกยกเลิก รวมรายการที่บัญชีจัดเป็นทรัพย์สิน',
  },
  {
    key: 'pnl',
    label: 'ตามงบกำไรขาดทุน',
    note: 'ค่าใช้จ่ายรวมในงบกำไรขาดทุนของ FlowAccount (ทรัพย์สินคิดเป็นค่าเสื่อม รายการปรับปรุงของบัญชีรวมอยู่ด้วย) · ทั้งหมด/รายปีใช้งบรายปี กำหนดเองใช้งบรายเดือน',
  },
])

export const DEFAULT_PREFS = Object.freeze({
  preset: 'all',          // all | year | custom
  year: null,             // ใช้กับ preset year (ค.ศ.)
  from: '',               // YYYY-MM ใช้กับ preset custom
  to: '',                 // YYYY-MM
  parts: Object.freeze({ fee: true, company: true }),
  include: Object.freeze({}),   // { [contractId]: true|false } ทับค่าเริ่มต้นรายสัญญา
  includeUnmatched: true,       // ใบเสร็จที่ไม่ตรงกับสัญญาในระบบ ยังนับเป็นรายได้บริษัท
  expenseBasis: 'docs',         // docs | pnl (ดู EXPENSE_BASES)
  includePayroll: true,         // หักค่าจ้างพนักงานจากไฟล์เงินเดือน (นอก FlowAccount) ด้วย — เจ้าของแจ้ง 14 ธ.ค. 2569 ว่าเป็นต้นทุนที่ลืมบอก
  excludeRent: false,           // ไม่นับค่าเช่าอาคารสำนักงานเป็นค่าใช้จ่ายในหน้านี้ (เจ้าของขอ 16 ธ.ค. 2569 · ติ๊กเลือกได้ · ค่าเริ่มต้น = นับตามบัญชี)
})

// ค่าเช่าอาคารสำนักงาน (เจ้าของขอ 16 ธ.ค. 2569): ติ๊กแล้วไม่นับเป็นค่าใช้จ่ายของหน้านี้ · ในบัญชีของบริษัทยังเป็นค่าใช้จ่ายตามปกติ
// ระบุจากบัญชีของรายการในใบ (ค่าเช่าออฟฟิศ 53032.02 ในผังบัญชี FlowAccount) ไม่ใช่จากชื่อผู้รับเงิน — ค่าน้ำค่าไฟ (53031.xx) ของผู้รับเงินรายเดียวกันยังนับ
export const RENT_ACCOUNT = '53032.02'
export const RENT_PNL_GROUP = '53030'   // กลุ่มในงบที่ค่าเช่าอยู่ (ค่าใช้จ่ายสำนักงาน) — ใช้ตรวจว่างบในสำเนามีค่าเช่าก้อนนั้นจริงก่อนหักออก
export const RENT_LABEL = 'ค่าเช่าอาคารสำนักงาน'
export const RENT_NOTE = 'บัญชีค่าเช่าออฟฟิศ 53032.02 · ในบัญชีของบริษัทยังเป็นค่าใช้จ่ายตามปกติ · ค่าน้ำค่าไฟยังนับ'

// ไฟล์เงินเดือน (ยอดรวมรายเดือนจาก scripts/finance-payroll-import.py) — คำอธิบายที่หน้าเว็บและรายงานใช้ร่วมกัน
export const PAYROLL_LABEL = 'ค่าจ้างพนักงาน (ตามไฟล์รายงานจ่ายเงินเดือน)'
// สั้นตามที่เจ้าของขอ 15 ธ.ค. 2569 ("เอาเฉพาะใจความสำคัญพอ") — เหตุผลเต็มอยู่ใน docs/finance-summary.md
export const PAYROLL_NOTE = 'หักยอดจ่ายสุทธิตามไฟล์เงินเดือน · ประกันสังคมและ ภ.ง.ด.1 ที่หักไว้อยู่ใน FlowAccount แล้ว ไม่นับซ้ำ · นับทุกเดือนในไฟล์'
// คำกำกับรายเดือนของค่าจ้าง (rows[].reason คั่นด้วย " · ") — หน้า /finance แสดงทั้งสอง · รายงานผู้จัดการแสดงเฉพาะ AHEAD (เจ้าของสั่ง 15 ธ.ค. 2569)
export const PAYROLL_REASON_AHEAD = 'นับล่วงหน้าตามไฟล์ (ยังไม่ถึงวันจ่าย)'
export const PAYROLL_REASON_BOOKED = 'FlowAccount ลงเงินเดือนไว้ด้วย หักออกจากงบแล้ว'
// เดือนที่โมดูลเงินเดือนของ FlowAccount ลงงบไว้ครบและปรับปรุงใบนำส่งแล้ว (in_pnl · 16 ธ.ค. 2569): หักตามงบใช้ยอดในงบตรง ๆ ไม่หักจากไฟล์ซ้ำ
export const PAYROLL_REASON_IN_PNL = 'อยู่ในงบ FlowAccount แล้ว'
// ไฟล์บอกว่าอยู่ในงบ แต่งบรายเดือนในสำเนายังไม่มีเงินเดือนเดือนนั้น (สำเนาเก่ากว่าการลงโมดูล) → ใช้ยอดจากไฟล์แทน ไม่ปล่อยให้หายไป
export const PAYROLL_REASON_PNL_MISSING = 'งบในสำเนายังไม่มีเงินเดือนเดือนนี้ ใช้ยอดจากไฟล์แทน (ซิงก์ FlowAccount ใหม่)'
const STAFF_COST_GROUP = '53010'   // กลุ่มค่าใช้จ่ายเกี่ยวกับพนักงานในงบ (เงินเดือน 53011 + ประกันสังคม 53012 …)

const TITLE_RE = /^(นางสาว|นาง|นาย|น\.ส\.|คุณ|ดร\.|ด\.ช\.|ด\.ญ\.|ว่าที่\s*ร\.?ต\.?|พ\.ต\.ท\.|ร\.ต\.อ\.)\s*/u

// เทียบชื่อคนโดยตัดคำนำหน้าและช่องว่างทั้งหมด ("นางสาว บังอร แสงรื่น" = "บังอร  แสงรื่น")
export function normalizeName(name) {
  let s = String(name || '').trim()
  for (let i = 0; i < 3; i += 1) {
    const next = s.replace(TITLE_RE, '')
    if (next === s) break
    s = next
  }
  return s.replace(/\s+/g, '')
}

export function isoDay(value) {
  const s = String(value || '')
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''
}

export function monthEnd(ym) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''))
  if (!m) return ''
  const y = Number(m[1])
  const mo = Number(m[2])
  if (mo < 1 || mo > 12) return ''
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return `${m[1]}-${m[2]}-${String(last).padStart(2, '0')}`
}

// ช่วงเวลาที่ใช้กรอง: null = ทั้งหมด · {from, to} เป็นวัน ISO (รวมปลายทั้งสองข้าง)
export function resolvePeriod(prefs = {}) {
  const preset = prefs.preset || 'all'
  if (preset === 'year') {
    const y = Number(prefs.year)
    if (!Number.isInteger(y) || y < 2000 || y > 2100) return null
    return { from: `${y}-01-01`, to: `${y}-12-31`, label: `ปี ${y + 543}` }
  }
  if (preset === 'custom') {
    const from = /^\d{4}-\d{2}$/.test(prefs.from || '') ? `${prefs.from}-01` : ''
    const to = monthEnd(prefs.to)
    if (!from && !to) return null
    return {
      from: from || '0000-01-01',
      to: to || '9999-12-31',
      label: `${from ? thaiMonth(prefs.from) : 'ต้น'} – ${to ? thaiMonth(prefs.to) : 'ปัจจุบัน'}`,
    }
  }
  return null
}

export function inPeriod(dateValue, period) {
  if (!period) return true
  const d = isoDay(dateValue)
  if (!d) return false
  return d >= period.from && d <= period.to
}

const TH_MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']

// "2026-03" → "มี.ค. 69" · "2026-03-06" → "6 มี.ค. 69"
export function thaiMonth(ym) {
  const m = /^(\d{4})-(\d{2})/.exec(String(ym || ''))
  if (!m) return String(ym || '')
  return `${TH_MON[Number(m[2]) - 1] || m[2]} ${String(Number(m[1]) + 543).slice(-2)}`
}

export function thaiDate(iso) {
  const d = isoDay(iso)
  if (!d) return ''
  return `${Number(d.slice(8, 10))} ${thaiMonth(d)}`
}

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100
}

// รูปแบบเงินของหน้า /finance และรายงานผู้จัดการ (เจ้าของ 16 ธ.ค. 2569): ยอดที่มีสตางค์แสดง 2 หลักเสมอ (111,591.90 ไม่ใช่ 111,591.9) · ยอดเต็มบาทไม่มีทศนิยม
export function formatAmount(n) {
  const v = round2(n)
  const digits = Number.isInteger(v) ? 0 : 2
  return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

// (3) เหตุที่ไม่นับเป็นบรรทัดสั้นของการ์ด สัญญาที่ไม่นับ — เดิมเขียนตายตัว "เงินทุนของบริษัท / ยกเลิก" ไม่ว่าเหตุจริงเป็นอะไร
export function excludedReasonLine(rows) {
  const map = new Map()
  for (const r of rows || []) {
    if (r.included) continue
    const reason = String(r.excludeReason || 'ไม่นับ').split(' — ')[0]
    map.set(reason, (map.get(reason) || 0) + 1)
  }
  return map.size ? [...map].map(([reason, n]) => `${reason} ${n} ฉบับ`).join(' · ') : 'นับครบทุกสัญญา'
}

function daysBetween(aIso, bIso) {
  const a = Date.parse(`${isoDay(aIso)}T00:00:00Z`)
  const b = Date.parse(`${isoDay(bIso)}T00:00:00Z`)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.round((b - a) / 86400000)
}

export const STATUS_LABEL = Object.freeze({
  active: 'ยังมีผล',
  closed: 'ปิดแล้ว',
  voided: 'ยกเลิก',
  hidden: 'ยกเลิก/ซ่อนในระบบ',
})

export const INCOME_TYPE_LABEL = Object.freeze({
  commission: 'รับค่าคอมมิชชั่น (มี Advance 2%)',
  commission_no_advance: 'รับค่าคอมมิชชั่น (ไม่มี Advance)', // ค่าบริการตามใบเสร็จเป็นค่านายหน้าทั้งก้อน ไม่แยก 2% (เจ้าของขอ 30 ธ.ค. 2569)
  interest: 'รับดอกเบี้ยแทน (ไม่มี Advance)',
  company: 'เงินทุนของบริษัท',
})

// แปลงแถวลูกค้าจาก getCustomers() + สถานะสัญญา เป็น "สัญญา" ที่หน้านี้ใช้ (รวมแถวที่ยกเลิก/ซ่อน ไว้จับคู่ใบเสร็จ)
export function buildContracts({ customers = [], statuses = {} } = {}) {
  return customers.map((c) => {
    const id = String(c.id)
    const st = statuses?.[id]?.status || statuses?.[c.id]?.status || ''
    const isCancelled = Boolean(c.isCancelled ?? c.is_cancelled)
    let status = 'active'
    if (st === 'ปิดแล้ว') status = 'closed'
    else if (st === 'ยกเลิก') status = 'voided'
    else if (isCancelled && !st) status = 'hidden'
    const dues = (c.payments || []).map((p) => isoDay(p.dateStr || p.date_str)).filter(Boolean).sort()
    return {
      id,
      name: String(c.name || '').trim(),
      label: String(c.fullLabel || c.full_label || '').trim(),
      type: String(c.type || ''),
      incomeType: c.incomeType || c.income_type || 'commission',
      principal: Number(c.principal) || 0,
      amount: Number(c.amount) || 0,
      freq: String(c.freq || ''),
      status,
      statusLabel: STATUS_LABEL[status],
      firstDue: dues[0] || isoDay(c.created_at || c.createdAt) || '',
      endDate: isoDay(c.contractEndDate || c.contract_end_date),
      disbursement: c.disbursement && typeof c.disbursement === 'object' ? c.disbursement : {},
    }
  })
}

// จับคู่ใบเสร็จกับสัญญาด้วยชื่อ (ตัดคำนำหน้า) — ชื่อซ้ำหลายสัญญาเลือกจากวันที่: ใบเสร็จออกวันทำสัญญา
// งวดแรกจึงอยู่หลังใบเสร็จไม่กี่สัปดาห์ · เลือกสัญญาที่งวดแรกอยู่หลังวันใบเสร็จ 0–120 วันและใกล้ที่สุด
// ไม่มีสัญญาเข้าเงื่อนไข → เลือกที่ห่างน้อยที่สุด · ใบเสร็จไม่ตรงชื่อใครเลย → contractId null
export function matchReceipts(receipts = [], contracts = []) {
  const byName = new Map()
  for (const c of contracts) {
    const key = normalizeName(c.name)
    if (!key) continue
    if (!byName.has(key)) byName.set(key, [])
    byName.get(key).push(c)
  }
  return receipts.map((r) => {
    const candidates = byName.get(normalizeName(r.contact)) || []
    if (candidates.length === 0) return { ...r, contractId: null, matchMethod: 'none' }
    if (candidates.length === 1) return { ...r, contractId: candidates[0].id, matchMethod: 'name' }
    let best = null
    let bestScore = Infinity
    let bestInWindow = false
    for (const c of candidates) {
      const gap = c.firstDue ? daysBetween(r.date, c.firstDue) : null
      if (gap === null) continue
      const inWindow = gap >= 0 && gap <= 120
      const score = inWindow ? gap : 100000 + Math.abs(gap)
      if (inWindow && !bestInWindow) { best = c; bestScore = score; bestInWindow = true; continue }
      if (inWindow === bestInWindow && score < bestScore) { best = c; bestScore = score }
    }
    if (!best) best = candidates[0]
    return { ...r, contractId: best.id, matchMethod: bestInWindow ? 'name+date' : 'name+nearest' }
  })
}

function isVoid(doc) {
  const s = String(doc?.status || '').toLowerCase()
  return s === 'void' || s === 'voided' || s === 'cancelled'
}

// ช่องทางจ่ายของเอกสารค่าใช้จ่าย (methodPayment ของ FlowAccount) → คำไทย · ค่าที่ไม่รู้จักแสดงตามเดิม
export const PAYMENT_LABEL = Object.freeze({
  transfer: 'โอนเงิน',
  cash: 'เงินสด',
  cheque: 'เช็ค',
  creditCard: 'บัตรเครดิต',
  multiplePaymentChannel: 'หลายช่องทาง',
})

// ใบนี้มีรายการในใบมากับสำเนาไหม (สำเนาที่ซิงก์ก่อน 12 ธ.ค. 2569 ไม่มี)
export const hasExpenseItems = (doc) => Array.isArray(doc?.items) && doc.items.length > 0

// ค่าเช่าในใบนี้ = ผลบวกยอดรายการที่บัญชีเป็นค่าเช่าออฟฟิศ · null = ใบไม่มีรายการในใบ (สำเนาเก่า) จึงบอกไม่ได้
export function rentOfDoc(doc) {
  if (!hasExpenseItems(doc)) return null
  return round2(doc.items.reduce((s, it) => s + (String(it?.account || '').trim() === RENT_ACCOUNT ? Number(it?.total) || 0 : 0), 0))
}

// ค่าเช่าในใบค่าใช้จ่ายของช่วง (ใบที่ไม่ยกเลิก ผ่าน inPeriod แล้ว)
// - total null + reason เมื่อบอกไม่ได้: มีใบที่ไม่มีรายการในใบ · หรือหักตามงบแต่งบในสำเนาไม่มีค่าเช่าก้อนนั้น (ใบอยู่นอกงวดงบที่ใช้ หรือกลุ่ม 53030 ของงวดน้อยกว่าค่าเช่าตามใบ = สำเนาไม่ตรงกัน)
// - หักตามงบ: งบลงค่าเช่าตามวันที่ของใบ (ตรวจกับสำเนา 16 ธ.ค. 2569: ค่าเช่า เม.ย. 69 ที่ลงใบวันที่ 2 พ.ค. อยู่ในงบ พ.ค.) จึงจัดงวดด้วยวันที่ใบ
// - ห้ามเดา: ไม่หักค่าเช่าที่หาในใบไม่เจอ และไม่หักจากงบเมื่อยืนยันไม่ได้ว่างบมีค่าเช่าก้อนนั้น
export function rentForPeriod(expenses = [], { basis = 'docs', pnlBasis = null } = {}) {
  const docs = []
  const byMonth = new Map()
  let unknown = 0
  for (const e of Array.isArray(expenses) ? expenses : []) {
    const rent = rentOfDoc(e)
    if (rent === null) { unknown += 1; continue }
    if (!(rent > 0)) continue
    const month = isoDay(e.date).slice(0, 7)
    docs.push({ serial: e.serial, date: isoDay(e.date), month, contact: e.contact, amount: rent })
    byMonth.set(month, round2((byMonth.get(month) || 0) + rent))
  }
  const out = {
    total: round2(docs.reduce((s, d) => s + d.amount, 0)),
    docs,
    byMonth: [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, amount]) => ({ month, amount })),
    unknownDocs: unknown,
    reason: '',
  }
  if (unknown > 0) return { ...out, total: null, reason: `ข้อมูล FlowAccount มีเอกสารค่าใช้จ่าย ${unknown} ฉบับที่ไม่มีรายการในเอกสาร จึงบอกไม่ได้ว่าส่วนไหนเป็นค่าเช่า — บอก Claude ว่า "ซิงก์ FlowAccount"` }
  if (basis === 'pnl' && pnlBasis && pnlBasis.total !== null && docs.length) {
    const annual = pnlBasis.basis === 'annual'
    const entries = new Map((pnlBasis.entries || []).map((p) => [String(p.period), p]))
    const perEntry = new Map()
    for (const d of docs) {
      const key = annual ? d.month.slice(0, 4) : d.month
      if (!entries.has(key)) {
        return { ...out, total: null, reason: `ใบค่าเช่า ${d.serial} อยู่นอกงวดงบที่ใช้ — สำเนาไม่ตรงกัน ซิงก์ FlowAccount ใหม่หรือหักแบบเอกสาร EXP` }
      }
      perEntry.set(key, round2((perEntry.get(key) || 0) + d.amount))
    }
    for (const [key, amount] of perEntry) {
      const group = (entries.get(key).expenses || []).find((g) => String(g?.code) === RENT_PNL_GROUP)
      if ((Number(group?.value) || 0) + 0.005 < amount) {
        const label = annual ? `ปี ${Number(key) + 543}` : thaiMonth(key)
        return { ...out, total: null, reason: `งบ${label}ในสำเนามีกลุ่มค่าใช้จ่ายสำนักงาน (${RENT_PNL_GROUP}) น้อยกว่าค่าเช่าตามใบ — สำเนาไม่ตรงกัน ซิงก์ FlowAccount ใหม่หรือหักแบบเอกสาร EXP` }
      }
    }
  }
  return out
}

// ป้ายสั้น ๆ ของเอกสารค่าใช้จ่ายหนึ่งใบ (VAT · หัก ณ ที่จ่าย · ช่องทางจ่าย · เลขอ้างอิง) — ทุกค่ามาจากสำเนา ไม่คำนวณเพิ่ม
export function expenseDocTags(doc) {
  const tags = []
  if (!doc || typeof doc !== 'object') return tags
  if (Number(doc.vat) > 0) tags.push(`VAT ${round2(doc.vat).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
  if (doc.wht === true) tags.push('หัก ณ ที่จ่าย')
  if (doc.payment) tags.push(PAYMENT_LABEL[doc.payment] || String(doc.payment))
  if (doc.reference) tags.push(`อ้างอิง ${doc.reference}`)
  return tags
}

// เหตุผลที่ไม่นับเป็นค่าเริ่มต้น (ว่าง = นับ)
// แถวที่ซ่อนในระบบ (is_cancelled ไม่มีสถานะ) = ไม่ใช่สัญญาที่มีผล — เจ้าของยืนยัน 12 ธ.ค. 2569 ว่ารายการแบบนี้คือดีลที่ไม่ได้ทำจริง
// แม้ FlowAccount ยังมีใบเสร็จก็ไม่นับ (เอกสารนั้นต้องไปยกเลิกใน FlowAccount)
// companyCounted = ติ๊กส่วน "ดอกเบี้ยจากสัญญาเงินทุนบริษัท" (ค่าเริ่มต้น) · ไม่ติ๊ก = สัญญาเงินทุนบริษัทไม่นับแบบเดิม
export function defaultExcludeReason(contract, { companyCounted = true } = {}) {
  if (contract.status === 'voided') return 'สัญญายกเลิก'
  if (contract.status === 'hidden') return 'ซ่อน/ยกเลิกในระบบ — ไม่ใช่สัญญาที่มีผล'
  if (contract.incomeType === 'company' && !companyCounted) return 'เงินทุนของบริษัท'
  return ''
}

export const isYearPeriod = (p) => /^\d{4}$/.test(String(p || ''))
export const isMonthPeriod = (p) => /^\d{4}-\d{2}$/.test(String(p || ''))
const byPeriod = (a, b) => String(a.period).localeCompare(String(b.period))

// เดือนทั้งหมดตั้งแต่ fromYm ถึง toYm (รวมปลายทั้งสอง)
export function monthRange(fromYm, toYm) {
  if (!isMonthPeriod(fromYm) || !isMonthPeriod(toYm)) return []
  const out = []
  let [y, m] = fromYm.split('-').map(Number)
  const [ty, tm] = toYm.split('-').map(Number)
  while ((y < ty || (y === ty && m <= tm)) && out.length < 600) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return out
}

// ค่าใช้จ่ายตามงบกำไรขาดทุนในช่วงที่เลือก
// - ทั้งหมด → รวมงบรายปีทุกปี (ไม่มีรายปีจึงใช้รายเดือนทั้งหมด)
// - ช่วงปีเต็ม (ปีเดียวหรือหลายปี) → งบรายปีเมื่อมีครบทุกปี ไม่ครบจึงลองรายเดือน
// - อื่น ๆ → งบรายเดือนต้องมีครบทุกเดือนในช่วง · ปลายเปิด (ตั้งแต่ต้น/ปัจจุบัน) ยึดเดือนที่สำเนามี
// ไม่ครบ = total null (ไม่ใช่ 0) พร้อม missing และ reason — หน้าเว็บต้องแสดง — แทนตัวเลข
export function pnlExpensesForPeriod(pnlList = [], period = null) {
  const annual = new Map()
  const monthly = new Map()
  for (const p of Array.isArray(pnlList) ? pnlList : []) {
    if (!Number.isFinite(Number(p?.totalExpenses))) continue
    if (isYearPeriod(p.period)) annual.set(String(p.period), p)
    else if (isMonthPeriod(p.period)) monthly.set(String(p.period), p)
  }
  const empty = (reason, missing = []) => ({ total: null, entries: [], groups: [], basis: '', missing, reason })
  if (!annual.size && !monthly.size) return empty('สำเนา FlowAccount ไม่มีงบกำไรขาดทุน')
  const done = (entries, basis) => {
    const groupMap = new Map()
    for (const p of entries) {
      for (const g of Array.isArray(p.expenses) ? p.expenses : []) {
        const code = String(g?.code || g?.name || '')
        const cur = groupMap.get(code) || { code, name: String(g?.name || code), value: 0 }
        cur.value = round2(cur.value + (Number(g?.value) || 0))
        groupMap.set(code, cur)
      }
    }
    return {
      total: round2(entries.reduce((s, p) => s + Number(p.totalExpenses), 0)),
      entries,
      groups: [...groupMap.values()].sort((a, b) => b.value - a.value),
      basis,
      missing: [],
      reason: '',
    }
  }

  if (!period) {
    if (annual.size) return done([...annual.values()].sort(byPeriod), 'annual')
    return done([...monthly.values()].sort(byPeriod), 'monthly')
  }
  const openStart = period.from.startsWith('0000')
  const openEnd = period.to.startsWith('9999')
  if (!openStart && !openEnd && period.from.endsWith('-01-01') && period.to.endsWith('-12-31')) {
    const years = []
    for (let y = Number(period.from.slice(0, 4)); y <= Number(period.to.slice(0, 4)); y += 1) years.push(String(y))
    if (years.every((y) => annual.has(y))) return done(years.map((y) => annual.get(y)), 'annual')
  }
  if (!monthly.size) return empty('สำเนามีแต่งบรายปี ช่วงนี้ไม่ใช่ปีเต็มที่มีงบ จึงคิดตามงบไม่ได้')
  const keys = [...monthly.keys()].sort()
  const start = openStart ? keys[0] : period.from.slice(0, 7)
  const end = openEnd ? keys[keys.length - 1] : period.to.slice(0, 7)
  if (start > end) return empty('ช่วงที่เลือกอยู่นอกเดือนที่สำเนามีงบรายเดือน')
  const months = monthRange(start, end)
  const missing = months.filter((m) => !monthly.has(m))
  if (missing.length) return empty(`สำเนาไม่มีงบรายเดือนของ ${missing.map(thaiMonth).join(', ')} — ซิงก์ FlowAccount ใหม่หรือเลือกช่วงอื่น`, missing)
  return done(months.map((m) => monthly.get(m)), 'monthly')
}

// สรุปทั้งหน้าในครั้งเดียว
// input: { customers, statuses, paymentRecords, paymentAdditions, topups, snapshot }
// prefs: ดู DEFAULT_PREFS
// วัน ISO ของวันนี้ตามเวลาเครื่อง (ไว้ตัดเดือนเงินเดือนที่ยังไม่ถึงวันจ่าย) — ส่ง input.today มาแทนได้ในเทสต์
function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ค่าจ้างพนักงานในช่วงที่เลือก จากไฟล์เงินเดือน (ผ่าน validatePayroll แล้ว)
// - เดือนของงวดเงินเดือน (month) ต้องอยู่ในช่วง · ทุกเดือนนับ (counted) รวมเดือนที่วันจ่าย > วันนี้ ซึ่งติดป้าย paidByToday=false / aheadMonths (เจ้าของ 15 ธ.ค. 2569 ให้นับเลย)
// - ยอดที่หัก = จ่ายสุทธิ (net) ไม่ใช่รวมรายได้ (เจ้าของ 15 ธ.ค. 2569) · withheld = gross − net (ปกส. พนักงาน + ภ.ง.ด.1 + หักอื่น) แสดงไว้ให้รู้ว่าทำไมไม่เท่ากัน
// - ทุก basis หักเต็ม net · bookedInFlowAccountTotal = ผลรวม flowaccount_salary ของเดือนที่ FlowAccount ลงเงินเดือนไว้ (ในช่วง) ให้ buildFinanceSummary หักออกจากงบเมื่อหักตามงบ
// - เดือนที่ไฟล์ติด in_pnl (โมดูลเงินเดือนลงงบแล้วและปรับปรุงใบนำส่งแล้ว · 16 ธ.ค. 2569) เมื่อหักตามงบ: ไม่หักจากไฟล์ (amount 0 · counted false)
//   และไม่หักเงินเดือนออกจากงบ — ใช้ยอดในงบตรง ๆ · ด่านกันสำเนาเก่า: ถ้างบรายเดือนของเดือนนั้นมีในสำเนาแต่กลุ่มค่าใช้จ่ายพนักงาน (53010)
//   ต่ำกว่ารวมรายได้ของเดือน = งบยังไม่มีเงินเดือน → กลับไปหักจ่ายสุทธิจากไฟล์ (pnlMissing) · หักแบบเอกสาร EXP ไม่สนใจ in_pnl (JV ไม่ใช่เอกสาร EXP)
// - ไม่มีไฟล์ = rows ว่าง total 0 (ค่าใช้จ่าย FlowAccount ยังคิดได้ตามเดิม) — หน้าเว็บบอกว่ายังไม่มีไฟล์เงินเดือน
export function payrollForPeriod(payroll, period = null, { basis = 'docs', today = localToday(), pnl = [] } = {}) {
  const months = Array.isArray(payroll?.months) ? payroll.months : []
  const from = period ? period.from.slice(0, 7) : ''
  const to = period ? period.to.slice(0, 7) : ''
  // กลุ่มค่าใช้จ่ายพนักงานของงบรายเดือนในสำเนา (ไม่มีกลุ่มนี้ในเดือนที่มีงบ = 0)
  const staffCost = new Map()
  for (const p of Array.isArray(pnl) ? pnl : []) {
    if (!isMonthPeriod(p?.period) || !Number.isFinite(Number(p?.totalExpenses))) continue
    const g = (Array.isArray(p.expenses) ? p.expenses : []).find((x) => String(x?.code || '') === STAFF_COST_GROUP)
    staffCost.set(String(p.period), round2(Number(g?.value) || 0))
  }
  const rows = months
    .filter((m) => isMonthPeriod(m?.month) && (!period || (m.month >= from && m.month <= to)))
    .slice()
    .sort((a, b) => String(a.month).localeCompare(String(b.month)))
    .map((m) => {
      const gross = round2(Number(m.gross) || 0)
      const net = round2(Number(m.net) || 0)
      const paidByToday = isoDay(m.pay_date) !== '' && isoDay(m.pay_date) <= today
      const wantsPnl = basis === 'pnl' && m.in_pnl === true
      const pnlMissing = wantsPnl && staffCost.has(m.month) && staffCost.get(m.month) + 0.005 < gross
      const inPnl = wantsPnl && !pnlMissing
      // งบยังไม่มีเงินเดือน = ถือว่ายังไม่ได้ลง (ไม่หักออกจากงบ หักจ่ายสุทธิจากไฟล์)
      const booked = Boolean(m.booked_in_flowaccount) && !pnlMissing
      const flowaccountSalary = booked ? round2(Number(m.flowaccount_salary) || 0) : 0
      const amount = inPnl ? 0 : net
      const reason = [
        !inPnl && !paidByToday ? PAYROLL_REASON_AHEAD : '',
        inPnl ? PAYROLL_REASON_IN_PNL : '',
        pnlMissing ? PAYROLL_REASON_PNL_MISSING : '',
        basis === 'pnl' && booked && !inPnl ? PAYROLL_REASON_BOOKED : '',
      ].filter(Boolean).join(' · ')
      return {
        month: m.month,
        payDate: isoDay(m.pay_date),
        headcount: Number(m.headcount) || 0,
        gross,
        ssoEmployee: round2(Number(m.sso_employee) || 0),
        pnd1: round2(Number(m.pnd1) || 0),
        withheld: round2(gross - net),
        net,
        bookedInFlowAccount: booked,
        flowaccountSalary,
        inPnl,                                            // หักตามงบ: เงินเดือนเดือนนี้อยู่ในงบแล้ว ไม่หักจากไฟล์
        pnlMissing,                                       // ไฟล์บอกว่าอยู่ในงบ แต่สำเนางบยังไม่มี
        removed: basis === 'pnl' && booked && !inPnl ? flowaccountSalary : 0,   // ยอดที่หักออกจากงบ (หักตามงบเท่านั้น)
        counted: !inPnl,
        paidByToday,
        amount,
        reason,
      }
    })
  const total = round2(rows.reduce((s, r) => s + r.amount, 0))
  const inPnlRows = rows.filter((r) => r.inPnl)
  return {
    rows,
    total,
    // จ่ายสุทธิรวมทุกเดือนในช่วง รวมเดือนที่อยู่ในงบแล้ว — แถวรวมของการ์ดค่าจ้างแสดงยอดนี้แทน 0 (เจ้าของสั่ง 16 ธ.ค. 2569) ไม่ได้ใช้คำนวณ
    netTotal: round2(rows.reduce((s, r) => s + r.net, 0)),
    countedMonths: rows.filter((r) => r.counted).length,
    aheadMonths: rows.filter((r) => r.counted && !r.paidByToday).map((r) => r.month),
    bookedInFlowAccountTotal: round2(rows.filter((r) => r.bookedInFlowAccount && !r.inPnl).reduce((s, r) => s + r.flowaccountSalary, 0)),
    inPnlMonths: inPnlRows.map((r) => r.month),
    inPnlGross: round2(inPnlRows.reduce((s, r) => s + r.gross, 0)),
    pnlMissingMonths: rows.filter((r) => r.pnlMissing).map((r) => r.month),
    basis,
  }
}

// เงินเดือนที่อยู่ในงบกำไรขาดทุนของ FlowAccount แยกตามปี { '2026': 555000, … } — โมดูลเงินเดือนลงเป็นสมุดรายวัน ไม่ใช่เอกสาร EXP
// ใช้อธิบายว่าทำไมยอดเอกสาร EXP กับงบต่างกัน (16 ธ.ค. 2569: ข้อความเดิมบอกแค่ทรัพย์สิน/ค่าเสื่อม ทั้งที่ส่วนต่างเกือบทั้งหมดเป็นเงินเดือน)
// นับเฉพาะเดือนที่ไฟล์บอกว่า FlowAccount ลงไว้ (booked_in_flowaccount) และผ่านด่านสำเนาเก่าแบบเดียวกับ payrollForPeriod
export function salaryInPnlByYear(payroll, pnl = []) {
  const out = {}
  if (!payroll) return out
  for (const r of payrollForPeriod(payroll, null, { basis: 'pnl', pnl }).rows) {
    if (!r.bookedInFlowAccount || !(r.flowaccountSalary > 0)) continue
    const y = r.month.slice(0, 4)
    out[y] = round2((out[y] || 0) + r.flowaccountSalary)
  }
  return out
}

const plainBaht = (n) => formatAmount(n)

// ข้อความใต้งบรายปีในกล่อง "งบกำไรขาดทุนใน FlowAccount (เทียบ)" · '' เมื่อไม่มีเอกสารหรือต่างกันไม่ถึง 1 บาท
export function docsVsPnlNote({ docCount = 0, docTotal = 0, pnlTotal = 0, salaryInPnl = 0 } = {}, fmt = plainBaht) {
  const diff = round2(Number(docTotal) - Number(pnlTotal))
  if (!docCount || Math.abs(diff) < 1) return ''
  // บอกทิศด้วย: ปีที่ซื้อทรัพย์สินเอกสารสูงกว่างบ ปีที่มีเงินเดือนในงบเอกสารต่ำกว่างบ — "ต่างจากงบ" เฉย ๆ อ่านแล้วไม่รู้ว่าฝั่งไหนมากกว่า
  const head = `เอกสาร EXP ของปีนี้ในช่วงที่เลือกรวม ${fmt(docTotal)} บาท ${diff > 0 ? 'สูงกว่า' : 'ต่ำกว่า'}งบ ${fmt(Math.abs(diff))} บาท`
  if (!(Number(salaryInPnl) > 0)) return `${head} — งบบัญชีตัดรายการที่จัดเป็นทรัพย์สิน/ค่าเสื่อม หรือลงคนละงวด`
  return `${head} — ในงบมีเงินเดือน ${fmt(salaryInPnl)} บาทที่ลงผ่านโมดูลเงินเดือนของ FlowAccount (เป็นสมุดรายวัน ไม่ใช่เอกสาร EXP) · ส่วนที่เหลือมาจากรายการปรับปรุงในสมุดรายวัน รายการที่บัญชีจัดเป็นทรัพย์สิน/ค่าเสื่อม หรือลงคนละงวด`
}

export function buildFinanceSummary(input = {}, prefs = DEFAULT_PREFS) {
  const period = resolvePeriod(prefs)
  // รับเฉพาะส่วนที่เป็นรายได้บริษัท — upfront/interest ที่เคยติ๊กไว้ในเครื่องหรือส่งมาตรง ๆ ไม่มีผล
  const parts = Object.fromEntries(INCOME_PARTS.map((p) => [p.key, Boolean(prefs.parts?.[p.key] ?? p.defaultOn)]))
  const include = prefs.include || {}
  const includeUnmatched = prefs.includeUnmatched !== false
  const includePayroll = prefs.includePayroll !== false
  const excludeRent = prefs.excludeRent === true
  const snapshot = input.snapshot || null
  const payrollFile = input.payroll && typeof input.payroll === 'object' ? input.payroll : null
  const today = isoDay(input.today) || localToday()
  const contracts = buildContracts({ customers: input.customers, statuses: input.statuses })
  const receipts = matchReceipts((snapshot?.receipts || []).filter((r) => !isVoid(r)), contracts)
  const records = input.paymentRecords || {}
  const additions = Array.isArray(input.paymentAdditions) ? input.paymentAdditions : []
  const topups = Array.isArray(input.topups) ? input.topups : []

  const receiptsByContract = new Map()
  const unmatchedReceipts = []
  for (const r of receipts) {
    if (!inPeriod(r.date, period)) continue
    if (!r.contractId) { unmatchedReceipts.push(r); continue }
    if (!receiptsByContract.has(r.contractId)) receiptsByContract.set(r.contractId, [])
    receiptsByContract.get(r.contractId).push(r)
  }

  const rows = []
  for (const c of contracts) {
    const feeDocs = receiptsByContract.get(c.id) || []
    const receiptTotal = round2(feeDocs.reduce((s, r) => s + (Number(r.total) || 0), 0))
    // สัญญาเงินทุนบริษัท: บริษัทเป็นผู้ให้กู้เอง ไม่มีค่านายหน้า ใบเสร็จของสัญญานี้คือใบเสร็จค่าดอกเบี้ย
    // (ดอกเบี้ยที่หักล่วงหน้าวันทำสัญญา + ดอกเบี้ยรายงวดที่บันทึกสลิปไว้) — เจ้าของแจ้ง 17 ธ.ค. 2569 ว่าเงินก้อนเดียวกัน
    // ขึ้นทั้งช่องใบเสร็จและช่องดอกเบี้ย จึงไม่นับใบเสร็จเป็นค่าบริการ เก็บไว้แสดงเป็นหลักฐานของดอกเบี้ย (interestReceipts)
    const interestReceipts = c.incomeType === 'company'
    const fee = interestReceipts ? 0 : receiptTotal
    const companyInterest = interestReceipts ? receiptTotal : 0   // ดอกเบี้ยที่เป็นรายได้ของบริษัท ตามใบเสร็จ (22 ธ.ค. 2569)

    let upfront = 0
    let interest = 0
    const recs = records[c.id] || {}
    for (const rec of Object.values(recs)) {
      const paid = Number(rec?.amountPaid) || 0
      if (paid <= 0) continue
      if (!inPeriod(rec.paidAt || rec.paidDate, period)) continue
      if (isAdvanceDeductionRecord(rec)) upfront += paid
      else interest += paid
    }
    const d = c.disbursement
    if (d.advanceTreatment === 'before_schedule' && Number(d.advanceTotal) > 0 && Number(d.advanceMonths) > 0) {
      if (inPeriod(d.advanceDeductedAt, period)) upfront += Number(d.advanceTotal)
    }
    const myTopups = topups.filter((t) => String(t.customerId) === c.id)
    const topupPrincipal = myTopups.reduce((s, t) => s + (Number(t.topupAmount) || 0), 0)
    for (const t of myTopups) {
      for (const rec of Object.values(t.records || {})) {
        const paid = Number(rec?.amountPaid) || 0
        if (paid > 0 && inPeriod(rec.paidDate || rec.paidAt, period)) interest += paid
      }
    }
    for (const a of additions) {
      if (String(a.customerId) !== c.id || a.voidedAt || a.kind === 'waiver') continue
      const amt = Number(a.amount) || 0
      if (amt > 0 && inPeriod(a.paidAt, period)) interest += amt
    }
    upfront = round2(upfront)
    interest = round2(interest)

    const hasMoney = receiptTotal > 0 || upfront > 0 || interest > 0
    if ((c.status === 'hidden' || c.status === 'voided') && !hasMoney) continue

    const advanceEstimate = c.incomeType === 'commission' && fee > 0
      ? Math.min(fee, round2((c.principal + topupPrincipal) * ADVANCE_RATE))
      : 0
    let excludeReason = defaultExcludeReason(c, { companyCounted: parts.company })
    // แถวซ่อน/ยกเลิกที่ FlowAccount ยังมีใบเสร็จ: แสดงไว้ให้เห็นจนกว่าเอกสารฝั่ง FlowAccount จะถูกยกเลิก (ซิงก์ใหม่แล้วแถวจะหายเอง)
    let note = (c.status === 'hidden' || c.status === 'voided') && receiptTotal > 0
      ? 'FlowAccount ยังมีใบเสร็จของรายการนี้ — ยกเลิกใบเสร็จ/ใบแจ้งหนี้ใน FlowAccount แล้วซิงก์ใหม่ แถวนี้จะหายไป'
      : ''
    const defaultIncluded = !excludeReason
    const included = typeof include[c.id] === 'boolean' ? include[c.id] : defaultIncluded
    // ติ๊กนับเองทับค่าเริ่มต้น: แถวซ่อน/ยกเลิกยังบอกเหตุผล · สัญญาเงินทุนบริษัทไม่ต้องมีข้อความ "(เจ้าของสั่งนับเอง)" (เจ้าของสั่ง 17 ธ.ค. 2569)
    if (included && excludeReason) {
      if (!interestReceipts) note = [`${excludeReason} (เจ้าของสั่งนับเอง)`, note].filter(Boolean).join(' · ')
      excludeReason = ''
    }
    if (!included && !excludeReason) excludeReason = 'เจ้าของไม่นับ'
    if (interestReceipts) {
      const inSystem = round2(upfront + interest)
      // ใบเสร็จค่าดอกเบี้ยกับดอกเบี้ยในระบบควรเท่ากัน · ไม่เท่า = เอกสารหรือสลิปขาด/อยู่คนละงวด ให้เจ้าของตรวจ ระบบไม่เลือกตัวเลขให้เอง
      // มีสำเนาแต่ยังไม่มีใบเสร็จของดอกเบี้ยที่รับแล้ว = ยังไม่ถูกนับ ต้องเตือนด้วย
      if (snapshot && receiptTotal !== inSystem) {
        note = [note, `ใบเสร็จค่าดอกเบี้ยรวม ${formatAmount(receiptTotal)} ไม่เท่ากับดอกเบี้ยในระบบ ${formatAmount(inSystem)} (หักล่วงหน้า + สลิป) — ตรวจเอกสาร`].filter(Boolean).join(' · ')
      }
      // สั่งนับสัญญานี้แต่ไม่ได้ติ๊กส่วนดอกเบี้ย = นับได้ศูนย์ บอกไว้ไม่ให้งง
      if (included && receiptTotal > 0 && !parts.company) {
        note = [note, 'ดอกเบี้ยของสัญญานี้นับเมื่อติ๊กดอกเบี้ยจากสัญญาเงินทุนบริษัท'].filter(Boolean).join(' · ')
      }
    }

    // สัญญาเงินทุนบริษัทนับจากใบเสร็จค่าดอกเบี้ยทางเดียว ไม่ผ่านส่วนหักล่วงหน้า/สลิป (เงินก้อนเดียวกัน) จึงไม่มีทางนับซ้ำ
    let counted = 0
    if (included && interestReceipts) counted = parts.company ? companyInterest : 0
    else if (included) counted = parts.fee ? fee : 0

    rows.push({
      ...c,
      principalWithTopups: c.principal + topupPrincipal,
      feeDocs,
      fee,
      receiptTotal,
      interestReceipts,
      companyInterest,
      advanceEstimate,
      serviceEstimate: round2(fee - advanceEstimate),
      upfront,
      interest,
      included,
      defaultIncluded,
      excludeReason,
      note,
      counted,
    })
  }

  // เรียง: ที่นับก่อน · ยังมีผลก่อนปิดแล้ว · วงเงินมากก่อน
  const order = { active: 0, closed: 1, hidden: 2, voided: 3 }
  rows.sort((a, b) => (Number(b.included) - Number(a.included)) || (order[a.status] - order[b.status]) || (b.principal - a.principal))

  const unmatchedTotal = round2(unmatchedReceipts.reduce((s, r) => s + (Number(r.total) || 0), 0))
  const sumRows = (key) => round2(rows.filter((r) => r.included).reduce((s, r) => s + r[key], 0))
  const feeTotal = sumRows('fee')
  const companyTotal = sumRows('companyInterest')
  // ดอกเบี้ยของนายทุนเท่านั้น — ของสัญญาเงินทุนบริษัทอยู่ใน companyTotal แล้ว
  const sumInvestor = (key) => round2(rows.filter((r) => r.included && !r.interestReceipts).reduce((s, r) => s + r[key], 0))
  const upfrontTotal = sumInvestor('upfront')
  const interestTotal = sumInvestor('interest')
  const unmatchedCounted = parts.fee && includeUnmatched ? unmatchedTotal : 0
  const income = round2(
    (parts.fee ? feeTotal : 0) + (parts.company ? companyTotal : 0) + unmatchedCounted,
  )

  const expenses = (snapshot?.expenses || []).filter((e) => !isVoid(e) && inPeriod(e.date, period))
  const expenseTotal = round2(expenses.reduce((s, e) => s + (Number(e.total) || 0), 0))
  // เรียงตามวันแล้วเลขที่ — แถวของเดือน/ผู้รับเงินถือเอกสารของตัวเอง (docs) ให้หน้าเว็บกดกางดูได้ว่าแต่ละใบมีรายการอะไร (เจ้าของขอ 12 ธ.ค. 2569)
  // รายการในใบ (items · vat · wht · payment · reference · note) มากับสำเนาตามที่ FlowAccount ให้ ไม่คำนวณเพิ่ม · สำเนาเก่าไม่มี = docs ยังอยู่แต่ไม่มีรายการ
  const expensesSorted = expenses.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.serial).localeCompare(String(b.serial)))
  const byMonthMap = new Map()
  const byVendorMap = new Map()
  for (const e of expensesSorted) {
    const ym = isoDay(e.date).slice(0, 7)
    const m = byMonthMap.get(ym) || { month: ym, total: 0, count: 0, docs: [] }
    m.total = round2(m.total + (Number(e.total) || 0))
    m.rent = round2((m.rent || 0) + (rentOfDoc(e) || 0))   // ค่าเช่าในใบของเดือนนี้ (หน้าเว็บ/รายงานหักออกเมื่อติ๊กไม่นับค่าเช่า)
    m.count += 1
    m.docs.push(e)
    byMonthMap.set(ym, m)
    const vendor = String(e.contact || '').replace(/\s+/g, ' ').trim() || '(ไม่ระบุ)'
    const v = byVendorMap.get(vendor) || { vendor, total: 0, count: 0, docs: [] }
    v.total = round2(v.total + (Number(e.total) || 0))
    v.rent = round2((v.rent || 0) + (rentOfDoc(e) || 0))
    v.count += 1
    v.docs.push(e)
    byVendorMap.set(vendor, v)
  }
  const expensesByMonth = [...byMonthMap.values()].sort((a, b) => a.month.localeCompare(b.month))
  const expensesByVendor = [...byVendorMap.values()].sort((a, b) => b.total - a.total)

  const pnlAll = Array.isArray(snapshot?.pnl) ? snapshot.pnl : []
  // งบรายปีที่อยู่ในช่วง (ไว้เทียบ) และงบรายเดือนที่อยู่ในช่วง (ไว้แสดงเมื่อหักตามงบ)
  const pnl = pnlAll.filter((p) => isYearPeriod(p?.period)).filter((p) => {
    if (!period) return true
    return p.period >= period.from.slice(0, 4) && p.period <= period.to.slice(0, 4)
  }).sort(byPeriod)
  const pnlMonthly = pnlAll.filter((p) => isMonthPeriod(p?.period)).filter((p) => {
    if (!period) return true
    return p.period >= period.from.slice(0, 7) && p.period <= period.to.slice(0, 7)
  }).sort(byPeriod)

  const expenseBasis = prefs.expenseBasis === 'pnl' ? 'pnl' : 'docs'
  const pnlBasis = pnlExpensesForPeriod(pnlAll, period)

  // ค่าจ้างพนักงานจากไฟล์เงินเดือน (นอก FlowAccount): หักเพิ่มเมื่อติ๊กและมีไฟล์ · ค่าใช้จ่ายรวม = FlowAccount + ค่าจ้าง (FlowAccount เป็น null ก็ยัง null)
  const payrollBasis = payrollForPeriod(payrollFile, period, { basis: expenseBasis, today, pnl: pnlAll })
  const payrollOn = includePayroll && Boolean(payrollFile)
  const payrollCounted = payrollOn ? payrollBasis.total : 0
  // หักตามงบ: เงินเดือนที่ FlowAccount ลงไว้แล้ว (ก.ย. 68 – ม.ค. 69 · flowaccount_salary) เอาออกจากงบ เพราะหักจากไฟล์เงินเดือนแทน (เจ้าของ 15 ธ.ค. 2569) · ไม่ติ๊ก = งบตามเดิม
  const flowaccountSalaryRemoved = payrollOn && expenseBasis === 'pnl' && pnlBasis.total !== null ? payrollBasis.bookedInFlowAccountTotal : 0
  // ค่าเช่าอาคารสำนักงาน: ติ๊กไม่นับ = หักออกจากส่วน FlowAccount ทั้งสองวิธี · บอกไม่ได้ (rentBasis.total null) = ค่าใช้จ่ายเป็น null ห้ามเดา
  const rentBasis = rentForPeriod(expenses, { basis: expenseBasis, pnlBasis })
  const rentRemoved = excludeRent ? rentBasis.total : 0
  const flowBase = expenseBasis === 'pnl' ? (pnlBasis.total === null ? null : round2(pnlBasis.total - flowaccountSalaryRemoved)) : expenseTotal
  const expenseFlowAccount = flowBase === null || rentRemoved === null ? null : round2(flowBase - rentRemoved)
  const expenseUsed = expenseFlowAccount === null ? null : round2(expenseFlowAccount + payrollCounted)
  const expenseReason = expenseBasis === 'pnl' && pnlBasis.total === null ? pnlBasis.reason : rentRemoved === null ? rentBasis.reason : ''

  return {
    period,
    parts,
    includeUnmatched,
    includePayroll,
    excludeRent,
    expenseBasis,
    expenseReason,
    snapshotAt: snapshot?.fetched_at || null,
    hasSnapshot: Boolean(snapshot),
    hasPayroll: Boolean(payrollFile),
    payroll: {
      ...payrollBasis,
      included: includePayroll,
      hasFile: Boolean(payrollFile),
      generatedAt: payrollFile?.generated_at || null,
      source: payrollFile?.source || '',
      bookedThrough: payrollFile?.booked_through || null,
      warnings: Array.isArray(payrollFile?.warnings) ? payrollFile.warnings : [],
      flowaccountSalaryRemoved,   // เงินเดือนที่ FlowAccount ลงไว้ซึ่งถูกหักออกจากงบ (เฉพาะหักตามงบ + ติ๊กหักค่าจ้าง)
      today,
    },
    rent: {
      ...rentBasis,
      excluded: excludeRent,
      removed: rentRemoved,   // ค่าเช่าที่หักออกจากค่าใช้จ่ายจริง (0 เมื่อไม่ติ๊ก · null เมื่อติ๊กแต่บอกไม่ได้)
    },
    rows,
    unmatchedReceipts,
    unmatchedTotal,
    totals: {
      fee: feeTotal,
      company: companyTotal,          // ดอกเบี้ยจากสัญญาเงินทุนบริษัทที่นับ (ตามใบเสร็จ)
      advanceEstimate: sumRows('advanceEstimate'),
      upfront: upfrontTotal,
      interest: interestTotal,
      unmatched: unmatchedCounted,
      income,
      expenses: expenseUsed,          // FlowAccount ตามวิธีที่เลือก + ค่าจ้างพนักงาน (เมื่อติ๊ก) · null = คิดตามงบไม่ได้ในช่วงนี้
      expenseFlowAccount,             // ส่วนของ FlowAccount อย่างเดียว (null เมื่องบไม่ครบหรือติ๊กไม่นับค่าเช่าแต่บอกไม่ได้ · หักตามงบ = งบ − เงินเดือนที่ FlowAccount ลงไว้ · ติ๊กไม่นับค่าเช่า = − ค่าเช่า)
      rent: rentRemoved,              // ค่าเช่าที่ไม่นับ (0 เมื่อไม่ติ๊ก · null เมื่อติ๊กแต่บอกไม่ได้)
      payroll: payrollCounted,        // ค่าจ้างพนักงานที่หักจริง (0 เมื่อไม่ติ๊กหรือไม่มีไฟล์)
      expenseDocs: expenseTotal,      // เอกสาร EXP ในช่วง (มีเสมอ)
      expensePnl: pnlBasis.total,     // ตามงบในช่วง (null เมื่องบไม่ครบ)
      net: expenseUsed === null ? null : round2(income - expenseUsed),
    },
    counts: {
      contracts: rows.length,
      included: rows.filter((r) => r.included).length,
      receipts: rows.reduce((s, r) => s + (r.included ? r.feeDocs.length : 0), 0) + (includeUnmatched ? unmatchedReceipts.length : 0),
      expenses: expenses.length,
      expensesWithItems: expenses.filter(hasExpenseItems).length,   // 0 ทั้งที่มีใบ = สำเนาเก่าที่ยังไม่ได้ดึงรายการในใบ
      rentDocs: rentBasis.docs.length,   // ใบที่มีค่าเช่าอาคารสำนักงานในช่วง (นับเสมอ ไม่ขึ้นกับช่องติ๊ก)
      payrollMonths: includePayroll && payrollFile ? payrollBasis.countedMonths : 0,
    },
    expenses: expensesSorted,
    expensesByMonth,
    expensesByVendor,
    pnl,
    pnlMonthly,
    pnlBasis,
    pnlSalaryByYear: salaryInPnlByYear(payrollFile, pnlAll),   // เงินเดือนในงบรายปี ไว้อธิบายส่วนต่างเอกสาร EXP กับงบ (ไม่ขึ้นกับช่องติ๊กค่าจ้าง)
  }
}

// ข้อความสูตรสั้น ๆ ไว้แสดงใต้ตัวเลขสุทธิ (คนอ่านรู้ว่านับอะไร)
export function describeFormula(summary) {
  const parts = []
  if (summary.parts.fee) parts.push('ค่าบริการตามใบเสร็จ FlowAccount')
  if (summary.parts.company) parts.push('ดอกเบี้ยจากสัญญาเงินทุนบริษัท')
  const income = parts.length ? parts.join(' + ') : '(ยังไม่เลือกส่วนประกอบรายได้)'
  const expense = summary.expenseBasis === 'pnl' ? 'ค่าใช้จ่ายตามงบกำไรขาดทุนใน FlowAccount' : 'ค่าใช้จ่ายตามเอกสาร EXP ใน FlowAccount'
  const on = summary.includePayroll && summary.hasPayroll
  const inPnl = on && summary.expenseBasis === 'pnl' && (summary.payroll?.inPnlMonths || []).length > 0
  // ทุกเดือนในช่วงอยู่ในงบแล้ว (ไม่มีเดือนที่หักจากไฟล์) = ไม่มีเทอมค่าจ้างแยก
  const counted = summary.payroll?.countedMonths === undefined ? true : summary.payroll.countedMonths > 0
  const payroll = on && counted ? ' − ค่าจ้างพนักงานตามไฟล์เงินเดือน' : ''
  const expenseNotes = [inPnl ? 'รวมเงินเดือนที่ลงผ่านโมดูลเงินเดือน' : '', summary.excludeRent ? `ไม่นับ${RENT_LABEL}` : ''].filter(Boolean)
  return `รายได้สุทธิ = ${income} − ${expense}${expenseNotes.length ? ` (${expenseNotes.join(' · ')})` : ''}${payroll}`
}

// ตรวจไฟล์เงินเดือน (ยอดรวมรายเดือนจาก scripts/finance-payroll-import.py) ก่อนใช้ — คืนรายการข้อผิดพลาด ว่าง = ใช้ได้
// ไฟล์นี้ต้องไม่มีข้อมูลรายคน: ถ้ามีช่องชื่อ/เลขบัญชีติดมา ไม่ผ่าน (กันเผลออัปโหลดไฟล์ที่มีข้อมูลพนักงาน)
export function validatePayroll(payroll) {
  const errors = []
  if (!payroll || typeof payroll !== 'object') return ['ไม่มีข้อมูล']
  if (payroll.version !== 1) errors.push('version ต้องเป็น 1')
  if (payroll.kind !== 'payroll') errors.push('kind ต้องเป็น payroll')
  if (!isoDay(payroll.generated_at)) errors.push('generated_at ต้องเป็นวันเวลา ISO')
  if (!Array.isArray(payroll.months)) { errors.push('months ต้องเป็นรายการ'); return errors }
  const seen = new Set()
  const forbidden = ['name', 'names', 'employees', 'rows', 'account', 'bank_account', 'ชื่อ', 'เลขบัญชี']
  payroll.months.forEach((m, i) => {
    if (!m || typeof m !== 'object') { errors.push(`months[${i}] ไม่ใช่รายการ`); return }
    if (!isMonthPeriod(m.month)) errors.push(`months[${i}] เดือนต้องเป็น YYYY-MM`)
    else if (seen.has(m.month)) errors.push(`months: เดือน ${m.month} ซ้ำ`)
    else seen.add(m.month)
    if (!isoDay(m.pay_date)) errors.push(`months[${i}] วันที่จ่ายไม่ถูกต้อง`)
    for (const k of ['headcount', 'salary', 'ot', 'other_income', 'gross', 'sso_employee', 'pnd1', 'other_deductions', 'deductions', 'net']) {
      if (!Number.isFinite(Number(m[k]))) errors.push(`months[${i}] ${k} ไม่ถูกต้อง`)
    }
    if (Number.isFinite(Number(m.gross)) && round2(Number(m.salary) + Number(m.ot) + Number(m.other_income)) !== round2(m.gross)) errors.push(`months[${i}] เงินเดือน+OT+เงินได้อื่น ไม่เท่ารวมรายได้`)
    if (Number.isFinite(Number(m.net)) && round2(Number(m.gross) - Number(m.deductions)) !== round2(m.net)) errors.push(`months[${i}] รวมรายได้ − รายการหัก ไม่เท่าจ่ายสุทธิ`)
    if (m.booked_in_flowaccount && (!Number.isFinite(Number(m.flowaccount_salary)) || Number(m.flowaccount_salary) > Number(m.gross) + 0.005)) errors.push(`months[${i}] flowaccount_salary ต้องไม่เกินรวมรายได้`)
    if ('in_pnl' in m && typeof m.in_pnl !== 'boolean') errors.push(`months[${i}] in_pnl ต้องเป็น true/false`)
    if (m.in_pnl === true && !m.booked_in_flowaccount) errors.push(`months[${i}] in_pnl ต้องเป็นเดือนที่ FlowAccount ลงเงินเดือนไว้แล้ว (booked_in_flowaccount)`)
    for (const k of forbidden) if (k in m) errors.push(`months[${i}] มีช่อง ${k} — ไฟล์เงินเดือนต้องมีแค่ยอดรวม ไม่มีข้อมูลรายคน`)
  })
  return errors
}

// ตรวจสำเนา FlowAccount ก่อนใช้ (ทั้งสคริปต์ซิงก์และหน้าเว็บ) — คืนรายการข้อผิดพลาด ว่าง = ใช้ได้
export function validateSnapshot(snapshot) {
  const errors = []
  if (!snapshot || typeof snapshot !== 'object') return ['ไม่มีข้อมูล']
  if (snapshot.version !== 1) errors.push('version ต้องเป็น 1')
  if (!isoDay(snapshot.fetched_at)) errors.push('fetched_at ต้องเป็นวันเวลา ISO')
  for (const key of ['receipts', 'expenses']) {
    const list = snapshot[key]
    if (!Array.isArray(list)) { errors.push(`${key} ต้องเป็นรายการ`); continue }
    const seen = new Set()
    list.forEach((d, i) => {
      if (!d || typeof d.serial !== 'string' || !d.serial) errors.push(`${key}[${i}] ไม่มีเลขที่เอกสาร`)
      else if (seen.has(d.serial)) errors.push(`${key}: เลขที่ ${d.serial} ซ้ำ`)
      else seen.add(d.serial)
      if (!isoDay(d?.date)) errors.push(`${key}[${i}] วันที่ไม่ถูกต้อง`)
      if (!Number.isFinite(Number(d?.total))) errors.push(`${key}[${i}] ยอดไม่ถูกต้อง`)
      // รายการในใบเป็นช่องเสริม (สำเนาเก่าไม่มี) — มีแล้วต้องเป็นรายการของวัตถุที่มียอดเป็นตัวเลข ส่วนคำบรรยาย/หมวดไม่บังคับ
      if (key === 'expenses' && d?.items !== undefined) {
        if (!Array.isArray(d.items)) errors.push(`${key}[${i}] items ต้องเป็นรายการ`)
        else d.items.forEach((it, j) => {
          if (!it || typeof it !== 'object') errors.push(`${key}[${i}].items[${j}] ไม่ใช่รายการ`)
          else if (!Number.isFinite(Number(it.total))) errors.push(`${key}[${i}].items[${j}] ยอดไม่ถูกต้อง`)
        })
      }
    })
  }
  if (snapshot.pnl !== undefined) {
    if (!Array.isArray(snapshot.pnl)) errors.push('pnl ต้องเป็นรายการ')
    else {
      const seen = new Set()
      snapshot.pnl.forEach((p, i) => {
        const per = String(p?.period || '')
        if (!isYearPeriod(per) && !isMonthPeriod(per)) errors.push(`pnl[${i}] งวดต้องเป็น YYYY หรือ YYYY-MM`)
        else if (seen.has(per)) errors.push(`pnl: งวด ${per} ซ้ำ`)
        else seen.add(per)
        if (!Number.isFinite(Number(p?.totalExpenses))) errors.push(`pnl[${i}] ค่าใช้จ่ายรวมไม่ถูกต้อง`)
      })
    }
  }
  return errors
}
