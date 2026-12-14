// เทสต์ API /api/finance — ฐานข้อมูล/ที่เก็บไฟล์จำลอง ไม่แตะ Supabase จริง
import test from 'node:test'
import assert from 'node:assert/strict'
import { FINANCE_BUCKET, PAYROLL_FOLDER, SNAPSHOT_FOLDER, createFinanceHandler, readLatestPayroll, readLatestSnapshot } from './finance.js'

function fakeRes() {
  return {
    headers: {},
    code: 0,
    body: null,
    setHeader(k, v) { this.headers[k] = v },
    status(code) { this.code = code; return this },
    json(body) { this.body = body; return this },
  }
}

// files = รายชื่อไฟล์ในโฟลเดอร์ snapshots (แบบเดิม) หรือ { [folder]: [...] } เมื่อต้องการแยกโฟลเดอร์ (payroll/ ตั้งแต่ 14 ธ.ค. 2569)
function fakeDb({ files = [], contents = {}, listError = null } = {}) {
  const calls = []
  const byFolder = Array.isArray(files) ? { [SNAPSHOT_FOLDER]: files } : files
  return {
    calls,
    storage: {
      from(bucket) {
        calls.push(['from', bucket])
        return {
          async list(folder, opts) {
            calls.push(['list', folder, opts])
            if (listError) return { data: null, error: listError }
            return { data: (byFolder[folder] || []).map((name) => ({ name })), error: null }
          },
          async download(path) {
            calls.push(['download', path])
            const text = contents[path]
            if (text === undefined) return { data: null, error: new Error('Object not found') }
            return { data: { text: async () => text }, error: null }
          },
        }
      },
    },
  }
}

test('ไม่ล็อกอิน 401 · เมธอดอื่น 405 · ไม่มีฐานข้อมูล 503', async () => {
  const noAuth = createFinanceHandler({ authorized: () => false, database: () => fakeDb() })
  let res = fakeRes()
  await noAuth({ method: 'GET', headers: {} }, res)
  assert.equal(res.code, 401)

  const handler = createFinanceHandler({ authorized: () => true, database: () => fakeDb() })
  res = fakeRes()
  await handler({ method: 'POST', headers: {} }, res)
  assert.equal(res.code, 405)

  const noDb = createFinanceHandler({ authorized: () => true, database: () => null })
  res = fakeRes()
  await noDb({ method: 'GET', headers: {} }, res)
  assert.equal(res.code, 503)
  assert.equal(res.headers['Cache-Control'], 'no-store')
})

test('ยังไม่มี bucket → snapshot null เหตุผล bucket · โฟลเดอร์ว่าง → empty', async () => {
  const noBucket = fakeDb({ listError: Object.assign(new Error('Bucket not found'), { statusCode: '404' }) })
  assert.deepEqual(await readLatestSnapshot(noBucket), { snapshot: null, reason: 'bucket' })
  const empty = fakeDb({ files: [] })
  assert.deepEqual(await readLatestSnapshot(empty), { snapshot: null, reason: 'empty' })

  const handler = createFinanceHandler({ authorized: () => true, database: () => noBucket })
  const res = fakeRes()
  await handler({ method: 'GET', headers: {} }, res)
  assert.equal(res.code, 200)
  assert.equal(res.body.snapshot, null)
  assert.equal(res.body.reason, 'bucket')
  assert.equal(res.body.bucket, FINANCE_BUCKET)
})

test('เลือกไฟล์ชื่อมากสุด (รอบล่าสุด) และอ่านเฉพาะ .json', async () => {
  const newest = `${SNAPSHOT_FOLDER}/20261212T103000Z.json`
  const db = fakeDb({
    files: ['20261201T090000Z.json', 'notes.txt', '20261212T103000Z.json', '20261205T120000Z.json'],
    contents: { [newest]: JSON.stringify({ version: 1, fetched_at: '2026-12-12T10:30:00Z', receipts: [], expenses: [] }) },
  })
  const out = await readLatestSnapshot(db)
  assert.equal(out.file, '20261212T103000Z.json')
  assert.equal(out.snapshot.fetched_at, '2026-12-12T10:30:00Z')
  assert.ok(db.calls.some((c) => c[0] === 'download' && c[1] === newest))
  assert.ok(db.calls.some((c) => c[0] === 'from' && c[1] === FINANCE_BUCKET))

  const handler = createFinanceHandler({ authorized: () => true, database: () => db })
  const res = fakeRes()
  await handler({ method: 'GET', headers: {} }, res)
  assert.equal(res.code, 200)
  assert.equal(res.body.file, '20261212T103000Z.json')
  assert.deepEqual(res.body.snapshot.receipts, [])
})

