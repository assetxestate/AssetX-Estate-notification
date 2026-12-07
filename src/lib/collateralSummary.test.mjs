import test from 'node:test'
import assert from 'node:assert/strict'
import { computeValuation } from './valuationOptions.js'
import { calculateIndividualWht } from './transactionCostEngine.js'
import {
  RECOVERY_DEFAULTS, RECOVERY_FIELDS, RECOVERY_CAVEATS, STRESS_DISCOUNTS, SBT_AUTO_MAX_CALENDAR_YEARS,
  recoveryInputs, recoveryEdited, computeRecovery, individualWht, salesTaxKind, recoveryAssumptionLabel, VERDICT_LABEL,
  marketEvidence, dataSufficiency, collateralCard, fsvRateOf, clampFsvRate, localDateIso,
  recoveryDefaultsOf, historyBaseFsvRate, historyRecalc,
} from './collateralSummary.js'
import { DEFAULT_POLICY_NUMBERS, CODE_POLICY, cloneDefaultNumbers } from './valuationPolicy.js'

// ตัวเลขทุกตัวในไฟล์นี้สมมติขึ้น ไม่ใช่ทรัพย์หรือลูกค้าจริง
const company = { ...RECOVERY_DEFAULTS, sellerType: 'company' }

test('สมมติฐานค่าใช้จ่ายขาย: ค่าตั้งต้น · ค่าว่าง/ติดลบ/เกินเพดานกลับไปใช้ค่าตั้งต้นหรือถูกตัด · 0 ที่ตั้งใจกรอกยังเป็น 0', () => {
  assert.deepEqual(recoveryInputs({}), RECOVERY_DEFAULTS)
  assert.deepEqual(recoveryInputs({ recovery: null }), RECOVERY_DEFAULTS)
  assert.equal(recoveryEdited({}), false)
  const edited = recoveryInputs({ recovery: { transferFeePct: '99', brokerPct: '-1', otherCost: '12,500.4', seniorClaims: 'abc', holdingYears: '0', sellerType: 'alien', salesTaxMode: 'stamp' } })
  assert.equal(edited.transferFeePct, 10) // เพดานของช่อง
  assert.equal(edited.brokerPct, 3) // ติดลบ → ค่าตั้งต้น
  assert.equal(edited.otherCost, 12500)
  assert.equal(edited.seniorClaims, 0)
  assert.equal(edited.holdingYears, 1) // ต่ำสุด 1 ปี
  assert.equal(edited.sellerType, 'individual') // ค่าที่ไม่รู้จัก → ค่าตั้งต้น
  assert.equal(edited.salesTaxMode, 'stamp')
  assert.equal(recoveryEdited({ recovery: { salesTaxMode: 'stamp' } }), true)
  assert.equal(recoveryInputs({ recovery: { brokerPct: '0' } }).brokerPct, 0) // ไม่มีนายหน้า
  assert.equal(recoveryInputs({ recovery: { brokerPct: 0 } }).brokerPct, 0)
  assert.equal(recoveryInputs({ recovery: { holdingYears: 25 } }).holdingYears, 10)
  // ทุกช่องบนหน้าจอมีคีย์ในค่าตั้งต้น และช่องตัวเลขที่เป็น % มีเพดาน
  for (const f of RECOVERY_FIELDS) {
    assert.ok(f.key in RECOVERY_DEFAULTS, f.key)
    if (f.unit === '%') assert.ok(f.max > 0 && f.max <= 100, f.key)
  }
  assert.ok(RECOVERY_CAVEATS.some((c) => c.includes('ภาษีเงินได้ประจำปี')))
})

