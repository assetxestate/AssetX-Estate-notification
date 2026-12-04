import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  BANGKOK_NAME, amphoeOptions, matchOption, placeChange, postcodeFor, postcodeStatus, provinceOptions, resolvePlace, tambonOptions,
} from './placePicker.js'
import { PROVINCES } from './valuationOptions.js'

// ชื่ออำเภอ/ตำบลและรหัสในชุดนี้สมมติขึ้นทั้งหมด (ชื่อจังหวัดเป็นของจริงเพื่อเทสต์การเทียบชื่อจังหวัด)
const GEO = {
  นนทบุรี: {
    ทดสอบใหญ่: ['ทดสอบใต้', 'ทดสอบเหนือ'],
    เมืองตัวอย่าง: ['ตัวอย่าง', 'บางสมมติ'],
  },
  กรุงเทพมหานคร: { พระสมมติ: ['วังสมมติ', 'สวนสมมติ'] },
  กระบี่: { เมืองทดลอง: ['ทดลอง'] },
}
const ZIPS = {
  นนทบุรี: { ทดสอบใหญ่: '11140', เมืองตัวอย่าง: { ตัวอย่าง: '11000', บางสมมติ: '11001' } },
  กรุงเทพมหานคร: { พระสมมติ: '10200' },
  กระบี่: { เมืองทดลอง: '81000' },
}

test('ตัวเลือกแต่ละชั้นมาจากข้อมูล · จังหวัดเรียงตามภาษาไทย · ชื่อแปลกไม่ไปเจอของใน prototype', () => {
  const provinces = provinceOptions(GEO)
  assert.deepEqual([...provinces].sort(), Object.keys(GEO).sort())
  assert.deepEqual(provinces, [...provinces].sort((a, b) => a.localeCompare(b, 'th')))
  assert.deepEqual(amphoeOptions(GEO, 'นนทบุรี'), ['ทดสอบใหญ่', 'เมืองตัวอย่าง'])
  assert.deepEqual(tambonOptions(GEO, 'นนทบุรี', 'เมืองตัวอย่าง'), ['ตัวอย่าง', 'บางสมมติ'])
  assert.deepEqual(amphoeOptions(GEO, 'ไม่มีจังหวัดนี้'), [])
  assert.deepEqual(tambonOptions(GEO, 'นนทบุรี', ''), [])
  assert.deepEqual(amphoeOptions(GEO, 'constructor'), [])
  assert.deepEqual(tambonOptions(GEO, 'constructor', 'name'), [])
  assert.deepEqual(provinceOptions(null), [])
  // แก้ผลที่ได้ต้องไม่แก้ข้อมูลต้นทาง
  tambonOptions(GEO, 'นนทบุรี', 'เมืองตัวอย่าง').push('แทรก')
  assert.deepEqual(GEO['นนทบุรี']['เมืองตัวอย่าง'], ['ตัวอย่าง', 'บางสมมติ'])
})

test('จับค่าที่เก็บไว้กับรายการ: ตรงตัว คำนำหน้า ช่องว่าง กรุงเทพฯ · ไม่ตรง = ว่าง', () => {
  const tambons = ['ตัวอย่าง', 'บางสมมติ']
  assert.equal(matchOption('ตัวอย่าง', tambons), 'ตัวอย่าง')
  assert.equal(matchOption('  ต.ตัวอย่าง ', tambons), 'ตัวอย่าง')
  assert.equal(matchOption('ตำบล บางสมมติ', tambons), 'บางสมมติ')
  assert.equal(matchOption('แขวงบางสมมติ', tambons), 'บางสมมติ')
  assert.equal(matchOption('บาง สมมติ', tambons), 'บางสมมติ')
  assert.equal(matchOption('อ.เมืองตัวอย่าง', ['เมืองตัวอย่าง']), 'เมืองตัวอย่าง')
  assert.equal(matchOption('เขตพระสมมติ', ['พระสมมติ']), 'พระสมมติ')
  assert.equal(matchOption('จ.นนทบุรี', provinceOptions(GEO), { province: true }), 'นนทบุรี')
  for (const bkk of ['กรุงเทพฯ', 'กทม.', 'กทม', 'กรุงเทพ']) {
    assert.equal(matchOption(bkk, provinceOptions(GEO), { province: true }), BANGKOK_NAME, bkk)
  }
  assert.equal(matchOption('กทม.', ['พระสมมติ']), '', 'คำว่ากรุงเทพฯ เทียบเฉพาะช่องจังหวัด')
  assert.equal(matchOption('ตัวอย่างง', tambons), '')
  assert.equal(matchOption('', tambons), '')
  assert.equal(matchOption(null, tambons), '')
  assert.equal(matchOption('ต.', tambons), '')
})

