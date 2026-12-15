// เอกสารของสัญญา (เจ้าของขอ 10 ธ.ค. 2569: "ตอนนี้ระบบเราไม่มีที่เก็บเอกสาร") — ตรรกะล้วน ไม่แตะเครือข่าย
// ไฟล์สแกนของแต่ละสัญญา (สัญญาฉบับสำนักงานที่ดิน · สัญญาฉบับบริษัท · สำเนาโฉนด · ใบเสร็จค่าธรรมเนียม ฯลฯ) อยู่ใน bucket ปิด
// contract-files · สารบัญอยู่ในตาราง customer_documents (supabase_customer_documents.sql) ผูกกับ customers.id
// ไฟล์สแกนมักเกินเพดานคำขอของเซิร์ฟเวอร์ (4.5 MB) จึงอัปโหลดจากเบราว์เซอร์ตรงเข้าที่เก็บด้วยลิงก์อัปโหลดแบบเซ็นชื่อ แบบเดียวกับคลิป
// ฝั่งเซิร์ฟเวอร์: server/contract-files.js · หน้าจอ: src/components/ContractDocsPanel.jsx

export const DOC_BUCKET = 'contract-files'
// เพดานไฟล์ของที่เก็บไฟล์ในโปรเจกต์ Supabase นี้คือ 50 MB (ลองจริงกับคลิป 24 พ.ย. 2569)
export const DOC_MAX_BYTES = 50 * 1024 * 1024
export const DOC_MIME = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
export const DOC_TITLE_MAX = 120
export const DOC_FILE_NAME_MAX = 200
export const DOC_NOTE_MAX = 500

// หมวดเอกสาร (ลำดับนี้คือลำดับที่แสดง) — ตั้งจากชุดตัวอย่างของเจ้าของ 10 ธ.ค. 2569: สัญญา ณ กรมที่ดิน · สัญญา · โฉนด · ใบเสร็จค่าบริการ ณ กรมที่ดิน
export const DOC_CATEGORIES = [
  { id: 'contract-registered', label: 'สัญญาฉบับสำนักงานที่ดิน', hint: 'สัญญาขายฝาก/จำนองที่จดทะเบียนแล้ว (แบบ ท.ด.)' },
  { id: 'contract-company', label: 'สัญญา/ข้อตกลงฉบับบริษัท', hint: 'สัญญาหรือข้อตกลงเพิ่มเติมที่ทำกับบริษัท' },
  { id: 'deed', label: 'โฉนด/เอกสารสิทธิ์', hint: 'สำเนาโฉนด น.ส.3 ก หรือเอกสารสิทธิ์อื่น' },
  { id: 'fee-receipt', label: 'ใบเสร็จค่าธรรมเนียมสำนักงานที่ดิน', hint: 'ใบเสร็จค่าธรรมเนียม ภาษี อากร ในวันจดทะเบียน' },
  { id: 'td21', label: 'คำขอจดทะเบียน (ท.ด.21)', hint: 'คำขอจดทะเบียนสิทธิและนิติกรรม และคำขออื่น' },
  { id: 'identity', label: 'บัตรประชาชน/ทะเบียนบ้าน', hint: 'สำเนาบัตรและทะเบียนบ้านของคู่สัญญา' },
  { id: 'power-of-attorney', label: 'หนังสือมอบอำนาจ', hint: 'ท.ด.21 มอบอำนาจ หรือหนังสือมอบอำนาจทั่วไป' },
  { id: 'notice', label: 'หนังสือแจ้งกำหนดไถ่ (ม.17)', hint: 'หนังสือแจ้งและหลักฐานการส่ง (ใบเสร็จไปรษณีย์ ใบตอบรับ)' },
  { id: 'transfer', label: 'หลักฐานการโอนเงิน', hint: 'สลิปโอนเงินต้นหรือสินไถ่ (สลิปดอกเบี้ยรายงวดอยู่ที่ประวัติชำระ)' },
  { id: 'redemption', label: 'ไถ่ถอน/ปิดสัญญา', hint: 'เอกสารไถ่ถอน ปลดจำนอง หรือปิดสัญญา' },
  { id: 'other', label: 'อื่น ๆ', hint: '' },
]
export const DOC_CATEGORY_IDS = DOC_CATEGORIES.map((item) => item.id)
const CATEGORY_ORDER = new Map(DOC_CATEGORIES.map((item, index) => [item.id, index]))
export const isCategory = (value) => CATEGORY_ORDER.has(value)
export const categoryLabel = (id) => DOC_CATEGORIES.find((item) => item.id === id)?.label || 'อื่น ๆ'

