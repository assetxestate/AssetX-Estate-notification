import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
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

const renderRaw = (c, docs) => renderKhaifakPrintHtml(c, { docs, today: '2026-03-01', origin: 'https://example.test/' })
// ถอด <span class="n"> ที่ครอบตัวเลขในสัญญาออก (มีไว้เลือกขนาดตัวเลขของฟอนต์อย่างเดียว) เพื่อตรวจข้อความได้ตรง ๆ
const render = (c, docs) => renderRaw(c, docs).replace(/<span class="n">([^<]*)<\/span>/g, '$1')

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

// ส่วนสัญญาในหน้าพิมพ์ (ไม่รวม CSS และสคริปต์) · สคริปต์ในหน้าต่างแบ่งหน้า A4 และใส่เลขหน้าอีกที ตรวจด้วยเบราว์เซอร์ใน docs/land-docs.md
const contractBodies = (html) => html.match(/<div class="contract">[\s\S]*?<\/section>/g) || []
const textOf = (html) => html.replace(/<\/?(?:span|b)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/[\s\u00a0]+/g, ' ')

test('สัญญาจัดหน้าตามฉบับที่ใช้จริง: ต้นฉบับกับคู่ฉบับต่างกันแค่ป้าย · ฟอนต์ Angsana New มีฟอนต์สำรอง', () => {
  const html = render(sampleCase((x) => { x.witnesses = ['', ''] }), ['contract'])
  const [original, copy] = contractBodies(html)
  assert.equal(contractBodies(html).length, 2)
  assert.match(original, /<div class="copy-label">ต้นฉบับ<\/div>/)
  assert.equal(copy.replace('คู่ฉบับ</div>', 'ต้นฉบับ</div>'), original)
  assert.match(html, /\.contract-sheet \{[^}]*font-family: 'Angsana New', 'Sarabun'/)
  // เรียงตามฉบับจริง: ป้าย ชื่อสัญญา เลขที่ จำนวนคู่สัญญา ทำที่ วันที่ คู่สัญญา ข้อ 1–9 ปิดท้าย ลายมือชื่อคอลัมน์เดียว
  const text = textOf(original)
  const order = ['ต้นฉบับ', 'สัญญาขายฝากที่ดิน', 'สัญญาเลขที่ 00001/06032569', 'คู่สัญญาจำนวน 2 ฉบับ', 'ทำที่ สำนักงานที่ดินจังหวัดนนทบุรี', 'วันที่ 6 มีนาคม พ.ศ. 2569', 'สัญญาฉบับนี้จัดทำขึ้นระหว่าง', 'คู่สัญญาทั้งสองฝ่ายตกลงทำสัญญา',
    'ข้อ 1.)', 'ข้อ 2.)', '(1) ค่านายหน้า', '(4) ค่าภาษีเงินได้หัก ณ ที่จ่าย', 'ข้อ 3.)', 'ข้อ 9.)', 'คู่สัญญาทั้งสองฝ่ายได้อ่านข้อความ', 'ผู้ขายฝาก ( นายผู้ขาย สมมติ ) วันที่ 06 / 03 / 2569', 'ผู้ซื้อฝาก ( นางสาวผู้ซื้อ สมมติ )', 'พยาน ( ) วันที่']
  let at = 0
  for (const part of order) {
    const found = text.indexOf(part, at)
    assert.ok(found >= 0, `ไม่พบ "${part}" ในลำดับที่ควรอยู่`)
    at = found + 1
  }
  assert.equal((original.match(/<div class="sign( witness)?">/g) || []).length, 3)
  // ย่อหน้าปิดท้ายกับลายมือชื่ออยู่ในบล็อกเดียว ไม่แยกหน้ากัน
  assert.match(original, /<div class="end">\s*<p class="closing">[\s\S]*<div class="signs">/)
  // วันที่บนบัตร จำนวนกับหน่วย จำนวนเงินเป็นตัวอักษร และคำประสมไม่ถูกตัดบรรทัดกลาง
  assert.match(original, /<span class="nw">ออกบัตรวันที่ 10 ม\.ค\. 2568<\/span>/)
  assert.match(original, /<span class="nw">1,500,000 บาท<\/span>/)
  assert.match(original, /\(<span class="nw">หนึ่งล้าน<\/span><span class="nw">ห้าแสน<\/span><span class="nw">บาทถ้วน<\/span>\)/)
  for (const word of ['ร้อยละ 1.25', 'ทุกวันที่ 6 ของเดือน', 'ส่งมอบ', 'ค่าใช้จ่าย', 'สินไถ่']) assert.ok(original.includes(`<span class="nw">${word}</span>`), word)
})