test('resolvePlace เทียบทีละชั้น · ชั้นบนไม่ตรง = ชั้นล่างเทียบไม่ได้ และบอกว่าช่องไหนไม่อยู่ในรายการ', () => {
  assert.deepEqual(resolvePlace(GEO, { province: 'จ.นนทบุรี', amphoe: 'อ.เมืองตัวอย่าง', tambon: 'ต.บางสมมติ' }), {
    province: 'นนทบุรี', amphoe: 'เมืองตัวอย่าง', tambon: 'บางสมมติ',
    offList: { province: false, amphoe: false, tambon: false },
  })
  assert.deepEqual(resolvePlace(GEO, { province: 'นนทบุรี', amphoe: 'เมืองตัวอย่าง', tambon: 'สะกดผิด' }), {
    province: 'นนทบุรี', amphoe: 'เมืองตัวอย่าง', tambon: '',
    offList: { province: false, amphoe: false, tambon: true },
  })
  // ตำบลมีจริงแต่อยู่อีกอำเภอ = ไม่ตรง
  assert.equal(resolvePlace(GEO, { province: 'นนทบุรี', amphoe: 'ทดสอบใหญ่', tambon: 'ตัวอย่าง' }).offList.tambon, true)
  assert.deepEqual(resolvePlace(GEO, { province: 'นนทบุร', amphoe: 'เมืองตัวอย่าง', tambon: '' }), {
    province: '', amphoe: '', tambon: '',
    offList: { province: true, amphoe: true, tambon: false },
  })
  assert.deepEqual(resolvePlace(GEO, {}), {
    province: '', amphoe: '', tambon: '',
    offList: { province: false, amphoe: false, tambon: false },
  })
})

test('รหัสไปรษณีย์: อำเภอรหัสเดียวรู้ได้ตั้งแต่เลือกอำเภอ · อำเภอหลายรหัสต้องรู้ตำบล', () => {
  assert.equal(postcodeFor(ZIPS, 'นนทบุรี', 'ทดสอบใหญ่'), '11140')
  assert.equal(postcodeFor(ZIPS, 'นนทบุรี', 'ทดสอบใหญ่', 'ทดสอบเหนือ'), '11140')
  assert.equal(postcodeFor(ZIPS, 'นนทบุรี', 'เมืองตัวอย่าง'), '')
  assert.equal(postcodeFor(ZIPS, 'นนทบุรี', 'เมืองตัวอย่าง', 'ตัวอย่าง'), '11000')
  assert.equal(postcodeFor(ZIPS, 'นนทบุรี', 'เมืองตัวอย่าง', 'บางสมมติ'), '11001')
  assert.equal(postcodeFor(ZIPS, 'นนทบุรี', 'เมืองตัวอย่าง', 'ไม่มี'), '')
  assert.equal(postcodeFor(ZIPS, 'ไม่มี', 'เมืองตัวอย่าง', 'ตัวอย่าง'), '')
  assert.equal(postcodeFor(ZIPS, 'นนทบุรี', 'เมืองตัวอย่าง', 'constructor'), '')
  assert.equal(postcodeFor(null, 'นนทบุรี', 'ทดสอบใหญ่'), '')
})

