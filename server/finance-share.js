// ลิงก์ชั่วคราวให้ผู้จัดการดูหน้าสรุปรายได้สุทธิโดยไม่ล็อกอิน — API ฝั่งเซิร์ฟเวอร์ (เจ้าของสั่ง 14 ธ.ค. 2569)
// ที่เก็บ: bucket ปิด finance-snapshots โฟลเดอร์ shares/<รหัส>/ (ไม่มีตาราง ไม่ต้องรัน SQL)
//   share.json    ก้อนรายงานแช่แข็ง + วันหมดอายุ + แฮชของ PIN (ไม่เก็บ PIN จริง)   เขียนครั้งเดียว
//   revoked.json  เจ้าของยกเลิกลิงก์                                                 เขียนครั้งเดียว
//   fail-<เวลา>-<สุ่ม>.json  ใส่ PIN ผิดหนึ่งครั้งต่อไฟล์ — นับจากรายชื่อไฟล์ ครบ MAX_PIN_ATTEMPTS = ล็อก
// ห้ามเขียนทับไฟล์ใน bucket (ที่เก็บไฟล์แคชไฟล์ที่ถูกเขียนทับได้ถึง 1 ชั่วโมง) สถานะทุกอย่างจึงเป็นไฟล์ใหม่ และอ่านสถานะจากรายชื่อไฟล์ในโฟลเดอร์
// เส้นทาง: GET  /api/finance-share?token=<รหัส>        สาธารณะ · สถานะของลิงก์ (ไม่มีรายงาน)
//          GET  /api/finance-share?list=1               ล็อกอิน · รายการลิงก์ที่เคยสร้าง (ไม่มี PIN ไม่มีรายงาน)
//          POST /api/finance-share { action: 'open', token, pin }      สาธารณะ · ตรวจ PIN แล้วคืนก้อนรายงาน
//          POST /api/finance-share { action: 'create', model, days, label }   ล็อกอิน · สร้างลิงก์ คืน token + PIN ครั้งเดียว
//          POST /api/finance-share { action: 'revoke', token }         ล็อกอิน · ยกเลิกลิงก์
//          POST /api/finance-share { action: 'preview', token }        ล็อกอิน · เจ้าของดูก้อนรายงานในลิงก์โดยไม่ใส่ PIN (เจ้าของขอ 16 ธ.ค. 2569)
//                                                                       ไม่เขียนไฟล์ fail-* ไม่แตะจำนวนครั้งที่ผู้จัดการเหลือ · ดูได้ทุกสถานะ (หมดอายุ/ยกเลิก/ล็อก)
// ห้าม log รหัสในลิงก์ PIN หรือเนื้อรายงาน (มีชื่อลูกค้าและยอดเงิน)
import { createClient } from '@supabase/supabase-js'
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { verifySession } from '../api/_auth.js'
import { FINANCE_BUCKET } from './finance.js'
import {
  MAX_PIN_ATTEMPTS, PIN_LENGTH, attemptsLeft, cleanLabel, describeReportOptions, expiresAtFrom, isValidPin, isValidToken, shareDays, shareStatus, validateReportModel,
} from '../src/lib/financeShare.js'

export const SHARE_FOLDER = 'shares'
export const SHARE_FILE = 'share.json'
export const REVOKED_FILE = 'revoked.json'
export const LIST_LIMIT = 40

function defaultDatabase() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null
}

export function pinHash(token, pin) {
  return createHash('sha256').update(`${token}:${pin}`).digest('hex')
}

export function newToken(random = randomBytes) {
  return random(24).toString('base64url')   // 32 ตัวอักษร เดาไม่ได้
}