// เอกสารที่ทุกสัญญาควรมีอย่างน้อย (เช็กลิสต์บนแผง — ไม่บังคับ ไม่บล็อกอะไร)
const EXPECTED = ['contract-registered', 'deed', 'fee-receipt']
export const expectedCategories = (contractType) => (contractType === 'ขายฝาก' || contractType === 'จำนอง' ? [...EXPECTED] : [])
export function missingCategories(documents = [], contractType = '') {
  const have = new Set((Array.isArray(documents) ? documents : []).filter((doc) => doc && !doc.hidden_at).map((doc) => doc.category))
  return expectedCategories(contractType).filter((id) => !have.has(id)).map((id) => ({ id, label: categoryLabel(id) }))
}

// รหัสลูกค้าในระบบเป็นข้อความ เช่น CID1774859320575 — รับเฉพาะตัวอักษรที่ใช้ในตำแหน่งไฟล์ได้
const CUSTOMER_ID = /^[A-Za-z0-9_-]{1,64}$/
export const isCustomerId = (value) => typeof value === 'string' && CUSTOMER_ID.test(value)

export const fileExtension = (type) => DOC_MIME[String(type || '').toLowerCase()] || ''

// ตรวจไฟล์ก่อนอัปโหลด (หน้าจอและเซิร์ฟเวอร์ใช้ตัวเดียวกัน)
export function checkDocumentFile({ name, type, size } = {}) {
  const problems = []
  if (!fileExtension(type)) problems.push('รองรับเฉพาะ PDF JPG หรือ PNG')
  if (!Number.isFinite(size) || size <= 0) problems.push('ไฟล์ว่างหรืออ่านขนาดไม่ได้')
  else if (size > DOC_MAX_BYTES) problems.push(`ไฟล์ใหญ่เกิน ${Math.round(DOC_MAX_BYTES / 1024 / 1024)} MB`)
  if (!cleanFileName(name)) problems.push('ไม่มีชื่อไฟล์')
  return { ok: problems.length === 0, problems }
}

// ตำแหน่งไฟล์: customers/<รหัสลูกค้า>/<หมวด>/<เวลา 13 หลัก>-<สุ่ม 6 ตัว>.<นามสกุล> — ชื่อมีเวลาและเลขสุ่ม ไม่เขียนทับ ไม่ลบ
const DOC_PATH = /^customers\/([A-Za-z0-9_-]{1,64})\/([a-z0-9-]{2,32})\/(\d{13})-([a-z0-9]{6})\.(pdf|jpg|png)$/
export function documentPathFor(customerId, category, type, now = Date.now(), random = 'a1b2c3') {
  const extension = fileExtension(type)
  const token = String(random || '').toLowerCase()
  if (!isCustomerId(customerId) || !isCategory(category) || !extension || !/^[a-z0-9]{6}$/.test(token)) return ''
  const stamp = Math.floor(Number(now))
  if (!Number.isFinite(stamp) || stamp <= 0) return ''
  return `customers/${customerId}/${category}/${String(stamp).padStart(13, '0').slice(-13)}-${token}.${extension}`
}
export const isDocumentPath = (value) => typeof value === 'string' && DOC_PATH.test(value) && isCategory(value.match(DOC_PATH)[2])
export function parseDocumentPath(value) {
  if (!isDocumentPath(value)) return null
  const [, customerId, category, stamp, , extension] = value.match(DOC_PATH)
  return { customerId, category, extension, uploadedAtMs: Number(stamp), folder: `customers/${customerId}/${category}`, name: value.slice(value.lastIndexOf('/') + 1) }
}

