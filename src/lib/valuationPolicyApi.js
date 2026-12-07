// หน้าเว็บ ↔ /api/valuation-policy (server/valuation-policy.js · ต้องล็อกอิน) — ตัวเลขนโยบายของหน้าประเมินแบบมีรุ่น (ชุด 2)
// fetchValuationPolicy ไม่โยน error: คืนนโยบายที่ "รู้ที่มา" เสมอ (resolvePolicyLoad ใน valuationPolicy.js ตัดสิน)
//   โหลดได้ → รุ่นจากตาราง และเก็บแถวไว้ในเครื่อง (localStorage) · โหลดไม่ได้ → รุ่นที่เก็บไว้ (source 'cache') หรือค่าในโค้ดพร้อม reason
//   หน้าเว็บต้องอ่าน policyAlert(policy): 'danger' = ไม่รู้ความจริง ต้องเตือนเด่นและถามก่อนบันทึก
import { policyFromRow, resolvePolicyLoad } from './valuationPolicy.js'

export const POLICY_CACHE_KEY = 'assetx_valuation_policy'
const ENDPOINT = '/api/valuation-policy'

const defaultStore = () => { try { return globalThis.localStorage || null } catch { return null } }

export function readPolicyCache(store = defaultStore()) {
  try {
    const raw = store ? store.getItem(POLICY_CACHE_KEY) : null
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' && parsed.row && typeof parsed.row === 'object' ? parsed : null
  } catch { return null }
}

export function writePolicyCache(row, at, store = defaultStore()) {
  try { if (store && row) store.setItem(POLICY_CACHE_KEY, JSON.stringify({ row, at: at || new Date().toISOString() })) } catch { /* เก็บไม่ได้ก็แค่ไม่มีสำรอง */ }
}

// ผลการเรียก GET แยกเป็นสถานะที่ resolvePolicyLoad เข้าใจ
async function loadOutcome(fetchImpl) {
  let res
  try {
    res = await fetchImpl(ENDPOINT, { credentials: 'same-origin', cache: 'no-store' })
  } catch { return { status: 'offline' } }
  const data = await res.json().catch(() => null)
  if (res.ok) return { status: 'ok', payload: data }
  if (res.status === 401) return { status: 'unauthorized' }
  if (res.status === 503 && data && data.missingTable) return { status: 'missingTable' }
  return { status: 'error' }
}

export async function fetchValuationPolicy({ fetchImpl = globalThis.fetch, store = defaultStore(), now = () => new Date().toISOString() } = {}) {
  const outcome = await loadOutcome(fetchImpl)
  const policy = resolvePolicyLoad({ ...outcome, cached: readPolicyCache(store) })
  if (policy.source === 'table') writePolicyCache(outcome.payload.active, now(), store)
  const history = outcome.status === 'ok' && outcome.payload && Array.isArray(outcome.payload.history) ? outcome.payload.history : []
  return { policy, history }
}

async function postPublish(fetchImpl, body) {
  let res
  try {
    res = await fetchImpl(ENDPOINT, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw Object.assign(new Error('ติดต่อเซิร์ฟเวอร์ไม่ได้ — ตรวจอินเทอร์เน็ตแล้วลองใหม่ (ตัวเลขที่แก้ยังอยู่บนหน้าจอ)'), { offline: true })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw Object.assign(new Error(data.error || 'ประกาศรุ่นใหม่ไม่สำเร็จ'), {
      status: res.status,
      problems: Array.isArray(data.problems) ? data.problems : [],
      conflict: Boolean(data.conflict),
      noChange: Boolean(data.noChange),
      missingTable: Boolean(data.missingTable),
    })
  }
  return data
}

// ประกาศรุ่นใหม่ → คืนนโยบายรุ่นใหม่ (source 'table') และเก็บไว้ในเครื่องแทนรุ่นเดิม
export async function publishValuationPolicy({ numbers, note, editedBy, baseVersion }, { fetchImpl = globalThis.fetch, store = defaultStore(), now = () => new Date().toISOString() } = {}) {
  const data = await postPublish(fetchImpl, { action: 'publish', numbers, note, edited_by: editedBy, base_version: baseVersion })
  const policy = policyFromRow(data.active, 'table')
  if (policy.problems.length) throw new Error('เซิร์ฟเวอร์คืนรุ่นใหม่ในรูปที่อ่านไม่ได้ — โหลดหน้าใหม่แล้วตรวจ')
  writePolicyCache(data.active, now(), store)
  return policy
}

// แถวเต็มของรุ่นเก่า (ไว้เทียบกับรุ่นปัจจุบัน)
export async function fetchPolicyVersion(version, { fetchImpl = globalThis.fetch } = {}) {
  let res
  try {
    res = await fetchImpl(`${ENDPOINT}?version=${encodeURIComponent(version)}`, { credentials: 'same-origin', cache: 'no-store' })
  } catch { throw Object.assign(new Error('ติดต่อเซิร์ฟเวอร์ไม่ได้'), { offline: true }) }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || `โหลดรุ่น ${version} ไม่สำเร็จ`), { status: res.status })
  return data.version
}
