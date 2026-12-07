// การ์ดสรุปหลักประกัน 6 ตัวเลข (ชุด 1 · เจ้าของเลือก 4 ธ.ค. 2569): ราคาราชการ · ราคาตลาดพร้อมที่มา · ราคาขายเร็ว ·
// เงินรับคืนสุทธิ · วงเงินที่ขอเทียบเงินรับคืนสุทธิ · ความเชื่อมั่นของหลักฐานราคา
// ไฟล์นี้เป็นตรรกะล้วน ไม่แตะ DOM หรือฐานข้อมูล ใช้ร่วมกันระหว่างหน้าประเมิน (ValuationPage) ด่านนโยบาย (underwritingPolicy)
// และสรุปส่งนายทุน (valuationWorkflow) · ทดสอบที่ collateralSummary.test.mjs
//
// หลักคิด: "ราคาขายเร็ว" ยังเป็นค่าเดิมจาก computeValuation (ราคาตลาด × อัตราบังคับขาย 60–78% ปรับตามความเสี่ยง) ไม่เปลี่ยนสูตร
// สิ่งที่เพิ่มคือหักค่าใช้จ่ายที่จะเกิดเมื่อผู้ซื้อฝากต้องขายทรัพย์ที่หลุดจริง ให้เห็น "เงินที่จะกลับมาถึงมือ" เทียบกับวงเงินที่จ่ายออกไป
// ตัวเลขทุกตัวเป็นค่าประมาณที่เจ้าของแก้ได้บนหน้าจอ (form.recovery) ไม่ใช่การคำนวณภาษีจริงของสำนักงานที่ดิน
// และจะย้ายไปตารางนโยบายที่มีเวอร์ชันในชุด 2
//
// ที่มาของกฎที่ใช้ (อ่านตัวบท/หน้าทางการแล้ว 4 ธ.ค. 2569 · ทีมตรวจ 5 มุม):
//   ค่าธรรมเนียมโอน 2% ของราคาประเมินทุนทรัพย์ — กฎกระทรวง ฉบับที่ 47 (พ.ศ. 2541) ออกตามประมวลกฎหมายที่ดิน · มีมาตรการลดชั่วคราวเป็นครั้งคราว
//     (ที่อยู่อาศัยบางกรณี) ซึ่งไม่ได้นำมาคิด เพราะทรัพย์ที่หลุดขายฝากส่วนมากไม่เข้าเงื่อนไข
//   ภาษีธุรกิจเฉพาะ 3.3% (3% + ภาษีท้องถิ่น 10% ของภาษี) ของราคาขายหรือราคาประเมิน แล้วแต่สูงกว่า — ป.รัษฎากร ม.91/2(6) ม.91/6
//     + พ.ร.ฎ. (ฉบับที่ 342) พ.ศ. 2541 ม.4: นิติบุคคลขายทรัพย์ที่มีไว้ในกิจการ = เสียเสมอ (ม.4(5)) · บุคคลธรรมดาเสียเมื่อขายภายใน 5 ปี
//     นับแต่วันได้มา (ม.4(6)) โดยผู้ซื้อฝากถือว่าได้มาวันจดทะเบียนขายฝาก นับวันชนวัน · ข้อยกเว้นที่เปลี่ยนคำตอบ: ใช้เป็นที่อยู่อาศัยอันเป็นแหล่งสำคัญ
//     และมีชื่อในทะเบียนบ้านไม่น้อยกว่า 1 ปีนับแต่วันที่ได้มา (ม.4(6)(ค) · ปีที่มีชื่อก่อนวันจดขายฝากไม่นับ) · ได้มาโดยมรดก · ถูกเวนคืน · โอนให้ทายาท/ราชการ
//     (ป.82/2542 แก้ไขโดย ป.99/2543)
//   ไม่เข้าภาษีธุรกิจเฉพาะ → อากรแสตมป์ 1 บาทต่อทุก 200 บาทหรือเศษ (≈ 0.5%) ของราคาขายหรือราคาประเมิน แล้วแต่สูงกว่า — บัญชีอัตราอากรแสตมป์ ลักษณะ 28(ข)
//   ภาษีเงินได้หัก ณ ที่จ่าย: นิติบุคคล 1% ของราคาขายหรือราคาประเมิน แล้วแต่สูงกว่า (ม.69 ตรี) · บุคคลธรรมดาคิดขั้นบันไดจากราคาประเมินทุนทรัพย์
//     หักค่าใช้จ่ายเหมาตามจำนวนปีถือครอง (นับปี พ.ศ.) ตาม พ.ร.ฎ. (ฉบับที่ 165) หารจำนวนปี คิดภาษีตามบัญชีอัตรา แล้วคูณกลับ (ม.50(5)(ข) ม.48(4)(ข))
//     เพดานร้อยละ 20 ของ "ราคาขาย" ซึ่ง ม.49 ทวิ ให้เจ้าพนักงานถือตามราคาประเมินทุนทรัพย์ ไม่ว่าราคาซื้อขายจริงจะเป็นเท่าไร (ทีมตรวจทัก 4 ธ.ค. 2569:
//     รุ่นแรกคิดเพดานจากราคาขายเร็ว ทำให้ภาษีต่ำกว่ากฎหมายเมื่อเพดานทำงาน) — ตารางอัตราใช้ร่วมกับ transactionCostEngine.js (ค่าคงที่ตรวจตรงกับ พ.ร.ฎ.165 แล้ว ไม่เรียกตัวคำนวณโอนทั้งก้อน
//     เพราะรายงาน 4 พ.ย. 2569 พบกฎในส่วนอื่นของไฟล์นั้นยังไม่ตรง 6 ข้อ)
//   สิ่งที่ไม่ได้คิดและต้องกำกับเสมอ: ภาษีเงินได้ประจำปีของผู้ซื้อฝากบุคคลธรรมดา ณ วันทรัพย์หลุด (ข้อหารือ กค 0706/5864) · ภาษีที่ดินและสิ่งปลูกสร้าง
//     ระหว่างถือครอง · ใครออกค่าใช้จ่ายวันโอนเป็นเรื่องตกลงกัน กฎหมายไม่บังคับ (ตั้งต้นให้ฝั่งขายรับทั้งหมด = สมมติฐานที่ระวังที่สุด ไม่ใช่ข้อบังคับ)

