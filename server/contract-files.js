// เอกสารของสัญญา — API หลังล็อกอิน (เจ้าของขอ 10 ธ.ค. 2569: ระบบไม่มีที่เก็บเอกสารสแกนของสัญญา เดิมอยู่บน Google Drive และเครื่องเจ้าของ)
// ตาราง: supabase_customer_documents.sql (สารบัญไฟล์ · service role เท่านั้น ไม่มี DELETE — เลิกใช้ = hidden_at) · ไฟล์: bucket ปิด contract-files
// ตรรกะล้วน: src/lib/contractFiles.js · หน้าจอ: src/components/ContractDocsPanel.jsx (บนการ์ดลูกค้า)
//
// GET  /api/contract-files?status=1                         → { ready, table }      ที่เก็บไฟล์พร้อมไหม · ตารางถูกสร้างแล้วไหม
// GET  /api/contract-files?customer=<รหัสลูกค้า>             → { documents, ready }  เอกสารที่ยังใช้ (ไม่มีลิงก์ ลิงก์ขอทีละไฟล์)
// GET  /api/contract-files?customer=<รหัส>&hidden=1          → { documents, ready }  เฉพาะที่ซ่อนไว้
// GET  /api/contract-files?customer=<รหัส>&doc=<เลขเอกสาร>   → { url, document }     ลิงก์เปิดไฟล์ชั่วคราว 5 นาที (ไม่มีลิงก์ถาวร)
// POST { action: "upload-url", customerId, category, fileName, bytes, type } → { bucket, path, token }
//      ไฟล์สแกนมักเกินเพดานคำขอของเซิร์ฟเวอร์ (4.5 MB) จึงไม่ผ่านฟังก์ชันนี้: เบราว์เซอร์ส่งไฟล์ตรงเข้าที่เก็บด้วยลิงก์เซ็นชื่อ
// POST { action: "commit", customerId, path, fileName, title?, bytes, type, docDate?, note? } → { document }
//      เซิร์ฟเวอร์อ่านไฟล์ในที่เก็บมาเทียบขนาดก่อนลงสารบัญ (ไฟล์ที่ไม่ถึงที่เก็บหรือขนาดไม่ตรงไม่ถูกบันทึก) · หมวดเอาจากตำแหน่งไฟล์
// POST { action: "update", id, version, title?, category?, docDate?, note? } → { document }
// POST { action: "hide", id, version, hidden: true|false, note? }            → { document }   ซ่อน/เรียกคืน · เหตุผลต่อท้าย hidden_note ไม่ล้างของเดิม
// POST { action: "purge", id, version, note? }                               → { document }   ลบไฟล์ออกจาก bucket ถาวร (เจ้าของสั่ง 15 ธ.ค. 2569:
//      เอกสารส่วนบุคคลที่อัปโหลดเกินไม่ควรค้างในระบบเผื่อถูกเจาะ) · แถวไม่ถูกลบ จดเวลาใน purged_at + เหตุผลท้าย hidden_note เป็นประวัติ
//      ต้องมีคอลัมน์ purged_at (supabase_customer_documents_purge.sql) ก่อน ไม่มี = 503 { missingColumn: true } และไม่แตะไฟล์
//      ลบแล้ว: เปิด (410) · เรียกคืน · แก้ · ลบซ้ำ ไม่ได้
//
// version ไม่ตรง = 409 { conflict } — อีกหน้าต่างบันทึกไปก่อน ห้ามเขียนทับกันเงียบ ๆ
// เอกสารมีข้อมูลส่วนบุคคล (ชื่อ เลขบัตร ลายมือชื่อ): ห้ามใช้ที่ฝากไฟล์สาธารณะ · ชื่อไฟล์/ชื่อที่แสดงอาจมีชื่อลูกค้า จึงไม่ log เนื้อคำขอ
// ไฟล์ในที่เก็บไม่ถูกเขียนทับ (ชื่อมีเวลาและเลขสุ่ม) ลบได้ทาง purge เท่านั้น · ตารางยังไม่ถูกสร้าง = 503 { missingTable: true } บอกชื่อไฟล์ SQL
import { randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { verifySession } from '../api/_auth.js'
import {
  DOC_BUCKET, DOC_MAX_BYTES, DOC_MIME, appendNote, checkDocumentFile, cleanFileName, cleanNote, cleanTitle, documentPathFor,
  documentRecord, fileExtension, isCategory, isCustomerId, isDocumentPath, isIsoDate, parseDocumentPath, thaiDate,
} from '../src/lib/contractFiles.js'

export { DOC_BUCKET }
export const SQL_FILE = 'supabase_customer_documents.sql'
export const SQL_FILE_PURGE = 'supabase_customer_documents_purge.sql'
const TABLE = 'customer_documents'
const VIEW_TTL_SEC = 5 * 60
const LIST_LIMIT = 500
const MISSING_TABLE = ['42P01', 'PGRST205']
const MISSING_COLUMN = ['42703', 'PGRST204']
const UNIQUE_VIOLATION = '23505'

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const positiveInt = (value) => { const n = Number(value); return Number.isInteger(n) && n > 0 ? n : null }
// ข้อความ error ของฐานข้อมูลบางชนิดยกค่าที่ส่งไปมาด้วย: ปิดตัวเลขยาวก่อน log
export const safeLogMessage = (error) => String(error?.message || 'unknown error').replace(/\d[\d\s-]{4,}\d/g, '…').slice(0, 300)
const reject = (status, message, extra = {}) => Object.assign(new Error(message), { httpStatus: status, extra })
const stale = (row) => reject(409, 'มีการแก้รายการนี้จากหน้าต่างอื่นหลังจากที่เปิดไว้ — โหลดรายการใหม่ก่อนแล้วแก้อีกครั้ง', { conflict: true, current: row ? { version: row.version, updated_at: row.updated_at } : null })
const missingPurgeColumn = () => reject(503, `ยังไม่ได้เพิ่มช่องบันทึกการลบไฟล์ถาวร — รัน ${SQL_FILE_PURGE} ใน Supabase ก่อน (ไฟล์ยังไม่ถูกลบ)`, { missingColumn: true })

function defaultDatabase() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null
}
const defaultRandom = () => randomBytes(3).toString('hex')

