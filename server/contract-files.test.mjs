import test from 'node:test'
import assert from 'node:assert/strict'
import { createContractFilesHandler } from './contract-files.js'
import { fakeDb } from './contract-files.fakedb.mjs'

// ฐานข้อมูลและที่เก็บไฟล์จำลองอยู่ใน server/contract-files.fakedb.mjs · รหัสลูกค้าและชื่อไฟล์สมมติทั้งหมด

const CID = 'CID1000000000001'
const NOW = Date.UTC(2026, 11, 10, 9, 30) // 10 ธ.ค. 2569 16:30 เวลาไทย
const PDF = 'application/pdf'

function call(handler, { method = 'GET', url = '/api/contract-files', body } = {}) {
  return new Promise((resolve) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v }, status(code) { this.code = code; return this }, json(data) { resolve({ status: this.code, data, headers: this.headers }) } }
    handler({ method, url, body, query: Object.fromEntries(new URL(url, 'http://x').searchParams) }, res)
  })
}
const make = (db = fakeDb(), over = {}) => createContractFilesHandler({ authorized: () => over.authorized ?? true, database: () => db, ensure: over.ensure || (async () => true), now: () => over.now ?? NOW, random: over.random || (() => 'ab12cd') })
const post = (handler, body) => call(handler, { method: 'POST', body })
const get = (handler, query) => call(handler, { url: `/api/contract-files?${new URLSearchParams(query)}` })

// อัปโหลดจำลอง: ขอลิงก์ → วางไฟล์ในที่เก็บจำลอง → ลงสารบัญ
async function uploadOne(handler, db, { fileName = 'โฉนดเลขที่ 12345.pdf', category = 'deed', bytes = 353000, type = PDF, title, docDate, note, storedBytes } = {}) {
  const ticket = await post(handler, { action: 'upload-url', customerId: CID, category, fileName, bytes, type })
  assert.equal(ticket.status, 200, JSON.stringify(ticket.data))
  db.putFile(ticket.data.path, storedBytes ?? bytes)
  return post(handler, { action: 'commit', customerId: CID, path: ticket.data.path, fileName, title, bytes, type, docDate, note })
}

test('ต้องล็อกอิน · รับเฉพาะ GET/POST · ไม่มีฐานข้อมูล · ตารางยังไม่ถูกสร้างตอบ 503 พร้อมบอกไฟล์ SQL', async () => {
  assert.equal((await get(make(fakeDb(), { authorized: false }), { customer: CID })).status, 401)
  assert.equal((await call(make(), { method: 'DELETE' })).status, 405)
  assert.equal((await get(createContractFilesHandler({ authorized: () => true, database: () => null }), { customer: CID })).status, 503)
  const missing = await get(make(fakeDb({ missing: true })), { customer: CID })
  assert.equal(missing.status, 503)
  assert.equal(missing.data.missingTable, true)
  assert.match(missing.data.error, /supabase_customer_documents\.sql/)
  assert.equal(missing.headers['Cache-Control'], 'no-store')
})

test('สถานะ: ที่เก็บพร้อมไหม และตารางมีไหม', async () => {
  assert.deepEqual((await get(make(), { status: '1' })).data, { ready: true, table: true })
  assert.deepEqual((await get(make(fakeDb({ missing: true })), { status: '1' })).data, { ready: true, table: false })
  assert.deepEqual((await get(make(fakeDb(), { ensure: async () => false }), { status: '1' })).data, { ready: false, table: true })
})

