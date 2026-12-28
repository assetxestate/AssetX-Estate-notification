import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyKhaifakCase, emptyPerson } from './landDocs.js'
import {
  MORTGAGE_FEES, buildMortgageContract, buildMortgageSummary, computeMortgage, emptyMortgageCase, lenderName, mortgageCaseLabel,
  mortgageChecklist, mortgageGroupAmounts, mortgagePowersText, mortgageTd21Values, normalizeMortgageCase, validateMortgage,
} from './landDocsMortgage.js'
import { MORTGAGE_DOCS, printableMortgageDocs, renderMortgagePrintHtml } from './landDocsMortgagePrint.js'
import { caseKind, emptyLandDocCase, landDocCaseLabel, normalizeLandDocCase, validateLandDocCase } from './landDocsKind.js'
import { caseSnapshot, prefillFromLast } from './landDocsDraft.js'
import { certifyText, copyPerson } from './idCopies.js'
import { TD21_FIELDS } from './td21Fields.js'

// ชุดจำนอง (เจ้าของขอ 28 ธ.ค. 2569) · ข้อมูลสมมติทั้งหมด: ชื่อ เลขบัตร เลขทะเบียนบริษัท เลขโฉนด บัญชี ไม่ใช่ของจริง
function makeId(first12) {
  let sum = 0
  for (let i = 0; i < 12; i += 1) sum += Number(first12[i]) * (13 - i)
  return `${first12}${(11 - (sum % 11)) % 10}`
}
const BORROWER_ID = makeId('110000000001')
const LENDER_ID = makeId('310000000002')
const COMPANY_NO = makeId('010555000000')