test('ตัวเลขในสัญญาใช้ขนาดเดียวกับ Word ทุกตัว โดยไม่แตะแท็กและรหัสอักขระ', () => {
  const [sheet] = contractBodies(renderRaw(sampleCase((x) => { x.terms.extraClauses = ["ข้อ 'เพิ่ม' & 7 วัน"] }), ['contract']))
  assert.match(sheet, /ข้อ &#39;เพิ่ม&#39; &amp; /)
  assert.match(sheet, /<span class="n">1,500,000<\/span> บาท/)
  // เหลือตัวเลขนอก <span class="n"> ไม่ได้เลย (ไม่นับแท็กและรหัสอักขระ)
  const outside = sheet.replace(/<span class="n">[^<]*<\/span>/g, '').replace(/<[^>]*>|&#?\w+;/g, '')
  assert.doesNotMatch(outside, /\d/)
  // เอกสารอื่นไม่ใช้ฟอนต์นี้ จึงไม่ถูกแตะ
  assert.doesNotMatch(renderRaw(sampleCase(), ['summary', 'td21', 'checklist']).replace(/<script>[\s\S]*?<\/script>/g, ''), /class="n"/)
})

test('สคริปต์จัดหน้าในหน้าต่างพิมพ์: แปลภาษาได้ และไม่อ้างตัวแปรของไฟล์นี้', () => {
  const html = renderRaw(sampleCase(), ['contract'])
  const scripts = html.match(/<script>[\s\S]*?<\/script>/g)
  assert.equal(scripts.length, 1)
  const code = scripts[0].slice('<script>'.length, -'</script>'.length)
  assert.doesNotThrow(() => new vm.Script(code))
  assert.match(code, /หน้า <span class="n">\$\{i \+ 1\}<\/span> จาก/)
  for (const name of ['esc(', 'prose(', 'nowrap(', 'lineHtml(', 'contractSheet(', 'TD21_', 'KHAIFAK_DOCS']) assert.equal(code.includes(name), false, name)
})

test('คำแนะนำบนแถบ: สัญญาแบ่งหน้าบนจอแล้ว เอกสารยาวอื่นดูในหน้าต่างพิมพ์', () => {
  const hintOf = (docs) => render(sampleCase(), docs).match(/<span class="hint">([\s\S]*?)<\/span>/)[1]
  assert.match(hintOf(['contract']), /สัญญาบนจอแบ่งหน้าตรงกับกระดาษ$/)
  assert.match(hintOf(['summary']), /100% \(ไม่ย่อให้พอดีหน้า\) · ใบสรุปยอดดูการแบ่งหน้าในหน้าต่างพิมพ์$/)
  assert.match(hintOf(Object.keys(KHAIFAK_DOCS)), /สัญญาบนจอแบ่งหน้าตรงกับกระดาษ · ใบสรุปยอดและรายการเอกสารดูการแบ่งหน้าในหน้าต่างพิมพ์$/)
  assert.doesNotMatch(hintOf(['td21']), /แบ่งหน้า/)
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
  assert.match(html, /ข้อเพิ่ม &quot;ทดสอบ&quot; &amp; &lt;b&gt;ตัวหนา&lt;\/b&gt;<\/p>\s*<p>บรรทัดสอง<\/p>/)
  assert.doesNotMatch(html, /<i>/)
  // คำบรรยายสิ่งปลูกสร้างไปอยู่ในแอตทริบิวต์ข้อความและรายการคำห้ามตัดของ ท.ด.21 ด้วย
  const typed = `บ้าน"><img src=x onerror=alert(1)> เลขที่ 1'"/2`
  const building = render(sampleCase((x) => { x.property.kind = 'building'; x.property.buildingText = typed }), Object.keys(KHAIFAK_DOCS))
  assert.doesNotMatch(building, /<img src=x/)
  assert.match(building, /data-text="[^"<>]*พร้อมบ้าน&quot;&gt;&lt;img src=x[^"<>]*" data-keep="[^"<>]*" data-size=/)
})

test('ท.ด.21 ทรัพย์มีสิ่งปลูกสร้าง: ช่องอำนาจระบุเลขที่ และส่งรายการคำห้ามตัดครบ เรียงคำยาวก่อน', () => {
  const html = render(sampleCase((c) => { c.property.kind = 'building'; c.property.buildingText = 'อาคารพาณิชย์ 1 ชั้น เลขที่ 10/2' }), ['td21'])
  const attr = (name) => html.match(new RegExp(`data-${name}="([^"]*)"`))[1].replace(/&quot;/g, '"')
  assert.match(attr('text'), /ข้างบนนี้พร้อมอาคารพาณิชย์ 1 ชั้น เลขที่ 10\/2 มีกำหนด 1 ปี จาก/)
  const keep = JSON.parse(attr('keep'))
  for (const phrase of ['เลขที่ 10/2', '1 ชั้น', 'มีกำหนด 1 ปี', '1,500,000 บาท', '1,668,750 บาท', 'ผู้รับมอบอำนาจ', 'เจ้าหน้าที่', 'ตลอดจน']) assert.ok(keep.includes(phrase), phrase)
  assert.deepEqual(keep.map((phrase) => phrase.length), keep.map((phrase) => phrase.length).sort((a, b) => b - a))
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