import { PROPERTY_WHT_BRACKETS, STANDARD_EXPENSE_RATES } from './transactionCostEngine.js'
import { DEFAULT_POLICY_NUMBERS, BAND_META, assertPolicyNumbers } from './valuationPolicy.js'

// ประเภทผู้ขาย (ผู้ซื้อฝากที่ได้ทรัพย์หลุดมาแล้วขายต่อ): นายทุนในงานนี้ส่วนมากเป็นบุคคลธรรมดา จึงตั้งต้นที่บุคคลธรรมดา
export const SELLER_TYPES = [
  { value: 'individual', label: 'บุคคลธรรมดา' },
  { value: 'company', label: 'นิติบุคคล' },
]

// โหมดภาษีตอนขาย (ภาษีธุรกิจเฉพาะหรืออากรแสตมป์) · 'auto' ตัดสินจากประเภทผู้ขายและปีถือครอง
export const SALES_TAX_MODES = [
  { value: 'auto', label: 'ให้ระบบเลือก (ถือครองไม่เกิน 6 ปีปฏิทิน = ภาษีธุรกิจเฉพาะ)' },
  { value: 'sbt', label: 'ภาษีธุรกิจเฉพาะ 3.3%' },
  { value: 'stamp', label: 'อากรแสตมป์ 0.5% (เกิน 5 ปี หรือเข้าข้อยกเว้น)' },
]

export const SBT_RATE_PCT = 3.3
export const STAMP_RATE_PCT = 0.5
export const COMPANY_WHT_PCT = 1
export const WHT_CAP_PCT = 20 // เพดานหัก ณ ที่จ่ายของบุคคลธรรมดา: ไม่เกินร้อยละ 20 ของราคาขาย ซึ่ง ม.49 ทวิ ให้ถือตามราคาประเมินทุนทรัพย์

// ค่าตั้งต้นของสมมติฐานค่าใช้จ่ายเมื่อผู้ซื้อฝากขายทรัพย์ที่หลุดต่อให้บุคคลที่สาม
// ส่วนที่เป็นนโยบายของบริษัท (ผู้ขาย · ปีถือครอง · โหมดภาษี · ค่านายหน้า · เงินเผื่อ) อ่านจาก valuationPolicy.js (ชุด 2: แก้บนจอได้เป็นรุ่น)
// ส่วนที่เป็นข้อเท็จจริงทางกฎหมายหรือรายรายการ (ค่าโอน 2% · ค่าใช้จ่ายอื่น · ภาระก่อนได้เงิน) อยู่ในโค้ดและกรอกรายรายการ
export function recoveryDefaultsOf(policyRecovery = DEFAULT_POLICY_NUMBERS.recovery) {
  const p = policyRecovery && typeof policyRecovery === 'object' ? policyRecovery : DEFAULT_POLICY_NUMBERS.recovery
  return {
    sellerType: p.sellerType, // ผู้ขาย (ผู้ซื้อฝากเดิม) เป็นบุคคลธรรมดาหรือนิติบุคคล — เปลี่ยนทั้งฐานและอัตราภาษีเงินได้
    holdingYears: p.holdingYears, // ปี พ.ศ. ที่ถือครองนับรวมปีจดขายฝากและปีขาย (จดปีหนึ่ง ขายปีถัดไป = 2 ปี) · ใช้กับหัก ณ ที่จ่ายบุคคลธรรมดา
    salesTaxMode: p.salesTaxMode, // ภาษีธุรกิจเฉพาะหรืออากรแสตมป์ (ดู SALES_TAX_MODES)
    transferFeePct: 2, // ค่าธรรมเนียมจดทะเบียนโอน % ของราคาประเมินทุนทรัพย์ (ราคาราชการรวม) ไม่ใช่ราคาขาย — อัตราตามกฎกระทรวง อยู่ในโค้ด
    brokerPct: p.brokerPct, // ค่านายหน้าขาย % ของราคาขายเร็ว · ไม่มีนายหน้าใส่ 0 ได้
    otherCost: 0, // บาท: ค่าทวงถาม ค่าทนาย ค่าซ่อม ค่าถือครองระหว่างรอขาย
    seniorClaims: 0, // บาท: ภาระที่ต้องชำระก่อนได้เงิน ซึ่งไม่ได้หักจากวงเงินตอนทำสัญญา (ขายฝากปกติเป็น 0 · หักจากวงเงินแล้วห้ามใส่ซ้ำ)
    cushionPct: p.cushionPct, // เงินรับคืนสุทธิควรเกินวงเงินอย่างน้อยกี่ % จึงถือว่าเผื่อพอ (นโยบายภายใน)
  }
}
export const RECOVERY_DEFAULTS = recoveryDefaultsOf()

