// ตัวเลขนโยบายของหน้าประเมิน (ชุด 2 · 7 ธ.ค. 2569): อัตราบังคับขายตั้งต้นตามประเภทย่อย · กลุ่มความเสี่ยง (ตัวคูณและเพดาน LTV)
// · กรอบวงเงิน (ปลอดภัย/สูงสุด) · สมมติฐานค่าใช้จ่ายขายตั้งต้น — เดิมกระจายอยู่ใน valuationOptions.js / underwritingPolicy.js / collateralSummary.js
// ค่าตั้งต้นในไฟล์นี้ = ตัวเลขเดิมของโค้ดทุกตัว (ไม่มีตาราง = พฤติกรรมเดิม) · เจ้าของแก้บนจอได้ → บันทึกเป็น "รุ่น" ใหม่ในตาราง valuation_policy_versions
// (supabase_valuation_policy.sql · เพิ่มอย่างเดียว ไม่แก้ ไม่ลบ) · ทุกรายการประเมินที่บันทึกจะจดรุ่นและตัวเลขที่ใช้ไว้ใน form_snapshot.policy
// ค่าภาษี/กฎหมาย (ภาษีธุรกิจเฉพาะ อากร หัก ณ ที่จ่าย ค่าโอน) ไม่อยู่ที่นี่ — เป็นข้อเท็จจริงทางกฎหมาย อยู่ในโค้ด (collateralSummary.js)
// LTV ตั้งต้นของแถบเลื่อน (50) ก็ไม่อยู่ที่นี่: ฟอร์มตั้งค่านี้เองทุกรายการ ใส่ในตารางแล้วไม่มีผล (ผู้ตรวจทัก 7 ธ.ค. 2569) จึงคงไว้ในโค้ด
// ไฟล์นี้ไม่ import valuationOptions.js (valuationOptions import ไฟล์นี้) · ฟังก์ชันล้วน ทดสอบที่ valuationPolicy.test.mjs
//
// ที่มาของตัวเลขที่หน้าเว็บใช้ (policy.source · policy.reason) — ต้องรู้เสมอว่าตัวเลขมาจากไหน:
//   table  = รุ่น N จากตาราง (ปกติ)
//   cache  = รุ่น N ที่เคยโหลดสำเร็จ เก็บไว้ในเครื่อง ใช้แทนเมื่อโหลดใหม่ไม่ได้ (reason บอกว่าทำไมโหลดไม่ได้)
//   code   = ค่าในโค้ด · reason: noVersion (ตารางมี ยังไม่เคยประกาศรุ่น) · missingTable (ยังไม่รัน SQL) — สองกรณีนี้โค้ดคือความจริง
//            · unauthorized / offline / error / badPayload / invalidVersion — ไม่รู้ความจริง ต้องเตือนเด่นและถามก่อนบันทึก

// กลุ่มความเสี่ยง (คะแนนเสี่ยง 0–100 → 5 กลุ่ม) ชื่อและขอบคะแนนอยู่ในโค้ด · ตัวคูณอัตราบังคับขาย (fsvAdj) และเพดาน LTV (ltvMax) เป็นตัวเลขนโยบาย
export const BAND_META = [
  { maxScore: 15, label: 'ต่ำมาก' },
  { maxScore: 30, label: 'ต่ำ' },
  { maxScore: 50, label: 'กลาง' },
  { maxScore: 70, label: 'สูง' },
  { maxScore: 100, label: 'สูงมาก' },
]

export const SELLER_TYPE_VALUES = ['individual', 'company']
export const SALES_TAX_MODE_VALUES = ['auto', 'sbt', 'stamp']

const freezeDeep = (value) => {
  if (Array.isArray(value)) { value.forEach(freezeDeep); return Object.freeze(value) }
  if (value && typeof value === 'object') { Object.values(value).forEach(freezeDeep); return Object.freeze(value) }
  return value
}