test('ขอลิงก์อัปโหลด: ตรวจรหัสลูกค้า หมวด ชนิด ขนาด และลูกค้าต้องมีจริง · ตำแหน่งไฟล์มีหมวดและเวลา', async () => {
  const db = fakeDb()
  const h = make(db)
  const ok = await post(h, { action: 'upload-url', customerId: CID, category: 'deed', fileName: 'โฉนดเลขที่ 12345.pdf', bytes: 353000, type: PDF })
  assert.equal(ok.status, 200)
  assert.deepEqual(ok.data, { bucket: 'contract-files', path: `customers/${CID}/deed/${NOW}-ab12cd.pdf`, token: `tok-customers/${CID}/deed/${NOW}-ab12cd.pdf` })
  assert.deepEqual(db.calls.find((c) => c[0] === 'upload-url'), ['upload-url', 'contract-files', ok.data.path])
  assert.equal((await post(h, { action: 'upload-url', customerId: 'CID ไม่ถูก', category: 'deed', fileName: 'a.pdf', bytes: 10, type: PDF })).status, 400)
  assert.equal((await post(h, { action: 'upload-url', customerId: CID, category: 'หมวดแปลก', fileName: 'a.pdf', bytes: 10, type: PDF })).status, 400)
  assert.equal((await post(h, { action: 'upload-url', customerId: CID, category: 'deed', fileName: 'a.docx', bytes: 10, type: 'application/msword' })).status, 400)
  assert.equal((await post(h, { action: 'upload-url', customerId: CID, category: 'deed', fileName: 'a.pdf', bytes: 51 * 1024 * 1024, type: PDF })).status, 400)
  const unknown = await post(h, { action: 'upload-url', customerId: 'CID9999999999999', category: 'deed', fileName: 'a.pdf', bytes: 10, type: PDF })
  assert.equal(unknown.status, 404)
  assert.equal(db.calls.filter((c) => c[0] === 'upload-url').length, 1, 'คำขอที่ไม่ผ่านไม่ได้ขอลิงก์อัปโหลด')
  const notReady = await post(make(fakeDb(), { ensure: async () => false }), { action: 'upload-url', customerId: CID, category: 'deed', fileName: 'a.pdf', bytes: 10, type: PDF })
  assert.equal(notReady.status, 503)
})

test('ลงสารบัญ: ไฟล์ต้องถึงที่เก็บและขนาดตรง · หมวดเอาจากตำแหน่งไฟล์ · ชื่อที่แสดงตั้งต้นจากชื่อไฟล์ · ลงซ้ำไม่ได้', async () => {
  const db = fakeDb()
  const h = make(db)
  const path = `customers/${CID}/deed/${NOW}-ab12cd.pdf`
  const notStored = await post(h, { action: 'commit', customerId: CID, path, fileName: 'โฉนดเลขที่ 12345.pdf', bytes: 353000, type: PDF })
  assert.equal(notStored.status, 404)
  db.putFile(path, 353001)
  const mismatch = await post(h, { action: 'commit', customerId: CID, path, fileName: 'โฉนดเลขที่ 12345.pdf', bytes: 353000, type: PDF })
  assert.equal(mismatch.status, 409)
  assert.equal(db.tables.customer_documents.length, 0, 'ขนาดไม่ตรง = ไม่ลงสารบัญ')
  db.putFile(path, 353000)
  assert.equal((await post(h, { action: 'commit', customerId: CID, path, fileName: 'โฉนดเลขที่ 12345.jpg', bytes: 353000, type: 'image/jpeg' })).status, 400, 'ชนิดต้องตรงกับนามสกุลในตำแหน่ง')
  assert.equal((await post(h, { action: 'commit', customerId: 'CID1000000000002', path, fileName: 'a.pdf', bytes: 353000, type: PDF })).status, 400, 'ตำแหน่งไฟล์ต้องเป็นของลูกค้าที่ส่งมา')
  assert.equal((await post(h, { action: 'commit', customerId: CID, path, fileName: 'a.pdf', bytes: 353000, type: PDF, docDate: '2569-12-10' })).status, 400, 'วันที่ต้องเป็น ISO ค.ศ.')
  const ok = await post(h, { action: 'commit', customerId: CID, path, fileName: 'โฉนดเลขที่ 12345.pdf', bytes: 353000, type: PDF, docDate: '2026-12-01', note: ' สำเนาหน้าแรก\nและหลัง ' })
  assert.equal(ok.status, 200, JSON.stringify(ok.data))
  const doc = ok.data.document
  assert.equal(doc.category, 'deed')
  assert.equal(doc.title, 'โฉนดเลขที่ 12345')
  assert.equal(doc.file_name, 'โฉนดเลขที่ 12345.pdf')
  assert.equal(doc.storage_path, path)
  assert.equal(doc.size_bytes, 353000)
  assert.equal(doc.doc_date, '2026-12-01')
  assert.equal(doc.note, 'สำเนาหน้าแรก และหลัง')
  assert.equal(doc.version, 1)
  assert.equal(doc.hidden_at, null)
  assert.equal((await post(h, { action: 'commit', customerId: CID, path, fileName: 'โฉนดเลขที่ 12345.pdf', bytes: 353000, type: PDF })).status, 409, 'ไฟล์เดิมลงสารบัญซ้ำไม่ได้')
  const titled = await uploadOne(make(db, { random: () => 'ff00aa' }), db, { fileName: 'scan001.pdf', category: 'fee-receipt', title: '  ใบเสร็จค่าธรรมเนียม  ' })
  assert.equal(titled.data.document.title, 'ใบเสร็จค่าธรรมเนียม')
  assert.equal(titled.data.document.category, 'fee-receipt')
})

