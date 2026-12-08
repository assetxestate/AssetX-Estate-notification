// ผลตรวจสถานะโพสต์จริงบน Facebook (server/marketing-facebook.js checkFacebookPost) → ข้อความไทย + ค่าที่บันทึกลงการ์ด
// เจ้าของถาม 10 พ.ย. 2569: #32 ตั้งเวลาไว้ 11:30 (ตอนแอป Meta ยังไม่เผยแพร่) แต่ไม่ขึ้นหน้าเพจเลย — ระบบเดิมรู้แค่ "ส่งให้ Facebook แล้ว"
// ปุ่ม "ส่งใหม่อีกครั้ง" เปิดเฉพาะเมื่อผลตรวจยืนยันว่าโพสต์ไม่ได้ขึ้นจริง (กันโพสต์ซ้ำ) · รหัสโพสต์เดิมเก็บไว้ใน facebookPreviousPostIds (ไม่ลบประวัติ)
// ไฟล์นี้ต้องไม่ import ของ node (หน้าเว็บ import ตรง)

export const RESENDABLE_STATES = ['stuck', 'photo_only', 'not_found']

const thaiTime = (iso) => {
  const t = new Date(iso || '')
  return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

// เวลาแบบที่หน้าเว็บเก็บในโพสต์ (YYYY-MM-DDTHH:mm ตามเวลาไทย ไม่มีเขตเวลา) จากเวลา ISO ที่ Facebook ตอบมา
const bangkokLocal = (iso) => {
  const t = new Date(iso || '')
  if (Number.isNaN(t.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t)
  const get = (type) => parts.find((p) => p.type === type)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

// post = โพสต์ที่กำลังตรวจ (ไม่ส่งก็ได้) ใช้บอกว่าเวลาบน Facebook ต่างจากที่หน้าเว็บจำไว้หรือไม่
export function facebookCheckSummary(check = {}, { now = new Date(), post = null } = {}) {
  const state = String(check.state || 'exists')
  const record = { state, checkedAt: now.toISOString(), ...(check.permalink ? { permalink: check.permalink } : {}) }
  const base = { facebookCheck: record, ...(check.permalink ? { facebookPermalink: check.permalink } : {}) }
  const when = thaiTime(check.scheduledAt)
  switch (state) {
    case 'published':
      return {
        tone: 'success',
        message: `Facebook เผยแพร่แล้ว${thaiTime(check.createdTime) ? ` (${thaiTime(check.createdTime)})` : ''} · ลองเปิดในหน้าต่างไม่ระบุตัวตนเพื่อดูว่าคนอื่นเห็น`,
        patch: { ...base, status: 'posted', postedAt: check.createdTime || now.toISOString(), publishError: '' },
      }
    case 'scheduled': {
      // เวลาบน Facebook คือเวลาที่จะโพสต์จริง: ถ้าคนไปแก้เวลาใน Meta Business Suite ให้รายการและปฏิทินของหน้าเว็บตามเวลานั้น
      // (เจ้าของ 1 ธ.ค. 2569: ตั้งเวลา #56 ผิดชั่วโมง แล้วแก้ที่ Facebook โดยตรง หน้าเว็บยังค้างเวลาเดิม)
      const local = bangkokLocal(check.scheduledAt)
      const moved = Boolean(local && post?.scheduledAt && local !== String(post.scheduledAt).slice(0, 16))
      return {
        tone: 'success',
        message: `Facebook ตั้งเวลาไว้แล้ว ยังไม่ถึงเวลาเผยแพร่${when ? ` (${when})` : ''}${moved ? ' · เวลาในเว็บถูกปรับให้ตรงกับ Facebook แล้ว' : ''}`,
        // เวลาถูกแก้ที่ Facebook = คนตั้งเอง (manual): เหตุผล "วันว่างถัดไป" ที่จดไว้ใช้กับเวลาใหม่ไม่ได้แล้ว จึงล้างทิ้ง
        patch: local ? { ...base, scheduledAt: local, facebookScheduledAt: check.scheduledAt, ...(moved ? { scheduleSource: 'manual', scheduleNote: '' } : {}) } : base,
      }
    }
    case 'stuck':
      return {
        tone: 'warn',
        message: `เลยเวลาที่ตั้งไว้${when ? ` (${when})` : ''} แต่ Facebook ยังไม่เผยแพร่ · ลบโพสต์นี้ใน Meta Business Suite (เนื้อหา → ตั้งเวลาไว้) แล้วกด "ส่งใหม่อีกครั้ง"`,
        patch: base,
      }
    case 'hidden':
      return { tone: 'warn', message: 'โพสต์ถูกซ่อนจากหน้าเพจ · เปิดใน Meta Business Suite แล้วเลิกซ่อน', patch: base }
    case 'photo_only':
      return { tone: 'warn', message: 'Facebook มีรูปนี้ แต่ไม่มีโพสต์บนหน้าเพจ (ตั้งเวลาไม่สำเร็จ) · กด "ส่งใหม่อีกครั้ง" ได้', patch: base }
    case 'not_found':
      return { tone: 'warn', message: 'Facebook ไม่พบโพสต์นี้ (โพสต์ไม่สำเร็จ หรือถูกลบไปแล้ว) · กด "ส่งใหม่อีกครั้ง" ได้', patch: base }
    default:
      return { tone: 'warn', message: 'พบโพสต์บน Facebook แต่อ่านสถานะละเอียดไม่ได้ · เปิดดูที่หน้าเพจ', patch: base }
  }
}

export function canResendFacebookPost(post = {}) {
  return /facebook/i.test(String(post.channel || '')) && Boolean(post.facebookPostId) && RESENDABLE_STATES.includes(post.facebookCheck?.state)
}

// คืนการ์ดไปแท็บ ร่าง ให้แก้และตรวจใหม่ก่อนส่งอีกรอบ (ไม่มีเวลา) · เก็บรหัสโพสต์เดิมไว้เป็นประวัติ
// (เดิมคืนเป็น "อนุมัติแล้ว" ในคิว แต่คิวแก้แคปชั่นไม่ได้ — เจ้าของอยากเติมอีโมจิให้ #32 ก่อนส่งใหม่ 10 พ.ย. 2569)
export function resendFacebookPatch(post = {}) {
  if (!canResendFacebookPost(post)) return null
  const previous = Array.isArray(post.facebookPreviousPostIds) ? post.facebookPreviousPostIds : []
  return {
    status: 'pending',
    reviewStatus: 'needs_edit',
    scheduledAt: '',
    postedAt: '',
    facebookPostId: '',
    facebookMediaType: '',
    facebookScheduledAt: '',
    facebookPermalink: '',
    facebookCheck: null,
    publishError: '',
    facebookPreviousPostIds: [...previous, { id: post.facebookPostId, state: post.facebookCheck.state, checkedAt: post.facebookCheck.checkedAt || '' }],
  }
}