export const DEFAULT_POLICY_NUMBERS = freezeDeep({
  // อัตราบังคับขายตั้งต้นต่อประเภทย่อย (สัดส่วนของราคาตลาด) — ค่าเดิมของ BASE_FSV_RATE
  baseFsvRate: {
    'บ้านเดี่ยว': 0.78, 'บ้านแฝด': 0.75, 'ทาวน์เฮ้าส์': 0.75, 'ตึกแถว': 0.73,
    'ที่ดินเปล่า (โฉนด)': 0.72, 'ที่ดินเปล่า (น.ส.3)': 0.65, 'ที่ดินเปล่า (ส.ค.1)': 0.60, 'ที่ดินเปล่า (เอกสารสิทธิ์อื่น)': 0.60,
    'ที่ดินพร้อมสิ่งปลูกสร้าง': 0.70, 'คอนโดมิเนียม': 0.73, 'อาคารชุด': 0.70,
    'อาคารพาณิชย์': 0.70, 'โกดัง': 0.65, 'โรงงาน': 0.60,
  },
  baseFsvFallback: 0.72, // ประเภทย่อยที่ไม่อยู่ในตาราง (ข้อมูลเก่า)
  // maxScore เก็บคู่ไว้ให้ตรวจได้ว่าแถวในตารางเรียงตรงกับ BAND_META (ไม่ใช่ผูกตามลำดับเงียบ ๆ)
  bands: [
    { maxScore: 15, fsvAdj: 1.00, ltvMax: 75 },
    { maxScore: 30, fsvAdj: 0.98, ltvMax: 70 },
    { maxScore: 50, fsvAdj: 0.95, ltvMax: 65 },
    { maxScore: 70, fsvAdj: 0.88, ltvMax: 55 },
    { maxScore: 100, fsvAdj: 0.78, ltvMax: 45 },
  ],
  // กรอบวงเงินของด่านนโยบาย (underwritingPolicy.js): ปลอดภัย = min(FSV × safeFsvShare, วงเงินแนะนำ × safeRecommendedShare) · สูงสุด = min(FSV × ltvMax, ราคาตลาด × maxMarketShare)
  safeFsvShare: 0.35,
  safeRecommendedShare: 0.8,
  maxMarketShare: 0.65,
  // สมมติฐานค่าใช้จ่ายขายตั้งต้นของเงินรับคืนสุทธิ (collateralSummary.js) — เจ้าของแก้รายรายการได้ใน form.recovery เสมอ
  recovery: { sellerType: 'individual', holdingYears: 2, salesTaxMode: 'auto', brokerPct: 3, cushionPct: 25 },
})

export const POLICY_GROUPS = [
  { key: 'fsv', label: 'อัตราบังคับขายตั้งต้นตามประเภทย่อย', note: 'สัดส่วนของราคาตลาดที่คาดว่าจะขายได้เร็ว ก่อนปรับตามกลุ่มความเสี่ยง' },
  { key: 'bands', label: 'กลุ่มความเสี่ยง: ตัวคูณอัตราบังคับขาย และเพดาน LTV', note: 'คะแนนเสี่ยงสูงขึ้น ตัวคูณและเพดานต้องไม่สูงขึ้น' },
  { key: 'exposure', label: 'กรอบวงเงินของด่านนโยบาย', note: 'วงเงินปลอดภัยและวงเงินสูงสุดในขั้นที่ 4' },
  { key: 'recovery', label: 'สมมติฐานค่าใช้จ่ายขายตั้งต้น', note: 'ค่าเริ่มต้นของแผงสมมติฐานเงินรับคืนสุทธิ (แก้รายรายการได้)' },
]

