// ชุดเอกสารจำนอง (เจ้าของขอ 28 ธ.ค. 2569: "ในหน้าเอกสารที่ดินมีเฉพาะการทำขายฝาก ไม่มีระบบการทำจำนอง")
// สัญญากู้เงิน (ต้นฉบับ + คู่ฉบับ) · ท.ด.21 นิติกรรมจำนอง · ใบสรุปยอด + ตารางงวดดอกเบี้ย · รายการเอกสารที่ต้องเตรียม
// ถ้อยคำสัญญาตามสัญญากู้เงินฉบับล่าสุดของเจ้าของ แก้เฉพาะคำผิดและวรรคตอน (รายการใน docs/land-docs.md)
// ผู้ให้กู้เป็นบริษัท: ถ้อยคำตามบันทึกข้อตกลงฉบับล่าสุดของเจ้าของ ("โดย … ผู้มีอำนาจกระทำการแทนบริษัทตามหนังสือรับรองนิติบุคคล")
// หนังสือสัญญาจำนองที่จดทะเบียนจริง สำนักงานที่ดินออกให้เองในวันจดทะเบียน ระบบนี้ไม่ได้พิมพ์
// เงินคิดเป็นสตางค์ · ด่านตรวจไม่ใช้ AI · ข้อกฎหมายเทียบตัวบทจากแหล่งทางการ เขียนแบบ "โดยทั่วไป … เว้นแต่ …"
import {
  addMonths,
  addressText,
  areaText,
  bahtText,
  cleanMultiline,
  cleanPlace,
  cleanText,
  formatThaiId,
  idDigits,
  isBangkok,
  isValidThaiId,
  localityParts,
  moneyText,
  numberText,
  parseIsoDate,
  parseNumber,
  parseWholeNumber,
  personName,
  termText,
  thaiDateLong,
  thaiDateParts,
  thaiDateShort,
  toSatang,
} from './thaiDocText.js'
import {
  LAND_DOC_VERSION,
  MAX_DEEDS,
  MAX_EXTRA_CLAUSES,
  MAX_TERM_MONTHS,
  POA_POWERS_CAPACITY,
  POA_WHOLE_WORDS,
  PROPERTY_KINDS,
  bold,
  buildingDetail,
  buildingKeepPhrases,
  checkDeedList,
  dashIfEmpty,
  dateOrEmpty,
  emptyAddress,
  emptyDeed,
  emptyPerson,
  filledDeeds,
  fromSatang,
  makePersonCheck,
  normalizeAddress,
  normalizeDeed,
  normalizePerson,
  obj,
  oneOf,
  pair,
  personAge,
  poaGroups,
  positiveIntOrNull,
  round4,
  stripLead,
  subjectText,
  td21PersonFields,
  uniqueJoin,
  visibleLength,
  whole,
  wordRuns,
} from './landDocs.js'

// ป.พ.พ. ม.654 · พ.ร.บ.ห้ามเรียกดอกเบี้ยเกินอัตรา พ.ศ. 2560 ม.4
export const MORTGAGE_RATE_CAP_PER_YEAR = 15

export const LENDER_TYPES = {
  person: 'บุคคลธรรมดา',
  company: 'บริษัท (นิติบุคคล)',
}

// รอบชำระดอกเบี้ย: สัญญาบุคคลของเจ้าของชำระรายเดือน · สัญญาที่ใช้เงินทุนบริษัทชำระปีละครั้ง (ท.ด.21 และตารางคำนวณของเจ้าของ)
export const INTEREST_PERIODS = {
  monthly: 'เดือนละครั้ง',
  yearly: 'ปีละครั้ง',
}
const PERIOD_MONTHS = { monthly: 1, yearly: 12 }

// ข้อ 1.1 ของสัญญา: "ผู้ให้กู้ได้มอบเงินกู้ให้แก่ผู้กู้เป็นเงินสด …" (ฉบับเดิมเป็นเงินสด · สัญญาที่ใช้เงินบริษัทเคยโอนเข้าบัญชี)
export const MORTGAGE_PAYMENT_METHODS = {
  cash: 'เงินสด',
  transfer: 'โอนเข้าบัญชีของผู้กู้',
  cheque: 'แคชเชียร์เช็ค',
  cheque_cash: 'แคชเชียร์เช็คและเงินสด',
}

// สัญญากู้เงินไม่มีข้อส่งมอบทรัพย์ จึงไม่มีแบบ "มีผู้เช่า" ของชุดขายฝาก
export const MORTGAGE_PROPERTY_KINDS = {
  vacant: PROPERTY_KINDS.vacant,
  building: PROPERTY_KINDS.building,
}

// ค่าใช้จ่ายที่สำนักงานที่ดินเรียกเก็บ ใช้ประมาณให้ดูเท่านั้น (ตัวเลขจริงตามที่สำนักงานเรียกเก็บ เจ้าของใส่เอง)
//   ค่าจดทะเบียนจำนอง ร้อยละ 1 ไม่เกิน 200,000 บาท: กฎกระทรวง ฉบับที่ 47 (พ.ศ. 2541) ข้อ 2 (7) (ฉ) (หน้าค่าธรรมเนียมของกรมที่ดิน)
//   อากรแสตมป์เมื่อให้ถือสัญญาจำนองเป็นหลักฐานการกู้ยืม 1 บาทต่อ 2,000 บาทหรือเศษ ไม่เกิน 10,000 บาท: บัญชีอัตราอากรแสตมป์ ลักษณะ 5 (กรมสรรพากร) และคู่มือประชาชนของกรมที่ดิน
//   อากรคู่ฉบับ 5 บาท (ลักษณะ 23) · ค่าคำขอแปลงละ 5 บาท · ค่ามอบอำนาจเรื่องละ 20 บาท (คู่มือประชาชน เรื่องจำนอง)
export const MORTGAGE_FEES = Object.freeze({
  registrationPercent: 1,
  registrationCap: 200_000,
  stampPer: 2_000,
  stampCap: 10_000,
  duplicateStamp: 5,
  requestPerDeed: 5,
  poaPerDocument: 20,
})

// ---------- โครงข้อมูลว่าง ----------

export function emptyCompany() {
  return { name: '', regNo: '', address: emptyAddress(), phone: '', director: emptyPerson(), bank: { name: '', accountName: '', accountNo: '' } }
}

export function emptyMortgageCase() {
  return {
    v: LAND_DOC_VERSION,
    kind: 'mortgage',
    contract: { signDate: '', landOffice: '', madeAt: '' },
    borrower: emptyPerson(),
    lender: { type: 'person', person: emptyPerson(), personId: null, company: emptyCompany() },
    property: { kind: 'vacant', buildingText: '', deeds: [emptyDeed()] },
    terms: {
      principal: '', ratePerYear: '', interestPeriod: 'monthly', termMonths: '12', prepaidMonths: '',
      paymentMethod: 'cash', brokerFeeMode: 'percent', brokerFeeValue: '', feeToLender: false, lenderFee: '',
      landOfficeCost: '', penaltyRatePerYear: '3', extraClauses: [],
    },
    witnesses: ['', ''],
    poa: { enabled: true, attorneyPersonId: null, attorney: emptyPerson(), writtenAt: '', date: '', split: 'tambon', amounts: {}, witnesses: ['', ''] },
    note: '',
  }
}

// ---------- ทำความสะอาดข้อมูล ----------

export function normalizeCompany(raw) {
  const r = obj(raw)
  const bank = obj(r.bank)
  return {
    name: cleanText(r.name, 160),
    regNo: idDigits(r.regNo).slice(0, 13),
    address: normalizeAddress(r.address),
    phone: cleanText(r.phone, 40),
    director: normalizePerson(r.director),
    bank: { name: cleanText(bank.name, 80), accountName: cleanText(bank.accountName, 120), accountNo: cleanText(bank.accountNo, 40) },
  }
}

function normalizeMortgageAmounts(raw) {
  const out = {}
  for (const [key, value] of Object.entries(obj(raw)).slice(0, MAX_DEEDS)) {
    const k = cleanText(key, 200)
    if (k) out[k] = { amount: cleanText(obj(value).amount, 20) }
  }
  return out
}

