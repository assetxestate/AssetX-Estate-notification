import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildKhaifakContract,
  buildKhaifakSummary,
  caseLabel,
  computeKhaifak,
  contractNumber,
  emptyKhaifakCase,
  khaifakChecklist,
  lineText,
  normalizeKhaifakCase,
  poaGroupAmounts,
  poaGroups,
  poaKeepPhrases,
  poaPowersText,
  td21Values,
  validateKhaifak,
  wordRuns,
} from './landDocs.js'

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
  c.poa = { ...c.poa, attorney: person({ firstName: 'ผู้รับ', lastName: 'มอบอำนาจ', idNo: makeId('120000000003'), idIssueDate: '', idExpiryDate: '' }), writtenAt: 'สำนักงานตัวอย่าง' }
  mutate(c)
  return c
}

const messages = (list) => list.map((item) => item.message).join('\n')

test('สูตรเงินตามงานจริง: สินไถ่ เดือนล่วงหน้า ตารางงวด ค่านายหน้า ยอดสุทธิ', () => {
  const k = computeKhaifak(sampleCase())
  assert.equal(k.ready, true)
  assert.equal(k.monthly, 18_750)
  assert.equal(k.prepaidAmount, 56_250)
  assert.equal(k.interestTotal, 225_000)
  assert.equal(k.installments, 9)
  assert.equal(k.redemption, 1_668_750)
  assert.equal(k.annualRate, 15)
  assert.equal(k.endDate, '2027-03-06')
  assert.equal(k.schedule.length, 9)
  assert.deepEqual(k.schedule[0], { no: 1, date: '2026-07-06', amount: 18_750, remaining: 150_000 })
  assert.equal(k.schedule.at(-1).date, k.endDate)
  assert.equal(k.schedule.at(-1).remaining, 0)
  assert.equal(k.brokerFee, 45_000)
  assert.equal(k.netBeforeLandOffice, 1_398_750)
  assert.equal(k.netToSeller, null)
  assert.equal(computeKhaifak(sampleCase((c) => { c.terms.landOfficeCost = '30,000' })).netToSeller, 1_368_750)
  assert.equal(computeKhaifak(sampleCase((c) => { c.terms.brokerFeeMode = 'amount'; c.terms.brokerFeeValue = '20000' })).brokerFee, 20_000)
})

test('ไม่ชำระล่วงหน้า: สินไถ่รวม 12 เดือน งวดแรกเดือนถัดไป', () => {
  const k = computeKhaifak(sampleCase((c) => { c.terms.price = '3000000'; c.terms.prepaidMonths = '0'; c.terms.ratePerMonth = '1' }))
  assert.equal(k.redemption, 3_360_000)
  assert.equal(k.schedule.length, 12)
  assert.equal(k.schedule[0].date, '2026-04-06')
})

