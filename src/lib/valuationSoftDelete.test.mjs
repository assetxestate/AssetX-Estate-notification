import test from 'node:test'
import assert from 'node:assert/strict'
import { DELETED_NOTE_MAX, isMissingColumnError, softDeletePatch, restorePatch, appendNote, hiddenDateIso, isHiddenRow, hiddenCount, visibleRows } from './valuationSoftDelete.js'

// ข้อมูลสมมติทั้งหมด ไม่มีลูกค้าจริง
const at = new Date('2026-12-07T03:04:00Z')
const two = (n) => String(n).padStart(2, '0')
// ตราเวลาในเหตุผลใช้เวลาเครื่อง (พ.ศ.) จึงคำนวณจาก Date เดียวกัน
const stamp = `${two(at.getDate())}/${two(at.getMonth() + 1)}/${at.getFullYear() + 543} ${two(at.getHours())}:${two(at.getMinutes())}`

test('isMissingColumnError: จับทั้ง PGRST204 และ 42703 เมื่อข้อความเอ่ยชื่อคอลัมน์ · คอลัมน์อื่น/ไม่มี error ไม่จับ', () => {
  assert.equal(isMissingColumnError({ code: 'PGRST204', message: "Could not find the 'deleted_at' column of 'valuations' in the schema cache" }, 'deleted_'), true)
  assert.equal(isMissingColumnError({ code: '42703', message: 'column valuations.deleted_note does not exist' }, 'deleted_'), true)
  assert.equal(isMissingColumnError({ message: 'column "deleted_at" of relation "valuations" does not exist' }, 'deleted_at'), true)
  assert.equal(isMissingColumnError({ code: 'PGRST204', message: "Could not find the 'other' column" }, 'deleted_'), false)
  assert.equal(isMissingColumnError({ message: 'deleted_at must be unique' }, 'deleted_'), false) // เอ่ยชื่อแต่ไม่ใช่เรื่องคอลัมน์หาย
  assert.equal(isMissingColumnError(null, 'deleted_'), false)
  assert.equal(isMissingColumnError({ message: 'x' }, ''), false)
})

test('softDeletePatch: เขียน deleted_at เป็น ISO และเหตุผลตัดสั้น ไม่ลบแถว', () => {
  assert.deepEqual(softDeletePatch(at, '  บันทึกซ้ำ  '), { deleted_at: '2026-12-07T03:04:00.000Z', deleted_note: 'บันทึกซ้ำ' })
  assert.equal(softDeletePatch(at).deleted_note, '')
  assert.equal(softDeletePatch(at, null).deleted_note, '')
  assert.equal(softDeletePatch(at, 12345).deleted_note, '12345')
  assert.equal(softDeletePatch(at, 'ก'.repeat(400)).deleted_note.length, DELETED_NOTE_MAX)
  assert.equal(Object.keys(softDeletePatch(at)).length, 2) // ไม่มีช่องอื่นหลุดไปทับ
})

test('restorePatch: ล้าง deleted_at แต่ต่อท้ายเหตุผลเดิมด้วยเวลาที่เรียกคืน ไม่ล้างเป็นค่าว่าง', () => {
  const restored = restorePatch('บันทึกซ้ำ', at)
  assert.equal(restored.deleted_at, null)
  assert.equal(restored.deleted_note, `บันทึกซ้ำ · เรียกคืน ${stamp}`)
  assert.match(restored.deleted_note, /2569/) // ปี พ.ศ.
  assert.equal(restorePatch('', at).deleted_note, `เรียกคืน ${stamp}`)
  assert.equal(restorePatch(undefined, at).deleted_note, `เรียกคืน ${stamp}`)
  // เรียกคืนซ้ำหลายรอบ ความยาวไม่เกินเพดาน และตราเวลาเรียกคืนรอบล่าสุดต้องอยู่ครบทุกรอบ (รีวิว 7 ธ.ค. 2569: เดิมตัดท้าย ตราเวลาหาย)
  let note = 'ก'.repeat(290)
  for (let i = 0; i < 3; i += 1) {
    note = restorePatch(note, at).deleted_note
    assert.ok(note.length <= DELETED_NOTE_MAX)
    assert.ok(note.endsWith(` · เรียกคืน ${stamp}`), note.slice(-40))
  }
  // เหตุผลยาวเต็มเพดาน 300 ตัว → ตัดหัวเหตุผล ใส่ … แล้วตราเวลายังอยู่
  const full = restorePatch('ข'.repeat(DELETED_NOTE_MAX), at).deleted_note
  assert.equal(full.length, DELETED_NOTE_MAX)
  assert.ok(full.endsWith(`… · เรียกคืน ${stamp}`))
  assert.ok(full.startsWith('ขขข'))
})