// ช่องที่แสดงให้เจ้าของแก้ (ลำดับบนหน้าจอ) · cushionPct ไม่ให้แก้ในชุดนี้
// help เขียนตามกติกาข้อกฎหมายของโปรเจกต์: กฎหลัก + ข้อยกเว้นที่เปลี่ยนคำตอบ + กำหนดเวลา ("โดยทั่วไป … เว้นแต่ …")
export const RECOVERY_FIELDS = [
  { key: 'sellerType', label: 'ผู้ขายทรัพย์ที่หลุด', type: 'select', options: SELLER_TYPES,
    help: 'ผู้ซื้อฝากที่ได้ทรัพย์มาแล้วขายต่อ · บุคคลธรรมดาเสียภาษีเงินได้หัก ณ ที่จ่ายแบบขั้นบันไดจากราคาประเมินราชการ · นิติบุคคลเสีย 1% ของราคาขายหรือราคาประเมิน แล้วแต่สูงกว่า' },
  { key: 'holdingYears', label: 'ปีที่ถือครอง (นับปี พ.ศ.)', type: 'number', unit: 'ปี', min: 1, max: 10,
    help: 'นับปีปฏิทินตั้งแต่ปีจดทะเบียนขายฝากถึงปีที่ขาย (จดปี 2569 ขายปี 2570 = 2 ปี) ใช้หักค่าใช้จ่ายเหมาของบุคคลธรรมดา · นิติบุคคลไม่ใช้ช่องนี้' },
  { key: 'salesTaxMode', label: 'ภาษีตอนขาย', type: 'select', options: SALES_TAX_MODES,
    help: 'โดยทั่วไปขายภายใน 5 ปีนับวันชนวันจากวันจดทะเบียนขายฝาก เสียภาษีธุรกิจเฉพาะ 3.3% ของราคาขายหรือราคาประเมิน แล้วแต่สูงกว่า (นิติบุคคลเสียเสมอ) เว้นแต่ผู้ขายใช้ทรัพย์เป็นที่อยู่อาศัยอันเป็นแหล่งสำคัญและมีชื่อในทะเบียนบ้านไม่น้อยกว่า 1 ปีนับแต่วันที่ได้มา (ผู้ซื้อฝากนับแต่วันจดทะเบียนขายฝาก ปีที่มีชื่ออยู่ก่อนไม่นับ) หรือได้มาโดยมรดก · ไม่เข้าภาษีธุรกิจเฉพาะจึงเสียอากรแสตมป์ 0.5% แทน' },
  { key: 'transferFeePct', label: 'ค่าธรรมเนียมโอน', type: 'number', unit: '%', base: 'ของราคาราชการ (ที่ดิน + สิ่งปลูกสร้างเมื่อมี)', max: 10,
    help: 'อัตราปกติ 2% ของราคาประเมินทุนทรัพย์ · มาตรการลดชั่วคราวสำหรับที่อยู่อาศัยบางกรณีไม่ได้นำมาคิด · ใครออกเป็นเรื่องตกลงกัน ตั้งต้นให้ฝั่งขายรับไว้ก่อน' },
  { key: 'brokerPct', label: 'ค่านายหน้าขาย', type: 'number', unit: '%', base: 'ของราคาขายเร็ว', max: 10, help: 'ไม่มีนายหน้าใส่ 0' },
  { key: 'otherCost', label: 'ค่าใช้จ่ายอื่น', type: 'number', unit: 'บาท', base: 'ค่าทวงถาม ค่าทนาย ค่าซ่อม ค่าถือครองระหว่างรอขาย' },
  { key: 'seniorClaims', label: 'ภาระที่ต้องชำระก่อนได้เงิน', type: 'number', unit: 'บาท', base: 'เช่น ยอดไถ่จำนองเดิมที่ไม่ได้หักจากวงเงิน',
    help: 'ขายฝากปกติเป็น 0 เพราะโอนกรรมสิทธิ์มาปลอดภาระ · ใส่เฉพาะภาระที่ยังติดอยู่และไม่ได้หักออกจากวงเงินตอนทำสัญญา' },
]

// คำกำกับที่ต้องแสดงคู่กับเงินรับคืนสุทธิทุกครั้ง (หน้าจอ · หน้าพิมพ์ · สรุปส่งนายทุน)
export const RECOVERY_CAVEATS = [
  'ค่าใช้จ่ายขายเป็นค่าประมาณจากอัตราทั่วไป ไม่ใช่การคำนวณของสำนักงานที่ดิน',
  'ไม่รวมภาษีเงินได้ประจำปีของผู้ซื้อฝากบุคคลธรรมดา ซึ่งต้องนำราคาทรัพย์ ณ วันทรัพย์หลุดไปรวมคำนวณ และไม่รวมภาษีที่ดินและสิ่งปลูกสร้างระหว่างถือครอง',
]

export const STRESS_DISCOUNTS = [10, 20, 30, 40]

// ตัวเลขจากช่องกรอก: ว่าง · ไม่ใช่ตัวเลข · ติดลบ → fallback · "0" ที่ตั้งใจกรอกยังเป็น 0
const num = (v, fallback = 0) => {
  if (v === '' || v == null) return fallback
  const n = Number(String(v).replace(/,/g, ''))
  return Number.isFinite(n) && n >= 0 ? n : fallback
}
const pct = (v, fallback, max = 100) => Math.min(num(v, fallback), max)
const oneOf = (v, options, fallback) => (options.some((o) => o.value === v) ? v : fallback)

