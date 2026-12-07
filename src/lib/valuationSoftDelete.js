// ซ่อนรายการประเมินแทนการลบ (ชุด 2 · 7 ธ.ค. 2569) — ตรรกะล้วนที่ src/lib/api.js และหน้าประวัติใช้ร่วมกัน (api.js ไม่มีเทสต์ จึงแยกมาไว้ที่นี่)
// กติกา: ห้ามลบข้อมูลลูกค้าออกจากฐานข้อมูลโดยตรง → "ลบ" = เขียน deleted_at + เหตุผล · เรียกคืน = ล้าง deleted_at แต่ต่อท้ายเหตุผลเดิมด้วยเวลาที่เรียกคืน (ไม่ลบประวัติ)
// · ซ่อนซ้ำหลังเรียกคืน = ต่อท้ายประวัติเดิม ไม่เขียนทับ (รีวิว 7 ธ.ค. 2569 ข้อ 6) · ส่วนที่ต่อใหม่ต้องอยู่ครบเสมอ ตัดหัวข้อความเดิมเมื่อเกินเพดาน (ข้อ 5/12)
// คอลัมน์มาจาก supabase_valuation_soft_delete.sql · ยังไม่รัน = ข้อผิดพลาดของ PostgREST จะเอ่ยชื่อคอลัมน์ ให้ตรวจด้วย isMissingColumnError

export const DELETED_NOTE_MAX = 300
const SEP = ' · '

// PostgREST บอกคอลัมน์ที่ไม่มีในข้อความ error (PGRST204 "Could not find the 'deleted_at' column" หรือ 42703 "column ... does not exist")
export function isMissingColumnError(error, column) {
  if (!error || !column) return false
  const text = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`
  return text.includes(column) && (/column|คอลัมน์/i.test(text) || error.code === 'PGRST204' || error.code === '42703')
}

// ต่อข้อความใหม่ท้ายหมายเหตุเดิมโดยให้ส่วนใหม่ (ตราเวลา/เหตุผลล่าสุด) อยู่ครบเสมอ — เกินเพดานให้ตัดหัวข้อความเดิมและใส่ "…" ไม่ตัดท้าย
export function appendNote(base = '', tail = '') {
  const head = String(base ?? '').trim()
  const add = String(tail ?? '').trim()
  if (!add) return head.slice(0, DELETED_NOTE_MAX)
  if (!head) return add.slice(0, DELETED_NOTE_MAX)
  const room = DELETED_NOTE_MAX - add.length - SEP.length
  if (room <= 1) return add.slice(0, DELETED_NOTE_MAX)
  const kept = head.length > room ? `${head.slice(0, room - 1)}…` : head
  return `${kept}${SEP}${add}`
}

// ค่าที่เขียนตอนซ่อน · note ตัดสั้นและไม่รับข้อมูลที่ไม่ใช่สตริง
// previousNote = หมายเหตุที่แถวมีอยู่ (ซ่อนครั้งก่อน + เวลาเรียกคืน) → ซ่อนอีกครั้งต่อท้าย ไม่ล้าง (เวลาที่ซ่อนอยู่ใน deleted_at แล้ว ไม่ต้องจดซ้ำ)
export function softDeletePatch(now = new Date(), note = '', previousNote = '') {
  const reason = String(note ?? '').trim()
  const prev = String(previousNote ?? '').trim()
  const deletedNote = prev ? appendNote(prev, reason ? `ซ่อนอีกครั้ง: ${reason}` : 'ซ่อนอีกครั้ง') : reason.slice(0, DELETED_NOTE_MAX)
  return { deleted_at: toIso(now), deleted_note: deletedNote }
}

// ค่าที่เขียนตอนเรียกคืน: deleted_at ว่าง · เหตุผลเดิมคงอยู่พร้อมบันทึกเวลาเรียกคืน (ห้ามล้างเป็นค่าว่าง — ประวัติการซ่อนต้องอยู่ และตราเวลาต้องไม่ถูกตัด)
export function restorePatch(previousNote = '', now = new Date()) {
  return { deleted_at: null, deleted_note: appendNote(previousNote, `เรียกคืน ${thaiStamp(now)}`) }
}

// แถวที่ซ่อนอยู่ (รูปจาก getValuations) · ใช้นับและกรองบนหน้าประวัติ
export const isHiddenRow = (row) => Boolean(row && row.deletedAt)
export const hiddenCount = (rows = []) => rows.filter(isHiddenRow).length
export const visibleRows = (rows = []) => rows.filter((row) => !isHiddenRow(row))

// วันที่ซ่อนตามเวลาเครื่อง (YYYY-MM-DD) — deleted_at เป็น UTC ตัด 10 ตัวแรกจะได้วันก่อนหน้าช่วง 00:00–06:59 ของไทย ขัดกับตราเวลาเรียกคืนที่ใช้เวลาเครื่อง
export function hiddenDateIso(deletedAt) {
  if (!deletedAt) return ''
  const d = deletedAt instanceof Date ? deletedAt : new Date(deletedAt)
  if (Number.isNaN(d.getTime())) return ''
  const two = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

function toIso(value) {
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}
// วันเวลา พ.ศ. แบบสั้นสำหรับต่อท้ายเหตุผล (เขตเวลาของเครื่องที่กด)
function thaiStamp(value) {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const two = (n) => String(n).padStart(2, '0')
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear() + 543} ${two(d.getHours())}:${two(d.getMinutes())}`
}