// kind: ratio = เก็บเป็นสัดส่วน 0–1 แสดงเป็น % · pct = เก็บเป็น % · int = จำนวนเต็ม · choice = เลือกจาก options
// ขอบล่างของอัตราบังคับขาย 0.40 × ตัวคูณ 0.75 = 0.30 ตรงกับพื้นของ clampFsvRate ในหน้าประวัติ (ไม่งั้นสองหน้าแสดงอัตราไม่ตรงกัน)
const ratio = (path, label, group, extra = {}) => ({ path, label, group, kind: 'ratio', min: 0.4, max: 1, ...extra })
export const POLICY_FIELDS = [
  ...Object.keys(DEFAULT_POLICY_NUMBERS.baseFsvRate).map((subtype) => ratio(`baseFsvRate.${subtype}`, subtype, 'fsv')),
  ratio('baseFsvFallback', 'ประเภทย่อยอื่นที่ไม่อยู่ในรายการ', 'fsv'),
  ...BAND_META.flatMap((band, index) => [
    ratio(`bands.${index}.fsvAdj`, `${band.label} (คะแนนเสี่ยง ≤ ${band.maxScore}) · ตัวคูณอัตราบังคับขาย`, 'bands', { min: 0.75, max: 1 }),
    { path: `bands.${index}.ltvMax`, label: `${band.label} (คะแนนเสี่ยง ≤ ${band.maxScore}) · เพดาน LTV`, group: 'bands', kind: 'pct', min: 10, max: 90 },
  ]),
  ratio('safeFsvShare', 'วงเงินปลอดภัย: สัดส่วนของราคาขายเร็ว', 'exposure', { min: 0.05, max: 1 }),
  ratio('safeRecommendedShare', 'วงเงินปลอดภัย: สัดส่วนของวงเงินแนะนำ', 'exposure', { min: 0.05, max: 1 }),
  ratio('maxMarketShare', 'วงเงินสูงสุด: สัดส่วนของราคาตลาด', 'exposure', { min: 0.1, max: 1 }),
  { path: 'recovery.sellerType', label: 'ผู้ขายเมื่อต้องขายทรัพย์ที่หลุด', group: 'recovery', kind: 'choice', options: [{ value: 'individual', label: 'บุคคลธรรมดา' }, { value: 'company', label: 'นิติบุคคล' }] },
  { path: 'recovery.holdingYears', label: 'ปีถือครองที่คาด (ปีปฏิทิน)', group: 'recovery', kind: 'int', min: 1, max: 10 },
  { path: 'recovery.salesTaxMode', label: 'ภาษีธุรกิจเฉพาะ/อากรแสตมป์', group: 'recovery', kind: 'choice', options: [{ value: 'auto', label: 'ให้ระบบเลือก' }, { value: 'sbt', label: 'ภาษีธุรกิจเฉพาะเสมอ' }, { value: 'stamp', label: 'อากรแสตมป์เสมอ' }] },
  { path: 'recovery.brokerPct', label: 'ค่านายหน้าขาย (% ของราคาขาย)', group: 'recovery', kind: 'pct', min: 0, max: 10 },
  { path: 'recovery.cushionPct', label: 'เงินเผื่อที่ต้องการ (% ของเงินรับคืนสุทธิ)', group: 'recovery', kind: 'pct', min: 0, max: 100 },
]

const KNOWN_TOP_KEYS = Object.keys(DEFAULT_POLICY_NUMBERS)
const KNOWN_BAND_KEYS = ['maxScore', 'fsvAdj', 'ltvMax']
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const own = (obj, key) => isObject(obj) && Object.prototype.hasOwnProperty.call(obj, key)
// เส้นทางของช่องคั่นด้วยจุด แต่ชื่อประเภทย่อยมีจุดอยู่ในตัว ("น.ส.3" · "ส.ค.1") จึงแยกชั้นแรกของ baseFsvRate แล้วถือส่วนที่เหลือเป็นคีย์เดียว
//   (เดิม split('.') ทำให้สองประเภทนี้ถูกมองว่า "ขาด" ทุกรุ่น และหน้าจอเขียนค่าลงคีย์ผิด)
export const policyPathKeys = (path) => {
  const dot = String(path).indexOf('.')
  if (dot === -1) return [String(path)]
  const head = path.slice(0, dot)
  const rest = path.slice(dot + 1)
  return head === 'baseFsvRate' ? [head, rest] : [head, ...rest.split('.')]
}
// อ่านตามเส้นทางที่รู้จักเท่านั้น (คีย์จาก POLICY_FIELDS) — คีย์แปลกใน JSON เช่น __proto__ จึงไม่ถูกคัดลอกไปไหน
const getPath = (obj, path) => policyPathKeys(path).reduce((o, key) => (o != null && typeof o === 'object' && own(o, key) ? o[key] : (Array.isArray(o) && /^\d+$/.test(key) ? o[Number(key)] : undefined)), obj)
const setPath = (obj, path, value) => {
  const keys = policyPathKeys(path)
  let cursor = obj
  for (const key of keys.slice(0, -1)) cursor = cursor[key]
  cursor[keys[keys.length - 1]] = value
}
// ให้หน้าจอและเทสต์อ่าน/เขียนค่าตามเส้นทางด้วยตัวเดียวกัน ไม่เขียน split('.') เองอีก
export const getPolicyValue = (obj, path) => getPath(obj, path)
export const setPolicyValue = (obj, path, value) => setPath(obj, path, value)
const toNumber = (v) => {
  if (v === '' || v == null || typeof v === 'boolean') return NaN
  // ตัดช่องว่างก่อนตัด % ไม่งั้น " 40 % " อ่านไม่ได้
  const n = Number(String(v).trim().replace(/,/g, '').replace(/%$/, '').trim())
  return Number.isFinite(n) ? n : NaN
}
const roundTo = (n, decimals) => Number(n.toFixed(decimals))
// ตำแหน่งทศนิยมที่เก็บ: สัดส่วนเก็บ 4 ตำแหน่ง (72.5% → 0.725) · % เก็บ 2 ตำแหน่ง · จำนวนเต็มปัด
const storeValue = (field, n) => (field.kind === 'int' ? Math.round(n) : field.kind === 'ratio' ? roundTo(n, 4) : roundTo(n, 2))