export function normalizeMortgageCase(raw) {
  const r = obj(raw)
  const contract = obj(r.contract)
  const lender = obj(r.lender)
  const property = obj(r.property)
  const terms = obj(r.terms)
  const poa = obj(r.poa)
  const deeds = (Array.isArray(property.deeds) ? property.deeds : []).slice(0, MAX_DEEDS).map(normalizeDeed)
  return {
    v: LAND_DOC_VERSION,
    kind: 'mortgage',
    contract: {
      signDate: dateOrEmpty(contract.signDate),
      landOffice: cleanText(contract.landOffice, 160),
      madeAt: cleanText(contract.madeAt, 200),
    },
    borrower: normalizePerson(r.borrower),
    lender: {
      type: lender.type === 'company' ? 'company' : 'person',
      person: normalizePerson(lender.person),
      personId: positiveIntOrNull(lender.personId),
      company: normalizeCompany(lender.company),
    },
    property: {
      kind: oneOf(property.kind, MORTGAGE_PROPERTY_KINDS, 'vacant'),
      buildingText: cleanText(property.buildingText, 200),
      deeds: deeds.length ? deeds : [emptyDeed()],
    },
    terms: {
      principal: cleanText(terms.principal, 20),
      ratePerYear: cleanText(terms.ratePerYear, 10),
      interestPeriod: oneOf(terms.interestPeriod, INTEREST_PERIODS, 'monthly'),
      termMonths: cleanText(terms.termMonths ?? '12', 4),
      prepaidMonths: cleanText(terms.prepaidMonths, 4),
      paymentMethod: oneOf(terms.paymentMethod, MORTGAGE_PAYMENT_METHODS, 'cash'),
      brokerFeeMode: terms.brokerFeeMode === 'amount' ? 'amount' : 'percent',
      brokerFeeValue: cleanText(terms.brokerFeeValue, 20),
      feeToLender: terms.feeToLender === true,
      lenderFee: cleanText(terms.lenderFee, 20),
      landOfficeCost: cleanText(terms.landOfficeCost, 20),
      penaltyRatePerYear: cleanText(terms.penaltyRatePerYear ?? '3', 10),
      extraClauses: (Array.isArray(terms.extraClauses) ? terms.extraClauses : [])
        .slice(0, MAX_EXTRA_CLAUSES)
        .map((text) => cleanMultiline(text, 1500)),
    },
    witnesses: pair(r.witnesses),
    poa: {
      enabled: poa.enabled !== false,
      attorneyPersonId: positiveIntOrNull(poa.attorneyPersonId),
      attorney: normalizePerson(poa.attorney),
      writtenAt: cleanText(poa.writtenAt, 200),
      date: dateOrEmpty(poa.date),
      split: poa.split === 'deed' ? 'deed' : 'tambon',
      amounts: normalizeMortgageAmounts(poa.amounts),
      witnesses: pair(poa.witnesses),
    },
    note: cleanMultiline(r.note, 2000),
  }
}

// ---------- ผู้ให้กู้ ----------

export const isCompanyLender = (c) => c.lender.type === 'company'
// คนที่ลงชื่อฝั่งผู้ให้กู้ (ท.ด.21 ช่องผู้มอบอำนาจ · สำเนาบัตรแนบ ท.ด.21): บริษัท = กรรมการผู้มีอำนาจ
export const lenderSigner = (c) => (isCompanyLender(c) ? c.lender.company.director : c.lender.person)
// ชื่อผู้ให้กู้ในเอกสาร: "บริษัท … จำกัด โดย นาย…" หรือชื่อบุคคล
export function lenderName(c) {
  if (!isCompanyLender(c)) return personName(c.lender.person)
  const company = cleanText(c.lender.company.name, 160)
  const director = personName(c.lender.company.director)
  return director ? `${company} โดย ${director}` : company
}
const lenderBank = (c) => (isCompanyLender(c) ? c.lender.company.bank : c.lender.person.bank) || {}

// ---------- คำนวณ ----------

// อัตราในสัญญา: ทศนิยม 2 ตำแหน่งแบบฉบับของเจ้าของ ("ร้อยละ 14.40 ต่อปี (1.20% ต่อเดือน)") ถ้าละเอียดกว่านั้นแสดงถึง 4 ตำแหน่ง
export function rateText(value) {
  const n = round4(Number(value))
  if (!Number.isFinite(n)) return ''
  return Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n.toFixed(2) : String(n)
}
// อัตราต่อเดือนพิมพ์เฉพาะเมื่อหารลงตัวไม่เกิน 4 ตำแหน่ง (8% ต่อปี = 0.6666…% ต่อเดือน ไม่พิมพ์ กันตัวเลขในสัญญาไม่ตรงกัน)
export function monthlyRateOf(ratePerYear) {
  const monthly = ratePerYear / 12
  return Math.abs(round4(monthly) - monthly) < 1e-9 ? round4(monthly) : null
}

export function computeMortgage(c) {
  const t = c.terms
  const principal = parseNumber(t.principal)
  const rate = parseNumber(t.ratePerYear)
  const term = parseWholeNumber(t.termMonths)
  const prepaid = parseWholeNumber(t.prepaidMonths)
  const period = PERIOD_MONTHS[t.interestPeriod] || 1
  const signDate = parseIsoDate(c.contract.signDate) ? c.contract.signDate : ''
  const ready = principal > 0 && rate > 0 && term > 0 && prepaid !== null && prepaid >= 0 && prepaid <= term

  const principalSatang = principal > 0 ? toSatang(principal) : null
  // ดอกเบี้ย n เดือน = เงินต้น × อัตราต่อปี × n ÷ 12 · รายเดือนทุกงวดเท่ากัน (เดือนละ × จำนวนเดือน ตามตารางของเจ้าของ) · รายปีคิดตามสัดส่วนเดือนแล้วปัดเป็นสตางค์
  const interestFor = (months) => Math.round(Number(((principalSatang * rate * months) / 1200).toFixed(6)))
  const monthlySatang = ready ? interestFor(1) : null
  const amountFor = (months) => (period === 1 ? monthlySatang * months : interestFor(months))

  const feeValue = parseNumber(t.brokerFeeValue)
  let brokerFeeSatang = 0
  if (feeValue !== null && feeValue > 0) {
    if (t.brokerFeeMode === 'amount') brokerFeeSatang = toSatang(feeValue)
    else brokerFeeSatang = principalSatang === null ? null : Math.round(Number(((principalSatang * feeValue) / 100).toFixed(6)))
  }
  const lenderFee = parseNumber(t.lenderFee)
  const lenderFeeSatang = !cleanText(t.lenderFee) ? 0 : lenderFee !== null && lenderFee >= 0 ? toSatang(lenderFee) : null
  const landOfficeCost = parseNumber(t.landOfficeCost)
  const landOfficeSatang = landOfficeCost === null ? null : toSatang(landOfficeCost)

  // งวด: ทุก period เดือนนับจากวันทำสัญญา งวดสุดท้ายตรงวันครบกำหนด · เดือนที่ชำระล่วงหน้าแล้วไม่คิดซ้ำ
  //   รายเดือน + ล่วงหน้า 3 เดือน = งวดแรกเดือนที่ 4 (สูตรเดียวกับชุดขายฝากและตารางของเจ้าของ)
  //   รายปี + ล่วงหน้า 3 เดือน = งวดแรกครบ 1 ปี ชำระ 9 เดือนที่เหลือของปีแรก (ตารางคำนวณของเจ้าของ)
  const rows = []
  if (ready) {
    for (let end = Math.min(period, term), start = 0; start < term; start = end, end = Math.min(end + period, term)) {
      const months = end - Math.max(start, prepaid)
      if (months > 0) rows.push({ end, months, satang: amountFor(months) })
    }
  }
  const prepaidSatang = ready ? amountFor(prepaid) : null
  const remainingSatang = ready ? rows.reduce((sum, row) => sum + row.satang, 0) : null
  const interestTotalSatang = ready ? prepaidSatang + remainingSatang : null
  const schedule = []
  if (ready && signDate) {
    let left = remainingSatang
    rows.forEach((row, i) => {
      left -= row.satang
      schedule.push({ no: i + 1, date: addMonths(signDate, row.end), months: row.months, amount: row.satang / 100, remaining: left / 100 })
    })
  }

  const netBeforeLandOffice = ready && brokerFeeSatang !== null && lenderFeeSatang !== null ? principalSatang - prepaidSatang - brokerFeeSatang - lenderFeeSatang : null
  const netToBorrower = netBeforeLandOffice !== null && landOfficeSatang !== null ? netBeforeLandOffice - landOfficeSatang : null
  // เงินที่ผู้ให้กู้ได้รับเพราะการให้กู้นอกจากดอกเบี้ย = ดอกเบี้ยแฝง ต้องนับรวมในเพดาน
  const feeCounted = (t.feeToLender && brokerFeeSatang ? brokerFeeSatang : 0) + (lenderFeeSatang || 0)
  const effectiveAnnualRate = ready ? round4(((interestTotalSatang + feeCounted) / principalSatang) * (12 / term) * 100) : null

  return {
    ready,
    kind: 'mortgage',
    principal: ready ? principalSatang / 100 : principal,
    rate,
    monthlyRate: rate > 0 ? monthlyRateOf(rate) : null,
    period,
    term,
    prepaid,
    installments: ready ? rows.length : null,
    monthly: fromSatang(monthlySatang),
    yearly: ready ? interestFor(12) / 100 : null,
    prepaidAmount: fromSatang(prepaidSatang),
    interestTotal: fromSatang(interestTotalSatang),
    interestRemaining: fromSatang(remainingSatang),
    annualRate: rate > 0 ? round4(rate) : null,
    effectiveAnnualRate,
    feeCounted: feeCounted / 100,
    brokerFee: fromSatang(brokerFeeSatang),
    brokerFeePercent: t.brokerFeeMode === 'percent' && feeValue > 0 ? feeValue : null,
    lenderFee: fromSatang(lenderFeeSatang),
    landOfficeCost: fromSatang(landOfficeSatang),
    netBeforeLandOffice: fromSatang(netBeforeLandOffice),
    netToBorrower: fromSatang(netToBorrower),
    signDate,
    endDate: ready && signDate ? addMonths(signDate, term) : '',
    installmentDay: signDate ? parseIsoDate(signDate).d : null,
    schedule,
    fees: feeEstimate(c, principalSatang),
  }
}

