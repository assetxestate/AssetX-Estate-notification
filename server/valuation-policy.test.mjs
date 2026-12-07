import test from 'node:test'
import assert from 'node:assert/strict'
import { createValuationPolicyHandler, TABLE, HISTORY_LIMIT } from './valuation-policy.js'
import { DEFAULT_POLICY_NUMBERS, cloneDefaultNumbers } from '../src/lib/valuationPolicy.js'

// ฐานข้อมูลจำลองในหน่วยความจำ รองรับรูปแบบคำสั่งที่ server/valuation-policy.js ใช้ · ข้อมูลสมมติทั้งหมด
function fakeDb({ rows = [], missing = false, insertError = null } = {}) {
  const table = rows.map((r) => ({ ...r }))
  let nextId = table.length + 1
  const from = (name) => {
    assert.equal(name, TABLE)
    const q = { op: 'select', patch: null, filters: [], limitN: null, orderKey: null, asc: true, single: false }
    const run = () => {
      if (missing) return { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${name}' in the schema cache` } }
      if (q.op === 'insert') {
        if (insertError) return { data: null, error: insertError }
        if (table.some((r) => r.version === q.patch.version)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } }
        const inserted = { id: nextId++, ...q.patch }
        table.push(inserted)
        return { data: q.single ? inserted : [inserted], error: null }
      }
      let out = table.filter((r) => q.filters.every((f) => f(r)))
      if (q.orderKey) out = [...out].sort((a, b) => (a[q.orderKey] < b[q.orderKey] ? -1 : 1) * (q.asc ? 1 : -1))
      if (q.limitN) out = out.slice(0, q.limitN)
      return { data: q.single ? out[0] || null : out, error: null }
    }
    const api = {
      select: () => api,
      insert: (patch) => { q.op = 'insert'; q.patch = patch; return api },
      eq: (k, v) => { q.filters.push((r) => r[k] === v); return api },
      order: (k, o) => { q.orderKey = k; q.asc = o?.ascending !== false; return api },
      limit: (n) => { q.limitN = n; return api },
      maybeSingle: () => { q.single = true; return Promise.resolve(run()) },
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    }
    return api
  }
  return { from, table }
}

function call(handler, { method = 'GET', url = '/api/valuation-policy', body } = {}) {
  return new Promise((resolve) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v }, status(code) { this.code = code; return this }, json(data) { resolve({ status: this.code, data, headers: this.headers }) } }
    handler({ method, url, body }, res)
  })
}
const NOW = new Date('2026-12-07T05:00:00Z')
const handlerFor = (db, authorized = true) => createValuationPolicyHandler({ authorized: () => authorized, database: () => db, now: () => NOW })
const publish = (handler, body) => call(handler, { method: 'POST', body: { action: 'publish', ...body } })
const goodBody = (over = {}) => ({ numbers: cloneDefaultNumbers(), note: 'ปักรุ่นแรกเท่าค่าในโค้ด', edited_by: 'ทีมงาน', base_version: 0, ...over })

test('ต้องล็อกอิน · ตารางยังไม่ถูกสร้าง = 503 missingTable บอกไฟล์ SQL · method อื่น = 405 · ไม่มี Supabase = 503', async () => {
  assert.equal((await call(handlerFor(fakeDb(), false))).status, 401)
  const missing = await call(handlerFor(fakeDb({ missing: true })))
  assert.equal(missing.status, 503)
  assert.equal(missing.data.missingTable, true)
  assert.match(missing.data.error, /supabase_valuation_policy\.sql/)
  const missingPost = await publish(handlerFor(fakeDb({ missing: true })), goodBody())
  assert.equal(missingPost.status, 503)
  assert.equal(missingPost.data.missingTable, true)
  assert.equal((await call(handlerFor(fakeDb()), { method: 'DELETE' })).status, 405)
  assert.equal((await call(handlerFor(fakeDb()), { method: 'PUT' })).status, 405)
  assert.equal((await call(handlerFor(fakeDb()), { method: 'POST', body: { action: 'delete' } })).status, 400)
  assert.equal((await call(createValuationPolicyHandler({ authorized: () => true, database: () => null }))).status, 503)
})

test('GET ตารางว่าง: active null · history ว่าง · defaults = ค่าในโค้ด · ไม่แคช', async () => {
  const res = await call(handlerFor(fakeDb()))
  assert.equal(res.status, 200)
  assert.equal(res.data.active, null)
  assert.deepEqual(res.data.history, [])
  assert.deepEqual(res.data.defaults, DEFAULT_POLICY_NUMBERS)
  assert.equal(res.headers['Cache-Control'], 'no-store')
})

