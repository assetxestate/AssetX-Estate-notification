// แฟ้มเอกสารนิติกรรมที่ดิน — API หลังล็อกอิน (เจ้าของขอ 2 ธ.ค. 2569: เดิมเตรียมเอกสารไปสำนักงานที่ดินเองทั้งหมด กินเวลาและข้อมูลผิดบ่อย)
// ตาราง: supabase_land_docs.sql (service role เท่านั้น ไม่มี DELETE — เลิกใช้ = archived_at) · ตรรกะล้วน: src/lib/landDocs.js (ขายฝาก) · src/lib/landDocsMortgage.js (จำนอง) · หน้าเว็บ: src/LandDocsPage.jsx
// ประเภทดีลอยู่ใน data.kind และคอลัมน์ kind (ตารางรับ khaifak / mortgage อยู่แล้ว ไม่ต้องรัน SQL เพิ่ม) · แฟ้มเก่าที่ไม่มี kind = ขายฝาก
//
// GET  /api/land-docs                 → { cases, people }   แฟ้มที่ยังใช้ (ไม่มี data) + ทะเบียนบุคคล (มี data ไว้เลือกใส่แฟ้ม)
// GET  /api/land-docs?archived=1      → { cases, people }   เฉพาะที่เก็บแล้ว
// GET  /api/land-docs?id=<เลขแฟ้ม>     → { case }            แฟ้มเต็ม (รวมแฟ้มที่เก็บแล้ว)
// POST { action: "save-case", id?, version?, data, valuation_id? } → { case }    ไม่มี id = แฟ้มใหม่
// POST { action: "set-case-status", id, version, status }          → { case }
// POST { action: "archive-case", id, archived }                    → { case }    archived: false = เรียกคืน
// POST { action: "save-person", id?, version?, role, data }        → { person }
// POST { action: "archive-person", id, archived }                  → { person }
//
// version ไม่ตรง = 409 { conflict, current: { version, updated_at } } — อีกหน้าต่างบันทึกไปก่อน ห้ามเขียนทับกันเงียบ ๆ
// แฟ้มที่จดทะเบียนแล้วแก้ข้อมูลไม่ได้ (409 locked) จนกว่าจะเปลี่ยนสถานะกลับเป็น "กำลังเตรียมเอกสาร"
// ข้อมูลในแฟ้มเป็นข้อมูลส่วนบุคคล (เลขบัตร ที่อยู่ เบอร์ เลขบัญชี): ห้าม log — log ได้แค่ข้อความ error ของฐานข้อมูลที่ปิดตัวเลขยาวแล้ว
import { createClient } from '@supabase/supabase-js'
import { verifySession } from '../api/_auth.js'
import { CASE_STATUS, PERSON_ROLES, normalizePerson } from '../src/lib/landDocs.js'
import { DEAL_KINDS, landDocCaseLabel, normalizeLandDocCase } from '../src/lib/landDocsKind.js'
import { idDigits, personName } from '../src/lib/thaiDocText.js'

export const MAX_DATA_CHARS = 200000
const CASE_LIST_COLUMNS = 'id,kind,label,status,sign_date,valuation_id,version,archived_at,created_at,updated_at'
const CASE_LIMIT = 300
const PEOPLE_LIMIT = 500
const MISSING_TABLE = ['42P01', 'PGRST205']

const positiveInt = (value) => { const n = Number(value); return Number.isInteger(n) && n > 0 ? n : null }
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const tooLarge = (value) => { try { return JSON.stringify(value).length > MAX_DATA_CHARS } catch { return true } }
const isNew = (id) => id === undefined || id === null || id === ''

// ข้อความ error ของฐานข้อมูลบางชนิดยกค่าที่ส่งไปมาด้วย: ปิดตัวเลขยาว (เลขบัตร เบอร์ เลขบัญชี) ก่อน log
export const safeLogMessage = (error) => String(error?.message || 'unknown error').replace(/\d[\d\s-]{4,}\d/g, '…').slice(0, 300)

// ข้อผิดพลาดที่ตอบผู้ใช้ได้ตรง ๆ (ไม่ใช่ข้อผิดพลาดของฐานข้อมูล)
const reject = (status, message, extra = {}) => Object.assign(new Error(message), { httpStatus: status, extra })
const stale = (row) => reject(409, 'มีการบันทึกแฟ้มนี้จากหน้าต่างอื่นหลังจากที่เปิดไว้ — โหลดข้อมูลล่าสุดก่อนแล้วแก้อีกครั้ง', {
  conflict: true,
  current: { version: row.version, updated_at: row.updated_at },
})