// ค่าจดทะเบียนและอากรโดยประมาณ (บาท) · หลายฉบับ: ค่าจดทะเบียนคิดตามวงเงินของแต่ละฉบับ
function feeEstimate(c, principalSatang) {
  if (!(principalSatang > 0)) return null
  const f = MORTGAGE_FEES
  const groups = mortgageGroupAmounts(c, { principal: principalSatang / 100 })
  const amounts = groups.length > 1 ? groups.map((g) => g.amount) : [principalSatang / 100]
  if (amounts.some((amount) => !(amount > 0))) return null
  const registration = amounts.reduce((sum, amount) => sum + Math.min(Math.round(toSatang(amount) * f.registrationPercent / 100) / 100, f.registrationCap), 0)
  const stamp = Math.min(Math.ceil(principalSatang / 100 / f.stampPer), f.stampCap)
  const requests = f.requestPerDeed * Math.max(filledDeeds(c).length, 1)
  const poa = c.poa.enabled ? f.poaPerDocument * Math.max(groups.length, 1) : 0
  return { registration, stamp, duplicate: f.duplicateStamp, requests, poa, total: registration + stamp + f.duplicateStamp + requests + poa, documents: amounts.length }
}

// ---------- ท.ด.21 ----------

// ฉบับเดียว = วงเงินเท่าเงินกู้ · หลายฉบับ (ต่างตำบล หรือแยกโฉนดละฉบับ) = เจ้าของกรอกวงเงินของแต่ละฉบับเอง ระบบไม่แบ่งให้
export function mortgageGroupAmounts(c, k) {
  const groups = poaGroups(c)
  if (groups.length <= 1) return groups.map((g) => ({ ...g, amount: k.principal, auto: true }))
  return groups.map((g) => ({ ...g, amount: parseNumber(c.poa.amounts?.[g.key]?.amount), auto: false }))
}

const yearlyDayText = (k) => {
  const p = parseIsoDate(k.signDate)
  return p ? ` ทุกวันที่ ${thaiDateParts(k.signDate).day} ${thaiDateParts(k.signDate).month}` : ''
}

// ช่องอำนาจตามใบที่เจ้าของใช้จริง (แก้ "%/ปี" เป็น "ต่อปี" และวรรคตอน):
//   ที่ดินเปล่า "รับจำนองที่ดินแปลงเครื่องหมายข้างบนนี้ จำนองด้วยทั้งสิ้น ในวงเงิน … ดอกเบี้ยร้อยละ … ชำระดอกเบี้ยเดือนละครั้ง เพื่อประกันหนี้เงินกู้ของ…"
//   มีสิ่งปลูกสร้าง "…พร้อมสิ่งปลูกสร้างที่มีอยู่แล้ว และที่จะมีขึ้นในภายภาคหน้า จำนองด้วยทั้งสิ้น … ชำระดอกเบี้ยปีละครั้งทุกวันที่ … และหักชำระงวดแรกล่วงหน้า 3 เดือน"
export function mortgagePowersText(c, k, group) {
  const count = group.deeds.length > 1 ? ` จำนวน ${group.deeds.length} แปลง` : ''
  const detail = buildingDetail(c)
  const building = c.property.kind === 'building' ? ` พร้อมสิ่งปลูกสร้างที่มีอยู่แล้ว${detail ? ` (${detail})` : ''} และที่จะมีขึ้นในภายภาคหน้า` : ''
  const pay = k.period === 12 ? `ชำระดอกเบี้ยปีละครั้ง${yearlyDayText(k)}` : 'ชำระดอกเบี้ยเดือนละครั้ง'
  const prepaid = k.prepaid > 0 ? ` และหักชำระดอกเบี้ยงวดแรกล่วงหน้า ${k.prepaid} เดือน` : ''
  return `รับจำนองที่ดินแปลงเครื่องหมายข้างบนนี้${count}${building} จำนองด้วยทั้งสิ้น ในวงเงิน ${moneyText(group.amount)} บาท (${bahtText(group.amount)}) `
    + `ดอกเบี้ยร้อยละ ${numberText(k.rate)} ต่อปี ${pay}${prepaid} เพื่อประกันหนี้เงินกู้ของ${personName(c.borrower)} `
    + 'และให้ถือสัญญาจำนองเป็นหลักฐานการกู้ยืมเงินด้วย และเป็นตัวแทนของอีกฝ่ายหนึ่ง ตลอดจนให้ถ้อยคำต่าง ๆ ต่อพนักงานเจ้าหน้าที่'
}

export function mortgageKeepPhrases(c) {
  return [...personName(c.borrower).split(/\s+/), ...POA_WHOLE_WORDS, 'อีกฝ่ายหนึ่ง', 'ภายภาคหน้า', 'หลักฐาน', 'กู้ยืมเงิน', 'ล่วงหน้า', ...buildingKeepPhrases(c)].filter(Boolean)
}

// ผู้มอบอำนาจเป็นบริษัท: ตามใบที่เจ้าของใช้จริง (ชื่อ "บริษัท … โดย … (กรรมการบริษัท)" · เลขทะเบียนนิติบุคคลในช่องเลขบัตร · อายุ เชื้อชาติ บิดา มารดา เป็น "-")
function companyTd21Fields(company) {
  const a = company.address || {}
  const digits = idDigits(company.regNo)
  const director = personName(company.director)
  const id = {}
  for (let i = 0; i < 13; i += 1) id[`Text${14 + i}`] = digits[i] || ''
  return {
    Text13: `${cleanText(company.name, 160)}${director ? ` โดย ${director} (กรรมการบริษัท)` : ''}`,
    ...id,
    Text27: '-',
    Text28: '-',
    Text29: 'ไทย',
    Text30: '-',
    Text31: '-',
    Text32: cleanText(a.houseNo, 40),
    Text33: dashIfEmpty(stripLead(a.moo, /^(หมู่ที่|หมู่|ม\.)\s*/)),
    Text34: '-',
    Text35: dashIfEmpty(stripLead(a.road, /^(ถนน|ถ\.)\s*/)),
    Text36: cleanPlace(a.tambon),
    Text37: cleanPlace(a.amphoe),
    Text38: isBangkok(a.province) ? 'กรุงเทพมหานคร' : cleanPlace(a.province),
    Text39: dashIfEmpty(company.phone),
  }
}

