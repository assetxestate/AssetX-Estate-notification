// ชุดเอกสารนิติกรรมที่ดิน — เริ่มที่ "ขายฝาก" (เจ้าของขอ 2 ธ.ค. 2569: เดิมเตรียมเอกสารเองทั้งหมด กินเวลาและข้อมูลผิดบ่อย)
// หลักการ: กรอกข้อมูลดีลครั้งเดียว แล้วออกเอกสารทุกฉบับจากชุดข้อมูลเดียวกัน · ตัวเลขที่คำนวณได้ห้ามให้คนพิมพ์ซ้ำ
// ตรรกะล้วน ใช้ทั้งหน้าเว็บ (src/LandDocsPage.jsx) ตัวพิมพ์ (src/lib/landDocsPrint.js) และเซิร์ฟเวอร์ (server/land-docs.js ใช้ normalize)
//
// สูตรเงินตามงานจริงของเจ้าของ (ตรวจกับ 4 ดีลเดิม):
//   สินไถ่ต่อเดือน = ราคาขายฝาก × อัตราต่อเดือน
//   สินไถ่ในสัญญา  = ราคาขายฝาก + สินไถ่ต่อเดือน × (จำนวนเดือน − เดือนที่ชำระล่วงหน้า)
//   งวดที่ i ครบวันที่ = วันทำสัญญา + (เดือนล่วงหน้า + i) เดือน (ชนวันสิ้นเดือน) · งวดสุดท้ายตรงวันครบกำหนดไถ่
// ข้อกฎหมายที่ด่านตรวจอ้าง มาจากคลังความรู้ research/knowledge_base.json (ข้อ act-* และ deed-spouse*) ทุกข้อเป็นตัวบททางการ
import {
  addMonths,
  addressText,
  ageOn,
  areaSqw,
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
  thaiDateCompact,
  thaiDateLong,
  thaiDateParts,
  thaiDateShort,
  thaiDateSlash,
  termText,
  toSatang,
} from './thaiDocText.js'

export const LAND_DOC_VERSION = 1
export const RATE_CAP_PER_YEAR = 15 // พ.ร.บ.ขายฝาก 2562 ม.8 · ป.พ.พ. ม.499
export const MAX_TERM_MONTHS = 120 // ป.พ.พ. ม.494 อสังหาริมทรัพย์ไม่เกิน 10 ปี
export const MAX_DEEDS = 20
export const MAX_EXTRA_CLAUSES = 10

export const PERSON_ROLES = {
  investor: 'ผู้ซื้อฝาก (นายทุน)',
  attorney: 'ผู้รับมอบอำนาจ',
  witness: 'พยาน',
}

export const MARITAL_STATUS = {
  single: 'ไม่ได้จดทะเบียนสมรส (โสด)',
  married: 'จดทะเบียนสมรสอยู่',
  divorced: 'จดทะเบียนหย่าแล้ว',
  widowed: 'คู่สมรสเสียชีวิต',
}

// สภาพทรัพย์ → เลือกถ้อยคำข้อ 9 (ส่งมอบเมื่อไม่ไถ่) และหัวสัญญา
export const PROPERTY_KINDS = {
  vacant: 'ที่ดินเปล่า',
  tenant: 'ที่ดินมีผู้เช่าชั่วคราว (สิ่งปลูกสร้างเป็นของผู้เช่า)',
  building: 'ที่ดินพร้อมสิ่งปลูกสร้าง',
}

// การใช้ประโยชน์ขณะขายฝาก → ตัดสินว่า พ.ร.บ.ขายฝาก 2562 ใช้กับดีลนี้หรือไม่ (ม.4 ดูข้อเท็จจริงขณะขายฝาก ไม่ใช่ถ้อยคำในสัญญา)
export const PROPERTY_USES = {
  agriculture: 'ใช้ทำเกษตรกรรม',
  residence: 'ใช้อยู่อาศัย',
  other: 'อื่น ๆ (ไม่ได้ใช้ทำเกษตรหรืออยู่อาศัย)',
}

export const PAYMENT_METHODS = {
  cheque_cash: 'แคชเชียร์เช็คและเงินสด',
  cheque: 'แคชเชียร์เช็ค',
  cash: 'เงินสด',
}

export const POA_SPLIT = {
  tambon: 'แยกตามตำบล (โฉนดตำบลเดียวกันอยู่ฉบับเดียวกัน)',
  deed: 'แยกโฉนดละฉบับ',
}

// สถานะแฟ้ม (ตาราง land_doc_cases.status) · จดทะเบียนแล้ว = ล็อกข้อมูลไว้ให้ตรงกับเอกสารที่เซ็นไปแล้ว
export const CASE_STATUS = {
  draft: 'กำลังเตรียมเอกสาร',
  registered: 'จดทะเบียนแล้ว',
  cancelled: 'ยกเลิก (ดีลไม่เกิด)',
}

// ถ้อยคำสภาพทรัพย์แบบมีผู้เช่า (จากสัญญาที่ดินปทุมธานีของเจ้าของ) — ใส่ให้เมื่อเลือกสภาพทรัพย์ "มีผู้เช่า" แล้วแก้ได้
export const TENANT_NOTE_TEMPLATE = [
  'ทรัพย์สินที่ขายฝากตามสัญญานี้เป็นที่ดินเปล่า ปัจจุบันมีบุคคลภายนอกเช่าพื้นที่บางส่วนเป็นการชั่วคราวแบบรายเดือน โดยสิ่งปลูกสร้างบนที่ดินทั้งหมดเป็นของผู้เช่า ไม่ถือเป็นส่วนหนึ่งของทรัพย์สินที่ขายฝาก และ “ผู้ขายฝาก” รับรองว่า',
  '(1) สัญญาเช่าดังกล่าวเป็นการเช่าชั่วคราวแบบรายเดือน ไม่มีสัญญาระยะยาวและไม่ได้จดทะเบียน',
  '(2) ระบบน้ำและไฟฟ้าบนที่ดินเป็นการขอใช้ชั่วคราวในนามผู้เช่า ไม่ใช่สาธารณูปโภคถาวร',
  '(3) ไม่มียอดค้างชำระค่าน้ำ ค่าไฟฟ้า และค่าเช่าใด ๆ ณ วันทำสัญญานี้',
  '(4) “ผู้ขายฝาก” จะแจ้งผู้เช่าให้ทราบถึงการโอนกรรมสิทธิ์ภายใน 7 วัน นับแต่วันจดทะเบียน',
].join('\n')

// ---------- โครงข้อมูลว่าง ----------

export function emptyAddress() {
  return { houseNo: '', village: '', moo: '', soi: '', road: '', tambon: '', amphoe: '', province: '', postcode: '' }
}

export function emptyPerson() {
  return {
    prefix: '', firstName: '', lastName: '',
    idNo: '', idIssueDate: '', idExpiryDate: '', idLifetime: false,
    birthDate: '', age: '',
    ethnicity: 'ไทย', nationality: 'ไทย', father: '', mother: '',
    address: emptyAddress(), phone: '', maritalStatus: '',
    bank: { name: '', accountName: '', accountNo: '' },
  }
}

export function emptyDeed() {
  return { deedNo: '', landNo: '', surveyPage: '', mapSheet: '', rai: '', ngan: '', wa: '', tambon: '', amphoe: '', province: '' }
}

export function emptyKhaifakCase() {
  return {
    v: LAND_DOC_VERSION,
    kind: 'khaifak',
    contract: { runningNo: '1', signDate: '', landOffice: '', madeAt: '' },
    seller: emptyPerson(),
    buyer: emptyPerson(),
    buyerPersonId: null,
    property: { kind: 'vacant', use: '', buildingText: '', conditionNote: '', deeds: [emptyDeed()] },
    terms: {
      price: '', ratePerMonth: '', termMonths: '12', prepaidMonths: '', principalAfterMonths: '6',
      halfMonthPayments: false, commonFee: false, fireInsurance: null, paymentMethod: 'cheque_cash',
      brokerFeeMode: 'percent', brokerFeeValue: '', feeToBuyer: false, landOfficeCost: '', extraClauses: [],
    },
    witnesses: ['', ''],
    poa: { enabled: true, attorneyPersonId: null, attorney: emptyPerson(), writtenAt: '', date: '', split: 'tambon', amounts: {}, witnesses: ['', ''] },
    note: '',
  }
}

// ---------- ทำความสะอาดข้อมูล (หน้าเว็บตอนโหลด · เซิร์ฟเวอร์ก่อนบันทึก) — ตัดคีย์แปลกปลอม จำกัดความยาว ----------

export const obj = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})
export const oneOf = (value, table, fallback) => (Object.hasOwn(table, value) ? value : fallback)
export const dateOrEmpty = (value) => (parseIsoDate(value) ? String(value).trim() : '')
export const positiveIntOrNull = (value) => { const n = Number(value); return Number.isInteger(n) && n > 0 ? n : null }
export const pair = (value) => { const list = Array.isArray(value) ? value : []; return [cleanText(list[0], 120), cleanText(list[1], 120)] }

export function normalizeAddress(raw) {
  const r = obj(raw)
  return {
    houseNo: cleanText(r.houseNo, 40), village: cleanText(r.village, 120), moo: cleanText(r.moo, 20),
    soi: cleanText(r.soi, 120), road: cleanText(r.road, 120), tambon: cleanText(r.tambon, 80),
    amphoe: cleanText(r.amphoe, 80), province: cleanText(r.province, 80), postcode: cleanText(r.postcode, 10),
  }
}