// รวมค่าที่เจ้าของแก้ (form.recovery) กับค่าตั้งต้น · ค่าที่ใช้ไม่ได้กลับไปใช้ค่าตั้งต้น
// policyRecovery = ส่วน recovery ของตัวเลขนโยบายรุ่นที่ใช้ (ไม่ส่ง = ค่าในโค้ด)
export function recoveryInputs(form = {}, policyRecovery) {
  const d = recoveryDefaultsOf(policyRecovery)
  const r = form && form.recovery && typeof form.recovery === 'object' ? form.recovery : {}
  const field = (key) => RECOVERY_FIELDS.find((f) => f.key === key) || {}
  return {
    sellerType: oneOf(r.sellerType, SELLER_TYPES, d.sellerType),
    holdingYears: Math.min(field('holdingYears').max ?? 10, Math.max(1, Math.floor(num(r.holdingYears, d.holdingYears)) || 1)),
    salesTaxMode: oneOf(r.salesTaxMode, SALES_TAX_MODES, d.salesTaxMode),
    transferFeePct: pct(r.transferFeePct, d.transferFeePct, field('transferFeePct').max),
    brokerPct: pct(r.brokerPct, d.brokerPct, field('brokerPct').max),
    otherCost: Math.round(num(r.otherCost, d.otherCost)),
    seniorClaims: Math.round(num(r.seniorClaims, d.seniorClaims)),
    cushionPct: pct(r.cushionPct, d.cushionPct, 100),
  }
}

// เจ้าของแก้ค่าตั้งต้นไปหรือยัง (ไว้แสดงปุ่ม "คืนค่าตั้งต้น") · เทียบกับค่าตั้งต้นของรุ่นนโยบายที่ใช้
export function recoveryEdited(form = {}, policyRecovery) {
  const d = recoveryDefaultsOf(policyRecovery)
  const i = recoveryInputs(form, policyRecovery)
  return Object.keys(d).some((k) => i[k] !== d[k])
}

// ภาษีเงินได้หัก ณ ที่จ่ายของบุคคลธรรมดาเมื่อขายอสังหาฯ (ไม่ใช่มรดก/ให้โดยเสน่หา): ฐาน = ราคาประเมินทุนทรัพย์เท่านั้น
// หักค่าใช้จ่ายเหมาตามปีถือครอง → หารจำนวนปี → ภาษีขั้นบันได (ไม่มีขั้นยกเว้น 150,000) → คูณจำนวนปี
// → ไม่เกิน 20% ของราคาขาย ซึ่ง ม.49 ทวิ ให้ถือตามราคาประเมินทุนทรัพย์ (ไม่ใช่ราคาขายเร็วของเรา) ตรงกับ calculateIndividualWht ของ transactionCostEngine.js
export function individualWht(assessed, holdingYears) {
  const a = Math.round(num(assessed))
  const years = Math.min(10, Math.max(1, Math.floor(num(holdingYears, 1)) || 1))
  const expenseRate = STANDARD_EXPENSE_RATES[Math.min(years, 8)]
  const annualIncome = (a * (1 - expenseRate)) / years
  let tax = 0
  let lower = 0
  for (const b of PROPERTY_WHT_BRACKETS) {
    if (annualIncome <= lower) break
    tax += (Math.min(annualIncome, b.max) - lower) * b.rate
    lower = b.max
  }
  const uncapped = tax * years
  const cap = (a * WHT_CAP_PCT) / 100
  return { tax: Math.round(Math.min(uncapped, cap)), expenseRate, years, capped: uncapped > cap }
}

// ภาษีธุรกิจเฉพาะหรืออากรแสตมป์ ตามโหมดที่เลือก · auto = นิติบุคคลเสีย ภธ. เสมอ · บุคคลธรรมดา: กฎ 5 ปีนับวันชนวัน แต่ช่องปีถือครองนับปีปฏิทิน
// (6 ปีปฏิทินอาจยังไม่ครบ 5 ปีวันชนวัน เช่น จด ธ.ค. 2569 ขาย ม.ค. 2574) จึงเลือกทางที่เสียมากกว่าไว้ก่อนจนถึง 6 ปีปฏิทิน · แน่ใจว่าเกิน 5 ปีให้เลือก stamp เอง
export const SBT_AUTO_MAX_CALENDAR_YEARS = 6
export function salesTaxKind(i) {
  if (i.salesTaxMode === 'sbt') return 'sbt'
  if (i.salesTaxMode === 'stamp') return 'stamp'
  if (i.sellerType === 'company') return 'sbt'
  return i.holdingYears <= SBT_AUTO_MAX_CALENDAR_YEARS ? 'sbt' : 'stamp'
}

// ค่าใช้จ่ายขายที่ราคาขายหนึ่งค่า (ใช้ซ้ำในตาราง stress) · ฐาน max(ราคาขาย, ราคาประเมิน) คิดใหม่ทุกแถว
function costsAt(saleValue, govTotal, i) {
  const taxBase = Math.max(saleValue, govTotal)
  const transferFee = Math.round((govTotal * i.transferFeePct) / 100)
  const kind = salesTaxKind(i)
  const sbt = kind === 'sbt' ? Math.round((taxBase * SBT_RATE_PCT) / 100) : 0
  const stamp = kind === 'stamp' ? Math.ceil(taxBase / 200) : 0
  const wht = i.sellerType === 'company'
    ? Math.round((taxBase * COMPANY_WHT_PCT) / 100)
    : individualWht(govTotal, i.holdingYears).tax
  const brokerFee = Math.round((saleValue * i.brokerPct) / 100)
  const totalCosts = transferFee + sbt + stamp + wht + brokerFee + num(i.otherCost) + num(i.seniorClaims)
  return {
    taxBase, transferFee, sbt, stamp, wht, salesTaxKind: kind,
    salesTax: sbt + stamp + wht, // รวมภาษีตอนขายทุกตัว (ภธ./อากร + หัก ณ ที่จ่าย)
    brokerFee, otherCost: i.otherCost, seniorClaims: i.seniorClaims, totalCosts,
    netRecovery: Math.max(0, saleValue - totalCosts),
  }
}