// ผู้มอบอำนาจ = ผู้ให้กู้ (ผู้รับจำนอง) · ผู้รับมอบอำนาจ = ผู้ที่ไปสำนักงานที่ดินแทน
export function mortgageTd21Values(c, k, group) {
  const onIso = c.contract.signDate
  const date = thaiDateParts(c.poa.date || c.contract.signDate)
  return {
    Text1: dashIfEmpty(uniqueJoin(group.deeds.map((d) => d.mapSheet))),
    Text2: group.tambon,
    Text3: uniqueJoin(group.deeds.map((d) => d.landNo)),
    Text4: uniqueJoin(group.deeds.map((d) => d.surveyPage)),
    Text5: group.amphoe,
    Text6: uniqueJoin(group.deeds.map((d) => d.deedNo)),
    Text7: isBangkok(group.province) ? 'กรุงเทพมหานคร' : group.province,
    Text8: `รับจำนอง${subjectText(c)}`,
    Text9: cleanText(c.poa.writtenAt, 200),
    Text10: date.day,
    Text11: date.month,
    Text12: date.year,
    ...(isCompanyLender(c) ? companyTd21Fields(c.lender.company) : td21PersonFields(c.lender.person, 13, onIso)),
    ...td21PersonFields(c.poa.attorney, 40, onIso),
    Text71: personName(lenderSigner(c)),
    Text72: cleanText(c.poa.witnesses[0], 120),
    Text78: cleanText(c.poa.witnesses[1], 120),
  }
}

// ---------- สัญญากู้เงิน ----------

const LENDER = '“ผู้ให้กู้”'
const BORROWER = '“ผู้กู้”'

// โฉนดในข้อหลักประกัน ตามลำดับในฉบับของเจ้าของ: เลขที่ ระวาง เลขที่ดิน หน้าสำรวจ เนื้อที่ ตำบล อำเภอ จังหวัด (ตัวหนาตามฉบับเดิม)
function deedLine(deed, index, count) {
  const mapSheet = cleanText(deed.mapSheet, 60)
  const { sub, district, province } = localityParts(deed)
  return [
    count > 1 ? `แปลงที่ ${index + 1} ` : '',
    'โฉนดที่ดินเลขที่ ', bold(cleanText(deed.deedNo, 40)),
    ...(mapSheet ? [' ระวาง ', bold(mapSheet)] : []),
    ' เลขที่ดิน ', bold(cleanText(deed.landNo, 40)),
    ' หน้าสำรวจ ', bold(cleanText(deed.surveyPage, 40)),
    ` เนื้อที่ ${areaText(deed)} `,
    ...wordRuns([sub, district, province].filter(Boolean).join(' ')),
  ].filter((run) => run !== '')
}

// โครงสัญญา: ข้อละบล็อก แต่ละบล็อกมีย่อหน้า (level 1 = ข้อย่อย ข้อ 1.1 1.2 3.1 และรายการโฉนด) · ตัวพิมพ์ทำ HTML เอง
export function buildMortgageContract(c, k) {
  const deeds = filledDeeds(c)
  const building = c.property.kind === 'building'
  const clauses = []
  const add = (paragraphs) => {
    const no = clauses.length + 1
    const list = paragraphs(no).map((p) => (Array.isArray(p) ? { runs: p, level: 0 } : p))
    clauses.push({ no, paragraphs: list, text: list.map((p) => p.runs.map((r) => (typeof r === 'string' ? r : r.t)).join('')).join(' ') })
  }
  const sub = (runs) => ({ runs, level: 1 })
  const method = c.terms.paymentMethod === 'transfer' ? 'โดยโอนเข้าบัญชีของผู้กู้ (ตามสำเนาสลิปการโอนเงินแนบท้าย)' : `เป็น${MORTGAGE_PAYMENT_METHODS[c.terms.paymentMethod]}`
  const monthly = k.monthlyRate !== null ? ` (${rateText(k.monthlyRate)}% ต่อเดือน)` : ''
  const penalty = parseNumber(c.terms.penaltyRatePerYear)

  add((n) => [
    [`ข้อ ${n}. ผู้กู้ได้กู้เงินจากผู้ให้กู้เป็นจำนวนเงิน `, whole(`${moneyText(k.principal)} บาท`), ` (${bahtText(k.principal)})`],
    sub([`ข้อ ${n}.1 ผู้ให้กู้ได้มอบเงินกู้ให้แก่ผู้กู้${method} และผู้กู้ได้รับเงินกู้ครบถ้วนแล้วในวันทำสัญญานี้`]),
    sub([`ข้อ ${n}.2 คู่สัญญาตกลงกันว่า ค่าธรรมเนียม ค่าจดจำนอง ค่าอากร ค่าภาษี ค่าใช้จ่ายใด ๆ ที่เกี่ยวข้องกับการทำนิติกรรมนี้ รวมถึงค่านายหน้า ให้ถือเป็นภาระของผู้กู้ทั้งสิ้น `
      + 'และในวันทำสัญญานี้ ผู้กู้ได้มอบหมายให้ผู้ให้กู้หักเงินบางส่วนจากเงินกู้ เพื่อชำระค่าใช้จ่ายและ/หรือดอกเบี้ยงวดแรกล่วงหน้าแทนผู้กู้แล้ว']),
  ])
  add((n) => [[`ข้อ ${n}. ผู้ให้กู้ตกลงคิดดอกเบี้ย และผู้กู้ตกลงชำระดอกเบี้ยในอัตรา ร้อยละ ${rateText(k.rate)} ต่อปี${monthly} ของเงินต้นคงค้าง`]])
  add((n) => [
    [`ข้อ ${n}. ผู้กู้ตกลงชำระดอกเบี้ยเป็นราย${k.period === 12 ? 'ปี' : 'เดือน'} จนกว่าจะชำระหนี้เงินต้นและดอกเบี้ยเสร็จสิ้น`],
    sub([`ข้อ ${n}.1 สัญญากู้เงินฉบับนี้มีกำหนดระยะเวลา ${termText(k.term)} นับตั้งแต่วันที่ทำสัญญา และสิ้นสุดในวันที่ ${thaiDateLong(k.endDate, { era: false })} `
      + 'ผู้กู้ตกลงชำระคืนเงินต้นพร้อมดอกเบี้ยทั้งหมดภายในวันดังกล่าว เว้นแต่คู่สัญญาทั้งสองฝ่ายจะตกลงต่อสัญญาเป็นลายลักษณ์อักษรก่อนวันครบกำหนด']),
  ])
  if (k.prepaid > 0) add((n) => [[`ข้อ ${n}. ผู้กู้ตกลงชำระดอกเบี้ยงวดแรกล่วงหน้าเป็นระยะเวลา ${k.prepaid} เดือน นับแต่วันทำสัญญานี้ และผู้ให้กู้ได้รับชำระไว้เรียบร้อยแล้ว`]])
  // โฉนดแปลงเดียวต่อท้ายย่อหน้าเดียวกันตามฉบับของเจ้าของ · หลายแปลงขึ้นบรรทัดละแปลง
  const pledge = `ข้อ ${'{n}'}. เพื่อเป็นประกันการชำระหนี้ ผู้กู้ตกลงนำที่ดินจำนวน ${deeds.length} โฉนด${building ? ` พร้อมสิ่งปลูกสร้าง${buildingDetail(c)}` : ''} `
    + 'มาจำนองเป็นหลักประกันแก่ผู้ให้กู้นับตั้งแต่วันที่ทำสัญญาเงินกู้ฉบับนี้ โดยมีรายละเอียดดังนี้'
  add((n) => (deeds.length === 1
    ? [[pledge.replace('{n}', n), ' ', ...deedLine(deeds[0], 0, 1)]]
    : [[pledge.replace('{n}', n)], ...deeds.map((deed, i) => sub(deedLine(deed, i, deeds.length)))]))
  add((n) => [[`ข้อ ${n}. หากผู้กู้ผิดนัดชำระหนี้ หรือผิดสัญญาข้อใดข้อหนึ่ง ผู้ให้กู้มีสิทธิฟ้องร้องดำเนินคดีต่อศาล และบังคับชำระหนี้จากทรัพย์สินที่จำนองไว้ได้ ตามขั้นตอนของกฎหมาย `
    + 'โดยผู้กู้ยินยอมให้ผู้ให้กู้มีสิทธิเรียกชำระเงินต้น ดอกเบี้ย ค่าเสียหาย เบี้ยปรับ (ถ้ามี) ค่าทวงถาม ค่าทนายความ และค่าใช้จ่ายในการดำเนินคดีทั้งหมดจากผู้กู้ได้']])
  if (penalty > 0) {
    add((n) => [[`ข้อ ${n}. เบี้ยปรับกรณีผิดนัด ในกรณีผู้กู้ผิดนัด ผู้กู้ตกลงชำระเบี้ยปรับในอัตรา `, bold(numberText(penalty)), '% ต่อปี ของยอดค้างชำระ นับแต่วันผิดนัดจนกว่าจะชำระเสร็จ']])
  }
  for (const extra of c.terms.extraClauses) {
    const text = cleanMultiline(extra, 1500)
    if (text) add((n) => text.split('\n').map((line, i) => (i === 0 ? [`ข้อ ${n}. ${line}`] : [line])))
  }

  const borrower = c.borrower
  const age = personAge(borrower, k.signDate)
  const company = c.lender.company
  const lenderParty = isCompanyLender(c)
    ? [
        'ขอทำหนังสือฉบับนี้ให้ไว้แก่ ', ...wordRuns(cleanText(company.name, 160)),
        ' โดย ', ...wordRuns(personName(company.director)), ' ผู้มีอำนาจกระทำการแทนบริษัทตามหนังสือรับรองนิติบุคคล ',
        ...wordRuns(`สำนักงานตั้งอยู่เลขที่ ${addressText(company.address)}`), ` ซึ่งต่อไปในสัญญานี้จะเรียกว่า ${LENDER}`,
      ]
    : ['ขอทำหนังสือฉบับนี้ให้ไว้แก่ ', ...wordRuns(personName(c.lender.person)), ' ', ...wordRuns(`ที่อยู่เลขที่ ${addressText(c.lender.person.address)}`), ` ซึ่งต่อไปในสัญญานี้จะเรียกว่า ${LENDER}`]
  const [witness1, witness2] = c.witnesses.map((w) => cleanText(w, 120))
  return {
    title: 'สัญญากู้เงิน',
    copies: 2,
    madeAt: cleanText(c.contract.madeAt, 200) || cleanText(c.contract.landOffice, 160),
    dateLong: thaiDateLong(k.signDate, { era: false }),
    parties: [
      [
        'ข้าพเจ้า ', ...wordRuns(personName(borrower)), ` บัตรประชาชนเลขที่ ${formatThaiId(borrower.idNo)}`,
        age !== null ? ` อายุ ${age} ปี` : '', ' (ที่อยู่ตามบัตรประชาชน) ', ...wordRuns(`บ้านเลขที่ ${addressText(borrower.address)}`),
        ` ซึ่งต่อไปในสัญญานี้จะเรียกว่า ${BORROWER}`,
      ].filter((run) => run !== ''),
      lenderParty,
    ],
    agreement: 'คู่สัญญาทั้งสองฝ่ายตกลงทำสัญญาฉบับนี้ร่วมกัน มีรายละเอียดและข้อสาระสำคัญดังจะกล่าวต่อไปนี้',
    clauses,
    closing: 'สัญญานี้ทำขึ้นเป็นสองฉบับ มีข้อความถูกต้องตรงกัน คู่สัญญาทั้งสองฝ่ายได้อ่านและเข้าใจดีแล้ว จึงลงลายมือชื่อไว้เป็นสำคัญต่อหน้าพยาน',
    signatures: [
      { role: 'ผู้กู้', name: personName(borrower) },
      { role: 'ผู้ให้กู้', name: lenderName(c) },
      { role: 'พยาน', name: witness1 },
      { role: 'พยาน', name: witness2 },
    ],
  }
}

