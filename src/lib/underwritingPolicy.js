import { deedPolicyFlags, deedChecks } from './deedTypes.js'
import { DEFAULT_POLICY_NUMBERS, assertPolicyNumbers } from './valuationPolicy.js'

export const POLICY_TAGS = [
  'assetx',
  'underwriting',
  'secured-lending',
  'property-valuation',
]

export const RED_FLAG_CHECKS = [
  {
    key: 'hardAccess',
    label: 'เข้าถึงยาก / ซอยตัน',
    severity: 'medium',
    condition: 'ต้องตรวจสิทธิทางเข้า ถนนสาธารณะ และความสามารถขายทอดตลาด',
  },
  {
    key: 'irregularShape',
    label: 'รูปแปลงผิดปกติ',
    severity: 'medium',
    condition: 'ต้องดูแผนที่ระวาง รูปแปลง และ utility ของที่ดินจริง',
  },
  {
    key: 'encumbrance',
    label: 'มีภาระผูกพัน',
    severity: 'high',
    condition: 'ต้องเคลียร์ภาระเดิมและตรวจยอดไถ่ถอนก่อนอนุมัติ',
  },
  {
    key: 'dispute',
    label: 'มีข้อพิพาท / ครอบครอง',
    severity: 'critical',
    condition: 'หยุดอนุมัติจนกว่าจะตรวจข้อพิพาทและสิทธิครอบครองครบถ้วน',
  },
  {
    key: 'noUtilities',
    label: 'ไม่มีสาธารณูปโภค',
    severity: 'medium',
    condition: 'ลด liquidity และต้องสำรวจค่าใช้จ่ายพัฒนาเพิ่ม',
  },
  {
    key: 'nuisance',
    label: 'ติดสิ่งรบกวน',
    severity: 'medium',
    condition: 'ต้องสำรวจผลกระทบด้านราคาและเวลาขายออก',
  },
]

export const SALE_WITH_REDEMPTION_CHECKLIST = [
  'ยืนยันวันครบกำหนดไถ่ถอนและทำ reminder ล่วงหน้า 90/60/30/7/3 วัน',
  'ตรวจว่าการขยายกำหนดไถ่ถอนมีหลักฐานและจดทะเบียนถูกต้อง',
  'ตรวจว่าดอกเบี้ย/ผลตอบแทนรวมไม่เกินกรอบ 15% ต่อปี',
  'ตรวจถ้อยคำสัญญาไม่ให้ถูกตีความเป็นนิติกรรมอำพรางหรือกู้ยืมแฝง',
]

export const MORTGAGE_CHECKLIST = [
  'ตรวจยอดภาระจำนองเดิมและลำดับบุริมสิทธิ',
  'เตรียมกรอบบอกกล่าว/ติดตามก่อนบังคับจำนองอย่างน้อย 60 วันตาม workflow ภายใน',
  'ตรวจเจ้าของกรรมสิทธิ์ ผู้ให้ความยินยอม และเอกสารแนบท้ายสัญญา',
]

// ชื่อผลพิจารณาเป็นรหัสอังกฤษเดิม (บันทึกใน memo/ส่งให้ AI/ใช้ในเทสต์) · หน้าจอแสดงคำไทยคู่กัน
export const DECISION_LABEL_TH = {
  'Decline / เอกสารทำธุรกรรมนี้ไม่ได้': 'ปฏิเสธ · เอกสารทำธุรกรรมนี้ไม่ได้',
  'Hold / Legal DD': 'พักไว้ · ตรวจกฎหมายก่อน',
  'ข้อมูลไม่พอ': 'ข้อมูลไม่พอ · ยังตัดสินวงเงินไม่ได้',
  'Reduce Exposure': 'ลดวงเงิน',
  'Decline / Committee Review': 'ปฏิเสธ หรือเข้าคณะพิจารณา',
  'Conditional Approve': 'อนุมัติแบบมีเงื่อนไข',
  'Proceed with Conditions': 'ผ่าน พร้อมเงื่อนไขมาตรฐาน',
}