export function normalizePerson(raw) {
  const r = obj(raw)
  const bank = obj(r.bank)
  return {
    prefix: cleanText(r.prefix, 40), firstName: cleanText(r.firstName, 80), lastName: cleanText(r.lastName, 80),
    idNo: idDigits(r.idNo).slice(0, 13),
    idIssueDate: dateOrEmpty(r.idIssueDate), idExpiryDate: dateOrEmpty(r.idExpiryDate), idLifetime: r.idLifetime === true,
    birthDate: dateOrEmpty(r.birthDate), age: cleanText(r.age, 3),
    ethnicity: r.ethnicity === undefined ? 'ไทย' : cleanText(r.ethnicity, 40),
    nationality: r.nationality === undefined ? 'ไทย' : cleanText(r.nationality, 40),
    father: cleanText(r.father, 120), mother: cleanText(r.mother, 120),
    address: normalizeAddress(r.address), phone: cleanText(r.phone, 40),
    maritalStatus: oneOf(r.maritalStatus, MARITAL_STATUS, ''),
    bank: { name: cleanText(bank.name, 80), accountName: cleanText(bank.accountName, 120), accountNo: cleanText(bank.accountNo, 40) },
  }
}

export function normalizeDeed(raw) {
  const r = obj(raw)
  const deed = {}
  for (const key of Object.keys(emptyDeed())) deed[key] = cleanText(r[key], 60)
  return deed
}

function normalizeAmounts(raw) {
  const out = {}
  for (const [key, value] of Object.entries(obj(raw)).slice(0, MAX_DEEDS)) {
    const k = cleanText(key, 200)
    if (!k) continue
    const v = obj(value)
    out[k] = { price: cleanText(v.price, 20), redemption: cleanText(v.redemption, 20) }
  }
  return out
}

export function normalizeKhaifakCase(raw) {
  const r = obj(raw)
  const contract = obj(r.contract)
  const property = obj(r.property)
  const terms = obj(r.terms)
  const poa = obj(r.poa)
  const deeds = (Array.isArray(property.deeds) ? property.deeds : []).slice(0, MAX_DEEDS).map(normalizeDeed)
  return {
    v: LAND_DOC_VERSION,
    kind: 'khaifak',
    contract: {
      runningNo: cleanText(contract.runningNo ?? '1', 6),
      signDate: dateOrEmpty(contract.signDate),
      landOffice: cleanText(contract.landOffice, 160),
      madeAt: cleanText(contract.madeAt, 200),
    },
    seller: normalizePerson(r.seller),
    buyer: normalizePerson(r.buyer),
    buyerPersonId: positiveIntOrNull(r.buyerPersonId),
    property: {
      kind: oneOf(property.kind, PROPERTY_KINDS, 'vacant'),
      use: oneOf(property.use, PROPERTY_USES, ''),
      buildingText: cleanText(property.buildingText, 200),
      conditionNote: cleanMultiline(property.conditionNote, 3000),
      deeds: deeds.length ? deeds : [emptyDeed()],
    },
    terms: {
      price: cleanText(terms.price, 20),
      ratePerMonth: cleanText(terms.ratePerMonth, 10),
      termMonths: cleanText(terms.termMonths ?? '12', 4),
      prepaidMonths: cleanText(terms.prepaidMonths, 4),
      principalAfterMonths: cleanText(terms.principalAfterMonths ?? '6', 4),
      halfMonthPayments: terms.halfMonthPayments === true,
      commonFee: terms.commonFee === true,
      fireInsurance: typeof terms.fireInsurance === 'boolean' ? terms.fireInsurance : null,
      paymentMethod: oneOf(terms.paymentMethod, PAYMENT_METHODS, 'cheque_cash'),
      brokerFeeMode: terms.brokerFeeMode === 'amount' ? 'amount' : 'percent',
      brokerFeeValue: cleanText(terms.brokerFeeValue, 20),
      feeToBuyer: terms.feeToBuyer === true,
      landOfficeCost: cleanText(terms.landOfficeCost, 20),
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
      amounts: normalizeAmounts(poa.amounts),
      witnesses: pair(poa.witnesses),
    },
    note: cleanMultiline(r.note, 2000),
  }
}

// ---------- คำนวณ ----------

export const fromSatang = (satang) => (satang === null || satang === undefined ? null : satang / 100)
export const round4 = (n) => Math.round(n * 10000) / 10000

export function personAge(person, onIso) {
  const fromBirth = ageOn(person?.birthDate, onIso)
  if (fromBirth !== null) return fromBirth
  return parseWholeNumber(person?.age)
}

export function fireInsuranceOn(c) {
  return typeof c.terms.fireInsurance === 'boolean' ? c.terms.fireInsurance : c.property.kind === 'building'
}

export function actApplies(c) {
  // null = ยังไม่ระบุการใช้ประโยชน์ (ตัดสินไม่ได้)
  if (!c.property.use) return null
  return c.property.use === 'agriculture' || c.property.use === 'residence'
}

export function computeKhaifak(c) {
  const t = c.terms
  const price = parseNumber(t.price)
  const rate = parseNumber(t.ratePerMonth)
  const term = parseWholeNumber(t.termMonths)
  const prepaid = parseWholeNumber(t.prepaidMonths)
  const signDate = parseIsoDate(c.contract.signDate) ? c.contract.signDate : ''
  const ready = price > 0 && rate > 0 && term > 0 && prepaid !== null && prepaid >= 0 && prepaid <= term

  const priceSatang = price > 0 ? toSatang(price) : null
  const monthlySatang = ready ? Math.round(Number(((priceSatang * rate) / 100).toFixed(6))) : null
  const installments = ready ? term - prepaid : null

  const feeValue = parseNumber(t.brokerFeeValue)
  let brokerFeeSatang = 0
  if (feeValue !== null && feeValue > 0) {
    if (t.brokerFeeMode === 'amount') brokerFeeSatang = toSatang(feeValue)
    else brokerFeeSatang = priceSatang === null ? null : Math.round(Number(((priceSatang * feeValue) / 100).toFixed(6)))
  }
  const landOfficeCost = parseNumber(t.landOfficeCost)
  const landOfficeSatang = landOfficeCost === null ? null : toSatang(landOfficeCost)

  const prepaidSatang = ready ? monthlySatang * prepaid : null
  const netBeforeLandOffice = ready && brokerFeeSatang !== null ? priceSatang - prepaidSatang - brokerFeeSatang : null
  const netToSeller = netBeforeLandOffice !== null && landOfficeSatang !== null ? netBeforeLandOffice - landOfficeSatang : null

  const interestTotalSatang = ready ? monthlySatang * term : null
  const feeCounted = t.feeToBuyer && brokerFeeSatang ? brokerFeeSatang : 0
  const effectiveAnnualRate = ready ? round4(((interestTotalSatang + feeCounted) / priceSatang) * (12 / term) * 100) : null

  const endDate = ready && signDate ? addMonths(signDate, term) : ''
  const schedule = []
  if (ready && signDate) {
    for (let i = 1; i <= installments; i += 1) {
      schedule.push({
        no: i,
        date: addMonths(signDate, prepaid + i),
        amount: monthlySatang / 100,
        remaining: (monthlySatang * (installments - i)) / 100,
      })
    }
  }

  return {
    ready,
    price: ready ? priceSatang / 100 : price,
    rate,
    term,
    prepaid,
    installments,
    monthly: fromSatang(monthlySatang),
    prepaidAmount: fromSatang(prepaidSatang),
    interestTotal: fromSatang(interestTotalSatang),
    interestRemaining: ready ? (monthlySatang * installments) / 100 : null,
    redemption: ready ? (priceSatang + monthlySatang * installments) / 100 : null,
    annualRate: rate > 0 ? round4(rate * 12) : null,
    effectiveAnnualRate,
    brokerFee: fromSatang(brokerFeeSatang),
    brokerFeePercent: t.brokerFeeMode === 'percent' && feeValue > 0 ? feeValue : null,
    landOfficeCost: fromSatang(landOfficeSatang),
    netBeforeLandOffice: fromSatang(netBeforeLandOffice),
    netToSeller: fromSatang(netToSeller),
    signDate,
    endDate,
    installmentDay: signDate ? parseIsoDate(signDate).d : null,
    schedule,
  }
}

// ---------- โฉนดและกลุ่มของ ท.ด.21 ----------

const deedHasValue = (deed) => Object.values(deed || {}).some((v) => cleanText(v, 60))

export function filledDeeds(c) {
  return c.property.deeds.filter(deedHasValue)
}

export const uniqueJoin = (values) => [...new Set(values.map((v) => cleanText(v, 60)).filter(Boolean))].join(', ')

// ท.ด.21 ระบุทำเลของ "ที่ดินแปลงเครื่องหมายข้างบนนี้" ได้ตำบลเดียว: โฉนดต่างตำบลต้องแยกฉบับ (หรือเลือกแยกโฉนดละฉบับ)
export function poaGroups(c) {
  const groups = []
  const index = new Map()
  for (const deed of filledDeeds(c)) {
    const key = c.poa.split === 'deed'
      ? `deed:${cleanText(deed.deedNo, 40)}|${cleanPlace(deed.province)}`
      : `tambon:${cleanPlace(deed.province)}|${cleanPlace(deed.amphoe)}|${cleanPlace(deed.tambon)}`
    let group = index.get(key)
    if (!group) {
      group = { key, deeds: [], tambon: cleanPlace(deed.tambon), amphoe: cleanPlace(deed.amphoe), province: cleanPlace(deed.province) }
      index.set(key, group)
      groups.push(group)
    }
    group.deeds.push(deed)
  }
  return groups
}

