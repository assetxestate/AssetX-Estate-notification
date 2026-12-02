// หน้าเว็บ ↔ /api/land-docs (server/land-docs.js · ต้องล็อกอิน) — แฟ้มเอกสารนิติกรรมที่ดินและทะเบียนบุคคลที่ใช้ซ้ำ
// error.missingTable = ยังไม่ได้รัน supabase_land_docs.sql · error.conflict = อีกหน้าต่างบันทึกไปก่อน (error.current = { version, updated_at })
// error.locked = แฟ้มจดทะเบียนแล้ว · error.existing = มีคนนี้ในทะเบียนแล้ว ({ id, label }) · error.offline = ติดต่อเซิร์ฟเวอร์ไม่ได้

async function landDocsCall(method, { query = '', body } = {}) {
  let res
  try {
    res = await fetch(`/api/land-docs${query}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    })
  } catch {
    throw Object.assign(new Error('ติดต่อเซิร์ฟเวอร์ไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่ (ข้อมูลที่กรอกยังอยู่ในเครื่องนี้)'), { offline: true })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw Object.assign(new Error(data.error || 'ติดต่อแฟ้มเอกสารที่ดินไม่สำเร็จ'), {
      status: res.status,
      missingTable: Boolean(data.missingTable),
      conflict: Boolean(data.conflict),
      locked: Boolean(data.locked),
      current: data.current || null,
      existing: data.existing || null,
    })
  }
  return data
}

export async function listLandDocs({ archived = false } = {}) {
  const data = await landDocsCall('GET', { query: archived ? '?archived=1' : '' })
  return { cases: Array.isArray(data.cases) ? data.cases : [], people: Array.isArray(data.people) ? data.people : [] }
}

export async function getLandDocCase(id) {
  const data = await landDocsCall('GET', { query: `?id=${encodeURIComponent(id)}` })
  return data.case
}

// id ว่าง = แฟ้มใหม่ · แก้แฟ้มเดิมต้องส่ง version ที่เปิดมา
export async function saveLandDocCase({ id = null, version = null, data, valuationId } = {}) {
  const body = { action: 'save-case', id, version, data }
  if (valuationId !== undefined) body.valuation_id = valuationId
  return (await landDocsCall('POST', { body })).case
}

export async function setLandDocCaseStatus({ id, version, status }) {
  return (await landDocsCall('POST', { body: { action: 'set-case-status', id, version, status } })).case
}

export async function archiveLandDocCase(id, archived = true) {
  return (await landDocsCall('POST', { body: { action: 'archive-case', id, archived } })).case
}

export async function saveLandDocPerson({ id = null, version = null, role, data }) {
  return (await landDocsCall('POST', { body: { action: 'save-person', id, version, role, data } })).person
}

export async function archiveLandDocPerson(id, archived = true) {
  return (await landDocsCall('POST', { body: { action: 'archive-person', id, archived } })).person
}
