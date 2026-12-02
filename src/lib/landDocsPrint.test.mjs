import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyKhaifakCase, td21Values, computeKhaifak, poaGroupAmounts } from './landDocs.js'
import { KHAIFAK_DOCS, printableDocs, renderKhaifakPrintHtml } from './landDocsPrint.js'
import { normalizeKhaifakCase, validateKhaifak } from './landDocs.js'
import { TD21_FIELDS, TD21_LABELS, TD21_POWERS } from './td21Fields.js'

// ข้อมูลสมมติทั้งหมด: ชื่อ เลขบัตร เลขโฉนด บัญชี ไม่ใช่ของจริง
function makeId(first12) {
  let sum = 0
  for (let i = 0; i < 12; i += 1) sum += Number(first12[i]) * (13 - i)
  return `${first12}${(11 - (sum % 11)) % 10}`
}

const person = (over = {}) => ({
  prefix: 'นาย', firstName: 'ทดสอบ', lastName: 'ตัวอย่าง',
  idNo: makeId('110000000001'), idIssueDate: '2025-01-10', idExpiryDate: '2033-01-09', idLifetime: false,
  birthDate: '1975-05-05', age: '', ethnicity: 'ไทย', nationality: 'ไทย', father: 'นายพ่อ ตัวอย่าง', mother: 'นางแม่ ตัวอย่าง',
  address: { houseNo: '10', village: '', moo: '2', soi: '', road: '', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี', postcode: '11000' },
  phone: '', maritalStatus: 'single', bank: { name: '', accountName: '', accountNo: '' },
  ...over,
})

function sampleCase(mutate = () => {}) {
  const c = emptyKhaifakCase()
  c.contract = { runningNo: '1', signDate: '2026-03-06', landOffice: 'สำนักงานที่ดินจังหวัดนนทบุรี', madeAt: '' }
  c.seller = person({ firstName: 'ผู้ขาย', lastName: 'สมมติ' })
  c.buyer = person({
    prefix: 'นางสาว', firstName: 'ผู้ซื้อ', lastName: 'สมมติ', idNo: makeId('310000000002'), birthDate: '1985-08-08',
    bank: { name: 'ธนาคารตัวอย่าง', accountName: 'นางสาวผู้ซื้อ สมมติ', accountNo: '000-0-00000-0' },
  })
  c.property = {
    kind: 'vacant', use: 'other', buildingText: '', conditionNote: '',
    deeds: [{ deedNo: '99901', landNo: '11', surveyPage: '2222', mapSheet: '', rai: '1', ngan: '2', wa: '30.5', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี' }],
  }
  c.terms = { ...c.terms, price: '1,500,000', ratePerMonth: '1.25', termMonths: '12', prepaidMonths: '3', principalAfterMonths: '6', brokerFeeMode: 'percent', brokerFeeValue: '3' }
  c.witnesses = ['นายพยาน หนึ่ง', 'นางพยาน สอง']
  c.poa = {
    ...c.poa,
    attorney: person({ firstName: 'ผู้รับ', lastName: 'มอบอำนาจ', idNo: makeId('120000000003'), idIssueDate: '', idExpiryDate: '' }),
    writtenAt: 'สำนักงานตัวอย่าง',
    witnesses: ['นายพยาน หนึ่ง', 'นางพยาน สอง'],
  }
  mutate(c)
  return c
}

const render = (c, docs) => renderKhaifakPrintHtml(c, { docs, today: '2026-03-01', origin: 'https://example.test/' })

test('ทุกช่องที่ td21Values เติมมีตำแหน่งและชื่อช่องบนแบบฟอร์ม และไม่มีตำแหน่งที่ไม่มีค่า', () => {
  const c = normalizeKhaifakCase(sampleCase())
  const k = computeKhaifak(c)
  const [group] = poaGroupAmounts(c, k)
  const values = td21Values(c, k, group)
  assert.deepEqual(Object.keys(values).sort(), Object.keys(TD21_FIELDS).sort())
  for (const name of Object.keys(TD21_FIELDS)) {
    const [left, right, baseline, align] = TD21_FIELDS[name]
    assert.ok(left < right && right <= 540, `${name} อยู่ในเส้นประ`)
    assert.ok(baseline > 150 && baseline < 760, `${name} อยู่ในหน้า`)
    assert.ok(align === 'left' || align === 'center')
    assert.ok(TD21_LABELS[name], `${name} มีชื่อช่อง`)
  }
  assert.equal(TD21_POWERS.lines.length, 4)
})

test('ชุดเต็ม: สัญญา 2 ฉบับ ใบสรุปยอด ท.ด.21 รายการเอกสาร ไม่มีค่าว่างหลุด', () => {
  const html = render(sampleCase(), Object.keys(KHAIFAK_DOCS))
  assert.match(html, /ต้นฉบับ/)
  assert.match(html, /คู่ฉบับ/)
  assert.equal((html.match(/<section class="sheet/g) || []).length, 5)
  assert.match(html, /สรุปยอดขายฝาก/)
  assert.match(html, /รายการเอกสารที่ต้องเตรียม/)
  assert.match(html, /href="https:\/\/example\.test\/forms\/td21-p1\.png"/)
  assert.match(html, /data-label="ตรอก\/ซอย \(ผู้มอบอำนาจ\)"/)
  // เลขบัตรผู้ซื้อฝาก 13 หลัก ช่องละหลัก
  const digits = makeId('310000000002').split('')
  for (const digit of new Set(digits)) assert.match(html, new RegExp(`text-anchor="middle">${digit}</text>`))
  // ข้อความในเอกสาร (ไม่นับสคริปต์) ไม่มี undefined / NaN / null
  const body = html.replace(/<script>[\s\S]*?<\/script>/g, '')
  assert.doesNotMatch(body, /undefined|NaN|null/)
  // เลขบัตรและคำนิยามไม่ถูกตัดบรรทัดกลางคำ
  assert.match(html, /<span class="nw">3-1000-00000-02-1<\/span>/)
  assert.match(html, /<span class="nw">“ผู้ขายฝาก”<\/span>/)
  // ไม่สั่งพิมพ์เอง: ปุ่มพิมพ์ปิดไว้จนจัดหน้าเสร็จ
  assert.match(html, /id="print-btn"[^>]*disabled/)
  assert.doesNotMatch(body, /window\.print\(\)\s*[;)]/)
  // ไฟล์ฟอนต์ของ Google ไม่บล็อกหน้าและสคริปต์จัดหน้า (เน็ตค้างแล้วต้องยังเห็นเอกสารและปุ่มขึ้นใน 6 วินาที)
  const fontLinks = html.match(/<link[^>]*rel="stylesheet"[^>]*>/g) || []
  assert.equal(fontLinks.length, 1)
  assert.match(fontLinks[0], /id="font-css"/)
  assert.match(fontLinks[0], /media="print" onload="this\.media='all'"/)
  assert.match(html, /getElementById\('font-css'\)/)
})

test('ด่านตรวจ: มีข้อที่ต้องแก้ = พิมพ์สัญญา ใบสรุปยอด ท.ด.21 ไม่ได้ แต่รายการเอกสารพิมพ์เป็นร่างได้', () => {
  const broken = sampleCase((c) => { c.seller.idNo = '1234567890122' })
  const gate = validateKhaifak(normalizeKhaifakCase(broken), { today: '2026-03-01' })
  assert.ok(gate.errors.length > 0)
  assert.throws(() => render(broken, ['contract']), /ยังมีข้อที่ต้องแก้/)
  assert.throws(() => render(broken, ['summary', 'checklist']), /ใบสรุปยอด/)
  const html = render(broken, ['checklist'])
  assert.match(html, /ร่าง — ข้อมูลในระบบยังต้องแก้อีก/)
  const list = printableDocs(normalizeKhaifakCase(broken), gate)
  assert.deepEqual(list.filter((item) => item.enabled).map((item) => item.key), ['checklist'])
  assert.equal(list.find((item) => item.key === 'checklist').draft, true)
})

test('ไม่ใช้หนังสือมอบอำนาจ: ขอ ท.ด.21 ไม่ได้ และรายการเอกสารเป็นแบบไปเอง', () => {
  const c = sampleCase((x) => { x.poa.enabled = false })
  assert.throws(() => render(c, ['td21']), /ไม่ได้ใช้หนังสือมอบอำนาจ/)
  const html = render(c, ['contract', 'checklist'])
  assert.doesNotMatch(html, /<svg class="td21"/)
  assert.match(html, /ฝั่งผู้ซื้อฝาก \(ไปเอง\)/)
  assert.throws(() => render(c, []), /เลือกเอกสาร/)
})

test('ข้อความจากผู้ใช้ถูก escape ทุกที่ รวมในแอตทริบิวต์ของ ท.ด.21', () => {
  const c = sampleCase((x) => {
    x.seller.lastName = '<script>alert(1)</script>'
    x.terms.extraClauses = ['ข้อเพิ่ม "ทดสอบ" & <b>ตัวหนา</b>\nบรรทัดสอง']
    x.poa.writtenAt = 'สำนักงาน "ตัวอย่าง" <i>'
  })
  const html = render(c, Object.keys(KHAIFAK_DOCS))
  const body = html.replace(/<script>\(function td21LayoutScript[\s\S]*?<\/script>/, '')
  assert.doesNotMatch(body, /<script>alert/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /ข้อเพิ่ม &quot;ทดสอบ&quot; &amp; &lt;b&gt;ตัวหนา&lt;\/b&gt;<br>บรรทัดสอง/)
  assert.doesNotMatch(html, /<i>/)
})

test('ท.ด.21 หลายฉบับตามตำบล: แต่ละฉบับมีราคาและสินไถ่ของตัวเอง', () => {
  const c = sampleCase((x) => {
    x.property.deeds.push({ deedNo: '99902', landNo: '12', surveyPage: '2223', mapSheet: '', rai: '0', ngan: '3', wa: '10', tambon: 'บางสมมติ', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี' })
    x.poa.amounts = {
      'tambon:นนทบุรี|เมืองตัวอย่าง|ตัวอย่าง': { price: '900,000', redemption: '1,001,250' },
      'tambon:นนทบุรี|เมืองตัวอย่าง|บางสมมติ': { price: '600,000', redemption: '667,500' },
    }
  })
  const html = render(c, ['td21'])
  assert.equal((html.match(/<svg class="td21"/g) || []).length, 2)
  assert.match(html, /ท\.ด\.21 ฉบับที่ 1\/2/)
  assert.match(html, /ในราคา 900,000 บาท \(เก้าแสนบาทถ้วน\)/)
  assert.match(html, /ในราคา 600,000 บาท \(หกแสนบาทถ้วน\)/)
})
