// ลิงก์ชั่วคราวให้ผู้จัดการดูหน้าสรุปรายได้สุทธิโดยไม่ต้องล็อกอิน (เจ้าของสั่ง 14 ธ.ค. 2569) — ตรรกะล้วน ใช้ร่วมกันทั้งเบราว์เซอร์และ Node
// หลักการ: เจ้าของกดสร้างลิงก์จากหน้า /finance → เซิร์ฟเวอร์แช่แข็ง "ก้อนรายงานผู้จัดการ" (ผลของ buildManagerReport ชุดเดียวกับปุ่ม พิมพ์ / PDF)
// ลง bucket ปิดพร้อมรหัสสุ่มในลิงก์ วันหมดอายุ และ PIN 6 หลัก → ผู้จัดการเปิด /finance/share/<รหัส> ใส่ PIN แล้วเห็นรายงานฉบับแช่แข็งนั้น
// รหัสในลิงก์คือความลับหลัก (เดาไม่ได้) · PIN คือชั้นที่สองกันคนที่ได้ลิงก์ต่อ ๆ กันมา · ใส่ PIN ผิดครบ MAX_PIN_ATTEMPTS ลิงก์ล็อกถาวร
// ข้างในรายงานมีชื่อลูกค้าและยอดเงิน จึงห้ามทำเป็นลิงก์ถาวร และห้ามเก็บ PIN เป็นข้อความธรรมดา (เซิร์ฟเวอร์เก็บแฮชเท่านั้น)
export const SHARE_PATH_PREFIX = '/finance/share/'
export const SHARE_DAY_OPTIONS = Object.freeze([1, 7, 30])
export const SHARE_DEFAULT_DAYS = 7
export const PIN_LENGTH = 6
export const MAX_PIN_ATTEMPTS = 5
export const MAX_MODEL_BYTES = 300 * 1024
export const MAX_LABEL_LENGTH = 60

// ช่องระดับบนของก้อนรายงานจาก buildManagerReport (src/lib/financeReport.js) — เซิร์ฟเวอร์รับเฉพาะชุดนี้ ไม่รับช่องอื่น
export const MODEL_STRING_KEYS = Object.freeze(['companyName', 'title', 'periodLabel', 'generatedAt', 'snapshotAt', 'formula', 'expenseBasis', 'expenseBasisLabel', 'expenseReason', 'pnlEntriesLabel'])
export const MODEL_ARRAY_KEYS = Object.freeze(['incomeParts', 'notCounted', 'columns', 'included', 'unmatchedRows', 'excluded', 'excludedByReason', 'months', 'topVendors', 'pnlGroups', 'notes'])
export const MODEL_OBJECT_KEYS = Object.freeze(['totals', 'counts', 'payroll'])   // payroll = ส่วนค่าจ้างพนักงาน (14 ธ.ค. 2569)
// ช่องที่ไม่บังคับ (ก้อนรุ่นก่อนไม่มี) แต่ถ้ามีต้องเป็นก้อนข้อมูล — rent = ไม่นับค่าเช่าอาคารสำนักงาน (16 ธ.ค. 2569)
export const MODEL_OPTIONAL_OBJECT_KEYS = Object.freeze(['rent'])
export const MODEL_KEYS = Object.freeze([...MODEL_STRING_KEYS, ...MODEL_ARRAY_KEYS, ...MODEL_OBJECT_KEYS, ...MODEL_OPTIONAL_OBJECT_KEYS, 'hasSnapshot'])

export const STATUS_LABEL = Object.freeze({
  active: 'ใช้ได้',
  expired: 'หมดอายุแล้ว',
  revoked: 'ยกเลิกแล้ว',
  locked: 'ล็อก (ใส่รหัสเข้าใช้งานผิดครบกำหนด)',
  missing: 'ไม่มีลิงก์นี้',
})

const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/
const PIN_RE = new RegExp(`^\\d{${PIN_LENGTH}}$`)

export function isValidToken(token) {
  return typeof token === 'string' && TOKEN_RE.test(token)
}

export function isValidPin(pin) {
  return typeof pin === 'string' && PIN_RE.test(pin)
}

// "/finance/share/<รหัส>" → รหัส · อย่างอื่น → '' (รหัสที่รูปแบบผิดก็คืน '' ไม่ให้หลุดไปถึง API)
export function parseShareToken(pathname) {
  const p = String(pathname || '')
  if (!p.startsWith(SHARE_PATH_PREFIX)) return ''
  const token = p.slice(SHARE_PATH_PREFIX.length).replace(/\/+$/, '')
  return isValidToken(token) ? token : ''
}