let bucketReady = false
async function ensureBucket(db) {
  if (bucketReady) return true
  const { error } = await db.storage.createBucket(DOC_BUCKET, { public: false, allowedMimeTypes: Object.keys(DOC_MIME), fileSizeLimit: DOC_MAX_BYTES })
  bucketReady = !error || /exist/i.test(String(error.message || ''))
  return bucketReady
}

async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}
const findCustomer = (db, id) => run(db.from('customers').select('id').eq('id', id).maybeSingle())
const findDoc = (db, id) => run(db.from(TABLE).select('*').eq('id', id).maybeSingle())
async function listDocs(db, customerId, hidden) {
  const base = db.from(TABLE).select('*').eq('customer_id', customerId)
  const filtered = hidden ? base.not('hidden_at', 'is', null) : base.is('hidden_at', null)
  return (await run(filtered.order('created_at', { ascending: false }).limit(LIST_LIMIT))) || []
}
async function tableExists(db) {
  const { error } = await db.from(TABLE).select('id').limit(1)
  if (!error) return true
  if (MISSING_TABLE.includes(error.code)) return false
  throw error
}
// ข้อมูลของไฟล์ในที่เก็บ (null = ไม่มี) — ใช้ยืนยันว่าไฟล์ถึงที่เก็บจริงก่อนลงสารบัญ
async function storedInfo(db, path) {
  const parsed = parseDocumentPath(path)
  const { data, error } = await db.storage.from(DOC_BUCKET).list(parsed.folder, { search: parsed.name, limit: 5 })
  if (error) throw error
  const found = (data || []).find((item) => item.name === parsed.name)
  return found ? { bytes: Number(found.metadata?.size) || null } : null
}
async function signedUrl(db, path, seconds) {
  const { data, error } = await db.storage.from(DOC_BUCKET).createSignedUrl(path, seconds)
  if (error || !data?.signedUrl) throw error || new Error('no signed url')
  return data.signedUrl
}
// เขียนแบบเทียบ version: แถวที่ version ไม่ตรง = มีคนบันทึกไปก่อน → 409 ไม่เขียนทับ
async function updateWithVersion(db, row, patch) {
  const data = await run(db.from(TABLE).update({ ...patch, version: row.version + 1 }).eq('id', row.id).eq('version', row.version).select('*').maybeSingle())
  if (!data) throw stale(await findDoc(db, row.id))
  return data
}
async function loadDoc(db, body) {
  const id = positiveInt(body.id)
  const version = positiveInt(body.version)
  if (!id || !version) throw reject(400, 'คำขอไม่ถูกต้อง')
  const row = await findDoc(db, id)
  if (!row) throw reject(404, 'ไม่พบเอกสารนี้')
  if (row.version !== version) throw stale(row)
  return row
}