test('ซ่อนซ้ำหลังเรียกคืน: ต่อท้ายประวัติเดิม ไม่เขียนทับ · ซ่อนครั้งแรกยังเป็นเหตุผลล้วน', () => {
  const first = softDeletePatch(at, 'บันทึกซ้ำ').deleted_note
  const restored = restorePatch(first, at).deleted_note
  const again = softDeletePatch(at, 'ลูกค้ายกเลิก', restored)
  assert.equal(again.deleted_note, `บันทึกซ้ำ · เรียกคืน ${stamp} · ซ่อนอีกครั้ง: ลูกค้ายกเลิก`)
  assert.equal(again.deleted_at, '2026-12-07T03:04:00.000Z')
  // เหตุผลว่างตอนซ่อนซ้ำ ประวัติเดิมยังอยู่
  assert.equal(softDeletePatch(at, '', restored).deleted_note, `บันทึกซ้ำ · เรียกคืน ${stamp} · ซ่อนอีกครั้ง`)
  assert.equal(softDeletePatch(at, '', '').deleted_note, '')
  assert.equal(Object.keys(again).length, 2)
})

test('appendNote: ส่วนใหม่อยู่ครบเสมอ ตัดหัวข้อความเดิมเมื่อเกินเพดาน · ไม่มีส่วนใหม่คืนของเดิม', () => {
  assert.equal(appendNote('ก', 'ข'), 'ก · ข')
  assert.equal(appendNote('', 'ข'), 'ข')
  assert.equal(appendNote('ก', ''), 'ก')
  const long = appendNote('ก'.repeat(400), 'ท้าย')
  assert.equal(long.length, DELETED_NOTE_MAX)
  assert.ok(long.endsWith('… · ท้าย'))
  assert.equal(appendNote('ก', 'ข'.repeat(400)).length, DELETED_NOTE_MAX)
})

test('hiddenDateIso: วันตามเวลาเครื่อง ไม่ใช่วัน UTC · ค่าว่าง/อ่านไม่ได้คืน ""', () => {
  const d = new Date('2026-12-07T18:10:00Z') // หลังเที่ยงคืนของไทย (01:10 วันที่ 8)
  const two = (n) => String(n).padStart(2, '0')
  const local = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
  assert.equal(hiddenDateIso(d.toISOString()), local)
  assert.equal(hiddenDateIso('2026-12-07T18:10:00+00:00'), local)
  assert.equal(hiddenDateIso(d), local)
  if (d.getTimezoneOffset() <= -420) assert.equal(local, '2026-12-08') // เครื่องเขตเวลาไทยต้องได้วันที่ 8 ไม่ใช่ 7
  assert.equal(hiddenDateIso(''), '')
  assert.equal(hiddenDateIso(null), '')
  assert.equal(hiddenDateIso('ไม่ใช่วันที่'), '')
})

test('นับและกรองแถวที่ซ่อน (รูปจาก getValuations: deletedAt)', () => {
  const rows = [{ _rowIndex: 1 }, { _rowIndex: 2, deletedAt: '2026-12-07T00:00:00Z', deletedNote: 'ซ้ำ' }, { _rowIndex: 3, deletedAt: '' }]
  assert.equal(isHiddenRow(rows[1]), true)
  assert.equal(isHiddenRow(rows[2]), false)
  assert.equal(isHiddenRow(null), false)
  assert.equal(hiddenCount(rows), 1)
  assert.deepEqual(visibleRows(rows).map((r) => r._rowIndex), [1, 3])
  assert.equal(hiddenCount(), 0)
})