export function shareUrl(origin, token) {
  return `${String(origin || '').replace(/\/+$/, '')}${SHARE_PATH_PREFIX}${token}`
}

// จำนวนวันที่ลิงก์ใช้ได้ — รับเฉพาะตัวเลือกที่กำหนด ค่าอื่นกลับเป็นค่าเริ่มต้น
export function shareDays(value) {
  const n = Number(value)
  return SHARE_DAY_OPTIONS.includes(n) ? n : SHARE_DEFAULT_DAYS
}

export function expiresAtFrom(now, days) {
  const base = now instanceof Date ? now.getTime() : Number(now)
  return new Date(base + shareDays(days) * 24 * 60 * 60 * 1000).toISOString()
}

export function attemptsLeft(fails) {
  return Math.max(0, MAX_PIN_ATTEMPTS - (Number(fails) || 0))
}

// สถานะของลิงก์จากสิ่งที่เก็บไว้ — ลำดับ: ยกเลิก > ล็อก > หมดอายุ > ใช้ได้ (ยกเลิกแล้วชนะทุกอย่าง เพราะเป็นคำสั่งของเจ้าของ)
export function shareStatus({ expires_at, revoked = false, fails = 0 } = {}, now = Date.now()) {
  if (revoked) return 'revoked'
  if (attemptsLeft(fails) === 0) return 'locked'
  const exp = Date.parse(expires_at || '')
  const t = now instanceof Date ? now.getTime() : Number(now)
  if (!Number.isFinite(exp) || exp <= t) return 'expired'
  return 'active'
}

// ป้ายของลิงก์ที่เจ้าของพิมพ์ (ดูในรายการฝั่งเจ้าของเท่านั้น) — ตัดอักขระควบคุม จำกัดความยาว
export function cleanLabel(value) {
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_LENGTH)
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isNumberOrNull = (v) => v === null || (typeof v === 'number' && Number.isFinite(v))

// ชื่อสั้นของส่วนประกอบรายได้ในก้อนรายงาน (ป้ายเต็มอยู่ใน INCOME_PARTS ของ financeSummary.js)
const INCOME_SHORT = Object.freeze({ fee: 'ค่าบริการตามใบเสร็จ', company: 'ดอกเบี้ยเงินทุนบริษัท', upfront: 'หักล่วงหน้า', interest: 'ดอกเบี้ยตามสลิป', unmatched: 'ใบเสร็จที่ไม่ตรงสัญญา' })

// ตัวเลือกที่ก้อนรายงานถูกแช่แข็งด้วย (ช่วงเวลา · ส่วนรายได้ที่ติ๊ก · วิธีหักค่าใช้จ่าย · หักค่าจ้างไหม) เป็นข้อความบรรทัดเดียว
// เจ้าของเจอ 15 ธ.ค. 2569 ว่าลิงก์กับหน้า /finance ไม่ตรงกัน เพราะลิงก์สร้างตอนติ๊กต่างจากตอนดูหน้า — แผงจึงต้องบอกตัวเลือกของลิงก์แต่ละลิงก์ และของที่จะสร้างใหม่
export function describeReportOptions(model) {
  const m = isPlainObject(model) ? model : {}
  const income = (Array.isArray(m.incomeParts) ? m.incomeParts : []).map((p) => INCOME_SHORT[p?.key] || String(p?.label || p?.key || '')).filter(Boolean)
  // ชื่อวิธีหักมาจากรหัส ไม่ใช่ป้ายที่เก็บในลิงก์: ป้ายเปลี่ยนคำได้ (16 ธ.ค. 2569 ทุกใบ → ทุกฉบับ) ลิงก์เก่าต้องยังเทียบกับหน้าได้
  const basis = m.expenseBasis === 'pnl' ? 'ตามงบกำไรขาดทุน' : 'เอกสารค่าใช้จ่าย EXP ทุกฉบับ'
  const payroll = isPlainObject(m.payroll) ? Boolean(m.payroll.included) : false
  const period = m.periodLabel || '—'
  // ไม่นับค่าเช่า (16 ธ.ค. 2569): ต่อท้ายเฉพาะเมื่อติ๊ก — ลิงก์รุ่นก่อน (ไม่มีช่อง rent) กับหน้าที่ไม่ติ๊กจึงยังได้ข้อความเดิม ไม่ถูกเตือนว่าต่างกัน
  const rentExcluded = isPlainObject(m.rent) ? Boolean(m.rent.excluded) : false
  const text = `ช่วง ${period} · รายได้: ${income.length ? income.join(' + ') : 'ไม่มีส่วนที่ติ๊ก'} · ค่าใช้จ่าย: ${basis} · ${payroll ? 'หักค่าจ้างพนักงาน' : 'ไม่หักค่าจ้างพนักงาน'}${rentExcluded ? ' · ไม่นับค่าเช่าอาคาร' : ''}`
  return { period, income, basis, payroll, rentExcluded, text }
}