test('ประกาศรุ่น: รุ่นแรกเท่าค่าในโค้ดได้ · รุ่นถัดไปต้องต่าง (409 noChange) · base_version ล้าสมัย = 409 conflict · ประวัติไม่ส่งตัวเลข · ไม่มีคำสั่งแก้/ลบ', async () => {
  const db = fakeDb()
  const handler = handlerFor(db)
  const first = await publish(handler, goodBody())
  assert.equal(first.status, 201)
  assert.equal(first.data.active.version, 1)
  assert.equal(first.data.active.created_at, NOW.toISOString())
  assert.equal(first.data.active.edited_by, 'ทีมงาน')
  assert.deepEqual(first.data.active.numbers, DEFAULT_POLICY_NUMBERS)

  const same = await publish(handler, goodBody({ base_version: 1 }))
  assert.equal(same.status, 409)
  assert.equal(same.data.noChange, true)
  const stale = await publish(handler, goodBody({ base_version: 0 }))
  assert.equal(stale.status, 409)
  assert.equal(stale.data.conflict, true)
  assert.equal(stale.data.current, 1)

  const changed = cloneDefaultNumbers()
  changed.recovery.brokerPct = 4
  const second = await publish(handler, goodBody({ numbers: changed, note: 'ค่านายหน้าขาย 4% ตามที่ตกลงกับทีมขาย', base_version: 1 }))
  assert.equal(second.status, 201)
  assert.equal(second.data.active.version, 2)
  assert.equal(second.data.active.numbers.recovery.brokerPct, 4)
  assert.equal(db.table.length, 2) // รุ่น 1 ยังอยู่ ไม่ถูกเขียนทับ
  assert.equal(db.table[0].version, 1)

  const list = await call(handler)
  assert.equal(list.data.active.version, 2)
  assert.deepEqual(list.data.history.map((h) => h.version), [2, 1])
  assert.equal('numbers' in list.data.history[0], false)
  assert.equal(list.data.history[1].note, 'ปักรุ่นแรกเท่าค่าในโค้ด')

  const one = await call(handler, { url: '/api/valuation-policy?version=1' })
  assert.equal(one.status, 200)
  assert.equal(one.data.version.version, 1)
  assert.deepEqual(one.data.version.numbers, DEFAULT_POLICY_NUMBERS)
  assert.equal((await call(handler, { url: '/api/valuation-policy?version=9' })).status, 404)
  assert.equal((await call(handler, { url: '/api/valuation-policy?version=abc' })).status, 400)
  assert.equal((await call(handler, { url: '/api/valuation-policy?version=0' })).status, 400)
})

test('ประกาศรุ่น: ตัวเลขเสีย/คีย์แปลก = 400 problems · หมายเหตุสั้น = 400 · ใหญ่เกิน = 413 · สองหน้าต่างชนกันพอดี = 409 conflict · error อื่น = 500 ไม่รั่วรายละเอียด', async () => {
  const handler = handlerFor(fakeDb())
  const bad = cloneDefaultNumbers()
  bad.bands[0].ltvMax = 95
  const problems = await publish(handler, goodBody({ numbers: bad }))
  assert.equal(problems.status, 400)
  assert.ok(problems.data.problems.some((p) => p.path === 'bands.0.ltvMax'))
  const unknown = await publish(handler, goodBody({ numbers: { ...cloneDefaultNumbers(), defaultLtv: 50 } }))
  assert.equal(unknown.status, 400)
  assert.ok(unknown.data.problems.some((p) => p.path === 'defaultLtv'))
  assert.equal((await publish(handler, goodBody({ note: 'สั้น' }))).status, 400)
  assert.equal((await publish(handler, goodBody({ note: 'x'.repeat(20001) }))).status, 413)
  assert.equal((await publish(handler, goodBody({ numbers: 'abc' }))).status, 400)
  assert.equal((await call(handler, { method: 'POST', body: null })).status, 400)

  const race = await publish(handlerFor(fakeDb({ insertError: { code: '23505', message: 'duplicate key' } })), goodBody())
  assert.equal(race.status, 409)
  assert.equal(race.data.conflict, true)

  const silentConsole = console.error
  console.error = () => {}
  try {
    const boom = await publish(handlerFor(fakeDb({ insertError: { code: 'XX000', message: 'secret internal detail' } })), goodBody())
    assert.equal(boom.status, 500)
    assert.doesNotMatch(JSON.stringify(boom.data), /secret internal detail/)
  } finally {
    console.error = silentConsole
  }
})

test('ประวัติจำกัด HISTORY_LIMIT รุ่นล่าสุด และ active คือรุ่นเลขมากสุดเสมอ', async () => {
  const rows = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => ({ id: i + 1, version: i + 1, numbers: cloneDefaultNumbers(), note: `รุ่น ${i + 1}`, edited_by: '', created_at: '2026-12-01T00:00:00Z' }))
  const res = await call(handlerFor(fakeDb({ rows: rows.reverse() })))
  assert.equal(res.data.active.version, HISTORY_LIMIT + 5)
  assert.equal(res.data.history.length, HISTORY_LIMIT)
  assert.equal(res.data.history[0].version, HISTORY_LIMIT + 5)
})