// ราคาและสินไถ่ของแต่ละฉบับ: ฉบับเดียว = ยอดของสัญญา · หลายฉบับ = เจ้าของกรอกเอง (ระบบไม่แบ่งเงินให้เอง) และต้องรวมได้เท่าสัญญา
export function poaGroupAmounts(c, k) {
  const groups = poaGroups(c)
  if (groups.length <= 1) return groups.map((g) => ({ ...g, price: k.price, redemption: k.redemption, auto: true }))
  return groups.map((g) => {
    const a = c.poa.amounts?.[g.key] || {}
    return { ...g, price: parseNumber(a.price), redemption: parseNumber(a.redemption), auto: false }
  })
}

export const subjectText = (c) => (c.property.kind === 'building' ? 'ที่ดินพร้อมสิ่งปลูกสร้าง' : 'ที่ดิน')

// สิ่งปลูกสร้างตามที่กรอก ("อาคารพาณิชย์ 1 ชั้น เลขที่ …") · ตัดคำที่เอกสารเติมให้เองออก กันพิมพ์ซ้ำเมื่อกรอกว่า "พร้อมสิ่งปลูกสร้าง…"
//   พร้อม… = ท.ด.21 · พร้อมสิ่งปลูกสร้าง… = สัญญาข้อ 1
export const withBuilding = (c) => `พร้อม${cleanText(c.property.buildingText, 200).replace(/^พร้อม\s*/, '') || 'สิ่งปลูกสร้าง'}`
export const buildingDetail = (c) => withBuilding(c).replace(/^พร้อม(?:สิ่งปลูกสร้าง\s*)?/, '')

// ทรัพย์มีสิ่งปลูกสร้าง: ระบุว่าเป็นอะไรและเลขที่เท่าไร ตามใบที่เจ้าของใช้จริง ("ที่ดินแปลงเครื่องหมายข้างบนนี้พร้อมบ้านเดี่ยว จำนวน 1 หลัง เลขที่ …")
export function poaPowersText(c, k, group) {
  const count = group.deeds.length > 1 ? ` จำนวน ${group.deeds.length} แปลง` : ''
  const building = c.property.kind === 'building' ? `${count ? ' ' : ''}${withBuilding(c)}` : ''
  return `รับซื้อฝากที่ดินแปลงเครื่องหมายข้างบนนี้${count}${building} มีกำหนด ${termText(k.term)} จาก${personName(c.seller)} `
    + `ในราคา ${moneyText(group.price)} บาท (${bahtText(group.price)}) `
    + `กำหนดสินไถ่ในราคา ${moneyText(group.redemption)} บาท (${bahtText(group.redemption)}) `
    + 'ตลอดจนให้ถ้อยคำต่าง ๆ ต่อหน้าพนักงานเจ้าหน้าที่ และยินยอมให้ผู้รับมอบอำนาจเข้าทำการแทนในนามตนเอง และหรือเป็นตัวแทนของอีกฝ่ายหนึ่งด้วย'
}

// คำในช่องอำนาจที่ห้ามถูกตัดคนละบรรทัด: ชื่อผู้ขายฝาก กำหนดเวลา และคำบรรยายสิ่งปลูกสร้าง ("อาคารพาณิชย์" "1 ชั้น" "เลขที่ 10/2" · ตัวตัดคำแยก 10 / 2 ออกจากกัน)
// ตัวเลขโดด ๆ ไม่ใส่ (จะไปตรงกับกลางจำนวนเงินแล้วทำให้จำนวนเงินถูกตัด) · คำที่ยาวมากปล่อยให้ตัดตามปกติ · จำนวนเงินและคำร่วมกับสัญญาอยู่ใน KEEP_TOGETHER ของตัวพิมพ์
export const POA_WHOLE_WORDS = ['ตลอดจน', 'ต่าง ๆ', 'เจ้าหน้าที่', 'ผู้รับมอบอำนาจ']
export function buildingKeepPhrases(c) {
  const building = c.property.kind === 'building'
    ? withBuilding(c).slice('พร้อม'.length).match(/[^\s\d]*เลขที่\s?\S+|\d\S* [ก-๙]+|\d+\/\S+|[^\s\d]{4,}/g) || []
    : []
  return building.filter((phrase) => phrase.length <= 40)
}
export function poaKeepPhrases(c, k) {
  return [...personName(c.seller).split(/\s+/), `มีกำหนด ${termText(k.term)}`, ...POA_WHOLE_WORDS, ...buildingKeepPhrases(c)].filter(Boolean)
}

// สระบน-ล่างและวรรณยุกต์ไม่กินที่ในบรรทัด: นับเฉพาะตัวที่กินที่ เพื่อประมาณว่าข้อความอำนาจล้น 4 บรรทัดของแบบฟอร์มหรือไม่
const COMBINING = /[ัิ-ฺ็-๎]/g
export const POA_POWERS_CAPACITY = 300
export function visibleLength(text) {
  return String(text || '').replace(COMBINING, '').length
}

export const dashIfEmpty = (value) => cleanText(value, 120) || '-'
export const stripLead = (value, pattern) => cleanText(value, 120).replace(pattern, '').trim()

// ช่อง ตรอก/ซอย พิมพ์ขีดเสมอทั้งผู้มอบและผู้รับมอบอำนาจ แม้กรอกหมู่บ้านหรือซอยไว้ (เจ้าของสั่ง 24 ธ.ค. 2569 · ใบที่เคยใช้จริงก็ไม่ได้ระบุ)
export function td21PersonFields(person, start, onIso) {
  const a = person.address || {}
  const digits = idDigits(person.idNo)
  const id = {}
  for (let i = 0; i < 13; i += 1) id[`Text${start + 1 + i}`] = digits[i] || ''
  return {
    [`Text${start}`]: personName(person),
    ...id,
    [`Text${start + 14}`]: String(personAge(person, onIso) ?? ''),
    [`Text${start + 15}`]: cleanText(person.ethnicity, 40),
    [`Text${start + 16}`]: cleanText(person.nationality, 40),
    [`Text${start + 17}`]: dashIfEmpty(person.father),
    [`Text${start + 18}`]: dashIfEmpty(person.mother),
    [`Text${start + 19}`]: cleanText(a.houseNo, 40),
    [`Text${start + 20}`]: dashIfEmpty(stripLead(a.moo, /^(หมู่ที่|หมู่|ม\.)\s*/)),
    [`Text${start + 21}`]: '-',
    [`Text${start + 22}`]: dashIfEmpty(stripLead(a.road, /^(ถนน|ถ\.)\s*/)),
    [`Text${start + 23}`]: cleanPlace(a.tambon),
    [`Text${start + 24}`]: cleanPlace(a.amphoe),
    [`Text${start + 25}`]: isBangkok(a.province) ? 'กรุงเทพมหานคร' : cleanPlace(a.province),
    [`Text${start + 26}`]: dashIfEmpty(person.phone),
  }
}

// ค่าของทุกช่องใน ท.ด.21 (ชื่อช่องตามแบบฟอร์มทางการ ดู src/lib/td21Fields.js) · ผู้มอบอำนาจ = ผู้ซื้อฝาก ผู้รับมอบอำนาจ = ผู้ที่ไปสำนักงานที่ดินแทน
export function td21Values(c, k, group) {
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
    Text8: `รับซื้อฝาก${subjectText(c)} มีกำหนด ${termText(k.term)}`,
    Text9: cleanText(c.poa.writtenAt, 200),
    Text10: date.day,
    Text11: date.month,
    Text12: date.year,
    ...td21PersonFields(c.buyer, 13, onIso),
    ...td21PersonFields(c.poa.attorney, 40, onIso),
    Text71: personName(c.buyer),
    Text72: cleanText(c.poa.witnesses[0], 120),
    Text78: cleanText(c.poa.witnesses[1], 120),
  }
}

// ---------- สัญญาขายฝาก ----------

export function contractNumber(c) {
  const running = parseWholeNumber(c.contract.runningNo)
  const date = thaiDateCompact(c.contract.signDate)
  if (running === null || running < 1 || !date) return ''
  return `${String(running).padStart(5, '0')}/${date}`
}

// ข้อความสัญญาเป็นบรรทัด ๆ: หนึ่งบรรทัด = รายการชิ้นข้อความ (สตริงธรรมดา หรือ { t, b, w }) ให้ตัวพิมพ์ทำ HTML เอง
//   b = ตัวหนา ตามจุดที่สัญญาฉบับที่ใช้จริงเน้นไว้ · w = ทั้งชิ้นอยู่บรรทัดเดียวกัน
//   ขึ้นบรรทัดใหม่เฉพาะจุดที่ฉบับจริงขึ้น ที่เหลือตัดบรรทัดตามความกว้างกระดาษ · text = ข้อความล้วนของทุกบรรทัดต่อกัน
export const bold = (t) => ({ t, b: true })
export const whole = (t) => ({ t, w: true })
// ชื่อและที่อยู่: ขึ้นบรรทัดใหม่ได้เฉพาะตรงเว้นวรรค และเลขอยู่กับคำหน้าเสมอ ("หมู่ที่ 1" "จังหวัดนนทบุรี 11000")
export const wordRuns = (text, extra = {}) => text.split(/ (?!\d)/).flatMap((word, i) => (i ? [' ', { ...extra, ...whole(word) }] : [{ ...extra, ...whole(word) }]))
export const lineText = (line) => line.map((run) => (typeof run === 'string' ? run : run.t)).join('')
export const block = (lines, extra = {}) => ({ text: lines.map(lineText).join(' '), lines, ...extra })