export const fieldByPath = (path) => POLICY_FIELDS.find((f) => f.path === path) || null

// ค่าที่แสดงบนจอ (ratio → %) · ไว้ใช้ทั้งแผงตั้งค่าและรายการที่เปลี่ยน
export function formatPolicyValue(field, value) {
  if (value == null || value === '') return '—'
  if (field.kind === 'ratio') return `${roundTo(Number(value) * 100, 2)}%`
  if (field.kind === 'pct') return `${roundTo(Number(value), 2)}%`
  if (field.kind === 'choice') return field.options.find((o) => o.value === value)?.label || String(value)
  return String(value)
}

// แปลงไป-กลับระหว่างค่าที่เก็บกับค่าที่พิมพ์ในช่อง (สัดส่วนพิมพ์เป็น % เสมอ ไม่ให้ผู้ใช้สับสนว่า 0.35 หรือ 35)
export function toDisplayValue(field, value) {
  if (value == null || value === '') return ''
  if (field.kind === 'ratio') return String(roundTo(Number(value) * 100, 2))
  return String(value)
}
export function fromDisplayValue(field, text) {
  if (field.kind === 'choice') return text
  const n = toNumber(text)
  if (!Number.isFinite(n)) return text === '' || text == null ? '' : NaN
  return field.kind === 'ratio' ? roundTo(n / 100, 4) : n
}

// ค่าตั้งต้นสำเนาใหม่ (DEFAULT ถูก freeze ไว้ แก้ตรงไม่ได้)
export const cloneDefaultNumbers = () => JSON.parse(JSON.stringify(DEFAULT_POLICY_NUMBERS))

// ทำความสะอาดชุดตัวเลข: อ่านเฉพาะช่องที่รู้จัก (เส้นทางจาก POLICY_FIELDS) แล้วคืน
//   numbers  = ชุดที่ใช้ได้ (ช่องที่เสียถูกแทนด้วยค่าตั้งต้นไว้ก่อน — แต่ผู้เรียกต้องดู problems ก่อนใช้: มี problems = ชุดนี้ใช้ไม่ได้)
//   problems = ช่องที่อ่านไม่ได้ นอกช่วง หรือเรียงผิด [{ path, label, message }] → ตอนประกาศรุ่น = 400 · ตอนอ่านรุ่นจากตาราง = ถอยไปค่าในโค้ดพร้อมเตือน
//   missing  = ช่องที่ raw ไม่มี (รุ่นเก่ากว่าโค้ด) ใช้ค่าตั้งต้นและบอกไว้ · unknown = คีย์ที่โค้ดไม่รู้จัก (ไม่ถูกคัดลอก)
export function normalizePolicyNumbers(raw = {}) {
  const numbers = cloneDefaultNumbers()
  const problems = []
  const missing = []
  const unknown = []
  const source = isObject(raw) ? raw : {}
  for (const key of Object.keys(source)) if (!KNOWN_TOP_KEYS.includes(key)) unknown.push(key)
  if (isObject(source.baseFsvRate)) for (const key of Object.keys(source.baseFsvRate)) if (!own(DEFAULT_POLICY_NUMBERS.baseFsvRate, key)) unknown.push(`baseFsvRate.${key}`)
  if (isObject(source.recovery)) for (const key of Object.keys(source.recovery)) if (!own(DEFAULT_POLICY_NUMBERS.recovery, key)) unknown.push(`recovery.${key}`)

  // กลุ่มความเสี่ยงต้องมี 5 กลุ่มเรียงตาม BAND_META (ถ้าส่ง maxScore มาด้วยต้องตรง) ไม่งั้นทั้งก้อนใช้ไม่ได้
  let bandsUsable = true
  if (own(source, 'bands')) {
    if (!Array.isArray(source.bands) || source.bands.length !== BAND_META.length) {
      bandsUsable = false
      problems.push({ path: 'bands', label: 'กลุ่มความเสี่ยง', message: `ต้องมี ${BAND_META.length} กลุ่มเรียงจากเสี่ยงน้อยไปมาก` })
    } else {
      source.bands.forEach((band, i) => {
        if (!isObject(band)) { bandsUsable = false; problems.push({ path: `bands.${i}`, label: `กลุ่ม "${BAND_META[i].label}"`, message: 'รูปแบบไม่ถูกต้อง' }); return }
        for (const key of Object.keys(band)) if (!KNOWN_BAND_KEYS.includes(key)) unknown.push(`bands.${i}.${key}`)
        if (own(band, 'maxScore') && Number(band.maxScore) !== BAND_META[i].maxScore) {
          bandsUsable = false
          problems.push({ path: `bands.${i}.maxScore`, label: `กลุ่ม "${BAND_META[i].label}"`, message: `ขอบคะแนน ${String(band.maxScore).slice(0, 10)} ไม่ตรงกับโค้ด (${BAND_META[i].maxScore}) — ลำดับกลุ่มไม่ตรงกัน` })
        }
      })
    }
  }

  for (const field of POLICY_FIELDS) {
    if (field.path.startsWith('bands.') && !bandsUsable) continue
    const given = getPath(source, field.path)
    if (given === undefined) { missing.push(field.path); continue }
    const fallback = getPath(DEFAULT_POLICY_NUMBERS, field.path)
    if (field.kind === 'choice') {
      if (field.options.some((o) => o.value === given)) setPath(numbers, field.path, given)
      else problems.push({ path: field.path, label: field.label, message: `ค่า "${String(given).slice(0, 40)}" ไม่ใช่ตัวเลือกที่มี (ค่าตั้งต้น ${formatPolicyValue(field, fallback)})` })
      continue
    }
    const n = toNumber(given)
    if (!Number.isFinite(n)) {
      problems.push({ path: field.path, label: field.label, message: `อ่านเป็นตัวเลขไม่ได้ (ค่าตั้งต้น ${formatPolicyValue(field, fallback)})` })
      continue
    }
    if (n < field.min || n > field.max) {
      problems.push({ path: field.path, label: field.label, message: `${formatPolicyValue(field, n)} อยู่นอกช่วง ${formatPolicyValue(field, field.min)}–${formatPolicyValue(field, field.max)}` })
      continue
    }
    setPath(numbers, field.path, storeValue(field, n))
  }
  // กลุ่มความเสี่ยงสูงขึ้น ตัวคูณและเพดานต้องไม่สูงขึ้น (ไม่งั้นทรัพย์เสี่ยงกว่าได้วงเงินมากกว่า)
  if (bandsUsable) {
    for (let i = 1; i < numbers.bands.length; i += 1) {
      for (const key of ['fsvAdj', 'ltvMax']) {
        if (numbers.bands[i][key] > numbers.bands[i - 1][key]) {
          const field = fieldByPath(`bands.${i}.${key}`)
          problems.push({ path: field.path, label: field.label, message: `สูงกว่ากลุ่ม "${BAND_META[i - 1].label}" ซึ่งเสี่ยงน้อยกว่า — ปรับให้ไม่เกิน ${formatPolicyValue(field, numbers.bands[i - 1][key])}` })
        }
      }
    }
  }
  return { numbers, problems, missing, unknown }
}