// เงินรับคืนสุทธิ = ราคาขายเร็ว − ค่าธรรมเนียมโอน − ภาษีตอนขาย − ค่านายหน้า − ค่าใช้จ่ายอื่น − ภาระที่ต้องชำระก่อน (ไม่ต่ำกว่า 0)
// verdict: 'no-loan' ยังไม่ระบุวงเงิน · 'below' ต่ำกว่าวงเงิน (เสี่ยงเสียเงินต้น) · 'thin' เกินวงเงินแต่ไม่ถึงเผื่อที่ตั้งไว้ · 'ok' เผื่อพอ
// loanPctOfNet = วงเงิน ÷ เงินรับคืนสุทธิ (ทิศเดียวกับ LTV ที่ใช้ทั่วระบบ) · coverageRatio = เงินรับคืนสุทธิ ÷ วงเงิน (เก็บไว้ให้โค้ดอื่นใช้ ไม่แสดงคู่กัน)
export function computeRecovery({ scenarioValue = 0, govTotal = 0, requestedLoan = 0, inputs } = {}) {
  // ผ่าน recoveryInputs อีกชั้นเสมอ: ผู้เรียกที่ส่ง form.recovery ดิบ (ค่าจากช่องกรอกเป็นสตริง) จะไม่ได้ "5000" ต่อสตริงแทนบวก
  const i = recoveryInputs({ recovery: { ...RECOVERY_DEFAULTS, ...(inputs || {}) } })
  const s = Math.round(num(scenarioValue))
  const g = Math.round(num(govTotal))
  const loan = Math.round(num(requestedLoan))
  const base = costsAt(s, g, i)
  const net = base.netRecovery
  const coverageRatio = loan > 0 ? Math.round((net / loan) * 100) / 100 : null
  const loanPctOfNet = loan > 0 && net > 0 ? Math.round((loan / net) * 100) : null
  const verdict = loan <= 0 ? 'no-loan' : net < loan ? 'below' : net < loan * (1 + i.cushionPct / 100) ? 'thin' : 'ok'
  const stress = STRESS_DISCOUNTS.map((discountPct) => {
    const value = Math.round(s * (1 - discountPct / 100))
    const at = costsAt(value, g, i)
    return { discountPct, value, netRecovery: at.netRecovery, below: loan > 0 && at.netRecovery < loan }
  })
  return {
    scenarioValue: s, govTotal: g, requestedLoan: loan, inputs: i,
    ...base,
    coverageRatio, loanPctOfNet, cushionBaht: loan > 0 ? net - loan : null, verdict, stress,
    assumptionLabel: recoveryAssumptionLabel(i),
  }
}

// บรรทัดสมมติฐานแบบข้อความล้วน (ใช้ในหน้าพิมพ์ที่ซ่อนช่องกรอก และในสรุปส่งนายทุน)
export function recoveryAssumptionLabel(i = RECOVERY_DEFAULTS) {
  const seller = SELLER_TYPES.find((s) => s.value === i.sellerType)?.label || i.sellerType
  const kind = salesTaxKind(i)
  const tax = kind === 'sbt' ? `ภาษีธุรกิจเฉพาะ ${SBT_RATE_PCT}%` : `อากรแสตมป์ ${STAMP_RATE_PCT}%`
  const wht = i.sellerType === 'company' ? `หัก ณ ที่จ่าย ${COMPANY_WHT_PCT}%` : `หัก ณ ที่จ่ายขั้นบันได ถือครอง ${i.holdingYears} ปี`
  return [
    `สมมติผู้ขายเป็น${seller}`, `ค่าโอน ${i.transferFeePct}% ของราคาราชการ`, tax, wht,
    `นายหน้า ${i.brokerPct}%`,
    i.otherCost > 0 && `ค่าใช้จ่ายอื่น ${i.otherCost.toLocaleString('th-TH')} บาท`,
    i.seniorClaims > 0 && `ภาระที่ต้องชำระก่อน ${i.seniorClaims.toLocaleString('th-TH')} บาท`,
  ].filter(Boolean).join(' · ')
}

export const VERDICT_LABEL = {
  'no-loan': 'ยังไม่ระบุวงเงินที่ขอ',
  below: 'ต่ำกว่าวงเงินที่ขอ เสี่ยงเสียเงินต้น',
  thin: 'เกินวงเงินแต่เหลือเผื่อน้อย',
  ok: 'เหลือเผื่อพอ',
}