async function uploadTicket(db, body, { now, random }) {
  const { customerId, category, fileName, type } = body
  const bytes = Number(body.bytes)
  if (!isCustomerId(customerId)) throw reject(400, 'รหัสลูกค้าไม่ถูกต้อง')
  if (!isCategory(category)) throw reject(400, 'เลือกหมวดเอกสารก่อน')
  const check = checkDocumentFile({ name: fileName, type, size: bytes })
  if (!check.ok) throw reject(400, check.problems.join(' · '))
  if (!(await findCustomer(db, customerId))) throw reject(404, 'ไม่พบลูกค้ารายนี้')
  const path = documentPathFor(customerId, category, type, now(), random())
  if (!path) throw reject(400, 'สร้างตำแหน่งไฟล์ไม่ได้')
  const { data, error } = await db.storage.from(DOC_BUCKET).createSignedUploadUrl(path)
  if (error || !data?.token) throw error || new Error('no upload token')
  return { bucket: DOC_BUCKET, path, token: data.token }
}

async function commitDocument(db, body) {
  const { customerId, path, fileName, title, type, docDate, note } = body
  const bytes = Number(body.bytes)
  if (!isCustomerId(customerId) || !isDocumentPath(path)) throw reject(400, 'ตำแหน่งไฟล์ไม่ถูกต้อง')
  const parsed = parseDocumentPath(path)
  if (parsed.customerId !== customerId) throw reject(400, 'ตำแหน่งไฟล์ไม่ใช่ของลูกค้ารายนี้')
  const check = checkDocumentFile({ name: fileName, type, size: bytes })
  if (!check.ok) throw reject(400, check.problems.join(' · '))
  if (fileExtension(type) !== parsed.extension) throw reject(400, 'ชนิดไฟล์ไม่ตรงกับตำแหน่งที่ขอไว้')
  if (docDate !== undefined && docDate !== null && docDate !== '' && !isIsoDate(docDate)) throw reject(400, 'วันที่ของเอกสารไม่ถูกต้อง')
  if (!(await findCustomer(db, customerId))) throw reject(404, 'ไม่พบลูกค้ารายนี้')
  const info = await storedInfo(db, path)
  if (!info) throw reject(404, 'ไม่พบไฟล์ในที่เก็บ อัปโหลดใหม่อีกครั้ง')
  if (info.bytes && info.bytes !== bytes) throw reject(409, 'ไฟล์ในที่เก็บมีขนาดไม่ตรงกับต้นทาง อัปโหลดใหม่อีกครั้ง')
  const fields = {
    customer_id: customerId,
    category: parsed.category,
    title: cleanTitle(title) || cleanTitle(fileName) || 'เอกสาร',
    file_name: cleanFileName(fileName),
    storage_path: path,
    mime_type: String(type).toLowerCase(),
    size_bytes: bytes,
    doc_date: isIsoDate(docDate) ? docDate : null,
    note: cleanNote(note),
    version: 1,
  }
  try {
    return await run(db.from(TABLE).insert(fields).select('*').maybeSingle())
  } catch (error) {
    if (error?.code === UNIQUE_VIOLATION) throw reject(409, 'ไฟล์นี้ถูกบันทึกไว้แล้ว')
    throw error
  }
}