// ---------- ใบสรุปยอด + ตารางงวดดอกเบี้ย (ส่งผู้กู้) ----------

export function buildMortgageSummary(c, k) {
  const pct = k.brokerFeePercent !== null ? ` ${numberText(k.brokerFeePercent)}%` : ''
  const annual = numberText(k.annualRate)
  const net = [['จำนวนยอดจำนอง', k.principal]]
  if (k.prepaid > 0) net.push([`หักดอกเบี้ยล่วงหน้า ${k.prepaid} เดือน`, k.prepaidAmount])
  if (k.brokerFee > 0) net.push([`หักค่านายหน้า${pct}`, k.brokerFee])
  if (k.lenderFee > 0) net.push(['หักค่าธรรมเนียมของผู้ให้กู้', k.lenderFee])
  net.push(['หักค่าดำเนินการ ณ กรมที่ดิน', k.landOfficeCost])
  net.push(['จำนวนเงินสุทธิที่ผู้กู้ได้รับ', k.netToBorrower])

  const interest = [
    ['ยอดจำนอง', k.principal],
    [k.term === 12 ? `ดอกเบี้ย ${annual}%/ปี` : `ดอกเบี้ย ${annual}%/ปี (${termText(k.term)})`, k.interestTotal],
  ]
  if (k.prepaid > 0) interest.push([`ชำระล่วงหน้า ${k.prepaid} เดือน`, k.prepaidAmount])
  interest.push([`ดอกเบี้ยคงเหลือ ${k.term - k.prepaid} เดือน`, k.interestRemaining])
  // รายปีที่มีงวดไม่เต็มปี (หักล่วงหน้า หรือระยะเวลาไม่ครบปี): ยอดของงวดนั้นอยู่ในตารางงวด
  const partYear = k.schedule.some((row) => row.months !== 12)
  interest.push(k.period === 12 ? [partYear ? 'ชำระดอกเบี้ยปีละ (ปีเต็ม)' : 'ชำระดอกเบี้ยปีละ', k.yearly] : ['ชำระดอกเบี้ยเดือนละ', k.monthly])

  const bank = lenderBank(c)
  return {
    title: 'สรุปยอดจำนอง',
    partyLabel: 'ผู้กู้',
    partyName: personName(c.borrower),
    contractNo: '',
    signDate: thaiDateLong(k.signDate),
    endDate: thaiDateLong(k.endDate),
    netCaption: 'ยอดเงินที่ผู้กู้ได้รับ (บาท)',
    net,
    interest,
    startRemaining: k.interestRemaining,
    schedule: k.schedule.map((row) => ({ ...row, dateText: thaiDateShort(row.date) })),
    finalNote: k.endDate ? `ครบกำหนดสัญญาวันที่ ${thaiDateLong(k.endDate, { era: false })} ชำระเงินต้น ${moneyText(k.principal, { decimals: 2 })} บาท พร้อมดอกเบี้ยงวดสุดท้าย` : '',
    bankTitle: 'ช่องทางชำระดอกเบี้ย',
    bank: { name: cleanText(bank.name, 80), accountName: cleanText(bank.accountName, 120), accountNo: cleanText(bank.accountNo, 40) },
  }
}

// ---------- รายการเอกสารที่ต้องเตรียม (คู่มือประชาชนของกรมที่ดิน เรื่องจำนอง + งานที่เคยทำ — ต้องถามสำนักงานที่ดินที่จะไปอีกครั้ง) ----------