// ราคาตลาดที่ใช้อยู่มาจากไหน และเชื่อได้แค่ไหน (ยังไม่มีชั้นหลักฐานซื้อขายจริง — ชุด 3)
//   survey  = เจ้าของกด "ใช้ราคากลางนี้" จากแผงสำรวจประกาศขาย และราคาในฟอร์มยังเท่าค่ากลางนั้น
//   system  = ปุ่มในหน้าประเมินเติมราคาให้ (ค้นหาอัตโนมัติ · จุดราคาใกล้เคียง · ค่าเฉลี่ยจากรายการเทียบ/ประวัติ) รู้จากคำนำหน้าของ compSource
//   typed   = เจ้าของพิมพ์ราคาเอง (ถ้าเคยใช้ผลสำรวจแล้วพิมพ์ทับ บอกส่วนต่างจากค่ากลาง · compSource ที่แผงเขียนไว้ไม่ใช้เป็นที่มาแล้ว)
//   formula = ไม่มีราคาเทียบ ใช้ราคาราชการ × ปัจจัยทำเล
// ความเชื่อมั่น: ประกาศขายใช้ระดับของแผงสำรวจ (สูง ≥ 5 รายการและราคากระจายไม่เกิน 2 เท่า · ปานกลาง ≥ 3 · ต่ำ) ลดหนึ่งขั้นเมื่อประกาศผสมฐาน
// (ที่ดินเปล่ากับมีสิ่งปลูกสร้างปนกัน) · ราคาจากเครื่องมือและราคาที่พิมพ์เอง = ต่ำเสมอ เพราะระบบตรวจย้อนไม่ได้ · ทุกระดับกำกับว่าเป็นราคาตั้งขาย
// คำนำหน้า compSource ที่ปุ่มในหน้าประเมินเขียน (ValuationPage.jsx) → ป้ายไทย + เหตุผล · ไม่ตรงสักแบบ = เจ้าของพิมพ์เอง
const SYSTEM_COMP_SOURCES = [
  [/^Tavily/i, 'ค้นหาราคาตลาดอัตโนมัติ', 'ราคาจากการค้นหาอัตโนมัติ สรุปจากหน้ารวมประกาศ ผิดได้หลายเท่า ต้องตรวจกับประกาศจริงก่อนใช้'],
  [/^ค้นหาราคาตลาด$/, 'ค้นหาราคาตลาดอัตโนมัติ', 'ราคาจากการค้นหาอัตโนมัติ สรุปจากหน้ารวมประกาศ ผิดได้หลายเท่า ต้องตรวจกับประกาศจริงก่อนใช้'],
  [/^Comp Adjusted/i, 'ค่าเฉลี่ยจากรายการเทียบที่กรอก', 'เฉลี่ยจากรายการเทียบที่กรอกในหน้าประเมิน ระบบยังไม่ได้ตรวจแต่ละรายการ'],
  [/^Nearby internal price points/i, 'ค่าเฉลี่ยจากจุดราคาใกล้เคียงในระบบ', 'เฉลี่ยจากจุดราคาที่บันทึกไว้ในระบบ ไม่ใช่ประกาศหรือราคาซื้อขายของแปลงนี้'],
  [/^Nearby /i, 'จุดราคาใกล้เคียงในระบบ', 'จุดราคาหนึ่งจุดที่บันทึกไว้ในระบบ ไม่ใช่ประกาศหรือราคาซื้อขายของแปลงนี้'],
  [/^ค่าเฉลี่ย(ตลาด)?จากประวัติ/, 'ค่าเฉลี่ยจากประวัติการประเมินในจังหวัด', 'เฉลี่ยจากรายการประเมินเก่าทั้งจังหวัด ไม่ได้ดูทำเลของแปลงนี้'],
]
export function marketEvidence(form = {}, calc = {}) {
  const survey = form.marketSurvey && Array.isArray(form.marketSurvey.comps) && form.marketSurvey.comps.length ? form.marketSurvey : null
  const comp = num(form.compPrice)
  const mid = survey ? Math.round(num(survey.mid)) : 0
  if (comp > 0 && survey && mid === Math.round(comp)) {
    const n = survey.comps.length
    const discount = num(survey.discountPct)
    const mixed = survey.mixed === true || new Set(survey.comps.map((c) => c && c.basis).filter(Boolean)).size > 1
    let level = ['สูง', 'ปานกลาง', 'ต่ำ'].includes(survey.confidence) ? survey.confidence : n >= 5 ? 'สูง' : n >= 3 ? 'ปานกลาง' : 'ต่ำ'
    if (mixed) level = level === 'สูง' ? 'ปานกลาง' : 'ต่ำ'
    return {
      source: 'survey', count: n,
      label: `ประกาศขาย ${n} รายการ${discount > 0 ? ` หักต่อรอง ${discount}%` : ''}`,
      confidence: level,
      reason: `จากราคาตั้งขายของประกาศที่เลือก ${n} รายการ ยังไม่ใช่ราคาซื้อขายจริง${mixed ? ' · ประกาศผสมที่ดินเปล่ากับมีสิ่งปลูกสร้าง' : ''}`,
    }
  }
  if (comp > 0) {
    const src = String(form.compSource || '').replace(/\s+/g, ' ').trim()
    if (survey && mid > 0) {
      const diffPct = Math.round(((comp - mid) / mid) * 100)
      return {
        source: 'typed', count: 0,
        label: `ราคาที่กรอกเอง (${diffPct >= 0 ? 'สูงกว่า' : 'ต่ำกว่า'}ค่ากลางสำรวจ ${Math.abs(diffPct)}%)`,
        confidence: 'ต่ำ',
        reason: `เจ้าของแก้ราคาทับค่ากลางจากประกาศ ${survey.comps.length} รายการ (${mid.toLocaleString('th-TH')} บ./ตร.ว.) ระบบตรวจย้อนไม่ได้`,
      }
    }
    const system = SYSTEM_COMP_SOURCES.find(([re]) => re.test(src))
    if (system) {
      return { source: 'system', count: 0, label: `ราคาจากเครื่องมือในระบบ: ${system[1]}`, confidence: 'ต่ำ', reason: system[2] }
    }
    return {
      source: 'typed', count: 0,
      label: src ? `ราคาที่กรอกเอง (${src})` : 'ราคาที่กรอกเอง ไม่ระบุที่มา',
      confidence: 'ต่ำ',
      reason: src ? 'มีที่มาที่เจ้าของระบุ แต่ระบบยังไม่ได้ตรวจ' : 'ไม่มีที่มาให้ตรวจย้อน',
    }
  }
  return {
    source: 'formula', count: 0,
    label: 'สูตร ราคาราชการ × ปัจจัยทำเล',
    confidence: 'ต่ำ',
    reason: 'ยังไม่มีหลักฐานราคาตลาด ใช้ราคาราชการปรับด้วยปัจจัยทำเล',
  }
}

