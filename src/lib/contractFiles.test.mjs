import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DOC_CATEGORIES, DOC_CATEGORY_IDS, DOC_MAX_BYTES, appendNote, categoryLabel, checkDocumentFile, cleanFileName, cleanTitle,
  documentPathFor, documentRecord, expectedCategories, findDuplicateDocs, formatBytes, groupDocuments, guessCategory, isCustomerId, isDocumentPath,
  isIsoDate, missingCategories, parseDocumentPath, sortDocuments, thaiDate,
} from './contractFiles.js'

// ชื่อไฟล์ในเทสต์เป็นชื่อทั่วไปตามแบบที่เจ้าของตั้ง (ไม่มีเลขโฉนดจริง ไม่มีชื่อลูกค้า)

test('หมวดเอกสาร: ไม่ซ้ำ มีป้ายทุกหมวด และหมวดที่คาดหวังของสัญญาเป็นหมวดที่มีจริง', () => {
  assert.equal(new Set(DOC_CATEGORY_IDS).size, DOC_CATEGORIES.length)
  for (const item of DOC_CATEGORIES) assert.ok(item.label, item.id)
  for (const id of expectedCategories('ขายฝาก')) assert.ok(DOC_CATEGORY_IDS.includes(id))
  assert.deepEqual(expectedCategories('จำนอง'), expectedCategories('ขายฝาก'))
  assert.deepEqual(expectedCategories(''), [])
  assert.equal(categoryLabel('deed'), 'โฉนด/เอกสารสิทธิ์')
  assert.equal(categoryLabel('ไม่มีหมวดนี้'), 'อื่น ๆ')
})

test('เดาหมวดจากชื่อไฟล์ตามชุดตัวอย่างของเจ้าของ และลำดับที่ต้องจับให้ถูก', () => {
  assert.equal(guessCategory('สัญญาขายฝากที่ดิน ณ กรมที่ดิน.pdf'), 'contract-registered')
  assert.equal(guessCategory('สัญญาขายฝากที่ดิน.pdf'), 'contract-company')
  assert.equal(guessCategory('โฉนดเลขที่ 12345.pdf'), 'deed')
  assert.equal(guessCategory('ใบเสร็จรับเงินค่าบริการ ณ กรมที่ดิน.pdf'), 'fee-receipt')
  assert.equal(guessCategory('หนังสือแจ้งกำหนดไถ่.pdf'), 'notice', 'คำว่า ไถ่ ในหนังสือแจ้งต้องไม่กลายเป็นไถ่ถอน')
  assert.equal(guessCategory('หลักฐานไถ่ถอน.pdf'), 'redemption')
  assert.equal(guessCategory('ท.ด.21 คำขอจดทะเบียน.pdf'), 'td21')
  assert.equal(guessCategory('หนังสือมอบอำนาจ.jpg'), 'power-of-attorney')
  assert.equal(guessCategory('สำเนาบัตรประชาชน.png'), 'identity')
  assert.equal(guessCategory('สลิปโอนเงินต้น.jpg'), 'transfer')
  assert.equal(guessCategory('IMG_0001.jpg'), 'other')
  assert.equal(guessCategory(''), 'other')
})