// ชุดตัวเลขอยู่ในรูปที่ตัวคำนวณใช้ได้ไหม (กันส่ง policy ทั้งก้อนหรือของผิดรูปเข้า computeValuation แล้วหลุดไปใช้ค่าโค้ดเงียบ ๆ)
export function isPolicyNumbers(x) {
  if (!isObject(x) || !isObject(x.baseFsvRate) || !isObject(x.recovery) || !Array.isArray(x.bands) || x.bands.length !== BAND_META.length) return false
  if (!x.bands.every((b) => isObject(b) && Number.isFinite(b.fsvAdj) && Number.isFinite(b.ltvMax))) return false
  return ['baseFsvFallback', 'safeFsvShare', 'safeRecommendedShare', 'maxMarketShare'].every((k) => Number.isFinite(x[k]))
}
export function assertPolicyNumbers(x, where = 'ตัวคำนวณ') {
  if (!isPolicyNumbers(x)) throw new Error(`${where}: ต้องส่งชุดตัวเลขนโยบาย (policy.numbers) ไม่ใช่ ${isObject(x) && 'numbers' in x ? 'policy ทั้งก้อน' : typeof x}`)
  return x
}

// ช่องที่ต่างกันระหว่างสองชุด (ไว้แสดงก่อนบันทึกรุ่นใหม่ และเทียบรุ่นที่รายการเก่าใช้กับรุ่นปัจจุบัน)
export function policyDiff(a = DEFAULT_POLICY_NUMBERS, b = DEFAULT_POLICY_NUMBERS) {
  const diffs = []
  for (const field of POLICY_FIELDS) {
    const from = getPath(a, field.path)
    const to = getPath(b, field.path)
    if (from !== to) diffs.push({ path: field.path, label: field.label, group: field.group, from, to, fromText: formatPolicyValue(field, from), toText: formatPolicyValue(field, to) })
  }
  return diffs
}