export const Q = (text) => `“${text}”`
const SELLER = Q('ผู้ขายฝาก')
const BUYER = Q('ผู้ซื้อฝาก')

function partyRuns(person, onIso) {
  const age = personAge(person, onIso)
  const issue = thaiDateShort(person.idIssueDate)
  const expiry = person.idLifetime ? 'ตลอดชีพ' : thaiDateShort(person.idExpiryDate)
  return [
    ...wordRuns(personName(person), { b: true }),
    `${age !== null ? ` อายุ ${age} ปี` : ''} ถือบัตรประจำตัวประชาชนเลขที่ ${formatThaiId(person.idNo)} `,
    ...(issue ? [whole(`ออกบัตรวันที่ ${issue}`), ' '] : []),
    ...(expiry ? [whole(`บัตรหมดอายุ${person.idLifetime ? ' ' : 'วันที่ '}${expiry}`), ' '] : []),
    ...wordRuns(`อยู่บ้านเลขที่ ${addressText(person.address)}`),
  ]
}

// เนื้อที่ตามแบบสัญญาฉบับจริง: ทุกแปลงไม่ถึง 1 ไร่ เขียนรวมเป็นตารางวา ("เนื้อที่รวม 150 ตารางวา") · มีแปลงตั้งแต่ 1 ไร่ เขียน ไร่ งาน ตารางวา ทุกแปลง
export function contractAreaText(deed, inSquareWa) {
  return inSquareWa ? `เนื้อที่รวม ${numberText(areaSqw(deed))} ตารางวา` : `เนื้อที่ ${areaText(deed)}`
}

// โฉนดในข้อ 1 สองบรรทัด ตามฉบับจริง · แปลงเดียว: ขึ้นบรรทัดใหม่ก่อนตำบล · หลายแปลง: "- โฉนดที่ 1 : เลขที่ …" ขึ้นบรรทัดใหม่ก่อนอำเภอ
// (บรรทัดแรกยาวเกินราว 100 ตัวอักษร เช่น มีเลขระวาง: ตำบลลงไปบรรทัดที่สอง ไม่ให้กลายเป็นสามบรรทัด)
function deedBlocks(deeds) {
  const inSquareWa = deeds.every((deed) => !(parseNumber(deed.rai) > 0))
  return deeds.map((deed, i) => deedBlock(deed, i, deeds.length, inSquareWa))
}

function deedBlock(deed, index, count, inSquareWa) {
  const mapSheet = cleanText(deed.mapSheet, 60)
  const numbers = [
    `${cleanText(deed.deedNo, 40)} ${contractAreaText(deed, inSquareWa)} เลขที่ดิน ${cleanText(deed.landNo, 40)} หน้าสำรวจ ${cleanText(deed.surveyPage, 40)}`,
    ...(mapSheet ? [' ', whole(`ระวาง ${mapSheet}`)] : []),
  ]
  const { sub, district, province } = localityParts(deed)
  const place = (...parts) => wordRuns(parts.filter(Boolean).join(' '))
  if (count <= 1) return block([['โฉนดที่ดินเลขที่ ', ...numbers], place(sub, district, province)])
  const first = ['- ', bold(`โฉนดที่ ${index + 1}`), ' : เลขที่ ', ...numbers]
  if (lineText(first).length + sub.length > 100) return block([first, place(sub, district, province)])
  return block([[...first, ' ', whole(sub)], place(district, province)])
}

function deductionItems(k) {
  const items = []
  if (k.brokerFee > 0) items.push(`ค่านายหน้า เป็นจำนวนเงิน ${moneyText(k.brokerFee)} บาท`)
  items.push('ค่าธรรมเนียมการโอนกรรมสิทธิ์', 'ค่าอากรแสตมป์', 'ค่าภาษีเงินได้หัก ณ ที่จ่าย')
  return items.map((text, i) => `(${i + 1}) ${text}`)
}

function clauseNine(c) {
  if (c.property.kind === 'tenant') {
    return `ในกรณีที่ ${SELLER} ไม่ขยายสัญญา และไม่สามารถไถ่ถอนทรัพย์สินที่ขายฝากคืนได้ภายในกำหนดเวลา ให้ถือว่าทรัพย์สินตกเป็นกรรมสิทธิ์ของ ${BUYER} โดยสมบูรณ์ `
      + `${SELLER} ตกลงส่งมอบที่ดินให้แก่ ${BUYER} ภายใน 30 วัน นับแต่วันที่ครบกำหนดสัญญาขายฝาก โดยปลอดจากสิทธิการเช่าและผู้ครอบครองทุกประเภท `
      + `ทั้งนี้ ${SELLER} รับผิดชอบดำเนินการบอกเลิกสัญญาเช่าและแจ้งให้ผู้เช่าออกจากพื้นที่ด้วยค่าใช้จ่ายของตนเองทั้งหมด `
      + `หากไม่ดำเนินการภายในกำหนด ${SELLER} ต้องชดใช้ค่าเสียหายให้แก่ ${BUYER} ตามมูลค่าความเสียหายที่เกิดขึ้นจริง`
  }
  if (c.property.kind === 'building') {
    return `ในกรณีที่ ${SELLER} ไม่ขยายสัญญา และไม่สามารถไถ่ถอนทรัพย์สินที่ขายฝากคืนได้ภายในกำหนดเวลา ${SELLER} ต้องส่งมอบทรัพย์สินให้แก่ ${BUYER} ภายใน 30 วัน `
      + 'นับจากวันที่ครบกำหนดสัญญาขายฝาก ในสภาพที่ใกล้เคียงกับวันที่เริ่มทำสัญญาขายฝาก '
      + `และ ${SELLER} จะไม่ถอดอุปกรณ์ที่ยึดติดภายในสิ่งปลูกสร้าง เช่น เฟอร์นิเจอร์บิวท์อิน เครื่องปรับอากาศ ผ้าม่าน ปั๊มน้ำ แท็งก์น้ำ ประตู และหน้าต่าง เป็นต้น `
      + `หากอุปกรณ์ดังกล่าวถูกถอดถอนออกไป หรือสิ่งปลูกสร้างเสียหายอย่างมาก ${SELLER} จะต้องเข้ามาซ่อมแซมและรับผิดชอบค่าใช้จ่ายทั้งหมด `
      + `หาก ${SELLER} ไม่ดำเนินการ จะต้องชดใช้เงินตามมูลค่าความเสียหายทั้งหมดให้แก่ ${BUYER}`
  }
  return `ในกรณีที่ ${SELLER} ไม่ขยายสัญญา และไม่สามารถไถ่ถอนทรัพย์สินที่ขายฝากคืนได้ภายในกำหนดเวลา ให้ถือว่าทรัพย์สินตกเป็นกรรมสิทธิ์ของ ${BUYER} โดยสมบูรณ์ `
    + `${SELLER} ตกลงส่งมอบที่ดินให้แก่ ${BUYER} ภายใน 30 วัน นับแต่วันที่ครบกำหนดสัญญาขายฝาก ในสภาพเป็นที่ดินว่างเปล่าเช่นเดียวกับวันที่ทำสัญญานี้ `
    + `โดย ${SELLER} ตกลงจะไม่ปลูกสร้างอาคาร ไม่ต่อเติม ไม่ถมดิน ไม่ขุดดิน ไม่ปลูกพืชยืนต้น ไม่ให้ผู้อื่นเข้าครอบครอง และไม่กระทำการใด ๆ อันเป็นการเปลี่ยนแปลงสภาพทรัพย์สิน `
    + `หากมีการฝ่าฝืน ${SELLER} ต้องรื้อถอนและคืนสภาพเดิมด้วยค่าใช้จ่ายของตนเองทั้งหมด หรือชดใช้ค่าเสียหายให้แก่ ${BUYER} ตามมูลค่าความเสียหายที่เกิดขึ้นจริง`
}