async function updateDocument(db, body) {
  const row = await loadDoc(db, body)
  if (row.purged_at) throw reject(400, 'รายการที่ลบไฟล์ถาวรแล้วแก้ไม่ได้')
  const patch = {}
  if (body.title !== undefined) patch.title = cleanTitle(body.title) || row.title
  if (body.category !== undefined) {
    if (!isCategory(body.category)) throw reject(400, 'หมวดเอกสารไม่ถูกต้อง')
    patch.category = body.category
  }
  if (body.docDate !== undefined) {
    if (body.docDate !== null && body.docDate !== '' && !isIsoDate(body.docDate)) throw reject(400, 'วันที่ของเอกสารไม่ถูกต้อง')
    patch.doc_date = isIsoDate(body.docDate) ? body.docDate : null
  }
  if (body.note !== undefined) patch.note = cleanNote(body.note)
  if (!Object.keys(patch).length) throw reject(400, 'ไม่มีอะไรให้แก้')
  return updateWithVersion(db, row, patch)
}

async function hideDocument(db, body, now) {
  const row = await loadDoc(db, body)
  if (row.purged_at) throw reject(400, 'ไฟล์นี้ถูกลบถาวรแล้ว ซ่อนหรือเรียกคืนไม่ได้')
  const at = new Date(now())
  if (body.hidden === false) {
    if (!row.hidden_at) throw reject(400, 'รายการนี้ไม่ได้ถูกซ่อน')
    return updateWithVersion(db, row, { hidden_at: null, hidden_note: appendNote(row.hidden_note, `เรียกคืนเมื่อ ${thaiDate(at.getTime())}`) })
  }
  if (body.hidden !== true) throw reject(400, 'คำขอไม่ถูกต้อง')
  if (row.hidden_at) throw reject(400, 'รายการนี้ถูกซ่อนอยู่แล้ว')
  const reason = cleanNote(body.note) || 'ซ่อนรายการ'
  return updateWithVersion(db, row, { hidden_at: at.toISOString(), hidden_note: appendNote(row.hidden_note, `${reason} · ซ่อนเมื่อ ${thaiDate(at.getTime())}`) })
}

// ลบไฟล์ออกจากที่เก็บถาวร (เจ้าของสั่ง 15 ธ.ค. 2569) — ลำดับสำคัญ:
//   1) ต้องมีคอลัมน์ purged_at ก่อน (แถวที่อ่านมาไม่มีคีย์นี้ = ยังไม่รัน SQL) ไม่มี = ไม่แตะไฟล์
//   2) ลบไฟล์ แล้วตรวจกับที่เก็บว่าหายจริง (ลบไม่สำเร็จ = 502 และไม่จดว่าลบ)
//   3) จดในแถว: hidden_at (ถ้ายังไม่ซ่อน) + purged_at + เหตุผลต่อท้าย · แถวไม่ถูกลบ เป็นประวัติว่าเคยมีไฟล์อะไรและลบเมื่อไร
//   ถ้าจดด้วย version ไม่ผ่านเพราะมีคนแก้แถวระหว่างนั้น ให้จดทับด้วย id — ไฟล์หายไปแล้ว สารบัญต้องบอกตามจริง
async function purgeDocument(db, body, now) {
  const row = await loadDoc(db, body)
  if (!('purged_at' in row)) throw missingPurgeColumn()
  if (row.purged_at) throw reject(400, 'ไฟล์นี้ถูกลบถาวรไปแล้ว')
  const at = new Date(now())
  const note = `${cleanNote(body.note) || 'ลบไฟล์ถาวร'} · ลบไฟล์ถาวรเมื่อ ${thaiDate(at.getTime())}`
  const { error } = await db.storage.from(DOC_BUCKET).remove([row.storage_path])
  if (error) throw reject(502, 'ลบไฟล์ออกจากที่เก็บไม่สำเร็จ ลองใหม่อีกครั้ง (ยังไม่ได้จดว่าลบ)')
  if (await storedInfo(db, row.storage_path)) throw reject(502, 'ที่เก็บยังมีไฟล์อยู่หลังสั่งลบ ลองใหม่อีกครั้ง (ยังไม่ได้จดว่าลบ)')
  const patch = { hidden_at: row.hidden_at || at.toISOString(), purged_at: at.toISOString(), hidden_note: appendNote(row.hidden_note, note) }
  try {
    return await updateWithVersion(db, row, patch)
  } catch (err) {
    if (err?.httpStatus !== 409) throw err
    const latest = await findDoc(db, row.id)
    if (!latest) throw err
    return run(db.from(TABLE).update({ ...patch, hidden_at: latest.hidden_at || patch.hidden_at, hidden_note: appendNote(latest.hidden_note, note), version: latest.version + 1 }).eq('id', row.id).select('*').maybeSingle())
  }
}