// เนื้อที่ของแปลง (ตร.ว.) · ช่องว่าง/ไม่ใช่ตัวเลข = 0
const deedSqw = (d = {}) => num(d.areaRai) * 400 + num(d.areaNgan) * 100 + num(d.areaSqw)

// ข้อมูลขั้นต่ำที่ต้องมีก่อนแสดงตัวเลขเงิน: เนื้อที่ · ราคาราชการของทุกแปลงที่มีเนื้อที่ · ประเภททรัพย์
// (เดิมเนื้อที่ 0 ยังได้วงเงินแนะนำและไฟเขียว · ค่าถัวเฉลี่ยมองไม่เห็นแปลงที่กรอกเนื้อที่แต่ราคา 0 ซึ่งกดราคาเฉลี่ยต่ำลงเงียบ ๆ)
export function dataSufficiency(form = {}, calc = {}) {
  const missing = []
  const deeds = Array.isArray(form.deeds) ? form.deeds : []
  const totalSqw = deeds.length ? deeds.reduce((s, d) => s + deedSqw(d), 0) : num(calc.totalSqw)
  if (!(totalSqw > 0)) missing.push('เนื้อที่ของแปลง')
  else {
    const noPrice = deeds.map((d, idx) => (deedSqw(d) > 0 && !(num(d.govPrice) > 0) ? idx + 1 : 0)).filter(Boolean)
    if (noPrice.length) missing.push(deeds.length > 1 ? `ราคาประเมินราชการของแปลงที่ ${noPrice.join(', ')}` : 'ราคาประเมินราชการต่อตารางวา')
    else if (!deeds.length && !(num(calc.weightedGovPrice) > 0)) missing.push('ราคาประเมินราชการต่อตารางวา')
    // computeValuation อ่านช่องแบบดิบ (คีย์หายไป / "1,000" → NaN) แต่ deedSqw() ที่ใช้ num() มองเป็นตัวเลข → ต้องกัน NaN ไม่ให้กลายเป็น ฿0 สถานะ ok
    if (deeds.length && calc.totalSqw !== undefined && !(Number.isFinite(Number(calc.totalSqw)) && Number.isFinite(Number(calc.govPriceTotal)))) {
      missing.push('ช่องเนื้อที่/ราคาราชการของแปลงอ่านเป็นตัวเลขไม่ได้')
    }
  }
  if (!String(form.propertySubtype || form.propertyType || '').trim()) missing.push('ประเภททรัพย์')
  return { ok: missing.length === 0, missing }
}

// การ์ด 6 ตัวเลข · status 'insufficient' = ไม่คืนตัวเลขเงินเลย บอกแค่ว่าขาดอะไร
// extra.buildingGovValue = ราคาประเมินราชการของสิ่งปลูกสร้าง (ถ้ามี) เพื่อให้ฐานค่าธรรมเนียม/ภาษีตรงกับสรุปส่งนายทุน
// extra.numbers = ชุดตัวเลขนโยบายรุ่นที่ใช้ (policy.numbers จาก valuationPolicy.js) → ค่าตั้งต้นของสมมติฐานค่าใช้จ่ายขาย · ไม่ส่ง = ค่าในโค้ด
//   ส่งผิดรูป (policy ทั้งก้อน) ต้องพัง ไม่ใช่หลุดไปใช้ค่าโค้ดเงียบ ๆ
export function collateralCard(form = {}, calc = {}, extra = {}) {
  const numbers = extra && extra.numbers !== undefined ? assertPolicyNumbers(extra.numbers, 'collateralCard') : DEFAULT_POLICY_NUMBERS
  const sufficiency = dataSufficiency(form, calc)
  const requestedLoan = Math.round(num(form.requestedLoan))
  const recommendedLoan = Math.round(num(calc.recommendedLoan))
  if (!sufficiency.ok) {
    return {
      status: 'insufficient', missing: sufficiency.missing, requestedLoan, recommendedLoan,
      gov: null, market: null, scenario: null, recovery: null, coverage: null,
      confidence: { level: 'ไม่พอ', reason: `ยังขาด: ${sufficiency.missing.join(' · ')}` },
    }
  }
  const evidence = marketEvidence(form, calc)
  const buildingGov = Math.round(num(extra.buildingGovValue))
  const govLand = Math.round(num(calc.govPriceTotal))
  const govTotal = govLand + buildingGov
  const recovery = computeRecovery({ scenarioValue: calc.fsv, govTotal, requestedLoan, inputs: recoveryInputs(form, numbers.recovery) })
  return {
    status: 'ok', missing: [], requestedLoan, recommendedLoan,
    gov: { total: govTotal, land: govLand, building: buildingGov, perSqw: Math.round(num(calc.weightedGovPrice)), label: buildingGov > 0 ? 'ราคาราชการรวมสิ่งปลูกสร้าง' : 'ราคาราชการ (ที่ดิน)' },
    market: { value: Math.round(num(calc.marketValue)), perSqw: Math.round(num(calc.effectiveMarketPrice)), ...evidence },
    scenario: { value: recovery.scenarioValue, ratePct: Math.round(num(calc.fsvRate) * 100) },
    recovery,
    coverage: {
      ratio: recovery.coverageRatio, loanPctOfNet: recovery.loanPctOfNet, cushionBaht: recovery.cushionBaht,
      verdict: recovery.verdict, label: VERDICT_LABEL[recovery.verdict],
      // วงเงินที่ขอเทียบวงเงินแนะนำตาม LTV (ด่านนโยบายเดิม) — บอกคู่กันเพื่อไม่ให้ "เหลือเผื่อพอ" ขัดกับ "ลดวงเงิน" โดยไม่มีคำอธิบาย
      overRecommended: requestedLoan > 0 && recommendedLoan > 0 && requestedLoan > recommendedLoan ? requestedLoan - recommendedLoan : 0,
    },
    confidence: { level: evidence.confidence, reason: evidence.reason },
    caveats: RECOVERY_CAVEATS,
  }
}