// โครงสัญญา (ตัวพิมพ์ทำ HTML เอง) · ถ้อยคำตามสัญญาฉบับล่าสุดของเจ้าของ แก้คำผิดแล้ว
// การขึ้นบรรทัดและตัวหนาตามสัญญาฉบับที่ใช้จริง (เจ้าของขอ 24 ธ.ค. 2569: "รูปแบบเอกสารสัญญาและการจัดเรียงข้อความยังไม่ค่อยเหมือนกับฉบับที่เคยใช้งานจริง")
export function buildKhaifakContract(c, k) {
  const deeds = filledDeeds(c)
  const building = c.property.kind === 'building'
  const rate = numberText(k.rate)
  const principalAfter = parseWholeNumber(c.terms.principalAfterMonths) ?? 0
  const day = k.installmentDay

  const clauses = []
  const add = (lines, extra) => clauses.push(block(lines, extra))
  const addText = (text) => add([[text]])
  add([
    [`${SELLER} เป็นเจ้าของกรรมสิทธิ์ที่ดินรวม ${deeds.length} โฉนด${building ? ` พร้อมสิ่งปลูกสร้าง${buildingDetail(c)}` : ''}`],
    ['ซึ่งต่อไปในสัญญานี้จะเรียกว่า ', bold(`${Q('ทรัพย์สิน')} ที่ขายฝาก`), ' โดยมีรายละเอียดของโฉนดดังต่อไปนี้'],
  ], {
    items: deedBlocks(deeds),
    note: c.property.conditionNote ? { title: 'สภาพทรัพย์สิน', text: c.property.conditionNote } : null,
  })
  // รายการที่หัก ข้อละบรรทัด (ตามสัญญาฉบับที่แจกแจงรายการ)
  add([
    [`${SELLER} ตกลงทำการขายฝาก และ ${BUYER} ตกลงรับซื้อฝาก`, bold(`ทรัพย์สินในราคา ${moneyText(k.price)} บาท (${bahtText(k.price)})`)],
    [`โดย ${BUYER} ได้ชำระเงินค่าซื้อฝากดังกล่าวให้แก่ ${SELLER} เป็น${PAYMENT_METHODS[c.terms.paymentMethod]}ต่อหน้าพยานในวันทำสัญญานี้ ณ สถานที่ทำสัญญา `
      + 'ทั้งนี้ คู่สัญญาตกลงให้หักค่าใช้จ่ายอันเกี่ยวเนื่องกับการทำนิติกรรมขายฝาก ได้แก่'],
    ...deductionItems(k).map((text) => [text]),
    [`และค่าใช้จ่ายอื่นใดที่สำนักงานที่ดินเรียกเก็บ โดย ${SELLER} ยอมรับว่าได้รับเงินสุทธิหลังหักค่าใช้จ่ายครบถ้วนแล้ว`],
  ])
  // "(รวมสินไถ่ N เดือน)" = เดือนที่รวมอยู่ในยอดสินไถ่จริง (ระยะเวลา − เดือนที่ชำระล่วงหน้า) คำนวณจากข้อมูลดีล ไม่พิมพ์ซ้ำ
  add([[
    `${SELLER} ตกลงขายฝากทรัพย์สินนี้กับ ${BUYER} `,
    bold(`เป็นระยะเวลา ${termText(k.term)} นับตั้งแต่วันที่ ${thaiDateLong(k.signDate, { era: false })} - ${thaiDateLong(k.endDate, { era: false })}`),
    ' และ',
    bold(`กำหนดสินไถ่${k.installments > 0 ? ` (รวมสินไถ่ ${k.installments} เดือน) ` : ''}ไว้เป็นจำนวนเงิน ${moneyText(k.redemption)} บาท (${bahtText(k.redemption)})`),
    ` ซึ่ง ${SELLER} ตกลงจะชำระสินไถ่ร้อยละ ${rate} ต่อเดือน (เดือนละ ${moneyText(k.monthly)} บาท) ให้กับ ${BUYER}`
      + (k.prepaid > 0 ? ` และในวันที่ลงนามในสัญญาฉบับนี้ ${SELLER} ตกลงชำระสินไถ่ล่วงหน้า ${k.prepaid} เดือนให้กับ ${BUYER}` : ''),
  ]])
  addText(
    `หาก ${SELLER} ต้องการชำระเงินต้น สามารถชำระได้${principalAfter > 0 ? `หลังจากทำสัญญาฉบับนี้ไปแล้ว ${principalAfter} เดือน` : 'ตั้งแต่วันทำสัญญาฉบับนี้'} `
      + `และในการชำระแต่ละครั้งมียอดคงเหลือเท่าใด ${BUYER} ตกลงคิดสินไถ่ร้อยละ ${rate} ต่อเดือน ตามยอดเงินต้นคงเหลือตามจริง โดยคิดยอดสินไถ่ทุกวันที่ ${day} ของเดือน`
      + (day > 28 ? ' หากเดือนใดไม่มีวันที่ดังกล่าว ให้คิดในวันสุดท้ายของเดือนนั้น' : ''),
  )
  addText(
    c.terms.halfMonthPayments
      ? `${SELLER} สามารถแบ่งชำระสินไถ่ราย 15 วันหรือรายเดือนได้ โดยใช้สลิปการโอนเงินเป็นหลักฐานในการชำระสินไถ่ทุกครั้ง`
      : `${SELLER} ต้องใช้สลิปการโอนเงินเป็นหลักฐานในการชำระสินไถ่ทุกครั้ง`,
  )
  addText(
    `ในกรณี ${BUYER} ตกลงขยายสัญญาให้ ${SELLER} ${SELLER} จะต้อง${fireInsuranceOn(c) ? 'ทำประกันอัคคีภัย และต้อง' : ''}ไม่มีการค้างชำระภาษีที่ดินและสิ่งปลูกสร้าง${c.terms.commonFee ? ' และค่าส่วนกลาง' : ''} `
      + `โดยต้องส่งเอกสารให้ ${BUYER} ตรวจดูก่อนทุกครั้ง ล่วงหน้าก่อนวันนัดขยายสัญญาขายฝากเป็นเวลา 7 วัน`,
  )
  addText(
    `ในระหว่างที่ ${SELLER} ยังไม่ได้ไถ่ถอนทรัพย์สินออกไป ${SELLER} ต้องรับผิดชอบ${c.terms.commonFee ? 'ค่าส่วนกลาง ' : ''}ภาษีที่ดินและสิ่งปลูกสร้าง ค่าน้ำ และค่าไฟฟ้า`,
  )
  addText(
    `ค่าใช้จ่ายในการทำนิติกรรมที่สำนักงานที่ดินในแต่ละครั้ง เช่น ขยายสัญญา ไถ่คืน หรือโอนกรรมสิทธิ์ ${SELLER} เป็นผู้ชำระทั้งหมด`,
  )
  addText(clauseNine(c))
  for (const extra of c.terms.extraClauses) {
    const text = cleanMultiline(extra, 1500)
    if (text) add(text.split('\n').map((line) => [line]))
  }

  // ฉบับจริงมีพยานช่องเดียว: ช่องที่สองพิมพ์เมื่อใส่ชื่อพยานคนที่ 2 (ไม่ใส่ชื่อเลย = ช่องว่างหนึ่งช่องให้เขียนเอง)
  const [witness1, witness2] = c.witnesses.map((w) => cleanText(w, 120))
  return {
    title: building ? 'สัญญาขายฝากที่ดินพร้อมสิ่งปลูกสร้าง' : 'สัญญาขายฝากที่ดิน',
    contractNo: contractNumber(c),
    copies: 2,
    madeAt: cleanText(c.contract.madeAt, 200) || cleanText(c.contract.landOffice, 160),
    dateLong: thaiDateLong(k.signDate),
    parties: [
      block([
        ['สัญญาฉบับนี้จัดทำขึ้นระหว่าง ', ...partyRuns(c.seller, k.signDate)],
        ['ผู้เป็นเจ้าของที่ดิน ', bold(`โฉนดที่ดินเลขที่ ${uniqueJoin(deeds.map((d) => d.deedNo))}`), ' ซึ่งต่อไปในสัญญานี้จะเรียกว่า ', bold(SELLER), ' ฝ่ายหนึ่ง'],
      ]),
      block([
        ['กับ ', ...partyRuns(c.buyer, k.signDate)],
        ['ซึ่งต่อไปในสัญญานี้จะเรียกว่า ', bold(BUYER), ' อีกฝ่ายหนึ่ง'],
      ]),
    ],
    agreement: 'คู่สัญญาทั้งสองฝ่ายตกลงทำสัญญาฉบับนี้ร่วมกัน โดยมีรายละเอียดและสาระสำคัญต่าง ๆ ดังต่อไปนี้',
    clauses: clauses.map((clause, i) => ({ no: i + 1, ...clause })),
    closing: 'คู่สัญญาทั้งสองฝ่ายได้อ่านข้อความ และเข้าใจความหมายในสัญญาฉบับนี้โดยตลอด และเห็นว่าถูกต้องตรงตามเจตนาแล้ว จึงลงลายมือชื่อไว้ต่อหน้าพยาน '
      + 'และต่างก็ถือคู่ฉบับที่มีข้อความถูกต้องตรงกันทุกประการไว้เป็นหลักฐานสำคัญต่อกันคนละฉบับ',
    signatures: [
      { role: 'ผู้ขายฝาก', name: personName(c.seller) },
      { role: 'ผู้ซื้อฝาก', name: personName(c.buyer) },
      { role: 'พยาน', name: witness1 || witness2 },
      ...(witness1 && witness2 ? [{ role: 'พยาน', name: witness2 }] : []),
    ],
    dateSlash: thaiDateSlash(k.signDate),
  }
}

// ---------- ใบสรุปยอดส่งผู้ขายฝาก + ตารางงวด ----------

