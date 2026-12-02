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
  normalizeKhaifakCase,
  poaGroupAmounts,
  poaGroups,
  poaPowersText,
  td21Values,
  validateKhaifak,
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
  assert.match(doc.parties[0], /นายผู้ขาย สมมติ อายุ 50 ปี ถือบัตรประจำตัวประชาชนเลขที่ 1-1000-00000-01-\d ออกบัตรวันที่ 10 ม\.ค\. 2568 บัตรหมดอายุวันที่ 9 ม\.ค\. 2576 อยู่บ้านเลขที่ 10 หมู่ที่ 2 ตำบลตัวอย่าง อำเภอเมืองตัวอย่าง จังหวัดนนทบุรี 11000/)
  assert.match(doc.parties[0], /โฉนดที่ดินเลขที่ 99901/)
  assert.match(doc.clauses[0].items[0], /^โฉนดที่ดินเลขที่ 99901 เนื้อที่ 1 ไร่ 2 งาน 30\.5 ตารางวา เลขที่ดิน 11 หน้าสำรวจ 2222 ตำบลตัวอย่าง/)
  assert.match(doc.clauses[1].text, /ในราคา 1,500,000 บาท \(หนึ่งล้านห้าแสนบาทถ้วน\)/)
  assert.match(doc.clauses[1].text, /\(1\) ค่านายหน้า เป็นจำนวนเงิน 45,000 บาท .*\(4\) ค่าภาษีเงินได้/)
  assert.match(doc.clauses[2].text, /1 ปี นับตั้งแต่วันที่ 6 มีนาคม 2569 - 6 มีนาคม 2570/)
  assert.match(doc.clauses[2].text, /1,668,750 บาท \(หนึ่งล้านหกแสนหกหมื่นแปดพันเจ็ดร้อยห้าสิบบาทถ้วน\)/)
  assert.match(doc.clauses[2].text, /ร้อยละ 1\.25 ต่อเดือน \(เดือนละ 18,750 บาท\)/)
  assert.match(doc.clauses[2].text, /ชำระสินไถ่ล่วงหน้า 3 เดือน/)
  assert.match(doc.clauses[3].text, /หลังจากทำสัญญาฉบับนี้ไปแล้ว 6 เดือน.*ทุกวันที่ 6 ของเดือน/)
  assert.match(doc.closing, /ข้อความถูกต้องตรงกันทุกประการ/)
  assert.deepEqual(doc.signatures.map((s) => s.role), ['ผู้ขายฝาก', 'ผู้ซื้อฝาก', 'พยาน', 'พยาน'])
  assert.equal(doc.dateSlash, '06 / 03 / 2569')
  const all = JSON.stringify(doc)
  assert.equal(all.includes('ทุกต้อง'), false)
  assert.equal(all.includes('ํา'), false, 'ต้องใช้สระอำแบบตัวเดียว ไม่ใช่นิคหิต + สระอา')
  assert.equal(all.includes('%'), false, 'ใช้คำว่าร้อยละ ไม่ใช้เครื่องหมาย %')
})

test('สัญญา: ไม่มีค่านายหน้า ไม่ชำระล่วงหน้า และข้อเพิ่มเติม', () => {
  const c = sampleCase((x) => { x.terms.brokerFeeValue = ''; x.terms.prepaidMonths = '0'; x.terms.principalAfterMonths = '0'; x.terms.extraClauses = ['ข้อตกลงทดสอบ', ''] })
  const doc = buildKhaifakContract(c, computeKhaifak(c))
  assert.equal(doc.clauses[1].text.includes('ค่านายหน้า'), false)
  assert.match(doc.clauses[1].text, /\(3\) ค่าภาษีเงินได้/)
  assert.equal(doc.clauses[2].text.includes('ล่วงหน้า'), false)
  assert.match(doc.clauses[3].text, /ชำระได้ตั้งแต่วันทำสัญญาฉบับนี้/)
  assert.equal(doc.clauses.length, 10)
  assert.equal(doc.clauses[9].no, 10)
  assert.equal(doc.clauses[9].text, 'ข้อตกลงทดสอบ')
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

test('รายการเอกสาร: ตามสถานภาพสมรส การมอบอำนาจ และ พ.ร.บ.ขายฝาก', () => {
  const flat = (c) => khaifakChecklist(c, computeKhaifak(c)).flatMap((s) => s.items).join('\n')
  assert.match(flat(sampleCase((c) => { c.seller.maritalStatus = 'married' })), /ทะเบียนสมรส และหนังสือให้ความยินยอม/)
  assert.match(flat(sampleCase((c) => { c.property.use = 'residence' })), /\(ม\.17\)/)
  assert.equal(flat(sampleCase()).includes('(ม.17)'), false)
  const noPoa = flat(sampleCase((c) => { c.poa.enabled = false }))
  assert.equal(noPoa.includes('ท.ด.21'), false)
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