test('หัก ณ ที่จ่ายบุคคลธรรมดา: ตรงกับตัวคำนวณในคลังค่าธรรมเนียม และไม่เกิน 20% ของราคาขาย', () => {
  // ราคาประเมิน 10 ล้าน ถือครอง 1 ปี: หักเหมา 92% → 800,000 → 15,000 + 20,000 + 37,500 + 10,000 = 82,500
  assert.equal(individualWht(10_000_000, 1).tax, 82_500)
  assert.equal(individualWht(10_000_000, 1).tax, calculateIndividualWht({ assessedValue: 10_000_000, ownershipYears: 1 }).tax)
  // 2 ล้าน 2 ปี: หักเหมา 84% → 320,000 ÷ 2 = 160,000 → 8,000 × 2 = 16,000
  assert.equal(individualWht(2_000_000, 2).tax, 16_000)
  assert.equal(individualWht(2_000_000, 2).expenseRate, 0.84)
  // 2 ล้าน 7 ปี: หักเหมา 55% → 900,000 ÷ 7 → 5% → × 7 = 45,000 (เครื่องคิดเลขทศนิยม 44,999.99 ปัดเป็นบาท)
  assert.equal(individualWht(2_000_000, 7).tax, 45_000)
  assert.equal(Math.round(calculateIndividualWht({ assessedValue: 2_000_000, ownershipYears: 7 }).tax), 45_000)
  // เกิน 8 ปีใช้อัตราปี 8
  assert.equal(individualWht(2_000_000, 10).expenseRate, 0.50)
  // เพดาน 20% คิดจากราคาประเมิน (ม.49 ทวิ) ไม่ใช่ราคาขายเร็ว: 50 ล้าน 1 ปี = 972,500 ต่ำกว่าเพดาน 10 ล้าน จึงไม่ถูกตัด และตรงกับตัวคำนวณในคลัง
  const big = individualWht(50_000_000, 1)
  assert.equal(big.capped, false)
  assert.equal(big.tax, 972_500)
  assert.equal(big.tax, calculateIndividualWht({ assessedValue: 50_000_000, ownershipYears: 1 }).tax)
  // ราคาขายเร็วต่ำกว่าราคาประเมินมาก ภาษีก็ไม่ลดตาม (ฐานและเพดานยึดราคาประเมินทั้งคู่)
  assert.equal(computeRecovery({ scenarioValue: 1_000_000, govTotal: 50_000_000, inputs: { holdingYears: 1 } }).wht, 972_500)
  // ก้อนใหญ่ถือครองนาน: 1,000 ล้าน 8 ปี หักเหมา 50% → 500 ล้าน ÷ 8 = 62.5 ล้าน/ปี → ภาษีปีละ 21,397,500 × 8 = 171,180,000 ยังไม่ถึงเพดาน 200 ล้าน
  const long = individualWht(1_000_000_000, 8)
  assert.equal(long.capped, false)
  assert.equal(long.tax, 171_180_000)
  assert.equal(long.tax, Math.round(calculateIndividualWht({ assessedValue: 1_000_000_000, ownershipYears: 8 }).tax))
  assert.equal(individualWht(0, 3).tax, 0)
})

test('ภาษีตอนขาย: นิติบุคคลเสียภาษีธุรกิจเฉพาะเสมอ · บุคคลธรรมดาเกิน 6 ปีปฏิทินจึงเป็นอากรแสตมป์ · เลือกเองได้ทั้งสองทาง', () => {
  assert.equal(SBT_AUTO_MAX_CALENDAR_YEARS, 6)
  assert.equal(salesTaxKind(RECOVERY_DEFAULTS), 'sbt')
  assert.equal(salesTaxKind({ ...RECOVERY_DEFAULTS, holdingYears: 6 }), 'sbt')
  assert.equal(salesTaxKind({ ...RECOVERY_DEFAULTS, holdingYears: 7 }), 'stamp')
  assert.equal(salesTaxKind({ ...company, holdingYears: 9 }), 'sbt')
  assert.equal(salesTaxKind({ ...company, salesTaxMode: 'stamp' }), 'stamp')
  assert.equal(salesTaxKind({ ...RECOVERY_DEFAULTS, holdingYears: 9, salesTaxMode: 'sbt' }), 'sbt')
  const label = recoveryAssumptionLabel(RECOVERY_DEFAULTS)
  assert.match(label, /^สมมติผู้ขายเป็นบุคคลธรรมดา · ค่าโอน 2% ของราคาราชการ · ภาษีธุรกิจเฉพาะ 3.3% · หัก ณ ที่จ่ายขั้นบันได ถือครอง 2 ปี · นายหน้า 3%$/)
  assert.match(recoveryAssumptionLabel({ ...company, holdingYears: 7, seniorClaims: 500000 }), /นิติบุคคล.*ภาษีธุรกิจเฉพาะ.*หัก ณ ที่จ่าย 1%.*ภาระที่ต้องชำระก่อน 500,000 บาท/)
  assert.match(recoveryAssumptionLabel({ ...RECOVERY_DEFAULTS, holdingYears: 7 }), /อากรแสตมป์ 0.5%/)
})