function defaultDatabase() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null
}

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

const onlyArchived = (query, archived) => (archived ? query.not('archived_at', 'is', null) : query.is('archived_at', null))
const listCases = (db, archived) => run(onlyArchived(db.from('land_doc_cases').select(CASE_LIST_COLUMNS), archived).order('updated_at', { ascending: false }).limit(CASE_LIMIT))
const listPeople = (db, archived) => run(onlyArchived(db.from('land_doc_people').select('*'), archived).order('label', { ascending: true }).limit(PEOPLE_LIMIT))
const findRow = async (db, table, id) => (id ? run(db.from(table).select('*').eq('id', id).maybeSingle()) : null)
const insertRow = (db, table, fields) => run(db.from(table).insert(fields).select('*').maybeSingle())

// เขียนแบบเทียบ version: แถวที่ version ไม่ตรง = มีคนบันทึกไปก่อน → 409 ไม่เขียนทับ
async function updateIfVersion(db, table, current, version, patch) {
  if (positiveInt(version) !== current.version) throw stale(current)
  const row = await run(db.from(table).update({ ...patch, version: current.version + 1 }).eq('id', current.id).eq('version', current.version).select('*').maybeSingle())
  if (!row) throw stale((await findRow(db, table, current.id)) || current)
  return row
}

async function editableCase(db, id) {
  const current = await findRow(db, 'land_doc_cases', positiveInt(id))
  if (!current) throw reject(404, 'ไม่พบแฟ้มนี้')
  if (current.archived_at) throw reject(409, 'แฟ้มนี้ถูกเก็บแล้ว — เรียกคืนก่อนแก้')
  return current
}

async function saveCase(db, body) {
  if (!isObject(body.data)) throw reject(400, 'ไม่มีข้อมูลแฟ้ม')
  if (tooLarge(body.data)) throw reject(413, 'ข้อมูลแฟ้มใหญ่เกินไป')
  const kind = body.data.kind ?? 'khaifak'
  if (!Object.hasOwn(DEAL_KINDS, kind)) throw reject(400, 'ประเภทแฟ้มไม่ถูกต้อง (ขายฝาก หรือ จำนอง)')
  const data = normalizeLandDocCase(body.data)
  const fields = { kind: data.kind, data, label: landDocCaseLabel(data), sign_date: data.contract.signDate || null }
  if (body.valuation_id !== undefined) fields.valuation_id = positiveInt(body.valuation_id)
  if (isNew(body.id)) return insertRow(db, 'land_doc_cases', { ...fields, status: 'draft', version: 1 })
  const current = await editableCase(db, body.id)
  if ((current.kind || 'khaifak') !== data.kind) {
    throw reject(409, `แฟ้มนี้เป็นแฟ้ม${DEAL_KINDS[current.kind] || DEAL_KINDS.khaifak} เปลี่ยนเป็น${DEAL_KINDS[data.kind]}ไม่ได้ — เริ่มแฟ้ม${DEAL_KINDS[data.kind]}ใหม่แทน`)
  }
  if (current.status === 'registered') {
    throw reject(409, 'แฟ้มนี้จดทะเบียนแล้ว ข้อมูลถูกล็อกไว้ให้ตรงกับเอกสารที่เซ็น — ถ้าจำเป็นต้องแก้ ให้เปลี่ยนสถานะกลับเป็น "กำลังเตรียมเอกสาร" ก่อน', { locked: true })
  }
  return updateIfVersion(db, 'land_doc_cases', current, body.version, fields)
}

async function setCaseStatus(db, body) {
  if (!Object.hasOwn(CASE_STATUS, body.status ?? '')) throw reject(400, 'สถานะไม่ถูกต้อง')
  const current = await editableCase(db, body.id)
  if (current.status === body.status) return current
  return updateIfVersion(db, 'land_doc_cases', current, body.version, { status: body.status })
}

async function archiveRow(db, table, body, notFound, now) {
  const current = await findRow(db, table, positiveInt(body.id))
  if (!current) throw reject(404, notFound)
  const archived = body.archived !== false
  if (Boolean(current.archived_at) === archived) return current
  return run(db.from(table).update({ archived_at: archived ? now().toISOString() : null }).eq('id', current.id).select('*').maybeSingle())
}

