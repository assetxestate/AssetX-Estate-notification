// ปฏิทินแผนโพสต์ของหน้า /marketing (โพสต์ → ปฏิทิน) — ตรรกะล้วน ไม่แตะหน้าจอและไม่แตะฐานข้อมูล
// เจ้าของขอ 1 ธ.ค. 2569: ดูได้ทั้งเดือนว่าวันไหนโพสต์คอนเทนต์อะไร หัวข้ออะไร รวมหัวข้อที่อยู่ในแผนแต่ยังไม่ได้ทำเป็นโพสต์
// แหล่งข้อมูลสองทาง: (1) แผนรายวัน research/content_plan.json (2) โพสต์ในเวิร์กสเปซ (สถานะ ภาพ คลิป เวลาที่ตั้งจริง)
// จับคู่แผนกับโพสต์ด้วยเลขคอนเทนต์ก่อน แล้วจึงใช้เลขไอเดียต้นเรื่อง · โพสต์ที่ตั้งเวลา/โพสต์แล้วแสดงตามวันจริง (ต่างจากแผน = บอกทั้งสองวัน)
// วันที่คิดตามเวลาไทยเสมอ (เวลาที่เก็บเป็น UTC หรือแบบไม่มีเขตเวลาถูกแปลงด้วย scheduledAtMs)
import { scheduledAtMs, FACEBOOK_MIN_SCHEDULE_MS } from './marketingQueue.js'
import { stripEmoji } from './captionEmoji.js'

export const KIND_LABELS = { poster: 'โปสเตอร์', video: 'วิดีโอ', offer: 'บริการ' }
// ready กับ scheduled แยกกันเพราะเป็นคนละเรื่อง: มีวันในเว็บแล้วแต่ยังไม่ได้ส่งขึ้นเพจ Facebook จะยังไม่โพสต์ให้
// (เจ้าของ 1 ธ.ค. 2569: อนุมัติแล้วโพสต์ต้องเข้าปฏิทินเป็นชิ้นที่พร้อมโพสต์)
export const STATE_LABELS = {
  planned: 'ยังไม่ได้ทำ',
  draft: 'ร่าง รอตรวจ',
  approved: 'อนุมัติแล้ว ยังไม่ตั้งเวลา',
  ready: 'พร้อมโพสต์ ยังไม่ได้ส่ง',
  scheduled: 'ตั้งเวลาบน Facebook แล้ว',
  posted: 'โพสต์แล้ว',
}
// ลำดับความคืบหน้า (ใช้เรียงและสรุป)
export const STATE_ORDER = ['planned', 'draft', 'approved', 'ready', 'scheduled', 'posted']
const TIME_ZONE = 'Asia/Bangkok'
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const pad = (n) => String(n).padStart(2, '0')

// เวลา (Date · มิลลิวินาที · สตริง ISO) → กุญแจวัน YYYY-MM-DD ตามเวลาไทย · ค่าที่อ่านไม่ได้คืน ''
export function dateKey(value, timeZone = TIME_ZONE) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const get = (type) => parts.find((p) => p.type === type)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

// เวลา HH:mm ตามเวลาไทย
export function timeLabel(ms, timeZone = TIME_ZONE) {
  if (!Number.isFinite(ms)) return ''
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms))
  return `${parts.find((p) => p.type === 'hour')?.value || '00'}:${parts.find((p) => p.type === 'minute')?.value || '00'}`
}

const isSample = (post) => String(post?.id ?? '').startsWith('sample-')
const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