test('เงินรับคืนสุทธิ นิติบุคคลขาย: คิดตามมือทุกบรรทัด · ฐานภาษีใช้ราคาราชการเมื่อสูงกว่าราคาขาย · stress คิดฐานใหม่ทุกแถว', () => {
  // ราคาขายเร็ว 1,440,000 · ราคาราชการ 2,000,000 · วงเงิน 1,000,000
  const r = computeRecovery({ scenarioValue: 1_440_000, govTotal: 2_000_000, requestedLoan: 1_000_000, inputs: company })
  assert.equal(r.taxBase, 2_000_000)
  assert.equal(r.transferFee, 40_000) // 2% ของราคาราชการ
  assert.equal(r.sbt, 66_000) // 3.3% ของ max(ขาย, ราชการ)
  assert.equal(r.stamp, 0)
  assert.equal(r.wht, 20_000) // 1% ของ max(ขาย, ราชการ)
  assert.equal(r.salesTax, 86_000)
  assert.equal(r.brokerFee, 43_200) // 3% ของราคาขายเร็ว
  assert.equal(r.totalCosts, 169_200)
  assert.equal(r.netRecovery, 1_270_800)
  assert.equal(r.coverageRatio, 1.27)
  assert.equal(r.loanPctOfNet, 79)
  assert.equal(r.cushionBaht, 270_800)
  assert.equal(r.verdict, 'ok') // ≥ 1,250,000 (เผื่อ 25%)
  assert.deepEqual(STRESS_DISCOUNTS, [10, 20, 30, 40])
  assert.equal(r.stress[0].value, 1_296_000)
  assert.equal(r.stress[0].netRecovery, 1_131_120) // ภาษียังคิดจากราคาราชการ 2 ล้าน · นายหน้า 38,880
  assert.equal(r.stress[0].below, false)
  assert.equal(r.stress[3].value, 864_000)
  assert.equal(r.stress[3].netRecovery, 712_080)
  assert.equal(r.stress[3].below, true)
  // ราคาขายสูงกว่าราคาราชการ: ฐานภาษีเปลี่ยนเป็นราคาขาย
  const high = computeRecovery({ scenarioValue: 3_000_000, govTotal: 2_000_000, requestedLoan: 0, inputs: company })
  assert.equal(high.taxBase, 3_000_000)
  assert.equal(high.sbt, 99_000)
  assert.equal(high.transferFee, 40_000) // ค่าโอนยังคิดจากราคาราชการ
})

test('เงินรับคืนสุทธิ บุคคลธรรมดา (ค่าตั้งต้น) และโหมดอากรแสตมป์', () => {
  const ind = computeRecovery({ scenarioValue: 1_440_000, govTotal: 2_000_000, requestedLoan: 1_000_000 })
  assert.equal(ind.inputs.sellerType, 'individual')
  assert.equal(ind.wht, 16_000)
  assert.equal(ind.sbt, 66_000)
  assert.equal(ind.totalCosts, 165_200)
  assert.equal(ind.netRecovery, 1_274_800)
  assert.equal(ind.assumptionLabel, recoveryAssumptionLabel(RECOVERY_DEFAULTS))
  const stamp = computeRecovery({ scenarioValue: 1_440_000, govTotal: 2_000_000, requestedLoan: 1_000_000, inputs: { ...RECOVERY_DEFAULTS, holdingYears: 7 } })
  assert.equal(stamp.salesTaxKind, 'stamp')
  assert.equal(stamp.sbt, 0)
  assert.equal(stamp.stamp, 10_000) // 2,000,000 ÷ 200 บาท
  assert.equal(stamp.wht, 45_000)
  assert.equal(stamp.netRecovery, 1_301_800)
  // เศษของ 200 บาทปัดขึ้น
  assert.equal(computeRecovery({ scenarioValue: 100_100, govTotal: 0, inputs: { ...RECOVERY_DEFAULTS, salesTaxMode: 'stamp', brokerPct: 0 } }).stamp, 501)
})

test('คำตัดสินเทียบวงเงิน: ไม่มีวงเงิน · เผื่อน้อย · ต่ำกว่าวงเงิน · ภาระสูงกว่าราคาขายได้ 0 ไม่ติดลบ · วงเงินที่ไม่ใช่ตัวเลข', () => {
  const base = { scenarioValue: 1_440_000, govTotal: 2_000_000, inputs: company }
  assert.equal(computeRecovery({ ...base, requestedLoan: 0 }).verdict, 'no-loan')
  assert.equal(computeRecovery({ ...base, requestedLoan: '' }).verdict, 'no-loan')
  assert.equal(computeRecovery({ ...base, requestedLoan: 'abc' }).verdict, 'no-loan')
  assert.equal(computeRecovery({ ...base, requestedLoan: 0 }).coverageRatio, null)
  assert.equal(computeRecovery({ ...base, requestedLoan: 0 }).loanPctOfNet, null)
  assert.equal(computeRecovery({ ...base, requestedLoan: 0 }).cushionBaht, null)
  assert.equal(computeRecovery({ ...base, requestedLoan: 1_200_000 }).verdict, 'thin') // 1,270,800 < 1,500,000
  assert.equal(computeRecovery({ ...base, requestedLoan: 1_300_000 }).verdict, 'below')
  assert.equal(computeRecovery({ ...base, requestedLoan: 1_300_000 }).cushionBaht, -29_200)
  const drowned = computeRecovery({ ...base, requestedLoan: 500_000, inputs: { ...company, seniorClaims: 5_000_000 } })
  assert.equal(drowned.netRecovery, 0)
  assert.equal(drowned.loanPctOfNet, null)
  assert.equal(drowned.verdict, 'below')
  assert.equal(drowned.cushionBaht, -500_000)
  assert.equal(VERDICT_LABEL.below, 'ต่ำกว่าวงเงินที่ขอ เสี่ยงเสียเงินต้น')
  for (const k of ['no-loan', 'below', 'thin', 'ok']) assert.ok(VERDICT_LABEL[k])
})

