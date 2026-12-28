import test from 'node:test'
import assert from 'node:assert/strict'
import { createLandDocsHandler, MAX_DATA_CHARS, safeLogMessage } from './land-docs.js'
import { fakeDb } from './land-docs.fakedb.mjs'
import { emptyKhaifakCase, emptyPerson } from '../src/lib/landDocs.js'
import { emptyMortgageCase } from '../src/lib/landDocsMortgage.js'

// ฐานข้อมูลจำลองอยู่ใน server/land-docs.fakedb.mjs (ใช้ร่วมกับการตรวจหน้าจอ) · ข้อมูลสมมติทั้งหมด (ชื่อ เลขบัตร ไม่ใช่ของจริง)

function call(handler, { method = 'GET', url = '/api/land-docs', body } = {}) {
  return new Promise((resolve) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v }, status(code) { this.code = code; return this }, json(data) { resolve({ status: this.code, data, headers: this.headers }) } }
    handler({ method, url, body }, res)
  })
}
const handlerFor = (db, authorized = true) => createLandDocsHandler({ authorized: () => authorized, database: () => db, now: () => new Date('2026-12-02T05:00:00Z') })
const post = (handler, body) => call(handler, { method: 'POST', body })

function makeId(first12) {
  let sum = 0
  for (let i = 0; i < 12; i += 1) sum += Number(first12[i]) * (13 - i)
  return `${first12}${(11 - (sum % 11)) % 10}`
}
const SELLER_ID = makeId('110000000001')
const INVESTOR_ID = makeId('310000000002')

