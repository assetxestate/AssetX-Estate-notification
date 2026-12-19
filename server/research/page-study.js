// server/research/page-study.js — ขั้นศึกษาเพจ (19 ธ.ค. 2569): ถอดโครงคอนเทนต์ของเพจหนึ่งจากคลังของตัวเฝ้าเพจ เป็นตัวเลขที่ตรวจซ้ำได้ ไม่ใช้ AI
//
// งานแรก: เพจ My Property Pro (สอนนายหน้าอสังหาฯ · คนอ่านไม่ใช่กลุ่มของเรา จึงตั้ง ideas: false) — เจ้าของสั่งศึกษา
// วิธีพูด · วิธีให้ความรู้ · ข้อคิดที่เจ้าของเพจเขียนไว้ใต้คอมเมนต์ของโพสต์ตัวเอง แล้วถอดเป็นหลักการมาใช้กับงานของเรา
//
// อินพุต = ไฟล์คลังของเพจ (.local/research/social/facebook/<tid>.json หรือภาพหลัง dry-run ใน dry-run/<tid>.json)
// เอาต์พุต = ตัวเลข + ตัวอย่างบรรทัดแรก (ข้อความของเพจอื่น — เก็บใน .local/ เท่านั้น ห้ามลงรีโป/คลังรีเสิร์ช/พรอมต์)
// โน้ตในคลังรีเสิร์ช Claude เขียนเองจากตัวเลขชุดนี้ เป็นหลักการด้วยคำของเรา (ไม่ใช่หน้าอัตโนมัติ)
import { classifyHook } from './hooks.js'

const firstLine = (t) => String(t || '').split('\n').map((l) => l.trim()).find(Boolean) || ''
const eng = (m = {}) => (m.reactions || 0) + 2 * (m.comments || 0) + 3 * (m.shares || 0)
const round1 = (x) => Math.round(x * 10) / 10
const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0)

export function median(xs = []) {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!s.length) return null
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

// ตัวบ่งชี้โครงข้อความ (ภาษาไทย · regex) — ใช้กับทั้งแคปชั่นและคอมเมนต์ของเจ้าของเพจ
export const MARKERS = {
  // บรรทัดขึ้นต้นด้วยเลขข้อ "1." "2)" (ข้อความไทยมักมีอักขระมองไม่เห็นนำหน้า — ล้างก่อน)
  numbered: (t) => (t.match(/^\s*\d{1,2}\s*[.)]/gm) || []).length >= 2,
  // บรรทัดเว้นวรรคที่มีแค่ "." (กันข้อความติดกันเป็นก้อนเวลาเฟซบุ๊กยุบบรรทัดว่าง)
  spacer_dots: (t) => /^\s*\.\s*$/m.test(t),
  // ยกคำพูด/ความคิดของคนในเรื่องมาใส่เครื่องหมายคำพูด
  quotes: (t) => /["“][^"”\n]{4,80}["”]/.test(t),
  // ถามคนอ่านกลับ / ชวนคอมเมนต์ (2 บรรทัดท้าย)
  asks_reader: (t) => /(คอมเมนต์|คุยกัน|บอกกัน|เล่าให้ฟัง|แชร์ประสบการณ์|ใครเคย|คุณคิดว่า|ไหมคะ|ไหมครับ|มั้ยคะ|มั้ยครับ|[?？])/.test(t.split('\n').map((l) => l.trim()).filter(Boolean).slice(-3).join(' ')),
  // ปิดท้ายด้วยแฮชแท็กชุดใหญ่
  hashtag_tail: (t) => (t.split('\n').map((l) => l.trim()).filter(Boolean).slice(-2).join(' ').match(/#[^\s#]+/g) || []).length >= 3,
  // คำแนะนำที่บอกว่า "ควรทำอะไร" (ไม่ใช่แค่เล่าปัญหา)
  advice: (t) => /(คำแนะนำ|แนะนำว่า|ควร|ลองเปลี่ยน|วิธีแก้|ทางออก|สิ่งที่ต้องทำ|ข้อควรระวัง)/.test(t),
  // แยกพูดกับคนอ่านมากกว่า 1 กลุ่มในข้อความเดียว
  two_audiences: (t) => (t.match(/(เจ้าของบ้าน|เจ้าของทรัพย์|ผู้ขาย|ผู้ซื้อ|นายหน้า|น้อง ?ๆ? ?นายหน้า|ลูกค้า|นักลงทุน)/g) || []).filter((v, i, a) => a.indexOf(v) === i).length >= 2,
  // เรื่องจริง/ประสบการณ์ (ไม่อ้างชื่อ)
  story: (t) => /(เรื่องจริง|เคยเจอ|เจอบ่อย|เคสจริง|ประสบการณ์|วันก่อน|เมื่อวาน|ลูกค้าท่านหนึ่ง)/.test(t),
  // ประโยคหักความเชื่อ "หลายคนคิดว่า … แต่ความจริง"
  myth_flip: (t) => /(หลายคน(คิด|เข้าใจ)|อาจจะคิดว่า|คิดว่า)[\s\S]{0,200}(แต่|ความจริง|ในความเป็นจริง)/.test(t),
}

const stripInvisible = (s) => String(s || '').replace(/[\u200b-\u200f\u034f\u2060\ufeff]/g, '')

export function textMarkers(text) {
  const t = stripInvisible(text)
  return Object.fromEntries(Object.entries(MARKERS).map(([k, f]) => [k, Boolean(t && f(t))]))
}

const tally = (rows, key) => {
  const out = {}
  for (const r of rows) for (const id of r[key] || []) out[id] = (out[id] || 0) + 1
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]))
}

