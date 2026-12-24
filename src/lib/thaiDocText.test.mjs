import test from 'node:test'
import assert from 'node:assert/strict'
import {
  THAI_WEEKDAYS,
  THAI_WEEKDAYS_SHORT,
  addDays,
  addMonths,
  addressText,
  calendarCells,
  ageOn,
  areaSqw,
  areaText,
  bahtText,
  beDateInput,
  ceDateShort,
  cleanPlace,
  formatThaiId,
  isValidThaiId,
  localityParts,
  localityText,
  moneyText,
  numberText,
  parseBeDateInput,
  parseNumber,
  personName,
  termText,
  thaiDateCompact,
  thaiDateLong,
  thaiDateParts,
  thaiDateShort,
  thaiDateSlash,
  toSatang,
  weekdayOf,
} from './thaiDocText.js'
import { numberToThaiText } from './notice.js'

// เลขบัตรสมมติที่หลักตรวจสอบถูก (สร้างจาก 12 หลักแรก)
function makeId(first12) {
  let sum = 0
  for (let i = 0; i < 12; i += 1) sum += Number(first12[i]) * (13 - i)
  return `${first12}${(11 - (sum % 11)) % 10}`
}

test('จำนวนเงินเป็นตัวหนังสือ: เอ็ด ล้าน สตางค์ และค่าที่พิมพ์มาเป็นข้อความ', () => {
  const cases = [
    [0, 'ศูนย์บาทถ้วน'],
    [1, 'หนึ่งบาทถ้วน'],
    [11, 'สิบเอ็ดบาทถ้วน'],
    [21, 'ยี่สิบเอ็ดบาทถ้วน'],
    [101, 'หนึ่งร้อยเอ็ดบาทถ้วน'],
    [1_000_001, 'หนึ่งล้านเอ็ดบาทถ้วน'],
    [2_250_000, 'สองล้านสองแสนห้าหมื่นบาทถ้วน'],
    [10_500_000, 'สิบล้านห้าแสนบาทถ้วน'],
    [12_075_000, 'สิบสองล้านเจ็ดหมื่นห้าพันบาทถ้วน'],
    [21_000_000, 'ยี่สิบเอ็ดล้านบาทถ้วน'],
    [21_000_021, 'ยี่สิบเอ็ดล้านยี่สิบเอ็ดบาทถ้วน'],
    [0.5, 'ห้าสิบสตางค์'],
    [1.25, 'หนึ่งบาทยี่สิบห้าสตางค์'],
    [100.01, 'หนึ่งร้อยบาทหนึ่งสตางค์'],
    [0.285, 'ยี่สิบเก้าสตางค์'],
    ['2,000,000', 'สองล้านบาทถ้วน'],
    ['๒๐๐', 'สองร้อยบาทถ้วน'],
  ]
  for (const [input, expected] of cases) assert.equal(bahtText(input), expected, String(input))
  assert.equal(bahtText(''), '')
  assert.equal(bahtText(-5), '')
  assert.equal(bahtText('abc'), '')
})

test('ตัวหนังสือจำนวนเต็มตรงกับตัวเดิมในหนังสือแจ้งเตือน (notice.js)', () => {
  const samples = [1, 2, 10, 11, 12, 20, 21, 99, 100, 101, 111, 1000, 1001, 10001, 100001, 999999, 1_000_000, 1_000_001, 1_000_010, 1_100_000, 10_000_000, 10_000_001, 21_000_021, 123_456_789, 1_000_000_000]
  for (const n of samples) assert.equal(bahtText(n), numberToThaiText(n), String(n))
})

test('รูปแบบเงิน ตัวเลข และสตางค์', () => {
  assert.equal(moneyText(2_000_000), '2,000,000')
  assert.equal(moneyText(2_000_000.5), '2,000,000.50')
  assert.equal(moneyText(25_000, { decimals: 2 }), '25,000.00')
  assert.equal(moneyText(''), '')
  assert.equal(parseNumber('2,000,000'), 2_000_000)
  assert.equal(parseNumber(' 1 500 000 '), 1_500_000)
  assert.equal(parseNumber('๒๐๐'), 200)
  assert.equal(parseNumber('abc'), null)
  assert.equal(parseNumber(''), null)
  assert.equal(toSatang(0.285), 29)
  assert.equal(numberText('1.50'), '1.5')
  assert.equal(numberText(1.25), '1.25')
})

test('วันที่ พ.ศ. ทุกแบบที่ใช้ในเอกสาร', () => {
  assert.equal(thaiDateLong('2026-03-06'), '6 มีนาคม พ.ศ. 2569')
  assert.equal(thaiDateLong('2026-03-06', { era: false }), '6 มีนาคม 2569')
  assert.equal(thaiDateShort('2026-06-06'), '6 มิ.ย. 2569')
  assert.equal(thaiDateSlash('2026-03-06'), '06 / 03 / 2569')
  assert.equal(thaiDateCompact('2026-03-06'), '06032569')
  assert.deepEqual(thaiDateParts('2026-07-20'), { day: '20', month: 'กรกฎาคม', year: '2569' })
  assert.equal(thaiDateLong('2026-02-30'), '')
  assert.equal(thaiDateShort('06/03/2026'), '')
})