test('ที่มาของราคาตลาด: ผลสำรวจ · พิมพ์ทับผลสำรวจ · พิมพ์เอง · สูตร · ประกาศผสมฐานลดความเชื่อมั่น', () => {
  const comps5 = Array.from({ length: 5 }, (_, i) => ({ url: `https://example.test/${i}`, basis: 'land' }))
  const survey = { mid: 12000, discountPct: 5, confidence: 'สูง', comps: comps5 }
  const fromSurvey = marketEvidence({ compPrice: '12000', marketSurvey: survey, compSource: 'ประกาศขาย 5 รายการ สำรวจ 4 ธ.ค. 2569' })
  assert.equal(fromSurvey.source, 'survey')
  assert.equal(fromSurvey.count, 5)
  assert.equal(fromSurvey.confidence, 'สูง')
  assert.equal(fromSurvey.label, 'ประกาศขาย 5 รายการ หักต่อรอง 5%')
  assert.match(fromSurvey.reason, /ราคาตั้งขาย/)
  // ประกาศที่ดินเปล่าปนกับมีสิ่งปลูกสร้าง → ลดหนึ่งขั้น
  const mixed = marketEvidence({ compPrice: 12000, marketSurvey: { ...survey, comps: [...comps5.slice(0, 4), { url: 'x', basis: 'building' }] } })
  assert.equal(mixed.confidence, 'ปานกลาง')
  assert.match(mixed.reason, /ผสม/)
  assert.equal(marketEvidence({ compPrice: 12000, marketSurvey: { ...survey, mixed: true, confidence: 'ปานกลาง' } }).confidence, 'ต่ำ')
  // เจ้าของพิมพ์ราคาทับค่ากลางสำรวจ: ป้ายต้องไม่อ่านว่ามาจากประกาศ และความเชื่อมั่นต่ำ
  const over = marketEvidence({ compPrice: '15000', marketSurvey: survey, compSource: 'ประกาศขาย 5 รายการ สำรวจ 4 ธ.ค. 2569' })
  assert.equal(over.source, 'typed')
  assert.equal(over.label, 'ราคาที่กรอกเอง (สูงกว่าค่ากลางสำรวจ 25%)')
  assert.equal(over.confidence, 'ต่ำ')
  assert.doesNotMatch(over.label, /ประกาศขาย 5 รายการ/)
  assert.equal(marketEvidence({ compPrice: 9000, marketSurvey: survey }).label, 'ราคาที่กรอกเอง (ต่ำกว่าค่ากลางสำรวจ 25%)')
  // พิมพ์เองโดยไม่มีผลสำรวจ
  const typed = marketEvidence({ compPrice: '15000', compSource: 'ประกาศขายใกล้เคียง' })
  assert.equal(typed.source, 'typed')
  assert.equal(typed.label, 'ราคาที่กรอกเอง (ประกาศขายใกล้เคียง)')
  assert.equal(typed.confidence, 'ต่ำ')
  assert.equal(marketEvidence({ compPrice: 15000 }).label, 'ราคาที่กรอกเอง ไม่ระบุที่มา')
  // ไม่มีราคาเทียบ
  const formula = marketEvidence({ compPrice: '' })
  assert.equal(formula.source, 'formula')
  assert.equal(formula.confidence, 'ต่ำ')
  // ผลสำรวจที่ไม่มีรายการประกาศไม่นับเป็นหลักฐาน
  assert.equal(marketEvidence({ compPrice: 12000, marketSurvey: { mid: 12000, comps: [] } }).source, 'typed')
})

