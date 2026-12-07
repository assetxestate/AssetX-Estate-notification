import test from 'node:test'
import assert from 'node:assert/strict'
import { computeValuation } from './valuationOptions.js'
import { buildUnderwritingPolicy, RED_FLAG_CHECKS, DECISION_LABEL_TH } from './underwritingPolicy.js'
import { collateralCard } from './collateralSummary.js'
import { DEFAULT_POLICY_NUMBERS, CODE_POLICY, cloneDefaultNumbers } from './valuationPolicy.js'

// ที่ดินเปล่า 1 แปลง 200 ตร.ว. ราคาราชการ 10,000 บ./ตร.ว. → ราคาตลาด 2,000,000 · บังคับขาย 72% = 1,440,000 · วงเงินแนะนำ LTV 50% = 720,000
const baseForm = {
  assessmentType: 'ขายฝาก', propertyType: 'ที่ดิน', propertySubtype: 'ที่ดินเปล่า (โฉนด)',
  deeds: [{ id: 1, areaRai: 0, areaNgan: 2, areaSqw: 0, govPrice: 10000, docType: 'chanote' }],
  roadType: 'ติดถนนคสล./ลาดยาง สาธารณะ (ท้องถิ่น/อบต.)', roadWidth: '6–7 ม. (คสล./ลาดยาง)', landFrontage: '12–19 ม.', zoneColor: 'ย.4 — อยู่อาศัยหนาแน่นน้อย (เหลือง)', soilCondition: 'ถมเรียบร้อย ระดับดี / ใช้ได้เลย',
  floodLevel: 'ไม่มีประวัติน้ำท่วม', titleType: 'โฉนด (Chanote) ปลอดภาระ', risks: {}, comps: [], ltvRate: 50,
  compPrice: '12000', compSource: 'ประกาศขายใกล้เคียง', requestedLoan: '', lat: 13.7, lng: 100.5,
}
const policyOf = (form) => buildUnderwritingPolicy(form, computeValuation(form), [])

test('ทรัพย์ปกติ ข้อมูลครบ: ผ่านพร้อมเงื่อนไขมาตรฐาน และกรอบวงเงินสามระดับเรียงจากน้อยไปมาก', () => {
  const p = policyOf({ ...baseForm, requestedLoan: '600000' })
  assert.equal(p.decision.status, 'Proceed with Conditions')
  assert.equal(p.missingFields.length, 0)
  assert.ok(p.exposureBands.safe > 0)
  assert.ok(p.exposureBands.safe <= p.exposureBands.recommended)
  assert.ok(p.exposureBands.recommended <= p.exposureBands.maximum)
  assert.ok(p.conditions.some((c) => c.includes('สำนักงานที่ดิน')))
  assert.ok(p.conditions.some((c) => c.includes('15%'))) // รายการตรวจของขายฝาก
})

test('วงเงินที่ขอสูงกว่าวงเงินแนะนำ → Reduce Exposure · ธงวิกฤต (ข้อพิพาท) → Hold', () => {
  const calc = computeValuation(baseForm)
  const over = policyOf({ ...baseForm, requestedLoan: String(Math.round(calc.recommendedLoan) + 1) })
  assert.equal(over.decision.status, 'Reduce Exposure')
  const dispute = policyOf({ ...baseForm, requestedLoan: '100000', risks: { dispute: true } })
  assert.equal(dispute.decision.status, 'Hold / Legal DD')
  assert.equal(dispute.activeFlags[0].key, 'dispute') // เรียงความรุนแรงมากก่อน
  assert.equal(RED_FLAG_CHECKS.find((f) => f.key === 'dispute').severity, 'critical')
})

test('เอกสารที่ทำธุรกรรมนี้ไม่ได้ (ส.ป.ก.) → Decline มาก่อนทุกอย่าง แม้ข้อมูลอื่นครบ', () => {
  const spk = policyOf({ ...baseForm, deeds: [{ ...baseForm.deeds[0], docType: 'spk401' }], requestedLoan: '100000' })
  assert.match(spk.decision.status, /^Decline/)
  assert.ok(spk.activeFlags.some((f) => f.blocks))
})