export function createContractFilesHandler({ authorized = verifySession, database = defaultDatabase, ensure = ensureBucket, now = Date.now, random = defaultRandom } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (!authorized(req)) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' })
    if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method Not Allowed' })
    const db = database()
    if (!db) return res.status(503).json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูลฝั่งเซิร์ฟเวอร์' })
    try {
      if (req.method === 'GET') {
        const url = new URL(req.url || '/', 'http://assetx.local')
        if (url.searchParams.get('status')) return res.status(200).json({ ready: await ensure(db), table: await tableExists(db) })
        const customerId = url.searchParams.get('customer') || ''
        if (!isCustomerId(customerId)) return res.status(400).json({ error: 'รหัสลูกค้าไม่ถูกต้อง' })
        const docId = positiveInt(url.searchParams.get('doc'))
        if (docId) {
          const row = await findDoc(db, docId)
          if (!row || row.customer_id !== customerId) return res.status(404).json({ error: 'ไม่พบเอกสารนี้' })
          if (row.purged_at) return res.status(410).json({ error: 'ไฟล์นี้ถูกลบออกจากที่เก็บถาวรแล้ว', purged: true })
          if (!(await ensure(db))) return res.status(503).json({ error: 'ที่เก็บเอกสารยังไม่พร้อม ลองใหม่อีกครั้ง' })
          return res.status(200).json({ url: await signedUrl(db, row.storage_path, VIEW_TTL_SEC), document: documentRecord(row) })
        }
        const rows = await listDocs(db, customerId, url.searchParams.get('hidden') === '1')
        return res.status(200).json({ documents: rows.map(documentRecord).filter(Boolean), ready: await ensure(db) })
      }

      const body = isObject(req.body) ? req.body : {}
      if (body.action === 'upload-url' || body.action === 'commit') {
        if (!(await ensure(db))) return res.status(503).json({ error: 'ที่เก็บเอกสารยังไม่พร้อม ลองใหม่อีกครั้ง' })
        if (body.action === 'upload-url') return res.status(200).json(await uploadTicket(db, body, { now, random }))
        return res.status(200).json({ document: documentRecord(await commitDocument(db, body)) })
      }
      if (body.action === 'update') return res.status(200).json({ document: documentRecord(await updateDocument(db, body)) })
      if (body.action === 'hide') return res.status(200).json({ document: documentRecord(await hideDocument(db, body, now)) })
      if (body.action === 'purge') {
        if (!(await ensure(db))) return res.status(503).json({ error: 'ที่เก็บเอกสารยังไม่พร้อม ลองใหม่อีกครั้ง' })
        return res.status(200).json({ document: documentRecord(await purgeDocument(db, body, now)) })
      }
      return res.status(400).json({ error: 'ไม่รู้จักคำสั่งนี้' })
    } catch (error) {
      if (error?.httpStatus) return res.status(error.httpStatus).json({ error: error.message, ...error.extra })
      if (MISSING_COLUMN.includes(error?.code) && /purged_at/.test(String(error?.message || ''))) {
        const e = missingPurgeColumn()
        return res.status(e.httpStatus).json({ error: e.message, ...e.extra })
      }
      const missing = MISSING_TABLE.includes(error?.code)
      if (!missing) console.error('contract-files api error:', safeLogMessage(error))
      return res.status(missing ? 503 : 500).json({
        missingTable: missing || undefined,
        error: missing ? `ยังไม่ได้ติดตั้งที่เก็บเอกสารของสัญญา — รัน ${SQL_FILE} ใน Supabase ก่อน` : 'อ่านหรือบันทึกเอกสารไม่สำเร็จ ลองใหม่อีกครั้ง',
      })
    }
  }
}

export default createContractFilesHandler()