test('ข้อมูลไม่พอ: เนื้อที่ 0 · แปลงที่มีเนื้อที่แต่ไม่มีราคาราชการ (ระบุเลขแปลง) · ไม่มีประเภท · ค่า NaN ไม่หลุด', () => {
  const ok = dataSufficiency({ propertySubtype: 'ที่ดินเปล่า (โฉนด)', deeds: [{ areaRai: 0, areaNgan: 2, areaSqw: 0, govPrice: 10000 }] })
  assert.deepEqual(ok, { ok: true, missing: [] })
  const noArea = dataSufficiency({ propertySubtype: 'x', deeds: [{ areaRai: 0, areaNgan: 0, areaSqw: 0, govPrice: 10000 }] }, { totalSqw: 0, weightedGovPrice: 10000 })
  assert.deepEqual(noArea.missing, ['เนื้อที่ของแปลง']) // ไม่รายงานราคาราชการซ้ำเมื่อยังไม่มีเนื้อที่
  const zeroPriceParcel = dataSufficiency({ propertySubtype: 'x', deeds: [{ areaNgan: 2, govPrice: 10000 }, { areaSqw: 50, govPrice: 0 }, { areaSqw: 10, govPrice: '' }] })
  assert.deepEqual(zeroPriceParcel.missing, ['ราคาประเมินราชการของแปลงที่ 2, 3'])
  assert.deepEqual(dataSufficiency({ propertySubtype: 'x', deeds: [{ areaSqw: 50, govPrice: 0 }] }).missing, ['ราคาประเมินราชการต่อตารางวา'])
  // แปลงที่ไม่มีเนื้อที่ (แถวว่างที่เพิ่มไว้) ไม่ถูกนับว่าขาดราคา
  assert.equal(dataSufficiency({ propertySubtype: 'x', deeds: [{ areaSqw: 50, govPrice: 9000 }, { areaSqw: 0, govPrice: 0 }] }).ok, true)
  assert.deepEqual(dataSufficiency({ deeds: [{ areaSqw: 50, govPrice: 9000 }] }).missing, ['ประเภททรัพย์'])
  // ไม่มี deeds ใช้ค่าจาก calc
  assert.deepEqual(dataSufficiency({ propertySubtype: 'x' }, { totalSqw: 100, weightedGovPrice: 0 }).missing, ['ราคาประเมินราชการต่อตารางวา'])
  assert.deepEqual(dataSufficiency({ propertySubtype: 'x' }, { totalSqw: NaN, weightedGovPrice: NaN }).missing, ['เนื้อที่ของแปลง'])
  // แปลงที่ช่องเนื้อที่หายไปทั้งหมด (ข้อมูลเก่า) → NaN จาก computeValuation ต้องกลายเป็น "ข้อมูลไม่พอ" ไม่ใช่ตัวเลขเพี้ยน
  const legacy = { propertySubtype: 'ที่ดินเปล่า (โฉนด)', deeds: [{ titleDeedNo: '1' }], risks: {} }
  const card = collateralCard(legacy, computeValuation(legacy))
  assert.equal(card.status, 'insufficient')
  assert.equal(card.gov, null)
  assert.equal(card.recovery, null)
  assert.equal(card.confidence.level, 'ไม่พอ')
  assert.match(card.confidence.reason, /เนื้อที่ของแปลง/)
  assert.doesNotMatch(JSON.stringify(card), /NaN/)
  // แปลงที่มีบางช่อง (areaRai มี แต่ areaNgan/areaSqw ไม่มีคีย์) หรือราคาราชการมีจุลภาค: deedSqw() เห็นเป็นตัวเลขแต่ computeValuation ได้ NaN → ต้องเป็นข้อมูลไม่พอ ไม่ใช่ ฿0 สถานะ ok
  for (const deed of [{ id: 1, areaRai: 1, govPrice: 10000 }, { id: 1, areaRai: 0, areaNgan: 2, areaSqw: 0, govPrice: '10,000' }]) {
    const partial = { propertySubtype: 'ที่ดินเปล่า (โฉนด)', deeds: [deed], risks: {}, compPrice: '12000', requestedLoan: '600000', ltvRate: 50 }
    const partialCard = collateralCard(partial, computeValuation(partial))
    assert.equal(partialCard.status, 'insufficient', JSON.stringify(deed))
    assert.ok(partialCard.missing.includes('ช่องเนื้อที่/ราคาราชการของแปลงอ่านเป็นตัวเลขไม่ได้'))
    assert.doesNotMatch(JSON.stringify(partialCard), /NaN/)
  }
  // ไม่ส่ง calc (เทสต์ตรรกะล้วน) ไม่ตรวจข้อนี้
  assert.equal(dataSufficiency({ propertySubtype: 'x', deeds: [{ areaRai: 1, govPrice: 10000 }] }).ok, true)
})