test('ข้อมูลที่ยังขาดถูกระบุชื่อช่อง และนับเข้าเงื่อนไข', () => {
  const thin = policyOf({ ...baseForm, lat: null, lng: null, compPrice: '', roadWidth: '', zoneColor: '', requestedLoan: '' })
  assert.deepEqual(thin.missingFields, ['พิกัดทรัพย์', 'ราคา Comp/ตลาดจริง', 'ความกว้างถนน', 'ผังเมือง', 'วงเงินที่ลูกค้าขอ'])
  assert.equal(thin.decision.status, 'Conditional Approve') // ขาด ≥ 3 ช่อง
  assert.ok(thin.conditions.some((c) => c.startsWith('เติมข้อมูลที่ยังขาด: พิกัดทรัพย์')))
  // ไม่ส่งการ์ดหลักประกัน = พฤติกรรมเดิม: ไม่มีสถานะข้อมูลไม่พอ ไม่มีธงเงินรับคืน
  assert.equal(thin.dataStatus.ok, true)
  assert.equal(thin.recovery, null)
  assert.equal(typeof thin.exposureBands.recommended, 'number') // ไม่ใช่ null เพราะไม่มีการ์ดบอกว่าข้อมูลไม่พอ
})

// ชุด 1 (4 ธ.ค. 2569): ด่านนโยบายรับการ์ดหลักประกันเป็นตัวเลือกที่สี่
// ราคาเทียบ 10,000 บ./ตร.ว. ให้ตัวเลขชุดเดียวกับ collateralSummary.test.mjs: ราคาตลาด 2,000,000 · บังคับขาย 1,440,000 · วงเงินแนะนำ 720,000 · เงินรับคืนสุทธิ (นิติบุคคล) 1,270,800
const cardForm = { ...baseForm, compPrice: '10000' }
const policyWithCard = (form) => {
  const calc = computeValuation(form)
  return buildUnderwritingPolicy(form, calc, [], { card: collateralCard(form, calc) })
}

test('การ์ดหลักประกัน: ข้อมูลไม่พอ → สถานะ "ข้อมูลไม่พอ" หลังธงวิกฤต วงเงินทั้งสามเป็น null ไม่ใช่ 0 และบอกสิ่งที่ขาด', () => {
  const noArea = policyWithCard({ ...cardForm, deeds: [{ ...cardForm.deeds[0], areaNgan: 0 }], requestedLoan: '500000' })
  assert.equal(noArea.decision.status, 'ข้อมูลไม่พอ')
  assert.equal(noArea.decisionLabelTh, DECISION_LABEL_TH['ข้อมูลไม่พอ'])
  assert.match(noArea.decision.reason, /เนื้อที่ของแปลง/)
  assert.deepEqual(noArea.exposureBands, { safe: null, recommended: null, maximum: null })
  assert.deepEqual(noArea.dataStatus, { ok: false, missing: ['เนื้อที่ของแปลง'] })
  assert.equal(noArea.recovery, null)
  assert.ok(noArea.conditions[0].startsWith('เติมข้อมูลตั้งต้นก่อนอ่านตัวเลขเงิน: เนื้อที่ของแปลง'))
  // ธงวิกฤตและเอกสารต้องห้ามยังมาก่อนข้อมูลไม่พอ
  assert.equal(policyWithCard({ ...cardForm, deeds: [{ ...cardForm.deeds[0], areaNgan: 0 }], risks: { dispute: true } }).decision.status, 'Hold / Legal DD')
  assert.match(policyWithCard({ ...cardForm, deeds: [{ ...cardForm.deeds[0], areaNgan: 0, docType: 'spk401' }] }).decision.status, /^Decline/)
  // ข้อมูลไม่พอมาก่อนเรื่องวงเงิน
  assert.equal(policyWithCard({ ...cardForm, deeds: [{ ...cardForm.deeds[0], govPrice: 0 }], requestedLoan: '9000000' }).decision.status, 'ข้อมูลไม่พอ')
})

