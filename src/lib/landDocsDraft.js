// ตัวช่วยของหน้า /land-docs (ตรรกะล้วน ไม่แตะ DOM · ทดสอบใน landDocsDraft.test.mjs)
// - setIn: แก้ค่าในแฟ้มตามเส้นทางโดยไม่แก้ของเดิม
// - ร่างในเครื่อง (localStorage): กันข้อมูลที่กรอกหายเมื่อเน็ตหลุดหรือปิดหน้า — ลบเมื่อบันทึกขึ้นระบบสำเร็จ
//   ร่างจำ version ของแฟ้มตอนเริ่มแก้: ถ้าระบบมีรุ่นใหม่กว่า (บันทึกจากที่อื่น) ต้องให้เจ้าของเลือก ไม่ทับกันเอง
// - แฟ้มใหม่เติมคนของสำนักงานจากแฟ้มล่าสุด (ผู้รับมอบอำนาจ "เขียนที่" พยาน) ไม่เติมคู่สัญญา โฉนด หรือเงิน
//   ชุดจำนองที่ผู้ให้กู้เป็นบริษัท: เติมข้อมูลบริษัทจากแฟ้มจำนองล่าสุดที่ใช้บริษัทด้วย (บริษัทเดิมทุกครั้ง)
// - ทุกตัวแยกประเภทดีลด้วย normalizeLandDocCase (แฟ้มเก่าที่ไม่มี kind = ขายฝาก)
import { emptyPerson } from './landDocs.js'
import { emptyLandDocCase, normalizeLandDocCase } from './landDocsKind.js'
import { cleanText, idDigits, personName } from './thaiDocText.js'

export const DRAFT_PREFIX = 'assetx-land-docs-draft:'

export function setIn(target, path, value) {
  if (!path.length) return value
  const [head, ...rest] = path
  const base = Array.isArray(target) ? [...target] : { ...(target && typeof target === 'object' ? target : {}) }
  base[head] = setIn(base[head], rest, value)
  return base
}

