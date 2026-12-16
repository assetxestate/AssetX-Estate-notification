// เทสต์ API /api/finance-share — ที่เก็บไฟล์จำลอง ไม่แตะ Supabase จริง
import test from 'node:test'
import assert from 'node:assert/strict'
import { REVOKED_FILE, SHARE_FILE, SHARE_FOLDER, createFinanceShareHandler, newPin, newToken, pinHash } from './finance-share.js'
import { MAX_PIN_ATTEMPTS, describeReportOptions } from '../src/lib/financeShare.js'
import { sampleModel } from '../src/lib/financeShare.sample.mjs'

const TOKEN = 'tokAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
const PIN = '123456'
const T0 = Date.UTC(2026, 11, 14, 2, 0, 0)

function fakeRes() {
  return {
    headers: {}, code: 0, body: null,
    setHeader(k, v) { this.headers[k] = v },
    status(code) { this.code = code; return this },
    json(body) { this.body = body; return this },
  }
}

// ที่เก็บจำลอง: list คืนลูกโดยตรงของโฟลเดอร์ (ไฟล์และโฟลเดอร์ย่อย) · upload ไม่ทับไฟล์เดิมเมื่อ upsert=false
function fakeStore() {
  const files = new Map()
  const calls = []
  const storage = {
    async list(folder) {
      calls.push(['list', folder])
      const prefix = `${String(folder).replace(/\/+$/, '')}/`
      const names = new Set()
      for (const p of files.keys()) if (p.startsWith(prefix)) names.add(p.slice(prefix.length).split('/')[0])
      return { data: [...names].map((name) => ({ name })), error: null }
    },
    async download(path) {
      calls.push(['download', path])
      if (!files.has(path)) return { data: null, error: new Error('Object not found') }
      return { data: { text: async () => files.get(path) }, error: null }
    },
    async upload(path, bytes, opts) {
      calls.push(['upload', path])
      if (files.has(path) && !opts?.upsert) return { data: null, error: new Error('The resource already exists') }
      files.set(path, Buffer.from(bytes).toString('utf8'))
      return { data: { path }, error: null }
    },
  }
  return { files, calls, db: { storage: { from: () => storage } } }
}

function setup({ authorized = (req) => req.headers?.auth === '1' } = {}) {
  const store = fakeStore()
  const clock = { now: T0 }
  let seq = 0   // ชื่อไฟล์ fail-* ต้องไม่ซ้ำแม้นาฬิกาในเทสต์หยุดนิ่ง (ของจริงมีเวลาเป็นมิลลิวินาที + สุ่ม 3 ไบต์)
  const handler = createFinanceShareHandler({
    authorized,
    database: () => store.db,
    now: () => clock.now,
    token: () => TOKEN,
    pin: () => PIN,
    random: () => Buffer.from([1, 2, (seq += 1) & 255]),
  })
  const call = async (method, { auth = false, body = null, query = '' } = {}) => {
    const res = fakeRes()
    await handler({ method, url: `/api/finance-share${query}`, headers: auth ? { auth: '1' } : {}, body }, res)
    return res
  }
  return { store, clock, handler, call }
}

test('ตัวสร้างรหัสและ PIN: รหัส 32 ตัวอักษรรูปแบบถูก · PIN 6 หลักมีศูนย์นำหน้าได้ · แฮชผูกกับรหัส', () => {
  assert.match(newToken(), /^[A-Za-z0-9_-]{32}$/)
  assert.equal(newPin(() => 7), '000007')
  assert.equal(newPin(() => 999999), '999999')
  assert.notEqual(pinHash('a', PIN), pinHash('b', PIN))
  assert.equal(pinHash(TOKEN, PIN), pinHash(TOKEN, PIN))
})

test('สร้างลิงก์: ต้องล็อกอิน · ก้อนรายงานผิดรูป 400 · สำเร็จได้รหัส+PIN ครั้งเดียว และไฟล์ไม่มี PIN จริง', async () => {
  const { store, call } = setup()
  let res = await call('POST', { body: { action: 'create', model: sampleModel() } })
  assert.equal(res.code, 401)
  assert.equal(res.headers['Cache-Control'], 'no-store')

  res = await call('POST', { auth: true, body: { action: 'create', model: { nope: 1 } } })
  assert.equal(res.code, 400)

  res = await call('POST', { auth: true, body: { action: 'create', model: sampleModel(), days: 99, label: '  สรุป\nธ.ค. 69 ' } })
  assert.equal(res.code, 200)
  assert.equal(res.body.token, TOKEN)
  assert.equal(res.body.pin, PIN)
  assert.equal(res.body.days, 7, 'วันที่ไม่อยู่ในตัวเลือกกลับเป็น 7')
  assert.equal(res.body.expires_at, new Date(T0 + 7 * 86400000).toISOString())
  assert.equal(res.body.label, 'สรุป ธ.ค. 69')
  const saved = JSON.parse(store.files.get(`${SHARE_FOLDER}/${TOKEN}/${SHARE_FILE}`))
  assert.equal(saved.pin_hash, pinHash(TOKEN, PIN))
  assert.ok(!('pin' in saved))
  assert.ok(!JSON.stringify(saved).includes(PIN), 'ไฟล์ต้องไม่มี PIN เป็นข้อความธรรมดา')
  assert.deepEqual(saved.model, sampleModel())
})