// json = คลังของเพจ · nameOf(id) = ชื่อสูตร hook ภาษาไทย (ไม่บังคับ)
export function studyPage(json = {}, { nameOf = (id) => id } = {}) {
  const posts = Object.entries(json.posts || {}).map(([key, p]) => ({ key, ...p }))
  const withM = posts.filter((p) => eng(p.m) > 0)
  const medE = median(withM.map((p) => eng(p.m))) || 0
  const rows = posts.map((p) => {
    const cap = stripInvisible(p.full_caption || p.caption || '')
    const head = firstLine(cap)
    return {
      key: p.key,
      link: p.link || null,
      format: p.format || 'text',
      eng: eng(p.m),
      x: medE ? round1(eng(p.m) / medE) : null,
      head,
      head_len: head.length,
      cap_len: cap.length,
      hashtag_head: /^#/.test(head),
      question_head: /[?？]|ไหม|มั้ย|ทำไม|ยังไง|อย่างไร/.test(head),
      bang_head: /!|‼/.test(head),
      ellipsis_head: /(…|\.\.\.)$/.test(head) || /(…|\.\.\.)/.test(head),
      patterns: classifyHook(head.replace(/^#/, '')),
      markers: textMarkers(cap),
      owner: p.owner_comments || null,
    }
  })
  const formats = {}
  for (const r of rows) formats[r.format] = (formats[r.format] || 0) + 1

  // คอมเมนต์ของเจ้าของเพจ
  // อ่านแล้วไม่เจออะไรเลย (ไม่มีข้อความเจ้าของเพจและไม่มีคอมเมนต์คนอื่น) = อ่านหน้าไม่สำเร็จ ไม่นับเข้าค่ากลาง
  const tried = rows.filter((r) => r.owner && Array.isArray(r.owner.items))
  const withOwner = tried.filter((r) => r.owner.items.length || r.owner.others)
  const items = withOwner.flatMap((r) => r.owner.items.map((c) => ({ ...c, post: r.key })))
  const byOrder = {}
  for (const c of items) {
    const o = c.reply ? 'reply' : String(c.order)
    ;(byOrder[o] ||= []).push(c)
  }
  const orderStats = Object.fromEntries(Object.entries(byOrder).map(([o, cs]) => [o, { n: cs.length, chars_median: median(cs.map((c) => c.text.length)), reactions_median: median(cs.map((c) => c.reactions).filter((v) => Number.isFinite(v))), markers: Object.fromEntries(Object.keys(MARKERS).map((k) => [k, pct(cs.filter((c) => textMarkers(c.text)[k]).length, cs.length)])) }]))
  const ownerAll = withOwner.map((r) => r.owner.items.map((c) => c.text).join('\n'))
  const commentHeads = withOwner.map((r) => firstLine(r.owner.items.find((c) => !c.reply)?.text || '')).filter(Boolean)

  // แท็บ Reels
  const reels = Object.entries(json.reels || {}).map(([id, r]) => ({ id, ...r }))
  const views = reels.map((r) => r.views).filter((v) => Number.isFinite(v) && v > 0)
  const medV = median(views)

  const headPatterns = tally(rows.filter((r) => r.head), 'patterns')
  const hot = rows.filter((r) => r.x !== null && r.x >= 2)
  return {
    page: json.target || '',
    read_on: json.dry_run || null,
    posts: {
      n: rows.length,
      formats,
      eng_median: medE,
      head_len_median: median(rows.map((r) => r.head_len).filter((n) => n > 0)),
      cap_len_median: median(rows.map((r) => r.cap_len).filter((n) => n > 0)),
      hashtag_head_pct: pct(rows.filter((r) => r.hashtag_head).length, rows.length),
      question_head_pct: pct(rows.filter((r) => r.question_head).length, rows.length),
      bang_head_pct: pct(rows.filter((r) => r.bang_head).length, rows.length),
      ellipsis_head_pct: pct(rows.filter((r) => r.ellipsis_head).length, rows.length),
      head_patterns: Object.fromEntries(Object.entries(headPatterns).map(([id, n]) => [nameOf(id), n])),
      hot_patterns: Object.fromEntries(Object.entries(tally(hot, 'patterns')).map(([id, n]) => [nameOf(id), n])),
      hot: hot.length,
      caption_markers: Object.fromEntries(Object.keys(MARKERS).map((k) => [k, pct(rows.filter((r) => r.markers[k]).length, rows.length)])),
    },
    owner_comments: {
      posts_read: withOwner.length,
      empty_reads: tried.length - withOwner.length,
      items: items.length,
      per_post_median: median(withOwner.map((r) => r.owner.items.length)),
      chars_per_post_median: median(ownerAll.map((t) => t.length)),
      others_median: median(withOwner.map((r) => r.owner.others).filter((v) => Number.isFinite(v))),
      by_order: orderStats,
      markers_pct: Object.fromEntries(Object.keys(MARKERS).map((k) => [k, pct(ownerAll.filter((t) => textMarkers(t)[k]).length, ownerAll.length)])),
      head_patterns: Object.fromEntries(Object.entries(tally(commentHeads.map((h) => ({ p: classifyHook(h) })), 'p')).map(([id, n]) => [nameOf(id), n])),
    },
    reels: { n: reels.length, views_median: medV, with_caption: reels.filter((r) => r.caption).length, top: reels.filter((r) => Number.isFinite(r.views)).sort((a, b) => b.views - a.views).slice(0, 5).map((r) => ({ id: r.id, views: r.views, x: medV ? round1(r.views / medV) : null, head: firstLine(r.caption || '') })) },
    // ตัวอย่างบรรทัดแรก (ข้อความของเพจอื่น — เก็บใน .local เท่านั้น)
    examples: {
      top_posts: rows.slice().sort((a, b) => b.eng - a.eng).slice(0, 8).map((r) => ({ x: r.x, format: r.format, head: r.head, patterns: r.patterns.map(nameOf), link: r.link })),
      comment_heads: commentHeads.slice(0, 8),
    },
  }
}

// สรุปเป็นบรรทัดภาษาไทยสำหรับจอ (ตัวเลขล้วน ไม่มีข้อความของเพจอื่น)
export function studyLines(s) {
  const L = []
  const fm = Object.entries(s.posts.formats).map(([k, n]) => `${k} ${n}`).join(' · ')
  L.push(`[study] ${s.page || '(ไม่มีชื่อ)'}: โพสต์ ${s.posts.n} (${fm || '-'}) · เอ็นเกจค่ากลาง ${s.posts.eng_median ?? '-'} · แรงกว่าปกติ ${s.posts.hot}`)
  L.push(`[study] บรรทัดแรก: ยาวค่ากลาง ${s.posts.head_len_median ?? '-'} ตัวอักษร · ขึ้นต้นด้วย # ${s.posts.hashtag_head_pct}% · เป็นคำถาม ${s.posts.question_head_pct}% · มี ! ${s.posts.bang_head_pct}% · ค้างด้วย … ${s.posts.ellipsis_head_pct}%`)
  const hp = Object.entries(s.posts.head_patterns).slice(0, 6).map(([k, n]) => `${k} ${n}`).join(' · ')
  if (hp) L.push(`[study] สูตรของบรรทัดแรก: ${hp}`)
  const oc = s.owner_comments
  if (oc.posts_read) {
    L.push(`[study] คอมเมนต์เจ้าของเพจ: อ่าน ${oc.posts_read} โพสต์ · ${oc.items} ข้อความ (ค่ากลาง ${oc.per_post_median} ข้อความ/โพสต์ · รวม ${oc.chars_per_post_median} ตัวอักษร/โพสต์) · คอมเมนต์คนอื่นค่ากลาง ${oc.others_median ?? '-'}${oc.empty_reads ? ` · อ่านไม่ได้ ${oc.empty_reads} โพสต์ (ไม่นับ)` : ''}`)
    for (const [o, st] of Object.entries(oc.by_order)) L.push(`[study]   ข้อความที่ ${o}: ${st.n} ชิ้น · ยาวค่ากลาง ${st.chars_median} · ถูกใจค่ากลาง ${st.reactions_median ?? '-'}`)
    L.push(`[study]   โครง: ${Object.entries(oc.markers_pct).map(([k, v]) => `${k} ${v}%`).join(' · ')}`)
  } else {
    L.push('[study] ยังไม่มีคอมเมนต์ของเจ้าของเพจในคลัง (เพจไม่ได้ตั้ง owner_comments หรือยังไม่ถึงรอบ)')
  }
  if (s.reels.n) L.push(`[study] Reels: ${s.reels.n} คลิป · วิวค่ากลาง ${s.reels.views_median ?? '-'} · เปิดอ่านคำบรรยาย ${s.reels.with_caption}`)
  return L
}