test('การ์ดหลักประกัน: เงินรับคืนสุทธิต่ำกว่าวงเงิน → Reduce Exposure พร้อมเหตุผลที่บอกตัวเลข ธงไม่ดันไป Decline · วงเงินสูงสุดไม่เกินเงินรับคืนสุทธิ', () => {
  // ราคาขายเร็ว 1,440,000 → เงินรับคืนสุทธิ ≈ 1.27 ล้าน · ขอ 1,300,000 เกินเงินรับคืนสุทธิและเกินวงเงินแนะนำ (720,000)
  const below = policyWithCard({ ...cardForm, requestedLoan: '1300000', recovery: { sellerType: 'company' } })
  assert.equal(below.decision.status, 'Reduce Exposure')
  assert.match(below.decision.reason, /เงินรับคืนสุทธิ ≈ 1,270,800 บาท ต่ำกว่าวงเงินที่ขอ 1,300,000 บาท/)
  assert.ok(below.activeFlags.some((f) => f.key === 'recoveryBelowLoan' && f.severity === 'high'))
  assert.equal(below.recovery.verdict, 'below')
  assert.equal(below.recovery.netRecovery, 1_270_800)
  assert.ok(below.exposureBands.maximum <= 1_270_800)
  // ธงอื่นระดับ high อีกหนึ่ง + ธงเงินรับคืน ต้องไม่กลายเป็น Decline / Committee (ธงเงินรับคืนไม่นับใน highCount)
  const belowWithHigh = policyWithCard({ ...cardForm, requestedLoan: '1300000', risks: { encumbrance: true }, recovery: { sellerType: 'company' } })
  assert.equal(belowWithHigh.decision.status, 'Reduce Exposure')
  // ขอเกินวงเงินแนะนำแต่เงินรับคืนสุทธิพอ → Reduce Exposure ด้วยเหตุผลเดิม (LTV) ไม่มีธงเงินรับคืน
  const overLtv = policyWithCard({ ...cardForm, requestedLoan: '1000000', recovery: { sellerType: 'company' } })
  assert.equal(overLtv.decision.status, 'Reduce Exposure')
  assert.match(overLtv.decision.reason, /วงเงินแนะนำ/)
  assert.ok(!overLtv.activeFlags.some((f) => f.key === 'recoveryBelowLoan'))
  assert.equal(overLtv.recovery.verdict, 'ok')
  // ขออยู่ในวงเงินแนะนำ → ผ่าน และวงเงินแนะนำเท่าเดิม
  const fine = policyWithCard({ ...cardForm, requestedLoan: '600000' })
  assert.equal(fine.decision.status, 'Proceed with Conditions')
  assert.equal(fine.dataStatus.ok, true)
  assert.equal(fine.exposureBands.recommended, 720_000)
  assert.ok(fine.exposureBands.maximum <= fine.recovery.netRecovery)
  // ภาระที่ต้องชำระก่อนสูงมาก → เงินรับคืน 0 → วงเงินสูงสุด 0 และวงเงินแนะนำ/ปลอดภัยต้องไม่สูงกว่า (ทีมตรวจ 4 ธ.ค. 2569: เดิมโชว์ แนะนำ ฿720,000 คู่กับ สูงสุด ฿0)
  const drowned = policyWithCard({ ...cardForm, requestedLoan: '600000', recovery: { seniorClaims: 5000000 } })
  assert.deepEqual(drowned.exposureBands, { safe: 0, recommended: 0, maximum: 0 })
  assert.equal(drowned.decision.status, 'Reduce Exposure')
  assert.equal(drowned.recovery.capsRecommended, true)
})

test('การ์ดหลักประกัน: เงินรับคืนสุทธิต่ำกว่าวงเงินแนะนำตาม LTV → สามช่องเรียงกันและถูกจำกัดเหลือเงินรับคืนสุทธิ · ยังไม่ระบุวงเงินก็ไม่ผ่านเขียว', () => {
  const ordered = (p) => p.exposureBands.safe <= p.exposureBands.recommended && p.exposureBands.recommended <= p.exposureBands.maximum
  // ค่าใช้จ่ายอื่น 900,000 (นิติบุคคล) → เงินรับคืนสุทธิ 370,800 < วงเงินแนะนำ 720,000 · ขอ 500,000 > 370,800 → ต่ำกว่าวงเงินที่ขอ
  const costly = policyWithCard({ ...cardForm, requestedLoan: '500000', recovery: { sellerType: 'company', otherCost: 900000 } })
  assert.deepEqual(costly.exposureBands, { safe: 370_800, recommended: 370_800, maximum: 370_800 })
  assert.equal(costly.decision.status, 'Reduce Exposure')
  assert.match(costly.decision.reason, /ต่ำกว่าวงเงินที่ขอ 500,000 บาท/)
  // ภาระ 700,000 → เงินรับคืนสุทธิ 574,800 (บุคคลธรรมดา) < 720,000 · ขอ 300,000 อยู่ในเงินรับคืนสุทธิ → ผ่านได้ แต่ช่องแนะนำถูกจำกัดและมีเงื่อนไขบอก
  const partial = policyWithCard({ ...cardForm, requestedLoan: '300000', recovery: { seniorClaims: 700000 } })
  assert.ok(ordered(partial))
  assert.equal(partial.exposureBands.maximum, partial.recovery.netRecovery)
  assert.equal(partial.exposureBands.recommended, partial.recovery.netRecovery)
  assert.equal(partial.decision.status, 'Proceed with Conditions')
  assert.equal(partial.recovery.capsRecommended, true)
  const flag = partial.activeFlags.find((f) => f.key === 'recoveryBelowRecommended')
  assert.equal(flag.severity, 'medium')
  assert.match(flag.condition, /วงเงินแนะนำตาม LTV 720,000 บาท ถูกจำกัดเหลือ 574,800 บาท/)
  assert.ok(partial.conditions.some((c) => c.includes('ถูกจำกัดเหลือ 574,800 บาท')))
  // ยังไม่ระบุวงเงินที่ขอ + ภาระ 5,000,000 → เดิมผ่านเขียวพร้อมวงเงินสูงสุด ฿0 · ตอนนี้ต้องเป็น ลดวงเงิน พร้อมเหตุผลตัวเลข
  const noLoan = policyWithCard({ ...cardForm, requestedLoan: '', recovery: { seniorClaims: 5000000 } })
  assert.equal(noLoan.decision.status, 'Reduce Exposure')
  assert.match(noLoan.decision.reason, /วงเงินแนะนำตาม LTV 720,000 บาท ถูกจำกัดเหลือ 0 บาท/)
  assert.deepEqual(noLoan.exposureBands, { safe: 0, recommended: 0, maximum: 0 })
  assert.equal(noLoan.activeFlags.find((f) => f.key === 'recoveryBelowRecommended').severity, 'high')
  assert.equal(noLoan.recovery.verdict, 'no-loan')
  // ยังไม่ระบุวงเงิน แต่เงินรับคืนสุทธิพอ (ค่าตั้งต้น 1,274,800 > 720,000) → ผ่านตามเดิม ไม่มีธง ไม่จำกัด
  const noLoanFine = policyWithCard({ ...cardForm, requestedLoan: '' })
  assert.equal(noLoanFine.decision.status, 'Proceed with Conditions')
  assert.ok(!noLoanFine.activeFlags.some((f) => f.key === 'recoveryBelowRecommended'))
  assert.equal(noLoanFine.exposureBands.recommended, 720_000)
  assert.equal(noLoanFine.recovery.capsRecommended, false)
  assert.ok(ordered(noLoanFine))
  // ธงใหม่ไม่ดันรายการที่มีธง high อื่นหนึ่งข้อไป Decline/Committee
  const withHigh = policyWithCard({ ...cardForm, requestedLoan: '', risks: { encumbrance: true }, recovery: { seniorClaims: 5000000 } })
  assert.equal(withHigh.decision.status, 'Reduce Exposure')
})