export function buildKhaifakSummary(c, k) {
  const pct = k.brokerFeePercent !== null ? ` ${numberText(k.brokerFeePercent)}%` : ''
  const annual = numberText(k.annualRate)
  const net = [['จำนวนยอดขายฝาก', k.price]]
  if (k.prepaid > 0) net.push([`หักล่วงหน้า ${k.prepaid} เดือน`, k.prepaidAmount])
  if (k.brokerFee > 0) net.push([`หักค่านายหน้า${pct}`, k.brokerFee])
  net.push(['หักค่าดำเนินการ ณ กรมที่ดิน', k.landOfficeCost])
  net.push(['จำนวนเงินสุทธิที่ผู้ขายฝากได้รับ', k.netToSeller])

  const interest = [
    ['ยอดขายฝาก', k.price],
    [k.term === 12 ? `ดอกเบี้ย ${annual}%/ปี` : `ดอกเบี้ย ${annual}%/ปี (${termText(k.term)})`, k.interestTotal],
  ]
  if (k.prepaid > 0) interest.push([`ชำระล่วงหน้า ${k.prepaid} เดือน`, k.prepaidAmount])
  interest.push([`ดอกเบี้ยคงเหลือ ${k.installments} เดือน`, k.interestRemaining])
  interest.push(['ชำระดอกเบี้ยเดือนละ', k.monthly])

  const bank = c.buyer.bank || {}
  return {
    title: 'สรุปยอดขายฝาก',
    sellerName: personName(c.seller),
    contractNo: contractNumber(c),
    signDate: thaiDateLong(k.signDate),
    endDate: thaiDateLong(k.endDate),
    net,
    interest,
    startRemaining: k.interestRemaining,
    schedule: k.schedule.map((row) => ({ ...row, dateText: thaiDateShort(row.date) })),
    finalNote: k.endDate ? `ครบกำหนดไถ่วันที่ ${thaiDateLong(k.endDate, { era: false })} ชำระเงินต้น ${moneyText(k.price, { decimals: 2 })} บาท พร้อมงวดสุดท้าย` : '',
    bank: { name: cleanText(bank.name, 80), accountName: cleanText(bank.accountName, 120), accountNo: cleanText(bank.accountNo, 40) },
  }
}

// ---------- รายการเอกสารที่ต้องเตรียม (จากงานที่เคยทำ — ต้องถามสำนักงานที่ดินที่จะไปอีกครั้ง) ----------

export function khaifakChecklist(c, k) {
  const deeds = filledDeeds(c)
  const groups = poaGroups(c)
  const seller = [
    `โฉนดที่ดินฉบับจริง${deeds.length ? ` (${uniqueJoin(deeds.map((d) => d.deedNo))})` : ''}`,
    'บัตรประจำตัวประชาชนตัวจริงของผู้ขายฝาก (ยังไม่หมดอายุ ณ วันจดทะเบียน)',
    'ทะเบียนบ้านฉบับจริงของผู้ขายฝาก',
    'ใบเปลี่ยนชื่อหรือนามสกุล ถ้าชื่อในโฉนดไม่ตรงกับบัตรประชาชน',
  ]
  const status = c.seller.maritalStatus
  if (status === 'married') {
    seller.push('ทะเบียนสมรส และหนังสือให้ความยินยอมของคู่สมรส (หรือคู่สมรสไปให้ความยินยอมที่สำนักงานที่ดินพร้อมบัตรประชาชน) ถ้าที่ดินเป็นสินสมรส')
  } else if (status === 'divorced') {
    seller.push('ทะเบียนหย่า หรือบันทึกการหย่า')
  } else if (status === 'widowed') {
    seller.push('มรณบัตรของคู่สมรส')
  } else if (status === 'single') {
    seller.push('ถามสำนักงานที่ดินว่าต้องมีบันทึกถ้อยคำรับรองว่าไม่มีคู่สมรสหรือไม่ (งานก่อนเคยใช้)')
  } else {
    seller.push('ยังไม่ได้ระบุสถานภาพสมรสของผู้ขายฝาก — ระบุในหน้ากรอกข้อมูลก่อน')
  }

  const buyer = c.poa.enabled
    ? [
        `หนังสือมอบอำนาจ ท.ด.21 ที่ผู้ซื้อฝากลงชื่อแล้ว ${groups.length || 1} ฉบับ (พร้อมพยาน 2 คน)`,
        'สำเนาบัตรประชาชนและสำเนาทะเบียนบ้านของผู้ซื้อฝาก ลงชื่อรับรองสำเนาถูกต้อง',
        'สำเนาบัตรประชาชนและสำเนาทะเบียนบ้านของผู้รับมอบอำนาจ ลงชื่อรับรองสำเนาถูกต้อง',
        'บัตรประจำตัวประชาชนตัวจริงของผู้รับมอบอำนาจ',
      ]
    : ['บัตรประจำตัวประชาชนตัวจริงของผู้ซื้อฝาก', 'ทะเบียนบ้านฉบับจริงของผู้ซื้อฝาก']

  const money = [
    `เงินค่าซื้อฝาก ${moneyText(k.price) || '-'} บาท เป็น${PAYMENT_METHODS[c.terms.paymentMethod]} ตามข้อ 2 ของสัญญา`,
    'ค่าธรรมเนียม ภาษี และอากรที่สำนักงานที่ดินเรียกเก็บ (หักจากเงินที่ผู้ขายฝากได้รับตามข้อ 2)',
  ]
  if (k.prepaid > 0) money.push(`สินไถ่ชำระล่วงหน้า ${k.prepaid} เดือน ${moneyText(k.prepaidAmount)} บาท ตามข้อ 3`)

  const printed = [
    'สัญญาขายฝาก 2 ฉบับ (ต้นฉบับและคู่ฉบับ) ให้คู่สัญญาและพยานลงชื่อทุกฉบับ',
    'ใบสรุปยอดและตารางงวดชำระ ส่งให้ผู้ขายฝาก',
  ]
  if (c.poa.enabled) printed.push(`ท.ด.21 ${groups.length || 1} ฉบับ`)

  const after = [
    'เก็บสำเนาหนังสือสัญญาขายฝากที่สำนักงานที่ดินออกให้ (ต้องแนบไปกับหนังสือแจ้งกำหนดเวลาไถ่ภายหลัง)',
    'บันทึกสัญญาในหน้าลูกค้าของระบบ เพื่อให้ระบบเตือนงวดชำระและวันครบกำหนด',
  ]
  if (actApplies(c)) {
    after.push('ตรวจว่าสารบัญจดทะเบียนระบุว่าเป็นการขายฝากที่ดินเพื่อเกษตรกรรมหรือที่อยู่อาศัย (พ.ร.บ.ขายฝาก 2562 ม.7)')
    after.push('ก่อนครบกำหนดไถ่ไม่น้อยกว่า 3 เดือนแต่ไม่เกิน 6 เดือน ส่งหนังสือแจ้งกำหนดเวลาไถ่และจำนวนสินไถ่ทางไปรษณีย์ลงทะเบียนตอบรับ พร้อมแนบสำเนาสัญญา (ม.17)')
  }

  return [
    { title: 'ผู้ขายฝากนำไป', items: seller },
    { title: c.poa.enabled ? 'ฝั่งผู้ซื้อฝาก (มอบอำนาจ)' : 'ฝั่งผู้ซื้อฝาก (ไปเอง)', items: buyer },
    { title: 'เงินในวันจดทะเบียน', items: money },
    { title: 'เอกสารที่พิมพ์จากระบบ', items: printed },
    { title: 'หลังจดทะเบียน', items: after },
  ]
}

// ---------- ด่านตรวจก่อนพิมพ์ ----------

export const RELIGION = /(พุทธ|อิสลาม|คริสต์|คริสเตียน|ฮินดู|ซิกข์)/

// ตรวจโฉนดและคำบรรยายสิ่งปลูกสร้าง (ชุดขายฝากและชุดจำนองใช้ตัวเดียวกัน) · clauseNo = ข้อของสัญญาที่พิมพ์คำบรรยายสิ่งปลูกสร้าง
export function checkDeedList(c, { err, warn }, { clauseNo = 1 } = {}) {
  const deeds = filledDeeds(c)
  if (!deeds.length) err('property', 'ใส่ข้อมูลโฉนดอย่างน้อย 1 แปลง')
  const seen = new Set()
  deeds.forEach((deed, i) => {
    const label = deeds.length > 1 ? `โฉนดแปลงที่ ${i + 1}` : 'โฉนด'
    if (!cleanText(deed.deedNo) || !cleanText(deed.landNo) || !cleanText(deed.surveyPage)) err('property', `${label}: ใส่เลขที่โฉนด เลขที่ดิน และหน้าสำรวจให้ครบ`)
    if (!cleanPlace(deed.tambon) || !cleanPlace(deed.amphoe) || !cleanPlace(deed.province)) err('property', `${label}: ใส่ตำบล อำเภอ จังหวัดของที่ดินให้ครบ`)
    const rai = parseNumber(deed.rai || 0)
    const ngan = parseNumber(deed.ngan || 0)
    const wa = parseNumber(deed.wa || 0)
    if (rai === null || ngan === null || wa === null || rai < 0 || ngan < 0 || wa < 0) err('property', `${label}: เนื้อที่ต้องเป็นตัวเลข`)
    else {
      if (ngan > 3 || !Number.isInteger(ngan)) err('property', `${label}: ช่องงานต้องเป็นจำนวนเต็ม 0–3`)
      if (wa >= 100) err('property', `${label}: ช่องตารางวาต้องน้อยกว่า 100`)
      if (areaSqw(deed) <= 0) err('property', `${label}: ใส่เนื้อที่ตามโฉนด`)
    }
    const key = `${cleanText(deed.deedNo)}|${cleanPlace(deed.province)}`
    if (cleanText(deed.deedNo) && seen.has(key)) err('property', `${label}: เลขที่โฉนดซ้ำกับแปลงก่อนหน้าในจังหวัดเดียวกัน`)
    seen.add(key)
  })
  if (c.property.kind === 'building') {
    if (!buildingDetail(c)) err('property', `บรรยายสิ่งปลูกสร้างว่าเป็นอะไร เช่น อาคารพาณิชย์ 1 ชั้น เลขที่ … (สัญญาข้อ ${clauseNo} และ ท.ด.21 พิมพ์ตามช่องนี้)`)
    else if (!/เลขที่\s*\S/.test(buildingDetail(c))) warn('property', `คำบรรยายสิ่งปลูกสร้างยังไม่มี "เลขที่ …" — ถ้ามีบ้านเลขที่แล้วให้ใส่ต่อท้าย สัญญาข้อ ${clauseNo} และ ท.ด.21 พิมพ์ตามช่องนี้`)
  }
  return deeds
}