test('placeChange: เปลี่ยนชั้นบนล้างชั้นล่าง · เลือกแล้วเติมรหัส · ชั้นบนเขียนเป็นชื่อตามรายการ', () => {
  const legacy = resolvePlace(GEO, { province: 'จ.นนทบุรี', amphoe: 'อ.เมืองตัวอย่าง', tambon: 'ต.ตัวอย่าง' })
  assert.deepEqual(placeChange(ZIPS, legacy, 'province', 'กระบี่'), { province: 'กระบี่', amphoe: '', tambon: '', postcode: '' })
  assert.deepEqual(placeChange(ZIPS, legacy, 'amphoe', 'ทดสอบใหญ่'), { province: 'นนทบุรี', amphoe: 'ทดสอบใหญ่', tambon: '', postcode: '11140' })
  assert.deepEqual(placeChange(ZIPS, legacy, 'amphoe', 'เมืองตัวอย่าง'), { province: 'นนทบุรี', amphoe: 'เมืองตัวอย่าง', tambon: '', postcode: '' })
  assert.deepEqual(placeChange(ZIPS, legacy, 'tambon', 'บางสมมติ'), { province: 'นนทบุรี', amphoe: 'เมืองตัวอย่าง', tambon: 'บางสมมติ', postcode: '11001' })
  // กลับไปที่ "— เลือก —" ของตำบล: อำเภอหลายรหัสจึงไม่มีรหัส
  assert.deepEqual(placeChange(ZIPS, legacy, 'tambon', ''), { province: 'นนทบุรี', amphoe: 'เมืองตัวอย่าง', tambon: '', postcode: '' })
  assert.deepEqual(placeChange(ZIPS, legacy, 'province', ''), { province: '', amphoe: '', tambon: '', postcode: '' })
  // ที่ตั้งโฉนดไม่มีช่องรหัส
  assert.deepEqual(placeChange(ZIPS, legacy, 'tambon', 'ตัวอย่าง', { withPostcode: false }), { province: 'นนทบุรี', amphoe: 'เมืองตัวอย่าง', tambon: 'ตัวอย่าง' })
  assert.deepEqual(placeChange(ZIPS, legacy, 'อื่น', 'x'), {})
})

test('สถานะช่องรหัสไปรษณีย์เทียบกับรหัสของตำบล', () => {
  assert.equal(postcodeStatus('', ''), 'empty')
  assert.equal(postcodeStatus('11000', ''), 'missing')
  assert.equal(postcodeStatus('11000', '1100'), 'format')
  assert.equal(postcodeStatus('', '11o00'), 'format')
  assert.equal(postcodeStatus('', '11000'), 'unknown')
  assert.equal(postcodeStatus('11000', ' 11000 '), 'match')
  assert.equal(postcodeStatus('11000', '11001'), 'differs')
})

test('ข้อมูลจริง: ทุกตำบลใน thaiGeo.json มีรหัสไปรษณีย์ 5 หลัก และสองไฟล์ใช้ชื่อชุดเดียวกัน', () => {
  const geo = JSON.parse(fs.readFileSync(new URL('./thaiGeo.json', import.meta.url), 'utf8'))
  const zips = JSON.parse(fs.readFileSync(new URL('./thaiPostcodes.json', import.meta.url), 'utf8'))
  assert.deepEqual(provinceOptions(geo).slice().sort(), [...PROVINCES].sort(), 'จังหวัดตรงกับรายการของแอป')
  let tambons = 0
  for (const province of Object.keys(geo)) {
    assert.ok(zips[province], province)
    for (const amphoe of amphoeOptions(geo, province)) {
      for (const tambon of tambonOptions(geo, province, amphoe)) {
        tambons += 1
        assert.match(postcodeFor(zips, province, amphoe, tambon), /^\d{5}$/, `${province}/${amphoe}/${tambon}`)
      }
    }
    for (const amphoe of Object.keys(zips[province])) assert.ok(geo[province][amphoe], `${province}/${amphoe}`)
  }
  assert.ok(tambons > 7000, `ตำบลทั้งหมด ${tambons}`)
  // ตัวอย่างที่ตรวจกับรหัสไปรษณีย์ที่ใช้จริงแล้ว
  assert.equal(postcodeFor(zips, 'นนทบุรี', 'เมืองนนทบุรี', 'บางกร่าง'), '11000')
  assert.equal(postcodeFor(zips, BANGKOK_NAME, 'พระนคร', 'พระบรมมหาราชวัง'), '10200')
  assert.equal(matchOption('กทม.', provinceOptions(geo), { province: true }), BANGKOK_NAME)
})