test('ตรวจไฟล์ก่อนอัปโหลด: ชนิด ขนาด ชื่อ', () => {
  assert.deepEqual(checkDocumentFile({ name: 'a.pdf', type: 'application/pdf', size: 3_000_000 }), { ok: true, problems: [] })
  assert.ok(checkDocumentFile({ name: 'a.pdf', type: 'APPLICATION/PDF', size: 10 }).ok, 'ชนิดไม่สนตัวพิมพ์')
  assert.deepEqual(checkDocumentFile({ name: 'a.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 10 }).problems, ['รองรับเฉพาะ PDF JPG หรือ PNG'])
  assert.deepEqual(checkDocumentFile({ name: 'a.pdf', type: 'application/pdf', size: DOC_MAX_BYTES + 1 }).problems, ['ไฟล์ใหญ่เกิน 50 MB'])
  assert.deepEqual(checkDocumentFile({ name: 'a.pdf', type: 'application/pdf', size: 0 }).problems, ['ไฟล์ว่างหรืออ่านขนาดไม่ได้'])
  assert.deepEqual(checkDocumentFile({ name: '   ', type: 'image/png', size: 5 }).problems, ['ไม่มีชื่อไฟล์'])
})

test('ตำแหน่งไฟล์: มีรหัสลูกค้า หมวด เวลา และเลขสุ่ม · อ่านกลับได้ · ปฏิเสธรูปแบบอื่น', () => {
  const path = documentPathFor('CID1774859320575', 'deed', 'application/pdf', 1796000000000, 'ab12cd')
  assert.equal(path, 'customers/CID1774859320575/deed/1796000000000-ab12cd.pdf')
  assert.ok(isDocumentPath(path))
  assert.deepEqual(parseDocumentPath(path), { customerId: 'CID1774859320575', category: 'deed', extension: 'pdf', uploadedAtMs: 1796000000000, folder: 'customers/CID1774859320575/deed', name: '1796000000000-ab12cd.pdf' })
  assert.equal(documentPathFor('CID1774859320575', 'deed', 'application/pdf', 1796000000000, 'AB12CD'), path, 'เลขสุ่มถูกแปลงเป็นตัวเล็ก')
  assert.equal(documentPathFor('../x', 'deed', 'application/pdf', 1796000000000, 'ab12cd'), '')
  assert.equal(documentPathFor('CID1', 'ไม่มีหมวด', 'application/pdf', 1796000000000, 'ab12cd'), '')
  assert.equal(documentPathFor('CID1', 'deed', 'video/mp4', 1796000000000, 'ab12cd'), '')
  assert.equal(documentPathFor('CID1', 'deed', 'image/jpeg', 1796000000000, 'ab1'), '')
  assert.equal(isDocumentPath('customers/CID1/nope/1796000000000-ab12cd.pdf'), false, 'หมวดต้องมีจริง')
  assert.equal(isDocumentPath('clips/c32-1795500000000.mp4'), false)
  assert.equal(isDocumentPath('customers/CID1/deed/1796000000000-ab12cd.exe'), false)
  assert.equal(parseDocumentPath('x'), null)
  assert.ok(isCustomerId('CID1774859320575'))
  assert.equal(isCustomerId('CID 1'), false)
  assert.equal(isCustomerId(''), false)
})

test('ชื่อที่แสดงและชื่อไฟล์: ตัดนามสกุล ตัวควบคุม และเครื่องหมายคั่นพาธ', () => {
  assert.equal(cleanTitle('สัญญาขายฝากที่ดิน ณ กรมที่ดิน.pdf'), 'สัญญาขายฝากที่ดิน ณ กรมที่ดิน')
  assert.equal(cleanTitle('scan_001_deed.JPG'), 'scan 001 deed')
  assert.equal(cleanTitle('a\nb\tc.png'), 'a b c')
  assert.equal(cleanTitle('x'.repeat(200)).length, 120)
  assert.equal(cleanFileName('../../etc/passwd.pdf'), '.._.._etc_passwd.pdf')
  assert.equal(cleanFileName(''), '')
})

test('หมายเหตุต่อท้าย: ไม่ล้างของเดิม ส่วนใหม่อยู่ครบเสมอ', () => {
  assert.equal(appendNote('', 'ซ่อนรายการ · ซ่อนเมื่อ 10 ธ.ค. 2569'), 'ซ่อนรายการ · ซ่อนเมื่อ 10 ธ.ค. 2569')
  assert.equal(appendNote('อัปโหลดซ้ำ', 'เรียกคืนเมื่อ 11 ธ.ค. 2569'), 'อัปโหลดซ้ำ | เรียกคืนเมื่อ 11 ธ.ค. 2569')
  const long = appendNote('ก'.repeat(600), 'ใหม่')
  assert.ok(long.length <= 500)
  assert.ok(long.endsWith(' | ใหม่'))
  assert.equal(appendNote('เดิม', ''), 'เดิม')
})

test('วันที่ไทยแบบสั้น พ.ศ. ตามเวลาไทย ไม่พึ่ง locale', () => {
  assert.equal(thaiDate('2026-12-10'), '10 ธ.ค. 2569')
  assert.equal(thaiDate('2026-12-10T16:59:00Z'), '10 ธ.ค. 2569')
  assert.equal(thaiDate('2026-12-10T17:00:00Z'), '11 ธ.ค. 2569', 'หลังเที่ยงคืนเวลาไทยเป็นวันถัดไป')
  assert.equal(thaiDate(Date.UTC(2026, 0, 1)), '1 ม.ค. 2569')
  assert.equal(thaiDate(''), '')
  assert.equal(thaiDate('ไม่ใช่วันที่'), '')
  assert.ok(isIsoDate('2026-02-28'))
  assert.equal(isIsoDate('2026-02-30'), false)
  assert.equal(isIsoDate('10/12/2569'), false)
})

test('เรียงและจัดกลุ่ม: ตามลำดับหมวด → วันที่เอกสารใหม่ก่อน (ไม่มีวันที่อยู่ท้าย) → เวลาอัปโหลด', () => {
  const docs = [
    { id: 1, category: 'other', created_at: '2026-12-10T01:00:00Z' },
    { id: 2, category: 'deed', doc_date: null, created_at: '2026-12-10T02:00:00Z' },
    { id: 3, category: 'deed', doc_date: '2026-11-01', created_at: '2026-12-10T03:00:00Z' },
    { id: 4, category: 'deed', doc_date: '2026-12-01', created_at: '2026-12-10T01:00:00Z' },
    { id: 5, category: 'contract-registered', doc_date: null, created_at: '2026-12-09T00:00:00Z' },
    { id: 6, category: 'contract-registered', doc_date: null, created_at: '2026-12-10T00:00:00Z' },
  ]
  assert.deepEqual(sortDocuments(docs).map((d) => d.id), [6, 5, 4, 3, 2, 1])
  const groups = groupDocuments(docs)
  assert.deepEqual(groups.map((g) => [g.category, g.items.length]), [['contract-registered', 2], ['deed', 3], ['other', 1]])
  assert.equal(groups[1].label, 'โฉนด/เอกสารสิทธิ์')
  assert.deepEqual(sortDocuments(null), [])
})

test('เช็กลิสต์: เอกสารที่ยังไม่มี ไม่นับรายการที่ซ่อนไว้', () => {
  const docs = [{ category: 'deed' }, { category: 'fee-receipt', hidden_at: '2026-12-10T00:00:00Z' }]
  assert.deepEqual(missingCategories(docs, 'ขายฝาก').map((m) => m.id), ['contract-registered', 'fee-receipt'])
  assert.deepEqual(missingCategories([], 'อื่น'), [])
})

test('อาจซ้ำ: ชนิดและขนาดเท่ากันทุกไบต์ในสัญญาเดียวกัน ไม่นับที่ซ่อนไว้และขนาด 0 · เป็นคำใบ้ ไม่ตัดสินเอง', () => {
  const docs = [
    { id: 1, mime_type: 'application/pdf', size_bytes: 162000 },
    { id: 2, mime_type: 'application/pdf', size_bytes: 162000 },
    { id: 3, mime_type: 'application/pdf', size_bytes: 162000, hidden_at: '2026-12-10T00:00:00Z' },
    { id: 4, mime_type: 'image/png', size_bytes: 162000 },
    { id: 5, mime_type: 'application/pdf', size_bytes: 81000 },
    { id: 6, mime_type: 'application/pdf', size_bytes: 0 },
    { id: 7, mime_type: 'application/pdf', size_bytes: 0 },
    { id: 8, mime_type: 'image/jpeg', size_bytes: '2048' },
    { id: 9, mime_type: 'IMAGE/JPEG', size_bytes: 2048 },
  ]
  const { others, count } = findDuplicateDocs(docs)
  assert.equal(count, 4)
  assert.equal(others.get(1), 1)
  assert.equal(others.get(2), 1)
  assert.equal(others.has(3), false, 'ที่ซ่อนไว้ไม่นับ')
  assert.equal(others.has(4), false, 'ชนิดต่างไม่นับแม้ขนาดเท่า')
  assert.equal(others.has(5), false)
  assert.equal(others.has(6), false, 'ขนาด 0 ไม่นับ')
  assert.equal(others.get(8), 1, 'ขนาดเป็นข้อความและชนิดต่างตัวพิมพ์ยังจับคู่ได้')
  assert.equal(others.get(9), 1)
  assert.equal(findDuplicateDocs(null).count, 0)
  assert.equal(findDuplicateDocs([{ id: 1, mime_type: 'application/pdf', size_bytes: 5 }]).count, 0)
})

test('documentRecord รับเฉพาะช่องที่รู้จัก และแปลงชนิดให้ตรง', () => {
  const row = documentRecord({ id: '7', customer_id: 'CID1', category: 'deed', title: 'โฉนด', file_name: 'a.pdf', storage_path: 'customers/CID1/deed/1796000000000-ab12cd.pdf', mime_type: 'application/pdf', size_bytes: '353000', doc_date: '2026-12-01', note: '', version: '2', hidden_at: null, hidden_note: '', created_at: 'x', updated_at: 'y', secret: 'ไม่ควรติดมา' })
  assert.equal(row.id, 7)
  assert.equal(row.size_bytes, 353000)
  assert.equal(row.version, 2)
  assert.equal(row.secret, undefined)
  assert.equal(documentRecord({ ...row, category: 'แปลก', doc_date: 'ไม่ใช่วันที่' }).category, 'other')
  assert.equal(documentRecord({ ...row, doc_date: 'ไม่ใช่วันที่' }).doc_date, null)
  assert.equal(documentRecord(null), null)
  assert.equal(documentRecord({ id: 'x' }), null)
  assert.equal(formatBytes(353 * 1024), '353 KB')
  assert.equal(formatBytes(3_006_000), '2.9 MB')
  assert.equal(formatBytes(0), '')
})