test('ช่องกรอกวันที่ พ.ศ.: อ่านข้อความเป็น ISO ค.ศ. และแสดงกลับ', () => {
  const ok = (text, iso) => assert.deepEqual(parseBeDateInput(text), { state: 'ok', iso }, text)
  ok('23/09/2566', '2023-09-23')
  ok('23-09-2566', '2023-09-23')
  ok('23.09.2566', '2023-09-23')
  ok(' 23 / 9 / 2566 ', '2023-09-23')
  ok('1/1/2570', '2027-01-01')
  ok('23092566', '2023-09-23')
  ok('๒๓/๐๙/๒๕๖๖', '2023-09-23')
  ok('29/02/2567', '2024-02-29') // ค.ศ. 2024 เป็นปีอธิกสุรทิน
  ok('31/12/2743', '2200-12-31')
  ok('01/01/2443', '1900-01-01')

  assert.deepEqual(parseBeDateInput(''), { state: 'empty', iso: '' })
  assert.deepEqual(parseBeDateInput('   '), { state: 'empty', iso: '' })
  for (const text of ['23/09', '23/09/25', '23/09/256', '2566-09-23', '23/09/2566/', '23/09/25666', '230925', 'ก/ข/ค', '123/09/2566']) {
    assert.deepEqual(parseBeDateInput(text), { state: 'format', iso: '' }, text)
  }
  // ปี ค.ศ. ไม่ถูกแปลงให้เอง
  assert.deepEqual(parseBeDateInput('23/09/2023'), { state: 'ce-year', iso: '', year: 2023 })
  assert.deepEqual(parseBeDateInput('05/05/1980'), { state: 'ce-year', iso: '', year: 1980 })
  for (const text of ['29/02/2566', '31/04/2566', '00/01/2566', '01/13/2566', '01/00/2566', '01/01/2300', '01/01/2744']) {
    assert.deepEqual(parseBeDateInput(text), { state: 'no-date', iso: '' }, text)
  }

  assert.equal(beDateInput('2023-09-23'), '23/09/2566')
  assert.equal(beDateInput('2027-01-01'), '01/01/2570')
  assert.equal(beDateInput('2566-09-23'), '')
  assert.equal(beDateInput(''), '')
  assert.equal(ceDateShort('2023-09-23'), '23 ก.ย. ค.ศ. 2023')
  assert.equal(ceDateShort('2026-12-20'), '20 ธ.ค. ค.ศ. 2026')
  assert.equal(ceDateShort('bad'), '')
  // ไป-กลับครบรอบ: ข้อความที่ระบบแสดงอ่านกลับได้ค่าเดิม
  for (const iso of ['1950-06-15', '2024-02-29', '2026-12-31', '2099-01-01']) {
    assert.equal(parseBeDateInput(beDateInput(iso)).iso, iso, iso)
  }
})

test('ปฏิทินเลือกวันที่: ตาราง 42 ช่องเริ่มวันอาทิตย์ และเลื่อนวัน', () => {
  assert.equal(THAI_WEEKDAYS_SHORT.length, 7)
  assert.equal(THAI_WEEKDAYS.length, 7)
  assert.equal(THAI_WEEKDAYS_SHORT[0], 'อา')
  assert.equal(THAI_WEEKDAYS[4], 'พฤหัสบดี')

  // ธ.ค. 2569 (ค.ศ. 2026): วันที่ 1 เป็นวันอังคาร จึงมีช่องของ พ.ย. นำหน้าสองช่อง
  const dec = calendarCells(2026, 12)
  assert.equal(dec.length, 42)
  assert.deepEqual(dec[0], { iso: '2026-11-29', y: 2026, m: 11, d: 29, inMonth: false })
  assert.deepEqual(dec[2], { iso: '2026-12-01', y: 2026, m: 12, d: 1, inMonth: true })
  assert.equal(dec[32].iso, '2026-12-31')
  assert.equal(dec[33].inMonth, false)
  assert.equal(dec[41].iso, '2027-01-09')
  assert.equal(dec.filter((cell) => cell.inMonth).length, 31)

  // ก.พ. 2569 เริ่มวันอาทิตย์พอดี: ไม่มีช่องนำหน้า
  const feb = calendarCells(2026, 2)
  assert.deepEqual(feb[0], { iso: '2026-02-01', y: 2026, m: 2, d: 1, inMonth: true })
  assert.equal(feb[27].iso, '2026-02-28')
  assert.equal(feb[28].iso, '2026-03-01')
  assert.equal(feb[28].inMonth, false)

  // ปีอธิกสุรทิน: ก.พ. 2567 (ค.ศ. 2024) มีวันที่ 29
  const leap = calendarCells(2024, 2)
  assert.equal(leap[4].iso, '2024-02-01')
  assert.equal(leap[32].iso, '2024-02-29')
  assert.equal(leap[32].inMonth, true)

  // ช่องที่อยู่ก่อน ค.ศ. 1900 ไม่มีวันที่ให้เลือก
  const first = calendarCells(1900, 1)
  assert.equal(first[0].iso, '')
  assert.equal(first.find((cell) => cell.inMonth).iso, '1900-01-01')

  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2024-03-01', -1), '2024-02-29')
  assert.equal(addDays('2026-12-20', -7), '2026-12-13')
  assert.equal(addDays('1900-01-01', -1), '')
  assert.equal(addDays('bad', 1), '')
  assert.equal(weekdayOf('2026-12-01'), 2)
  assert.equal(weekdayOf('2026-02-01'), 0)
  assert.equal(weekdayOf('bad'), -1)
})