// แถวแผนที่ใช้ได้: มีวันที่ถูกรูปแบบและมีหัวข้อ · ชนิดที่ไม่รู้จักถือเป็นโปสเตอร์ · วันซ้ำเก็บทุกแถว (วันเดียวมีได้หลายชิ้น)
export function planEntries(plan) {
  const rows = Array.isArray(plan?.entries) ? plan.entries : []
  return rows
    .filter((row) => row && DATE_RE.test(String(row.date || '')) && cleanText(row.title || row.hook))
    .map((row, index) => ({
      index,
      date: String(row.date),
      kind: KIND_LABELS[row.kind] ? row.kind : 'poster',
      title: cleanText(row.title || row.hook),
      hook: cleanText(row.hook),
      audience: cleanText(row.audience),
      ideaId: Number.isInteger(row.ideaId) && row.ideaId > 0 ? row.ideaId : null,
      contentNo: Number.isInteger(row.contentNo) && row.contentNo > 0 ? row.contentNo : null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index)
}

// สถานะของแถว: ไม่มีโพสต์ (หรือโพสต์ถูกพักไว้) = ยังไม่ได้ทำ
// อนุมัติแล้วและมีวัน: ส่งขึ้น Facebook แล้ว (มีรหัสโพสต์) = ตั้งเวลาบน Facebook · ยังไม่ส่ง = พร้อมโพสต์
export function itemState(post) {
  if (!post || post.status === 'archived') return 'planned'
  if (post.status === 'posted') return 'posted'
  if (['approved', 'scheduled'].includes(post.status)) {
    if (!Number.isFinite(scheduledAtMs(post.scheduledAt))) return 'approved'
    return post.facebookPostId ? 'scheduled' : 'ready'
  }
  return 'draft'
}

// วันและเวลาจริงของโพสต์: โพสต์แล้ว = เวลาที่โพสต์ (ไม่มีก็ใช้เวลาที่ตั้งไว้) · พร้อมโพสต์หรือตั้งเวลาแล้ว = เวลาที่ตั้ง · อย่างอื่นไม่มีวันจริง
export function postMoment(post) {
  const state = itemState(post)
  if (!['posted', 'scheduled', 'ready'].includes(state)) return null
  const posted = state === 'posted' ? scheduledAtMs(post.postedAt) : NaN
  const ms = Number.isFinite(posted) ? posted : scheduledAtMs(post.scheduledAt)
  if (!Number.isFinite(ms)) return null
  return { ms, key: dateKey(ms), time: timeLabel(ms) }
}

// จับคู่แผนกับโพสต์: เลขคอนเทนต์ก่อน (ตรงตัว) แล้วจึงเลขไอเดีย (ไม่นับโพสต์ที่พักไว้ · เอาชิ้นใหม่สุด) · โพสต์หนึ่งชิ้นใช้กับแถวแผนเดียว
// ร่างที่แผนอ้างด้วยเลขถูกพักไว้ (เช่น เจ้าของกด "คิดคอนเทนต์ใหม่" หรือย้อนกลับเป็นไอเดียแล้วเลือกมุมใหม่) → ใช้ร่างใหม่สุดของไอเดียเดียวกันแทน
// ไม่มีร่างใหม่ = ยังชี้ร่างที่พักไว้ เพื่อให้หน้าจอบอกว่าต้องทำใหม่
export function matchPlan(entries, posts) {
  const live = (Array.isArray(posts) ? posts : []).filter((post) => post && !isSample(post))
  const used = new Set()
  const matched = new Map()
  for (const entry of entries) {
    if (!entry.contentNo) continue
    const post = live.find((p) => p.contentNo === entry.contentNo && !used.has(p.id))
    if (post) { matched.set(entry.index, post); used.add(post.id) }
  }
  const newestFirst = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  for (const entry of entries) {
    const current = matched.get(entry.index)
    if (current && current.status !== 'archived') continue
    const ideaId = entry.ideaId || current?.ideaId
    if (!ideaId) continue
    const post = live.filter((p) => p.ideaId === ideaId && p.status !== 'archived' && !used.has(p.id)).sort(newestFirst)[0]
    if (post) { matched.set(entry.index, post); used.add(post.id) }
  }
  return { matched, used, live }
}

// เวลาโพสต์ของแผน (HH:mm) · ไม่มีหรือผิดรูป = ''
const planTimeOf = (plan) => (/^\d{2}:\d{2}$/.test(String(plan?.time || '')) ? plan.time : '')
// ช่องเวลาหนึ่งช่อง: วัน + เวลาของแผน (เวลาไทย)
const makeSlot = (date, time) => {
  const scheduledAt = `${date}T${time}`
  return { date, time, scheduledAt, ms: scheduledAtMs(scheduledAt), label: `${thaiDayLabel(date)} ${time} น.` }
}
// กุญแจวันถัดไป (บวกวันบนปฏิทิน ไม่ขึ้นกับเขตเวลา)
const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// ช่องเวลาตามแผนของโพสต์แต่ละชิ้น: รหัสโพสต์ → วันในแผน + เวลาโพสต์ของแผน + ชนิดของแถว (แผนไม่มีเวลา หรือโพสต์ไม่อยู่ในแผน = ไม่มีช่อง)
// เจ้าของ 1 ธ.ค. 2569: กดอนุมัติแล้วโพสต์ต้องเข้าปฏิทินเป็นชิ้นที่พร้อมโพสต์ ไม่ต้องใส่วันซ้ำ เพราะแผนบอกวันไว้แล้ว
export function planSlotMap(plan, posts) {
  const slots = new Map()
  const time = planTimeOf(plan)
  if (!time) return slots
  const entries = planEntries(plan)
  const { matched } = matchPlan(entries, posts)
  for (const entry of entries) {
    const post = matched.get(entry.index)
    if (!post || post.status === 'archived') continue
    slots.set(post.id, { ...makeSlot(entry.date, time), kind: entry.kind })
  }
  return slots
}

// ช่องตามแผนยังใช้ตั้งเวลาได้ไหม: ต้องอยู่ข้างหน้าอย่างน้อยเท่าที่ Facebook รับตั้งเวลา (10 นาที)
export const slotUsable = (slot, now = Date.now()) => Boolean(slot) && Number.isFinite(slot.ms) && slot.ms >= Number(now) + FACEBOOK_MIN_SCHEDULE_MS

// วันของร่างที่คนใส่วันไว้ก่อนอนุมัติ (itemState = draft): ใช้แค่กันวัน ไม่ใช่วันจริงของปฏิทิน
const pendingMoment = (post) => {
  const ms = scheduledAtMs(post.scheduledAt)
  if (!Number.isFinite(ms)) return null
  return { ms, key: dateKey(ms), time: timeLabel(ms) }
}

// วันที่ถูกใช้แล้ว: โพสต์อื่นที่มีวันจริง (พร้อมโพสต์ ตั้งเวลาบน Facebook หรือโพสต์แล้ว) → กุญแจวัน (เวลาไทย) → โพสต์นั้น
// ร่างที่ยังไม่อนุมัติแต่คนใส่วันไว้แล้วก็กันวัน (ไม่งั้นชิ้นที่อนุมัติทีหลังได้วันเดียวกัน แล้วแผนหนึ่งวันหนึ่งชิ้นพัง)
// แผนคือหนึ่งวันหนึ่งชิ้น จึงนับเป็นรายวัน ไม่ใช่รายเวลา · ร่างตัวอย่างและโพสต์ที่พักไว้ไม่นับ
export function takenDays(posts, exceptId = null) {
  const taken = new Map()
  for (const post of Array.isArray(posts) ? posts : []) {
    if (!post || isSample(post) || post.status === 'archived' || (exceptId !== null && post.id === exceptId)) continue
    const moment = postMoment(post) || pendingMoment(post)
    if (moment && !taken.has(moment.key)) taken.set(moment.key, post)
  }
  return taken
}

// วันว่างถัดไป (เจ้าของ 8 ธ.ค. 2569: ช่องตามแผนผ่านไปแล้วต้องได้วันใหม่เอง ไม่ใช่ปล่อยว่างจนต้องตั้งเวลาเองทีหลังแล้วแผนเลื่อนทั้งชุด)
// = วันแรกตั้งแต่วันนี้ (เวลาไทย) — หรือตั้งแต่วัน from ถ้าอยู่ข้างหน้ากว่า เช่น วันในแผนที่ถูกโพสต์อื่นใช้ไป จะไม่ถอยไปก่อนวันในแผน —
//   ที่เวลาของแผนยังอยู่ข้างหน้าอย่างน้อย 10 นาที และไม่มีโพสต์อื่นที่มีวันจริงในวันนั้น
// แถวแผนที่ยังไม่ได้ทำไม่กันวัน (ไม่งั้นแผนที่เต็มทุกวันจะไม่มีวันว่างเลย) → ชิ้นที่ตามมาจึงเลื่อนเป็นลูกโซ่ ต้องแก้ไฟล์แผนตาม
// คืน null เมื่อแผนไม่มีเวลา หรือหาไม่พบภายในกรอบวัน
export function nextOpenSlot(plan, posts, now = Date.now(), exceptId = null, { horizonDays = 90, from = '' } = {}) {
  const time = planTimeOf(plan)
  const today = dateKey(now)
  if (!time || !today) return null
  const taken = takenDays(posts, exceptId)
  let key = DATE_RE.test(String(from || '')) && from > today ? from : today
  for (let i = 0; i < horizonDays; i += 1) {
    const slot = makeSlot(key, time)
    if (slotUsable(slot, now) && !taken.has(key)) return slot
    key = addDays(key, 1)
  }
  return null
}

// วันที่ใส่ให้ตอนอนุมัติ: โพสต์ที่อยู่ในแผนและยังไม่มีวัน ได้วันและเวลาตามแผน
// usable = false เมื่อช่องนั้นผ่านไปแล้ว/ใกล้เกินไป (reason.kind = 'passed') หรือวันนั้นมีโพสต์อื่นที่มีวันจริงอยู่แล้ว (reason.kind = 'taken')
//   → fallback = วันว่างถัดไปที่เวลาของแผน (null เมื่อหาไม่พบ) ให้ผู้เรียกใส่แทน พร้อมเหตุผล (scheduleNoteFor)
// คืน null เมื่อโพสต์มีวันอยู่แล้ว (คนเลือกเอง ระบบไม่ทับ) หรือโพสต์ไม่อยู่ในแผน
export function approvalSchedule(post, plan, posts, now = Date.now()) {
  if (!post || cleanText(post.scheduledAt)) return null
  const slot = planSlotMap(plan, posts).get(post.id)
  if (!slot) return null
  const occupant = takenDays(posts, post.id).get(slot.date) || null
  const passed = !slotUsable(slot, now)
  if (!passed && !occupant) return { ...slot, usable: true, reason: null, fallback: null }
  const reason = passed ? { kind: 'passed' } : { kind: 'taken', contentNo: Number.isInteger(occupant.contentNo) ? occupant.contentNo : null }
  return { ...slot, usable: false, reason, fallback: nextOpenSlot(plan, posts, now, post.id, { from: slot.date }) }
}

// ข้อความเหตุผลที่ระบบใช้วันว่างถัดไป (เก็บไว้ที่ scheduleNote ของโพสต์ และแสดงบนการ์ด/ปุ่ม) · ช่องที่ยังใช้ได้หรือไม่มีวันว่าง = ''
export function scheduleNoteFor(pick) {
  if (!pick || pick.usable || !pick.fallback) return ''
  const why = pick.reason?.kind === 'taken'
    ? `มี${pick.reason.contentNo ? ` #${pick.reason.contentNo} ` : 'โพสต์อื่น'}อยู่แล้ว`
    : 'ผ่านไปแล้ว'
  return `วันในแผน (${pick.label}) ${why} · ระบบใช้วันว่างถัดไป ${pick.fallback.label}`
}

// ด่านก่อนส่งขึ้น Facebook ของโพสต์ที่อยู่ในแผน (1 ธ.ค. 2569 #56 ถูกตั้งเวลา 10:59 แทนเวลาของแผนโดยไม่มีใครทัก — ห้ามเอาออก แม้ตอนระบบส่งเองหลังอนุมัติ)
// คืน null = ส่งได้โดยไม่ต้องถาม (ไม่อยู่ในแผน หรือเวลาตรงกับแผน) · ไม่งั้นบอกว่าต้องถามเรื่องอะไร:
//   mismatch       = มีวันแต่ไม่ตรงกับแผน และไม่ใช่วันที่ระบบเลือก
//   fallback       = วันที่ระบบเลือกเป็นวันว่างถัดไปแทนช่องตามแผน (scheduleSource = 'next-open') — ยืนยันวันที่ไม่ตรงแผนก่อนส่ง
//   noDate         = ไม่มีวันทั้งที่ช่องตามแผนยังใช้ได้ (กดส่ง = โพสต์ทันที)
//   noDateFallback = ไม่มีวัน ช่องตามแผนผ่านไปแล้ว แต่มีวันว่างถัดไปให้ใช้ (กดส่ง = โพสต์ทันที)
//   noDateNoSlot   = ไม่มีวัน ช่องตามแผนผ่านไปแล้ว และไม่พบวันว่างในกรอบ 90 วัน (กดส่ง = โพสต์ทันที · ต้องใส่วันเอง) — ไม่มีวัน = ต้องถามเสมอ ไม่คืน null
export function sendGuard(post, plan, posts, now = Date.now()) {
  if (!post) return null
  const slot = planSlotMap(plan, posts).get(post.id)
  if (!slot) return null
  const chosen = cleanText(post.scheduledAt).slice(0, 16)
  if (chosen) {
    if (chosen === slot.scheduledAt) return null
    if (post.scheduleSource === 'next-open') return { kind: 'fallback', slot, chosen }
    return { kind: 'mismatch', slot, chosen }
  }
  if (slotUsable(slot, now)) return { kind: 'noDate', slot }
  const fallback = nextOpenSlot(plan, posts, now, post.id, { from: slot.date })
  return fallback ? { kind: 'noDateFallback', slot, fallback } : { kind: 'noDateNoSlot', slot }
}

// ภาพของโพสต์: ผูกด้วย mediaAssetId ก่อน ไม่มีจึงดูภาพที่อ้างถึงโพสต์นี้ — กติกาเดียวกับ findMediaForPost ของหน้า /marketing
// คืนรหัสของภาพ ('' = ไม่มี) · หน้าจอเอารหัสไปหารูปเอง ตรรกะส่วนนี้ไม่แตะเนื้อรูป
export function mediaIdFor(post, mediaAssets = []) {
  if (!post) return ''
  const list = (Array.isArray(mediaAssets) ? mediaAssets : []).filter(Boolean)
  const found = (post.mediaAssetId ? list.find((asset) => asset.id === post.mediaAssetId) : null)
    || list.find((asset) => String(asset.postId || asset.briefId || '') === String(post.id))
  return found ? String(found.id) : ''
}

const firstLine = (caption) => cleanText(stripEmoji(String(caption || '')).split('\n').map((l) => l.trim()).find(Boolean) || '')
const hasClip = (post) => Boolean(post?.clip?.path)
// ชนิดของโพสต์ที่ไม่อยู่ในแผน: มีคลิป = วิดีโอ ไม่งั้นโปสเตอร์
const kindOfPost = (post) => (hasClip(post) ? 'video' : 'poster')

function buildItem({ entry = null, post = null, todayKey, planTime, mediaAssets = null }) {
  const state = itemState(post)
  const moment = post ? postMoment(post) : null
  const kind = entry?.kind || kindOfPost(post)
  const planDate = entry?.date || ''
  const key = moment?.key || planDate
  const usePost = post && post.status !== 'archived'
  // ส่งรายการภาพมา = ดูว่าภาพยังอยู่จริง · ไม่ส่ง (เทสต์/ผู้เรียกอื่น) = เชื่อรหัสที่ผูกไว้กับโพสต์
  const mediaId = usePost ? (Array.isArray(mediaAssets) ? mediaIdFor(post, mediaAssets) : String(post.mediaAssetId || '')) : ''
  const notes = []
  if (post?.status === 'archived') notes.push('ร่างเดิมถูกพักไว้ ต้องทำใหม่')
  if (usePost && state !== 'posted') {
    if (kind === 'video' && !hasClip(post)) notes.push('ยังไม่แนบคลิป')
    if (kind !== 'video' && !mediaId) notes.push('ยังไม่มีภาพ')
  }
  if (moment && planDate && moment.key !== planDate) notes.push(`แผนเดิมวันที่ ${Number(planDate.slice(8))}`)
  if (!moment && planDate && todayKey && planDate < todayKey) notes.push('เลยวันในแผนแล้ว')
  return {
    id: entry ? `plan-${entry.index}` : `post-${post.id}`,
    key,
    planDate,
    planned: Boolean(entry),
    kind,
    kindLabel: KIND_LABELS[kind],
    state,
    stateLabel: STATE_LABELS[state],
    title: usePost ? cleanText(post.title) || entry?.title || '' : entry?.title || '',
    hook: usePost ? firstLine(post.caption) || entry?.hook || '' : entry?.hook || '',
    // แคปชั่นเต็มของโพสต์ (ตามที่บันทึกไว้ รวมอีโมจิ) ให้หน้าจอแสดงตัวอย่าง · แถวแผนที่ยังไม่มีโพสต์ = ว่าง
    caption: usePost ? String(post.caption || '').trim() : '',
    audience: entry?.audience || '',
    time: moment?.time || planTime,
    contentNo: usePost && Number.isInteger(post.contentNo) ? post.contentNo : null,
    ideaId: entry?.ideaId || (usePost ? post.ideaId || null : null),
    postId: usePost ? post.id : null,
    platformScheduled: Boolean(usePost && state === 'scheduled'),
    mediaId,
    hasImage: Boolean(mediaId),
    hasClip: usePost ? hasClip(post) : false,
    notes,
  }
}

// สร้างข้อมูลของหนึ่งเดือน · month = 0–11 · today = วันอ้างอิง (ทดสอบส่งค่าคงที่)
// mediaAssets = รายการภาพของเวิร์กสเปซ (ไม่ส่ง = ดูจากรหัสภาพที่ผูกกับโพสต์อย่างเดียว)
export function buildCalendar({ plan = null, posts = [], mediaAssets = null, year, month, today = new Date() } = {}) {
  const todayKey = dateKey(today)
  const monthKey = `${year}-${pad(month + 1)}`
  const planTime = /^\d{2}:\d{2}$/.test(String(plan?.time || '')) ? plan.time : ''
  const entries = planEntries(plan)
  const { matched, used, live } = matchPlan(entries, posts)

  const items = entries.map((entry) => buildItem({ entry, post: matched.get(entry.index) || null, todayKey, planTime, mediaAssets }))
  // โพสต์ที่มีวันจริงแต่ไม่อยู่ในแผน (ตั้งเวลาหรือโพสต์เอง)
  for (const post of live) {
    if (used.has(post.id) || !postMoment(post)) continue
    items.push(buildItem({ post, todayKey, planTime, mediaAssets }))
  }

  const dayCount = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const days = Array.from({ length: dayCount }, (_, i) => {
    const day = i + 1
    const key = `${monthKey}-${pad(day)}`
    return { key, day, weekday: new Date(Date.UTC(year, month, day)).getUTCDay(), isToday: key === todayKey, isPast: Boolean(todayKey) && key < todayKey, items: [], movedTo: [] }
  })
  const byKey = new Map(days.map((d) => [d.key, d]))
  for (const item of items) {
    byKey.get(item.key)?.items.push(item)
    // ชิ้นที่ถูกย้ายวัน: วันในแผนเดิมบอกว่าย้ายไปวันไหน (ไม่ให้เข้าใจว่าวันนั้นว่าง)
    if (item.planDate && item.planDate !== item.key) byKey.get(item.planDate)?.movedTo.push({ id: item.id, title: item.title, contentNo: item.contentNo, to: item.key })
  }
  for (const d of days) d.items.sort((a, b) => String(a.time).localeCompare(String(b.time)) || a.id.localeCompare(b.id))

  const inMonth = items.filter((item) => item.key.startsWith(monthKey))
  const plannedInMonth = inMonth.filter((item) => item.planned)
  const summary = { total: plannedInMonth.length, unplanned: inMonth.length - plannedInMonth.length, needs: inMonth.filter((item) => item.notes.some((n) => /ยังไม่|เลยวัน|ต้องทำใหม่/.test(n))).length }
  for (const state of STATE_ORDER) summary[state] = plannedInMonth.filter((item) => item.state === state).length
  // ชิ้นถัดไปที่ยังไม่ได้โพสต์ (นับจากวันนี้ · ทั้งแผน ไม่เฉพาะเดือนที่เปิดดู)
  const next = items.filter((item) => item.state !== 'posted' && item.key >= todayKey).sort((a, b) => a.key.localeCompare(b.key) || String(a.time).localeCompare(String(b.time)))[0] || null
  // ร่างรอตรวจที่ไม่อยู่ในแผน (ไม่มีวัน จึงไม่ขึ้นปฏิทิน)
  const offPlanDrafts = live.filter((post) => !used.has(post.id) && itemState(post) === 'draft').length

  return { year, month, monthKey, todayKey, time: planTime, leading: days[0].weekday, days, summary, next, offPlanDrafts, hasPlan: plannedInMonth.length > 0 }
}

// ข้อความวันที่แบบไทยสั้น ๆ จากกุญแจวัน เช่น "พฤ. 3 ธ.ค."
const WEEKDAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.']
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
export function thaiDayLabel(key) {
  if (!DATE_RE.test(String(key || ''))) return ''
  const [y, m, d] = key.split('-').map(Number)
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`
}
export const WEEKDAY_LABELS = WEEKDAYS