test('สถานะสาธารณะ: รหัสผิดรูปตอบ missing โดยไม่แตะที่เก็บ · ลิงก์ที่มีอยู่ตอบ active พร้อมจำนวนครั้งที่เหลือ', async () => {
  const { store, call } = setup()
  let res = await call('GET', { query: '?token=bad%20token' })
  assert.equal(res.code, 200)
  assert.equal(res.body.status, 'missing')
  assert.equal(store.calls.length, 0)

  res = await call('GET', { query: `?token=${TOKEN}` })
  assert.equal(res.body.status, 'missing')

  await call('POST', { auth: true, body: { action: 'create', model: sampleModel() } })
  res = await call('GET', { query: `?token=${TOKEN}` })
  assert.equal(res.code, 200)
  assert.equal(res.body.status, 'active')
  assert.equal(res.body.attemptsLeft, MAX_PIN_ATTEMPTS)
  assert.ok(!('model' in res.body), 'สถานะต้องไม่คืนรายงาน')
})

test('เปิดลิงก์: ไม่ต้องล็อกอิน · PIN ถูกได้รายงาน · PIN ผิดนับครั้ง ครบแล้วล็อกแม้ PIN ถูก', async () => {
  const { store, call } = setup()
  await call('POST', { auth: true, body: { action: 'create', model: sampleModel() } })

  let res = await call('POST', { body: { action: 'open', token: TOKEN, pin: '12' } })
  assert.equal(res.code, 400)

  res = await call('POST', { body: { action: 'open', token: TOKEN, pin: PIN } })
  assert.equal(res.code, 200)
  assert.deepEqual(res.body.model, sampleModel())
  assert.ok(!('pin_hash' in res.body))

  for (let i = 1; i <= MAX_PIN_ATTEMPTS; i += 1) {
    res = await call('POST', { body: { action: 'open', token: TOKEN, pin: '000000' } })
    if (i < MAX_PIN_ATTEMPTS) {
      assert.equal(res.code, 401, `ครั้งที่ ${i}`)
      assert.equal(res.body.status, 'wrong-pin')
      assert.equal(res.body.attemptsLeft, MAX_PIN_ATTEMPTS - i)
    } else {
      assert.equal(res.code, 423)
      assert.equal(res.body.status, 'locked')
    }
  }
  const failFiles = [...store.files.keys()].filter((p) => p.startsWith(`${SHARE_FOLDER}/${TOKEN}/fail-`))
  assert.equal(failFiles.length, MAX_PIN_ATTEMPTS, 'หนึ่งไฟล์ต่อหนึ่งครั้งที่ผิด (ไม่เขียนทับ)')

  res = await call('POST', { body: { action: 'open', token: TOKEN, pin: PIN } })
  assert.equal(res.code, 423, 'ล็อกแล้ว PIN ถูกก็เปิดไม่ได้')
  res = await call('GET', { query: `?token=${TOKEN}` })
  assert.equal(res.body.status, 'locked')
})

test('หมดอายุ: เปิดไม่ได้ (410) · สถานะ expired', async () => {
  const { clock, call } = setup()
  await call('POST', { auth: true, body: { action: 'create', model: sampleModel(), days: 1 } })
  clock.now = T0 + 86400000 + 1
  let res = await call('POST', { body: { action: 'open', token: TOKEN, pin: PIN } })
  assert.equal(res.code, 410)
  assert.equal(res.body.status, 'expired')
  res = await call('GET', { query: `?token=${TOKEN}` })
  assert.equal(res.body.status, 'expired')
})

test('ยกเลิก: ต้องล็อกอิน · เขียนไฟล์ revoked ครั้งเดียว ซ้ำได้ · เปิดไม่ได้หลังยกเลิก', async () => {
  const { store, call } = setup()
  await call('POST', { auth: true, body: { action: 'create', model: sampleModel() } })
  let res = await call('POST', { body: { action: 'revoke', token: TOKEN } })
  assert.equal(res.code, 401)
  res = await call('POST', { auth: true, body: { action: 'revoke', token: 'nope' } })
  assert.equal(res.code, 404)
  res = await call('POST', { auth: true, body: { action: 'revoke', token: TOKEN } })
  assert.equal(res.code, 200)
  assert.ok(store.files.has(`${SHARE_FOLDER}/${TOKEN}/${REVOKED_FILE}`))
  res = await call('POST', { auth: true, body: { action: 'revoke', token: TOKEN } })
  assert.equal(res.code, 200, 'ยกเลิกซ้ำไม่พัง')
  res = await call('POST', { body: { action: 'open', token: TOKEN, pin: PIN } })
  assert.equal(res.code, 410)
  assert.equal(res.body.status, 'revoked')
})