test('เลื่อนเดือนชนวันสิ้นเดือน และไม่ไหลสะสม', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28')
  assert.equal(addMonths('2026-01-31', 2), '2026-03-31')
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29')
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15')
  assert.equal(addMonths('2026-12-15', -1), '2026-11-15')
  assert.equal(addMonths('2026-03-06', 12), '2027-03-06')
  assert.equal(addMonths('bad', 1), '')
})

test('อายุเต็มปี ณ วันทำสัญญา', () => {
  assert.equal(ageOn('1980-03-07', '2026-03-06'), 45)
  assert.equal(ageOn('1980-03-07', '2026-03-07'), 46)
  assert.equal(ageOn('', '2026-03-07'), null)
})

test('เลขบัตรประชาชน: หลักตรวจสอบและรูปแบบ', () => {
  const id = makeId('123456789012')
  assert.equal(id, '1234567890121')
  assert.equal(isValidThaiId(id), true)
  assert.equal(isValidThaiId('1-2345-67890-12-1'), true)
  assert.equal(isValidThaiId('1234567890122'), false)
  assert.equal(isValidThaiId('123456789012'), false)
  assert.equal(formatThaiId('1234567890121'), '1-2345-67890-12-1')
  assert.equal(formatThaiId('1 2345 67890 12 1'), '1-2345-67890-12-1')
})

test('ระยะเวลา เนื้อที่ ที่อยู่ และชื่อ', () => {
  assert.equal(termText(12), '1 ปี')
  assert.equal(termText('18'), '1 ปี 6 เดือน')
  assert.equal(termText(6), '6 เดือน')
  assert.equal(termText(24), '2 ปี')
  assert.equal(termText(0), '')
  assert.equal(areaText({ rai: '2', ngan: '1', wa: '40.90' }), '2 ไร่ 1 งาน 40.9 ตารางวา')
  assert.equal(areaText({ rai: '', ngan: '1', wa: '20.5' }), '0 ไร่ 1 งาน 20.5 ตารางวา')
  assert.equal(areaSqw({ rai: '1', ngan: '2', wa: '30.5' }), 630.5)
  assert.equal(cleanPlace('ต.ตัวอย่าง'), 'ตัวอย่าง')
  assert.equal(localityText({ tambon: 'ต.ตัวอย่าง', amphoe: 'อ.เมืองตัวอย่าง', province: 'จ.นนทบุรี' }), 'ตำบลตัวอย่าง อำเภอเมืองตัวอย่าง จังหวัดนนทบุรี')
  assert.deepEqual(localityParts({ tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี' }), { sub: 'ตำบลตัวอย่าง', district: 'อำเภอเมืองตัวอย่าง', province: 'จังหวัดนนทบุรี' })
  assert.deepEqual(localityParts({ tambon: 'ตัวอย่าง', amphoe: 'ทดสอบ', province: 'กรุงเทพฯ' }), { sub: 'แขวงตัวอย่าง', district: 'เขตทดสอบ', province: 'กรุงเทพมหานคร' })
  assert.deepEqual(localityParts({}), { sub: '', district: '', province: '' })
  assert.equal(
    addressText({ houseNo: '99/1', moo: '3', soi: 'ตัวอย่าง 20', road: 'ถ.ทดสอบ', tambon: 'แขวงตัวอย่าง', amphoe: 'เขตทดสอบ', province: 'กรุงเทพฯ', postcode: '10140' }),
    '99/1 หมู่ที่ 3 ซอยตัวอย่าง 20 ถ.ทดสอบ แขวงตัวอย่าง เขตทดสอบ กรุงเทพมหานคร 10140',
  )
  assert.equal(personName({ prefix: 'นาย', firstName: 'ทดสอบ', lastName: 'ระบบ' }), 'นายทดสอบ ระบบ')
})