test('รายการ: เฉพาะที่ยังใช้ ไม่มีลิงก์ · ลิงก์เปิดไฟล์ขอทีละฉบับและต้องเป็นของลูกค้ารายนั้น', async () => {
  const db = fakeDb()
  const h = make(db)
  await uploadOne(h, db)
  await uploadOne(make(db, { random: () => 'cc11dd' }), db, { fileName: 'สัญญาขายฝากที่ดิน ณ กรมที่ดิน.pdf', category: 'contract-registered', bytes: 3006000 })
  const list = await get(h, { customer: CID })
  assert.equal(list.status, 200)
  assert.equal(list.data.documents.length, 2)
  assert.equal(list.data.ready, true)
  assert.equal(list.data.documents[0].url, undefined, 'รายการไม่ส่งลิงก์')
  assert.deepEqual((await get(h, { customer: 'CID1000000000002' })).data.documents, [])
  assert.equal((await get(h, { customer: 'ไม่ถูก' })).status, 400)
  const docId = list.data.documents[0].id
  const view = await get(h, { customer: CID, doc: String(docId) })
  assert.equal(view.status, 200)
  assert.match(view.data.url, /^https:\/\/files\.test\/contract-files\/customers\//)
  assert.equal(view.data.document.id, docId)
  assert.deepEqual(db.calls.find((c) => c[0] === 'sign')?.[3], 300, 'ลิงก์ชั่วคราว 5 นาที')
  assert.equal((await get(h, { customer: 'CID1000000000002', doc: String(docId) })).status, 404, 'เปิดเอกสารของลูกค้าอื่นด้วยรหัสคนละคนไม่ได้')
  assert.equal((await get(h, { customer: CID, doc: '999' })).status, 404)
})

test('แก้รายการ: เทียบ version · แก้ชื่อ หมวด วันที่ หมายเหตุ · หมวดผิดถูกปฏิเสธ', async () => {
  const db = fakeDb()
  const h = make(db)
  const doc = (await uploadOne(h, db)).data.document
  const stale = await post(h, { action: 'update', id: doc.id, version: 5, title: 'x' })
  assert.equal(stale.status, 409)
  assert.equal(stale.data.conflict, true)
  assert.equal(stale.data.current.version, 1)
  assert.equal((await post(h, { action: 'update', id: doc.id, version: 1, category: 'แปลก' })).status, 400)
  assert.equal((await post(h, { action: 'update', id: doc.id, version: 1 })).status, 400, 'ไม่มีอะไรให้แก้')
  const ok = await post(h, { action: 'update', id: doc.id, version: 1, title: 'โฉนด หน้า 1-2', category: 'other', docDate: '2026-11-30', note: 'สำเนา' })
  assert.equal(ok.status, 200)
  assert.equal(ok.data.document.version, 2)
  assert.equal(ok.data.document.title, 'โฉนด หน้า 1-2')
  assert.equal(ok.data.document.category, 'other')
  assert.equal(ok.data.document.doc_date, '2026-11-30')
  assert.equal(ok.data.document.note, 'สำเนา')
  const cleared = await post(h, { action: 'update', id: doc.id, version: 2, title: '   ', docDate: '' })
  assert.equal(cleared.data.document.title, 'โฉนด หน้า 1-2', 'ชื่อว่างไม่ทับชื่อเดิม')
  assert.equal(cleared.data.document.doc_date, null)
  assert.equal((await post(h, { action: 'update', id: 404, version: 1, title: 'x' })).status, 404)
})

test('ซ่อนแทนลบ: ไฟล์และแถวยังอยู่ · เหตุผลต่อท้ายพร้อมวันที่ · เรียกคืนได้ · ซ่อนซ้ำไม่ได้', async () => {
  const db = fakeDb()
  const h = make(db)
  const doc = (await uploadOne(h, db)).data.document
  const hidden = await post(h, { action: 'hide', id: doc.id, version: 1, hidden: true, note: 'อัปโหลดผิดแปลง' })
  assert.equal(hidden.status, 200)
  assert.equal(hidden.data.document.hidden_at, new Date(NOW).toISOString())
  assert.equal(hidden.data.document.hidden_note, 'อัปโหลดผิดแปลง · ซ่อนเมื่อ 10 ธ.ค. 2569')
  assert.equal(hidden.data.document.version, 2)
  assert.equal(db.files.size, 1, 'ไฟล์ในที่เก็บไม่ถูกลบ')
  assert.deepEqual((await get(h, { customer: CID })).data.documents, [])
  assert.equal((await get(h, { customer: CID, hidden: '1' })).data.documents[0].id, doc.id)
  assert.equal((await post(h, { action: 'hide', id: doc.id, version: 2, hidden: true })).status, 400)
  assert.equal((await post(h, { action: 'hide', id: doc.id, version: 1, hidden: true })).status, 409)
  const back = await post(make(db, { now: NOW + 24 * 60 * 60 * 1000 }), { action: 'hide', id: doc.id, version: 2, hidden: false })
  assert.equal(back.status, 200)
  assert.equal(back.data.document.hidden_at, null)
  assert.equal(back.data.document.hidden_note, 'อัปโหลดผิดแปลง · ซ่อนเมื่อ 10 ธ.ค. 2569 | เรียกคืนเมื่อ 11 ธ.ค. 2569')
  assert.equal(back.data.document.version, 3)
  assert.equal((await post(h, { action: 'hide', id: doc.id, version: 3, hidden: false })).status, 400, 'ไม่ได้ซ่อนอยู่ เรียกคืนไม่ได้')
  assert.equal((await post(h, { action: 'hide', id: doc.id, version: 3, hidden: 'yes' })).status, 400)
  const noHide = await post(make(db, { now: NOW }), { action: 'hide', id: doc.id, version: 3, hidden: true })
  assert.equal(noHide.data.document.hidden_note.endsWith(' | ซ่อนรายการ · ซ่อนเมื่อ 10 ธ.ค. 2569'), true, 'ไม่ใส่เหตุผล = ข้อความตั้งต้น')
  assert.equal((await post(h, { action: 'ลบ', id: doc.id })).status, 400)
})

test('ลบไฟล์ถาวร (เจ้าของสั่ง 15 ธ.ค. 2569): ไฟล์หายจากที่เก็บ แถวยังอยู่พร้อม purged_at และเหตุผล · เปิด/เรียกคืน/แก้/ลบซ้ำไม่ได้ · version ต้องตรง', async () => {
  const db = fakeDb()
  const h = make(db)
  const a = (await uploadOne(h, db)).data.document
  const b = (await uploadOne(make(db, { random: () => 'cc11dd' }), db, { fileName: 'สำเนาบัตรประชาชน.pdf', category: 'identity', bytes: 120000 })).data.document
  assert.equal(a.purged_at, null)
  assert.equal((await post(h, { action: 'purge', id: a.id, version: 9 })).status, 409)
  assert.equal((await post(h, { action: 'purge', id: 404, version: 1 })).status, 404)
  assert.equal(db.files.size, 2, 'version ไม่ตรง = ไม่แตะไฟล์')
  const purged = await post(h, { action: 'purge', id: a.id, version: 1, note: 'อัปโหลดซ้ำ' })
  assert.equal(purged.status, 200, JSON.stringify(purged.data))
  const doc = purged.data.document
  assert.equal(doc.purged_at, new Date(NOW).toISOString())
  assert.equal(doc.hidden_at, new Date(NOW).toISOString(), 'ลบไฟล์แล้วถือว่าออกจากรายการด้วย')
  assert.equal(doc.hidden_note, 'อัปโหลดซ้ำ · ลบไฟล์ถาวรเมื่อ 10 ธ.ค. 2569')
  assert.equal(doc.version, 2)
  assert.equal(db.files.has(a.storage_path), false, 'ไฟล์หายจากที่เก็บ')
  assert.equal(db.files.has(b.storage_path), true, 'ไฟล์อื่นไม่ถูกแตะ')
  assert.deepEqual(db.calls.filter((c) => c[0] === 'remove').map((c) => c[2]), [[a.storage_path]])
  assert.equal(db.tables.customer_documents.length, 2, 'แถวไม่ถูกลบ')
  assert.deepEqual((await get(h, { customer: CID })).data.documents.map((d) => d.id), [b.id])
  const hiddenList = (await get(h, { customer: CID, hidden: '1' })).data.documents
  assert.equal(hiddenList.length, 1)
  assert.equal(hiddenList[0].id, a.id)
  assert.equal(hiddenList[0].purged_at, doc.purged_at)
  const open = await get(h, { customer: CID, doc: String(a.id) })
  assert.equal(open.status, 410)
  assert.equal(open.data.purged, true)
  assert.equal(db.calls.some((c) => c[0] === 'sign' && c[2] === a.storage_path), false, 'ไม่ขอลิงก์ของไฟล์ที่ลบแล้ว')
  assert.equal((await post(h, { action: 'hide', id: a.id, version: 2, hidden: false })).status, 400, 'เรียกคืนไม่ได้')
  assert.equal((await post(h, { action: 'hide', id: a.id, version: 2, hidden: true })).status, 400, 'ซ่อนซ้ำไม่ได้')
  assert.equal((await post(h, { action: 'update', id: a.id, version: 2, title: 'x' })).status, 400, 'แก้ไม่ได้')
  assert.equal((await post(h, { action: 'purge', id: a.id, version: 2 })).status, 400, 'ลบซ้ำไม่ได้')
  assert.equal(db.calls.filter((c) => c[0] === 'remove').length, 1, 'คำขอที่ถูกปฏิเสธไม่สั่งลบที่เก็บ')
  // รายการที่ลบออก (ซ่อน) ไว้ก่อนก็ลบไฟล์ถาวรได้: hidden_at เดิมคงไว้ เหตุผลต่อท้ายของเดิม
  const hid = await post(h, { action: 'hide', id: b.id, version: 1, hidden: true, note: 'อัปโหลดผิดสัญญา' })
  const purgedB = await post(make(db, { now: NOW + 24 * 60 * 60 * 1000 }), { action: 'purge', id: b.id, version: 2 })
  assert.equal(purgedB.status, 200, JSON.stringify(purgedB.data))
  assert.equal(purgedB.data.document.hidden_at, hid.data.document.hidden_at)
  assert.equal(purgedB.data.document.hidden_note, 'อัปโหลดผิดสัญญา · ซ่อนเมื่อ 10 ธ.ค. 2569 | ลบไฟล์ถาวร · ลบไฟล์ถาวรเมื่อ 11 ธ.ค. 2569')
  assert.equal(purgedB.data.document.version, 3)
  assert.equal(db.files.size, 0)
})

test('ลบไฟล์ถาวร: ยังไม่รัน SQL เพิ่มคอลัมน์ = 503 บอกไฟล์และไม่แตะไฟล์ · ที่เก็บลบไม่สำเร็จ = 502 และแถวไม่ถูกจดว่าลบ · ไม่พร้อม = 503', async () => {
  const db = fakeDb({ purgeColumn: false })
  const h = make(db)
  const doc = (await uploadOne(h, db)).data.document
  assert.equal(doc.purged_at, null, 'documentRecord ให้ null เมื่อตารางยังไม่มีคอลัมน์')
  const missing = await post(h, { action: 'purge', id: doc.id, version: 1, note: 'ลอง' })
  assert.equal(missing.status, 503)
  assert.equal(missing.data.missingColumn, true)
  assert.match(missing.data.error, /supabase_customer_documents_purge\.sql/)
  assert.equal(db.files.size, 1, 'ไม่มีคอลัมน์ = ไม่ลบไฟล์')
  assert.equal(db.tables.customer_documents[0].version, 1)
  assert.equal(db.calls.some((c) => c[0] === 'remove'), false)
  db.setPurgeColumn(true)
  db.setRemoveError('storage down')
  const failed = await post(h, { action: 'purge', id: doc.id, version: 1 })
  assert.equal(failed.status, 502)
  assert.equal(db.files.size, 1)
  assert.equal(db.tables.customer_documents[0].purged_at ?? null, null, 'ลบไม่สำเร็จ = ไม่จดว่าลบ')
  assert.equal(db.tables.customer_documents[0].hidden_at, null)
  assert.equal(db.tables.customer_documents[0].version, 1)
  db.setRemoveError('')
  assert.equal((await post(make(db, { ensure: async () => false }), { action: 'purge', id: doc.id, version: 1 })).status, 503)
  assert.equal(db.files.size, 1)
  const ok = await post(h, { action: 'purge', id: doc.id, version: 1 })
  assert.equal(ok.status, 200)
  assert.equal(db.files.size, 0)
})