function sampleData() {
  const c = emptyKhaifakCase()
  c.contract = { runningNo: '1', signDate: '2026-12-20', landOffice: 'สำนักงานที่ดินจังหวัดนนทบุรี', madeAt: '' }
  c.seller = { ...emptyPerson(), prefix: 'นาย', firstName: 'ผู้ขาย', lastName: 'สมมติ', idNo: SELLER_ID.replace(/^(\d)(\d{4})(\d{5})(\d{2})(\d)$/, '$1-$2-$3-$4-$5') }
  c.property.deeds = [{ deedNo: '99901', landNo: '11', surveyPage: '2222', mapSheet: '', rai: '1', ngan: '0', wa: '0', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี' }]
  return c
}

test('ต้องล็อกอิน · ไม่มีคำสั่งลบ · ไม่มีฐานข้อมูล · ตารางยังไม่ถูกสร้างตอบ 503 พร้อมบอกไฟล์ SQL', async () => {
  assert.equal((await call(handlerFor(fakeDb(), false))).status, 401)
  const del = await call(handlerFor(fakeDb()), { method: 'DELETE' })
  assert.equal(del.status, 405)
  assert.equal((await call(createLandDocsHandler({ authorized: () => true, database: () => null }))).status, 503)
  const missing = await call(handlerFor(fakeDb({ missing: true })))
  assert.equal(missing.status, 503)
  assert.equal(missing.data.missingTable, true)
  assert.match(missing.data.error, /supabase_land_docs\.sql/)
  assert.equal(missing.headers['Cache-Control'], 'no-store')
})

test('บันทึกแฟ้มใหม่: เซิร์ฟเวอร์ทำความสะอาดข้อมูลเอง ตั้งป้ายและวันทำสัญญา · รายการไม่ส่งข้อมูลเต็ม · เปิดแฟ้มได้ข้อมูลเต็ม', async () => {
  const db = fakeDb()
  const h = handlerFor(db)
  const raw = sampleData()
  raw.evil = '<script>'
  raw.seller.extra = 'ไม่ควรถูกเก็บ'
  raw.terms.extraClauses = Array.from({ length: 15 }, (_, i) => `ข้อ ${i + 1}`)
  const saved = await post(h, { action: 'save-case', data: raw, valuation_id: '42' })
  assert.equal(saved.status, 200)
  const row = saved.data.case
  assert.equal(row.version, 1)
  assert.equal(row.status, 'draft')
  assert.equal(row.kind, 'khaifak')
  assert.equal(row.sign_date, '2026-12-20')
  assert.equal(row.valuation_id, 42)
  assert.match(row.label, /^ขายฝาก · นายผู้ขาย สมมติ · เมืองตัวอย่าง นนทบุรี/)
  assert.equal(row.data.evil, undefined)
  assert.equal(row.data.seller.extra, undefined)
  assert.equal(row.data.seller.idNo, SELLER_ID, 'เลขบัตรเก็บเป็นตัวเลขล้วน')
  assert.equal(row.data.terms.extraClauses.length, 10)

  const list = await call(h)
  assert.equal(list.status, 200)
  assert.equal(list.data.cases.length, 1)
  assert.equal(list.data.cases[0].data, undefined, 'รายการแฟ้มไม่ส่งข้อมูลบุคคล')
  assert.deepEqual(list.data.people, [])

  const one = await call(h, { url: `/api/land-docs?id=${row.id}` })
  assert.equal(one.status, 200)
  assert.equal(one.data.case.data.seller.firstName, 'ผู้ขาย')
  assert.equal((await call(h, { url: '/api/land-docs?id=99' })).status, 404)
  assert.equal((await call(h, { url: '/api/land-docs?id=abc' })).status, 400)
})

test('แก้แฟ้มต้องส่ง version ที่ตรง: สองหน้าต่างแก้พร้อมกัน หน้าต่างที่สองถูกปฏิเสธและข้อมูลไม่ถูกเขียนทับ', async () => {
  const db = fakeDb()
  const h = handlerFor(db)
  const first = (await post(h, { action: 'save-case', data: sampleData() })).data.case
  const edited = sampleData()
  edited.terms.price = '1,000,000'
  const a = await post(h, { action: 'save-case', id: first.id, version: first.version, data: edited })
  assert.equal(a.status, 200)
  assert.equal(a.data.case.version, 2)

  const other = sampleData()
  other.terms.price = '9,999,999'
  const b = await post(h, { action: 'save-case', id: first.id, version: first.version, data: other })
  assert.equal(b.status, 409)
  assert.equal(b.data.conflict, true)
  assert.equal(b.data.current.version, 2)
  assert.equal(db.tables.land_doc_cases[0].data.terms.price, '1,000,000')

  const noVersion = await post(h, { action: 'save-case', id: first.id, data: other })
  assert.equal(noVersion.status, 409, 'ไม่ส่ง version = ไม่ยอมเขียนทับ')
  assert.equal((await post(h, { action: 'save-case', id: 77, version: 1, data: other })).status, 404)
  assert.equal((await post(h, { action: 'save-case', data: { ...other, kind: 'sell' } })).status, 400, 'ประเภทดีลที่ไม่รู้จัก')
  assert.equal((await post(h, { action: 'save-case' })).status, 400)
})

test('จดทะเบียนแล้ว = ล็อกข้อมูล ต้องเปลี่ยนสถานะกลับก่อนแก้ · สถานะแปลกถูกปฏิเสธ', async () => {
  const h = handlerFor(fakeDb())
  const row = (await post(h, { action: 'save-case', data: sampleData() })).data.case
  assert.equal((await post(h, { action: 'set-case-status', id: row.id, version: 1, status: 'done' })).status, 400)
  const registered = await post(h, { action: 'set-case-status', id: row.id, version: 1, status: 'registered' })
  assert.equal(registered.status, 200)
  assert.equal(registered.data.case.status, 'registered')
  assert.equal(registered.data.case.version, 2)

  const blocked = await post(h, { action: 'save-case', id: row.id, version: 2, data: sampleData() })
  assert.equal(blocked.status, 409)
  assert.equal(blocked.data.locked, true)

  const back = await post(h, { action: 'set-case-status', id: row.id, version: 2, status: 'draft' })
  assert.equal(back.data.case.version, 3)
  assert.equal((await post(h, { action: 'save-case', id: row.id, version: 3, data: sampleData() })).status, 200)
  assert.equal((await post(h, { action: 'set-case-status', id: row.id, version: 1, status: 'cancelled' })).status, 409)
})

test('เก็บแฟ้ม = ซ่อนจากรายการ ไม่ลบ · ดูในที่เก็บแล้วได้ เปิดอ่านได้ แก้ไม่ได้ · เรียกคืนได้', async () => {
  const db = fakeDb()
  const h = handlerFor(db)
  const row = (await post(h, { action: 'save-case', data: sampleData() })).data.case
  const archived = await post(h, { action: 'archive-case', id: row.id, archived: true })
  assert.equal(archived.data.case.archived_at, '2026-12-02T05:00:00.000Z')
  assert.equal(db.tables.land_doc_cases.length, 1, 'แถวยังอยู่')
  assert.equal((await call(h)).data.cases.length, 0)
  assert.equal((await call(h, { url: '/api/land-docs?archived=1' })).data.cases.length, 1)
  assert.equal((await call(h, { url: `/api/land-docs?id=${row.id}` })).status, 200)
  assert.equal((await post(h, { action: 'save-case', id: row.id, version: 1, data: sampleData() })).status, 409)

  const restored = await post(h, { action: 'archive-case', id: row.id, archived: false })
  assert.equal(restored.data.case.archived_at, null)
  assert.equal((await call(h)).data.cases.length, 1)
  assert.equal((await post(h, { action: 'archive-case', id: 5 })).status, 404)
})

test('ทะเบียนบุคคล: บทบาทต้องถูก ต้องมีชื่อ · เลขบัตรซ้ำในบทบาทเดียวกันถูกปฏิเสธ · แก้ด้วย version · เก็บแล้วไม่ขึ้นในตัวเลือก', async () => {
  const h = handlerFor(fakeDb())
  const investor = { ...emptyPerson(), prefix: 'นางสาว', firstName: 'นายทุน', lastName: 'สมมติ', idNo: INVESTOR_ID, bank: { name: 'ธนาคารตัวอย่าง', accountName: 'นางสาวนายทุน สมมติ', accountNo: '000-0-00000-0' }, hack: 1 }
  assert.equal((await post(h, { action: 'save-person', role: 'boss', data: investor })).status, 400)
  assert.equal((await post(h, { action: 'save-person', role: 'investor', data: { idNo: INVESTOR_ID } })).status, 400)

  const saved = await post(h, { action: 'save-person', role: 'investor', data: investor })
  assert.equal(saved.status, 200)
  const person = saved.data.person
  assert.equal(person.label, 'นางสาวนายทุน สมมติ')
  assert.equal(person.data.hack, undefined)
  assert.equal(person.data.bank.accountNo, '000-0-00000-0')

  const twin = await post(h, { action: 'save-person', role: 'investor', data: { ...investor, firstName: 'ชื่อใหม่' } })
  assert.equal(twin.status, 409)
  assert.deepEqual(twin.data.existing, { id: person.id, label: 'นางสาวนายทุน สมมติ' })
  // คนเดียวกันเป็นผู้รับมอบอำนาจได้อีกบทบาท · พยานไม่มีเลขบัตรก็บันทึกได้
  assert.equal((await post(h, { action: 'save-person', role: 'attorney', data: investor })).status, 200)
  assert.equal((await post(h, { action: 'save-person', role: 'witness', data: { prefix: 'นาย', firstName: 'พยาน', lastName: 'หนึ่ง' } })).status, 200)

  const updated = await post(h, { action: 'save-person', id: person.id, version: 1, role: 'investor', data: { ...investor, phone: '080-000-0000' } })
  assert.equal(updated.status, 200, 'แก้รายการเดิมของตัวเองไม่นับว่าซ้ำ')
  assert.equal(updated.data.person.version, 2)
  assert.equal((await post(h, { action: 'save-person', id: person.id, version: 1, role: 'investor', data: investor })).status, 409)

  await post(h, { action: 'archive-person', id: person.id })
  const list = (await call(h)).data.people
  assert.deepEqual(list.map((p) => p.role).sort(), ['attorney', 'witness'])
  assert.equal((await call(h, { url: '/api/land-docs?archived=1' })).data.people.length, 1)
})

test('ข้อมูลใหญ่ผิดปกติถูกปฏิเสธ · คำสั่งแปลกตอบ 400', async () => {
  const h = handlerFor(fakeDb())
  const huge = sampleData()
  huge.note = 'ก'.repeat(MAX_DATA_CHARS + 1)
  assert.equal((await post(h, { action: 'save-case', data: huge })).status, 413)
  assert.equal((await post(h, { action: 'drop-table' })).status, 400)
  assert.equal((await post(h, {})).status, 400)
})

test('ข้อผิดพลาดของฐานข้อมูลไม่ทำให้เลขบัตรหรือเบอร์หลุดลง log', async () => {
  const lines = []
  const original = console.error
  console.error = (...args) => { lines.push(args.join(' ')) }
  try {
    const failing = fakeDb({ failWith: { code: 'XX000', message: `Failing row contains (${SELLER_ID}, 080-000-0000, 000-0-00000-0)` } })
    const res = await post(handlerFor(failing), { action: 'save-case', data: sampleData() })
    assert.equal(res.status, 500)
    assert.doesNotMatch(JSON.stringify(res.data), /\d{6,}/)
  } finally {
    console.error = original
  }
  assert.equal(lines.length, 1)
  assert.doesNotMatch(lines[0], new RegExp(SELLER_ID))
  assert.doesNotMatch(lines[0], /080-000-0000|000-0-00000-0/)
  assert.equal(safeLogMessage({ message: 'id 1-1000-00000-01-3 ok' }), 'id … ok')
})

// ชุดจำนอง (เจ้าของขอ 28 ธ.ค. 2569) · ข้อมูลสมมติ
function mortgageData() {
  const c = emptyMortgageCase()
  c.contract = { signDate: '2026-12-20', landOffice: 'สำนักงานที่ดินจังหวัดนนทบุรี', madeAt: '' }
  c.borrower = { ...emptyPerson(), prefix: 'นาย', firstName: 'ผู้กู้', lastName: 'สมมติ', idNo: SELLER_ID }
  c.lender.type = 'company'
  c.lender.company.name = 'บริษัท ตัวอย่าง จำกัด'
  c.lender.company.regNo = makeId('010555000000')
  c.property.deeds = [{ deedNo: '99901', landNo: '11', surveyPage: '2222', mapSheet: '', rai: '1', ngan: '0', wa: '0', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี' }]
  c.terms.principal = '1,000,000'
  return c
}

test('แฟ้มจำนอง: บันทึกได้ คอลัมน์ kind = mortgage ป้ายขึ้นต้นด้วยจำนอง · ข้อมูลบริษัทถูกเก็บ · แฟ้มเดิมเปลี่ยนประเภทไม่ได้', async () => {
  const db = fakeDb()
  const h = handlerFor(db)
  const raw = mortgageData()
  raw.lender.company.extra = 'ไม่ควรถูกเก็บ'
  const saved = await post(h, { action: 'save-case', data: raw })
  assert.equal(saved.status, 200)
  const row = saved.data.case
  assert.equal(row.kind, 'mortgage')
  assert.equal(row.data.kind, 'mortgage')
  assert.match(row.label, /^จำนอง · นายผู้กู้ สมมติ · เมืองตัวอย่าง นนทบุรี/)
  assert.equal(row.data.lender.company.name, 'บริษัท ตัวอย่าง จำกัด')
  assert.equal(row.data.lender.company.extra, undefined)
  assert.equal(row.data.terms.principal, '1,000,000')
  assert.equal(row.data.seller, undefined, 'แฟ้มจำนองไม่มีช่องของชุดขายฝาก')

  const edited = await post(h, { action: 'save-case', id: row.id, version: 1, data: { ...row.data, note: 'แก้แล้ว' } })
  assert.equal(edited.status, 200)
  assert.equal(edited.data.case.version, 2)

  // ส่งข้อมูลขายฝากทับแฟ้มจำนอง = ข้อมูลผู้กู้/ผู้ให้กู้หายเงียบ ๆ จึงต้องปฏิเสธ
  const swap = await post(h, { action: 'save-case', id: row.id, version: 2, data: sampleData() })
  assert.equal(swap.status, 409)
  assert.match(swap.data.error, /แฟ้มจำนอง เปลี่ยนเป็นขายฝากไม่ได้/)
  assert.equal(db.tables.land_doc_cases[0].data.kind, 'mortgage')

  const khaifak = (await post(h, { action: 'save-case', data: sampleData() })).data.case
  const toMortgage = await post(h, { action: 'save-case', id: khaifak.id, version: 1, data: mortgageData() })
  assert.equal(toMortgage.status, 409)

  // แฟ้มเก่าที่ไม่มี kind ในข้อมูล = ขายฝาก (บันทึกต่อได้ตามเดิม)
  const legacy = sampleData()
  delete legacy.kind
  const old = await post(h, { action: 'save-case', data: legacy })
  assert.equal(old.status, 200)
  assert.equal(old.data.case.kind, 'khaifak')
  assert.equal(old.data.case.data.kind, 'khaifak')
})