// สีผลพิจารณาใช้ตัวแปรธีม (โหมดสว่างเข้มขึ้นให้อ่านได้ · โหมดมืดค่าเดิม)
function severityRank(severity) {
  return { low: 1, medium: 2, high: 3, critical: 4 }[severity] || 1
}

// ลำดับ: เอกสารทำธุรกรรมไม่ได้ → ธงวิกฤต → ข้อมูลไม่พอ → เงินรับคืนสุทธิต่ำกว่าวงเงินที่ขอ → (ยังไม่ระบุวงเงิน) เงินรับคืนสุทธิต่ำกว่าวงเงินแนะนำ
// → ขอเกินวงเงินแนะนำ → ความเสี่ยงรวม · "ข้อมูลไม่พอ" อยู่หลังธงวิกฤตเพื่อไม่บังข้อพิพาท/เอกสารบนป้ายหลัก แต่อยู่ก่อนทุกอย่างที่ต้องใช้ตัวเลขเงิน
function pickDecision({ blockers = [], criticalCount, highCount, riskScore, requestedLoan, recommendedLoan, missingFields, insufficient = false, recoveryBelow = null, recoveryShort = null }) {
  if (blockers.length > 0) return { status: 'Decline / เอกสารทำธุรกรรมนี้ไม่ได้', color: 'var(--ax-danger-text)', reason: `${blockers.map((flag) => flag.label).join(' · ')} — ไม่ต้องประเมินวงเงินต่อ จนกว่าจะเปลี่ยนเป็นเอกสารที่จดทะเบียนได้` }
  if (criticalCount > 0) return { status: 'Hold / Legal DD', color: 'var(--ax-danger-text)', reason: 'พบ red flag ระดับ critical ต้องหยุดเพื่อ DD ก่อน' }
  if (insufficient) return { status: 'ข้อมูลไม่พอ', color: 'var(--ax-c-f59e0b)', reason: `ตัวเลขเงินยังคิดไม่ได้ ยังขาด: ${insufficient.join(' · ')}` }
  if (recoveryBelow) {
    return { status: 'Reduce Exposure', color: 'var(--ax-c-f97316)', reason: `ถ้าต้องขายทรัพย์ที่หลุด เงินรับคืนสุทธิ ≈ ${recoveryBelow.netRecovery.toLocaleString('th-TH')} บาท ต่ำกว่าวงเงินที่ขอ ${recoveryBelow.requestedLoan.toLocaleString('th-TH')} บาท` }
  }
  // ยังไม่ระบุวงเงินที่ขอ แต่เงินรับคืนสุทธิต่ำกว่าวงเงินแนะนำตาม LTV: วงเงินแนะนำถูกจำกัดแล้ว ป้ายต้องไม่เขียว (เดิมผ่านทั้งที่วงเงินสูงสุด ฿0)
  if (recoveryShort && !(requestedLoan > 0)) {
    return { status: 'Reduce Exposure', color: 'var(--ax-c-f97316)', reason: `วงเงินแนะนำตาม LTV ${recoveryShort.recommendedLoan.toLocaleString('th-TH')} บาท ถูกจำกัดเหลือ ${recoveryShort.netRecovery.toLocaleString('th-TH')} บาท เพราะถ้าต้องขายทรัพย์ที่หลุด เงินรับคืนสุทธิ ≈ เท่านั้น · ยังไม่ระบุวงเงินที่ขอ` }
  }
  if (requestedLoan > 0 && recommendedLoan > 0 && requestedLoan > recommendedLoan) {
    return { status: 'Reduce Exposure', color: 'var(--ax-c-f97316)', reason: 'วงเงินที่ขอสูงกว่าวงเงินแนะนำจาก FSV/LTV' }
  }
  if (riskScore >= 70 || highCount > 1) return { status: 'Decline / Committee Review', color: 'var(--ax-danger-text)', reason: 'ความเสี่ยงสูงมาก ต้องเข้าคณะพิจารณาหรือปฏิเสธ' }
  if (riskScore >= 50 || highCount > 0 || missingFields.length >= 3) return { status: 'Conditional Approve', color: 'var(--ax-c-f59e0b)', reason: 'อนุมัติได้เฉพาะเมื่อปิดเงื่อนไขสำคัญครบ' }
  return { status: 'Proceed with Conditions', color: 'var(--ax-c-10b981)', reason: 'ความเสี่ยงอยู่ในกรอบ แต่ยังต้องตรวจเอกสารมาตรฐาน' }
}

