// เทสต์ขั้นศึกษาเพจ (server/research/page-study.js) — ตัวเลขล้วน ไม่ใช้ AI · ข้อความในเทสต์แต่งขึ้นเองเป็นเรื่องขายฝาก ห้ามใช้ข้อความของเพจจริง (ข้อความของเพจอื่นอยู่ใน .local/ เท่านั้น)
// รัน: node --test server/research/page-study.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { studyPage, studyLines, textMarkers, median } from './page-study.js'

const store = {
  target: 'เพจทดสอบ',
  posts: {
    a: { format: 'photo', link: 'https://www.facebook.com/x/posts/a', caption: '#โฉนดอยู่ในลิ้นชัก แต่ยังไม่รู้ว่าวันโอนต้องเตรียมอะไร?', m: { reactions: 60, comments: 4, shares: 2 },
      owner_comments: { read: '2026-12-19', others: 6, items: [
        { order: 1, reply: false, reactions: 5, text: 'ถือโฉนดไปสำนักงานที่ดินแล้วต้องกลับบ้านมือเปล่า\n.\nเรื่องจริงที่เจอบ่อยในวันนัดจดทะเบียน' },
        { order: 2, reply: false, reactions: 7, text: 'หลายคนคิดว่า "มีโฉนดตัวจริงก็พอ" แต่ความจริงคือ\n1. ชื่อในบัตรกับโฉนดต้องตรงกัน\n2. คู่สมรสอาจต้องให้ความยินยอม' },
        { order: 3, reply: false, reactions: 13, text: 'คำแนะนำ: เจ้าของทรัพย์ควรเช็กเอกสารก่อนวันนัด ส่วนผู้ซื้อฝากควรส่งรายการเอกสารให้ล่วงหน้า\nใครเคยเจอแบบนี้ คอมเมนต์คุยกันได้\n#ขายฝาก #โฉนด #สำนักงานที่ดิน' },
      ] } },
    b: { format: 'text', caption: 'นัดสำนักงานที่ดินแล้ว แต่เอกสารไม่ครบ!', m: { reactions: 10 } },
    c: { format: 'video', caption: 'เช็ก 3 ข้อก่อนรับฝากขาย', m: { reactions: 12 } },
    d: { format: 'photo', caption: 'โพสต์ทั่วไป', m: { reactions: 9 }, owner_comments: { read: '2026-12-19', items: [], others: 0 } },
  },
  reels: { 1: { views: 1000 }, 2: { views: 3000, caption: 'คลิปแรง' }, 3: { views: 2000 } },
}

test('textMarkers: เลขข้อ · บรรทัดจุดเว้นวรรค · ยกคำพูด · ชวนคอมเมนต์ · แฮชแท็กท้าย · คำแนะนำ · พูดกับ 2 กลุ่ม · หักความเชื่อ', () => {
  const t = store.posts.a.owner_comments.items.map((c) => c.text).join('\n')
  const m = textMarkers(t)
  for (const k of ['numbered', 'spacer_dots', 'quotes', 'asks_reader', 'hashtag_tail', 'advice', 'two_audiences', 'story', 'myth_flip']) assert.equal(m[k], true, k)
  const none = textMarkers('ข้อความสั้น ๆ')
  assert.ok(Object.values(none).every((v) => v === false))
  // อักขระมองไม่เห็นหน้าเลขข้อ (เจอในข้อความไทยจริง) ยังนับเป็นเลขข้อ
  assert.equal(textMarkers('\u200b1.\nก\n\u200b2.\nข').numbered, true)
})

test('studyPage: นับโครงบรรทัดแรก · สูตร hook · คอมเมนต์ของเจ้าของเพจตามลำดับ · Reels · ตัวเลขตรวจซ้ำได้', () => {
  const s = studyPage(store)
  assert.equal(s.page, 'เพจทดสอบ')
  assert.equal(s.posts.n, 4)
  assert.deepEqual(s.posts.formats, { photo: 2, text: 1, video: 1 })
  assert.equal(s.posts.hashtag_head_pct, 25)
  assert.equal(s.posts.question_head_pct, 25)
  assert.equal(s.posts.bang_head_pct, 25)
  assert.equal(s.posts.hot, 1, 'โพสต์ a แรงกว่าค่ากลาง ≥ 2 เท่า')
  assert.ok(s.posts.head_patterns['specific-checklist'] >= 1)
  const oc = s.owner_comments
  assert.equal(oc.posts_read, 1, 'หน้าที่อ่านไม่ได้ (0 ทั้งคู่) ไม่นับ'); assert.equal(oc.empty_reads, 1); assert.equal(oc.items, 3); assert.equal(oc.per_post_median, 3); assert.equal(oc.others_median, 6)
  assert.equal(oc.by_order['3'].reactions_median, 13, 'ข้อความสรุป/คำแนะนำได้ถูกใจมากสุด')
  assert.equal(oc.markers_pct.numbered, 100)
  assert.equal(s.reels.n, 3); assert.equal(s.reels.views_median, 2000); assert.equal(s.reels.top[0].x, 1.5)
  assert.equal(s.examples.top_posts[0].x, round(74 / 11), "เอ็นเกจ 60 + 2×4 + 3×2 = 74 ÷ ค่ากลาง 11")
  const lines = studyLines(s)
  assert.ok(lines.some((l) => /คอมเมนต์เจ้าของเพจ: อ่าน 1 โพสต์ · 3 ข้อความ/.test(l)))
  assert.ok(!lines.join('\n').includes('มีโฉนดตัวจริงก็พอ'), 'บรรทัดสรุปบนจอไม่มีข้อความของเพจ')
})

test('studyPage: คลังว่าง/ไม่มีคอมเมนต์ ไม่ล้ม · median ว่าง = null', () => {
  const s = studyPage({})
  assert.equal(s.posts.n, 0); assert.equal(s.owner_comments.posts_read, 0); assert.equal(median([]), null)
  assert.ok(studyLines(s).some((l) => l.includes('ยังไม่มีคอมเมนต์')))
})

function round(x) { return Math.round(x * 10) / 10 }