// ตรวจข้อมูลบุคคลหนึ่งคน (ชุดขายฝากและชุดจำนองใช้ตัวเดียวกัน)
// contractParty: ชื่ออยู่ในสัญญา (ต้องมีวันบัตรหมดอายุ) · ผู้รับมอบอำนาจไม่อยู่ในสัญญา ตรวจเฉพาะบัตรที่ต้องใช้ในวันจดทะเบียน
// needIssue: สัญญาพิมพ์วันออกบัตร (สัญญาขายฝากพิมพ์ · สัญญากู้เงินของชุดจำนองไม่พิมพ์)
export function makePersonCheck({ err, warn, signDate }) {
  return (section, person, who, { poa = false, contractParty = true, needIssue = contractParty } = {}) => {
    if (!cleanText(person.prefix) || !cleanText(person.firstName) || !cleanText(person.lastName)) err(section, `ใส่คำนำหน้า ชื่อ และนามสกุลของ${who}ให้ครบ`)
    const digits = idDigits(person.idNo)
    if (digits.length !== 13) err(section, `เลขบัตรประชาชนของ${who}ต้องมี 13 หลัก`)
    else if (!isValidThaiId(digits)) err(section, `เลขบัตรประชาชนของ${who}ผิด (หลักตรวจสอบไม่ตรง) — ดูจากบัตรอีกครั้ง`)
    if (!person.idLifetime) {
      if (!person.idExpiryDate) { if (contractParty) err(section, `ใส่วันบัตรหมดอายุของ${who} (หรือติ๊กว่าบัตรตลอดชีพ)`) }
      else if (signDate && person.idExpiryDate < signDate) err(section, `บัตรประชาชนของ${who}หมดอายุก่อนวันทำสัญญา`)
    }
    if (!person.idIssueDate) { if (needIssue) err(section, `ใส่วันออกบัตรของ${who}`) }
    else if (signDate && person.idIssueDate > signDate) err(section, `วันออกบัตรของ${who}อยู่หลังวันทำสัญญา`)
    const age = personAge(person, signDate)
    if (age === null) err(section, `ใส่วันเกิดหรืออายุของ${who}`)
    else if (age < 20) warn(section, `${who}อายุต่ำกว่า 20 ปี — ผู้เยาว์ทำนิติกรรมเองไม่ได้โดยทั่วไป ต้องมีผู้แทนโดยชอบธรรมหรือศาลอนุญาต เว้นแต่บรรลุนิติภาวะด้วยการสมรส`)
    const a = person.address || {}
    if (!cleanText(a.houseNo) || !cleanText(a.tambon) || !cleanText(a.amphoe) || !cleanText(a.province)) err(section, `ใส่ที่อยู่ตามทะเบียนบ้านของ${who} (บ้านเลขที่ ตำบล อำเภอ จังหวัด)`)
    if (RELIGION.test(person.nationality) || RELIGION.test(person.ethnicity)) err(section, `ช่องเชื้อชาติ/สัญชาติของ${who}ใส่ศาสนา — ใส่ เช่น ไทย`)
    if (poa) {
      if (!cleanText(person.ethnicity) || !cleanText(person.nationality)) err(section, `ใส่เชื้อชาติและสัญชาติของ${who} (ใช้ใน ท.ด.21)`)
      if (!cleanText(person.father) || !cleanText(person.mother)) warn(section, `ชื่อบิดาหรือมารดาของ${who}ว่าง — ท.ด.21 จะพิมพ์เป็น "-"`)
    }
  }
}