test('ที่มาราคาตลาด: ปุ่มในหน้าประเมินที่เติมราคาให้ (ค้นหาอัตโนมัติ · จุดราคา · ค่าเฉลี่ย) ไม่ถูกเรียกว่า "ราคาที่กรอกเอง"', () => {
  const cases = [
    ['Tavily market comp', /ค้นหาราคาตลาดอัตโนมัติ/, /ผิดได้หลายเท่า/],
    ['ค้นหาราคาตลาด', /ค้นหาราคาตลาดอัตโนมัติ/, /ผิดได้หลายเท่า/],
    ['Comp Adjusted เฉลี่ย 3 รายการ', /ค่าเฉลี่ยจากรายการเทียบที่กรอก/, /ยังไม่ได้ตรวจ/],
    ['Nearby internal price points (5)', /ค่าเฉลี่ยจากจุดราคาใกล้เคียงในระบบ/, /ไม่ใช่ประกาศ/],
    ['Nearby listing #12', /จุดราคาใกล้เคียงในระบบ/, /ไม่ใช่ประกาศ/],
    ['ค่าเฉลี่ยจากประวัติ นนทบุรี', /ค่าเฉลี่ยจากประวัติการประเมินในจังหวัด/, /ทั้งจังหวัด/],
    ['ค่าเฉลี่ยตลาดจากประวัติ นนทบุรี', /ค่าเฉลี่ยจากประวัติการประเมินในจังหวัด/, /ทั้งจังหวัด/],
  ]
  for (const [src, label, reason] of cases) {
    const e = marketEvidence({ compPrice: '10000', compSource: src })
    assert.equal(e.source, 'system', src)
    assert.equal(e.confidence, 'ต่ำ')
    assert.match(e.label, /^ราคาจากเครื่องมือในระบบ: /)
    assert.match(e.label, label)
    assert.match(e.reason, reason)
    assert.doesNotMatch(e.label, /กรอกเอง|Tavily|Nearby|Comp Adjusted/)
  }
  // ข้อความอิสระที่เจ้าของพิมพ์ยังเป็น "ราคาที่กรอกเอง"
  assert.equal(marketEvidence({ compPrice: '10000', compSource: 'ประกาศขายซอยข้าง ๆ' }).source, 'typed')
  assert.equal(marketEvidence({ compPrice: '10000', compSource: '' }).source, 'typed')
})

// ที่ดินเปล่า 1 แปลง 200 ตร.ว. ราคาราชการ 10,000 บ./ตร.ว. → ราคาตลาด 2,000,000 (comp 10,000) · บังคับขาย 72% = 1,440,000
const landForm = {
  assessmentType: 'ขายฝาก', propertyType: 'ที่ดิน', propertySubtype: 'ที่ดินเปล่า (โฉนด)',
  deeds: [{ id: 1, areaRai: 0, areaNgan: 2, areaSqw: 0, govPrice: 10000, docType: 'chanote' }],
  roadType: '', roadWidth: '', landFrontage: '', zoneColor: '', soilCondition: '',
  floodLevel: 'ไม่มีประวัติน้ำท่วม', titleType: 'โฉนด (Chanote) ปลอดภาระ', risks: {}, comps: [], ltvRate: 50,
  compPrice: '10000', compSource: 'ประกาศขายใกล้เคียง', requestedLoan: '1000000', recovery: { sellerType: 'company' },
}