test('ชุด 2 · ตัวเลขนโยบาย: ไม่ส่ง = ค่าในโค้ด · ส่ง numbers ตั้งต้นได้ผลเท่ากัน · เปลี่ยนสัดส่วนกรอบวงเงินแล้ววงเงินสูงสุด/ปลอดภัยขยับ · ส่ง policy ทั้งก้อนต้องพัง', () => {
  const calc = computeValuation(baseForm)
  const base = buildUnderwritingPolicy(baseForm, calc, [])
  const same = buildUnderwritingPolicy(baseForm, calc, [], { numbers: DEFAULT_POLICY_NUMBERS })
  assert.deepEqual(same.exposureBands, base.exposureBands)
  assert.equal(same.decision.status, base.decision.status)
  const n = cloneDefaultNumbers()
  n.maxMarketShare = 0.5
  n.safeFsvShare = 0.3
  n.safeRecommendedShare = 0.7
  const tuned = buildUnderwritingPolicy(baseForm, calc, [], { numbers: n })
  assert.ok(tuned.exposureBands.maximum < base.exposureBands.maximum)
  assert.ok(tuned.exposureBands.safe < base.exposureBands.safe)
  assert.ok(Math.abs(tuned.exposureBands.maximum - calc.marketValue * 0.5) <= 1)
  assert.throws(() => buildUnderwritingPolicy(baseForm, calc, [], { numbers: CODE_POLICY }), /buildUnderwritingPolicy.*policy ทั้งก้อน/)
  assert.throws(() => buildUnderwritingPolicy(baseForm, calc, [], { numbers: null }), /buildUnderwritingPolicy/)
  // computeValuation รับ numbers เช่นกัน: เพดาน LTV ทุกกลุ่ม 40% → วงเงินแนะนำ = บังคับขาย × 40% · อัตราตั้งต้นของประเภทย่อยเปลี่ยน → บังคับขายเปลี่ยน
  const low = cloneDefaultNumbers()
  low.bands.forEach((b) => { b.ltvMax = 40 })
  low.baseFsvRate[baseForm.propertySubtype] = 0.6
  const tunedCalc = computeValuation(baseForm, low)
  assert.equal(tunedCalc.riskBand.ltvMax, 40)
  assert.ok(Math.abs(tunedCalc.recommendedLoan - tunedCalc.fsv * 0.4) <= 1)
  assert.ok(tunedCalc.fsv < calc.fsv)
  assert.ok(Math.abs(tunedCalc.fsvRate - 0.6 * calc.riskBand.fsvAdj) < 0.011)
  assert.deepEqual(computeValuation(baseForm, DEFAULT_POLICY_NUMBERS), calc)
  assert.throws(() => computeValuation(baseForm, CODE_POLICY), /computeValuation.*policy ทั้งก้อน/)
})