export function mortgageChecklist(c, k) {
  const deeds = filledDeeds(c)
  const groups = poaGroups(c)
  const count = groups.length || 1
  const borrower = [
    `โฉนดที่ดินฉบับจริง${deeds.length ? ` (${uniqueJoin(deeds.map((d) => d.deedNo))})` : ''}`,
    'บัตรประจำตัวประชาชนตัวจริงของผู้กู้ (ยังไม่หมดอายุ ณ วันจดทะเบียน)',
    'ทะเบียนบ้านฉบับจริงของผู้กู้',
    'ใบเปลี่ยนชื่อหรือนามสกุล ถ้าชื่อในโฉนดไม่ตรงกับบัตรประชาชน',
  ]
  const status = c.borrower.maritalStatus
  if (status === 'married') {
    borrower.push('ทะเบียนสมรส และหนังสือให้ความยินยอมของคู่สมรสพร้อมสำเนาบัตรประชาชนของคู่สมรส (หรือคู่สมรสไปให้ความยินยอมด้วยตนเองที่สำนักงานที่ดิน) ถ้าที่ดินเป็นสินสมรส')
  } else if (status === 'divorced') {
    borrower.push('ทะเบียนหย่า หรือบันทึกการหย่า')
  } else if (status === 'widowed') {
    borrower.push('มรณบัตรของคู่สมรส')
  } else if (status === 'single') {
    borrower.push('ถามสำนักงานที่ดินว่าต้องมีบันทึกถ้อยคำรับรองว่าไม่มีคู่สมรสหรือไม่ (งานก่อนเคยใช้)')
  } else {
    borrower.push('ยังไม่ได้ระบุสถานภาพสมรสของผู้กู้ — ระบุในหน้ากรอกข้อมูลก่อน')
  }

  let lender
  let lenderTitle
  if (isCompanyLender(c)) {
    lenderTitle = c.poa.enabled ? 'ฝั่งผู้ให้กู้ (บริษัท · มอบอำนาจ)' : 'ฝั่งผู้ให้กู้ (บริษัท · กรรมการไปเอง)'
    lender = [
      ...(c.poa.enabled
        ? [`หนังสือมอบอำนาจ ท.ด.21 ที่กรรมการผู้มีอำนาจลงชื่อในนามบริษัทแล้ว ${count} ฉบับ (พร้อมพยาน 2 คน)`]
        : ['กรรมการผู้มีอำนาจไปลงนามเอง พร้อมบัตรประจำตัวประชาชนตัวจริง']),
      'ตราประทับของบริษัท ถ้าหนังสือรับรองกำหนดให้ประทับตรา',
      'สำเนาบัตรประชาชนและสำเนาทะเบียนบ้านของกรรมการผู้มีอำนาจ ลงชื่อรับรองสำเนาถูกต้อง',
      'รายงานการประชุมที่อนุมัติให้บริษัทรับจำนอง ฉบับจริงหรือสำเนารับรอง (งานก่อนเคยใช้ · โดยทั่วไปบริษัทที่มีกรรมการคนเดียวไม่ต้องใช้ เว้นแต่ข้อบังคับของบริษัทกำหนด — ถามสำนักงานที่ดิน)',
      'หนังสือรับรองบริษัท: สำนักงานที่ดินดูข้อมูลบริษัทจากระบบของทางราชการเอง งานก่อนแนบสำเนาไว้ (ถามสำนักงานที่ดินอีกครั้ง)',
      ...(c.poa.enabled ? ['สำเนาบัตรประชาชนและสำเนาทะเบียนบ้านของผู้รับมอบอำนาจ ลงชื่อรับรองสำเนาถูกต้อง', 'บัตรประจำตัวประชาชนตัวจริงของผู้รับมอบอำนาจ'] : []),
    ]
  } else if (c.poa.enabled) {
    lenderTitle = 'ฝั่งผู้ให้กู้ (มอบอำนาจ)'
    lender = [
      `หนังสือมอบอำนาจ ท.ด.21 ที่ผู้ให้กู้ลงชื่อแล้ว ${count} ฉบับ (พร้อมพยาน 2 คน)`,
      'สำเนาบัตรประชาชนและสำเนาทะเบียนบ้านของผู้ให้กู้ ลงชื่อรับรองสำเนาถูกต้อง',
      'สำเนาบัตรประชาชนและสำเนาทะเบียนบ้านของผู้รับมอบอำนาจ ลงชื่อรับรองสำเนาถูกต้อง',
      'บัตรประจำตัวประชาชนตัวจริงของผู้รับมอบอำนาจ',
    ]
  } else {
    lenderTitle = 'ฝั่งผู้ให้กู้ (ไปเอง)'
    lender = ['บัตรประจำตัวประชาชนตัวจริงของผู้ให้กู้', 'ทะเบียนบ้านฉบับจริงของผู้ให้กู้']
  }

  const fees = k.fees
  const money = [
    c.terms.paymentMethod === 'transfer'
      ? `เงินกู้ ${moneyText(k.principal) || '-'} บาท โอนเข้าบัญชีของผู้กู้ เก็บสลิปการโอนแนบสัญญา ตามข้อ 1.1 ของสัญญา`
      : `เงินกู้ ${moneyText(k.principal) || '-'} บาท เป็น${MORTGAGE_PAYMENT_METHODS[c.terms.paymentMethod]} ตามข้อ 1.1 ของสัญญา`,
    `ค่าธรรมเนียมจดทะเบียนจำนองและอากรแสตมป์ที่สำนักงานที่ดินเรียกเก็บ${fees ? ` (ประมาณ ${moneyText(fees.total)} บาท)` : ''} เป็นภาระของผู้กู้ตามข้อ 1.2 หักจากเงินกู้`,
  ]
  if (k.prepaid > 0) money.push(`ดอกเบี้ยล่วงหน้า ${k.prepaid} เดือน ${moneyText(k.prepaidAmount)} บาท ตามข้อ 4 ของสัญญา`)

  const printed = [
    'สัญญากู้เงิน 2 ฉบับ (ต้นฉบับและคู่ฉบับ) ให้คู่สัญญาและพยานลงชื่อทุกฉบับ',
    'ใบสรุปยอดและตารางงวดดอกเบี้ย ส่งให้ผู้กู้',
  ]
  if (c.poa.enabled) printed.push(`ท.ด.21 ${count} ฉบับ`)

  const after = [
    'เก็บหนังสือสัญญาจำนองฉบับของผู้รับจำนองที่สำนักงานที่ดินออกให้ไว้กับแฟ้มนี้',
    'บันทึกสัญญาในหน้าลูกค้าของระบบ เพื่อให้ระบบเตือนงวดดอกเบี้ยและวันครบกำหนด',
    'ถ้าผู้กู้ผิดนัดและจะบังคับจำนอง: ต้องส่งจดหมายบอกกล่าวให้ชำระหนี้ภายในเวลาอันสมควร ไม่น้อยกว่า 60 วันนับแต่ผู้กู้ได้รับ ก่อนฟ้องคดีต่อศาล (ป.พ.พ. ม.728)',
  ]

  return [
    { title: 'ผู้กู้นำไป', items: borrower },
    { title: lenderTitle, items: lender },
    { title: 'เงินในวันจดทะเบียน', items: money },
    { title: 'เอกสารที่พิมพ์จากระบบ', items: printed },
    { title: 'หลังจดทะเบียน', items: after },
  ]
}

// ---------- ด่านตรวจก่อนพิมพ์ ----------