async function savePerson(db, body) {
  if (!Object.hasOwn(PERSON_ROLES, body.role ?? '')) throw reject(400, 'ประเภทบุคคลไม่ถูกต้อง')
  if (!isObject(body.data)) throw reject(400, 'ไม่มีข้อมูลบุคคล')
  if (tooLarge(body.data)) throw reject(413, 'ข้อมูลบุคคลใหญ่เกินไป')
  const data = normalizePerson(body.data)
  const label = personName(data).slice(0, 200)
  if (!label) throw reject(400, 'ใส่ชื่อก่อนบันทึกเข้าทะเบียน')
  const id = isNew(body.id) ? null : positiveInt(body.id)
  // คนเดียวกัน (เลขบัตรเดียวกัน) ในบทบาทเดียวกันมีได้รายการเดียว — กันกดบันทึกซ้ำแล้วได้ชื่อซ้ำในตัวเลือก
  if (data.idNo.length === 13) {
    const sameRole = await run(db.from('land_doc_people').select('id,label,data').eq('role', body.role).is('archived_at', null))
    const twin = (sameRole || []).find((row) => Number(row.id) !== id && idDigits(row.data?.idNo) === data.idNo)
    if (twin) throw reject(409, `มีคนนี้ในทะเบียนแล้ว (${twin.label}) — เลือกจากรายชื่อแทนการเพิ่มใหม่`, { existing: { id: twin.id, label: twin.label } })
  }
  const fields = { role: body.role, data, label }
  if (isNew(body.id)) return insertRow(db, 'land_doc_people', { ...fields, version: 1 })
  const current = await findRow(db, 'land_doc_people', id)
  if (!current) throw reject(404, 'ไม่พบรายชื่อนี้')
  if (current.archived_at) throw reject(409, 'รายชื่อนี้ถูกเก็บแล้ว — เรียกคืนก่อนแก้')
  return updateIfVersion(db, 'land_doc_people', current, body.version, fields)
}

export function createLandDocsHandler({ authorized = verifySession, database = defaultDatabase, now = () => new Date() } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (!authorized(req)) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' })
    if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method Not Allowed' })
    const db = database()
    if (!db) return res.status(503).json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูลฝั่งเซิร์ฟเวอร์' })
    try {
      if (req.method === 'GET') {
        const url = new URL(req.url || '/', 'http://assetx.local')
        if (url.searchParams.has('id')) {
          const id = positiveInt(url.searchParams.get('id'))
          if (!id) return res.status(400).json({ error: 'เลขแฟ้มไม่ถูกต้อง' })
          const row = await findRow(db, 'land_doc_cases', id)
          if (!row) return res.status(404).json({ error: 'ไม่พบแฟ้มนี้' })
          return res.status(200).json({ case: row })
        }
        const archived = url.searchParams.get('archived') === '1'
        const [cases, people] = await Promise.all([listCases(db, archived), listPeople(db, archived)])
        return res.status(200).json({ cases: cases || [], people: people || [] })
      }

      const body = isObject(req.body) ? req.body : {}
      if (body.action === 'save-case') return res.status(200).json({ case: await saveCase(db, body) })
      if (body.action === 'set-case-status') return res.status(200).json({ case: await setCaseStatus(db, body) })
      if (body.action === 'archive-case') return res.status(200).json({ case: await archiveRow(db, 'land_doc_cases', body, 'ไม่พบแฟ้มนี้', now) })
      if (body.action === 'save-person') return res.status(200).json({ person: await savePerson(db, body) })
      if (body.action === 'archive-person') return res.status(200).json({ person: await archiveRow(db, 'land_doc_people', body, 'ไม่พบรายชื่อนี้', now) })
      return res.status(400).json({ error: 'ไม่รู้จักคำสั่งนี้' })
    } catch (error) {
      if (error?.httpStatus) return res.status(error.httpStatus).json({ error: error.message, ...error.extra })
      const missing = MISSING_TABLE.includes(error?.code)
      if (!missing) console.error('land-docs api error:', safeLogMessage(error))
      return res.status(missing ? 503 : 500).json({
        missingTable: missing || undefined,
        error: missing ? 'ยังไม่ได้ติดตั้งแฟ้มเอกสารที่ดิน — รัน supabase_land_docs.sql ใน Supabase ก่อน' : 'อ่านหรือบันทึกแฟ้มเอกสารไม่สำเร็จ กรุณาลองใหม่',
      })
    }
  }
}

export default createLandDocsHandler()