// เทียบบนผลที่ทำความสะอาดแล้วทั้งสองฝั่ง (ลำดับคีย์คงที่จากค่าตั้งต้น) — เทียบ raw กับ jsonb ที่ฐานข้อมูลจัดลำดับใหม่ไม่ได้
export const samePolicyNumbers = (a, b) => JSON.stringify(normalizePolicyNumbers(a).numbers) === JSON.stringify(normalizePolicyNumbers(b).numbers)

export const POLICY_REASON_TEXT = {
  noVersion: 'ยังไม่เคยประกาศรุ่น',
  missingTable: 'ยังไม่ได้รัน supabase_valuation_policy.sql',
  unauthorized: 'เซิร์ฟเวอร์ไม่รับ session นี้',
  offline: 'ติดต่อเซิร์ฟเวอร์ไม่ได้',
  error: 'โหลดไม่สำเร็จ',
  badPayload: 'เซิร์ฟเวอร์ตอบรูปแบบที่ไม่รู้จัก',
  invalidVersion: 'รุ่นในตารางมีตัวเลขที่ใช้ไม่ได้',
}
// เหตุที่โค้ดคือความจริง (ไม่ต้องเตือนเด่น) vs เหตุที่ไม่รู้ความจริง (ต้องเตือนเด่นและถามก่อนบันทึก)
export const BENIGN_REASONS = ['', 'noVersion', 'missingTable']

// นโยบายที่ใช้เมื่อยังไม่มีตาราง/โหลดไม่ได้: ค่าในโค้ด รุ่น 0
export const CODE_POLICY = Object.freeze({ version: 0, source: 'code', reason: '', numbers: DEFAULT_POLICY_NUMBERS, note: '', editedBy: '', createdAt: '', problems: [], missing: [], unknown: [] })

// แถวจากตาราง valuation_policy_versions → นโยบาย (ตัวเลขผ่านการทำความสะอาด · problems ไม่ว่าง = รุ่นนี้ใช้ไม่ได้ ผู้เรียกต้องถอยไปค่าในโค้ดพร้อมบอก)
export function policyFromRow(row, source = 'table') {
  if (!isObject(row)) return CODE_POLICY
  const version = Number(row.version)
  const { numbers, problems, missing, unknown } = normalizePolicyNumbers(row.numbers)
  if (!(Number.isInteger(version) && version > 0)) problems.push({ path: 'version', label: 'เลขรุ่น', message: 'ไม่ใช่จำนวนเต็มบวก' })
  return {
    version: Number.isInteger(version) && version > 0 ? version : 0,
    source,
    reason: '',
    numbers,
    note: String(row.note || ''),
    editedBy: String(row.edited_by || row.editedBy || ''),
    createdAt: String(row.created_at || row.createdAt || ''),
    problems,
    missing,
    unknown,
  }
}

// ตัดสินว่าหน้าเว็บจะใช้ตัวเลขชุดไหน จากผลการโหลด + รุ่นที่เคยโหลดสำเร็จในเครื่อง (ฟังก์ชันล้วน ไว้เทสต์ทุกทาง)
//   status: 'ok' (payload = ผล GET) · 'missingTable' · 'unauthorized' · 'offline' · 'error'
//   cached: { row, at } ที่ valuationPolicyApi เก็บไว้ หรือ null
//   ตารางคือความจริง (มีรุ่น · ยังไม่มีรุ่น · ยังไม่มีตาราง) → ใช้ตามนั้น · ไม่รู้ความจริง (401 · ออฟไลน์ · 5xx · รูปแบบแปลก · รุ่นในตารางเสีย)
//   → รุ่นที่เคยโหลดสำเร็จในเครื่องถ้ายังใช้ได้ (source 'cache' เตือน) ไม่มีก็ค่าในโค้ดพร้อม reason ที่ทำให้หน้าเว็บ blocked
//   รุ่นเสีย: badVersion/badProblems บอกว่ารุ่นไหนเสียตรงไหน ให้แผงประกาศรุ่นแก้ต่อจากรุ่นนั้นได้ (ไม่งั้นทุกเครื่องค้าง blocked จนกว่าจะแก้ในฐานข้อมูลเอง)
export function resolvePolicyLoad({ status, payload = null, cached = null } = {}) {
  const code = (reason, extra = {}) => ({ ...CODE_POLICY, reason, ...extra })
  let reason = 'error'
  let extra = {}
  if (status === 'ok') {
    if (!isObject(payload) || !('active' in payload)) reason = 'badPayload'
    else if (payload.active === null || payload.active === undefined) return code('noVersion')
    else {
      const policy = policyFromRow(payload.active, 'table')
      if (!policy.problems.length) return policy
      reason = 'invalidVersion'
      extra = { badVersion: policy.version, badProblems: policy.problems, unknown: policy.unknown }
    }
  } else if (status === 'missingTable') return code('missingTable')
  else reason = ['unauthorized', 'offline', 'error'].includes(status) ? status : 'error'
  if (isObject(cached) && isObject(cached.row)) {
    const fromCache = policyFromRow(cached.row, 'cache')
    if (!fromCache.problems.length) return { ...fromCache, reason, cachedAt: String(cached.at || ''), ...extra }
  }
  return code(reason, extra)
}