// errors = พิมพ์ไม่ได้จนกว่าจะแก้ · warnings = พิมพ์ได้แต่ต้องตัดสินใจ/ตรวจเอง · notes = ข้อมูลประกอบ
export function validateMortgage(c, { today = '' } = {}) {
  const errors = []
  const warnings = []
  const notes = []
  const err = (section, message) => errors.push({ section, message })
  const warn = (section, message) => warnings.push({ section, message })
  const note = (section, message) => notes.push({ section, message })
  const k = computeMortgage(c)
  const signDate = k.signDate
  const company = isCompanyLender(c)

  // สัญญา
  if (!signDate) err('contract', 'ใส่วันทำสัญญา (วันไปจดทะเบียนที่สำนักงานที่ดิน)')
  if (!cleanText(c.contract.landOffice)) err('contract', 'ใส่ชื่อสำนักงานที่ดินที่จะไปจดทะเบียน')
  if (signDate && today && signDate < today) warn('contract', 'วันทำสัญญาเป็นวันที่ผ่านมาแล้ว — ตรวจว่าไม่ได้ใช้วันของดีลเก่า')
  if (k.installmentDay > 28) warn('contract', `ทำสัญญาวันที่ ${k.installmentDay}: เดือนที่ไม่มีวันนี้ ตารางงวดใช้วันสุดท้ายของเดือน`)

  // บุคคล · สัญญากู้เงินไม่พิมพ์วันออกบัตร (ตามฉบับของเจ้าของ) แต่บัตรต้องไม่หมดอายุในวันจดทะเบียน
  const checkPerson = makePersonCheck({ err, warn, signDate })
  checkPerson('borrower', c.borrower, 'ผู้กู้', { needIssue: false })
  const marital = c.borrower.maritalStatus
  if (!marital) warn('borrower', 'ระบุสถานภาพสมรสของผู้กู้ — ใช้ตัดสินว่าต้องมีคู่สมรสให้ความยินยอมหรือไม่')
  if (marital === 'married') {
    warn('borrower', 'ผู้กู้จดทะเบียนสมรสอยู่: โดยทั่วไปถ้าที่ดินเป็นสินสมรส การจำนองต้องได้รับความยินยอมจากคู่สมรสเป็นหนังสือ (ป.พ.พ. ม.1476 (1), 1479) '
      + 'ที่ดินที่ได้มาระหว่างสมรสกฎหมายสันนิษฐานไว้ก่อนว่าเป็นสินสมรส (ม.1474) เว้นแต่เป็นสินส่วนตัว เช่น มีมาก่อนสมรส ได้มาโดยมรดกหรือการให้โดยเสน่หา (ม.1471) หรือซื้อด้วยเงินที่เป็นสินส่วนตัว (ม.1472) '
      + '· ถ้าจำนองไปโดยคู่สมรสไม่ยินยอม คู่สมรสฟ้องให้ศาลเพิกถอนได้ เว้นแต่คู่สมรสให้สัตยาบันแล้ว หรือผู้รับจำนองสุจริตและเสียค่าตอบแทน ภายใน 1 ปีนับแต่รู้เหตุ หรือ 10 ปีนับแต่วันจำนอง (ม.1480) '
      + '— ถ้าผู้กู้บอกว่าเป็นสินส่วนตัว ถามสำนักงานที่ดินว่าต้องให้คู่สมรสมาให้ถ้อยคำหรือไม่')
  }

  if (company) {
    const co = c.lender.company
    if (!cleanText(co.name)) err('lender', 'ใส่ชื่อบริษัทผู้ให้กู้ตามหนังสือรับรองบริษัท')
    const reg = idDigits(co.regNo)
    if (reg.length !== 13) err('lender', 'เลขทะเบียนนิติบุคคลต้องมี 13 หลัก (ดูจากหนังสือรับรองบริษัท · ใช้ในช่องเลขประจำตัวของ ท.ด.21)')
    else if (!isValidThaiId(reg)) err('lender', 'เลขทะเบียนนิติบุคคลผิด (หลักตรวจสอบไม่ตรง) — ดูจากหนังสือรับรองบริษัทอีกครั้ง')
    const a = co.address || {}
    if (!cleanText(a.houseNo) || !cleanText(a.tambon) || !cleanText(a.amphoe) || !cleanText(a.province)) err('lender', 'ใส่ที่ตั้งสำนักงานของบริษัทตามหนังสือรับรอง (เลขที่ ตำบล อำเภอ จังหวัด)')
    const director = co.director
    if (!cleanText(director.prefix) || !cleanText(director.firstName) || !cleanText(director.lastName)) err('lender', 'ใส่คำนำหน้า ชื่อ และนามสกุลของกรรมการผู้มีอำนาจลงนามแทนบริษัท')
    const directorId = idDigits(director.idNo)
    if (directorId && (directorId.length !== 13 || !isValidThaiId(directorId))) err('lender', 'เลขบัตรประชาชนของกรรมการผิด — ดูจากบัตรอีกครั้ง หรือเว้นว่างไว้ (ระบบใช้ชื่อกรรมการเท่านั้น)')
  } else {
    checkPerson('lender', c.lender.person, 'ผู้ให้กู้', { poa: c.poa.enabled, needIssue: false })
    const borrowerId = idDigits(c.borrower.idNo)
    if (borrowerId.length === 13 && borrowerId === idDigits(c.lender.person.idNo)) err('lender', 'ผู้กู้และผู้ให้กู้เป็นเลขบัตรเดียวกัน')
  }
  const bank = lenderBank(c)
  if (!cleanText(bank.name) || !cleanText(bank.accountNo)) warn('lender', 'ยังไม่มีบัญชีรับชำระดอกเบี้ยของผู้ให้กู้ — ใบสรุปยอดจะเว้นช่องทางการชำระเงินว่าง')

  // ทรัพย์ (ข้อหลักประกันเลื่อนเป็นข้อ 4 เมื่อไม่มีดอกเบี้ยล่วงหน้า)
  checkDeedList(c, { err, warn }, { clauseNo: k.prepaid > 0 ? 5 : 4 })
  if (c.property.kind === 'vacant') {
    note('property', 'ที่ดินเปล่า: โดยทั่วไปจำนองที่ดินไม่ครอบไปถึงเรือนโรงที่ผู้จำนองปลูกสร้างภายหลังวันจำนอง เว้นแต่สัญญาจำนองเขียนไว้โดยเฉพาะว่าให้ครอบไปถึง (ป.พ.พ. ม.719) '
      + '— ท.ด.21 ของที่ดินเปล่าไม่ได้เขียนไว้ ถ้าต้องการให้ครอบ ให้ขอสำนักงานที่ดินระบุในหนังสือสัญญาจำนอง')
  }
  note('property', 'สัญญาชุดนี้เขียนให้ผู้กู้เป็นเจ้าของที่ดินเอง ถ้าเจ้าของที่ดินเป็นคนอื่น (จำนองประกันหนี้ของผู้อื่น) ถ้อยคำและความรับผิดต่างออกไป เช่น ผู้จำนองไม่ต้องรับผิดเกินราคาทรัพย์ที่จำนอง (ป.พ.พ. ม.727/1) — ระบบยังไม่รองรับกรณีนี้')

  // เงิน
  const t = c.terms
  if (!(parseNumber(t.principal) > 0)) err('terms', 'ใส่จำนวนเงินกู้ (วงเงินจำนอง)')
  const rate = parseNumber(t.ratePerYear)
  if (!(rate > 0)) err('terms', 'ใส่อัตราดอกเบี้ยต่อปี (ร้อยละ)')
  else if (round4(rate) > MORTGAGE_RATE_CAP_PER_YEAR) {
    err('terms', `ดอกเบี้ยร้อยละ ${numberText(rate)} ต่อปี เกินเพดานร้อยละ 15 ต่อปี: ส่วนที่เกินกฎหมายให้ลดลงมาเป็นร้อยละ 15 (ป.พ.พ. ม.654) และการเรียกหรือรับดอกเบี้ยเกินอัตราที่กฎหมายกำหนดเป็นความผิดอาญา (พ.ร.บ.ห้ามเรียกดอกเบี้ยเกินอัตรา พ.ศ. 2560 ม.4)`)
  }
  const term = parseWholeNumber(t.termMonths)
  if (term === null || term < 1) err('terms', 'ระยะเวลาสัญญาต้องเป็นจำนวนเดือนเต็ม')
  else if (term > MAX_TERM_MONTHS) err('terms', `ระยะเวลาสัญญาเกิน ${MAX_TERM_MONTHS} เดือน — ระบบรองรับไม่เกิน 10 ปี (ข้อจำกัดของระบบ ไม่ใช่ข้อกฎหมาย)`)
  else if (k.period === 12 && term % 12) note('terms', `ชำระดอกเบี้ยปีละครั้ง แต่ระยะเวลา ${termText(term)} ไม่ครบปี — งวดสุดท้ายคิดดอกเบี้ยเฉพาะเดือนที่เหลือ`)
  const prepaid = parseWholeNumber(t.prepaidMonths)
  if (prepaid === null || prepaid < 0) err('terms', 'ใส่จำนวนเดือนที่ชำระดอกเบี้ยล่วงหน้า (ไม่มีให้ใส่ 0)')
  else if (term !== null && prepaid > term) err('terms', 'เดือนที่ชำระดอกเบี้ยล่วงหน้ามากกว่าระยะเวลาสัญญา')
  else if (term !== null && prepaid === term) warn('terms', 'ชำระดอกเบี้ยล่วงหน้าครบทุกเดือน — ตารางงวดจะว่าง เหลือชำระเงินต้นวันครบกำหนดอย่างเดียว')
  const fee = parseNumber(t.brokerFeeValue)
  if (cleanText(t.brokerFeeValue) && (fee === null || fee < 0)) err('terms', 'ค่านายหน้าต้องเป็นตัวเลข')
  else if (t.brokerFeeMode === 'percent' && fee > 100) err('terms', 'ค่านายหน้าเป็นร้อยละเกิน 100 ไม่ได้')
  if (cleanText(t.lenderFee) && k.lenderFee === null) err('terms', 'ค่าธรรมเนียมที่ผู้ให้กู้ได้รับต้องเป็นตัวเลข')
  const landCost = parseNumber(t.landOfficeCost)
  if (cleanText(t.landOfficeCost) && (landCost === null || landCost < 0)) err('terms', 'ค่าดำเนินการ ณ กรมที่ดินต้องเป็นตัวเลข')
  if (k.ready && k.feeCounted > 0 && k.effectiveAnnualRate > MORTGAGE_RATE_CAP_PER_YEAR) {
    err('terms', `ค่านายหน้าหรือค่าธรรมเนียมที่ผู้ให้กู้ได้รับเองเป็นดอกเบี้ยแฝง ต้องนับรวมกับดอกเบี้ย: รวมแล้ว ${numberText(k.effectiveAnnualRate)}% ต่อปี เกินเพดานร้อยละ 15 (ป.พ.พ. ม.654 · พ.ร.บ.ห้ามเรียกดอกเบี้ยเกินอัตรา พ.ศ. 2560 ม.4)`)
  }
  if (k.ready && k.brokerFee > 0 && !t.feeToLender) {
    if (company) warn('terms', 'ผู้ให้กู้เป็นบริษัทและมีค่านายหน้า: ถ้าบริษัทเป็นผู้รับค่านายหน้านี้เอง (หรือได้ส่วนแบ่ง) ให้ติ๊ก "ผู้ให้กู้ได้รับค่านายหน้านี้" เพราะต้องนับรวมกับดอกเบี้ยในเพดานร้อยละ 15 ต่อปี')
    else note('terms', 'ค่านายหน้าไม่นับในเพดาน 15% เพราะผู้ให้กู้ไม่ได้รับเอง — ถ้าผู้ให้กู้ได้ส่วนแบ่งใด ๆ ให้ติ๊ก "ผู้ให้กู้ได้รับค่านายหน้านี้"')
  }
  if (k.ready && k.netBeforeLandOffice !== null && k.netBeforeLandOffice <= 0) err('terms', 'หักดอกเบี้ยล่วงหน้าและค่านายหน้าแล้วผู้กู้ไม่ได้รับเงิน — ตรวจตัวเลข')
  if (landCost === null && k.ready) note('terms', 'ยังไม่ใส่ค่าดำเนินการ ณ กรมที่ดิน — ใบสรุปยอดเว้นช่องค่าดำเนินการและยอดสุทธิไว้')
  const penalty = parseNumber(t.penaltyRatePerYear)
  if (cleanText(t.penaltyRatePerYear) && (penalty === null || penalty < 0)) err('terms', 'อัตราเบี้ยปรับต้องเป็นตัวเลข (ไม่มีให้ใส่ 0 สัญญาจะไม่มีข้อเบี้ยปรับ)')
  else if (penalty > 0 && rate > 0 && round4(rate + penalty) > MORTGAGE_RATE_CAP_PER_YEAR) {
    const no = (k.prepaid > 0 ? 7 : 6)
    warn('terms', `ข้อ ${no} เบี้ยปรับร้อยละ ${numberText(penalty)} ต่อปีของยอดค้างชำระ รวมกับดอกเบี้ยแล้วเป็นร้อยละ ${numberText(round4(rate + penalty))} ต่อปี: `
      + 'โดยทั่วไปเบี้ยปรับเป็นคนละเรื่องกับดอกเบี้ย และถ้าสูงเกินส่วนศาลลดลงได้ (ป.พ.พ. ม.383) เว้นแต่ศาลเห็นว่าเป็นดอกเบี้ยแฝง ส่วนที่รวมแล้วเกินร้อยละ 15 ต่อปีจะเรียกไม่ได้ (ม.654) '
      + '· ถ้ายอดค้างชำระรวมดอกเบี้ยที่ค้าง ห้ามคิดดอกเบี้ยในดอกเบี้ยที่ค้างชำระ เว้นแต่ค้างไม่น้อยกว่า 1 ปีและตกลงเป็นหนังสือให้ทบเข้าต้นเงิน (ม.655) — ให้ทนายตรวจข้อนี้ก่อนใช้')
  }
  if (k.fees) {
    const f = k.fees
    note('terms', `ค่าใช้จ่ายที่สำนักงานที่ดินน่าจะเรียกเก็บ รวมประมาณ ${moneyText(f.total)} บาท: ค่าจดทะเบียนจำนองร้อยละ 1 ของวงเงินจำนอง ไม่เกิน 200,000 บาท${f.documents > 1 ? `ต่อฉบับ (${f.documents} ฉบับ)` : ''} ${moneyText(f.registration)} บาท `
      + `· อากรแสตมป์เมื่อให้ถือสัญญาจำนองเป็นหลักฐานการกู้ยืม 1 บาททุก 2,000 บาท ไม่เกิน 10,000 บาท ${moneyText(f.stamp)} บาท · อากรคู่ฉบับ ${f.duplicate} บาท · ค่าคำขอแปลงละ 5 บาท ${moneyText(f.requests)} บาท`
      + `${f.poa ? ` · ค่ามอบอำนาจเรื่องละ 20 บาท ${moneyText(f.poa)} บาท` : ''} — ตัวเลขจริงตามที่สำนักงานที่ดินเรียกเก็บ ใส่เองในช่องค่าดำเนินการ ณ กรมที่ดิน `
      + '· สัญญากู้เงินที่พิมพ์จากระบบเป็นเอกสารกู้ยืมอีกฉบับ ถามสำนักงานบัญชีว่าต้องติดอากรแสตมป์ด้วยหรือไม่')
  }
  note('terms', 'โดยทั่วไปถ้าบังคับจำนองแล้วขายทอดตลาดได้เงินสุทธิน้อยกว่าหนี้ที่ค้าง หรือเอาทรัพย์จำนองหลุดแล้วราคาต่ำกว่าหนี้ ผู้กู้ไม่ต้องรับผิดส่วนที่ขาด และข้อตกลงที่ต่างจากนี้เป็นโมฆะ (ป.พ.พ. ม.733) — วงเงินจึงไม่ควรเกินราคาที่ขายทรัพย์ได้จริง')

  // ท.ด.21
  if (c.poa.enabled) {
    checkPerson('poa', c.poa.attorney, 'ผู้รับมอบอำนาจ', { poa: true, contractParty: false })
    if (!cleanText(c.poa.writtenAt)) err('poa', 'ใส่ "เขียนที่" ของหนังสือมอบอำนาจ')
    if (c.poa.date && signDate && c.poa.date > signDate) err('poa', 'วันที่ในหนังสือมอบอำนาจอยู่หลังวันทำสัญญา')
    const groups = mortgageGroupAmounts(c, k)
    if (groups.length > 1) {
      note('poa', `โฉนดอยู่ ${groups.length} กลุ่ม (${c.poa.split === 'deed' ? 'แยกโฉนดละฉบับ' : 'ต่างตำบล'}) ระบบทำ ท.ด.21 ${groups.length} ฉบับ`)
      if (c.property.kind === 'building') warn('poa', `ท.ด.21 ทั้ง ${groups.length} ฉบับระบุสิ่งปลูกสร้างเดียวกัน — ถ้าตั้งอยู่บนแปลงเดียว ฉบับของแปลงอื่นจะไม่ตรงกับของจริง ตรวจก่อนยื่นสำนักงานที่ดิน`)
      if (groups.some((g) => !(g.amount > 0))) err('poa', `ท.ด.21 มี ${groups.length} ฉบับ: ใส่วงเงินจำนองของแต่ละฉบับเอง (ระบบไม่แบ่งเงินให้)`)
      else if (k.ready) {
        const total = groups.reduce((sum, g) => sum + toSatang(g.amount), 0)
        const over = groups.findIndex((g) => toSatang(g.amount) > toSatang(k.principal))
        if (over >= 0) warn('poa', `วงเงินจำนองใน ท.ด.21 ฉบับที่ ${over + 1} มากกว่าเงินกู้ ${moneyText(k.principal)} บาท — ตรวจตัวเลข`)
        if (total !== toSatang(k.principal)) {
          warn('poa', `วงเงินจำนองใน ท.ด.21 ทุกฉบับรวมกันได้ ${moneyText(total / 100)} บาท ไม่เท่ากับเงินกู้ ${moneyText(k.principal)} บาท `
            + '— ถ้าตั้งใจให้แต่ละแปลงประกันหนี้ทั้งก้อน ตรวจกับสำนักงานที่ดินว่าจดแบบไหน ค่าจดทะเบียนคิดตามวงเงินของแต่ละฉบับ')
        }
      }
    }
    if (k.ready && groups.length && groups.every((g) => g.amount > 0)) {
      const longest = Math.max(...groups.map((g) => visibleLength(mortgagePowersText(c, k, g))))
      if (longest > POA_POWERS_CAPACITY) warn('poa', 'ข้อความอำนาจใน ท.ด.21 ยาว ระบบจะย่อตัวอักษรให้พอ 4 บรรทัด — เปิดดูตัวอย่างก่อนพิมพ์')
    }
  }

  return { errors, warnings, notes, computed: k }
}

// ---------- ป้ายชื่อในรายการ ----------

export function mortgageCaseLabel(c) {
  const deed = filledDeeds(c)[0]
  const place = deed ? [cleanPlace(deed.amphoe), cleanPlace(deed.province)].filter(Boolean).join(' ') : ''
  return ['จำนอง', personName(c.borrower) || 'ยังไม่ระบุผู้กู้', place, thaiDateShort(c.contract.signDate)].filter(Boolean).join(' · ').slice(0, 200)
}