test('รายการลิงก์: ต้องล็อกอิน · ไม่มี PIN ไม่มีรายงาน · บอกสถานะ', async () => {
  const { call } = setup()
  let res = await call('GET', { query: '?list=1' })
  assert.equal(res.code, 401)
  res = await call('GET', { auth: true, query: '?list=1' })
  assert.deepEqual(res.body.shares, [])
  await call('POST', { auth: true, body: { action: 'create', model: sampleModel(), label: 'ส่งผู้จัดการ' } })
  res = await call('GET', { auth: true, query: '?list=1' })
  assert.equal(res.code, 200)
  assert.equal(res.body.shares.length, 1)
  const s = res.body.shares[0]
  assert.equal(s.token, TOKEN)
  assert.equal(s.label, 'ส่งผู้จัดการ')
  assert.equal(s.status, 'active')
  assert.equal(s.period, sampleModel().periodLabel)
  assert.equal(s.options, describeReportOptions(sampleModel()).text, 'รายการบอกตัวเลือกที่แช่แข็งในลิงก์ (15 ธ.ค. 2569)')
  assert.equal(s.net, sampleModel().totals.net)
  assert.ok(!('model' in s) && !('pin' in s) && !('pin_hash' in s))
})

test('ดูเนื้อหาของเจ้าของ (16 ธ.ค. 2569): ต้องล็อกอิน · ไม่ใช้ PIN · ไม่เขียนไฟล์ใด ๆ ไม่ลดจำนวนครั้ง · ดูได้แม้หมดอายุหรือยกเลิก', async () => {
  const { store, clock, call } = setup()
  await call('POST', { auth: true, body: { action: 'create', model: sampleModel(), label: 'ส่งผู้จัดการ', days: 1 } })

  let res = await call('POST', { body: { action: 'preview', token: TOKEN } })
  assert.equal(res.code, 401, 'คนไม่ล็อกอินดูเนื้อหาโดยไม่ใส่ PIN ไม่ได้')
  assert.ok(!res.body.model)

  const callsBefore = store.calls.length
  res = await call('POST', { auth: true, body: { action: 'preview', token: 'bad token' } })
  assert.equal(res.code, 404)
  assert.equal(store.calls.length, callsBefore, 'รหัสผิดรูปไม่แตะที่เก็บ')

  res = await call('POST', { auth: true, body: { action: 'preview', token: 'tokBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' } })
  assert.equal(res.code, 404)

  const filesBefore = [...store.files.keys()].sort()
  const uploads = () => store.calls.filter(([op]) => op === 'upload').length
  const uploadsBefore = uploads()
  res = await call('POST', { auth: true, body: { action: 'preview', token: TOKEN } })
  assert.equal(uploads(), uploadsBefore, 'ดูเนื้อหาไม่เรียก upload')
  assert.equal(res.code, 200)
  assert.deepEqual(res.body.model, sampleModel())
  assert.equal(res.body.status, 'active')
  assert.equal(res.body.label, 'ส่งผู้จัดการ')
  assert.ok(!('pin' in res.body) && !('pin_hash' in res.body))
  assert.deepEqual([...store.files.keys()].sort(), filesBefore, 'ดูเนื้อหาไม่เขียนไฟล์ (ไม่มี fail-*)')
  res = await call('GET', { query: `?token=${TOKEN}` })
  assert.equal(res.body.attemptsLeft, MAX_PIN_ATTEMPTS, 'จำนวนครั้งที่ผู้จัดการเหลือไม่ลด')

  clock.now = T0 + 86400000 + 1
  res = await call('POST', { auth: true, body: { action: 'preview', token: TOKEN } })
  assert.equal(res.code, 200)
  assert.equal(res.body.status, 'expired', 'ลิงก์หมดอายุยังดูเนื้อหาได้ พร้อมบอกสถานะ')
  await call('POST', { auth: true, body: { action: 'revoke', token: TOKEN } })
  res = await call('POST', { auth: true, body: { action: 'preview', token: TOKEN } })
  assert.equal(res.code, 200)
  assert.equal(res.body.status, 'revoked')
})

test('เมธอดอื่น 405 · action ไม่รู้จัก 400 · ไม่มีฐานข้อมูล 503', async () => {
  const { call } = setup()
  let res = await call('PUT', { auth: true })
  assert.equal(res.code, 405)
  res = await call('POST', { auth: true, body: { action: 'what' } })
  assert.equal(res.code, 400)
  const noDb = createFinanceShareHandler({ authorized: () => true, database: () => null })
  res = fakeRes()
  await noDb({ method: 'GET', url: '/api/finance-share?list=1', headers: {} }, res)
  assert.equal(res.code, 503)
})
