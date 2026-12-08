import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { approvalSchedule, buildCalendar, dateKey, itemState, matchPlan, mediaIdFor, nextOpenSlot, planEntries, planSlotMap, postMoment, scheduleNoteFor, sendGuard, slotUsable, takenDays, thaiDayLabel, KIND_LABELS, STATE_LABELS, STATE_ORDER } from './contentCalendar.js'

const PLAN = {
  time: '19:00',
  entries: [
    { date: '2026-12-03', kind: 'poster', ideaId: 111, contentNo: 57, audience: 'คนที่ยังผ่อนบ้าน', title: 'ติดจำนอง', hook: 'ผ่อนบ้านยังไม่หมด' },
    { date: '2026-12-04', kind: 'video', ideaId: 113, audience: 'คนที่มีคนรับปาก', title: 'ห้ามโอน', hook: 'มีคนบอกว่า' },
    { date: '2026-12-05', kind: 'poster', ideaId: 73, title: 'ปากเปล่า', hook: 'คำพูดนี้' },
    { date: '2026-12-08', kind: 'poster', ideaId: 116, title: 'ชื่อพ่อแม่', hook: 'พ่อเสียแล้ว' },
    { date: '2026-12-06', kind: 'offer', title: 'รับขายฝากทุกประเภททรัพย์', hook: 'รับขายฝากบ้าน คอนโด' },
    { date: 'ไม่ใช่วันที่', kind: 'poster', title: 'ถูกทิ้ง' },
    { date: '2026-12-09', kind: 'ชนิดแปลก', title: 'ชนิดไม่รู้จัก' },
  ],
}
const TODAY = new Date('2026-12-04T03:00:00Z') // 4 ธ.ค. 10:00 น. เวลาไทย

const post = (over) => ({ id: over.contentNo, status: 'pending', title: `โพสต์ ${over.contentNo}`, caption: 'บรรทัดแรก\nบรรทัดสอง', createdAt: '2026-12-01T08:00:00Z', ...over })

test('dateKey: คิดวันตามเวลาไทย · ค่าที่อ่านไม่ได้คืนค่าว่าง', () => {
  assert.equal(dateKey('2026-12-02T12:00:00Z'), '2026-12-02')
  assert.equal(dateKey('2026-12-02T18:30:00Z'), '2026-12-03', 'หลัง 17:00 UTC เป็นวันถัดไปของไทย')
  assert.equal(dateKey('ไม่ใช่วันที่'), '')
  assert.equal(thaiDayLabel('2026-12-03'), 'พฤ. 3 ธ.ค.')
  assert.equal(thaiDayLabel(''), '')
})

