// สรุปรายได้สุทธิ (หน้า /finance) — API ฝั่งเซิร์ฟเวอร์
// ให้เฉพาะคนที่ล็อกอินแอป AssetX (session cookie) · อ่านอย่างเดียว
// GET /api/finance → { snapshot: {...} | null, reason?: 'bucket' | 'empty' }
// สำเนาข้อมูล FlowAccount (ใบเสร็จ · เอกสารค่าใช้จ่าย · งบกำไรขาดทุน) อยู่ใน bucket ปิด finance-snapshots โฟลเดอร์ snapshots/
// ไฟล์ละหนึ่งรอบซิงก์ ชื่อไฟล์คือเวลา (ไม่เขียนทับ — ที่เก็บไฟล์แคชไฟล์ที่ถูกเขียนทับได้ถึง 1 ชั่วโมง) อ่านไฟล์ชื่อมากสุด
// คนเขียน: Claude ผ่าน scripts/finance-sync.mjs (service role) หลังดึงข้อมูลจาก FlowAccount · เบราว์เซอร์ไม่แตะ bucket ตรง
// ไม่มีตาราง ไม่ต้องรัน SQL · ยังไม่มี bucket/ไฟล์ = snapshot null หน้าเว็บบอกให้สั่ง Claude ซิงก์
import { createClient } from '@supabase/supabase-js'
import { verifySession } from '../api/_auth.js'

export const FINANCE_BUCKET = 'finance-snapshots'
export const SNAPSHOT_FOLDER = 'snapshots'

function defaultDatabase() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null
}

function isBucketMissing(error) {
  const msg = String(error?.message || error || '').toLowerCase()
  return msg.includes('bucket not found') || error?.statusCode === '404' || error?.status === 404
}

// อ่านสำเนาล่าสุด: { snapshot, reason } — reason 'bucket' = ยังไม่มี bucket · 'empty' = ยังไม่มีไฟล์
export async function readLatestSnapshot(db) {
  const storage = db.storage.from(FINANCE_BUCKET)
  const listed = await storage.list(SNAPSHOT_FOLDER, { limit: 1000, sortBy: { column: 'name', order: 'desc' } })
  if (listed.error) {
    if (isBucketMissing(listed.error)) return { snapshot: null, reason: 'bucket' }
    throw listed.error
  }
  const files = (listed.data || []).map((f) => f.name).filter((n) => /\.json$/i.test(n)).sort()
  if (files.length === 0) return { snapshot: null, reason: 'empty' }
  const latest = files[files.length - 1]
  const downloaded = await storage.download(`${SNAPSHOT_FOLDER}/${latest}`)
  if (downloaded.error) throw downloaded.error
  const text = typeof downloaded.data?.text === 'function' ? await downloaded.data.text() : String(downloaded.data || '')
  const snapshot = JSON.parse(text)
  return { snapshot, reason: '', file: latest }
}

export function createFinanceHandler({ authorized = verifySession, database = defaultDatabase } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (!authorized(req)) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' })
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method Not Allowed' })
    const db = database()
    if (!db) return res.status(503).json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูลฝั่งเซิร์ฟเวอร์' })
    try {
      const { snapshot, reason, file } = await readLatestSnapshot(db)
      return res.status(200).json({ snapshot, reason: reason || '', file: file || '', bucket: FINANCE_BUCKET })
    } catch (error) {
      console.error('finance api error:', error?.message || error)
      return res.status(500).json({ error: 'อ่านสำเนาข้อมูล FlowAccount ไม่สำเร็จ กรุณาลองใหม่' })
    }
  }
}

export default createFinanceHandler()
