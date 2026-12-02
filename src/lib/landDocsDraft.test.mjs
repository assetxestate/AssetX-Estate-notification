import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyKhaifakCase, emptyPerson, normalizeKhaifakCase } from './landDocs.js'
import { personName } from './thaiDocText.js'
import {
  bangkokTodayIso, caseListRow, caseSnapshot, clearDraft, draftDecision, draftKey, maskId, messagesBySection,
  peopleOfRole, prefillFromLast, readDraft, setIn, stableStringify, witnessPersonData, writeDraft,
} from './landDocsDraft.js'

// ข้อมูลสมมติทั้งหมด
function memoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: (k) => { map.delete(k) },
    map,
  }
}

test('setIn แก้ค่าตามเส้นทางโดยไม่แก้ของเดิม รวมช่องในอาร์เรย์', () => {
  const c = emptyKhaifakCase()
  const next = setIn(c, ['property', 'deeds', 0, 'deedNo'], '99901')
  assert.equal(next.property.deeds[0].deedNo, '99901')
  assert.equal(c.property.deeds[0].deedNo, '')
  assert.notEqual(next.property, c.property)
  assert.equal(next.seller, c.seller, 'ส่วนที่ไม่แตะยังเป็นของเดิม')
  const witnesses = setIn(c, ['witnesses', 1], 'นายพยาน สอง')
  assert.deepEqual(witnesses.witnesses, ['', 'นายพยาน สอง'])
  assert.ok(Array.isArray(witnesses.witnesses))
  const amounts = setIn(c, ['poa', 'amounts', 'tambon:นนทบุรี|เมือง|บางกร่าง', 'price'], '100')
  assert.equal(amounts.poa.amounts['tambon:นนทบุรี|เมือง|บางกร่าง'].price, '100')
})

test('วันนี้ตามเวลาไทย: หลัง 17:00 UTC เป็นวันถัดไปแล้ว', () => {
  assert.equal(bangkokTodayIso(new Date('2026-12-01T16:59:00Z')), '2026-12-01')
  assert.equal(bangkokTodayIso(new Date('2026-12-01T17:00:00Z')), '2026-12-02')
})

test('รูปของแฟ้มไม่ขึ้นกับลำดับคีย์ (jsonb สลับลำดับได้) และไม่นับช่องว่างท้ายข้อความเป็นการแก้', () => {
  assert.equal(stableStringify({ b: 1, a: [1, { d: 2, c: 3 }] }), '{"a":[1,{"c":3,"d":2}],"b":1}')
  const c = emptyKhaifakCase()
  c.poa.amounts = { 'tambon:ข|ข|ข': { price: '1', redemption: '2' }, 'tambon:ก|ก|ก': { price: '3', redemption: '4' } }
  const reordered = JSON.parse(JSON.stringify(c))
  reordered.poa.amounts = { 'tambon:ก|ก|ก': { redemption: '4', price: '3' }, 'tambon:ข|ข|ข': { redemption: '2', price: '1' } }
  assert.equal(caseSnapshot(c), caseSnapshot(reordered))
  const typed = setIn(c, ['seller', 'firstName'], 'ผู้ขาย ')
  assert.equal(caseSnapshot(typed), caseSnapshot(setIn(c, ['seller', 'firstName'], 'ผู้ขาย')))
})

test('ร่างในเครื่อง: เขียน อ่าน ลบ · ข้อมูลเสียหรือที่เก็บใช้ไม่ได้ไม่ทำให้หน้าพัง', () => {
  const storage = memoryStorage()
  const c = setIn(emptyKhaifakCase(), ['seller', 'firstName'], 'ผู้ขาย')
  assert.equal(writeDraft(storage, 5, { data: c, baseVersion: 3 }, new Date('2026-12-02T03:00:00Z')), true)
  const draft = readDraft(storage, 5)
  assert.equal(draft.data.seller.firstName, 'ผู้ขาย')
  assert.equal(draft.baseVersion, 3)
  assert.equal(draft.savedAt, '2026-12-02T03:00:00.000Z')
  assert.equal(readDraft(storage, null), null, 'ร่างแฟ้มใหม่แยกช่องจากแฟ้มที่มีเลข')
  writeDraft(storage, null, { data: c })
  assert.ok(storage.map.has(draftKey(null)))
  assert.equal(readDraft(storage, null).baseVersion, null)
  clearDraft(storage, 5)
  assert.equal(readDraft(storage, 5), null)

  storage.setItem(draftKey(7), '{ไม่ใช่ json')
  assert.equal(readDraft(storage, 7), null)
  storage.setItem(draftKey(8), JSON.stringify({ data: 'x' }))
  assert.equal(readDraft(storage, 8), null)
  const broken = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('quota') }, removeItem() { throw new Error('blocked') } }
  assert.equal(readDraft(broken, 1), null)
  assert.equal(writeDraft(broken, 1, { data: c }), false)
  assert.doesNotThrow(() => clearDraft(broken, 1))
  assert.equal(writeDraft(null, 1, { data: c }), false)
})