const person = (over = {}) => ({
  ...emptyPerson(),
  prefix: 'นาย', firstName: 'ทดสอบ', lastName: 'ตัวอย่าง',
  idNo: BORROWER_ID, idIssueDate: '2025-01-10', idExpiryDate: '2033-01-09', idLifetime: false,
  birthDate: '1975-05-05', ethnicity: 'ไทย', nationality: 'ไทย', father: 'นายพ่อ ตัวอย่าง', mother: 'นางแม่ ตัวอย่าง',
  address: { houseNo: '10', village: '', moo: '2', soi: '', road: '', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี', postcode: '11000' },
  maritalStatus: 'single',
  ...over,
})
const deed = (over = {}) => ({ deedNo: '99901', landNo: '11', surveyPage: '2222', mapSheet: '', rai: '1', ngan: '2', wa: '30.5', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี', ...over })

// ผู้ให้กู้บุคคล · ดอกเบี้ยรายเดือน 14.4% · ล่วงหน้า 3 เดือน · ค่านายหน้า 3% (ผู้ให้กู้ไม่ได้รับ)
function sample(mutate = () => {}) {
  const c = emptyMortgageCase()
  c.contract = { signDate: '2026-03-06', landOffice: 'สำนักงานที่ดินจังหวัดนนทบุรี', madeAt: '' }
  c.borrower = person({ firstName: 'ผู้กู้', lastName: 'สมมติ' })
  c.lender.person = person({
    prefix: 'นางสาว', firstName: 'ผู้ให้กู้', lastName: 'สมมติ', idNo: LENDER_ID, birthDate: '1985-08-08',
    bank: { name: 'ธนาคารตัวอย่าง', accountName: 'นางสาวผู้ให้กู้ สมมติ', accountNo: '000-0-00000-0' },
  })
  c.property.deeds = [deed()]
  c.terms = { ...c.terms, principal: '2,000,000', ratePerYear: '14.4', termMonths: '12', prepaidMonths: '3', brokerFeeValue: '3', landOfficeCost: '25,000' }
  c.witnesses = ['นายพยาน หนึ่ง', 'นางพยาน สอง']
  c.poa = { ...c.poa, attorney: person({ firstName: 'ผู้รับ', lastName: 'มอบอำนาจ', idNo: makeId('120000000003'), idIssueDate: '', idExpiryDate: '' }), writtenAt: 'สำนักงานตัวอย่าง', witnesses: ['นายพยาน หนึ่ง', 'นางพยาน สอง'] }
  mutate(c)
  return normalizeMortgageCase(c)
}
// ผู้ให้กู้เป็นบริษัท (สัญญาที่ใช้เงินทุนของบริษัท) · ชำระดอกเบี้ยปีละครั้ง 8%
const companyCase = (mutate = () => {}) => sample((c) => {
  c.lender.type = 'company'
  c.lender.company = {
    name: 'บริษัท ตัวอย่าง จำกัด', regNo: COMPANY_NO, phone: '000-000-0000',
    address: { houseNo: '1', village: '', moo: '', soi: '', road: 'ถนนตัวอย่าง', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี', postcode: '11000' },
    director: person({ firstName: 'กรรมการ', lastName: 'สมมติ', idNo: makeId('130000000004') }),
    bank: { name: 'ธนาคารตัวอย่าง', accountName: 'บริษัท ตัวอย่าง จำกัด', accountNo: '111-1-11111-1' },
  }
  c.terms.ratePerYear = '8'
  c.terms.interestPeriod = 'yearly'
  c.terms.brokerFeeValue = ''
  mutate(c)
})
const messages = (list) => list.map((item) => item.message).join('\n')
const visibleText = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ')

// ---------- คำนวณ ----------

test('ดอกเบี้ยรายเดือน: เดือนละ = เงินต้น × อัตรา ÷ 12 · ล่วงหน้า 3 เดือนหักวันทำสัญญา · งวดแรกเดือนที่ 4 · งวดสุดท้ายวันครบกำหนด', () => {
  const k = computeMortgage(sample())
  assert.equal(k.ready, true)
  assert.equal(k.monthly, 24000)
  assert.equal(k.monthlyRate, 1.2)
  assert.equal(k.prepaidAmount, 72000)
  assert.equal(k.interestTotal, 288000)
  assert.equal(k.interestRemaining, 216000)
  assert.equal(k.installments, 9)
  assert.equal(k.schedule[0].date, '2026-07-06')
  assert.equal(k.schedule[0].months, 1)
  assert.equal(k.schedule[0].amount, 24000)
  assert.equal(k.schedule.at(-1).date, '2027-03-06')
  assert.equal(k.schedule.at(-1).remaining, 0)
  assert.equal(k.endDate, '2027-03-06')
  // เงินที่ผู้กู้ได้รับ = เงินกู้ − ดอกเบี้ยล่วงหน้า − ค่านายหน้า − ค่าดำเนินการที่ดิน
  assert.equal(k.brokerFee, 60000)
  assert.equal(k.netBeforeLandOffice, 1868000)
  assert.equal(k.netToBorrower, 1843000)
  // ค่านายหน้าที่ผู้ให้กู้ไม่ได้รับไม่นับเป็นดอกเบี้ย
  assert.equal(k.effectiveAnnualRate, 14.4)
})

test('ดอกเบี้ยรายปี: ล่วงหน้า 3 เดือน = งวดแรกครบ 1 ปีชำระ 9 เดือน · ปีไม่เต็มคิดตามเดือน · อัตราต่อเดือนหารไม่ลงตัวไม่พิมพ์', () => {
  const k = computeMortgage(companyCase())
  assert.equal(k.yearly, 160000)
  assert.equal(k.prepaidAmount, 40000)
  assert.deepEqual(k.schedule.map((row) => [row.date, row.months, row.amount]), [['2027-03-06', 9, 120000]])
  assert.equal(k.monthlyRate, null)
  assert.equal(k.netToBorrower, 2000000 - 40000 - 25000)

  const longer = computeMortgage(companyCase((c) => { c.terms.termMonths = '18'; c.terms.prepaidMonths = '0' }))
  assert.deepEqual(longer.schedule.map((row) => [row.date, row.months, row.amount]), [['2027-03-06', 12, 160000], ['2027-09-06', 6, 80000]])
  const gate = validateMortgage(companyCase((c) => { c.terms.termMonths = '18'; c.terms.prepaidMonths = '0' }), { today: '2026-03-01' })
  assert.match(messages(gate.notes), /ไม่ครบปี/)
})

test('ค่าจดทะเบียนจำนองและอากรโดยประมาณ: ร้อยละ 1 ไม่เกิน 200,000 · อากร 1 บาททุก 2,000 ไม่เกิน 10,000 · คู่ฉบับ ค่าคำขอ ค่ามอบอำนาจ', () => {
  assert.deepEqual(computeMortgage(sample()).fees, { registration: 20000, stamp: 1000, duplicate: 5, requests: 5, poa: 20, total: 21030, documents: 1 })
  const big = computeMortgage(sample((c) => { c.terms.principal = '30,000,000' })).fees
  assert.equal(big.registration, MORTGAGE_FEES.registrationCap)
  assert.equal(big.stamp, MORTGAGE_FEES.stampCap)
  // เศษของ 2,000 บาทคิดเป็น 1 บาท
  assert.equal(computeMortgage(sample((c) => { c.terms.principal = '2,001,000' })).fees.stamp, 1001)
})

// ---------- ด่านตรวจ ----------

test('ด่านตรวจ: ข้อมูลครบผ่าน · เกินร้อยละ 15 ต่อปีพิมพ์ไม่ได้ (ร้อยละ 15 พอดีผ่าน)', () => {
  const ok = validateMortgage(sample(), { today: '2026-03-01' })
  assert.deepEqual(ok.errors, [])
  const over = validateMortgage(sample((c) => { c.terms.ratePerYear = '15.5' }), { today: '2026-03-01' })
  assert.match(messages(over.errors), /เกินเพดานร้อยละ 15 ต่อปี.*ม\.654.*พ\.ศ\. 2560 ม\.4/)
  const atCap = validateMortgage(sample((c) => { c.terms.ratePerYear = '15'; c.terms.penaltyRatePerYear = '0' }), { today: '2026-03-01' })
  assert.deepEqual(atCap.errors, [])
})

test('ด่านตรวจ: ค่านายหน้าที่ผู้ให้กู้ได้เอง และค่าธรรมเนียมของผู้ให้กู้ นับเป็นดอกเบี้ยแฝงรวมในเพดาน', () => {
  const broker = validateMortgage(sample((c) => { c.terms.feeToLender = true }), { today: '2026-03-01' })
  assert.equal(broker.computed.effectiveAnnualRate, 17.4)
  assert.match(messages(broker.errors), /ดอกเบี้ยแฝง.*17\.4% ต่อปี/)
  const fee = validateMortgage(sample((c) => { c.terms.ratePerYear = '14'; c.terms.brokerFeeValue = ''; c.terms.lenderFee = '30,000' }), { today: '2026-03-01' })
  assert.equal(fee.computed.effectiveAnnualRate, 15.5)
  assert.match(messages(fee.errors), /ดอกเบี้ยแฝง/)
  // ผู้ให้กู้ไม่ได้รับค่านายหน้า: ไม่นับ แต่บอกให้รู้
  const notCounted = validateMortgage(sample(), { today: '2026-03-01' })
  assert.match(messages(notCounted.notes), /ค่านายหน้าไม่นับในเพดาน 15%/)
  // บริษัทมีค่านายหน้าแต่ไม่ได้ติ๊ก: เตือนให้ตัดสินใจ
  const company = validateMortgage(companyCase((c) => { c.terms.brokerFeeValue = '2' }), { today: '2026-03-01' })
  assert.match(messages(company.warnings), /ผู้ให้กู้เป็นบริษัทและมีค่านายหน้า/)
})

test('ด่านตรวจ: เบี้ยปรับรวมดอกเบี้ยเกินร้อยละ 15 = เตือนพร้อมข้อยกเว้น (ม.383 ม.654 ม.655) ไม่บล็อก · ไม่มีเบี้ยปรับ = ไม่มีข้อเบี้ยปรับ', () => {
  const gate = validateMortgage(sample(), { today: '2026-03-01' })
  assert.match(messages(gate.warnings), /เบี้ยปรับร้อยละ 3 ต่อปี.*17\.4 ต่อปี.*ม\.383.*ม\.654.*ม\.655/)
  const none = sample((c) => { c.terms.penaltyRatePerYear = '0' })
  assert.doesNotMatch(messages(validateMortgage(none, { today: '2026-03-01' }).warnings), /เบี้ยปรับ/)
  assert.equal(buildMortgageContract(none, computeMortgage(none)).clauses.some((clause) => clause.text.includes('เบี้ยปรับกรณีผิดนัด')), false)
})

test('ด่านตรวจ: ผู้กู้จดทะเบียนสมรส = เตือนเรื่องความยินยอมของคู่สมรสพร้อมข้อยกเว้นและกำหนดเวลา · ไม่ระบุ = เตือนให้ระบุ', () => {
  const married = validateMortgage(sample((c) => { c.borrower.maritalStatus = 'married' }), { today: '2026-03-01' })
  const text = messages(married.warnings)
  assert.match(text, /โดยทั่วไปถ้าที่ดินเป็นสินสมรส/)
  assert.match(text, /ม\.1476 \(1\), 1479/)
  assert.match(text, /เว้นแต่เป็นสินส่วนตัว/)
  assert.match(text, /1 ปีนับแต่รู้เหตุ หรือ 10 ปี.*ม\.1480/)
  const unknown = validateMortgage(sample((c) => { c.borrower.maritalStatus = '' }), { today: '2026-03-01' })
  assert.match(messages(unknown.warnings), /ระบุสถานภาพสมรสของผู้กู้/)
  // รายการเอกสาร: ต้องมีหนังสือยินยอมของคู่สมรส
  const married2 = sample((c) => { c.borrower.maritalStatus = 'married' })
  const items = mortgageChecklist(married2, computeMortgage(married2)).flatMap((section) => section.items).join('\n')
  assert.match(items, /หนังสือให้ความยินยอมของคู่สมรส/)
})

test('ด่านตรวจ: บัตรหมดอายุ เลขบัตรผิด เลขบัตรซ้ำกัน และสัญญากู้เงินไม่บังคับวันออกบัตร', () => {
  const expired = validateMortgage(sample((c) => { c.borrower.idExpiryDate = '2026-03-01' }), { today: '2026-03-01' })
  assert.match(messages(expired.errors), /บัตรประชาชนของผู้กู้หมดอายุก่อนวันทำสัญญา/)
  const wrong = validateMortgage(sample((c) => { c.borrower.idNo = BORROWER_ID.slice(0, 12) + String((Number(BORROWER_ID[12]) + 1) % 10) }), { today: '2026-03-01' })
  assert.match(messages(wrong.errors), /เลขบัตรประชาชนของผู้กู้ผิด/)
  const same = validateMortgage(sample((c) => { c.lender.person.idNo = BORROWER_ID }), { today: '2026-03-01' })
  assert.match(messages(same.errors), /ผู้กู้และผู้ให้กู้เป็นเลขบัตรเดียวกัน/)
  const noIssue = validateMortgage(sample((c) => { c.borrower.idIssueDate = ''; c.lender.person.idIssueDate = '' }), { today: '2026-03-01' })
  assert.doesNotMatch(messages(noIssue.errors), /วันออกบัตร/)
})

test('ด่านตรวจผู้ให้กู้เป็นบริษัท: เลขทะเบียนนิติบุคคล 13 หลักพร้อมหลักตรวจสอบ ที่ตั้ง และกรรมการผู้ลงนาม', () => {
  assert.deepEqual(validateMortgage(companyCase(), { today: '2026-03-01' }).errors, [])
  const short = validateMortgage(companyCase((c) => { c.lender.company.regNo = COMPANY_NO.slice(0, 12) }), { today: '2026-03-01' })
  assert.match(messages(short.errors), /เลขทะเบียนนิติบุคคลต้องมี 13 หลัก/)
  const bad = validateMortgage(companyCase((c) => { c.lender.company.regNo = COMPANY_NO.slice(0, 12) + String((Number(COMPANY_NO[12]) + 1) % 10) }), { today: '2026-03-01' })
  assert.match(messages(bad.errors), /เลขทะเบียนนิติบุคคลผิด/)
  const noDirector = validateMortgage(companyCase((c) => { c.lender.company.director = emptyPerson() }), { today: '2026-03-01' })
  assert.match(messages(noDirector.errors), /กรรมการผู้มีอำนาจลงนามแทนบริษัท/)
  const noAddress = validateMortgage(companyCase((c) => { c.lender.company.address.houseNo = '' }), { today: '2026-03-01' })
  assert.match(messages(noAddress.errors), /ที่ตั้งสำนักงานของบริษัท/)
})

test('ด่านตรวจ: มีข้อที่ต้องแก้ = พิมพ์สัญญา ใบสรุปยอด ท.ด.21 ไม่ได้ แต่รายการเอกสารพิมพ์เป็นร่างได้ · ไม่มอบอำนาจ = ไม่มี ท.ด.21', () => {
  const broken = sample((c) => { c.terms.ratePerYear = '20' })
  const gate = validateMortgage(broken, { today: '2026-03-01' })
  const list = printableMortgageDocs(broken, gate)
  assert.deepEqual(list.map((doc) => [doc.key, doc.enabled, doc.draft]), [['contract', false, false], ['summary', false, false], ['td21', false, false], ['checklist', true, true]])
  assert.throws(() => renderMortgagePrintHtml(broken, { docs: ['contract'], today: '2026-03-01' }), /ยังมีข้อที่ต้องแก้/)
  assert.doesNotThrow(() => renderMortgagePrintHtml(broken, { docs: ['checklist'], today: '2026-03-01' }))
  const self = sample((c) => { c.poa.enabled = false })
  const selfList = printableMortgageDocs(self, validateMortgage(self, { today: '2026-03-01' }))
  assert.equal(selfList.find((doc) => doc.key === 'td21').enabled, false)
  assert.match(mortgageChecklist(self, computeMortgage(self))[1].title, /ไปเอง/)
})

test('ด่านตรวจ ท.ด.21 หลายฉบับ (โฉนดต่างตำบล): ต้องใส่วงเงินแต่ละฉบับเอง · รวมไม่เท่าเงินกู้ = เตือน · ค่าจดทะเบียนคิดรายฉบับ', () => {
  const two = (amounts) => sample((c) => {
    c.property.deeds = [deed(), deed({ deedNo: '99902', landNo: '12', tambon: 'ตัวอย่างสอง' })]
    c.poa.amounts = amounts
  })
  const empty = validateMortgage(two({}), { today: '2026-03-01' })
  assert.match(messages(empty.errors), /ใส่วงเงินจำนองของแต่ละฉบับเอง/)
  const c = two({})
  const keys = mortgageGroupAmounts(c, computeMortgage(c)).map((g) => g.key)
  const filled = two({ [keys[0]]: { amount: '1,200,000' }, [keys[1]]: { amount: '800,000' } })
  const ok = validateMortgage(filled, { today: '2026-03-01' })
  assert.doesNotMatch(messages(ok.errors), /วงเงินจำนอง/)
  assert.doesNotMatch(messages(ok.warnings), /รวมกันได้/)
  assert.equal(ok.computed.fees.registration, 12000 + 8000)
  assert.equal(ok.computed.fees.documents, 2)
  const short = validateMortgage(two({ [keys[0]]: { amount: '1,000,000' }, [keys[1]]: { amount: '800,000' } }), { today: '2026-03-01' })
  assert.match(messages(short.warnings), /รวมกันได้ 1,800,000 บาท ไม่เท่ากับเงินกู้ 2,000,000 บาท/)
})

// ---------- สัญญากู้เงิน ----------

test('สัญญากู้เงิน: เลขข้อเรียงตามที่มี · อัตราต่อปีและต่อเดือน · ข้อหลักประกันมีโฉนดครบ · ลายมือชื่อ 4 ช่อง', () => {
  const c = sample()
  const contract = buildMortgageContract(c, computeMortgage(c))
  assert.equal(contract.title, 'สัญญากู้เงิน')
  assert.equal(contract.copies, 2)
  assert.equal(contract.madeAt, 'สำนักงานที่ดินจังหวัดนนทบุรี')
  const starts = contract.clauses.map((clause) => clause.text.slice(0, 6))
  assert.deepEqual(starts, ['ข้อ 1.', 'ข้อ 2.', 'ข้อ 3.', 'ข้อ 4.', 'ข้อ 5.', 'ข้อ 6.', 'ข้อ 7.'])
  assert.match(contract.clauses[0].text, /2,000,000 บาท \(สองล้านบาทถ้วน\)/)
  assert.match(contract.clauses[1].text, /ร้อยละ 14\.40 ต่อปี \(1\.20% ต่อเดือน\)/)
  assert.match(contract.clauses[3].text, /ดอกเบี้ยงวดแรกล่วงหน้าเป็นระยะเวลา 3 เดือน/)
  assert.match(contract.clauses[4].text, /โฉนดที่ดินเลขที่ 99901 เลขที่ดิน 11 หน้าสำรวจ 2222/)
  assert.deepEqual(contract.signatures.map((s) => s.role), ['ผู้กู้', 'ผู้ให้กู้', 'พยาน', 'พยาน'])
  assert.equal(contract.signatures[1].name, 'นางสาวผู้ให้กู้ สมมติ')

  // ไม่มีดอกเบี้ยล่วงหน้า: ข้อหลักประกันเลื่อนเป็นข้อ 4 · ปีละครั้งไม่มีอัตราต่อเดือน
  const yearly = companyCase((x) => { x.terms.prepaidMonths = '0' })
  const loan = buildMortgageContract(yearly, computeMortgage(yearly))
  assert.match(loan.clauses[3].text, /^ข้อ 4\. เพื่อเป็นประกันการชำระหนี้/)
  assert.match(loan.clauses[1].text, /ร้อยละ 8\.00 ต่อปี ของเงินต้นคงค้าง/)
  assert.match(loan.clauses[2].text, /ชำระดอกเบี้ยเป็นรายปี/)
})

test('สัญญากู้เงิน ผู้ให้กู้เป็นบริษัท: "บริษัท … โดย … ผู้มีอำนาจกระทำการแทนบริษัท" · โอนเงิน · หลายโฉนดขึ้นบรรทัดละแปลง', () => {
  const c = companyCase((x) => {
    x.terms.paymentMethod = 'transfer'
    x.property.deeds = [deed(), deed({ deedNo: '99902', landNo: '12' })]
  })
  const contract = buildMortgageContract(c, computeMortgage(c))
  const lender = contract.parties[1].map((run) => (typeof run === 'string' ? run : run.t)).join('')
  assert.match(lender, /^ขอทำหนังสือฉบับนี้ให้ไว้แก่ บริษัท ตัวอย่าง จำกัด โดย นายกรรมการ สมมติ ผู้มีอำนาจกระทำการแทนบริษัทตามหนังสือรับรองนิติบุคคล สำนักงานตั้งอยู่เลขที่ 1/)
  assert.equal(lenderName(c), 'บริษัท ตัวอย่าง จำกัด โดย นายกรรมการ สมมติ')
  assert.match(contract.clauses[0].text, /โดยโอนเข้าบัญชีของผู้กู้/)
  const pledge = contract.clauses.find((clause) => clause.text.includes('เพื่อเป็นประกันการชำระหนี้'))
  assert.match(pledge.text, /จำนวน 2 โฉนด/)
  assert.deepEqual(pledge.paragraphs.slice(1).map((p) => p.level), [1, 1])
  assert.match(pledge.text, /แปลงที่ 1 โฉนดที่ดินเลขที่ 99901.*แปลงที่ 2 โฉนดที่ดินเลขที่ 99902/)
})

// ---------- ท.ด.21 ----------

test('ท.ด.21 นิติกรรมจำนอง: ใช้ช่องเดิมของแบบฟอร์มครบทุกช่อง · ผู้มอบอำนาจ = ผู้ให้กู้ · ช่องอำนาจเขียนวงเงิน ดอกเบี้ย และหลักฐานการกู้ยืม', () => {
  for (const c of [sample(), companyCase()]) {
    const k = computeMortgage(c)
    const [group] = mortgageGroupAmounts(c, k)
    const values = mortgageTd21Values(c, k, group)
    assert.deepEqual(Object.keys(values).sort(), Object.keys(TD21_FIELDS).sort())
    assert.equal(values.Text8, 'รับจำนองที่ดิน')
  }
  const c = sample()
  const k = computeMortgage(c)
  const [group] = mortgageGroupAmounts(c, k)
  const values = mortgageTd21Values(c, k, group)
  assert.equal(values.Text13, 'นางสาวผู้ให้กู้ สมมติ')
  assert.equal(values.Text71, 'นางสาวผู้ให้กู้ สมมติ')
  const powers = mortgagePowersText(c, k, group)
  assert.equal(powers, 'รับจำนองที่ดินแปลงเครื่องหมายข้างบนนี้ จำนองด้วยทั้งสิ้น ในวงเงิน 2,000,000 บาท (สองล้านบาทถ้วน) '
    + 'ดอกเบี้ยร้อยละ 14.4 ต่อปี ชำระดอกเบี้ยเดือนละครั้ง และหักชำระดอกเบี้ยงวดแรกล่วงหน้า 3 เดือน เพื่อประกันหนี้เงินกู้ของนายผู้กู้ สมมติ '
    + 'และให้ถือสัญญาจำนองเป็นหลักฐานการกู้ยืมเงินด้วย และเป็นตัวแทนของอีกฝ่ายหนึ่ง ตลอดจนให้ถ้อยคำต่าง ๆ ต่อพนักงานเจ้าหน้าที่')
})

test('ท.ด.21 ผู้ให้กู้เป็นบริษัท: ชื่อบริษัทโดยกรรมการ · เลขทะเบียนนิติบุคคลในช่องเลขบัตร · ปีละครั้งบอกวันที่ · มีสิ่งปลูกสร้างครอบถึงที่มีขึ้นภายหน้า', () => {
  const c = companyCase((x) => { x.property.kind = 'building'; x.property.buildingText = 'บ้านเดี่ยว 2 ชั้น จำนวน 1 หลัง เลขที่ 9/9' })
  const k = computeMortgage(c)
  const [group] = mortgageGroupAmounts(c, k)
  const values = mortgageTd21Values(c, k, group)
  assert.equal(values.Text8, 'รับจำนองที่ดินพร้อมสิ่งปลูกสร้าง')
  assert.equal(values.Text13, 'บริษัท ตัวอย่าง จำกัด โดย นายกรรมการ สมมติ (กรรมการบริษัท)')
  assert.equal(Array.from({ length: 13 }, (_, i) => values[`Text${14 + i}`]).join(''), COMPANY_NO)
  assert.equal(values.Text29, 'ไทย')
  assert.equal(values.Text71, 'นายกรรมการ สมมติ')
  const powers = mortgagePowersText(c, k, group)
  assert.match(powers, /พร้อมสิ่งปลูกสร้างที่มีอยู่แล้ว \(บ้านเดี่ยว 2 ชั้น จำนวน 1 หลัง เลขที่ 9\/9\) และที่จะมีขึ้นในภายภาคหน้า/)
  assert.match(powers, /ชำระดอกเบี้ยปีละครั้ง ทุกวันที่ 6 มีนาคม และหักชำระดอกเบี้ยงวดแรกล่วงหน้า 3 เดือน/)
  // ที่ดินเปล่า: บอกข้อยกเว้นของ ม.719 ให้รู้
  assert.match(messages(validateMortgage(companyCase(), { today: '2026-03-01' }).notes), /ม\.719/)
})

// ---------- ใบสรุปยอด รายการเอกสาร หน้าพิมพ์ ----------

test('ใบสรุปยอดจำนอง: ยอดสุทธิของผู้กู้ · ดอกเบี้ยทั้งสัญญา · ตารางงวด · บัญชีรับชำระของผู้ให้กู้', () => {
  const c = sample()
  const summary = buildMortgageSummary(c, computeMortgage(c))
  assert.equal(summary.title, 'สรุปยอดจำนอง')
  assert.equal(summary.partyLabel, 'ผู้กู้')
  assert.deepEqual(summary.net, [
    ['จำนวนยอดจำนอง', 2000000], ['หักดอกเบี้ยล่วงหน้า 3 เดือน', 72000], ['หักค่านายหน้า 3%', 60000],
    ['หักค่าดำเนินการ ณ กรมที่ดิน', 25000], ['จำนวนเงินสุทธิที่ผู้กู้ได้รับ', 1843000],
  ])
  assert.deepEqual(summary.interest.at(-1), ['ชำระดอกเบี้ยเดือนละ', 24000])
  assert.equal(summary.schedule.length, 9)
  assert.equal(summary.bank.accountNo, '000-0-00000-0')
  const yearly = companyCase()
  assert.deepEqual(buildMortgageSummary(yearly, computeMortgage(yearly)).interest.at(-1), ['ชำระดอกเบี้ยปีละ (ปีเต็ม)', 160000])
})

test('หน้าพิมพ์ชุดจำนองครบ 4 อย่าง: สัญญา 2 ฉบับ ใบสรุปยอด ท.ด.21 รายการเอกสาร · ไม่มีคำของชุดขายฝากหรือค่าว่างหลุด · ข้อความถูก escape', () => {
  const c = sample((x) => { x.borrower.lastName = 'สมมติ<b>' })
  const html = renderMortgagePrintHtml(c, { docs: Object.keys(MORTGAGE_DOCS), today: '2026-03-01', origin: 'https://example.test/' })
  const text = visibleText(html)
  assert.equal((html.match(/class="copy-label">/g) || []).length, 2)
  assert.match(html, /ต้นฉบับ/)
  assert.match(html, /คู่ฉบับ/)
  assert.match(html, /data-images="https:\/\/example\.test\/forms\/td21-p1\.png"/)
  assert.match(text, /สรุปยอดจำนอง/)
  assert.match(text, /ช่องทางชำระดอกเบี้ย/)
  for (const word of ['ผู้ขายฝาก', 'ผู้ซื้อฝาก', 'สินไถ่', 'undefined', 'NaN', 'null']) assert.equal(text.includes(word), false, word)
  assert.equal(html.includes('สมมติ<b>'), false)
  assert.match(html, /สมมติ&lt;b&gt;/)
  assert.match(html, /<title>จำนอง · /)
  // ข้อย่อยของสัญญาห้ามใช้ class sub (CSS กลางจัด .sub กึ่งกลาง: บรรทัดสุดท้ายของข้อ 1.1 1.2 3.1 เคยออกกลางหน้า)
  const contractOnly = renderMortgagePrintHtml(c, { docs: ['contract'], today: '2026-03-01', origin: 'https://example.test/' })
  assert.equal(contractOnly.includes('class="sub"'), false)
  assert.ok((contractOnly.match(/class="lsub"/g) || []).length >= 6, 'ข้อย่อย 1.1 1.2 3.1 ทั้งสองฉบับ')
})

// ---------- ประเภทแฟ้ม ร่าง สำเนารับรอง ----------

test('ประเภทแฟ้ม: แฟ้มเก่าที่ไม่มี kind = ขายฝาก · จำนองใช้ตัวตรวจและป้ายของตัวเอง', () => {
  const legacy = emptyKhaifakCase()
  delete legacy.kind
  assert.equal(caseKind(legacy), 'khaifak')
  assert.equal(caseKind(null), 'khaifak')
  assert.equal(caseKind({ kind: 'อื่น' }), 'khaifak')
  assert.equal(normalizeLandDocCase(legacy).kind, 'khaifak')
  assert.equal(emptyLandDocCase('mortgage').kind, 'mortgage')
  assert.equal(emptyLandDocCase().kind, 'khaifak')
  const c = sample()
  assert.equal(normalizeLandDocCase(c).kind, 'mortgage')
  assert.deepEqual(validateLandDocCase(c, { today: '2026-03-01' }).errors, [])
  assert.equal(landDocCaseLabel(c), mortgageCaseLabel(c))
  assert.match(landDocCaseLabel(c), /^จำนอง · นายผู้กู้ สมมติ · เมืองตัวอย่าง นนทบุรี/)
})

test('ร่างและแฟ้มใหม่: snapshot เก็บข้อมูลจำนองครบ · แฟ้มจำนองใหม่เติมคนของสำนักงานจากแฟ้มล่าสุด และบริษัทจากแฟ้มจำนองล่าสุด', () => {
  const company = companyCase()
  assert.equal(JSON.parse(caseSnapshot(company)).lender.company.name, 'บริษัท ตัวอย่าง จำกัด')

  const lastKhaifak = emptyKhaifakCase()
  lastKhaifak.poa.attorney = person({ firstName: 'ผู้รับ', lastName: 'มอบอำนาจ' })
  lastKhaifak.poa.writtenAt = 'สำนักงานตัวอย่าง'
  const { data, filled } = prefillFromLast(lastKhaifak, { kind: 'mortgage', companyData: company })
  assert.equal(data.kind, 'mortgage')
  assert.equal(data.lender.type, 'company')
  assert.equal(data.lender.company.regNo, COMPANY_NO)
  assert.equal(data.poa.attorney.firstName, 'ผู้รับ')
  assert.equal(data.poa.writtenAt, 'สำนักงานตัวอย่าง')
  assert.equal(data.borrower.firstName, '', 'ไม่เติมคู่สัญญา')
  assert.equal(data.terms.principal, '', 'ไม่เติมเงิน')
  assert.equal(data.property.deeds[0].deedNo, '', 'ไม่เติมโฉนด')
  assert.ok(filled.includes('ผู้ให้กู้ (บริษัท)'))

  // แฟ้มจำนองล่าสุดเป็นผู้ให้กู้บุคคล: ไม่เติมบริษัท · แฟ้มขายฝากใหม่จากแฟ้มจำนอง: เติมแค่คนของสำนักงาน
  assert.equal(prefillFromLast(null, { kind: 'mortgage', companyData: sample() }).data.lender.type, 'person')
  const khaifak = prefillFromLast(company).data
  assert.equal(khaifak.kind, 'khaifak')
  assert.equal(khaifak.poa.attorney.firstName, 'ผู้รับ')
  assert.equal(khaifak.lender, undefined)
})

test('สำเนาบัตรรับรองแนบ ท.ด.21 ชุดจำนอง: ถ้อยคำงานจำนอง · ผู้มอบอำนาจ = ผู้ให้กู้ (บริษัท = กรรมการ)', () => {
  const c = sample()
  const text = certifyText(c, 'grantor')
  assert.equal(text.purpose, 'สำเนาเอกสารฉบับนี้ใช้เป็นเอกสารประกอบดำเนินการจำนองโฉนดที่ดินเลขที่')
  assert.equal(text.name, '(นางสาว ผู้ให้กู้ สมมติ)')
  assert.deepEqual(text.deeds, ['99901'])
  assert.equal(copyPerson(c, 'grantor').idNo, LENDER_ID)
  assert.equal(certifyText(companyCase(), 'grantor').name, '(นาย กรรมการ สมมติ)')
  assert.equal(certifyText(c, 'attorney').name, '(นาย ผู้รับ มอบอำนาจ)')
  // ชุดขายฝากยังใช้ถ้อยคำเดิม
  assert.match(certifyText(emptyKhaifakCase(), 'grantor').purpose, /รับขายฝากโฉนดที่ดินเลขที่$/)
})