// อัตราบังคับขายจริงของแถวที่บันทึกไว้ (fsv ÷ ราคาตลาด) · ใช้แทนป้าย "80%" ที่เคยเขียนตายในหน้าประวัติ · ไม่มีข้อมูล = null
// ไม่บีบค่า: แถวที่เคยพิมพ์ fsv เองอาจเกิน 100% และป้ายต้องบอกความจริง (ตัวคำนวณต่อใช้ clampFsvRate)
export function fsvRateOf(row = {}) {
  const fsv = num(row['FSV (80%)'] ?? row.fsv)
  const market = num(row['มูลค่าตลาดรวม'] ?? row.market_value ?? row.marketValue)
  return fsv > 0 && market > 0 ? Math.round((fsv / market) * 100) / 100 : null
}

// อัตราบังคับขายที่ใช้คำนวณต่อในหน้าแก้ประวัติ: จำกัดในช่วงที่ระบบใช้จริง (60–100%) · ไม่มี = อัตราตั้งต้นของประเภทย่อย
export function clampFsvRate(rate, fallback = 0.72) {
  const r = Number(rate)
  if (!Number.isFinite(r) || r <= 0) return fallback
  return Math.min(1, Math.max(0.3, r))
}

// สูตรของโมดัลแก้ประวัติ (ชุด 2 · ย้ายออกจาก JSX ให้มีเทสต์): อัตราตั้งต้นของแถว และผลเมื่อแก้ราคาตลาด/คะแนน/LTV
// numbers = ชุดตัวเลขนโยบาย "ของแถวนั้น" (form_snapshot.policy.numbers) ไม่ใช่รุ่นปัจจุบัน — แก้คะแนนแล้ววงเงินต้องขยับตามคะแนน ไม่ใช่ตามรุ่นที่เปลี่ยน
export function historyBaseFsvRate(row = {}, numbers = DEFAULT_POLICY_NUMBERS) {
  const subtype = row['ประเภทย่อย'] ?? row.property_subtype ?? row.propertySubtype
  return clampFsvRate(fsvRateOf(row), numbers.baseFsvRate[subtype] ?? numbers.baseFsvFallback)
}
// ใช้กับ editForm ของโมดัล: คืนช่องที่ต้องเปลี่ยน { fsvRate?, 'FSV (80%)', 'วงเงินแนะนำ' } · changedKey = ช่องที่ผู้ใช้เพิ่งแก้
export function historyRecalc(next = {}, changedKey = '', numbers = DEFAULT_POLICY_NUMBERS) {
  const market = parseFloat(next['มูลค่าตลาดรวม']) || 0
  const ltv = parseFloat(next['LTV Rate (%)']) || 50
  const score = parseFloat(next['Property Score'])
  // Property Score = 100 − คะแนนเสี่ยง → กลุ่มความเสี่ยงตามขอบคะแนนของโค้ด (BAND_META) กับตัวคูณ/เพดานของรุ่นที่แถวใช้
  const found = Number.isFinite(score) ? BAND_META.findIndex((b) => 100 - score <= b.maxScore) : -1
  // คะแนนเสี่ยงเกินขอบสุดท้าย (Property Score ติดลบ) = กลุ่มเสี่ยงสูงสุด เหมือน computeValuation
  const bandIndex = Number.isFinite(score) ? (found === -1 ? BAND_META.length - 1 : found) : -1
  const band = bandIndex >= 0 ? numbers.bands[bandIndex] : null
  const out = {}
  let fsvRate = Number(next.fsvRate) || numbers.baseFsvFallback
  // เปลี่ยนคะแนนแล้วอัตราบังคับขายต้องตามกลุ่มความเสี่ยงใหม่ (สูตรเดียวกับ computeValuation: อัตราตั้งต้นของประเภทย่อย × fsvAdj)
  if (changedKey === 'Property Score' && band) {
    fsvRate = clampFsvRate(Math.round((numbers.baseFsvRate[next['ประเภทย่อย']] ?? numbers.baseFsvFallback) * band.fsvAdj * 100) / 100)
    out.fsvRate = fsvRate
  }
  const fsv = Math.round(market * fsvRate)
  const cappedLtv = band ? Math.min(ltv, band.ltvMax) : ltv
  out['FSV (80%)'] = fsv
  out['วงเงินแนะนำ'] = Math.round(fsv * (cappedLtv / 100))
  return out
}

// วันที่ตามเวลาเครื่อง (YYYY-MM-DD) · toISOString() เป็น UTC ทำให้หลังเที่ยงคืนถึงเจ็ดโมงเช้าได้วันก่อนหน้า
export function localDateIso(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