test('ร่างเทียบกับแฟ้มในระบบ: ตรงกัน · ต่อได้ · มีรุ่นใหม่กว่าต้องให้เลือก', () => {
  const saved = normalizeKhaifakCase(setIn(emptyKhaifakCase(), ['seller', 'firstName'], 'ผู้ขาย'))
  const edited = setIn(saved, ['terms', 'price'], '500,000')
  const row = { id: 5, version: 3, data: saved }
  assert.equal(draftDecision(null, row), 'none')
  assert.equal(draftDecision({ data: saved, baseVersion: 1 }, row), 'same')
  assert.equal(draftDecision({ data: edited, baseVersion: 3 }, row), 'resume')
  assert.equal(draftDecision({ data: edited, baseVersion: 2 }, row), 'stale')
  assert.equal(draftDecision({ data: edited, baseVersion: null }, row), 'stale')
})

test('แฟ้มใหม่เติมเฉพาะคนของสำนักงานจากแฟ้มล่าสุด ไม่เติมคู่สัญญา โฉนด หรือเงิน', () => {
  const last = emptyKhaifakCase()
  last.seller = { ...emptyPerson(), prefix: 'นาย', firstName: 'ผู้ขาย', lastName: 'คนเก่า' }
  last.buyer = { ...emptyPerson(), prefix: 'นาง', firstName: 'นายทุน', lastName: 'คนเก่า' }
  last.buyerPersonId = 4
  last.property.deeds[0].deedNo = '12345'
  last.terms.price = '900,000'
  last.contract.landOffice = 'สำนักงานที่ดินเก่า'
  last.poa.attorney = { ...emptyPerson(), prefix: 'นาย', firstName: 'ผู้รับ', lastName: 'มอบอำนาจ' }
  last.poa.attorneyPersonId = 9
  last.poa.writtenAt = 'สำนักงานตัวอย่าง'
  last.poa.witnesses = ['นายพยาน หนึ่ง', '']
  last.witnesses = ['นายพยาน หนึ่ง', 'นางพยาน สอง']
  const { data, filled } = prefillFromLast(last)
  assert.equal(personName(data.poa.attorney), 'นายผู้รับ มอบอำนาจ')
  assert.equal(data.poa.attorneyPersonId, 9)
  assert.equal(data.poa.writtenAt, 'สำนักงานตัวอย่าง')
  assert.deepEqual(data.poa.witnesses, ['นายพยาน หนึ่ง', ''])
  assert.deepEqual(data.witnesses, ['นายพยาน หนึ่ง', 'นางพยาน สอง'])
  assert.equal(personName(data.seller), '')
  assert.equal(personName(data.buyer), '')
  assert.equal(data.buyerPersonId, null)
  assert.equal(data.property.deeds[0].deedNo, '')
  assert.equal(data.terms.price, '')
  assert.equal(data.contract.landOffice, '')
  assert.equal(filled.length, 4)
  assert.deepEqual(prefillFromLast(null).filled, [])
  const noPoa = prefillFromLast({ ...emptyKhaifakCase(), poa: { ...emptyKhaifakCase().poa, enabled: false } })
  assert.equal(noPoa.data.poa.enabled, false)
})

test('เลขบัตรแสดงแค่ 4 หลักท้าย · ข้อความด่านตรวจแยกหมวด · ชื่อพยานเข้าทะเบียนแล้วชื่อเต็มเหมือนเดิม · รายการไม่มีข้อมูลบุคคล', () => {
  assert.equal(maskId('1-1000-00000-01-3'), '•••• 0013')
  assert.equal(maskId('12'), '')
  const grouped = messagesBySection({
    errors: [{ section: 'seller', message: 'ก' }],
    warnings: [{ section: 'seller', message: 'ข' }, { section: 'terms', message: 'ค' }],
    notes: [{ section: 'poa', message: 'ง' }],
  })
  assert.deepEqual(grouped.seller, [{ level: 'error', message: 'ก' }, { level: 'warning', message: 'ข' }])
  assert.deepEqual(Object.keys(grouped).sort(), ['poa', 'seller', 'terms'])
  assert.deepEqual(messagesBySection(null), {})
  for (const name of ['นายพยาน หนึ่ง', 'นางสาวพยาน นามสกุล ยาว', 'พยานคำเดียว']) assert.equal(personName(witnessPersonData(name)), name)
  const people = [{ id: 1, role: 'witness', label: 'ข' }, { id: 2, role: 'investor', label: 'ก' }, { id: 3, role: 'witness', label: 'ก' }]
  assert.deepEqual(peopleOfRole(people, 'witness').map((p) => p.id), [3, 1])
  assert.deepEqual(caseListRow({ id: 1, label: 'x', data: { seller: {} } }), { id: 1, label: 'x' })
})
