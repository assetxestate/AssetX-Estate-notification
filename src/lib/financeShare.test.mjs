// เทสต์ตรรกะล้วนของลิงก์ชั่วคราวให้ผู้จัดการ (src/lib/financeShare.js)
import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleModel } from './financeShare.sample.mjs'
import {
  MAX_MODEL_BYTES, MAX_PIN_ATTEMPTS, SHARE_DEFAULT_DAYS, SHARE_PATH_PREFIX, STATUS_LABEL,
  attemptsLeft, cleanLabel, describeReportOptions, expiresAtFrom, isValidPin, isValidToken, openFailureMessage, parseShareToken, sameReportOptions, shareDays, shareStatus, shareUrl, validateReportModel,
} from './financeShare.js'

const TOKEN = 'abcDEF0123456789_-abcDEF01234567'

test('รหัสในลิงก์และ PIN: รับเฉพาะรูปแบบที่กำหนด', () => {
  assert.equal(isValidToken(TOKEN), true)
  assert.equal(isValidToken('short'), false)
  assert.equal(isValidToken('has space in it 1234567890'), false)
  assert.equal(isValidToken('../../etc/passwd-aaaaaaaaaaaa'), false)
  assert.equal(isValidToken(123), false)
  assert.equal(isValidPin('123456'), true)
  assert.equal(isValidPin('12345'), false)
  assert.equal(isValidPin('12345a'), false)
  assert.equal(isValidPin(123456), false)
})

test('parseShareToken อ่านรหัสจากเส้นทาง และปฏิเสธรูปแบบผิด', () => {
  assert.equal(parseShareToken(`${SHARE_PATH_PREFIX}${TOKEN}`), TOKEN)
  assert.equal(parseShareToken(`${SHARE_PATH_PREFIX}${TOKEN}/`), TOKEN)
  assert.equal(parseShareToken('/finance'), '')
  assert.equal(parseShareToken(`${SHARE_PATH_PREFIX}bad token`), '')
  assert.equal(parseShareToken(''), '')
  assert.equal(shareUrl('https://assetx-estate.vercel.app/', TOKEN), `https://assetx-estate.vercel.app/finance/share/${TOKEN}`)
})

test('จำนวนวันและวันหมดอายุ: รับเฉพาะตัวเลือก ค่าอื่นกลับเป็น 7 วัน', () => {
  assert.equal(shareDays(1), 1)
  assert.equal(shareDays('30'), 30)
  assert.equal(shareDays(5), SHARE_DEFAULT_DAYS)
  assert.equal(shareDays(undefined), SHARE_DEFAULT_DAYS)
  assert.equal(shareDays(-7), SHARE_DEFAULT_DAYS)
  const now = Date.UTC(2026, 11, 14, 2, 0, 0)
  assert.equal(expiresAtFrom(now, 7), new Date(Date.UTC(2026, 11, 21, 2, 0, 0)).toISOString())
  assert.equal(expiresAtFrom(new Date(now), 1), new Date(Date.UTC(2026, 11, 15, 2, 0, 0)).toISOString())
})

test('สถานะลิงก์: ยกเลิก > ล็อก > หมดอายุ > ใช้ได้', () => {
  const now = Date.UTC(2026, 11, 14, 2, 0, 0)
  const future = new Date(now + 86400000).toISOString()
  const past = new Date(now - 1000).toISOString()
  assert.equal(shareStatus({ expires_at: future }, now), 'active')
  assert.equal(shareStatus({ expires_at: past }, now), 'expired')
  assert.equal(shareStatus({ expires_at: future, fails: MAX_PIN_ATTEMPTS }, now), 'locked')
  assert.equal(shareStatus({ expires_at: past, fails: MAX_PIN_ATTEMPTS }, now), 'locked')
  assert.equal(shareStatus({ expires_at: past, fails: MAX_PIN_ATTEMPTS, revoked: true }, now), 'revoked')
  assert.equal(shareStatus({ expires_at: 'not a date' }, now), 'expired')
  assert.equal(attemptsLeft(0), MAX_PIN_ATTEMPTS)
  assert.equal(attemptsLeft(MAX_PIN_ATTEMPTS + 3), 0)
})

test('ป้ายกำกับ: ตัดอักขระควบคุม ยุบช่องว่าง จำกัดความยาว', () => {
  assert.equal(cleanLabel('  สรุป\tธ.ค.\n 69  '), 'สรุป ธ.ค. 69')
  assert.equal(cleanLabel(null), '')
  assert.equal(cleanLabel('x'.repeat(100)).length, 60)
})