export function bangkokTodayIso(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

// JSON ที่เรียงคีย์เสมอ: ฐานข้อมูล (jsonb) สลับลำดับคีย์ได้ ถ้าไม่เรียง แฟ้มที่เพิ่งโหลดจะดูเหมือนถูกแก้
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

// รูปของแฟ้มไว้เทียบว่ามีการแก้ที่ยังไม่ได้บันทึกหรือไม่ (ทำความสะอาดแบบเดียวกับเซิร์ฟเวอร์ก่อนเทียบ)
export const caseSnapshot = (data) => stableStringify(normalizeLandDocCase(data))

export const draftKey = (caseId) => `${DRAFT_PREFIX}${caseId || 'new'}`

export function readDraft(storage, caseId) {
  try {
    const raw = storage?.getItem(draftKey(caseId))
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') return null
    return {
      data: normalizeLandDocCase(parsed.data),
      baseVersion: Number.isInteger(parsed.baseVersion) ? parsed.baseVersion : null,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
    }
  } catch {
    return null
  }
}

// คืน false เมื่อเขียนไม่ได้ (ที่เก็บเต็ม/โหมดส่วนตัว): หน้ายังใช้ได้ แต่ไม่มีร่างสำรองในเครื่อง
export function writeDraft(storage, caseId, { data, baseVersion = null }, now = new Date()) {
  try {
    if (!storage) return false
    storage.setItem(draftKey(caseId), JSON.stringify({ data: normalizeLandDocCase(data), baseVersion, savedAt: now.toISOString() }))
    return true
  } catch {
    return false
  }
}

export function clearDraft(storage, caseId) {
  try { storage?.removeItem(draftKey(caseId)) } catch { /* ที่เก็บถูกบล็อก: ไม่มีร่างให้ลบ */ }
}

// ร่างในเครื่องเทียบกับแฟ้มในระบบ:
//   none = ไม่มีร่าง · same = ร่างตรงกับที่บันทึกแล้ว (ลบร่างได้) · resume = ต่อจากร่างได้เลย (ระบบยังเป็นรุ่นที่ร่างเริ่มแก้)
//   stale = มีการบันทึกจากที่อื่นหลังร่างเริ่ม — เจ้าของต้องเลือกเองว่าจะใช้ร่างแทนหรือทิ้ง
export function draftDecision(draft, row) {
  if (!draft) return 'none'
  if (row && caseSnapshot(draft.data) === caseSnapshot(row.data)) return 'same'
  if (row && draft.baseVersion !== null && draft.baseVersion === row.version) return 'resume'
  return 'stale'
}

// lastData = แฟ้มล่าสุด (ประเภทไหนก็ได้ · คนของสำนักงานใช้ร่วมกัน) · companyData = แฟ้มจำนองล่าสุดที่ผู้ให้กู้เป็นบริษัท (ไม่มีก็ได้)
export function prefillFromLast(lastData, { kind = 'khaifak', companyData = null } = {}) {
  const fresh = emptyLandDocCase(kind)
  if (!lastData && !companyData) return { data: fresh, filled: [] }
  const filled = []
  if (kind === 'mortgage' && companyData) {
    const source = normalizeLandDocCase(companyData)
    if (source.kind === 'mortgage' && source.lender.type === 'company' && source.lender.company.name) {
      fresh.lender = { ...fresh.lender, type: 'company', company: source.lender.company }
      filled.push('ผู้ให้กู้ (บริษัท)')
    }
  }
  if (!lastData) return { data: fresh, filled }
  const last = normalizeLandDocCase(lastData)
  fresh.poa.enabled = last.poa.enabled
  if (personName(last.poa.attorney)) {
    fresh.poa.attorney = last.poa.attorney
    fresh.poa.attorneyPersonId = last.poa.attorneyPersonId
    filled.push('ผู้รับมอบอำนาจ')
  }
  if (last.poa.writtenAt) {
    fresh.poa.writtenAt = last.poa.writtenAt
    filled.push('"เขียนที่" ของ ท.ด.21')
  }
  if (last.poa.witnesses.some(Boolean)) {
    fresh.poa.witnesses = [...last.poa.witnesses]
    filled.push('พยานใน ท.ด.21')
  }
  if (last.witnesses.some(Boolean)) {
    fresh.witnesses = [...last.witnesses]
    filled.push('พยานในสัญญา')
  }
  return { data: fresh, filled }
}

// เลขบัตรในรายการและตัวเลือก: แสดงแค่ 4 หลักท้าย
export function maskId(value) {
  const digits = idDigits(value)
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : ''
}

// ข้อความจากด่านตรวจ (validateKhaifak) แยกตามหมวดของหน้ากรอก
export function messagesBySection(gate) {
  const out = {}
  if (!gate) return out
  for (const [level, list] of [['error', gate.errors], ['warning', gate.warnings], ['note', gate.notes]]) {
    for (const item of list || []) (out[item.section] ||= []).push({ level, message: item.message })
  }
  return out
}

// ชื่อพยานในแฟ้มเป็นข้อความเดียว → ข้อมูลบุคคลของทะเบียน (ตัดคำแรกเป็นชื่อ ที่เหลือเป็นนามสกุล ชื่อเต็มเหมือนเดิม)
export function witnessPersonData(name) {
  const text = cleanText(name, 160)
  const cut = text.indexOf(' ')
  return {
    ...emptyPerson(),
    ethnicity: '',
    nationality: '',
    firstName: cut > 0 ? text.slice(0, cut) : text,
    lastName: cut > 0 ? text.slice(cut + 1) : '',
  }
}

// ทะเบียนบุคคลเรียงตามชื่อ (ใช้ทั้งตัวเลือกในฟอร์มและแท็บทะเบียน)
export function peopleOfRole(people, role) {
  return (people || []).filter((row) => row.role === role).sort((a, b) => String(a.label).localeCompare(String(b.label), 'th'))
}

// แถวจากเซิร์ฟเวอร์ → รายการด้านข้าง (ไม่เก็บข้อมูลบุคคลไว้ในรายการ)
export function caseListRow(row) {
  if (!row) return null
  const { data, ...meta } = row
  return meta
}