export function newPin(rand = randomInt) {
  return String(rand(0, 10 ** PIN_LENGTH)).padStart(PIN_LENGTH, '0')
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8')
  const y = Buffer.from(String(b || ''), 'utf8')
  return x.length === y.length && timingSafeEqual(x, y)
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

async function uploadJson(storage, path, body) {
  const { error } = await storage.upload(path, Buffer.from(JSON.stringify(body)), { contentType: 'application/json', upsert: false, cacheControl: '0' })
  return error || null
}

// อ่านสถานะของลิงก์หนึ่งลิงก์จากรายชื่อไฟล์ในโฟลเดอร์ + ตัว share.json
export async function readShare(db, token) {
  const storage = db.storage.from(FINANCE_BUCKET)
  const folder = `${SHARE_FOLDER}/${token}`
  const listed = await storage.list(folder, { limit: 200 })
  if (listed.error) throw listed.error
  const names = (listed.data || []).map((f) => f.name)
  if (!names.includes(SHARE_FILE)) return { missing: true }
  const downloaded = await storage.download(`${folder}/${SHARE_FILE}`)
  if (downloaded.error) throw downloaded.error
  const text = typeof downloaded.data?.text === 'function' ? await downloaded.data.text() : String(downloaded.data || '')
  let share
  try { share = JSON.parse(text) } catch { return { missing: true } }
  if (!isObject(share) || !isObject(share.model)) return { missing: true }
  return {
    missing: false,
    share,
    revoked: names.includes(REVOKED_FILE),
    fails: names.filter((n) => n.startsWith('fail-')).length,
  }
}

function publicStatus(found, now) {
  if (found.missing) return { status: 'missing' }
  const status = shareStatus({ expires_at: found.share.expires_at, revoked: found.revoked, fails: found.fails }, now)
  return { status, expires_at: found.share.expires_at, attemptsLeft: attemptsLeft(found.fails) }
}

export function createFinanceShareHandler({ authorized = verifySession, database = defaultDatabase, now = () => Date.now(), token = newToken, pin = newPin, random = randomBytes } = {}) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const url = new URL(req.url || '/', 'http://assetx.local')
    const method = req.method || 'GET'
    if (method !== 'GET' && method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' })
    const body = method === 'POST' && isObject(req.body) ? req.body : {}
    const action = method === 'GET' ? (url.searchParams.get('list') ? 'list' : url.searchParams.has('token') ? 'status' : '') : String(body.action || '')
    const isPublic = action === 'status' || action === 'open'
    if (!isPublic && !authorized(req)) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' })

    // ตรวจรูปแบบรหัสก่อนแตะที่เก็บ — รหัสผิดรูปไม่ต้องไปถามที่เก็บ
    if (action === 'status' || action === 'open' || action === 'revoke' || action === 'preview') {
      const t = method === 'GET' ? url.searchParams.get('token') : body.token
      if (!isValidToken(t)) {
        if (action === 'status') return res.status(200).json({ status: 'missing' })
        return res.status(404).json({ error: 'ไม่พบลิงก์นี้', status: 'missing' })
      }
    }

    const db = database()
    if (!db) return res.status(503).json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูลฝั่งเซิร์ฟเวอร์' })
    const storage = db.storage.from(FINANCE_BUCKET)

    try {
      if (action === 'status') {
        const found = await readShare(db, url.searchParams.get('token'))
        return res.status(200).json(publicStatus(found, now()))
      }

      if (action === 'open') {
        const t = body.token
        if (!isValidPin(body.pin)) return res.status(400).json({ error: `กรุณาใส่รหัสเข้าใช้งาน ${PIN_LENGTH} หลัก`, status: 'active' })
        const found = await readShare(db, t)
        const info = publicStatus(found, now())
        if (info.status === 'missing') return res.status(404).json({ error: 'ไม่พบลิงก์นี้', status: 'missing' })
        if (info.status !== 'active') return res.status(info.status === 'locked' ? 423 : 410).json({ error: 'เปิดลิงก์ไม่ได้', status: info.status })
        if (!safeEqualHex(found.share.pin_hash, pinHash(t, body.pin))) {
          const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-')
          await uploadJson(storage, `${SHARE_FOLDER}/${t}/fail-${stamp}-${random(3).toString('hex')}.json`, { at: new Date(now()).toISOString() })
          const left = attemptsLeft(found.fails + 1)
          return res.status(left > 0 ? 401 : 423).json({ error: 'รหัสเข้าใช้งานไม่ถูกต้อง', status: left > 0 ? 'wrong-pin' : 'locked', attemptsLeft: left })
        }
        return res.status(200).json({ status: 'active', model: found.share.model, expires_at: found.share.expires_at, created_at: found.share.created_at })
      }

      if (action === 'create') {
        const check = validateReportModel(body.model)
        if (!check.ok) return res.status(400).json({ error: check.error })
        const days = shareDays(body.days)
        const t = token()
        const p = pin()
        const createdAt = new Date(now()).toISOString()
        const share = {
          version: 1,
          token: t,
          created_at: createdAt,
          expires_at: expiresAtFrom(now(), days),
          days,
          label: cleanLabel(body.label),
          pin_hash: pinHash(t, p),
          model: body.model,
        }
        const error = await uploadJson(storage, `${SHARE_FOLDER}/${t}/${SHARE_FILE}`, share)
        if (error) return res.status(500).json({ error: 'บันทึกลิงก์ไม่สำเร็จ กรุณาลองใหม่' })
        return res.status(200).json({ token: t, pin: p, expires_at: share.expires_at, created_at: createdAt, days, label: share.label })
      }

      if (action === 'revoke') {
        const t = body.token
        const found = await readShare(db, t)
        if (found.missing) return res.status(404).json({ error: 'ไม่พบลิงก์นี้' })
        if (!found.revoked) {
          const error = await uploadJson(storage, `${SHARE_FOLDER}/${t}/${REVOKED_FILE}`, { at: new Date(now()).toISOString() })
          if (error && !/already exists|duplicate/i.test(String(error.message || ''))) return res.status(500).json({ error: 'ยกเลิกลิงก์ไม่สำเร็จ กรุณาลองใหม่' })
        }
        return res.status(200).json({ ok: true, status: 'revoked' })
      }

      if (action === 'preview') {
        const found = await readShare(db, body.token)
        if (found.missing) return res.status(404).json({ error: 'ไม่พบลิงก์นี้', status: 'missing' })
        const info = publicStatus(found, now())
        return res.status(200).json({ status: info.status, model: found.share.model, expires_at: found.share.expires_at, created_at: found.share.created_at, label: found.share.label || '' })
      }

      if (action === 'list') {
        const listed = await storage.list(SHARE_FOLDER, { limit: 500 })
        if (listed.error) {
          const msg = String(listed.error?.message || '').toLowerCase()
          if (msg.includes('bucket not found')) return res.status(200).json({ shares: [] })
          throw listed.error
        }
        const tokens = (listed.data || []).map((f) => f.name).filter((n) => isValidToken(n))
        const shares = []
        for (const t of tokens.slice(0, LIST_LIMIT)) {
          const found = await readShare(db, t)
          if (found.missing) continue
          shares.push({
            token: t,
            label: found.share.label || '',
            created_at: found.share.created_at,
            expires_at: found.share.expires_at,
            period: found.share.model?.periodLabel || '',
            options: describeReportOptions(found.share.model).text,   // ตัวเลือกที่ลิงก์นี้แช่แข็งไว้ ให้เจ้าของเทียบกับหน้าปัจจุบัน (15 ธ.ค. 2569)
            net: typeof found.share.model?.totals?.net === 'number' ? found.share.model.totals.net : null,
            status: shareStatus({ expires_at: found.share.expires_at, revoked: found.revoked, fails: found.fails }, now()),
            attemptsLeft: attemptsLeft(found.fails),
          })
        }
        shares.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        return res.status(200).json({ shares, truncated: tokens.length > LIST_LIMIT, maxAttempts: MAX_PIN_ATTEMPTS })
      }

      return res.status(400).json({ error: 'คำขอไม่ถูกต้อง' })
    } catch (error) {
      console.error('finance-share api error:', error?.message || error)
      return res.status(500).json({ error: 'เซิร์ฟเวอร์ขัดข้อง กรุณาลองใหม่' })
    }
  }
}

export default createFinanceShareHandler()
