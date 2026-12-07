// ตัวเลขนโยบายของหน้าประเมินแบบมีรุ่น — API หลังล็อกอิน (ชุด 2 · 7 ธ.ค. 2569)
// ตาราง: supabase_valuation_policy.sql (service role เท่านั้น · เพิ่มอย่างเดียว ไม่แก้ ไม่ลบ) · ตรรกะล้วน: src/lib/valuationPolicy.js
// หน้าเว็บ: src/components/ValuationPolicyPanel.jsx ผ่าน src/lib/valuationPolicyApi.js
//
// GET  /api/valuation-policy            → { active: แถวรุ่นล่าสุด | null, history: [{ version, note, editedBy, createdAt }] ≤ 20, defaults }
// GET  /api/valuation-policy?version=N  → { version: แถวเต็ม }   ไว้เทียบรุ่นเก่ากับรุ่นปัจจุบัน
// POST { action: 'publish', numbers, note, edited_by, base_version } → 201 { active: แถวใหม่ }
//   ตัวเลขผ่านด่าน normalizePolicyNumbers ก่อนเก็บเสมอ (ช่องผิด/นอกช่วง/ไม่รู้จัก = 400 { problems }) · หมายเหตุบังคับ ≥ 5 ตัวอักษร
//   base_version ≠ รุ่นปัจจุบัน = 409 { conflict } (อีกหน้าต่างประกาศไปก่อน) · ตัวเลขเท่ารุ่นปัจจุบันทุกช่อง = 409 { noChange }
//   ยังไม่มีแถว: ประกาศรุ่น 1 ได้แม้ตัวเลขเท่าค่าในโค้ด (ตรึงค่าในโค้ดให้ทุกเครื่องอ่านจากตาราง)
// ตารางยังไม่ถูกสร้าง = 503 { missingTable: true } · ไม่มีคำสั่งลบหรือแก้รุ่นเก่า (ตารางก็ไม่ให้สิทธิ์)
import { createClient } from '@supabase/supabase-js'
import { verifySession } from '../api/_auth.js'
import { DEFAULT_POLICY_NUMBERS, historyEntry, validatePublishBody } from '../src/lib/valuationPolicy.js'

export const TABLE = 'valuation_policy_versions'
export const HISTORY_LIMIT = 20
const MISSING_TABLE = ['42P01', 'PGRST205']
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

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

const latestRows = (db, limit) => run(db.from(TABLE).select('*').order('version', { ascending: false }).limit(limit))

export function createValuationPolicyHandler({ authorized = verifySession, database = defaultDatabase, now = () => new Date() } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    if (!authorized(req)) return res.status(401).json({ error: 'ต้องล็อกอินก่อน' })
    const db = database()
    if (!db) return res.status(503).json({ error: 'ยังไม่ได้ตั้งค่า Supabase service role บนเซิร์ฟเวอร์' })
    try {
      if (req.method === 'GET') {
        const url = new URL(req.url || '/', 'http://assetx.local')
        const wanted = url.searchParams.get('version')
        if (wanted !== null) {
          const n = Number(wanted)
          if (!Number.isInteger(n) || n <= 0) return res.status(400).json({ error: 'เลขรุ่นไม่ถูกต้อง' })
          const row = await run(db.from(TABLE).select('*').eq('version', n).maybeSingle())
          if (!row) return res.status(404).json({ error: `ไม่พบรุ่น ${n}` })
          return res.status(200).json({ version: row })
        }
        const rows = (await latestRows(db, HISTORY_LIMIT)) || []
        return res.status(200).json({ active: rows[0] || null, history: rows.map(historyEntry), defaults: DEFAULT_POLICY_NUMBERS })
      }
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
      const body = isObject(req.body) ? req.body : {}
      if (body.action !== 'publish') return res.status(400).json({ error: 'ไม่รู้จักคำสั่งนี้' })
      const current = ((await latestRows(db, 1)) || [])[0] || null
      const checked = validatePublishBody(body, { activeVersion: current ? Number(current.version) : 0, activeNumbers: current ? current.numbers : null })
      if (!checked.ok) {
        const out = { error: checked.error }
        if (checked.problems) out.problems = checked.problems
        if (checked.conflict) { out.conflict = true; out.current = checked.current }
        if (checked.noChange) out.noChange = true
        return res.status(checked.status).json(out)
      }
      const inserted = await run(db.from(TABLE)
        .insert({ version: checked.baseVersion + 1, numbers: checked.numbers, note: checked.note, edited_by: checked.editedBy, created_at: now().toISOString() })
        .select('*').maybeSingle())
      return res.status(201).json({ active: inserted })
    } catch (error) {
      // version ซ้ำ = สองหน้าต่างประกาศพร้อมกันพอดี (UNIQUE กันไว้) — ให้โหลดใหม่แล้วดูรุ่นที่เพิ่งเกิด
      if (error?.code === '23505') return res.status(409).json({ error: 'มีคนประกาศรุ่นใหม่พร้อมกัน — โหลดใหม่แล้วตรวจอีกครั้ง', conflict: true })
      const missing = MISSING_TABLE.includes(error?.code)
      if (!missing) console.error('valuation-policy api error:', String(error?.message || 'unknown error').slice(0, 300))
      return res.status(missing ? 503 : 500).json({
        missingTable: missing || undefined,
        error: missing ? 'ยังไม่ได้ติดตั้งตารางตัวเลขนโยบาย — รัน supabase_valuation_policy.sql ใน Supabase ก่อน' : 'อ่านหรือบันทึกตัวเลขนโยบายไม่สำเร็จ กรุณาลองใหม่',
      })
    }
  }
}

export default createValuationPolicyHandler()