// ระดับการเตือนบนหน้าจอ: ok = รุ่นจากตาราง · info = ค่าในโค้ดโดยรู้แน่ · warn = รุ่นที่เก็บไว้ · danger = ไม่รู้ความจริง ใช้ค่าในโค้ดไปก่อน
export function policyAlert(policy = CODE_POLICY) {
  if (policy.source === 'table') return 'ok'
  if (policy.source === 'cache') return 'warn'
  return BENIGN_REASONS.includes(policy.reason || '') ? 'info' : 'danger'
}

// ข้อความสั้นบอกที่มาของตัวเลข (แถบสถานะ / บรรทัดในหน้าพิมพ์)
export function policySourceText(policy = CODE_POLICY) {
  if (policy.source === 'table') return `ตัวเลขนโยบาย: รุ่น ${policy.version}${policy.createdAt ? ` (ประกาศ ${shortDate(policy.createdAt)})` : ''}`
  if (policy.source === 'cache') return `ตัวเลขนโยบาย: รุ่น ${policy.version} ที่เก็บไว้ในเครื่อง${policy.cachedAt ? ` (โหลดเมื่อ ${shortDate(policy.cachedAt)})` : ''} — ${POLICY_REASON_TEXT[policy.reason] || 'โหลดใหม่ไม่ได้'}`
  const why = POLICY_REASON_TEXT[policy.reason]
  if (policy.reason === 'invalidVersion') return `ตัวเลขนโยบาย: ค่าในโค้ด — รุ่น ${policy.badVersion || '?'} ในตารางมีตัวเลขที่ใช้ไม่ได้ (${(policy.badProblems || []).length} ช่อง)`
  return why ? `ตัวเลขนโยบาย: ค่าในโค้ด (${why})` : 'ตัวเลขนโยบาย: ค่าในโค้ด'
}

// ป้ายรุ่นของสิ่งที่จดไว้กับรายการ (form_snapshot.policy) — null = รายการก่อนชุด 2 ไม่ใช่รุ่น 0
export function policyVersionLabel(record) {
  if (!isObject(record)) return 'ไม่ทราบรุ่น (บันทึกก่อน 7 ธ.ค. 2569)'
  if (record.source === 'table') return `รุ่น ${record.version}`
  if (record.source === 'cache') return `รุ่น ${record.version} (ค่าที่เก็บไว้ในเครื่อง)`
  const why = POLICY_REASON_TEXT[record.reason]
  return why && !BENIGN_REASONS.includes(record.reason) ? `ค่าในโค้ด (${why})` : 'ค่าในโค้ด'
}

// สิ่งที่จดไว้กับรายการประเมิน (form_snapshot.policy): รุ่น ที่มา เหตุ และตัวเลขจริงที่ใช้ (อ่านย้อนได้แม้ตารางหาย)
export function policyRecord(policy = CODE_POLICY, at = '') {
  const record = { version: policy.version ?? 0, source: policy.source || 'code', numbers: JSON.parse(JSON.stringify(policy.numbers || DEFAULT_POLICY_NUMBERS)), at: at || '' }
  if (policy.reason) record.reason = policy.reason
  return record
}

// ตัวเลขที่ใช้คิดรายการเก่า: จาก snapshot ของรายการนั้นถ้ามีและใช้ได้ ไม่งั้นรุ่นปัจจุบัน (ไม่ให้แก้คะแนนแล้ววงเงินขยับตามรุ่นที่เปลี่ยน)
export function numbersForRow(row, current = CODE_POLICY) {
  const record = row?.formSnapshot?.policy
  if (isObject(record) && isPolicyNumbers(record.numbers)) {
    const { numbers, problems } = normalizePolicyNumbers(record.numbers)
    if (!problems.length) return { numbers, label: `คิดด้วย${policyVersionLabel(record)} ที่ใช้ตอนบันทึก`, fromRow: true }
  }
  return { numbers: current.numbers, label: `คิดด้วยตัวเลขนโยบายปัจจุบัน (${policyVersionLabel(policyRecord(current))}) — รายการนี้ไม่ได้จดรุ่นไว้`, fromRow: false }
}