// 15 ธ.ค. 2569: ลิงก์ที่สร้างตอนติ๊กต่างกันทำให้ตัวเลขไม่ตรงกับหน้า — แผงต้องบอกตัวเลือกที่แช่แข็งในแต่ละลิงก์และเทียบกับหน้าปัจจุบันได้
test('describeReportOptions สรุปช่วง ส่วนรายได้ที่ติ๊ก วิธีหักค่าใช้จ่าย และค่าจ้าง เป็นบรรทัดเดียว · sameReportOptions เทียบได้ทั้งก้อนและข้อความ', () => {
  const model = sampleModel()   // ค่าเริ่มต้น: ค่าบริการอย่างเดียว · เอกสาร EXP · ไม่มีไฟล์เงินเดือน
  const d = describeReportOptions(model)
  assert.equal(d.period, model.periodLabel)
  assert.deepEqual(d.income, ['ค่าบริการตามใบเสร็จ'])
  assert.equal(d.basis, 'เอกสารค่าใช้จ่าย EXP ทุกฉบับ')
  // ลิงก์เก่าเก็บป้าย "ทุกใบ" ไว้ในก้อน: ชื่อวิธีหักมาจากรหัส ลิงก์เก่าจึงยังเทียบกับหน้าได้ ไม่ขึ้นเตือนเอง (16 ธ.ค. 2569)
  assert.equal(sameReportOptions({ ...model, expenseBasisLabel: 'เอกสารค่าใช้จ่าย EXP ทุกใบ' }, { ...model, expenseBasisLabel: 'เอกสารค่าใช้จ่าย EXP ทุกฉบับ' }), true)
  assert.equal(d.payroll, false)
  assert.equal(d.text, `ช่วง ${model.periodLabel} · รายได้: ค่าบริการตามใบเสร็จ · ค่าใช้จ่าย: เอกสารค่าใช้จ่าย EXP ทุกฉบับ · ไม่หักค่าจ้างพนักงาน`)

  const other = {
    ...model,
    expenseBasis: 'pnl', expenseBasisLabel: 'ตามงบกำไรขาดทุน',
    incomeParts: [...model.incomeParts, { key: 'upfront', label: 'x', amount: 1 }, { key: 'interest', label: 'y', amount: 2 }],
    payroll: { ...model.payroll, included: true },
  }
  const e = describeReportOptions(other)
  assert.deepEqual(e.income, ['ค่าบริการตามใบเสร็จ', 'หักล่วงหน้า', 'ดอกเบี้ยตามสลิป'])
  assert.equal(e.basis, 'ตามงบกำไรขาดทุน')
  assert.equal(e.payroll, true)
  assert.ok(e.text.includes('หักล่วงหน้า + ดอกเบี้ยตามสลิป') && e.text.endsWith('หักค่าจ้างพนักงาน') && !e.text.includes('ไม่หัก'))

  assert.equal(sameReportOptions(model, { ...model, generatedAt: 'อีกเวลา', totals: { ...model.totals, net: -1 } }), true, 'เวลาและตัวเลขไม่ใช่ตัวเลือก')
  assert.equal(sameReportOptions(model, other), false)
  assert.equal(sameReportOptions(d.text, model), true, 'รับข้อความจาก ?list=1 เทียบกับก้อนได้')
  assert.equal(describeReportOptions(null).text.includes('ไม่มีส่วนที่ติ๊ก'), true)
  assert.equal(describeReportOptions({ incomeParts: [{ key: 'weird', label: 'ป้ายใหม่' }] }).income[0], 'ป้ายใหม่', 'ส่วนที่ไม่รู้จักใช้ป้ายในก้อน')
})

test('validateReportModel รับก้อนจาก buildManagerReport และปฏิเสธก้อนอื่น', () => {
  const model = sampleModel()
  const ok = validateReportModel(model)
  assert.equal(ok.ok, true)
  assert.ok(ok.bytes > 0 && ok.bytes < MAX_MODEL_BYTES)

  assert.equal(validateReportModel(null).ok, false)
  assert.equal(validateReportModel([]).ok, false)
  assert.equal(validateReportModel({ ...model, evil: 1 }).ok, false)
  assert.equal(validateReportModel({ ...model, title: 42 }).ok, false)
  assert.equal(validateReportModel({ ...model, included: 'x' }).ok, false)
  assert.equal(validateReportModel({ ...model, totals: { ...model.totals, income: 'a' } }).ok, false)
  assert.equal(validateReportModel({ ...model, totals: { ...model.totals, expenses: null } }).ok, true, 'ค่าใช้จ่ายตามงบคิดไม่ได้ = null ต้องผ่าน')
  assert.equal(validateReportModel({ ...model, hasSnapshot: 'yes' }).ok, false)
  const { title, ...missing } = model
  assert.equal(validateReportModel(missing).ok, false)
  const huge = { ...model, notes: [...model.notes, 'x'.repeat(MAX_MODEL_BYTES)] }
  assert.equal(validateReportModel(huge).ok, false)
})

test('ข้อความบอกผู้จัดการเมื่อเปิดไม่ได้ ไม่เผยรายละเอียดเชิงเทคนิค', () => {
  assert.match(openFailureMessage('expired'), /หมดอายุ/)
  assert.match(openFailureMessage('revoked'), /ยกเลิก/)
  assert.match(openFailureMessage('locked'), /ล็อก/)
  assert.match(openFailureMessage('missing'), /ไม่พบ/)
  assert.match(openFailureMessage('wrong-pin', 3), /อีก 3 ครั้ง/)
  assert.match(openFailureMessage('wrong-pin', 0), /ล็อก/)
  // ผู้เปิดลิงก์คือกรรมการบริษัท: เรียก "รหัสเข้าใช้งาน" ไม่ใช่ PIN (เจ้าของสั่ง 17 ธ.ค. 2569)
  assert.equal(openFailureMessage('wrong-pin', 3), 'รหัสเข้าใช้งานไม่ถูกต้อง ลองได้อีก 3 ครั้ง')
  for (const st of ['expired', 'revoked', 'locked', 'missing', 'wrong-pin', '???']) assert.doesNotMatch(openFailureMessage(st, 2), /PIN/)
  assert.doesNotMatch(STATUS_LABEL.locked, /PIN/)
  assert.match(openFailureMessage('???'), /ลองใหม่/)
})