// errors = พิมพ์ไม่ได้จนกว่าจะแก้ · warnings = พิมพ์ได้แต่ต้องตัดสินใจ/ตรวจเอง · notes = ข้อมูลประกอบ
export function validateKhaifak(c, { today = '' } = {}) {
  const errors = []
  const warnings = []
  const notes = []
  const err = (section, message) => errors.push({ section, message })
  const warn = (section, message) => warnings.push({ section, message })
  const note = (section, message) => notes.push({ section, message })
  const k = computeKhaifak(c)
  const signDate = k.signDate

  // สัญญา
  if (!signDate) err('contract', 'ใส่วันทำสัญญา (วันไปจดทะเบียนที่สำนักงานที่ดิน)')
  const running = parseWholeNumber(c.contract.runningNo)
  if (running === null || running < 1 || running > 99999) err('contract', 'เลขลำดับสัญญาต้องเป็นตัวเลข 1–99999')
  if (!cleanText(c.contract.landOffice)) err('contract', 'ใส่ชื่อสำนักงานที่ดินที่จะไปจดทะเบียน')
  if (signDate && today && signDate < today) warn('contract', 'วันทำสัญญาเป็นวันที่ผ่านมาแล้ว — ตรวจว่าไม่ได้ใช้วันของดีลเก่า')
  if (k.installmentDay > 28) warn('contract', `ทำสัญญาวันที่ ${k.installmentDay}: เดือนที่ไม่มีวันนี้ ตารางงวดใช้วันสุดท้ายของเดือน และสัญญาข้อ 4 เขียนกำกับไว้ให้`)

  // บุคคล
  const checkPerson = makePersonCheck({ err, warn, signDate })
  checkPerson('seller', c.seller, 'ผู้ขายฝาก')
  checkPerson('buyer', c.buyer, 'ผู้ซื้อฝาก', { poa: c.poa.enabled })
  if (idDigits(c.seller.idNo).length === 13 && idDigits(c.seller.idNo) === idDigits(c.buyer.idNo)) err('buyer', 'ผู้ขายฝากและผู้ซื้อฝากเป็นเลขบัตรเดียวกัน')

  const marital = c.seller.maritalStatus
  if (!marital) warn('seller', 'ระบุสถานภาพสมรสของผู้ขายฝาก — ใช้ตัดสินว่าต้องมีคู่สมรสให้ความยินยอมหรือไม่')
  if (marital === 'married') {
    warn('seller', 'ผู้ขายฝากจดทะเบียนสมรสอยู่: โดยทั่วไปถ้าที่ดินเป็นสินสมรส คู่สมรสต้องให้ความยินยอมเป็นหนังสือ (ป.พ.พ. ม.1476 (1), 1479) '
      + 'ที่ดินที่ได้มาระหว่างสมรสกฎหมายสันนิษฐานไว้ก่อนว่าเป็นสินสมรส (ม.1474) เว้นแต่เป็นสินส่วนตัว เช่น มีมาก่อนสมรส ได้มาโดยมรดกหรือการให้โดยเสน่หา (ม.1471) '
      + 'หรือซื้อด้วยเงินที่เป็นสินส่วนตัว (ม.1472) — ถ้าผู้ขายฝากบอกว่าเป็นสินส่วนตัว ถามสำนักงานที่ดินว่าต้องให้คู่สมรสมาให้ถ้อยคำหรือไม่')
  }
  const bank = c.buyer.bank || {}
  if (!cleanText(bank.name) || !cleanText(bank.accountNo)) warn('buyer', 'ยังไม่มีบัญชีรับชำระของผู้ซื้อฝาก — ใบสรุปยอดจะเว้นช่องทางการชำระเงินว่าง')

  // ทรัพย์
  checkDeedList(c, { err, warn })
  if (c.property.kind === 'tenant' && !cleanMultiline(c.property.conditionNote)) warn('property', 'ที่ดินมีผู้เช่าแต่ยังไม่มีข้อความสภาพทรัพย์สิน — เลือกสภาพทรัพย์ใหม่เพื่อเติมถ้อยคำตั้งต้น')

  // พ.ร.บ.ขายฝาก 2562 (ผู้ขายฝากเป็นบุคคลธรรมดาเสมอในชุดนี้)
  const covered = actApplies(c)
  if (covered === null) warn('property', 'ระบุการใช้ประโยชน์ที่ดินขณะขายฝาก — ใช้ตัดสินว่า พ.ร.บ.ขายฝาก 2562 ใช้กับดีลนี้หรือไม่ (ม.4 ดูจากข้อเท็จจริงขณะขายฝาก)')

  // เงิน
  const t = c.terms
  if (!(parseNumber(t.price) > 0)) err('terms', 'ใส่ราคาขายฝาก')
  const rate = parseNumber(t.ratePerMonth)
  if (!(rate > 0)) err('terms', 'ใส่อัตราสินไถ่ต่อเดือน (ร้อยละ)')
  else if (round4(rate * 12) > RATE_CAP_PER_YEAR) err('terms', `อัตราร้อยละ ${numberText(rate)} ต่อเดือน = ${numberText(round4(rate * 12))}% ต่อปี เกินเพดานร้อยละ 15 ต่อปี (พ.ร.บ.ขายฝาก 2562 ม.8 · ป.พ.พ. ม.499)`)
  const term = parseWholeNumber(t.termMonths)
  if (term === null || term < 1) err('terms', 'ระยะเวลาขายฝากต้องเป็นจำนวนเดือนเต็ม')
  else if (term > MAX_TERM_MONTHS) err('terms', 'ระยะเวลาขายฝากอสังหาริมทรัพย์เกิน 10 ปีไม่ได้ (ป.พ.พ. ม.494)')
  else if (term < 12) {
    if (covered === true) err('terms', 'ดีลที่อยู่ใต้ พ.ร.บ.ขายฝาก 2562 กำหนดเวลาไถ่ต่ำกว่า 1 ปีไม่ได้ ถ้ากำหนดสั้นกว่า กฎหมายให้ถือว่าเป็น 1 ปี (ม.10) — สัญญาจะเขียนไม่ตรงกับสิทธิจริงของผู้ขายฝาก')
    else warn('terms', 'ระยะเวลาต่ำกว่า 1 ปี: ถ้าที่ดินใช้ทำเกษตรหรืออยู่อาศัย กฎหมายให้ถือว่าเป็น 1 ปี (พ.ร.บ.ขายฝาก 2562 ม.10)')
  }
  const prepaid = parseWholeNumber(t.prepaidMonths)
  if (prepaid === null || prepaid < 0) err('terms', 'ใส่จำนวนเดือนที่ชำระสินไถ่ล่วงหน้า (ไม่มีให้ใส่ 0)')
  else if (term !== null && prepaid > term) err('terms', 'เดือนที่ชำระล่วงหน้ามากกว่าระยะเวลาสัญญา')
  else if (term !== null && prepaid === term) warn('terms', 'ชำระล่วงหน้าครบทุกเดือน — ตารางงวดจะว่าง เหลือชำระเงินต้นวันครบกำหนดอย่างเดียว')
  const principalAfter = parseWholeNumber(t.principalAfterMonths)
  if (principalAfter === null || principalAfter < 0) err('terms', 'ใส่จำนวนเดือนก่อนชำระเงินต้นได้ (ข้อ 4) ไม่มีให้ใส่ 0')
  else if (term !== null && principalAfter >= term) err('terms', 'เดือนก่อนชำระเงินต้นได้ (ข้อ 4) ต้องน้อยกว่าระยะเวลาสัญญา')
  const fee = parseNumber(t.brokerFeeValue)
  if (cleanText(t.brokerFeeValue) && (fee === null || fee < 0)) err('terms', 'ค่านายหน้าต้องเป็นตัวเลข')
  else if (t.brokerFeeMode === 'percent' && fee > 100) err('terms', 'ค่านายหน้าเป็นร้อยละเกิน 100 ไม่ได้')
  const landCost = parseNumber(t.landOfficeCost)
  if (cleanText(t.landOfficeCost) && (landCost === null || landCost < 0)) err('terms', 'ค่าดำเนินการ ณ กรมที่ดินต้องเป็นตัวเลข')
  if (k.ready && t.feeToBuyer && k.effectiveAnnualRate > RATE_CAP_PER_YEAR) {
    err('terms', `ผู้ซื้อฝากได้รับค่านายหน้าเอง: เมื่อนับรวมกับสินไถ่ได้ ${numberText(k.effectiveAnnualRate)}% ต่อปี เกินเพดานร้อยละ 15 (ม.8 นับเงินหรือประโยชน์ที่ผู้ซื้อฝากได้รับเพราะการซื้อฝากเป็นสินไถ่)`)
  }
  if (k.ready && k.brokerFee > 0 && !t.feeToBuyer) note('terms', 'ค่านายหน้าไม่นับในเพดาน 15% เพราะผู้ซื้อฝากไม่ได้รับเอง — ถ้าผู้ซื้อฝากได้ส่วนแบ่งใด ๆ ให้ติ๊ก "ผู้ซื้อฝากได้รับค่านายหน้านี้"')
  if (k.ready && k.netBeforeLandOffice !== null && k.netBeforeLandOffice <= 0) err('terms', 'หักล่วงหน้าและค่านายหน้าแล้วผู้ขายฝากไม่ได้รับเงิน — ตรวจตัวเลข')
  if (landCost === null && k.ready) note('terms', 'ยังไม่ใส่ค่าดำเนินการ ณ กรมที่ดิน — ใบสรุปยอดเว้นช่องค่าดำเนินการและยอดสุทธิไว้ (เหมือนใบเดิม)')

  if (covered === true) {
    if (principalAfter > 0) warn('terms', `ข้อ 4 ให้ชำระเงินต้นได้หลัง ${principalAfter} เดือน: ดีลนี้อยู่ใต้ พ.ร.บ.ขายฝาก 2562 ซึ่งให้ผู้ขายฝากมีสิทธิไถ่ก่อนครบกำหนด โดยผู้ซื้อฝากเรียกค่าเสียโอกาสได้ไม่เกินร้อยละ 2 ต่อปีของราคาขายฝากตามเวลาที่เหลือ (ม.10) `
      + 'ข้อตกลงที่ขัดกับกฎหมายนี้เป็นโมฆะ (ม.6) — ข้อจำกัดนี้จึงอาจใช้บังคับกับการไถ่ทั้งหมดไม่ได้')
    if (c.property.kind === 'vacant') warn('property', 'ข้อ 9 (ที่ดินเปล่า) ห้ามปลูกพืชยืนต้นและให้ส่งมอบในสภาพเดิม: ดีลนี้อยู่ใต้ พ.ร.บ.ขายฝาก 2562 ซึ่งให้ผู้ขายฝากครอบครองและใช้ทรัพย์เพื่อเกษตรกรรมหรืออยู่อาศัยได้ระหว่างขายฝาก (ม.12) '
      + 'และเมื่อไม่ไถ่ให้ส่งมอบตามสภาพที่เป็นอยู่ ผลิตผลที่ไม่ใช่ส่วนควบยังเป็นของผู้ขายฝาก ขนย้ายได้ภายใน 6 เดือน (ม.19) — ข้อที่ขัดอาจใช้บังคับไม่ได้')
    note('terms', 'ดีลนี้อยู่ใต้ พ.ร.บ.ขายฝาก 2562: ต้องส่งหนังสือแจ้งกำหนดเวลาไถ่ล่วงหน้า 3–6 เดือนก่อนครบกำหนด (ม.17) ระบบใส่ไว้ในรายการเอกสารหลังจดทะเบียนแล้ว')
  }

  // ท.ด.21
  if (c.poa.enabled) {
    checkPerson('poa', c.poa.attorney, 'ผู้รับมอบอำนาจ', { poa: true, contractParty: false })
    if (!cleanText(c.poa.writtenAt)) err('poa', 'ใส่ "เขียนที่" ของหนังสือมอบอำนาจ')
    if (c.poa.date && signDate && c.poa.date > signDate) err('poa', 'วันที่ในหนังสือมอบอำนาจอยู่หลังวันทำสัญญา')
    const groups = poaGroupAmounts(c, k)
    if (groups.length > 1) {
      note('poa', `โฉนดอยู่ ${groups.length} กลุ่ม (${c.poa.split === 'deed' ? 'แยกโฉนดละฉบับ' : 'ต่างตำบล'}) ระบบทำ ท.ด.21 ${groups.length} ฉบับ`)
      if (c.property.kind === 'building') warn('poa', `ท.ด.21 ทั้ง ${groups.length} ฉบับระบุสิ่งปลูกสร้างเดียวกัน — ถ้าตั้งอยู่บนแปลงเดียว ฉบับของแปลงอื่นจะไม่ตรงกับของจริง ตรวจก่อนยื่นสำนักงานที่ดิน`)
      const missing = groups.filter((g) => !(g.price > 0) || !(g.redemption > 0))
      if (missing.length) err('poa', `ท.ด.21 มี ${groups.length} ฉบับ: ใส่ราคาและสินไถ่ของแต่ละฉบับเอง (ระบบไม่แบ่งเงินให้) และต้องรวมได้เท่ากับสัญญา`)
      else if (k.ready) {
        const sum = (key) => groups.reduce((s, g) => s + toSatang(g[key]), 0)
        if (sum('price') !== toSatang(k.price)) err('poa', `ราคาใน ท.ด.21 ทุกฉบับรวมกันได้ ${moneyText(sum('price') / 100)} บาท ไม่เท่ากับราคาขายฝาก ${moneyText(k.price)} บาท`)
        if (sum('redemption') !== toSatang(k.redemption)) err('poa', `สินไถ่ใน ท.ด.21 ทุกฉบับรวมกันได้ ${moneyText(sum('redemption') / 100)} บาท ไม่เท่ากับสินไถ่ในสัญญา ${moneyText(k.redemption)} บาท`)
      }
    }
    if (k.ready && groups.length && groups.every((g) => g.price > 0 && g.redemption > 0)) {
      const longest = Math.max(...groups.map((g) => visibleLength(poaPowersText(c, k, g))))
      if (longest > POA_POWERS_CAPACITY) warn('poa', 'ข้อความอำนาจใน ท.ด.21 ยาว ระบบจะย่อตัวอักษรให้พอ 4 บรรทัด — เปิดดูตัวอย่างก่อนพิมพ์')
    }
  }

  return { errors, warnings, notes, computed: k }
}

// ---------- ป้ายชื่อในรายการ ----------

export function caseLabel(c) {
  const deed = filledDeeds(c)[0]
  const place = deed ? [cleanPlace(deed.amphoe), cleanPlace(deed.province)].filter(Boolean).join(' ') : ''
  return ['ขายฝาก', personName(c.seller) || 'ยังไม่ระบุผู้ขายฝาก', place, thaiDateShort(c.contract.signDate)].filter(Boolean).join(' · ').slice(0, 200)
}