// ตรวจคำขอประกาศรุ่นใหม่ (ฝั่งเซิร์ฟเวอร์ · ฟังก์ชันล้วน): คืน { ok: true, numbers, note, editedBy, baseVersion } หรือ { ok: false, status, error, problems? }
export const PUBLISH_BODY_MAX_CHARS = 20000
export const NOTE_MAX = 500
export const NOTE_MIN = 5
export const EDITED_BY_MAX = 80
export function validatePublishBody(body, { activeVersion = 0, activeNumbers = null } = {}) {
  if (!isObject(body)) return { ok: false, status: 400, error: 'คำขอไม่ถูกต้อง' }
  let size = 0
  try { size = JSON.stringify(body).length } catch { return { ok: false, status: 400, error: 'คำขอไม่ถูกต้อง' } }
  if (size > PUBLISH_BODY_MAX_CHARS) return { ok: false, status: 413, error: 'คำขอใหญ่เกินไป' }
  if (!isObject(body.numbers)) return { ok: false, status: 400, error: 'ไม่มีชุดตัวเลข' }
  const { numbers, problems, unknown } = normalizePolicyNumbers(body.numbers)
  if (problems.length || unknown.length) {
    return { ok: false, status: 400, error: 'ชุดตัวเลขมีช่องที่ใช้ไม่ได้ แก้ก่อนแล้วประกาศใหม่', problems: [...problems, ...unknown.map((path) => ({ path, label: path, message: 'ไม่รู้จักช่องนี้' }))] }
  }
  const note = String(body.note ?? '').trim().slice(0, NOTE_MAX)
  if (note.length < NOTE_MIN) return { ok: false, status: 400, error: `ต้องใส่หมายเหตุว่าเปลี่ยนอะไรและทำไม (อย่างน้อย ${NOTE_MIN} ตัวอักษร)` }
  const editedBy = String(body.edited_by ?? body.editedBy ?? '').trim().slice(0, EDITED_BY_MAX)
  const baseVersion = Number(body.base_version ?? body.baseVersion)
  if (!Number.isInteger(baseVersion) || baseVersion < 0) return { ok: false, status: 400, error: 'base_version ต้องเป็นเลขรุ่นที่เปิดอยู่' }
  if (baseVersion !== Number(activeVersion || 0)) return { ok: false, status: 409, error: `มีคนประกาศรุ่น ${activeVersion} ไปก่อน — โหลดใหม่แล้วตรวจอีกครั้ง`, conflict: true, current: Number(activeVersion || 0) }
  // รุ่นแรก (ยังไม่มีแถว) ประกาศได้แม้ตัวเลขเท่าค่าในโค้ด = ตรึงค่าในโค้ดเป็นรุ่น 1 ให้ทุกเครื่องอ่านจากตารางและมีประวัติ
  // รุ่นปัจจุบันที่ตัวเลขเสีย (แก้ตรงในฐานข้อมูล หรือโค้ดรุ่นใหม่บีบช่วงแคบลง) → รุ่นแก้ประกาศได้เสมอ แม้เท่าค่าในโค้ด
  //   (samePolicyNumbers ทำความสะอาดทั้งสองฝั่ง รุ่นเสียจึงดูเท่าค่าในโค้ดทั้งที่ของจริงต่าง — ไม่งั้นทุกเครื่องค้าง blocked ไม่มีทางออกจากแผง)
  if (activeVersion > 0 && activeNumbers && !normalizePolicyNumbers(activeNumbers).problems.length && samePolicyNumbers(numbers, activeNumbers)) return { ok: false, status: 409, error: 'ตัวเลขเท่ากับรุ่นปัจจุบันทุกช่อง ไม่มีอะไรให้ประกาศ', noChange: true }
  return { ok: true, numbers, note, editedBy, baseVersion }
}

// แถวประวัติที่ส่งกลับหน้าเว็บ (ไม่ส่ง numbers ทั้งก้อนทุกรุ่น · note ตัดสั้น)
export const historyEntry = (row) => ({ version: Number(row.version) || 0, note: String(row.note || '').slice(0, 200), editedBy: String(row.edited_by || ''), createdAt: String(row.created_at || '') })

function shortDate(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10)
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear() + 543}`
}