const oneLine = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
export const cleanFileName = (name) => oneLine(name).replace(/[\\/]/g, '_').slice(0, DOC_FILE_NAME_MAX)
// ชื่อที่แสดง: ชื่อไฟล์ตัดนามสกุลและเครื่องหมายขีดล่าง/ขีดกลางที่ใช้แทนช่องว่าง
export function cleanTitle(name) {
  const base = oneLine(name).replace(/\.(pdf|jpe?g|png)$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return base.slice(0, DOC_TITLE_MAX)
}
export const cleanNote = (value) => oneLine(value).slice(0, DOC_NOTE_MAX)

// เดาหมวดจากชื่อไฟล์ (เจ้าของตั้งชื่อไฟล์เป็นไทยตามเอกสาร) — แค่ค่าตั้งต้น เปลี่ยนก่อนอัปโหลดได้
// ลำดับสำคัญ: "หนังสือแจ้งกำหนดไถ่" ต้องจับก่อน "ไถ่" · "สัญญา … ณ กรมที่ดิน" ต้องจับก่อน "สัญญา"
const GUESSES = [
  ['td21', /ท\.?\s*ด\.?\s*21|ทด\s*21|คำขอจดทะเบียน/i],
  ['fee-receipt', /ใบเสร็จ|ค่าธรรมเนียม|ค่าบริการ|receipt/i],
  ['power-of-attorney', /มอบอำนาจ|power of attorney/i],
  ['identity', /บัตรประชาชน|สำเนาบัตร|ทะเบียนบ้าน|id card|house reg/i],
  ['notice', /หนังสือแจ้ง|แจ้งกำหนด|ใบตอบรับ|ไปรษณีย์|\bems\b/i],
  ['redemption', /ไถ่ถอน|ปิดสัญญา|ปลดจำนอง|redemption/i],
  ['transfer', /สลิป|โอนเงิน|slip|transfer/i],
  ['deed', /โฉนด|น\.?\s*ส\.?\s*3|เอกสารสิทธิ|\bdeed\b|title deed|chanote/i],
  ['contract-registered', /สัญญา.*(กรมที่ดิน|สำนักงานที่ดิน|จดทะเบียน)|registered contract/i],
  ['contract-company', /สัญญา|ข้อตกลง|contract|agreement/i],
]
export function guessCategory(fileName) {
  const text = cleanTitle(fileName)
  if (!text) return 'other'
  for (const [id, pattern] of GUESSES) if (pattern.test(text)) return id
  return 'other'
}

// วันที่ ISO ค.ศ. เท่านั้น — ปี 2500+ คือปี พ.ศ. ที่พิมพ์ผิดช่อง ไม่รับ (ช่องกรอกเป็น พ.ศ. แล้วแปลงเป็น ค.ศ. ก่อนส่ง)
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
export function isIsoDate(value) {
  const m = ISO_DATE.exec(String(value ?? ''))
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 1900 || y > 2200) return false
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

// ต่อท้ายหมายเหตุ (ซ่อน/เรียกคืน) โดยไม่ล้างของเดิม — ส่วนใหม่อยู่ครบเสมอ ส่วนเก่าถูกตัดเมื่อยาวเกิน
const SEP = ' | '
export function appendNote(base = '', tail = '') {
  const head = oneLine(base)
  const add = oneLine(tail)
  if (!add) return head.slice(0, DOC_NOTE_MAX)
  if (!head) return add.slice(0, DOC_NOTE_MAX)
  const room = DOC_NOTE_MAX - add.length - SEP.length
  if (room <= 1) return add.slice(0, DOC_NOTE_MAX)
  const kept = head.length > room ? `${head.slice(0, room - 1)}…` : head
  return `${kept}${SEP}${add}`
}

// วันที่ไทยแบบสั้น พ.ศ. (ไม่พึ่ง locale ของเครื่อง: ผลเท่ากันทั้งเบราว์เซอร์และเซิร์ฟเวอร์ ตามเวลาไทย)
const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
export function thaiDate(value) {
  if (value === null || value === undefined || value === '') return ''
  const ms = typeof value === 'number' ? value : Date.parse(String(value).length === 10 ? `${value}T00:00:00+07:00` : String(value))
  if (!Number.isFinite(ms)) return ''
  const bangkok = new Date(ms + 7 * 60 * 60 * 1000)
  return `${bangkok.getUTCDate()} ${THAI_MONTHS[bangkok.getUTCMonth()]} ${bangkok.getUTCFullYear() + 543}`
}

export const formatBytes = (bytes) => {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return ''
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
}

// เรียง: ตามลำดับหมวด → วันที่ของเอกสาร (ใหม่ก่อน · ไม่มีวันที่อยู่ท้าย) → เวลาอัปโหลด (ใหม่ก่อน)
export function sortDocuments(documents = []) {
  const list = (Array.isArray(documents) ? documents : []).filter(Boolean)
  const key = (doc) => CATEGORY_ORDER.get(doc.category) ?? DOC_CATEGORIES.length
  return [...list].sort((a, b) => {
    const order = key(a) - key(b)
    if (order) return order
    const da = a.doc_date || '', db = b.doc_date || ''
    if (da !== db) { if (!da) return 1; if (!db) return -1; return da < db ? 1 : -1 }
    return String(b.created_at || '') < String(a.created_at || '') ? -1 : String(b.created_at || '') > String(a.created_at || '') ? 1 : 0
  })
}
export function groupDocuments(documents = []) {
  const groups = []
  for (const doc of sortDocuments(documents)) {
    const last = groups[groups.length - 1]
    if (last && last.category === doc.category) last.items.push(doc)
    else groups.push({ category: doc.category, label: categoryLabel(doc.category), items: [doc] })
  }
  return groups
}

// ไฟล์ที่อาจซ้ำกัน (เจ้าของ 15 ธ.ค. 2569: เอกสารถูกอัปโหลดไว้เกินที่จำเป็น) = ชนิดเดียวกันและขนาดเท่ากันทุกไบต์ในสัญญาเดียวกัน
// เป็นแค่คำใบ้ให้คนเปิดดูแล้วตัดสินเอง ระบบไม่เอาออกเอง · ไม่นับรายการที่ซ่อนไว้ · ขนาด 0 ไม่นับ
// คืน others: id → จำนวนไฟล์อื่นที่ชนิดและขนาดเท่ากัน · count: จำนวนไฟล์ที่ติดป้าย
export function findDuplicateDocs(documents = []) {
  const buckets = new Map()
  for (const doc of (Array.isArray(documents) ? documents : [])) {
    if (!doc || doc.hidden_at || !(Number(doc.size_bytes) > 0)) continue
    const key = `${String(doc.mime_type || '').toLowerCase()}:${Number(doc.size_bytes)}`
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(doc)
  }
  const others = new Map()
  for (const items of buckets.values()) {
    if (items.length < 2) continue
    for (const doc of items) others.set(doc.id, items.length - 1)
  }
  return { others, count: others.size }
}

// รายการที่หน้าจอใช้: รับเฉพาะช่องที่รู้จักจากแถวในตาราง
export function documentRecord(row) {
  if (!row || typeof row !== 'object' || !Number.isInteger(Number(row.id))) return null
  return {
    id: Number(row.id),
    customer_id: String(row.customer_id || ''),
    category: isCategory(row.category) ? row.category : 'other',
    title: String(row.title || ''),
    file_name: String(row.file_name || ''),
    storage_path: String(row.storage_path || ''),
    mime_type: String(row.mime_type || ''),
    size_bytes: Number(row.size_bytes) || 0,
    doc_date: isIsoDate(row.doc_date) ? row.doc_date : null,
    note: String(row.note || ''),
    version: Number(row.version) || 1,
    hidden_at: row.hidden_at || null,
    hidden_note: String(row.hidden_note || ''),
    purged_at: row.purged_at || null, // ลบไฟล์ออกจากที่เก็บถาวรแล้ว (เจ้าของสั่ง 15 ธ.ค. 2569) — แถวยังอยู่เป็นประวัติ
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  }
}