test('การ์ด 6 ตัวเลขจาก computeValuation จริง: ครบทุกช่อง ไม่มี NaN · ราคาสิ่งปลูกสร้างเข้าฐานค่าโอน/ภาษี · บอกเมื่อเกินวงเงินแนะนำ', () => {
  const calc = computeValuation(landForm)
  const card = collateralCard(landForm, calc)
  assert.equal(card.status, 'ok')
  assert.equal(card.gov.total, 2_000_000)
  assert.equal(card.gov.land, 2_000_000)
  assert.equal(card.gov.building, 0)
  assert.equal(card.gov.label, 'ราคาราชการ (ที่ดิน)')
  assert.equal(card.gov.perSqw, 10_000)
  assert.equal(card.market.value, 2_000_000)
  assert.equal(card.market.source, 'typed')
  assert.equal(card.scenario.value, 1_440_000)
  assert.equal(card.scenario.ratePct, 72)
  assert.equal(card.recovery.netRecovery, 1_270_800)
  assert.equal(card.coverage.loanPctOfNet, 79)
  assert.equal(card.coverage.verdict, 'ok')
  assert.equal(card.coverage.label, 'เหลือเผื่อพอ')
  assert.equal(card.recommendedLoan, 720_000) // LTV 50% × 1,440,000
  assert.equal(card.coverage.overRecommended, 280_000) // ขอ 1,000,000 เกินวงเงินแนะนำ แม้เงินรับคืนสุทธิพอ
  assert.equal(card.confidence.level, 'ต่ำ')
  assert.deepEqual(card.caveats, RECOVERY_CAVEATS)
  assert.doesNotMatch(JSON.stringify(card), /NaN/)
  // มีสิ่งปลูกสร้าง (ราคาราชการ 1,000,000): ค่าโอน 2% ของ 3,000,000 = 60,000 · ภาษีคิดจาก max(1,440,000, 3,000,000)
  const withBuilding = collateralCard(landForm, calc, { buildingGovValue: '1000000' })
  assert.equal(withBuilding.gov.total, 3_000_000)
  assert.equal(withBuilding.gov.label, 'ราคาราชการรวมสิ่งปลูกสร้าง')
  assert.equal(withBuilding.recovery.transferFee, 60_000)
  assert.equal(withBuilding.recovery.sbt, 99_000)
  assert.equal(withBuilding.recovery.netRecovery, 1_440_000 - 60_000 - 99_000 - 30_000 - 43_200)
  // ไม่มีวงเงินที่ขอ
  const noLoan = collateralCard({ ...landForm, requestedLoan: '' }, calc)
  assert.equal(noLoan.coverage.verdict, 'no-loan')
  assert.equal(noLoan.coverage.overRecommended, 0)
  assert.equal(noLoan.requestedLoan, 0)
})

test('อัตราบังคับขายของแถวประวัติ และวันที่ตามเวลาเครื่อง', () => {
  assert.equal(fsvRateOf({ 'FSV (80%)': 3224000, 'มูลค่าตลาดรวม': 4030000 }), 0.8)
  assert.equal(fsvRateOf({ fsv: 1440000, market_value: 2000000 }), 0.72)
  assert.equal(fsvRateOf({ fsv: 2060000, market_value: 2000000 }), 1.03) // แถวที่เคยพิมพ์เอง: ป้ายบอกความจริง
  assert.equal(fsvRateOf({ fsv: 0, market_value: 2000000 }), null)
  assert.equal(fsvRateOf({}), null)
  assert.equal(clampFsvRate(1.03), 1)
  assert.equal(clampFsvRate(0.1), 0.3)
  assert.equal(clampFsvRate(null, 0.78), 0.78)
  assert.equal(clampFsvRate(0.65), 0.65)
  assert.equal(localDateIso(new Date(2026, 11, 4, 0, 30)), '2026-12-04')
  assert.equal(localDateIso(new Date(2026, 0, 1, 23, 59)), '2026-01-01')
  assert.match(localDateIso(), /^\d{4}-\d{2}-\d{2}$/)
})

test('ชุด 2 · ตัวเลขนโยบาย: การ์ดด้วย numbers ตั้งต้น = การ์ดแบบไม่ส่ง · ค่านายหน้าตั้งต้น 5% ทำให้เงินรับคืนสุทธิลด · ค่าที่กรอกรายรายการยังชนะค่าตั้งต้น · ส่งผิดรูปต้องพัง', () => {
  const calc = computeValuation(landForm)
  const base = collateralCard(landForm, calc)
  assert.equal(base.status, 'ok')
  assert.deepEqual(collateralCard(landForm, calc, { numbers: DEFAULT_POLICY_NUMBERS }), base)
  const n = cloneDefaultNumbers()
  n.recovery.brokerPct = 5
  const tuned = collateralCard(landForm, calc, { numbers: n })
  assert.ok(tuned.recovery.brokerFee > base.recovery.brokerFee)
  assert.ok(tuned.recovery.netRecovery < base.recovery.netRecovery)
  assert.match(tuned.recovery.assumptionLabel, /นายหน้า 5%/)
  // รายการที่กรอกค่านายหน้าเอง 0% ไม่เปลี่ยนตามรุ่น
  const own = collateralCard({ ...landForm, recovery: { brokerPct: 0 } }, calc, { numbers: n })
  assert.equal(own.recovery.brokerFee, 0)
  assert.throws(() => collateralCard(landForm, calc, { numbers: CODE_POLICY }), /collateralCard.*policy ทั้งก้อน/)
  // ค่าตั้งต้นของแผงสมมติฐานตามรุ่น · recoveryInputs/recoveryEdited รับ policyRecovery
  assert.equal(recoveryDefaultsOf(n.recovery).brokerPct, 5)
  assert.equal(recoveryDefaultsOf(n.recovery).transferFeePct, 2) // ค่าโอนเป็นข้อเท็จจริงทางกฎหมาย ไม่อยู่ในนโยบาย
  assert.deepEqual(recoveryDefaultsOf(), RECOVERY_DEFAULTS)
  assert.deepEqual(recoveryDefaultsOf(null), RECOVERY_DEFAULTS)
  assert.equal(recoveryInputs({}, n.recovery).brokerPct, 5)
  assert.equal(recoveryEdited({}, n.recovery), false)
  assert.equal(recoveryEdited({ recovery: { brokerPct: 3 } }, n.recovery), true)
})