// options.card = ผลของ collateralCard(form, calc) จาก collateralSummary.js (ชุด 1 · 4 ธ.ค. 2569)
//   ไม่ส่ง = พฤติกรรมเดิมทั้งหมด (ผู้เรียกเก่าและเทสต์เดิมไม่เปลี่ยน) · ส่งแล้วได้: สถานะ "ข้อมูลไม่พอ" · ธงเงินรับคืนสุทธิต่ำกว่าวงเงินที่ขอ/วงเงินแนะนำ
//   (ไม่นับใน highCount เพื่อไม่เปลี่ยนผลของรายการเก่า แต่เป็นเหตุให้ลดวงเงินโดยตรง) · วงเงินสูงสุดไม่เกินเงินรับคืนสุทธิ และวงเงินแนะนำ/ปลอดภัยไม่เกินวงเงินสูงสุด
// options.numbers = ชุดตัวเลขนโยบายรุ่นที่ใช้ (policy.numbers จาก valuationPolicy.js · ชุด 2): สัดส่วนของกรอบวงเงินปลอดภัย/สูงสุด · ไม่ส่ง = ค่าในโค้ด
export function buildUnderwritingPolicy(form = {}, calc = {}, nearbyPricePoints = [], options = {}) {
  const card = options && options.card && typeof options.card === 'object' ? options.card : null
  // options.numbers = ชุดตัวเลขนโยบาย (policy.numbers ไม่ใช่ policy ทั้งก้อน — ส่งผิดรูปต้องพัง ไม่ใช่หลุดไปใช้ค่าโค้ดเงียบ ๆ)
  const numbers = options && options.numbers !== undefined ? assertPolicyNumbers(options.numbers, 'buildUnderwritingPolicy') : DEFAULT_POLICY_NUMBERS
  const insufficient = card && card.status === 'insufficient' ? (Array.isArray(card.missing) && card.missing.length ? card.missing : ['ข้อมูลตั้งต้น']) : false
  const recovery = card && card.status === 'ok' && card.recovery ? card.recovery : null

  const missingFields = [
    !form.lat || !form.lng ? 'พิกัดทรัพย์' : '',
    !form.compPrice ? 'ราคา Comp/ตลาดจริง' : '',
    !form.roadWidth ? 'ความกว้างถนน' : '',
    !form.zoneColor ? 'ผังเมือง' : '',
    !form.requestedLoan ? 'วงเงินที่ลูกค้าขอ' : '',
  ].filter(Boolean)

  const activeFlags = RED_FLAG_CHECKS.filter((flag) => form.risks?.[flag.key])

  if (form.floodLevel && form.floodLevel !== 'ไม่มีประวัติน้ำท่วม') {
    activeFlags.push({
      key: 'floodLevel',
      label: form.floodLevel,
      severity: form.floodLevel.includes('รุนแรง') || form.floodLevel.includes('บ่อย') ? 'high' : 'medium',
      condition: 'ต้องตรวจประวัติน้ำท่วม แผนระบายน้ำ และ discount เพิ่มใน FSV',
    })
  }

  // ประเภทเอกสารสิทธิ์รายแปลง + ภาระ (deedTypes.js) — เอกสารที่ทำธุรกรรมนี้ไม่ได้ตามกฎหมาย (ส.ป.ก. ส.ค.1 ห้ามโอน ฯลฯ) ได้ธง blocks
  activeFlags.push(...deedPolicyFlags(form))

  const requestedLoan = Number(form.requestedLoan) || 0
  const recommendedLoan = Number(calc.recommendedLoan) || 0
  const riskScore = Number(calc.riskScore) || 0
  const blockers = activeFlags.filter((flag) => flag.blocks)
  const criticalCount = activeFlags.filter((flag) => flag.severity === 'critical').length
  const highCount = activeFlags.filter((flag) => flag.severity === 'high').length

  // ธงจากการ์ดหลักประกัน: เงินรับคืนสุทธิถ้าต้องขาย ต่ำกว่าวงเงินที่ขอ (นับหลัง highCount แล้ว จึงไม่ดันรายการไปเป็น Decline/Committee)
  const recoveryBelow = recovery && recovery.verdict === 'below' ? { netRecovery: recovery.netRecovery, requestedLoan: recovery.requestedLoan } : null
  if (recoveryBelow) {
    activeFlags.push({
      key: 'recoveryBelowLoan',
      label: 'เงินรับคืนสุทธิต่ำกว่าวงเงินที่ขอ',
      severity: 'high',
      condition: `ลดวงเงินหรือเพิ่มหลักประกัน: ถ้าต้องขายทรัพย์ที่หลุด หลังหักค่าโอน ภาษี ค่าขาย จะได้คืน ≈ ${recoveryBelow.netRecovery.toLocaleString('th-TH')} บาท ไม่พอวงเงิน ${recoveryBelow.requestedLoan.toLocaleString('th-TH')} บาท`,
    })
  }

  // เงินรับคืนสุทธิต่ำกว่าวงเงินแนะนำตาม LTV (แต่ไม่ต่ำกว่าวงเงินที่ขอ): วงเงินแนะนำ/สูงสุดถูกจำกัดเหลือเงินรับคืนสุทธิ
  // ยังไม่ระบุวงเงิน = เป็นเหตุให้ลดวงเงินโดยตรง (ธง high) · ระบุแล้วและอยู่ในเงินรับคืนสุทธิ = แค่บอกในเงื่อนไข (ธง medium) ไม่นับใน highCount ทั้งสองกรณี
  const netRecovery = recovery ? Math.round(Number(recovery.netRecovery) || 0) : null
  const recoveryShort = recovery && !recoveryBelow && recommendedLoan > 0 && netRecovery < Math.round(recommendedLoan)
    ? { netRecovery, recommendedLoan: Math.round(recommendedLoan) }
    : null
  if (recoveryShort) {
    activeFlags.push({
      key: 'recoveryBelowRecommended',
      label: 'เงินรับคืนสุทธิต่ำกว่าวงเงินแนะนำตาม LTV',
      severity: requestedLoan > 0 ? 'medium' : 'high',
      condition: `วงเงินแนะนำตาม LTV ${recoveryShort.recommendedLoan.toLocaleString('th-TH')} บาท ถูกจำกัดเหลือ ${recoveryShort.netRecovery.toLocaleString('th-TH')} บาท: ถ้าต้องขายทรัพย์ที่หลุด หลังหักค่าโอน ภาษี ค่าขาย จะได้คืนเท่านั้น`,
    })
  }

  const decision = pickDecision({ blockers, criticalCount, highCount, riskScore, requestedLoan, recommendedLoan, missingFields, insufficient, recoveryBelow, recoveryShort })

  // กรอบวงเงิน: สัดส่วนมาจากตัวเลขนโยบาย (ค่าในโค้ด 0.35 · 0.8 · 0.65 · LTV ตั้งต้น 50)
  const safeExposure = Math.round(Math.min(
    Number(calc.fsv || 0) * numbers.safeFsvShare,
    recommendedLoan > 0 ? recommendedLoan * numbers.safeRecommendedShare : Number(calc.fsv || 0) * numbers.safeFsvShare
  ))
  let maximumExposure = Math.round(Math.min(
    Number(calc.fsv || 0) * ((calc.riskBand?.ltvMax || 50) / 100),
    Number(calc.marketValue || 0) * numbers.maxMarketShare
  ))
  // วงเงินสูงสุดต้องไม่เกินเงินที่จะกลับมาถ้าต้องขายจริง และวงเงินแนะนำ/ปลอดภัยต้องไม่สูงกว่าวงเงินสูงสุด (สามช่องเรียงจากน้อยไปมากเสมอ)
  if (recovery) maximumExposure = Math.min(maximumExposure, netRecovery)
  const recommendedBand = Math.min(Math.round(recommendedLoan), maximumExposure)
  const safeBand = Math.min(safeExposure, recommendedBand)

  const baseConditions = [
    'ตรวจโฉนด/สารบัญจดทะเบียน ณ สำนักงานที่ดินก่อนวันโอน',
    'ตรวจบุคคลผู้มีกรรมสิทธิ์ คู่สมรส ผู้ยินยอม และผู้ครอบครองจริง',
    'ตรวจราคาตลาดอย่างน้อย 2-3 แหล่ง และบันทึก source URL/วันที่ค้น',
    'ถ่ายภาพทรัพย์ ทางเข้า ถนนหน้าแปลง และสภาพแวดล้อมก่อนเสนออนุมัติ',
  ]

  const contractChecklist = form.assessmentType === 'จำนอง'
    ? MORTGAGE_CHECKLIST
    : SALE_WITH_REDEMPTION_CHECKLIST

  // เงื่อนไขเฉพาะรายการ (ข้อมูลไม่พอ · ธงเสี่ยง · เอกสารสิทธิ์ · ข้อมูลที่ขาด) มาก่อนข้อมาตรฐานที่เหมือนกันทุกรายการ
  // หน้าจอแสดงเฉพาะ 4–8 ข้อแรก: เดิมข้อมาตรฐาน 4 + รายการตรวจขายฝาก 4 กินที่หมด เงื่อนไขจากธงของรายการนั้นจึงไม่เคยขึ้นหน้าจอ (ตรวจหน้าจอ 4 ธ.ค. 2569)
  const conditions = [
    ...(insufficient ? insufficient.map((m) => `เติมข้อมูลตั้งต้นก่อนอ่านตัวเลขเงิน: ${m}`) : []),
    ...activeFlags.map((flag) => flag.condition),
    ...deedChecks(form),
    ...missingFields.map((field) => `เติมข้อมูลที่ยังขาด: ${field}`),
    ...baseConditions,
    ...contractChecklist,
  ]

  const sortedFlags = [...activeFlags].sort((a, b) => severityRank(b.severity) - severityRank(a.severity))

  return {
    decision,
    decisionLabelTh: DECISION_LABEL_TH[decision.status] || decision.status,
    missingFields,
    activeFlags: sortedFlags,
    conditions: [...new Set(conditions)],
    // ข้อมูลไม่พอ = ไม่มีตัวเลขวงเงินให้แสดง (null ไม่ใช่ 0 — 0 อ่านเป็นวงเงินจริงได้)
    exposureBands: insufficient
      ? { safe: null, recommended: null, maximum: null }
      : { safe: safeBand, recommended: recommendedBand, maximum: maximumExposure },
    dataStatus: { ok: !insufficient, missing: insufficient || [] },
    // capsRecommended = เงินรับคืนสุทธิต่ำกว่าวงเงินแนะนำตาม LTV (หน้าจอใช้บอกว่า "วงเงินแนะนำ" ที่โชว์ถูกจำกัดแล้ว)
    recovery: recovery ? { netRecovery: recovery.netRecovery, requestedLoan: recovery.requestedLoan, verdict: recovery.verdict, loanPctOfNet: recovery.loanPctOfNet, capsRecommended: Boolean(recoveryShort || recoveryBelow) && netRecovery < Math.round(recommendedLoan) } : null,
    marketContext: {
      nearbyPricePointCount: nearbyPricePoints.length,
      compSource: form.compSource || '',
      hasManualComp: Boolean(form.compPrice),
      needsResearchRefresh: !form.compPrice || nearbyPricePoints.length === 0,
    },
    educationNotes: [
      'ขายฝากโอนกรรมสิทธิ์ทันทีและต้องไถ่ถอนในกำหนด ส่วนจำนองยังไม่โอนกรรมสิทธิ์แต่ต้องบังคับตามกระบวนการ',
      'ข้อความสื่อสารลูกค้าควรเป็นข้อมูลทั่วไป ไม่ใช่คำแนะนำกฎหมายเฉพาะราย',
    ],
    tags: POLICY_TAGS,
  }
}