// ลิงก์ (หรือรายการจาก ?list=1 ที่มี options) ใช้ตัวเลือกชุดเดียวกับก้อนปัจจุบันไหม — เทียบข้อความจาก describeReportOptions
export function sameReportOptions(a, b) {
  const textOf = (x) => (typeof x === 'string' ? x : describeReportOptions(x).text)
  return textOf(a) === textOf(b)
}

// ตรวจก้อนรายงานก่อนเก็บ: ต้องเป็นรูปของ buildManagerReport เท่านั้น (กันเอา API นี้ไปเก็บของอย่างอื่น) และไม่ใหญ่เกิน MAX_MODEL_BYTES
export function validateReportModel(model) {
  if (!isPlainObject(model)) return { ok: false, error: 'ก้อนรายงานไม่ถูกต้อง' }
  const keys = Object.keys(model)
  const unknown = keys.filter((k) => !MODEL_KEYS.includes(k))
  if (unknown.length) return { ok: false, error: `ก้อนรายงานมีช่องที่ไม่รู้จัก: ${unknown.slice(0, 3).join(', ')}` }
  for (const k of MODEL_STRING_KEYS) if (typeof model[k] !== 'string') return { ok: false, error: `ช่อง ${k} ต้องเป็นข้อความ` }
  for (const k of MODEL_ARRAY_KEYS) if (!Array.isArray(model[k])) return { ok: false, error: `ช่อง ${k} ต้องเป็นรายการ` }
  for (const k of MODEL_OBJECT_KEYS) if (!isPlainObject(model[k])) return { ok: false, error: `ช่อง ${k} ต้องเป็นก้อนข้อมูล` }
  for (const k of MODEL_OPTIONAL_OBJECT_KEYS) if (k in model && !isPlainObject(model[k])) return { ok: false, error: `ช่อง ${k} ต้องเป็นก้อนข้อมูล` }
  if (typeof model.hasSnapshot !== 'boolean') return { ok: false, error: 'ช่อง hasSnapshot ต้องเป็นจริง/เท็จ' }
  if (!model.title || !model.companyName || !model.periodLabel) return { ok: false, error: 'ก้อนรายงานขาดหัวเรื่อง' }
  const t = model.totals
  if (!isNumberOrNull(t.income) || !isNumberOrNull(t.expenses) || !isNumberOrNull(t.net)) return { ok: false, error: 'ยอดรวมในก้อนรายงานไม่ถูกต้อง' }
  let bytes = 0
  try { bytes = new TextEncoder().encode(JSON.stringify(model)).length } catch { return { ok: false, error: 'แปลงก้อนรายงานไม่ได้' } }
  if (bytes > MAX_MODEL_BYTES) return { ok: false, error: `ก้อนรายงานใหญ่เกิน ${Math.round(MAX_MODEL_BYTES / 1024)} KB` }
  return { ok: true, bytes }
}

// ข้อความบอกผู้จัดการเมื่อเปิดลิงก์ไม่ได้ — ไม่บอกเหตุผลเชิงเทคนิค ไม่บอกว่ารหัสถูกต้องไหม
export function openFailureMessage(status, left = 0) {
  if (status === 'expired') return 'ลิงก์นี้หมดอายุแล้ว กรุณาขอลิงก์ใหม่จากผู้ส่ง'
  if (status === 'revoked') return 'ลิงก์นี้ถูกยกเลิกแล้ว กรุณาขอลิงก์ใหม่จากผู้ส่ง'
  if (status === 'locked') return 'ลิงก์นี้ถูกล็อกเพราะใส่รหัสเข้าใช้งานไม่ถูกต้องหลายครั้ง กรุณาขอลิงก์ใหม่จากผู้ส่ง'
  if (status === 'missing') return 'ไม่พบลิงก์นี้ กรุณาตรวจลิงก์ที่ได้รับอีกครั้ง'
  if (status === 'wrong-pin') return left > 0 ? `รหัสเข้าใช้งานไม่ถูกต้อง ลองได้อีก ${left} ครั้ง` : 'รหัสเข้าใช้งานไม่ถูกต้อง ลิงก์นี้ถูกล็อกแล้ว'
  return 'เปิดลิงก์ไม่สำเร็จ กรุณาลองใหม่'
}