test('ทำสัญญาวันที่ 31: งวดใช้วันสุดท้ายของเดือนโดยไม่ไหล และสัญญาเขียนกำกับ', () => {
  const c = sampleCase((x) => { x.contract.signDate = '2026-01-31'; x.terms.prepaidMonths = '0' })
  const k = computeKhaifak(c)
  assert.deepEqual(k.schedule.slice(0, 4).map((r) => r.date), ['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
  assert.equal(k.endDate, '2027-01-31')
  const v = validateKhaifak(c, { today: '2026-01-01' })
  assert.match(messages(v.warnings), /วันสุดท้ายของเดือน/)
  assert.match(buildKhaifakContract(c, k).clauses[3].text, /หากเดือนใดไม่มีวันที่ดังกล่าว/)
})

test('ดีลตัวอย่างผ่านด่าน ไม่มีข้อผิดพลาด', () => {
  const v = validateKhaifak(sampleCase(), { today: '2026-03-01' })
  assert.deepEqual(v.errors, [])
})

test('ด่านเพดานร้อยละ 15 ต่อปี ระยะเวลา และค่านายหน้าที่ผู้ซื้อฝากได้รับเอง', () => {
  const over = validateKhaifak(sampleCase((c) => { c.terms.ratePerMonth = '1.3' }), { today: '2026-03-01' })
  assert.match(messages(over.errors), /15.6% ต่อปี เกินเพดานร้อยละ 15/)
  const long = validateKhaifak(sampleCase((c) => { c.terms.termMonths = '130' }), { today: '2026-03-01' })
  assert.match(messages(long.errors), /เกิน 10 ปี/)
  const shortCovered = validateKhaifak(sampleCase((c) => { c.terms.termMonths = '6'; c.terms.prepaidMonths = '0'; c.terms.principalAfterMonths = '0'; c.property.use = 'residence' }), { today: '2026-03-01' })
  assert.match(messages(shortCovered.errors), /ต่ำกว่า 1 ปีไม่ได้/)
  const shortOther = validateKhaifak(sampleCase((c) => { c.terms.termMonths = '6'; c.terms.prepaidMonths = '0'; c.terms.principalAfterMonths = '0' }), { today: '2026-03-01' })
  assert.equal(shortOther.errors.length, 0)
  assert.match(messages(shortOther.warnings), /ถือว่าเป็น 1 ปี/)
  const fee = validateKhaifak(sampleCase((c) => { c.terms.feeToBuyer = true }), { today: '2026-03-01' })
  assert.match(messages(fee.errors), /ได้ 18% ต่อปี/)
  const prepaidOver = validateKhaifak(sampleCase((c) => { c.terms.prepaidMonths = '13' }), { today: '2026-03-01' })
  assert.match(messages(prepaidOver.errors), /มากกว่าระยะเวลาสัญญา/)
})

test('ด่านบัตรประชาชน: หลักตรวจสอบ หมดอายุ วันออกบัตร และสัญชาติใส่ศาสนา', () => {
  const badId = validateKhaifak(sampleCase((c) => { c.seller.idNo = '1100000000010' }), { today: '2026-03-01' })
  assert.match(messages(badId.errors), /ผู้ขายฝากผิด \(หลักตรวจสอบไม่ตรง\)/)
  const expired = validateKhaifak(sampleCase((c) => { c.buyer.idExpiryDate = '2026-03-05' }), { today: '2026-03-01' })
  assert.match(messages(expired.errors), /ผู้ซื้อฝากหมดอายุก่อนวันทำสัญญา/)
  const lifetime = validateKhaifak(sampleCase((c) => { c.buyer.idExpiryDate = ''; c.buyer.idLifetime = true }), { today: '2026-03-01' })
  assert.equal(lifetime.errors.length, 0)
  const religion = validateKhaifak(sampleCase((c) => { c.buyer.nationality = 'พุทธ' }), { today: '2026-03-01' })
  assert.match(messages(religion.errors), /ใส่ศาสนา/)
  const sameId = validateKhaifak(sampleCase((c) => { c.buyer.idNo = c.seller.idNo }), { today: '2026-03-01' })
  assert.match(messages(sameId.errors), /เลขบัตรเดียวกัน/)
})

test('คำเตือนข้อกฎหมาย: คู่สมรส และข้อสัญญาที่อาจขัด พ.ร.บ.ขายฝาก 2562', () => {
  const married = validateKhaifak(sampleCase((c) => { c.seller.maritalStatus = 'married' }), { today: '2026-03-01' })
  assert.match(messages(married.warnings), /ม\.1476 \(1\), 1479/)
  assert.match(messages(married.warnings), /เว้นแต่เป็นสินส่วนตัว/)
  const covered = validateKhaifak(sampleCase((c) => { c.property.use = 'agriculture' }), { today: '2026-03-01' })
  assert.match(messages(covered.warnings), /สิทธิไถ่ก่อนครบกำหนด/)
  assert.match(messages(covered.warnings), /ม\.12/)
  const unknown = validateKhaifak(sampleCase((c) => { c.property.use = '' }), { today: '2026-03-01' })
  assert.match(messages(unknown.warnings), /ระบุการใช้ประโยชน์ที่ดิน/)
})

test('โฉนดหลายตำบล: ท.ด.21 แยกฉบับ ต้องใส่ยอดเองและรวมได้เท่าสัญญา', () => {
  const twoTambons = (amounts) => sampleCase((c) => {
    c.property.deeds.push({ deedNo: '99902', landNo: '12', surveyPage: '2223', mapSheet: '', rai: '0', ngan: '1', wa: '0', tambon: 'อีกตำบล', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี' })
    c.poa.amounts = amounts
  })
  const missing = twoTambons({})
  assert.equal(poaGroups(missing).length, 2)
  assert.match(messages(validateKhaifak(missing, { today: '2026-03-01' }).errors), /ใส่ราคาและสินไถ่ของแต่ละฉบับเอง/)

  const keys = poaGroups(missing).map((g) => g.key)
  const ok = twoTambons({ [keys[0]]: { price: '1000000', redemption: '1112500' }, [keys[1]]: { price: '500000', redemption: '556250' } })
  assert.deepEqual(validateKhaifak(ok, { today: '2026-03-01' }).errors, [])
  const amounts = poaGroupAmounts(ok, computeKhaifak(ok))
  assert.deepEqual(amounts.map((g) => [g.price, g.redemption]), [[1_000_000, 1_112_500], [500_000, 556_250]])

  const wrong = twoTambons({ [keys[0]]: { price: '1000000', redemption: '1100000' }, [keys[1]]: { price: '500000', redemption: '556250' } })
  assert.match(messages(validateKhaifak(wrong, { today: '2026-03-01' }).errors), /สินไถ่ใน ท\.ด\.21 ทุกฉบับรวมกันได้ 1,656,250 บาท/)

  const sameTambon = sampleCase((c) => { c.property.deeds.push({ ...c.property.deeds[0], deedNo: '99903', landNo: '13' }) })
  assert.equal(poaGroups(sameTambon).length, 1)
  sameTambon.poa.split = 'deed'
  assert.equal(poaGroups(sameTambon).length, 2)
})

test('ด่านโฉนด: ช่องว่าง เนื้อที่ เลขซ้ำ และวันมอบอำนาจหลังวันทำสัญญา', () => {
  const v = validateKhaifak(sampleCase((c) => {
    c.property.deeds.push({ deedNo: '99901', landNo: '', surveyPage: '', mapSheet: '', rai: '0', ngan: '5', wa: '120', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี' })
    c.poa.date = '2026-03-07'
  }), { today: '2026-03-01' })
  const text = messages(v.errors)
  assert.match(text, /โฉนดแปลงที่ 2: ใส่เลขที่โฉนด เลขที่ดิน และหน้าสำรวจ/)
  assert.match(text, /ช่องงานต้องเป็นจำนวนเต็ม 0–3/)
  assert.match(text, /ช่องตารางวาต้องน้อยกว่า 100/)
  assert.match(text, /เลขที่โฉนดซ้ำ/)
  assert.match(text, /หนังสือมอบอำนาจอยู่หลังวันทำสัญญา/)
})

test('สัญญา: เลขที่ ถ้อยคำเงิน การหักค่าใช้จ่าย และคำที่เคยพิมพ์ผิด', () => {
  const c = sampleCase()
  const k = computeKhaifak(c)
  const doc = buildKhaifakContract(c, k)
  assert.equal(contractNumber(c), '00001/06032569')
  assert.equal(doc.title, 'สัญญาขายฝากที่ดิน')
  assert.equal(doc.dateLong, '6 มีนาคม พ.ศ. 2569')
  assert.equal(doc.madeAt, 'สำนักงานที่ดินจังหวัดนนทบุรี')
  assert.equal(doc.clauses.length, 9)
  assert.equal(doc.parties.length, 2)
  assert.match(doc.parties[0].text, /นายผู้ขาย สมมติ อายุ 50 ปี ถือบัตรประจำตัวประชาชนเลขที่ 1-1000-00000-01-\d ออกบัตรวันที่ 10 ม\.ค\. 2568 บัตรหมดอายุวันที่ 9 ม\.ค\. 2576 อยู่บ้านเลขที่ 10 หมู่ที่ 2 ตำบลตัวอย่าง อำเภอเมืองตัวอย่าง จังหวัดนนทบุรี 11000/)
  assert.match(doc.parties[0].text, /โฉนดที่ดินเลขที่ 99901/)
  assert.match(doc.agreement, /^คู่สัญญาทั้งสองฝ่ายตกลงทำสัญญาฉบับนี้ร่วมกัน/)
  assert.match(doc.clauses[0].items[0].text, /^โฉนดที่ดินเลขที่ 99901 เนื้อที่ 1 ไร่ 2 งาน 30\.5 ตารางวา เลขที่ดิน 11 หน้าสำรวจ 2222 ตำบลตัวอย่าง/)
  assert.match(doc.clauses[1].text, /ในราคา 1,500,000 บาท \(หนึ่งล้านห้าแสนบาทถ้วน\)/)
  assert.match(doc.clauses[1].text, /\(1\) ค่านายหน้า เป็นจำนวนเงิน 45,000 บาท .*\(4\) ค่าภาษีเงินได้/)
  assert.match(doc.clauses[2].text, /1 ปี นับตั้งแต่วันที่ 6 มีนาคม 2569 - 6 มีนาคม 2570/)
  assert.match(doc.clauses[2].text, /1,668,750 บาท \(หนึ่งล้านหกแสนหกหมื่นแปดพันเจ็ดร้อยห้าสิบบาทถ้วน\)/)
  assert.match(doc.clauses[2].text, /ร้อยละ 1\.25 ต่อเดือน \(เดือนละ 18,750 บาท\)/)
  assert.match(doc.clauses[2].text, /ชำระสินไถ่ล่วงหน้า 3 เดือน/)
  assert.match(doc.clauses[3].text, /หลังจากทำสัญญาฉบับนี้ไปแล้ว 6 เดือน.*ทุกวันที่ 6 ของเดือน/)
  assert.match(doc.closing, /ข้อความถูกต้องตรงกันทุกประการ/)
  assert.deepEqual(doc.signatures.map((s) => s.role), ['ผู้ขายฝาก', 'ผู้ซื้อฝาก', 'พยาน'])
  assert.equal(doc.dateSlash, '06 / 03 / 2569')
  const all = JSON.stringify(doc)
  assert.equal(all.includes('ทุกต้อง'), false)
  assert.equal(all.includes('ํา'), false, 'ต้องใช้สระอำแบบตัวเดียว ไม่ใช่นิคหิต + สระอา')
  assert.equal(all.includes('%'), false, 'ใช้คำว่าร้อยละ ไม่ใช้เครื่องหมาย %')
})

// ตำแหน่งขึ้นบรรทัดและตัวหนาตามสัญญาฉบับที่เจ้าของใช้จริง (24 ธ.ค. 2569)
const linesOf = (part) => part.lines.map(lineText)
const boldOf = (part) => part.lines.flat().filter((run) => run.b).map((run) => run.t).join(' ')
const contractOf = (mutate) => {
  const c = sampleCase(mutate)
  return buildKhaifakContract(c, computeKhaifak(c))
}

test('รูปแบบสัญญา: ขึ้นบรรทัดใหม่และตัวหนาตรงจุดเดียวกับฉบับที่ใช้จริง', () => {
  const doc = contractOf()
  const [seller, buyer] = doc.parties
  assert.equal(seller.lines.length, 2)
  assert.equal(linesOf(seller)[1], 'ผู้เป็นเจ้าของที่ดิน โฉนดที่ดินเลขที่ 99901 ซึ่งต่อไปในสัญญานี้จะเรียกว่า “ผู้ขายฝาก” ฝ่ายหนึ่ง')
  assert.equal(boldOf(seller), 'นายผู้ขาย สมมติ โฉนดที่ดินเลขที่ 99901 “ผู้ขายฝาก”')
  assert.equal(linesOf(buyer)[1], 'ซึ่งต่อไปในสัญญานี้จะเรียกว่า “ผู้ซื้อฝาก” อีกฝ่ายหนึ่ง')
  assert.equal(boldOf(buyer), 'นางสาวผู้ซื้อ สมมติ “ผู้ซื้อฝาก”')

  const [one, two, three] = doc.clauses
  assert.match(linesOf(one)[1], /^ซึ่งต่อไปในสัญญานี้จะเรียกว่า “ทรัพย์สิน” ที่ขายฝาก โดยมีรายละเอียด/)
  assert.deepEqual(linesOf(one.items[0]), ['โฉนดที่ดินเลขที่ 99901 เนื้อที่ 1 ไร่ 2 งาน 30.5 ตารางวา เลขที่ดิน 11 หน้าสำรวจ 2222', 'ตำบลตัวอย่าง อำเภอเมืองตัวอย่าง จังหวัดนนทบุรี'])
  // ข้อ 2: ราคา · การชำระเงิน · รายการที่หักข้อละบรรทัด · ปิดท้าย
  assert.equal(boldOf(two), 'ทรัพย์สินในราคา 1,500,000 บาท (หนึ่งล้านห้าแสนบาทถ้วน)')
  assert.deepEqual(linesOf(two).slice(2), [
    '(1) ค่านายหน้า เป็นจำนวนเงิน 45,000 บาท', '(2) ค่าธรรมเนียมการโอนกรรมสิทธิ์', '(3) ค่าอากรแสตมป์', '(4) ค่าภาษีเงินได้หัก ณ ที่จ่าย',
    'และค่าใช้จ่ายอื่นใดที่สำนักงานที่ดินเรียกเก็บ โดย “ผู้ขายฝาก” ยอมรับว่าได้รับเงินสุทธิหลังหักค่าใช้จ่ายครบถ้วนแล้ว',
  ])
  assert.equal(three.lines.length, 1)
  assert.match(boldOf(three), /^เป็นระยะเวลา 1 ปี นับตั้งแต่วันที่ 6 มีนาคม 2569 - 6 มีนาคม 2570 กำหนดสินไถ่ \(รวมสินไถ่ 9 เดือน\) ไว้เป็นจำนวนเงิน 1,668,750 บาท \(/)
  // text ที่ใช้ตรวจถ้อยคำ = ทุกบรรทัดต่อกัน ไม่มีเว้นวรรคซ้อน
  for (const part of [...doc.parties, ...doc.clauses, ...one.items]) {
    assert.equal(part.text, linesOf(part).join(' '))
    assert.doesNotMatch(part.text, / {2}|^ | $/)
  }
})

test('รูปแบบสัญญา: "(รวมสินไถ่ N เดือน)" ตรงกับจำนวนงวดที่รวมในยอดสินไถ่เสมอ', () => {
  for (const [term, prepaid, included] of [['12', '3', 9], ['12', '0', 12], ['24', '6', 18]]) {
    const c = sampleCase((x) => { x.terms.termMonths = term; x.terms.prepaidMonths = prepaid })
    const k = computeKhaifak(c)
    assert.match(buildKhaifakContract(c, k).clauses[2].text, new RegExp(`กำหนดสินไถ่ \\(รวมสินไถ่ ${included} เดือน\\) ไว้เป็นจำนวนเงิน`))
    assert.equal(k.redemption, 1_500_000 + k.monthly * included)
  }
  // ชำระล่วงหน้าครบทุกเดือน: ไม่มีเดือนที่รวมอยู่ในสินไถ่ จึงไม่พิมพ์วงเล็บ
  assert.match(contractOf((x) => { x.terms.termMonths = '3'; x.terms.prepaidMonths = '3' }).clauses[2].text, /และกำหนดสินไถ่ไว้เป็นจำนวนเงิน 1,500,000 บาท/)
})

test('รูปแบบสัญญา: หลายโฉนดเรียงแปลงละสองบรรทัด และใช้หน่วยเนื้อที่แบบเดียวกันทุกแปลง', () => {
  const deed = (over) => ({ deedNo: '99901', landNo: '11', surveyPage: '2222', mapSheet: '', rai: '', ngan: '1', wa: '50', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี', ...over })
  const itemsOf = (...deeds) => contractOf((x) => { x.property.deeds = deeds }).clauses[0].items
  const small = itemsOf(deed(), deed({ deedNo: '99902', ngan: '3', wa: '12.5' }))
  assert.deepEqual(linesOf(small[0]), ['- โฉนดที่ 1 : เลขที่ 99901 เนื้อที่รวม 150 ตารางวา เลขที่ดิน 11 หน้าสำรวจ 2222 ตำบลตัวอย่าง', 'อำเภอเมืองตัวอย่าง จังหวัดนนทบุรี'])
  assert.match(linesOf(small[1])[0], /^- โฉนดที่ 2 : เลขที่ 99902 เนื้อที่รวม 312\.5 ตารางวา/)
  assert.equal(boldOf(small[1]), 'โฉนดที่ 2')
  // มีแปลงตั้งแต่ 1 ไร่: ทุกแปลงเขียน ไร่ งาน ตารางวา
  const mixed = itemsOf(deed({ rai: '2' }), deed({ deedNo: '99902' }))
  assert.match(mixed[0].text, /เนื้อที่ 2 ไร่ 1 งาน 50 ตารางวา/)
  assert.match(mixed[1].text, /เนื้อที่ 0 ไร่ 1 งาน 50 ตารางวา/)
  // บรรทัดแรกยาว (มีเลขระวาง): ตำบลย้ายไปบรรทัดที่สอง ยังเป็นสองบรรทัด
  const long = itemsOf(deed({ rai: '12', mapSheet: '5036 IV 6424-00' }), deed({ deedNo: '99902' }))
  assert.match(linesOf(long[0])[0], /ระวาง 5036 IV 6424-00$/)
  assert.equal(linesOf(long[0])[1], 'ตำบลตัวอย่าง อำเภอเมืองตัวอย่าง จังหวัดนนทบุรี')
})

test('รูปแบบสัญญา: พยานหนึ่งช่องตามฉบับจริง ช่องที่สองพิมพ์เมื่อใส่ชื่อครบสองคน', () => {
  const namesOf = (...witnesses) => contractOf((x) => { x.witnesses = witnesses }).signatures.filter((s) => s.role === 'พยาน').map((s) => s.name)
  assert.deepEqual(namesOf('', ''), [''])
  assert.deepEqual(namesOf('นายพยาน หนึ่ง', ''), ['นายพยาน หนึ่ง'])
  assert.deepEqual(namesOf('', 'นางพยาน สอง'), ['นางพยาน สอง'])
  assert.deepEqual(namesOf('นายพยาน หนึ่ง', 'นางพยาน สอง'), ['นายพยาน หนึ่ง', 'นางพยาน สอง'])
})

test('รูปแบบสัญญา: ชื่อและที่อยู่ตัดบรรทัดได้เฉพาะตรงเว้นวรรค และเลขอยู่กับคำหน้า', () => {
  const pieces = wordRuns('อยู่บ้านเลขที่ 99 หมู่ที่ 1 ตำบลตัวอย่าง จังหวัดนนทบุรี 11000').filter((run) => run.w).map((run) => run.t)
  assert.deepEqual(pieces, ['อยู่บ้านเลขที่ 99', 'หมู่ที่ 1', 'ตำบลตัวอย่าง', 'จังหวัดนนทบุรี 11000'])
  assert.equal(lineText(wordRuns('นายทดสอบ ตัวอย่าง', { b: true })), 'นายทดสอบ ตัวอย่าง')
})

test('สัญญา: ไม่มีค่านายหน้า ไม่ชำระล่วงหน้า และข้อเพิ่มเติม', () => {
  const c = sampleCase((x) => { x.terms.brokerFeeValue = ''; x.terms.prepaidMonths = '0'; x.terms.principalAfterMonths = '0'; x.terms.extraClauses = ['ข้อตกลงทดสอบ', '', 'บรรทัดหนึ่ง\nบรรทัดสอง'] })
  const doc = buildKhaifakContract(c, computeKhaifak(c))
  assert.equal(doc.clauses[1].text.includes('ค่านายหน้า'), false)
  assert.match(doc.clauses[1].text, /\(3\) ค่าภาษีเงินได้/)
  assert.equal(doc.clauses[2].text.includes('ล่วงหน้า'), false)
  assert.match(doc.clauses[3].text, /ชำระได้ตั้งแต่วันทำสัญญาฉบับนี้/)
  assert.equal(doc.clauses.length, 11)
  assert.equal(doc.clauses[9].no, 10)
  assert.equal(doc.clauses[9].text, 'ข้อตกลงทดสอบ')
  assert.deepEqual(linesOf(doc.clauses[10]), ['บรรทัดหนึ่ง', 'บรรทัดสอง'])
})

test('สัญญา: สภาพทรัพย์เลือกถ้อยคำข้อ 6 และข้อ 9', () => {
  const vacant = sampleCase()
  const building = sampleCase((c) => { c.property.kind = 'building'; c.property.buildingText = 'บ้านเดี่ยว 1 หลัง บ้านเลขที่ 10' })
  const tenant = sampleCase((c) => { c.property.kind = 'tenant'; c.property.conditionNote = 'มีผู้เช่ารายเดือน' })
  const docOf = (c) => buildKhaifakContract(c, computeKhaifak(c))
  assert.match(docOf(vacant).clauses[8].text, /ในสภาพเป็นที่ดินว่างเปล่า/)
  assert.equal(docOf(vacant).clauses[5].text.includes('ประกันอัคคีภัย'), false)
  const b = docOf(building)
  assert.equal(b.title, 'สัญญาขายฝากที่ดินพร้อมสิ่งปลูกสร้าง')
  assert.match(b.clauses[0].text, /รวม 1 โฉนด พร้อมสิ่งปลูกสร้างบ้านเดี่ยว 1 หลัง บ้านเลขที่ 10/)
  assert.match(b.clauses[5].text, /ทำประกันอัคคีภัย/)
  assert.match(b.clauses[8].text, /จะไม่ถอดอุปกรณ์ที่ยึดติด/)
  const t = docOf(tenant)
  assert.match(t.clauses[8].text, /ปลอดจากสิทธิการเช่า/)
  assert.deepEqual(t.clauses[0].note, { title: 'สภาพทรัพย์สิน', text: 'มีผู้เช่ารายเดือน' })
  const common = docOf(sampleCase((c) => { c.terms.commonFee = true }))
  assert.match(common.clauses[5].text, /และค่าส่วนกลาง/)
  assert.match(common.clauses[6].text, /ค่าส่วนกลาง ภาษีที่ดินและสิ่งปลูกสร้าง/)
})

test('ใบสรุปยอด: ตารางหักเงิน ตารางดอกเบี้ย ตารางงวด และบัญชีรับชำระ', () => {
  const c = sampleCase()
  const s = buildKhaifakSummary(c, computeKhaifak(c))
  assert.deepEqual(s.net, [
    ['จำนวนยอดขายฝาก', 1_500_000],
    ['หักล่วงหน้า 3 เดือน', 56_250],
    ['หักค่านายหน้า 3%', 45_000],
    ['หักค่าดำเนินการ ณ กรมที่ดิน', null],
    ['จำนวนเงินสุทธิที่ผู้ขายฝากได้รับ', null],
  ])
  assert.deepEqual(s.interest, [
    ['ยอดขายฝาก', 1_500_000],
    ['ดอกเบี้ย 15%/ปี', 225_000],
    ['ชำระล่วงหน้า 3 เดือน', 56_250],
    ['ดอกเบี้ยคงเหลือ 9 เดือน', 168_750],
    ['ชำระดอกเบี้ยเดือนละ', 18_750],
  ])
  assert.equal(s.startRemaining, 168_750)
  assert.equal(s.schedule[0].dateText, '6 ก.ค. 2569')
  assert.equal(s.schedule.at(-1).dateText, '6 มี.ค. 2570')
  assert.match(s.finalNote, /ครบกำหนดไถ่วันที่ 6 มีนาคม 2570 ชำระเงินต้น 1,500,000.00 บาท/)
  assert.deepEqual(s.bank, { name: 'ธนาคารตัวอย่าง', accountName: 'นางสาวผู้ซื้อ สมมติ', accountNo: '000-0-00000-0' })
})

test('ท.ด.21: ผู้มอบอำนาจคือผู้ซื้อฝาก ช่องเลขบัตรทีละหลัก ช่องว่างใส่ขีด และข้อความอำนาจ', () => {
  const c = sampleCase()
  const k = computeKhaifak(c)
  const [group] = poaGroupAmounts(c, k)
  const v = td21Values(c, k, group)
  assert.equal(v.Text6, '99901')
  assert.equal(v.Text2, 'ตัวอย่าง')
  assert.equal(v.Text7, 'นนทบุรี')
  assert.equal(v.Text1, '-')
  assert.equal(v.Text8, 'รับซื้อฝากที่ดิน มีกำหนด 1 ปี')
  assert.deepEqual([v.Text10, v.Text11, v.Text12], ['6', 'มีนาคม', '2569'])
  assert.equal(v.Text13, 'นางสาวผู้ซื้อ สมมติ')
  assert.equal([14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26].map((n) => v[`Text${n}`]).join(''), c.buyer.idNo)
  assert.equal(v.Text27, '40')
  assert.equal(v.Text29, 'ไทย')
  assert.equal(v.Text33, '2')
  assert.equal(v.Text34, '-')
  assert.equal(v.Text39, '-')
  assert.equal(v.Text40, 'นายผู้รับ มอบอำนาจ')
  assert.equal(v.Text71, 'นางสาวผู้ซื้อ สมมติ')
  const powers = poaPowersText(c, k, group)
  assert.match(powers, /^รับซื้อฝากที่ดินแปลงเครื่องหมายข้างบนนี้ มีกำหนด 1 ปี จากนายผู้ขาย สมมติ ในราคา 1,500,000 บาท \(หนึ่งล้านห้าแสนบาทถ้วน\) กำหนดสินไถ่ในราคา 1,668,750 บาท/)
  assert.match(powers, /เป็นตัวแทนของอีกฝ่ายหนึ่งด้วย$/)
})

// เจ้าของสั่ง 24 ธ.ค. 2569: ช่อง ตรอก/ซอย ไม่ต้องระบุ ทั้งผู้มอบอำนาจ (Text34) และผู้รับมอบอำนาจ (Text61)
test('ท.ด.21: ช่อง ตรอก/ซอย พิมพ์ขีดเสมอทั้งสองคน ถนนพิมพ์ตามที่กรอก และสัญญายังพิมพ์ที่อยู่ผู้ซื้อฝากครบ', () => {
  const lane = { village: 'หมู่บ้านตัวอย่าง', soi: 'ซอยตัวอย่าง 9', road: 'ถนนตัวอย่าง' }
  const c = sampleCase((x) => { Object.assign(x.buyer.address, lane); Object.assign(x.poa.attorney.address, lane) })
  const k = computeKhaifak(c)
  const v = td21Values(c, k, poaGroupAmounts(c, k)[0])
  assert.deepEqual([v.Text34, v.Text35], ['-', 'ตัวอย่าง'])
  assert.deepEqual([v.Text61, v.Text62], ['-', 'ตัวอย่าง'])
  assert.match(buildKhaifakContract(c, k).parties[1].text, /อยู่บ้านเลขที่ 10 หมู่บ้านตัวอย่าง หมู่ที่ 2 ซอยตัวอย่าง 9 ถนนตัวอย่าง ตำบลตัวอย่าง/)
})

// เจ้าของขอ 24 ธ.ค. 2569: ใบที่มีสิ่งปลูกสร้างต้องบอกว่าเป็นอะไรและเลขที่เท่าไร ไม่ใช่แค่ "พร้อมสิ่งปลูกสร้าง"
const buildingCase = (text, mutate = () => {}) => {
  const c = sampleCase((x) => { x.property.kind = 'building'; x.property.buildingText = text; mutate(x) })
  const k = computeKhaifak(c)
  const [group] = poaGroupAmounts(c, k)
  return { c, k, powers: poaPowersText(c, k, group), subject: td21Values(c, k, group).Text8, clause1: buildKhaifakContract(c, k).clauses[0].text }
}

test('ท.ด.21 ทรัพย์มีสิ่งปลูกสร้าง: ระบุว่าเป็นอะไรและเลขที่ จากช่องเดียวกับสัญญาข้อ 1', () => {
  const one = buildingCase('อาคารพาณิชย์ 1 ชั้น เลขที่ 10/2')
  assert.match(one.powers, /^รับซื้อฝากที่ดินแปลงเครื่องหมายข้างบนนี้พร้อมอาคารพาณิชย์ 1 ชั้น เลขที่ 10\/2 มีกำหนด 1 ปี จากนายผู้ขาย สมมติ ในราคา 1,500,000 บาท/)
  assert.equal(one.subject, 'รับซื้อฝากที่ดินพร้อมสิ่งปลูกสร้าง มีกำหนด 1 ปี')
  assert.match(one.clause1, /รวม 1 โฉนด พร้อมสิ่งปลูกสร้างอาคารพาณิชย์ 1 ชั้น เลขที่ 10\/2 ซึ่งต่อไป/)
  const two = buildingCase('บ้านเดี่ยว จำนวน 1 หลัง เลขที่ 10', (x) => { x.property.deeds.push({ ...x.property.deeds[0], deedNo: '99902', landNo: '12' }) })
  assert.match(two.powers, /^รับซื้อฝากที่ดินแปลงเครื่องหมายข้างบนนี้ จำนวน 2 แปลง พร้อมบ้านเดี่ยว จำนวน 1 หลัง เลขที่ 10 มีกำหนด/)
  // กรอกคำที่เอกสารเติมให้เองมาด้วย ต้องไม่พิมพ์ซ้ำ
  for (const lead of ['พร้อม', 'สิ่งปลูกสร้าง', 'พร้อมสิ่งปลูกสร้าง', 'พร้อม สิ่งปลูกสร้าง ']) {
    const typed = buildingCase(`${lead}อาคารพาณิชย์ 1 ชั้น เลขที่ 10/2`)
    assert.match(typed.clause1, /โฉนด พร้อมสิ่งปลูกสร้างอาคารพาณิชย์ 1 ชั้น เลขที่ 10\/2 ซึ่งต่อไป/, lead)
    assert.match(typed.powers, /ข้างบนนี้พร้อม(?:สิ่งปลูกสร้าง ?)?อาคารพาณิชย์ 1 ชั้น เลขที่ 10\/2 มีกำหนด/, lead)
  }
})

test('ท.ด.21: คำที่ห้ามตัดคนละบรรทัดมีเลขที่บ้านและกำหนดเวลา แต่ไม่มีตัวเลขโดด ๆ (จะไปตัดกลางจำนวนเงิน)', () => {
  const { c, k } = buildingCase('อาคารพาณิชย์ 12 ชั้น จำนวน 1 คูหา บ้านเลขที่ 10/2')
  const keep = poaKeepPhrases(c, k)
  for (const phrase of ['นายผู้ขาย', 'สมมติ', 'มีกำหนด 1 ปี', 'อาคารพาณิชย์', '12 ชั้น', '1 คูหา', 'บ้านเลขที่ 10/2']) assert.ok(keep.includes(phrase), phrase)
  assert.deepEqual(keep.filter((phrase) => !/[ก-๙]/.test(phrase)), [])
  const vacant = sampleCase((x) => { x.property.buildingText = 'บ้านเลขที่ 10/2' })
  assert.equal(poaKeepPhrases(vacant, computeKhaifak(vacant)).some((phrase) => phrase.includes('10/2')), false)
})

test('ด่านตรวจ: สิ่งปลูกสร้างต้องบอกว่าเป็นอะไร เตือนเมื่อไม่มีเลขที่ และเมื่อ ท.ด.21 แยกหลายฉบับ', () => {
  const gate = (text, mutate) => validateKhaifak(buildingCase(text, mutate).c, { today: '2026-03-01' })
  for (const text of ['', 'สิ่งปลูกสร้าง', 'พร้อมสิ่งปลูกสร้าง']) assert.match(messages(gate(text).errors), /บรรยายสิ่งปลูกสร้างว่าเป็นอะไร/, text)
  const noNumber = gate('บ้านเดี่ยว 2 ชั้น')
  assert.deepEqual(noNumber.errors, [])
  assert.match(messages(noNumber.warnings), /ยังไม่มี "เลขที่ …"/)
  assert.doesNotMatch(messages(gate('บ้านเดี่ยว 2 ชั้น บ้านเลขที่ 10').warnings), /ยังไม่มี "เลขที่|ระบุสิ่งปลูกสร้างเดียวกัน/)
  const otherTambon = (x) => { x.property.deeds.push({ ...x.property.deeds[0], deedNo: '99902', tambon: 'อีกตำบล' }) }
  assert.match(messages(gate('บ้านเดี่ยว เลขที่ 10', otherTambon).warnings), /ท\.ด\.21 ทั้ง 2 ฉบับระบุสิ่งปลูกสร้างเดียวกัน/)
  assert.doesNotMatch(messages(validateKhaifak(sampleCase(otherTambon), { today: '2026-03-01' }).warnings), /ระบุสิ่งปลูกสร้างเดียวกัน/)
})

test('รายการเอกสาร: ตามสถานภาพสมรส การมอบอำนาจ และ พ.ร.บ.ขายฝาก', () => {
  const flat = (c) => khaifakChecklist(c, computeKhaifak(c)).flatMap((s) => s.items).join('\n')
  assert.match(flat(sampleCase((c) => { c.seller.maritalStatus = 'married' })), /ทะเบียนสมรส และหนังสือให้ความยินยอม/)
  assert.match(flat(sampleCase((c) => { c.property.use = 'residence' })), /\(ม\.17\)/)
  assert.equal(flat(sampleCase()).includes('(ม.17)'), false)
  // เจ้าของเตรียมสำเนาของทั้งสองฝ่ายทุกครั้งที่มอบอำนาจ (25 ธ.ค. 2569)
  for (const who of ['ผู้ซื้อฝาก', 'ผู้รับมอบอำนาจ']) assert.match(flat(sampleCase()), new RegExp(`สำเนาบัตรประชาชนและสำเนาทะเบียนบ้านของ${who} ลงชื่อรับรองสำเนาถูกต้อง`))
  const noPoa = flat(sampleCase((c) => { c.poa.enabled = false }))
  assert.equal(noPoa.includes('ท.ด.21'), false)
  assert.equal(noPoa.includes('รับรองสำเนาถูกต้อง'), false)
  assert.match(noPoa, /ทะเบียนบ้านฉบับจริงของผู้ซื้อฝาก/)
})

test('ทำความสะอาดข้อมูลก่อนบันทึก: ตัดคีย์แปลกปลอม จำกัดจำนวน และวันที่ผิดรูป', () => {
  const raw = sampleCase((c) => {
    c.hack = 'x'
    c.seller.idNo = '1-1000-00000-01-x'
    c.seller.birthDate = '2026-02-30'
    c.property.kind = 'castle'
    c.property.deeds = Array.from({ length: 25 }, () => c.property.deeds[0])
    c.terms.extraClauses = Array.from({ length: 12 }, () => 'ข้อ')
    c.poa.split = 'weird'
  })
  const n = normalizeKhaifakCase(raw)
  assert.equal(n.hack, undefined)
  assert.equal(n.seller.idNo, '110000000001')
  assert.equal(n.seller.birthDate, '')
  assert.equal(n.property.kind, 'vacant')
  assert.equal(n.property.deeds.length, 20)
  assert.equal(n.terms.extraClauses.length, 10)
  assert.equal(n.poa.split, 'tambon')
  assert.deepEqual(normalizeKhaifakCase(n), n, 'ทำซ้ำต้องได้ผลเดิม')
  const empty = normalizeKhaifakCase(null)
  assert.equal(empty.property.deeds.length, 1)
  assert.equal(empty.buyer.nationality, 'ไทย')
  assert.equal(empty.poa.enabled, true)
})

test('ป้ายชื่อรายการ', () => {
  assert.equal(caseLabel(sampleCase()), 'ขายฝาก · นายผู้ขาย สมมติ · เมืองตัวอย่าง นนทบุรี · 6 มี.ค. 2569')
  assert.equal(caseLabel(emptyKhaifakCase()), 'ขายฝาก · ยังไม่ระบุผู้ขายฝาก')
})