test('planEntries: ทิ้งแถวที่วันที่ผิด · ชนิดไม่รู้จักเป็นโปสเตอร์ · เรียงตามวัน', () => {
  const rows = planEntries(PLAN)
  assert.equal(rows.length, 6)
  assert.deepEqual(rows.map((r) => r.date), ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-08', '2026-12-09'])
  assert.equal(rows.at(-1).kind, 'poster')
  assert.deepEqual(planEntries(null), [])
  assert.deepEqual(planEntries({ entries: 'ผิดรูป' }), [])
})

test('itemState / postMoment: สถานะจากโพสต์ · เวลาที่ตั้งแบบไม่มีเขตเวลาถือเป็นเวลาไทย', () => {
  assert.equal(itemState(null), 'planned')
  assert.equal(itemState({ status: 'archived' }), 'planned')
  assert.equal(itemState({ status: 'needs_edit' }), 'draft')
  assert.equal(itemState({ status: 'approved' }), 'approved')
  assert.equal(itemState({ status: 'approved', scheduledAt: '2026-12-05T19:00' }), 'ready', 'มีวันแล้วแต่ยังไม่ได้ส่งขึ้น Facebook = พร้อมโพสต์')
  assert.equal(itemState({ status: 'scheduled', scheduledAt: '2026-12-05T19:00' }), 'ready')
  assert.equal(itemState({ status: 'scheduled', scheduledAt: '2026-12-05T19:00', facebookPostId: 'fb1' }), 'scheduled', 'มีรหัสโพสต์ของ Facebook = ตั้งเวลาบน Facebook แล้ว')
  assert.equal(itemState({ status: 'scheduled', scheduledAt: 'ไม่ใช่เวลา', facebookPostId: 'fb1' }), 'approved', 'เวลาอ่านไม่ได้ = ยังไม่มีวัน')
  assert.equal(itemState({ status: 'posted' }), 'posted')
  assert.deepEqual(STATE_ORDER, ['planned', 'draft', 'approved', 'ready', 'scheduled', 'posted'])
  for (const state of STATE_ORDER) assert.ok(STATE_LABELS[state], `ทุกสถานะมีชื่อ (${state})`)
  assert.deepEqual(postMoment({ status: 'approved', scheduledAt: '2026-12-05T19:00' }).key, '2026-12-05')
  assert.equal(postMoment({ status: 'approved', scheduledAt: '2026-12-05T19:00' }).time, '19:00')
  assert.equal(postMoment({ status: 'posted', postedAt: '2026-12-05T17:30:00Z', scheduledAt: '2026-12-05T19:00' }).key, '2026-12-06', 'โพสต์แล้วใช้เวลาที่โพสต์จริง')
  assert.equal(postMoment({ status: 'pending', scheduledAt: '2026-12-05T19:00' }), null, 'ร่างยังไม่มีวันจริง')
})

test('matchPlan: เลขคอนเทนต์ก่อน แล้วเลขไอเดีย · ไม่ใช้โพสต์ที่พักไว้และร่างตัวอย่าง · โพสต์หนึ่งชิ้นต่อหนึ่งแถว', () => {
  const posts = [
    post({ contentNo: 57, ideaId: 999 }),
    post({ contentNo: 40, ideaId: 113, status: 'archived' }),
    post({ contentNo: 58, ideaId: 113, createdAt: '2026-12-01T09:00:00Z' }),
    post({ contentNo: 41, ideaId: 113, createdAt: '2026-11-20T09:00:00Z' }),
    { id: 'sample-1', ideaId: 73, status: 'pending' },
  ]
  const entries = planEntries(PLAN)
  const { matched } = matchPlan(entries, posts)
  const byDate = (date) => matched.get(entries.find((e) => e.date === date).index)
  assert.equal(byDate('2026-12-03').contentNo, 57, 'จับด้วยเลขคอนเทนต์ แม้เลขไอเดียไม่ตรง')
  assert.equal(byDate('2026-12-04').contentNo, 58, 'เลขไอเดียเดียวกันเอาชิ้นใหม่สุดที่ไม่ได้พักไว้')
  assert.equal(byDate('2026-12-05'), undefined, 'ร่างตัวอย่างไม่นับ')
})

test('buildCalendar: วางแผนลงวัน · สถานะ · คำเตือน · ชิ้นที่ย้ายวัน · โพสต์นอกแผน · สรุป', () => {
  const posts = [
    post({ contentNo: 57, ideaId: 111, status: 'posted', postedAt: '2026-12-03T12:01:00Z', mediaAssetId: 'a1' }),
    post({ contentNo: 58, ideaId: 113 }), // วิดีโอยังไม่แนบคลิป
    post({ contentNo: 59, ideaId: 73, status: 'approved', scheduledAt: '2026-12-07T19:00', mediaAssetId: 'a2', facebookPostId: 'fb1' }), // ย้ายจากวันที่ 5 ไป 7
    post({ contentNo: 70, status: 'approved', scheduledAt: '2026-12-10T08:30', mediaAssetId: 'a3' }), // นอกแผน
    post({ contentNo: 71 }), // ร่างนอกแผน ไม่มีวัน
  ]
  const cal = buildCalendar({ plan: PLAN, posts, year: 2026, month: 11, today: TODAY })
  assert.equal(cal.monthKey, '2026-12')
  assert.equal(cal.days.length, 31)
  assert.equal(cal.leading, 2, '1 ธ.ค. 2569 เป็นวันอังคาร')
  assert.equal(cal.time, '19:00')
  const day = (n) => cal.days[n - 1]
  assert.equal(day(4).isToday, true)
  assert.equal(day(3).isPast, true)

  const d3 = day(3).items[0]
  assert.equal(d3.state, 'posted')
  assert.equal(d3.contentNo, 57)
  assert.equal(d3.title, 'โพสต์ 57', 'มีโพสต์แล้วใช้พาดหัวของโพสต์จริง')
  assert.equal(d3.hook, 'บรรทัดแรก')
  assert.equal(d3.time, '19:01')
  assert.deepEqual(d3.notes, [])

  const d4 = day(4).items[0]
  assert.equal(d4.state, 'draft')
  assert.equal(d4.kindLabel, 'วิดีโอ')
  assert.deepEqual(d4.notes, ['ยังไม่แนบคลิป'])
  assert.equal(d4.audience, 'คนที่มีคนรับปาก')

  assert.equal(day(5).items.length, 0, 'ชิ้นที่ย้ายวันไม่อยู่ในวันเดิม')
  assert.deepEqual(day(5).movedTo.map((m) => [m.contentNo, m.to]), [[59, '2026-12-07']])
  const d7 = day(7).items[0]
  assert.equal(d7.state, 'scheduled')
  assert.equal(d7.platformScheduled, true)
  assert.deepEqual(d7.notes, ['แผนเดิมวันที่ 5'])

  const d6 = day(6).items[0]
  assert.equal(d6.state, 'planned')
  assert.equal(d6.contentNo, null)
  assert.equal(d6.title, 'รับขายฝากทุกประเภททรัพย์')
  assert.equal(d6.time, '19:00')
  assert.deepEqual(d6.notes, [])

  const d10 = day(10).items[0]
  assert.equal(d10.planned, false)
  assert.equal(d10.contentNo, 70)
  assert.equal(d10.time, '08:30')
  assert.equal(d10.state, 'ready', 'มีวันแต่ยังไม่ได้ส่งขึ้น Facebook')
  assert.equal(d10.platformScheduled, false)

  assert.deepEqual(cal.summary, { total: 6, unplanned: 1, needs: 1, planned: 3, draft: 1, approved: 0, ready: 0, scheduled: 1, posted: 1 })
  assert.equal(cal.offPlanDrafts, 1)
  assert.equal(cal.next.contentNo, 58, 'ชิ้นถัดไปที่ยังไม่ได้โพสต์นับจากวันนี้')
  assert.equal(cal.hasPlan, true)
})

test('buildCalendar: เลยวันในแผนแล้วยังไม่ตั้งเวลา = เตือน · เดือนที่ไม่มีแผนยังแสดงโพสต์ที่ตั้งเวลา · โพสต์ที่พักไว้ต้องทำใหม่', () => {
  const late = buildCalendar({ plan: PLAN, posts: [post({ contentNo: 57, ideaId: 111, mediaAssetId: 'a' })], year: 2026, month: 11, today: new Date('2026-12-06T03:00:00Z') })
  assert.deepEqual(late.days[2].items[0].notes, ['เลยวันในแผนแล้ว'])
  assert.deepEqual(late.days[3].items[0].notes, ['เลยวันในแผนแล้ว'], 'แผนที่ยังไม่ได้ทำและเลยวันก็เตือน')

  const jan = buildCalendar({ plan: PLAN, posts: [post({ contentNo: 80, status: 'approved', scheduledAt: '2027-01-05' })], year: 2027, month: 0, today: TODAY })
  assert.equal(jan.hasPlan, false)
  assert.equal(jan.days[4].items[0].contentNo, 80)
  assert.equal(jan.summary.total, 0)

  const archived = buildCalendar({ plan: PLAN, posts: [post({ contentNo: 57, ideaId: 111, status: 'archived' })], year: 2026, month: 11, today: new Date('2026-12-01T03:00:00Z') })
  const item = archived.days[2].items[0]
  assert.equal(item.state, 'planned')
  assert.equal(item.contentNo, null)
  assert.equal(item.title, 'ติดจำนอง', 'โพสต์ที่พักไว้ไม่ใช้พาดหัวของมัน')
  assert.deepEqual(item.notes, ['ร่างเดิมถูกพักไว้ ต้องทำใหม่'])
  assert.equal(buildCalendar({ year: 2026, month: 11, today: TODAY }).days.length, 31, 'ไม่มีแผนและไม่มีโพสต์ก็ไม่ล้ม')
})

test('ร่างที่แผนอ้างด้วยเลขถูกพักไว้: ใช้ร่างใหม่สุดของไอเดียเดียวกันแทน · ร่างอื่นของไอเดียนั้นยังนับเป็นร่างนอกแผน', () => {
  const posts = [
    post({ contentNo: 57, ideaId: 111, status: 'archived' }),
    post({ contentNo: 63, ideaId: 111, createdAt: '2026-12-02T08:00:00Z' }),
    post({ contentNo: 62, ideaId: 111, createdAt: '2026-12-02T09:00:00Z', mediaAssetId: 'm62' }),
  ]
  const cal = buildCalendar({ plan: PLAN, posts, year: 2026, month: 11, today: new Date('2026-12-02T03:00:00Z') })
  const item = cal.days[2].items[0]
  assert.equal(item.contentNo, 62, 'ชิ้นใหม่สุดที่ไม่ได้พักไว้')
  assert.equal(item.state, 'draft')
  assert.deepEqual(item.notes, [])
  assert.equal(cal.offPlanDrafts, 1, '#63 ไม่ได้ถูกใช้กับแถวไหน')

  // แถวแผนที่มีแต่เลขคอนเทนต์ (ไม่มีเลขไอเดีย) ใช้เลขไอเดียของร่างที่พักไว้ตามหาร่างใหม่
  const noIdea = { time: '19:00', entries: [{ date: '2026-12-10', kind: 'offer', contentNo: 60, title: 'บริการ', hook: 'รับขายฝาก' }] }
  const moved = buildCalendar({ plan: noIdea, posts: [post({ contentNo: 60, ideaId: 126, status: 'archived' }), post({ contentNo: 64, ideaId: 126 })], year: 2026, month: 11, today: TODAY })
  assert.equal(moved.days[9].items[0].contentNo, 64)
  // ร่างที่แผนอ้างยังใช้อยู่ = ไม่ถูกแทน แม้มีร่างใหม่กว่าของไอเดียเดียวกัน
  const kept = buildCalendar({ plan: PLAN, posts: [post({ contentNo: 57, ideaId: 111 }), post({ contentNo: 62, ideaId: 111, createdAt: '2026-12-02T09:00:00Z' })], year: 2026, month: 11, today: TODAY })
  assert.equal(kept.days[2].items[0].contentNo, 57)
})

test('ภาพและแคปชั่นของรายการ: รหัสภาพที่ผูกกับโพสต์ก่อน แล้วจึงภาพที่อ้างถึงโพสต์ · ภาพที่ไม่อยู่ในรายการแล้วไม่นับ', () => {
  const assets = [{ id: 'm1' }, { id: 'm2', postId: 58 }, { id: 'm3', briefId: '59' }, null]
  assert.equal(mediaIdFor({ id: 57, mediaAssetId: 'm1' }, assets), 'm1')
  assert.equal(mediaIdFor({ id: 58 }, assets), 'm2')
  assert.equal(mediaIdFor({ id: 59 }, assets), 'm3')
  assert.equal(mediaIdFor({ id: 60, mediaAssetId: 'ลบแล้ว' }, assets), '')
  assert.equal(mediaIdFor({ id: 61 }, [{ id: 'm4' }]), '', 'ภาพที่ไม่ได้อ้างโพสต์ใดไม่ถูกจับกับโพสต์ที่ไม่มีรหัสภาพ')
  assert.equal(mediaIdFor(null, assets), '')
  assert.equal(mediaIdFor({ id: 57, mediaAssetId: 'm1' }, 'ผิดรูป'), '')

  const posts = [
    post({ contentNo: 57, ideaId: 111, mediaAssetId: 'ลบแล้ว', caption: ' บรรทัดแรก 😊\nบรรทัดสอง \n' }),
    post({ contentNo: 59, ideaId: 73 }),
  ]
  const cal = buildCalendar({ plan: PLAN, posts, mediaAssets: [{ id: 'm9', postId: 59 }], year: 2026, month: 11, today: TODAY })
  const d3 = cal.days[2].items[0]
  assert.equal(d3.mediaId, '')
  assert.equal(d3.hasImage, false)
  assert.deepEqual(d3.notes, ['ยังไม่มีภาพ', 'เลยวันในแผนแล้ว'])
  assert.equal(d3.caption, 'บรรทัดแรก 😊\nบรรทัดสอง', 'แคปชั่นเต็มตามที่บันทึก ตัดแค่ช่องว่างหัวท้าย')
  assert.equal(d3.hook, 'บรรทัดแรก', 'ประโยคเปิดไม่มีอีโมจิ')
  const d5 = cal.days[4].items[0]
  assert.equal(d5.mediaId, 'm9')
  assert.equal(d5.hasImage, true)
  assert.deepEqual(d5.notes, [])
  const d8 = cal.days[7].items[0]
  assert.equal(d8.caption, '', 'แถวแผนที่ยังไม่มีโพสต์ไม่มีแคปชั่น')
  assert.equal(d8.mediaId, '')

  // ไม่ส่งรายการภาพ = เชื่อรหัสที่ผูกกับโพสต์
  const loose = buildCalendar({ plan: PLAN, posts, year: 2026, month: 11, today: TODAY })
  assert.equal(loose.days[2].items[0].hasImage, true)
  assert.equal(loose.days[4].items[0].hasImage, false)
})

test('ช่องเวลาตามแผน: โพสต์ที่อยู่ในแผนได้วันและเวลาของแผน · นอกแผน พักไว้ หรือแผนไม่มีเวลา = ไม่มีช่อง', () => {
  const posts = [post({ contentNo: 57, ideaId: 111 }), post({ contentNo: 58, ideaId: 113 }), post({ contentNo: 71 }), post({ contentNo: 59, ideaId: 73, status: 'archived' })]
  const slots = planSlotMap(PLAN, posts)
  assert.deepEqual([...slots.keys()], [57, 58])
  assert.equal(slots.get(57).scheduledAt, '2026-12-03T19:00')
  assert.equal(slots.get(57).label, 'พฤ. 3 ธ.ค. 19:00 น.')
  assert.equal(slots.get(57).ms, new Date('2026-12-03T12:00:00Z').getTime(), 'เวลาของแผนเป็นเวลาไทย')
  assert.equal(slots.get(58).date, '2026-12-04')
  assert.equal(planSlotMap({ entries: PLAN.entries }, posts).size, 0, 'แผนไม่มีเวลาโพสต์')
  assert.equal(planSlotMap(null, posts).size, 0)
  assert.equal(planSlotMap(PLAN, null).size, 0)
})

test('อนุมัติแล้วเข้าปฏิทินตามแผน: ใส่วันให้เฉพาะโพสต์ในแผนที่ยังไม่มีวัน · ช่องที่ผ่านไปแล้วหรือเหลือไม่ถึง 10 นาทีไม่ใส่ให้', () => {
  const posts = [post({ contentNo: 57, ideaId: 111 }), post({ contentNo: 71 })]
  const before = new Date('2026-12-02T03:00:00Z').getTime()
  const pick = approvalSchedule(posts[0], PLAN, posts, before)
  assert.equal(pick.usable, true)
  assert.equal(pick.scheduledAt, '2026-12-03T19:00')
  assert.equal(pick.label, 'พฤ. 3 ธ.ค. 19:00 น.')
  // 18:49 น. ยังตั้งเวลาได้ · 18:55 น. ใกล้เกินไป · หลังเวลาโพสต์ = ผ่านไปแล้ว
  assert.equal(approvalSchedule(posts[0], PLAN, posts, new Date('2026-12-03T11:49:00Z').getTime()).usable, true)
  assert.equal(approvalSchedule(posts[0], PLAN, posts, new Date('2026-12-03T11:55:00Z').getTime()).usable, false)
  assert.equal(approvalSchedule(posts[0], PLAN, posts, new Date('2026-12-04T03:00:00Z').getTime()).usable, false)
  assert.equal(approvalSchedule({ ...posts[0], scheduledAt: '2026-12-09T10:00' }, PLAN, posts, before), null, 'คนเลือกวันเองแล้ว ระบบไม่ทับ')
  assert.equal(approvalSchedule(posts[1], PLAN, posts, before), null, 'โพสต์นอกแผนไม่มีวันให้ใส่')
  assert.equal(approvalSchedule(null, PLAN, posts, before), null)
  assert.equal(slotUsable(null), false)
  assert.equal(slotUsable({ ms: NaN }), false)

  // หลังอนุมัติและได้วันตามแผน: อยู่ในปฏิทินวันนั้นเป็นชิ้นที่พร้อมโพสต์ (ยังไม่นับว่าตั้งเวลาบน Facebook)
  const approved = [{ ...posts[0], status: 'scheduled', scheduledAt: pick.scheduledAt, mediaAssetId: 'a1' }, posts[1]]
  const cal = buildCalendar({ plan: PLAN, posts: approved, year: 2026, month: 11, today: new Date(before) })
  const item = cal.days[2].items[0]
  assert.equal(item.contentNo, 57)
  assert.equal(item.state, 'ready')
  assert.equal(item.stateLabel, 'พร้อมโพสต์ ยังไม่ได้ส่ง')
  assert.equal(item.time, '19:00')
  assert.equal(item.platformScheduled, false)
  assert.deepEqual(item.notes, [])
  assert.equal(cal.summary.ready, 1)
  assert.equal(cal.summary.scheduled, 0)
  // ส่งขึ้น Facebook แล้ว = ตั้งเวลาบน Facebook
  const sent = buildCalendar({ plan: PLAN, posts: [{ ...approved[0], facebookPostId: 'fb9' }], year: 2026, month: 11, today: new Date(before) })
  assert.equal(sent.days[2].items[0].state, 'scheduled')
  assert.equal(sent.days[2].items[0].platformScheduled, true)
  assert.equal(sent.summary.ready, 0)
})

test('วันว่างถัดไป: วันแรกตั้งแต่วันนี้ที่เวลาของแผนยังอยู่ข้างหน้า ≥ 10 นาที และไม่มีโพสต์อื่นที่มีวันจริง · แถวแผนที่ยังไม่ได้ทำไม่กันวัน', () => {
  const now = TODAY.getTime() // 4 ธ.ค. 10:00 น.
  const posts = [post({ contentNo: 57, ideaId: 111 }), post({ contentNo: 58, ideaId: 113 })]
  assert.equal(nextOpenSlot(PLAN, posts, now).scheduledAt, '2026-12-04T19:00', 'วันนี้ 19:00 ยังอยู่ข้างหน้า และแถวแผนของวันนี้ (#58 ยังไม่มีวัน) ไม่กันวัน')
  assert.equal(nextOpenSlot(PLAN, posts, new Date('2026-12-04T11:55:00Z').getTime()).scheduledAt, '2026-12-05T19:00', '18:55 น. ใกล้เกิน 10 นาที → พรุ่งนี้')
  assert.equal(nextOpenSlot(PLAN, posts, new Date('2026-12-04T13:00:00Z').getTime()).scheduledAt, '2026-12-05T19:00', 'ผ่าน 19:00 แล้ว → พรุ่งนี้')
  // วันที่มีโพสต์อื่นที่มีวันจริง (พร้อมโพสต์ · ตั้งเวลาบน Facebook · โพสต์แล้ว) ถูกข้าม · ร่างที่คนใส่วันไว้ก่อนอนุมัติก็กันวัน · โพสต์ที่พักไว้และร่างตัวอย่างไม่กันวัน
  const busy = [
    ...posts,
    post({ contentNo: 71, status: 'scheduled', scheduledAt: '2026-12-04T08:00' }),
    post({ contentNo: 72, status: 'scheduled', scheduledAt: '2026-12-05T19:00', facebookPostId: 'fb1' }),
    post({ contentNo: 73, status: 'posted', postedAt: '2026-12-06T02:00:00Z' }),
    post({ contentNo: 74, status: 'archived', scheduledAt: '2026-12-07T19:00' }),
    { ...post({ contentNo: 75, status: 'scheduled', scheduledAt: '2026-12-07T19:00' }), id: 'sample-9' },
    post({ contentNo: 76, scheduledAt: '2026-12-08T19:00' }),
  ]
  assert.deepEqual([...takenDays(busy).keys()], ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-08'])
  assert.equal(takenDays(busy).get('2026-12-04').contentNo, 71)
  assert.equal(takenDays(busy).get('2026-12-08').contentNo, 76, 'ร่างที่ยังไม่อนุมัติแต่ใส่วันไว้ กันวันไว้ก่อน ไม่งั้นชิ้นที่อนุมัติทีหลังได้วันเดียวกัน')
  assert.equal(nextOpenSlot(PLAN, busy, now, null, { from: '2026-12-08' }).scheduledAt, '2026-12-09T19:00')
  assert.equal(takenDays(busy, 71).has('2026-12-04'), false, 'ไม่นับโพสต์ที่ยกเว้น (ตัวเอง)')
  const open = nextOpenSlot(PLAN, busy, now)
  assert.equal(open.scheduledAt, '2026-12-07T19:00')
  assert.equal(open.label, 'จ. 7 ธ.ค. 19:00 น.')
  assert.equal(open.ms, new Date('2026-12-07T12:00:00Z').getTime())
  assert.equal(nextOpenSlot({ entries: PLAN.entries }, busy, now), null, 'แผนไม่มีเวลา')
  assert.equal(nextOpenSlot(PLAN, busy, now, null, { horizonDays: 3 }), null, 'ภายในกรอบไม่มีวันว่าง')
  assert.equal(nextOpenSlot(PLAN, busy, NaN), null)
  // from = เริ่มหาจากวันในแผนเมื่ออยู่ข้างหน้ากว่าวันนี้ (วันในแผนถูกใช้ไป ไม่ถอยมาวันก่อนหน้า) · from ที่ผ่านไปแล้วหรือผิดรูปไม่มีผล
  assert.equal(nextOpenSlot(PLAN, posts, now, null, { from: '2026-12-09' }).scheduledAt, '2026-12-09T19:00')
  assert.equal(nextOpenSlot(PLAN, busy, now, null, { from: '2026-12-05' }).scheduledAt, '2026-12-07T19:00', 'เริ่มจาก 5 ธ.ค. แต่ 5–6 ถูกใช้แล้ว')
  assert.equal(nextOpenSlot(PLAN, posts, now, null, { from: '2026-12-01' }).scheduledAt, '2026-12-04T19:00')
  assert.equal(nextOpenSlot(PLAN, posts, now, null, { from: 'ผิดรูป' }).scheduledAt, '2026-12-04T19:00')
})

test('ช่องตามแผนอยู่ข้างหน้าแต่วันนั้นมีโพสต์อื่น: วันว่างถัดไปเริ่มนับจากวันในแผน ไม่ถอยมาก่อนวันในแผน', () => {
  const now = new Date('2026-12-02T03:00:00Z').getTime() // 2 ธ.ค. — ช่องของ #116 (8 ธ.ค.) ยังอีกหลายวัน
  const posts = [post({ contentNo: 80, ideaId: 116 }), post({ contentNo: 81, status: 'scheduled', scheduledAt: '2026-12-08T19:00', facebookPostId: 'fb' })]
  const pick = approvalSchedule(posts[0], PLAN, posts, now)
  assert.deepEqual(pick.reason, { kind: 'taken', contentNo: 81 })
  assert.equal(pick.fallback.scheduledAt, '2026-12-09T19:00', 'ไม่ใช่ 2 ธ.ค. ซึ่งว่างแต่อยู่ก่อนวันในแผน')
  const guard = sendGuard({ ...posts[0], status: 'approved' }, PLAN, [...posts, post({ contentNo: 82, status: 'scheduled', scheduledAt: '2026-12-09T19:00' })], new Date('2026-12-08T13:00:00Z').getTime())
  assert.equal(guard.kind, 'noDateFallback')
  assert.equal(guard.fallback.scheduledAt, '2026-12-10T19:00', 'ไม่มีวัน ช่องผ่านแล้ว 9 ธ.ค. ถูกใช้ → 10 ธ.ค.')
})

test('อนุมัติแล้วช่องตามแผนผ่านไปหรือมีโพสต์อื่นแล้ว: ได้วันว่างถัดไปพร้อมเหตุผล · ช่องที่ยังว่างใช้ตามแผน', () => {
  const now = TODAY.getTime() // 4 ธ.ค. 10:00 น. — ช่องของ #57 (3 ธ.ค.) ผ่านไปแล้ว
  const posts = [post({ contentNo: 57, ideaId: 111 }), post({ contentNo: 58, ideaId: 113 }), post({ contentNo: 71 })]
  const late = approvalSchedule(posts[0], PLAN, posts, now)
  assert.equal(late.usable, false)
  assert.deepEqual(late.reason, { kind: 'passed' })
  assert.equal(late.scheduledAt, '2026-12-03T19:00', 'ยังบอกช่องเดิมของแผน')
  assert.equal(late.fallback.scheduledAt, '2026-12-04T19:00')
  assert.equal(scheduleNoteFor(late), 'วันในแผน (พฤ. 3 ธ.ค. 19:00 น.) ผ่านไปแล้ว · ระบบใช้วันว่างถัดไป ศ. 4 ธ.ค. 19:00 น.')
  // #58 ช่องของวันนี้ยังอยู่ข้างหน้า → ใช้ตามแผน ไม่มี fallback
  const onTime = approvalSchedule(posts[1], PLAN, posts, now)
  assert.equal(onTime.usable, true)
  assert.equal(onTime.kind, 'video')
  assert.equal(onTime.fallback, null)
  assert.equal(scheduleNoteFor(onTime), '')
  // #57 ถูกวางลงวันนี้แล้ว (ลูกโซ่) → ช่องของ #58 ถูกใช้ไปแล้ว → เลื่อนไปวันถัดไปพร้อมบอกว่าใครอยู่
  const chained = [{ ...posts[0], status: 'scheduled', scheduledAt: late.fallback.scheduledAt, scheduleSource: 'next-open' }, posts[1], posts[2]]
  const bumped = approvalSchedule(posts[1], PLAN, chained, now)
  assert.equal(bumped.usable, false)
  assert.deepEqual(bumped.reason, { kind: 'taken', contentNo: 57 })
  assert.equal(bumped.fallback.scheduledAt, '2026-12-05T19:00')
  assert.equal(scheduleNoteFor(bumped), 'วันในแผน (ศ. 4 ธ.ค. 19:00 น.) มี #57 อยู่แล้ว · ระบบใช้วันว่างถัดไป ส. 5 ธ.ค. 19:00 น.')
  // โพสต์ที่กันวันไม่มีเลขคอนเทนต์ → บอกว่า "โพสต์อื่น"
  const anon = approvalSchedule(posts[1], PLAN, [posts[1], { id: 'x9', status: 'scheduled', scheduledAt: '2026-12-04T07:00', caption: 'a' }], now)
  assert.equal(anon.reason.contentNo, null)
  assert.match(scheduleNoteFor(anon), /มีโพสต์อื่นอยู่แล้ว/)
  assert.equal(approvalSchedule(posts[2], PLAN, posts, now), null, 'นอกแผนยังคืน null')
  assert.equal(scheduleNoteFor(null), '')
  // ไม่พบวันว่างเลย = fallback null (กรอบ 90 วันถูกจองหมด) — ตรวจผ่าน nextOpenSlot เพราะ approvalSchedule ใช้กรอบตั้งต้น
  const packed = Array.from({ length: 90 }, (_, i) => post({ contentNo: 100 + i, status: 'scheduled', scheduledAt: `${new Date(Date.UTC(2026, 11, 4 + i)).toISOString().slice(0, 10)}T19:00` }))
  assert.equal(nextOpenSlot(PLAN, packed, now), null)
})

test('ด่านก่อนส่งขึ้น Facebook (sendGuard): ตรงแผนไม่ถาม · ไม่ตรงถาม · วันว่างถัดไปถามแบบของมัน · ไม่มีวันถามก่อนโพสต์ทันที', () => {
  const now = TODAY.getTime()
  const base = post({ contentNo: 58, ideaId: 113, status: 'scheduled' })
  const posts = [base, post({ contentNo: 71, status: 'scheduled', scheduledAt: '2026-12-09T09:00' })]
  assert.equal(sendGuard({ ...base, scheduledAt: '2026-12-04T19:00' }, PLAN, posts, now), null, 'ตรงแผน')
  const mismatch = sendGuard({ ...base, scheduledAt: '2026-12-04T10:59' }, PLAN, posts, now)
  assert.equal(mismatch.kind, 'mismatch')
  assert.equal(mismatch.slot.label, 'ศ. 4 ธ.ค. 19:00 น.')
  assert.equal(mismatch.chosen, '2026-12-04T10:59')
  assert.equal(sendGuard({ ...base, scheduledAt: '2026-12-05T19:00', scheduleSource: 'manual' }, PLAN, posts, now).kind, 'mismatch', 'พิมพ์วันเอง = ไม่ตรงแผน แม้เป็นเวลาของแผน')
  const fallback = sendGuard({ ...base, scheduledAt: '2026-12-05T19:00', scheduleSource: 'next-open' }, PLAN, posts, now)
  assert.equal(fallback.kind, 'fallback')
  assert.equal(fallback.slot.scheduledAt, '2026-12-04T19:00')
  assert.equal(sendGuard({ ...base, scheduledAt: '' }, PLAN, posts, now).kind, 'noDate', 'ช่องตามแผนยังใช้ได้แต่ไม่มีวัน')
  const lateNoDate = sendGuard({ ...base, scheduledAt: '' }, PLAN, posts, new Date('2026-12-04T13:00:00Z').getTime())
  assert.equal(lateNoDate.kind, 'noDateFallback')
  assert.equal(lateNoDate.fallback.scheduledAt, '2026-12-05T19:00')
  // ไม่มีวัน ช่องผ่านแล้ว และ 90 วันข้างหน้าถูกจองหมด → ยังต้องถาม (กดส่ง = โพสต์ทันที) ไม่ใช่ปล่อยผ่านเป็น null
  const packed = Array.from({ length: 90 }, (_, i) => post({ contentNo: 100 + i, status: 'scheduled', scheduledAt: `${new Date(Date.UTC(2026, 11, 4 + i)).toISOString().slice(0, 10)}T19:00` }))
  const noSlot = sendGuard({ ...base, scheduledAt: '' }, PLAN, [base, ...packed], new Date('2026-12-04T13:00:00Z').getTime())
  assert.equal(noSlot.kind, 'noDateNoSlot')
  assert.equal(noSlot.slot.scheduledAt, '2026-12-04T19:00')
  assert.equal(noSlot.fallback, undefined)
  assert.equal(sendGuard(posts[1], PLAN, posts, now), null, 'นอกแผนไม่ถาม')
  assert.equal(sendGuard(null, PLAN, posts, now), null)
})

test('research/content_plan.json: เวลา 09:00 · วันไม่ซ้ำ · ตั้งแต่ 7 ธ.ค. 2569 ต่อเนื่องทุกวันถึงท้ายแผน · ชนิดถูก · ไม่มีอัตรา เงิน เบอร์ หรือคำเร่ง', () => {
  const plan = JSON.parse(fs.readFileSync(new URL('../../research/content_plan.json', import.meta.url), 'utf8'))
  const rows = planEntries(plan)
  assert.equal(rows.length, plan.entries.length, 'ทุกแถวมีวันที่และหัวข้อ')
  assert.equal(plan.time, '09:00', 'เจ้าของสั่ง 8 ธ.ค. 2569: โพสต์ 09:00 ทั้งเดือน')
  const dates = rows.map((r) => r.date)
  assert.equal(new Set(dates).size, dates.length, 'หนึ่งวันหนึ่งชิ้น')
  // แผนถูกเลื่อนทั้งชุด 8 ธ.ค. 2569: 3–6 ธ.ค. ไม่มีแถว (ชิ้นเหล่านั้นถูกโพสต์วันอื่นแล้ว) · ตั้งแต่ 7 ธ.ค. ต้องมีทุกวันไม่เว้นจนถึงท้ายแผน
  assert.deepEqual(dates.filter((d) => d < '2026-12-07'), ['2026-12-02'])
  const tail = dates.filter((d) => d >= '2026-12-07')
  assert.equal(tail[0], '2026-12-07')
  for (let i = 1; i < tail.length; i += 1) {
    const [y, m, d] = tail[i - 1].split('-').map(Number)
    assert.equal(tail[i], new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10), `วันถัดจาก ${tail[i - 1]} ต้องมีแถว`)
  }
  assert.ok(tail.at(-1) >= '2027-01-04', 'แผนไหลไปถึง 4 ม.ค. 2570 เป็นอย่างน้อย')
  assert.ok(rows.length >= 30, 'ยังครบ 30 ชิ้นของแผนเดิม')
  for (const row of plan.entries) {
    assert.ok(KIND_LABELS[row.kind], `${row.date}: kind ต้องเป็น poster video หรือ offer`)
    assert.ok(row.hook && row.audience, `${row.date}: ต้องมี hook และกลุ่มลูกค้า`)
    const text = JSON.stringify(row)
    assert.doesNotMatch(text, /\d+(\.\d+)?\s*%|ต่อเดือน|บาท|0\d{1,2}-?\d{3}-?\d{4}|line\.me|อนุมัติ(ไว|เร็ว|ทันที)|ได้เงิน(ไว|เร็ว|ทันที)|ด่วน|วันสุดท้าย|!/, `${row.date}: ห้ามอัตรา เงิน เบอร์ หรือคำเร่ง`)
  }
  // คู่เลขคอนเทนต์ ↔ เลขไอเดียของชิ้นที่ทำแล้ว (ปฏิทินจับคู่ด้วย contentNo ก่อน ผิดคู่ = ชี้ผิดชิ้น) · ชิ้นใหม่เพิ่มคู่ที่นี่เมื่อใส่ contentNo ในแผน
  const pairs = Object.fromEntries(plan.entries.filter((r) => r.contentNo).map((r) => [r.contentNo, r.ideaId]))
  for (const [no, ideaId] of Object.entries({ 56: 112, 57: 111, 58: 113, 59: 73, 60: 126, 61: 114, 62: 116, 63: 75, 64: 142 })) assert.equal(pairs[no], ideaId, `#${no} ต้องคู่กับไอเดีย ${ideaId}`)
  const numbered = plan.entries.filter((r) => r.contentNo).map((r) => r.contentNo)
  assert.equal(new Set(numbered).size, numbered.length, 'เลขคอนเทนต์ไม่ซ้ำ')
})