test('ชุด 2 · โมดัลแก้ประวัติ: อัตราตั้งต้นของแถว และผลคิดใหม่ตามตัวเลขนโยบายของแถว ไม่ใช่รุ่นปัจจุบัน', () => {
  const subtype = 'ที่ดินเปล่า (โฉนด)'
  const baseRate = DEFAULT_POLICY_NUMBERS.baseFsvRate[subtype]
  assert.equal(historyBaseFsvRate({ 'ประเภทย่อย': subtype, 'มูลค่าตลาดรวม': 2000000, 'FSV (80%)': 1440000 }), 0.72)
  assert.equal(historyBaseFsvRate({ 'ประเภทย่อย': subtype }), baseRate)
  assert.equal(historyBaseFsvRate({ 'ประเภทย่อย': 'ไม่มีในรายการ' }), DEFAULT_POLICY_NUMBERS.baseFsvFallback)
  assert.equal(historyBaseFsvRate({ 'ประเภทย่อย': subtype, 'มูลค่าตลาดรวม': 1000, 'FSV (80%)': 5000 }), 1) // พิมพ์ fsv เกินราคาตลาด → บีบไว้ที่ 100%
  const rowNumbers = cloneDefaultNumbers()
  rowNumbers.baseFsvRate[subtype] = 0.6
  assert.equal(historyBaseFsvRate({ 'ประเภทย่อย': subtype }, rowNumbers), 0.6)

  const next = { 'ประเภทย่อย': subtype, 'มูลค่าตลาดรวม': '2000000', 'LTV Rate (%)': '50', 'Property Score': '90', fsvRate: 0.72 }
  const market = historyRecalc(next, 'มูลค่าตลาดรวม')
  assert.deepEqual(market, { 'FSV (80%)': 1440000, 'วงเงินแนะนำ': 720000 }) // แก้ราคาตลาดไม่แตะอัตรา
  // คะแนน 90 = เสี่ยง 10 → กลุ่มแรก ตัวคูณ 1 → อัตรา = อัตราตั้งต้นของประเภทย่อย
  const top = historyRecalc(next, 'Property Score')
  assert.equal(top.fsvRate, baseRate)
  assert.equal(top['FSV (80%)'], Math.round(2000000 * baseRate))
  // คะแนน 20 = เสี่ยง 80 → กลุ่มสุดท้าย ตัวคูณ 0.78 เพดาน LTV 45 (LTV ที่กรอก 60 ถูกตัด)
  const risky = historyRecalc({ ...next, 'Property Score': '20', 'LTV Rate (%)': '60' }, 'Property Score')
  const riskyRate = clampFsvRate(Math.round(baseRate * 0.78 * 100) / 100)
  assert.equal(risky.fsvRate, riskyRate)
  assert.equal(risky['FSV (80%)'], Math.round(2000000 * riskyRate))
  assert.equal(risky['วงเงินแนะนำ'], Math.round(Math.round(2000000 * riskyRate) * 0.45))
  // คะแนนติดลบ = กลุ่มสุดท้ายเช่นกัน ไม่พัง
  assert.equal(historyRecalc({ ...next, 'Property Score': '-5' }, 'Property Score').fsvRate, riskyRate)
  // แถวที่จดรุ่นซึ่งเพดานกลุ่มสุดท้าย 30%: วงเงินต่างจากรุ่นปัจจุบัน
  const rowPolicy = cloneDefaultNumbers()
  rowPolicy.bands[4].ltvMax = 30
  const byRow = historyRecalc({ ...next, 'Property Score': '20', 'LTV Rate (%)': '60' }, 'Property Score', rowPolicy)
  assert.equal(byRow['วงเงินแนะนำ'], Math.round(Math.round(2000000 * riskyRate) * 0.3))
  // ไม่มีคะแนน → ใช้ LTV ที่กรอกตรง ๆ และอัตราเดิมของแถว
  const noScore = historyRecalc({ 'มูลค่าตลาดรวม': '1000000', 'LTV Rate (%)': '55', fsvRate: 0.7 }, 'LTV Rate (%)')
  assert.deepEqual(noScore, { 'FSV (80%)': 700000, 'วงเงินแนะนำ': 385000 })
})
