// เทสต์ API /api/finance — ฐานข้อมูล/ที่เก็บไฟล์จำลอง ไม่แตะ Supabase จริง
import test from 'node:test'
import assert from 'node:assert/strict'
import { FINANCE_BUCKET, SNAPSHOT_FOLDER, createFinanceHandler, readLatestSnapshot } from './finance.js'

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

function fakeDb({ files = [], contents = {}, listError = null } = {}) {
  const calls = []
  return {
    calls,
    storage: {
      from(bucket) {
        calls.push(['from', bucket])
        return {
          async list(folder, opts) {
            calls.push(['list', folder, opts])
            if (listError) return { data: null, error: listError }
            return { data: files.map((name) => ({ name })), error: null }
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