test('ไฟล์ล่าสุดเสีย → 500 ไม่หลุดรายละเอียดระบบ', async () => {
  const path = `${SNAPSHOT_FOLDER}/20261212T103000Z.json`
  const db = fakeDb({ files: ['20261212T103000Z.json'], contents: { [path]: '{not json' } })
  const handler = createFinanceHandler({ authorized: () => true, database: () => db })
  const res = fakeRes()
  const origError = console.error
  console.error = () => {}
  try {
    await handler({ method: 'GET', headers: {} }, res)
  } finally {
    console.error = origError
  }
  assert.equal(res.code, 500)
  assert.match(res.body.error, /ไม่สำเร็จ/)
})

test('ไฟล์เงินเดือน: อ่านไฟล์ชื่อมากสุดในโฟลเดอร์ payroll/ แยกจากสำเนา · ไม่มี = null และสำเนายังมา · ไฟล์เงินเดือนเสียไม่ล้มทั้งหน้า', async () => {
  const snap = `${SNAPSHOT_FOLDER}/20261212T103000Z.json`
  const pay = `${PAYROLL_FOLDER}/20261214T120000Z.json`
  const db = fakeDb({
    files: { [SNAPSHOT_FOLDER]: ['20261212T103000Z.json'], [PAYROLL_FOLDER]: ['20261214T090000Z.json', '20261214T120000Z.json', 'readme.txt'] },
    contents: {
      [snap]: JSON.stringify({ version: 1, fetched_at: '2026-12-12T10:30:00Z', receipts: [], expenses: [] }),
      [pay]: JSON.stringify({ version: 1, kind: 'payroll', generated_at: '2026-12-14T12:00:00Z', months: [] }),
    },
  })
  const out = await readLatestPayroll(db)
  assert.equal(out.file, '20261214T120000Z.json')
  assert.equal(out.payroll.kind, 'payroll')

  const handler = createFinanceHandler({ authorized: () => true, database: () => db })
  let res = fakeRes()
  await handler({ method: 'GET', headers: {} }, res)
  assert.equal(res.code, 200)
  assert.equal(res.body.snapshot.fetched_at, '2026-12-12T10:30:00Z')
  assert.equal(res.body.payroll.kind, 'payroll')
  assert.equal(res.body.payrollFile, '20261214T120000Z.json')

  // ไม่มีไฟล์เงินเดือน → payroll null เหตุผล empty สำเนายังมา
  const noPay = fakeDb({ files: { [SNAPSHOT_FOLDER]: ['20261212T103000Z.json'] }, contents: { [snap]: JSON.stringify({ version: 1, fetched_at: '2026-12-12T10:30:00Z', receipts: [], expenses: [] }) } })
  assert.deepEqual(await readLatestPayroll(noPay), { payroll: null, reason: 'empty' })
  res = fakeRes()
  await createFinanceHandler({ authorized: () => true, database: () => noPay })({ method: 'GET', headers: {} }, res)
  assert.equal(res.code, 200)
  assert.equal(res.body.payroll, null)
  assert.equal(res.body.payrollReason, 'empty')
  assert.equal(res.body.snapshot.fetched_at, '2026-12-12T10:30:00Z')

  // ไฟล์เงินเดือนเสีย → 200 พร้อม payrollReason error สำเนายังมา
  const badPay = fakeDb({
    files: { [SNAPSHOT_FOLDER]: ['20261212T103000Z.json'], [PAYROLL_FOLDER]: ['20261214T120000Z.json'] },
    contents: { [snap]: JSON.stringify({ version: 1, fetched_at: '2026-12-12T10:30:00Z', receipts: [], expenses: [] }), [pay]: '{broken' },
  })
  res = fakeRes()
  const origError = console.error
  console.error = () => {}
  try {
    await createFinanceHandler({ authorized: () => true, database: () => badPay })({ method: 'GET', headers: {} }, res)
  } finally {
    console.error = origError
  }
  assert.equal(res.code, 200)
  assert.equal(res.body.payroll, null)
  assert.equal(res.body.payrollReason, 'error')
  assert.equal(res.body.snapshot.fetched_at, '2026-12-12T10:30:00Z')
})
