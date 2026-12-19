// เทสต์ตัวเฝ้าเพจ Facebook — ของปลอมแทน OpenCLI + โฟลเดอร์ชั่วคราวแทน ~/.research-browser (ห้ามจำลองบล็อก/บันทึกปลอมลงของจริง: แถวพักปลอม = DVX หยุดอ่าน 3 วัน)
// รัน: node --test server/research/social-watch.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Lock, LostLock, usageRows, readState } from './shared-browser.mjs'
import {
  FB_JS, SESSION, DEFAULTS, WatchError, Blocked, Hidden, CHROME_FLAGS, chromeArgs, chromeFlagsActive,
  targetId, fbKey, fbLink, richness, cleanCaption, tagsOf, mergePosts, prunePosts, eng, median, outliers, ideaRow, dueTargets, quotaLeft,
  createOc, unwrap, readFacebookPage, runFacebookWatch, pageStorePath,
  accountSettings, accountDir, resolveChromeProfileDir, chromeProfiles,
} from './social-watch.js'

const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix))
const TODAY = '2026-11-03'
const noSleep = async () => {}
const TARGETS = [
  { name: 'เพจทดสอบ A', url: 'https://www.facebook.com/TestPageA', group: 'competitor', every_days: 4 },
  { name: 'เพจทดสอบ B', url: 'https://www.facebook.com/TestPageB', group: 'media', every_days: 7 },
]
const CFG = { shared_browser: { wait_minutes: 0 }, fb_scroll_steps: 2, fb_max_posts: 12, fb_low_posts: 3 }

// โพสต์ตามรูปที่ FB_JS คืน (DOM) — ใส่คำ "ที่ดิน/ขายฝาก" ให้ผ่าน topic gate
function domPost(i, reactions, caption = `โพสต์ ${i} เรื่องขายฝากที่ดิน`) {
  return { pos: i, vid: null, fbids: [String(900000 + i)], perma: null, ext: null, format: 'photo', caption, m: { reactions, comments: 0, shares: 0, views: null } }
}
const fixturePosts = () => [domPost(1, 12), domPost(2, 9), domPost(3, 11), domPost(4, 60, 'ขายฝากที่ดินโทร 081-234-5678 ไลน์ @landdeal')]

// OpenCLI ปลอม: เรียก lock.require() ก่อนทุกคำสั่งเหมือนตัวจริง (ยกเว้น beat:false) · บันทึกทุกคำสั่งไว้ตรวจ
function fakeOc({ lockRef, connected = true, daemonRunning = true, blocked = null, posts = fixturePosts, onOpen = null, vis = null, aliases = ['research'], reelTiles = null, reelCaption = null, owner = null } = {}) {
  const calls = []
  const oc = async (args, opts = {}) => {
    if (opts.beat !== false && lockRef.lock) lockRef.lock.require()
    calls.push({ args, beat: opts.beat !== false })
    const [a, b] = args
    if (a === 'profile' && b === 'list') {
      const up = typeof connected === 'function' ? connected(calls) : connected
      return { ok: true, data: { daemonRunning: typeof daemonRunning === 'function' ? daemonRunning(calls) : daemonRunning, profiles: aliases.map((alias) => ({ alias, connected: up })) } }
    }
    if (a === 'daemon' && b === 'restart') return { ok: true, data: { restarted: true } }
    if (a === 'browser' && b === 'open') { oc.lastUrl = args[2]; if (onOpen) await onOpen(args[2], calls); return { ok: true, data: {} } }
    if (a === 'browser' && b === 'eval' && reelCaption !== null && /\/reel\/\d+$/.test(oc.lastUrl)) {
      return args[2].includes('clicked')
        ? { ok: true, data: { result: { clicked: true } } }
        : { ok: true, data: { result: { vis: 'visible', page: 'เพจคลิป', caption: reelCaption, m: { reactions: '498', comments: '9', shares: '1.2K' }, blocked: null } } }
    }
    if (a === 'browser' && b === 'eval' && reelTiles && oc.lastUrl.endsWith('/reels/')) return { ok: true, data: { result: { vis: 'visible', blocked: null, tiles: reelTiles } } }
    // หน้าโพสต์เดี่ยว (อ่านคอมเมนต์ของเจ้าของเพจ): ตัวกดขยาย = ไม่มีอะไรให้กด · ตัวอ่าน = ผลที่เทสต์กำหนด
    if (a === 'browser' && b === 'eval' && owner && /\/photo\/\?fbid=|\/posts\//.test(oc.lastUrl)) {
      return args[2].includes('let clicked') ? { ok: true, data: { result: { clicked: 0 } } } : { ok: true, data: { result: typeof owner === 'function' ? owner(oc.lastUrl) : owner } }
    }
    if (a === 'browser' && b === 'eval') {
      const v = typeof vis === 'function' ? vis(calls) : vis
      return { ok: true, data: { result: blocked ? { blocked, posts: [] } : { blocked: null, posts: posts(oc.lastUrl), ...(v ? { vis: v } : {}) } } }
    }
    if (a === 'browser' && b === 'scroll') return { ok: true, data: {} }
    if (a === 'browser' && b === 'close') return { ok: true, data: {} }
    throw new Error(`คำสั่งที่ไม่คาดคิด: ${args.slice(0, 2).join(' ')}`)
  }
  oc.calls = calls
  return oc
}

function harness(ocOpts = {}, extra = {}) {
  const base = tmp('sw-shared-')
  const storeDir = tmp('sw-store-')
  const lockRef = {}
  const oc = fakeOc({ lockRef, ...ocOpts })
  const clock = { t: 1_000_000 }
  const deps = {
    oc,
    sleep: async (ms) => { clock.t += ms },
    now: () => clock.t,
    random: () => 0.5,
    lockFactory: (opts) => (lockRef.lock = new Lock('assetx', opts)),
    today: TODAY,
    spawnChrome: () => false,
    log: () => {},
    ...(extra.deps || {}),
  }
  const run = (over = {}) => runFacebookWatch({ cfg: CFG, targets: TARGETS, storeDir, base, deps, ...over })
  return { base, storeDir, lockRef, oc, clock, deps, run }
}

const openCalls = (oc) => oc.calls.filter((c) => c.args[0] === 'browser' && c.args[1] === 'open')
const closeCalls = (oc) => oc.calls.filter((c) => c.args[0] === 'browser' && c.args[1] === 'close')

// ── FB_JS ──────────────────────────────────────────────────────────────────
test('FB_JS เป็น IIFE ล้วนที่ parse ผ่าน และยังมีตัวจับหน้า login/checkpoint (ไม่โดน template literal กิน \\/)', () => {
  assert.ok(FB_JS.startsWith('(() => {'), 'ต้องตัดคอมเมนต์หัวไฟล์ออกจนเหลือ IIFE')
  assert.doesNotThrow(() => new Function(`return ${FB_JS}`))
  for (const must of ['/^\\/(login|checkpoint)/.test(path)', "input[name=\"pass\"]", 'div[aria-posinset]', 'data-ad-comet-preview="message"', 'return { blocked: null, posts, vis: document.visibilityState };']) {
    assert.ok(FB_JS.includes(must), `ขาดข้อความต้นฉบับ: ${must}`)
  }
  assert.ok(!FB_JS.includes('`'), 'ต้นฉบับไม่มี backtick')
  // ส่วนเพิ่มของ AssetX 3 พ.ย. 2569: อ่านยอดจาก aria-label "Like: 47 people" เมื่อบรรทัด "All reactions:" หายไป (FB แสดงตัวเลขแยกหลักพร้อมตัวลวง)
  assert.ok(FB_JS.includes('AssetX addition'), 'ต้องมีส่วนเพิ่มของ AssetX (aria-label fallback)')
  assert.ok(/\(\?:Like\|ถูกใจ\):/.test(FB_JS), 'regex ยอดรีแอคชันจาก aria-label')
  assert.ok(FB_JS.indexOf('AssetX addition') < FB_JS.indexOf('const msgEl'), 'ส่วนเพิ่มอยู่ก่อนอ่านแคปชั่น (ยังอยู่ในลูปโพสต์)')
})

// ── pure functions ─────────────────────────────────────────────────────────
test('targetId: /p/<ชื่อ>-<เลข>/ ได้เลขเพจ (ต้นแบบได้ "p" ชนกันทุกเพจ) · profile.php?id · เลขล้วน · slug', () => {
  assert.equal(targetId({ url: 'https://www.facebook.com/p/Loan-DD-รับจำนองขายฝาก-ดอกเบี้ยต่ำ-61557696524403/' }), 'fb_61557696524403')
  assert.equal(targetId({ url: 'https://www.facebook.com/p/ลงทุนจำนอง-ขายฝาก-Land-for-Loan-100068212976075/' }), 'fb_100068212976075')
  assert.equal(targetId({ url: 'https://www.facebook.com/profile.php?id=61583179858522' }), 'fb_61583179858522')
  assert.equal(targetId({ url: 'https://www.facebook.com/61574180634668' }), 'fb_61574180634668')
  assert.equal(targetId({ url: 'https://www.facebook.com/Baania.Official/' }), 'fb_Baania.Official')
  assert.notEqual(targetId({ url: 'https://www.facebook.com/p/A-1' }), targetId({ url: 'https://www.facebook.com/p/B-2' }))
})

test('fbKey/fbLink: permalink.php คง story_fbid → โพสต์ต่างกันได้กุญแจต่างกัน · คลิป/รูปใช้ id · ลิงก์ตัด tracking', () => {
  const a = { perma: 'https://www.facebook.com/permalink.php?story_fbid=111&id=999&__cft__=x' }
  const b = { perma: 'https://www.facebook.com/permalink.php?story_fbid=222&id=999&__cft__=y' }
  assert.notEqual(fbKey(a), fbKey(b))
  assert.equal(fbLink(a, 'https://www.facebook.com/x'), 'https://www.facebook.com/permalink.php?story_fbid=111&id=999')
  assert.equal(fbKey({ vid: '77' }), 'v77')
  assert.equal(fbLink({ vid: '77' }), 'https://www.facebook.com/watch/?v=77')
  assert.equal(fbKey({ fbids: ['5', '6'] }), 'p5')
  assert.equal(fbLink({ fbids: ['5'] }), 'https://www.facebook.com/photo/?fbid=5')
  assert.match(fbKey({ caption: 'สวัสดี' }), /^h[0-9a-f]{14}$/)
  assert.equal(fbKey({}), null)
  assert.equal(fbLink({}, 'https://www.facebook.com/page'), 'https://www.facebook.com/page')
  assert.ok(richness({ m: { reactions: 1, comments: null }, caption: 'ab' }) > richness({ m: { reactions: null }, caption: 'abcdef' }))
})

test('mergePosts: แคปชั่นผ่านตัวลบข้อมูลบุคคลก่อนลงคลัง · ยาวกว่าหลังล้างชนะ · ป้าย Facebook/ปุ่มแปลถูกตัด · hist ไม่เกิน 30 · prune', () => {
  const store = { target: 'x', posts: {} }
  const p = { key: 'p1', format: 'photo', link: 'https://www.facebook.com/photo/?fbid=1', caption: 'Facebook\nขายฝากที่ดิน โทร 081-234-5678 LINE: @deal99\nSee original', m: { reactions: 5, comments: 1, shares: 0, views: null } }
  const seen = mergePosts(store, [p], '2026-11-01')
  assert.deepEqual(seen, ['p1'])
  const rec = store.posts.p1
  assert.equal(rec.caption, 'ขายฝากที่ดิน โทร [ลบ] [ลบ]')
  assert.ok(!/081|@deal99|Facebook|See original/.test(rec.caption))
  assert.equal(rec.first_seen, '2026-11-01')
  assert.deepEqual(rec.m0, p.m)
  // รอบถัดไป: แคปชั่นสั้นกว่าไม่ทับของเดิม · ตัวเลขอัปเดต · hist เพิ่มวัน
  mergePosts(store, [{ ...p, caption: 'ขายฝาก', m: { reactions: 9, comments: 2, shares: 1, views: null } }], '2026-11-02')
  assert.equal(store.posts.p1.caption, 'ขายฝากที่ดิน โทร [ลบ] [ลบ]')
  assert.equal(store.posts.p1.m.reactions, 9)
  assert.equal(store.posts.p1.last_seen, '2026-11-02')
  assert.deepEqual(store.posts.p1.hist, [['2026-11-01', 5, 1, 0, null], ['2026-11-02', 9, 2, 1, null]])
  mergePosts(store, [{ ...p, m: { reactions: 10, comments: 2, shares: 1, views: null } }], '2026-11-02')
  assert.equal(store.posts.p1.hist.length, 2, 'วันเดียวกันทับแถวเดิม')
  for (let i = 0; i < 40; i++) mergePosts(store, [p], `2026-12-${String((i % 28) + 1).padStart(2, '0')}`)
  assert.ok(store.posts.p1.hist.length <= 30)
  store.posts.old = { first_seen: '2026-01-01', last_seen: '2026-01-02', m: {}, caption: '' }
  assert.equal(prunePosts(store, '2026-11-03', 120), 1)
  assert.ok(!store.posts.old)
  assert.equal(cleanCaption('Facebook\nFacebook\nสวัสดี\n· Rate this translation'), 'สวัสดี')
  assert.deepEqual(tagsOf('#ขายฝาก #Land #ขายฝาก.'), ['#land', '#ขายฝาก'])
})

test('outliers: ต้องมีฐาน ≥ 4 โพสต์ · แรง ≥ 2 เท่า + eng ≥ 10 · แคปชั่นต้องผ่าน topic gate · ข้ามที่เคยเป็นไอเดีย · ≤ 2 ต่อเพจ', () => {
  const store = { posts: {} }
  const mk = (k, reactions, caption, extra = {}) => { store.posts[k] = { first_seen: '2026-11-01', caption, m: { reactions, comments: 0, shares: 0, views: null }, ...extra } }
  mk('a', 10, 'ขายฝากที่ดิน 1'); mk('b', 10, 'ขายฝากที่ดิน 2'); mk('c', 10, 'ขายฝากที่ดิน 3')
  assert.deepEqual(outliers(store, ['a', 'b', 'c'], TODAY), [], 'แค่ 3 โพสต์ ยังไม่มีฐาน')
  mk('d', 10, 'ขายฝากที่ดิน 4'); mk('hot', 50, 'โฉนดที่ดินแปลงนี้ขายฝากได้')
  const hits = outliers(store, ['a', 'b', 'c', 'd', 'hot'], TODAY)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].key, 'hot')
  assert.equal(hits[0].by, 'eng')
  assert.ok(Math.abs(hits[0].ratio - 50 / 10) < 1e-9)
  assert.equal(hits[0].base_e, 10)
  mk('offtopic', 500, 'ขอบคุณลูกค้าทุกท่าน สุขสันต์วันปีใหม่')
  assert.equal(outliers(store, ['offtopic'], TODAY).length, 0, 'ไม่มีคำอสังหาฯ ไม่เข้าคิว (กันโฆษณาเรื่องอื่นของเพจ)')
  mk('tiny', 8, 'ที่ดิน'); // 8/10 < 2 เท่า
  assert.equal(outliers(store, ['tiny'], TODAY).length, 0)
  mk('done', 90, 'ขายฝาก', { idea: '2026-11-01' })
  assert.equal(outliers(store, ['done'], TODAY).length, 0, 'เคยเข้าคิวแล้วไม่เสนอซ้ำ')
  mk('h2', 400, 'คอนโด'); mk('h3', 450, 'ทาวน์โฮม')
  const top = outliers(store, ['hot', 'h2', 'h3'], TODAY)
  assert.equal(top.length, 2, 'เพดาน 2 ต่อเพจ แรงสุดก่อน (median ขยับเป็น 30 → hot ไม่ถึง 2 เท่าแล้ว)')
  assert.deepEqual(top.map((x) => x.key), ['h3', 'h2'])
  // คลิป: เทียบวิวกับคลิป ≥ 3 ตัว
  const vs = { posts: {} }
  for (const [k, v] of [['v1', 1000], ['v2', 1200], ['v3', 900], ['v4', 1100]]) vs.posts[k] = { first_seen: TODAY, format: 'video', caption: 'ที่ดิน', m: { reactions: 1, comments: 0, shares: 0, views: v } }
  vs.posts.viral = { first_seen: TODAY, format: 'video', caption: 'ขายฝากที่ดิน', m: { reactions: 2, comments: 0, shares: 0, views: 9000 } }
  const vh = outliers(vs, ['viral'], TODAY)
  assert.equal(vh[0]?.by, 'views')
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([1, 2, 3, 4]), 2.5)
  assert.equal(eng({ reactions: 1, comments: 2, shares: 3 }), 1 + 4 + 9)
})

test('ideaRow: source social · subtype social_fb · กุญแจ sw:fb:<tid>:<key> · คะแนนในช่วงเลนอื่น (+0.3 คู่แข่ง · เพดาน 6.2) · ไม่มีเบอร์/LINE หลุด', () => {
  const target = { name: 'เพจคู่แข่ง', url: 'https://www.facebook.com/Cashpital', group: 'competitor' }
  const rec = { first_seen: '2026-11-03', format: 'photo', link: 'https://www.facebook.com/photo/?fbid=5', caption: 'รับขายฝากที่ดิน ดอกต่ำ โทร 081-234-5678\nไลน์ @cash', m: { reactions: 50, comments: 4, shares: 2, views: null } }
  const row = ideaRow(target, rec, { key: 'p5', ratio: 2.0, by: 'eng', base_e: 25, base_v: null }, TODAY, { audience: ['B'] })
  assert.equal(row.source, 'social')
  assert.equal(row.subtype, 'social_fb')
  assert.equal(row.status, 'new')
  assert.equal(row.external_key, 'sw:fb:fb_Cashpital:p5')
  assert.equal(row.source_label, 'Facebook · เพจคู่แข่ง')
  assert.equal(row.url, 'https://www.facebook.com/photo/?fbid=5')
  assert.equal(row.score, 4.9, '3.8 + 0.4×2 = 4.6 +0.3 คู่แข่ง')
  assert.deepEqual(row.audience, ['B'])
  assert.match(row.title, /^รูปแรงกว่าปกติของเพจ 2\.0 เท่า — รับขายฝากที่ดิน ดอกต่ำ โทร \[ลบ\]$/)
  assert.ok(!/081|@cash/.test(row.title + row.summary), 'เบอร์/LINE ต้องถูกลบ')
  assert.ok(row.summary.includes('❤️ 50 · 💬 4 · ↗️ 2'))
  assert.ok(row.summary.includes('โพสต์ปกติของเพจ ≈ 25 เอ็นเกจ'))
  assert.ok(row.summary.includes('เห็นครั้งแรก 3 พ.ย. 2026'))
  assert.ok(row.summary.includes('กลุ่มเพจ: คู่แข่ง'))
  const media = ideaRow({ name: 'สื่อ', url: 'https://www.facebook.com/M', group: 'media' }, { ...rec, format: 'video' }, { key: 'v1', ratio: 9, by: 'views', base_e: 5, base_v: 1000 }, TODAY)
  assert.equal(media.score, 6.2, 'เพดาน 6.2 ไม่แซงเลนทางการ')
  assert.ok(media.summary.includes('คลิปปกติของเพจ ≈ 1K วิว'))
  assert.equal(media.audience, null)
  assert.ok(media.title.startsWith('คลิปแรงกว่าปกติของเพจ 9.0 เท่า'))
  const weird = ideaRow({ name: 'x', url: 'https://www.facebook.com/x', group: 'shop' }, rec, { key: 'k', ratio: 2, by: 'eng', base_e: 1 }, TODAY)
  assert.ok(weird.summary.includes('กลุ่มเพจ: สื่อ'), 'group ที่ไม่รู้จักตกไปใช้คำใบ้ของ media')
  assert.equal(weird.score, 4.6)
})

test('dueTargets: ค้างนานสุดก่อน · ไม่เคยเยี่ยมก่อน · every_days · enabled:false ข้าม · จำกัดจำนวน', () => {
  const ts = [
    { name: 'a', url: 'https://www.facebook.com/a', every_days: 4 },
    { name: 'b', url: 'https://www.facebook.com/b', every_days: 7 },
    { name: 'c', url: 'https://www.facebook.com/c', every_days: 4, enabled: false },
    { name: 'd', url: 'https://www.facebook.com/d', every_days: 4 },
  ]
  const visits = { fb_a: '2026-10-25', fb_b: '2026-11-01' } // a เลยรอบ 5 วัน · b ยังไม่ถึง · d ไม่เคย
  assert.deepEqual(dueTargets(ts, visits, TODAY, 4).map((t) => t.name), ['d', 'a'])
  assert.deepEqual(dueTargets(ts, visits, TODAY, 1).map((t) => t.name), ['d'])
  assert.deepEqual(dueTargets(ts, { fb_a: '2026-10-30', fb_b: TODAY, fb_d: '2026-10-29' }, TODAY, 4).map((t) => t.name), ['d', 'a'], 'd ค้าง 5 วัน > a ค้าง 4')
  assert.deepEqual(dueTargets(ts, { fb_a: '2026-10-30', fb_d: '2026-10-29' }, TODAY, 4).map((t) => t.name), ['b', 'd', 'a'], 'ไม่เคยเยี่ยมมาก่อนทุกเพจ')
  assert.deepEqual(dueTargets(ts, { fb_a: TODAY, fb_b: TODAY, fb_d: TODAY }, TODAY, 4), [])
})

test('quotaLeft: min(12 − รวมทุกโปรเจกต์, 4 − ของ assetx) · แถวสรุป (pages ว่าง) ไม่นับ', () => {
  const rows = [
    { project: 'dvx', date: TODAY, pages: { facebook: 6 } },
    { project: 'dvx', date: TODAY, pages: {}, opened: { facebook: 6 } },
    { project: 'assetx', date: TODAY, pages: { facebook: 1 } },
    { project: 'assetx', date: '2026-11-02', pages: { facebook: 4 } },
  ]
  assert.deepEqual(quotaLeft({ rows, today: TODAY }), { left: 3, total: 7, own: 1 })
  assert.equal(quotaLeft({ rows: [{ project: 'dvx', date: TODAY, pages: { facebook: 12 } }], today: TODAY }).left, 0)
  assert.equal(quotaLeft({ rows: [], today: TODAY }).left, 4)
})

// ── OpenCLI wrapper ────────────────────────────────────────────────────────
test('createOc: เรียก node main.js ตรง ๆ จากโฟลเดอร์บ้าน · ตอบไม่ใช่ JSON / ok:false / หมดเวลา = WatchError · ต้องถือกุญแจก่อน (beat) ยกเว้น beat:false', async () => {
  const mainJs = fileURLToPath(import.meta.url) // ไฟล์ที่มีอยู่จริง แทน OpenCLI
  const seen = []
  const mk = (stdout, err = null) => (file, args, opts, cb) => { seen.push({ file, args, opts }); cb(err, stdout, '') }
  const base = tmp('oc-')
  const lock = new Lock('assetx', { base })
  const oc = createOc({ lock, mainJs, execFileImpl: mk('{"ok":true,"data":{"result":{"x":1}}}') })
  await assert.rejects(oc(['profile', 'list']), LostLock, 'ไม่ได้ถือกุญแจ = ห้ามใช้ browser')
  assert.equal(seen.length, 0)
  lock.tryAcquire()
  assert.deepEqual(unwrap(await oc(['profile', 'list'])), { x: 1 })
  assert.equal(seen[0].file, process.execPath)
  assert.deepEqual(seen[0].args, [mainJs, 'profile', 'list'])
  assert.equal(seen[0].opts.cwd, os.homedir())
  assert.equal(seen[0].opts.windowsHide, true)
  await assert.rejects(createOc({ lock, mainJs, execFileImpl: mk('Error: boom') })(['browser', 'open', 'u']), (e) => e instanceof WatchError && /ไม่ใช่ JSON/.test(e.message))
  await assert.rejects(createOc({ lock, mainJs, execFileImpl: mk('{"ok":false,"error":{"message":"no bridge"}}') })(['browser', 'open', 'u']), /no bridge/)
  await assert.rejects(createOc({ lock, mainJs, execFileImpl: mk('', Object.assign(new Error('t'), { killed: true })) })(['browser', 'eval', 'x'], { timeoutMs: 1500 }), /ช้าเกิน 2 วิ/)
  lock.release()
  // beat:false (ใช้ตอน browser close) ไม่ต้องถือกุญแจ
  const r = await createOc({ lock, mainJs, execFileImpl: mk('{"ok":true}') })(['browser', 'close'], { beat: false })
  assert.equal(r.ok, true)
  await assert.rejects(createOc({ mainJs: path.join(base, 'missing.js'), execFileImpl: mk('{}') })(['profile', 'list']), /ไม่พบ OpenCLI/)
})

test('readFacebookPage: เปิด → eval/เลื่อนทุกจอ → รวมโพสต์ซ้ำเอาชุดที่รวยกว่า · หยุดเมื่อครบ fb_max_posts หรือ 3 รอบไม่มีใหม่ · เจอ blocked โยน Blocked', async () => {
  const lockRef = {}
  let evals = 0
  const oc = fakeOc({ lockRef, posts: () => { evals += 1; return evals === 1 ? [domPost(1, 1, 'ที่ดิน'), { ...domPost(2, 2, 'สั้น'), m: { reactions: null, comments: null, shares: null, views: null } }] : [{ ...domPost(2, 2, 'ยาวกว่าและมีตัวเลขครบ'), m: { reactions: 2, comments: 1, shares: 0, views: null } }] } })
  const posts = await readFacebookPage({ target: TARGETS[0], cfg: { fb_scroll_steps: 10, fb_max_posts: 12 }, oc, sleep: noSleep, random: () => 0 })
  assert.equal(posts.length, 2)
  assert.equal(posts[1].caption, 'ยาวกว่าและมีตัวเลขครบ', 'ชุดที่รวยกว่าชนะ')
  assert.equal(posts[1].m.comments, 1)
  assert.equal(posts[0].link, 'https://www.facebook.com/photo/?fbid=900001')
  assert.equal(posts[0].posted, null, 'FB ซ่อนเวลาโพสต์ → ใช้ first_seen แทน')
  const evalCalls = oc.calls.filter((c) => c.args[1] === 'eval')
  assert.equal(evalCalls.length, 4, 'จอแรกได้ 2 · อีก 3 จอไม่มีโพสต์ใหม่แล้วหยุด')
  for (const c of oc.calls.filter((x) => x.args[0] === 'browser')) {
    assert.deepEqual(c.args.slice(-6), ['--session', 'assetxwatch', '--window', 'background', '--profile', 'research'])
  }
  assert.equal(evalCalls[0].args[2], FB_JS, 'ส่ง FB_JS ต้นฉบับทั้งก้อน')
  await assert.rejects(readFacebookPage({ target: TARGETS[0], cfg: {}, oc: fakeOc({ lockRef, blocked: 'checkpoint' }), sleep: noSleep }), Blocked)
})

// ── รอบเต็ม (ข้อตกลง 4.6) ─────────────────────────────────────────────────
test('รอบปกติ: ถือ/ปล่อยกุญแจ · จดทีละเพจก่อนเปิด + แถวสรุป · ปิดแค่ session assetxwatch (beat:false) · เยี่ยมแล้ว · ไอเดียเมื่อแรงกว่าฐาน', async () => {
  // เพจ B ได้ 3 โพสต์ (ไม่ต่ำกว่าเกณฑ์ 3 · แต่ยังไม่ถึงฐาน 4 → ไม่มีไอเดีย)
  const h = harness({ posts: (url) => (/TestPageB/.test(url) ? fixturePosts().slice(0, 3) : fixturePosts()) })
  // เพจ A มีฐาน 4 โพสต์เก่าในคลังแล้ว → โพสต์ 60 รีแอคชันแรง 5 เท่า
  const tidA = targetId(TARGETS[0])
  const seed = { target: 'เพจทดสอบ A', posts: {} }
  for (let i = 1; i <= 3; i++) seed.posts[`p${900000 + i}`] = { first_seen: '2026-10-28', last_seen: '2026-10-28', caption: `ขายฝากที่ดิน ${i}`, format: 'photo', m: { reactions: 10 + i, comments: 0, shares: 0, views: null }, hist: [] }
  seed.posts.pold = { first_seen: '2026-10-28', last_seen: '2026-10-28', caption: 'ที่ดินเก่า', format: 'photo', m: { reactions: 12, comments: 0, shares: 0, views: null }, hist: [] }
  fs.mkdirSync(path.dirname(pageStorePath(h.storeDir, tidA)), { recursive: true })
  fs.writeFileSync(pageStorePath(h.storeDir, tidA), JSON.stringify(seed))

  const out = await h.run()
  assert.equal(out.status, 'ok')
  assert.deepEqual(out.result, [])
  assert.equal(out.opened.facebook, 2)
  assert.equal(out.pages.length, 2)
  assert.ok(!fs.existsSync(path.join(h.base, 'lock.json')), 'ปล่อยกุญแจแล้ว')
  const rows = usageRows(h.base)
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.slice(0, 2).map((r) => [r.project, r.date, r.pages.facebook, r.result]), [['assetx', TODAY, 1, 'open'], ['assetx', TODAY, 1, 'open']])
  assert.deepEqual([rows[2].pages, rows[2].opened, rows[2].result], [{}, { facebook: 2 }, 'ok'])
  assert.ok(!fs.existsSync(path.join(h.base, 'state.json')), 'อ่านสำเร็จโดยไม่มีแถวพัก = ไม่เขียน state.json')
  // ลำดับคำสั่ง: profile list → เปิด/eval/เลื่อน ×2 เพจ → close ท้ายสุด beat:false
  assert.deepEqual(h.oc.calls[0].args, ['profile', 'list'])
  const last = h.oc.calls.at(-1)
  assert.deepEqual(last.args, ['browser', 'close', '--session', SESSION, '--profile', 'research'])
  assert.equal(last.beat, false)
  assert.equal(closeCalls(h.oc).length, 1)
  assert.equal(openCalls(h.oc).length, 2)
  const allowed = new Set(['profile list', 'daemon restart', 'browser open', 'browser eval', 'browser scroll', 'browser close'])
  for (const c of h.oc.calls) assert.ok(allowed.has(c.args.slice(0, 2).join(' ')), `คำสั่งนอกรายการอ่านอย่างเดียว: ${c.args.slice(0, 2).join(' ')}`)
  // สถานะของเรา
  const state = JSON.parse(fs.readFileSync(path.join(h.storeDir, 'state.json'), 'utf8'))
  assert.deepEqual(state.visits, { [tidA]: TODAY, [targetId(TARGETS[1])]: TODAY })
  assert.equal(state.last_round.status, 'ok')
  const storeA = JSON.parse(fs.readFileSync(pageStorePath(h.storeDir, tidA), 'utf8'))
  assert.equal(Object.keys(storeA.posts).length, 5)
  assert.equal(storeA.posts.p900004.caption, 'ขายฝากที่ดินโทร [ลบ] [ลบ]', 'แคปชั่นในคลังผ่านตัวลบข้อมูลบุคคล')
  assert.equal(out.rows.length, 1, 'เพจ A มีฐาน → โพสต์ 60 แรง · เพจ B ยังไม่มีฐาน (3 โพสต์)')
  assert.equal(out.rows[0].row.external_key, `sw:fb:${tidA}:p900004`)
  assert.equal(out.rows[0].row.source, 'social')
  assert.ok(!/081-234|@landdeal/.test(JSON.stringify(out.rows[0].row)))
  assert.equal(out.pages[1].posts, 3)
  assert.equal(out.pages[1].new, 3)
  assert.equal(out.pages[1].hits, 0)
  assert.equal(out.pages[1].low, false)
})

test('เจอ checkpoint: เขียนแถวพักร่วม by=assetx · หยุดเลนทันที · แถวสรุปบอก blocked:facebook · ไม่นับว่าเยี่ยม', async () => {
  const h = harness({ blocked: 'checkpoint' })
  const out = await h.run()
  assert.equal(out.status, 'blocked')
  assert.deepEqual(out.result, ['blocked:facebook'])
  const st = readState(h.base)
  assert.equal(st.blocked.facebook.by, 'assetx')
  assert.equal(st.blocked.facebook.at, TODAY)
  assert.match(st.blocked.facebook.why, /checkpoint/)
  assert.equal(st.updated_by, 'assetx')
  const rows = usageRows(h.base)
  assert.equal(rows.length, 2, 'เปิดเพจแรกเพจเดียวแล้วหยุด + แถวสรุป')
  assert.equal(rows[0].result, 'open')
  assert.equal(rows[1].result, 'blocked:facebook')
  assert.deepEqual(rows[1].opened, { facebook: 1 })
  assert.equal(openCalls(h.oc).length, 1)
  assert.equal(closeCalls(h.oc).length, 1)
  assert.ok(!fs.existsSync(path.join(h.base, 'lock.json')))
  assert.deepEqual(out.visited, [])
  const state = JSON.parse(fs.readFileSync(path.join(h.storeDir, 'state.json'), 'utf8'))
  assert.deepEqual(state.visits, {})
  // รอบถัดไป (วันเดียวกันของเรา = ข้ามด้วย already_today อยู่แล้ว) → ลองวันถัดไป: แถวพักยังไม่ครบ 3 วัน = ไม่เปิด
  const next = await h.run({ deps: { ...h.deps, today: '2026-11-05' } })
  assert.equal(next.status, 'blocked_shared')
  assert.equal(openCalls(h.oc).length, 1, 'ไม่เปิดเพจเพิ่ม')
})

test('อีกฝั่ง (DVX) ตั้งพักไว้ → ไม่รอกุญแจ ไม่เปิดเพจ ไม่จดอะไร · ครบ 3 วันแล้วอ่านสำเร็จ = ล้างแถวพัก', async () => {
  const h = harness()
  const dvx = new Lock('dvx', { base: h.base })
  dvx.tryAcquire()
  dvx.setBlocked('facebook', 'Facebook ขอ checkpoint (จาก DVX)', '2026-11-02')
  dvx.release()
  const out = await h.run()
  assert.equal(out.status, 'blocked_shared')
  assert.equal(h.oc.calls.length, 0)
  assert.equal(usageRows(h.base).length, 0)
  assert.ok(!fs.existsSync(path.join(h.base, 'lock.json')))
  assert.match(out.lines[0], /dvx/)
  // 3 วันผ่านไป → อ่านได้ → clearBlocked (เขียนเฉพาะตอนมีแถว)
  const h2 = harness()
  const d2 = new Lock('dvx', { base: h2.base })
  d2.tryAcquire(); d2.setBlocked('facebook', 'เก่า', '2026-10-30'); d2.release()
  const out2 = await h2.run()
  assert.equal(out2.status, 'ok')
  assert.deepEqual(readState(h2.base).blocked, {})
  assert.equal(readState(h2.base).updated_by, 'assetx')
})

test('โควตา: บัญชีร่วมเปิดครบ 12 → ไม่รอกุญแจ · AssetX อ่านแล้ววันนี้ → ข้าม (รอบสำรอง) · เหลือ 1 → อ่านแค่ 1', async () => {
  const h = harness()
  fs.writeFileSync(path.join(h.base, 'usage.jsonl'), `${JSON.stringify({ project: 'dvx', date: TODAY, pages: { facebook: 12 }, result: 'open' })}\n`)
  const out = await h.run()
  assert.equal(out.status, 'quota_full')
  assert.equal(h.oc.calls.length, 0)
  assert.equal(usageRows(h.base).length, 1, 'ไม่จดอะไรเพิ่ม')

  const h2 = harness()
  fs.writeFileSync(path.join(h2.base, 'usage.jsonl'), `${JSON.stringify({ project: 'assetx', date: TODAY, pages: { facebook: 1 }, result: 'open' })}\n`)
  const out2 = await h2.run()
  assert.equal(out2.status, 'already_today')
  assert.equal(h2.oc.calls.length, 0)

  const h3 = harness()
  fs.writeFileSync(path.join(h3.base, 'usage.jsonl'), `${JSON.stringify({ project: 'dvx', date: TODAY, pages: { facebook: 11 }, result: 'open' })}\n`)
  const out3 = await h3.run()
  assert.equal(out3.status, 'ok')
  assert.equal(out3.opened.facebook, 1, 'เหลือโควตา 1 → อ่านเพจเดียว')
  assert.equal(out3.picked, 1)
})

test('browser ไม่ว่าง (DVX ถือกุญแจสด) → รอตาม wait_minutes แล้วข้าม บอกว่าใครถือ · ไม่แตะ browser', async () => {
  const h = harness()
  const dvx = new Lock('dvx', { base: h.base, purpose: 'social_watch' })
  dvx.tryAcquire()
  const out = await h.run()
  assert.equal(out.status, 'browser_busy')
  assert.equal(out.holder.project, 'dvx')
  assert.equal(h.oc.calls.length, 0)
  assert.equal(usageRows(h.base).length, 0)
  assert.equal(new Lock('x', { base: h.base }).holder().project, 'dvx', 'ไม่ลบกุญแจของคนอื่น')
  dvx.release()
})

test('กุญแจหลุดกลางรอบ (อีกฝั่งยึดไป): หยุดอ่านทันที · เพจที่จดก่อนเปิดยังนับ · ไม่มีแถวสรุป · ปล่อยได้ไม่โยน · ยังสั่งปิด session ของเรา', async () => {
  const h = harness({
    onOpen: (url) => {
      if (/TestPageB/.test(url)) {
        // จำลองว่ากุญแจของเราค้างแล้ว DVX ยึดไป (ลบของเรา สร้างของเขา)
        fs.unlinkSync(path.join(h.base, 'lock.json'))
        new Lock('dvx', { base: h.base }).tryAcquire()
      }
    },
  })
  const out = await h.run()
  assert.equal(out.status, 'lost_lock')
  assert.deepEqual(out.result, ['lost_lock'])
  const rows = usageRows(h.base)
  assert.equal(rows.length, 2, 'เปิด 2 เพจ (จดก่อนเปิด) · ไม่มีแถวสรุป')
  assert.ok(rows.every((r) => r.result === 'open'))
  assert.equal(new Lock('x', { base: h.base }).holder().project, 'dvx', 'ห้ามลบกุญแจของคนอื่นตอนปล่อย')
  assert.equal(closeCalls(h.oc).length, 1, 'ยังสั่งปิด session assetxwatch (beat:false)')
  assert.equal(out.pages.length, 2)
  assert.equal(out.pages[0].posts, 4, 'เพจแรกอ่านจบและเก็บไว้')
  assert.deepEqual(out.visited, [targetId(TARGETS[0])])
})

test('หมดงบเวลา: ไม่เปิดเพจใหม่หลัง no_new_page_sec · ที่เหลือไม่นับว่าเยี่ยม · แถวสรุป result=budget', async () => {
  const h = harness()
  const out = await h.run({ cfg: { ...CFG, shared_browser: { wait_minutes: 0, no_new_page_sec: 5, no_reread_sec: 6 } } })
  assert.equal(out.status, 'ok')
  assert.deepEqual(out.result, ['budget'])
  assert.equal(out.opened.facebook, 1)
  assert.equal(openCalls(h.oc).length, 1)
  const rows = usageRows(h.base)
  assert.equal(rows.length, 2)
  assert.equal(rows[1].result, 'budget')
  assert.deepEqual(out.visited, [targetId(TARGETS[0])])
  assert.ok(out.lines.some((l) => /หมดงบเวลา/.test(l)))
})

test('ได้น้อยผิดปกติ (< 3 โพสต์): เปิดใหม่ 1 ครั้งถ้ายังอยู่ในงบ · ยังน้อย = ไม่นับว่าเยี่ยม · โควตานับครั้งเดียว', async () => {
  const h = harness({ posts: () => [domPost(1, 5, 'ที่ดิน')] })
  const out = await h.run({ targets: [TARGETS[0]] })
  assert.equal(out.status, 'ok')
  assert.equal(openCalls(h.oc).length, 2, 'เปิดซ้ำ 1 ครั้ง')
  assert.equal(out.pages[0].low, true)
  assert.deepEqual(out.visited, [])
  const rows = usageRows(h.base)
  assert.equal(rows.filter((r) => r.result === 'open').length, 1, 'เปิดซ้ำเพจเดิมไม่จดเพิ่ม')
  assert.equal(rows.at(-1).opened.facebook, 1)
  // หมดงบเปิดซ้ำ → ไม่เปิดใหม่ ติด budget
  const h2 = harness({ posts: () => [domPost(1, 5, 'ที่ดิน')] })
  const out2 = await h2.run({ targets: [TARGETS[0]], cfg: { ...CFG, shared_browser: { wait_minutes: 0, no_new_page_sec: 300, no_reread_sec: 1 } } })
  assert.equal(openCalls(h2.oc).length, 1)
  assert.deepEqual(out2.result, ['budget'])
  assert.equal(out2.pages[0].low, true)
})

// ── หน้าต่างถูกซ่อน (3 พ.ย. 2569 ต้นเหตุ "เพจละ 1 โพสต์" — ยกจาก DVX commit 2e6fcdd มาใส่ 6 พ.ย.) ──
test('readFacebookPage: หน้าต่างถูกซ่อน + ได้ < 3 โพสต์ = โยน Hidden (อ่านครั้งเดียว ไม่เลื่อน) · ซ่อนแต่ได้พอ = เก็บที่ได้ ไม่โยน · มองเห็น = เลื่อนต่อปกติ', async () => {
  const lockRef = {}
  const hidden1 = fakeOc({ lockRef, vis: 'hidden', posts: () => [domPost(1, 5, 'ที่ดิน')] })
  await assert.rejects(readFacebookPage({ target: TARGETS[0], cfg: CFG, oc: hidden1, sleep: noSleep, random: () => 0 }), (e) => e instanceof Hidden && e.name === 'Hidden' && /ถูกซ่อน/.test(e.message) && /เห็น 1 โพสต์/.test(e.message))
  assert.equal(hidden1.calls.filter((c) => c.args[1] === 'eval').length, 1, 'อ่านครั้งเดียวแล้วหยุด')
  assert.equal(hidden1.calls.filter((c) => c.args[1] === 'scroll').length, 0, 'ไม่เลื่อนต่อ')
  assert.ok(!(new Hidden('x') instanceof Blocked), 'Hidden ไม่ใช่ Blocked (ไม่พักบัญชี 3 วัน)')
  assert.ok(new Hidden('x') instanceof WatchError)
  const hidden4 = fakeOc({ lockRef, vis: 'hidden', posts: () => fixturePosts() })
  const got = await readFacebookPage({ target: TARGETS[0], cfg: { ...CFG, fb_scroll_steps: 10 }, oc: hidden4, sleep: noSleep, random: () => 0 })
  assert.equal(got.length, 4, 'ซ่อนแต่ได้ ≥ 3 แล้ว = เก็บที่ได้')
  assert.equal(hidden4.calls.filter((c) => c.args[1] === 'scroll').length, 0, 'ซ่อนอยู่ = ไม่เลื่อนต่อ')
  const visible = fakeOc({ lockRef, vis: 'visible', posts: () => fixturePosts() })
  const all = await readFacebookPage({ target: TARGETS[0], cfg: { ...CFG, fb_scroll_steps: 10 }, oc: visible, sleep: noSleep, random: () => 0 })
  assert.equal(all.length, 4)
  assert.ok(visible.calls.filter((c) => c.args[1] === 'scroll').length >= 1, 'มองเห็น = เลื่อนโหลดต่อ')
})

test('รอบที่หน้าต่างถูกซ่อน: หยุดเลนทันที · ไม่เปิดซ้ำ · ไม่นับว่าเยี่ยม · ไม่เขียนแถวพักร่วม · แถวสรุป hidden:facebook · บอกว่า Chrome มีค่ากันหยุดวาดไหม', async () => {
  const h = harness({ vis: 'hidden', posts: () => [domPost(1, 5, 'ที่ดิน')] }, { deps: { chromeFlagsActive: async () => false } })
  const out = await h.run()
  assert.equal(out.status, 'hidden')
  assert.deepEqual(out.result, ['hidden:facebook'])
  assert.equal(openCalls(h.oc).length, 1, 'เปิดเพจแรกเพจเดียว ไม่เปิดซ้ำ ไม่ไปเพจถัดไป')
  assert.equal(closeCalls(h.oc).length, 1)
  assert.equal(out.pages.length, 1)
  assert.equal(out.pages[0].fail, 'hidden')
  assert.deepEqual(out.visited, [])
  assert.deepEqual(readState(h.base).blocked, {}, 'ไม่ใช่บล็อก — ไม่พักร่วม')
  const rows = usageRows(h.base)
  assert.equal(rows.length, 2, 'จดก่อนเปิด 1 แถว + แถวสรุป')
  assert.equal(rows[1].result, 'hidden:facebook')
  assert.deepEqual(rows[1].opened, { facebook: 1 })
  assert.equal(out.chrome_flags_active, false)
  assert.ok(out.lines.some((l) => /ถูกซ่อน/.test(l) && /ไอคอนบนเดสก์ท็อป/.test(l)), 'บอกวิธีแก้เมื่อ Chrome ไม่มีค่า')
  assert.ok(!fs.existsSync(path.join(h.base, 'lock.json')))
  const state = JSON.parse(fs.readFileSync(path.join(h.storeDir, 'state.json'), 'utf8'))
  assert.deepEqual(state.visits, {})
  assert.equal(state.last_round.status, 'hidden')
  // Chrome มีค่าแล้วแต่ยังซ่อน → ข้อความอีกแบบ · เช็กไม่ได้/พัง → ไม่มีคำแนะนำเพิ่ม และรอบไม่ล้ม
  const h2 = harness({ vis: 'hidden', posts: () => [domPost(1, 5, 'ที่ดิน')] }, { deps: { chromeFlagsActive: async () => true } })
  const out2 = await h2.run()
  assert.ok(out2.lines.some((l) => /ย่อเล็กสุด/.test(l)))
  const h3 = harness({ vis: 'hidden', posts: () => [domPost(1, 5, 'ที่ดิน')] }, { deps: { chromeFlagsActive: async () => { throw new Error('ps พัง') } } })
  const out3 = await h3.run()
  assert.equal(out3.status, 'hidden')
  assert.equal(out3.chrome_flags_active, null)
  assert.ok(!fs.existsSync(path.join(h3.base, 'lock.json')))
})

test('เปิด Chrome เองต้องใส่ค่ากันหยุดวาด (CHROME_FLAGS ตรงกับ DVX) · chromeFlagsActive อ่านบรรทัดคำสั่งของ chrome.exe ผ่าน PowerShell', async () => {
  assert.deepEqual(CHROME_FLAGS, ['--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion'])
  assert.deepEqual(chromeArgs('Profile 9'), ['--profile-directory=Profile 9', ...CHROME_FLAGS, '--no-startup-window'])
  const fakePs = (lines) => (file, args, opts, cb) => { assert.equal(file, 'powershell'); assert.ok(args.includes('-NoProfile') && args.includes('-NonInteractive')); assert.equal(opts.windowsHide, true); cb(null, lines.join('\n')) }
  assert.equal(await chromeFlagsActive({ execFileImpl: fakePs(['"C:\\chrome.exe" --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion --profile-directory="Profile 9"']) }), true)
  assert.equal(await chromeFlagsActive({ execFileImpl: fakePs(['"C:\\chrome.exe" --profile-directory="Default"']) }), false)
  assert.equal(await chromeFlagsActive({ execFileImpl: fakePs(['"C:\\chrome.exe" --disable-backgrounding-occluded-windows --disable-features=CalculateNativeWinOcclusion', '"C:\\chrome.exe" --profile-directory="Default"']) }), false, 'มี process ที่ไม่มีค่าปนอยู่ = ยังไม่ปลอดภัย')
  assert.equal(await chromeFlagsActive({ execFileImpl: fakePs([]) }), null, 'ไม่มี Chrome = เช็กไม่ได้')
  assert.equal(await chromeFlagsActive({ execFileImpl: (f, a, o, cb) => cb(new Error('no powershell')) }), null)
})

test('bridge ไม่ต่อ: เปิด Chrome ให้เอง (ไม่มีหน้าต่าง) แล้วรอ · ยังไม่ต่อ = bridge_down ไม่เปิดเพจ · แถวสรุปจดไว้ · ไม่ฆ่า Chrome', async () => {
  let spawned = 0
  const h = harness({ connected: false }, { deps: { spawnChrome: (dir) => { spawned += 1; assert.equal(dir, 'Profile 9'); return true } } })
  const out = await h.run()
  assert.equal(out.status, 'bridge_down')
  assert.deepEqual(out.result, ['bridge_down'])
  assert.equal(spawned, 1)
  assert.equal(openCalls(h.oc).length, 0)
  const lists = h.oc.calls.filter((c) => c.args[0] === 'profile')
  assert.ok(lists.length >= 2 && lists.length <= 17, `ถาม profile list ซ้ำทุก 4 วิ ไม่เกิน 60 วิ (ได้ ${lists.length})`)
  const rows = usageRows(h.base)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].result, 'bridge_down')
  assert.deepEqual(rows[0].pages, {})
  assert.ok(!fs.existsSync(path.join(h.base, 'lock.json')))
  // ไม่พบ chrome.exe → ไม่รอ
  const h2 = harness({ connected: false })
  const out2 = await h2.run()
  assert.equal(out2.status, 'bridge_down')
  assert.equal(h2.oc.calls.filter((c) => c.args[0] === 'profile').length, 1)
})

test('daemon ของ OpenCLI ไม่ได้รัน (เครื่องเพิ่งเปิด) → สั่ง daemon restart แล้วรอ ส่วนเสริมต่อเอง · ไม่ต้องเปิด Chrome', async () => {
  let restarted = false
  const h = harness({
    daemonRunning: (calls) => calls.some((c) => c.args[0] === 'daemon'),
    connected: (calls) => calls.some((c) => c.args[0] === 'daemon'),
  }, { deps: { spawnChrome: () => { throw new Error('ไม่ควรเปิด Chrome เมื่อ daemon กลับมาแล้ว') } } })
  h.oc.calls.push = function (c) { if (c.args[0] === 'daemon') restarted = true; return Array.prototype.push.call(this, c) }
  const out = await h.run()
  assert.equal(out.status, 'ok')
  assert.equal(restarted, true)
  assert.deepEqual(h.oc.calls.filter((c) => c.args[0] === 'daemon').map((c) => c.args), [['daemon', 'restart']])
  assert.ok(h.oc.calls.filter((c) => c.args[0] === 'daemon').every((c) => c.beat), 'daemon restart ทำใต้กุญแจ (แตะสัญญาณชีพ)')
  assert.equal(out.opened.facebook, 2)
  assert.ok(out.lines.some((l) => /daemon ไม่ได้รัน/.test(l)))
  assert.ok(out.lines.some((l) => /daemon กลับมาแล้ว/.test(l)))
  // daemon รันอยู่แต่ส่วนเสริมไม่ต่อ → ไม่สั่ง restart (ไม่รบกวน daemon ที่อีกฝั่งอาจใช้) → ไปทางเปิด Chrome
  const h2 = harness({ connected: false, daemonRunning: true })
  const out2 = await h2.run()
  assert.equal(out2.status, 'bridge_down')
  assert.equal(h2.oc.calls.filter((c) => c.args[0] === 'daemon').length, 0)
})

test('dry-run: ยังถือกุญแจ + จด usage.jsonl ของร่วม แต่ไม่เขียนคลัง/สถานะของเรา · ยังคืน rows ให้ดู', async () => {
  const h = harness()
  const out = await h.run({ dryRun: true })
  assert.equal(out.status, 'ok')
  assert.equal(usageRows(h.base).length, 3)
  assert.equal(h.lockRef.lock.purpose, 'facebook_watch --dry-run')
  assert.ok(!fs.existsSync(path.join(h.storeDir, 'state.json')))
  assert.ok(!fs.existsSync(path.join(h.storeDir, 'facebook')))
  assert.deepEqual(out.visited, [])
  assert.equal(out.pages.length, 2)
})

test('--target (เจ้าของสั่ง): กรองชื่อเพจ ไม่สนรอบ ไม่สนว่าวันนี้อ่านแล้ว แต่ยังเคารพแถวพัก/เพดาน 12/4 (ข้อตกลง 4.7)', async () => {
  const h = harness()
  fs.writeFileSync(path.join(h.storeDir, 'state.json'), JSON.stringify({ visits: { [targetId(TARGETS[1])]: TODAY } }))
  fs.writeFileSync(path.join(h.base, 'usage.jsonl'), `${JSON.stringify({ project: 'assetx', date: TODAY, pages: { facebook: 1 }, result: 'open' })}\n`)
  const out = await h.run({ targetFilter: 'ทดสอบ B' })
  assert.equal(out.status, 'ok', 'อ่านแล้ววันนี้ 1 เพจ แต่เจ้าของสั่ง --target ยังอ่านได้ (เหลือโควตา 3)')
  assert.deepEqual(out.pages.map((p) => p.name), ['เพจทดสอบ B'])
  assert.equal(usageRows(h.base).filter((r) => r.result === 'open').length, 2)
  assert.ok(out.lines.some((l) => /ตามคำสั่งเจ้าของ/.test(l)))
  // ส่วนของ AssetX ครบ 4 แล้ว → --target ก็ไม่อ่าน
  const h4 = harness()
  fs.writeFileSync(path.join(h4.base, 'usage.jsonl'), `${JSON.stringify({ project: 'assetx', date: TODAY, pages: { facebook: 4 }, result: 'open' })}\n`)
  assert.equal((await h4.run({ targetFilter: 'ทดสอบ' })).status, 'quota_full')
  assert.equal(h4.oc.calls.length, 0)
  const hb = harness()
  const dvx = new Lock('dvx', { base: hb.base }); dvx.tryAcquire(); dvx.setBlocked('facebook', 'checkpoint', TODAY); dvx.release()
  assert.equal((await hb.run({ targetFilter: 'ทดสอบ' })).status, 'blocked_shared', '--target ไม่ข้ามแถวพักร่วม')
  const h2 = harness()
  fs.writeFileSync(path.join(h2.base, 'usage.jsonl'), `${JSON.stringify({ project: 'dvx', date: TODAY, pages: { facebook: 12 } })}\n`)
  assert.equal((await h2.run({ targetFilter: 'ทดสอบ' })).status, 'quota_full')
  const h3 = harness()
  assert.equal((await h3.run({ targetFilter: 'ไม่มีเพจนี้' })).status, 'no_due')
  assert.equal(h3.oc.calls.length, 0)
})

test('อ่านเพจหนึ่งล้ม (OpenCLI ตอบไม่ใช่ JSON) = ข้ามเพจนั้น ไปต่อ · ไม่พักเลน · ไอเดียเพจอื่นยังได้', async () => {
  const h = harness({ onOpen: (url) => { if (/TestPageA/.test(url)) throw new WatchError('OpenCLI ตอบไม่ใช่ JSON (browser open): garbage') } })
  const out = await h.run()
  assert.equal(out.status, 'ok')
  assert.equal(out.pages[0].fail?.includes('ไม่ใช่ JSON'), true)
  assert.equal(out.pages[1].posts, 4)
  assert.deepEqual(readState(h.base).blocked, {})
  assert.equal(usageRows(h.base).length, 3, 'เพจที่ล้มก็นับว่าเปิดแล้ว (จดก่อนเปิด)')
  assert.deepEqual(out.visited, [targetId(TARGETS[1])])
  assert.equal(out.warnings.length, 1)
})

test('DEFAULTS ตรงกับข้อตกลง: เพดานรวม 12 · AssetX 4 · ถือกุญแจ ≤ ~7 นาที · session assetxwatch', () => {
  assert.equal(DEFAULTS.shared_browser.daily_cap.facebook, 12)
  assert.equal(DEFAULTS.shared_browser.own_daily_cap.facebook, 4)
  assert.equal(DEFAULTS.shared_browser.no_new_page_sec, 300)
  assert.equal(DEFAULTS.shared_browser.no_reread_sec, 360)
  assert.equal(DEFAULTS.shared_browser.wait_minutes, 20)
  assert.equal(DEFAULTS.max_targets_per_run.facebook, 4)
  assert.equal(SESSION, 'assetxwatch')
  const cfg = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'research', 'social_watch.json'), 'utf8'))
  assert.equal(cfg.session, 'assetxwatch')
  assert.deepEqual(cfg.shared_browser.daily_cap, { facebook: 12 })
  assert.deepEqual(cfg.shared_browser.own_daily_cap, { facebook: 4 })
  assert.ok(cfg.shared_browser.no_new_page_sec <= 300 && cfg.shared_browser.no_reread_sec <= 360)
  const pages = cfg.facebook.filter((t) => t.enabled !== false)
  // 7 พ.ย. 2569 เจ้าของเลือกทำทั้งชุดตามรายงานรีเสิร์ชเพจ: ยืดสื่อ/หน่วยงาน 9 เพจเป็น 14 วัน + เพิ่ม 8 เพจ (2 เพจปิดไว้จนตรวจด้วยตา) → เพจเปิด ≤ 26
  // 9 พ.ย. 2569 สลับเป็นบัญชี AssetX เอง (own) → เพดานของบัญชีเรา 8 เพจ/วัน และอ่านถี่ได้ถึงทุก 2 วัน · บัญชีร่วม (shared) ยังเป็นเพดาน 4 / ถี่สุดทุก 3 วันตามข้อตกลง
  const acct = accountSettings(cfg)
  const cap = acct.capOwn
  const minEvery = acct.mode === 'own' ? 2 : 3
  if (acct.mode === 'own') {
    assert.ok(cap <= 12, 'เพดานเริ่มต้นของบัญชีใหม่ไม่เกิน 12 เพจ/วัน (ขั้นบันไดเพิ่มเองเมื่อไม่โดนพัก)')
    assert.ok(!acct.ramp || (acct.ramp.max <= 24 && acct.ramp.every_days >= 7 && acct.ramp.step <= 4), 'ขั้นบันได: เพิ่มไม่เกิน 4 ทุก ≥ 7 วัน เพดานสุด 24')
  }
  assert.ok(pages.length >= 15 && pages.length <= 40, `คัดเพจหลัก 15–40 (มี ${pages.length})`)
  // เพจที่อ่านแท็บ Reels ด้วย = เปิดเพิ่ม 1 เพจต่อครั้ง · อ่านคอมเมนต์ของเจ้าของเพจ = เปิดเพิ่มโพสต์ละ 1 เพจ (19 ธ.ค. 2569)
  const perDay = pages.reduce((n, t) => n + (1 + (t.reels ? 1 : 0) + Number(t.owner_comments?.max_posts || 0)) / Number(t.every_days), 0)
  for (const t of pages.filter((p) => p.owner_comments)) {
    assert.ok(Number(t.owner_comments.max_posts) >= 1 && Number(t.owner_comments.max_posts) <= 3, `${t.name}: owner_comments.max_posts 1–3`)
  }
  for (const t of pages.filter((p) => 'ideas' in p)) assert.equal(typeof t.ideas, 'boolean', `${t.name}: ideas ต้องเป็น true/false`)
  assert.ok(perDay <= cap, `ภาระต่อวัน ${perDay.toFixed(2)} ต้องไม่เกินโควตา ${cap}`)
  const perDayAll = cfg.facebook.reduce((n, t) => n + 1 / Number(t.every_days), 0)
  assert.ok(perDayAll <= cap, `ภาระต่อวันเมื่อเปิดครบทุกเพจ ${perDayAll.toFixed(2)} ต้องไม่เกินโควตา ${cap}`)
  for (const t of pages) {
    assert.ok(['competitor', 'media', 'official', 'community'].includes(t.group), `${t.name}: group ${t.group} ไม่รู้จัก`)
    assert.ok(Number(t.every_days) >= minEvery && Number(t.every_days) <= 14, `${t.name}: every_days ${t.every_days}`)
    assert.match(t.url, /^https:\/\/www\.facebook\.com\//)
    assert.ok(!/\d{9,10}/.test(t.url.split('/p/')[0].replace(/\d{12,}/g, '')), `${t.name}: URL ไม่ควรมีเบอร์โทร`)
  }
  const ids = pages.map(targetId)
  assert.equal(new Set(ids).size, ids.length, 'รหัสเพจต้องไม่ซ้ำกัน')
  assert.ok(!JSON.stringify(cfg).includes('@gmail') && !/password|รหัสผ่าน:/i.test(JSON.stringify(cfg)), 'ห้ามมีอีเมล/รหัสบัญชีสำรอง')
})

// ── บัญชี Facebook ของ AssetX เอง (เจ้าของสั่ง 9 พ.ย. 2569 · ข้อตกลงข้อ 9) ─────────────────────────────
const OWN_CFG = { ...CFG, account: 'own', own_account: { chrome_profile_name: 'AssetX Research', bridge_profile: 'assetx', daily_cap: { facebook: 8 }, max_targets_per_run: { facebook: 8 }, batch_pages: 4, batch_gap_sec: 45 } }
const SIX = Array.from({ length: 6 }, (_, i) => ({ name: `เพจทดสอบ ${i + 1}`, url: `https://www.facebook.com/OwnPage${i + 1}`, group: 'competitor', every_days: 4 }))

test('accountSettings: shared = ค่าเดิม (Profile 9 · research · 12/4 · ชุดเดียว) · own = alias assetx · เพดานของเราเอง 8 · ชุดละ 4', () => {
  const sh = accountSettings({})
  assert.equal(sh.mode, 'shared'); assert.equal(sh.bridge_profile, 'research'); assert.equal(sh.chrome_profile_dir, 'Profile 9'); assert.equal(sh.capDay, 12); assert.equal(sh.capOwn, 4); assert.equal(sh.batch, Infinity)
  const own = accountSettings(OWN_CFG)
  assert.equal(own.mode, 'own'); assert.equal(own.bridge_profile, 'assetx'); assert.equal(own.capOwn, 8); assert.equal(own.perRun, 8); assert.equal(own.batch, 4); assert.equal(own.chrome_profile_dir, '', 'ไม่ถอยไปใช้ Profile 9 ของบัญชีร่วม')
})

test('resolveChromeProfileDir: หาโฟลเดอร์จากชื่อใน Local State (ไม่สนตัวพิมพ์) · ไม่มีไฟล์/ไม่เจอ = ว่าง', () => {
  const localState = JSON.stringify({ profile: { info_cache: { 'Profile 9': { name: 'Research' }, 'Profile 12': { name: 'AssetX Research' }, Default: { name: 'Your Chrome' } } } })
  const opts = { userDataDir: 'X', readFile: () => localState }
  assert.equal(resolveChromeProfileDir('assetx research', opts), 'Profile 12')
  assert.equal(resolveChromeProfileDir('ไม่มี', opts), '')
  assert.equal(resolveChromeProfileDir('', opts), '')
  assert.deepEqual(chromeProfiles({ userDataDir: 'X', readFile: () => { throw new Error('ENOENT') } }), [])
})

test('บัญชีแยก: อ่านด้วย --profile assetx · จดการใช้/สรุปลงสมุดของเรา (.local/.../account) · ไม่เขียน usage.jsonl/state.json ของร่วมเลย · กุญแจของร่วมยังถือ-ปล่อย', async () => {
  const h = harness({ aliases: ['research', 'assetx'] }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const out = await h.run({ cfg: OWN_CFG, targets: TARGETS })
  assert.equal(out.status, 'ok'); assert.equal(out.account, 'own')
  assert.equal(out.opened.facebook, 2)
  const opens = openCalls(h.oc)
  assert.equal(opens.length, 2)
  for (const c of h.oc.calls.filter((c) => c.args[0] === 'browser')) assert.equal(c.args[c.args.indexOf('--profile') + 1], 'assetx', `${c.args.slice(0, 2).join(' ')} ต้องใช้ profile assetx`)
  const own = usageRows(accountDir(h.storeDir))
  assert.equal(own.filter((r) => r.result === 'open').length, 2)
  assert.ok(own.some((r) => r.opened?.facebook === 2), 'แถวสรุปของชุด')
  assert.equal(fs.existsSync(path.join(h.base, 'usage.jsonl')), false, 'ไม่จดลง usage.jsonl ของร่วม (เพดานรวม 12 ของ DVX ไม่นับเรา)')
  assert.equal(fs.existsSync(path.join(h.base, 'state.json')), false)
  assert.equal(fs.existsSync(path.join(h.base, 'lock.json')), false, 'ปล่อยกุญแจแล้ว')
  assert.equal(JSON.parse(fs.readFileSync(path.join(h.storeDir, 'state.json'), 'utf8')).last_round.account, 'own')
})

test('บัญชีแยก: แถวพักของบัญชีร่วม (DVX) ไม่หยุดเรา · เราโดน checkpoint = พักเฉพาะสมุดของเรา (ไม่เขียนแถวพักร่วม) · รอบถัดไป blocked_account ไม่รอกุญแจ', async () => {
  const h = harness({ aliases: ['research', 'assetx'] }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  // DVX เขียนแถวพักของบัญชีร่วมไว้
  const dvx = new Lock('dvx', { base: h.base }); assert.equal(dvx.tryAcquire(), true); dvx.setBlocked('facebook', 'checkpoint', TODAY); dvx.release()
  const ok = await h.run({ cfg: OWN_CFG, targets: TARGETS.slice(0, 1) })
  assert.equal(ok.status, 'ok', 'บัญชีเราไม่เกี่ยวกับแถวพักของบัญชีร่วม')
  assert.ok(readState(h.base).blocked.facebook, 'แถวพักของ DVX ยังอยู่ (เราไม่ล้างให้)')
  // ครั้งนี้บัญชีเราโดน checkpoint (วันถัดไป ไม่ติดกติกาวันละรอบ)
  const h2 = harness({ aliases: ['research', 'assetx'], blocked: 'checkpoint' }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const bad = await h2.run({ cfg: OWN_CFG, targets: TARGETS })
  assert.equal(bad.status, 'blocked')
  assert.equal(readState(accountDir(h2.storeDir)).blocked.facebook.by, 'assetx')
  assert.equal(fs.existsSync(path.join(h2.base, 'state.json')), false, 'ไม่ทำให้ DVX พักไปด้วย')
  const again = await runFacebookWatch({ cfg: OWN_CFG, targets: TARGETS, storeDir: h2.storeDir, base: h2.base, deps: { ...h2.deps, today: '2026-11-04' } })
  assert.equal(again.status, 'blocked_account')
  assert.equal(again.touched, false)
})

test('บัญชีแยก: 6 เพจถึงรอบ = 2 ชุด (4 + 2) ถือกุญแจแยกชุด พักระหว่างชุด · เพดานของเรา 8 · รอบสำรองวันเดียวกันข้าม', async () => {
  let locks = 0
  const lockRef = {}
  const h = harness({ aliases: ['research', 'assetx'] }, { deps: { resolveChromeDir: () => 'Profile 12', lockFactory: (opts) => { locks += 1; return (lockRef.lock = new Lock('assetx', opts)) } } })
  h.oc.calls.length = 0
  const fake = fakeOc({ lockRef, aliases: ['research', 'assetx'] })
  const out = await runFacebookWatch({ cfg: OWN_CFG, targets: SIX, storeDir: h.storeDir, base: h.base, deps: { ...h.deps, oc: fake } })
  assert.equal(out.status, 'ok')
  assert.equal(out.opened.facebook, 6)
  assert.equal(out.batches, 2)
  assert.equal(locks, 2, 'ถือกุญแจใหม่ทุกชุด')
  assert.equal(closeCalls(fake).length, 2, 'ปิด session ของเราท้ายทุกชุด')
  assert.equal(out.visited.length, 6)
  const skip = await runFacebookWatch({ cfg: OWN_CFG, targets: SIX, storeDir: h.storeDir, base: h.base, deps: { ...h.deps, oc: fake } })
  assert.equal(skip.status, 'already_today')
})

test('บัญชีแยก: OpenCLI ไม่เห็น alias assetx และหา Chrome profile ไม่เจอ = bridge_down · ไม่เปิด Chrome เอง (ห้ามถอยไป Profile 9) · ไม่เปิดเพจ', async () => {
  const spawned = []
  const h = harness({ aliases: ['research'] }, { deps: { resolveChromeDir: () => '', spawnChrome: (dir) => { spawned.push(dir); return true } } })
  const out = await h.run({ cfg: OWN_CFG, targets: TARGETS })
  assert.equal(out.status, 'bridge_down')
  assert.deepEqual(spawned, [])
  assert.equal(openCalls(h.oc).length, 0)
  assert.match(out.lines.join('\n'), /alias "assetx".*ไม่พบ Chrome profile ชื่อ "AssetX Research".*account link/)
})

test('linkAccountAlias: ตั้งชื่อ assetx ให้ profile ที่ต่ออยู่และยังไม่มีชื่อ (ตัวเดียวเท่านั้น) · ไม่แตะ research · ไม่สั่ง profile use · มีอยู่แล้ว = ready', async () => {
  const { linkAccountAlias, hasOpenCliExtension, OPENCLI_EXTENSION_ID } = await import('./social-watch.js')
  const make = (profiles) => {
    const calls = []
    const oc = async (args) => {
      calls.push(args)
      if (args[0] === 'profile' && args[1] === 'list') return { ok: true, data: { daemonRunning: true, profiles } }
      if (args[0] === 'profile' && args[1] === 'rename') { const p = profiles.find((x) => x.contextId === args[2]); p.alias = args[3]; return { ok: true, data: { contextId: args[2], alias: args[3] } } }
      throw new Error(`คำสั่งที่ไม่คาดคิด ${args.join(' ')}`)
    }
    return { oc, calls }
  }
  const a = make([{ contextId: 'r1', alias: 'research', connected: true, default: true }, { contextId: 'n2', alias: undefined, connected: true }])
  const linked = await linkAccountAlias({ oc: a.oc })
  assert.equal(linked.status, 'linked'); assert.equal(linked.contextId, 'n2')
  assert.deepEqual(a.calls.find((c) => c[1] === 'rename'), ['profile', 'rename', 'n2', 'assetx'])
  assert.ok(!a.calls.some((c) => c[1] === 'use'), 'ห้ามเปลี่ยนค่าเริ่มต้นของเครื่อง')
  assert.equal((await linkAccountAlias({ oc: a.oc })).status, 'ready')
  assert.equal((await linkAccountAlias({ oc: make([{ contextId: 'r1', alias: 'research', connected: true }]).oc })).status, 'none')
  const amb = make([{ contextId: 'r1', alias: 'research', connected: true }, { contextId: 'x', connected: true }, { contextId: 'y', connected: true }])
  assert.equal((await linkAccountAlias({ oc: amb.oc })).status, 'ambiguous')
  assert.ok(!amb.calls.some((c) => c[1] === 'rename'), 'สองตัวไม่มีชื่อ = ไม่เดา')
  assert.equal(hasOpenCliExtension('Profile 12', { userDataDir: 'U', exists: (p) => p.endsWith(path.join('Profile 12', 'Extensions', OPENCLI_EXTENSION_ID)) }), true)
  assert.equal(hasOpenCliExtension('', { userDataDir: 'U', exists: () => true }), false)
})

test('บัญชีแยก: รอบลอง (--limit) ไม่ทำให้รอบตามเวลาวันเดียวกันถูกข้าม · เพจที่ลองเปิดยังนับเพดาน · รอบตามเวลาจบแล้ว = รอบสำรองข้าม', async () => {
  const h = harness({ aliases: ['research', 'assetx'] }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const trial = await h.run({ cfg: OWN_CFG, targets: SIX, limit: 1 })
  assert.equal(trial.status, 'ok'); assert.equal(trial.opened.facebook, 1)
  assert.ok(usageRows(accountDir(h.storeDir)).some((r) => r.round === 'manual'))
  const nightly = await h.run({ cfg: { ...OWN_CFG, own_account: { ...OWN_CFG.own_account, max_targets_per_run: { facebook: 10 } } }, targets: [...SIX, ...SIX.map((t, i) => ({ ...t, name: `เพจเพิ่ม ${i}`, url: `${t.url}x` }))] })
  assert.equal(nightly.status, 'ok', 'รอบลองไม่นับเป็นรอบของวัน')
  assert.equal(nightly.opened.facebook, 7, 'เพดาน 8 − ที่ลองเปิดไป 1')
  const backup = await h.run({ cfg: OWN_CFG, targets: SIX })
  assert.equal(backup.status, 'already_today')
})

test('rampCap: เริ่ม 12 · +4 ทุก 7 วันที่ไม่โดนพัก · สูงสุด 24 · โดนพักนับใหม่จากวันนั้น · ไม่มี ramp = เพดานเดิม', async () => {
  const { rampCap } = await import('./social-watch.js')
  const acct = accountSettings({ account: 'own', own_account: { daily_cap: { facebook: 12 }, ramp: { step: 4, every_days: 7, max: 24 }, since: '2026-11-09' } })
  assert.equal(rampCap(acct, { today: '2026-11-09' }), 12)
  assert.equal(rampCap(acct, { today: '2026-11-15' }), 12)
  assert.equal(rampCap(acct, { today: '2026-11-16' }), 16)
  assert.equal(rampCap(acct, { today: '2026-12-31' }), 24)
  assert.equal(rampCap(acct, { today: '2026-12-31', lastBlocked: '2026-12-28' }), 12, 'โดนพักแล้วนับใหม่')
  assert.equal(rampCap(accountSettings(OWN_CFG), { today: '2027-01-01' }), 8, 'ไม่มี ramp = daily_cap ตายตัว')
})

test('บัญชีแยก วันละ 2 รอบ: แบ่งเพดานคนละครึ่ง (12 → รอบละ 6) · รอบที่ 3 ของวันข้าม · โดนพักแล้วสมุดจำ last_blocked', async () => {
  const cfg = { ...OWN_CFG, own_account: { ...OWN_CFG.own_account, daily_cap: { facebook: 12 }, max_targets_per_run: { facebook: 12 }, rounds_per_day: 2 } }
  const many = Array.from({ length: 14 }, (_, i) => ({ name: `เพจ ${i}`, url: `https://www.facebook.com/RoundPage${i}`, group: 'competitor', every_days: 2 }))
  const h = harness({ aliases: ['research', 'assetx'] }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const r1 = await h.run({ cfg, targets: many })
  assert.equal(r1.status, 'ok'); assert.equal(r1.opened.facebook, 6, 'รอบแรก = ครึ่งเพดาน')
  h.clock.t += 2 * 3600e3
  const r2 = await h.run({ cfg, targets: many })
  assert.equal(r2.status, 'ok'); assert.equal(r2.opened.facebook, 6, 'รอบที่สอง (23:00) อ่านอีกครึ่ง')
  h.clock.t += 600e3
  const r3 = await h.run({ cfg, targets: many })
  assert.equal(r3.status, 'already_today', 'ครบ 2 รอบแล้ว')
  const b = harness({ aliases: ['research', 'assetx'], blocked: 'checkpoint' }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  await b.run({ cfg, targets: many })
  assert.equal(readState(accountDir(b.storeDir)).last_blocked, TODAY)
})

test('บัญชีแยก: รอบที่ถูกซ่อนทั้งรอบไม่นับเป็นรอบที่ทำแล้ว — ซ่อน 2 รอบ แล้วรอบที่ 3 ยังอ่านได้ · เพจที่เปิดตอนซ่อนนับเข้าเพดาน', async () => {
  const cfg = { ...OWN_CFG, own_account: { ...OWN_CFG.own_account, daily_cap: { facebook: 12 }, max_targets_per_run: { facebook: 12 }, rounds_per_day: 2 } }
  const many = Array.from({ length: 14 }, (_, i) => ({ name: `เพจ ${i}`, url: `https://www.facebook.com/HidePage${i}`, group: 'competitor', every_days: 2 }))
  let hide = true
  const h = harness({ aliases: ['research', 'assetx'], vis: () => (hide ? 'hidden' : 'visible'), posts: () => (hide ? [domPost(1, 5, 'ที่ดิน')] : fixturePosts()) }, { deps: { resolveChromeDir: () => 'Profile 12', chromeFlagsActive: async () => false } })
  const r1 = await h.run({ cfg, targets: many })
  assert.equal(r1.status, 'hidden')
  h.clock.t += 2 * 3600e3
  const r2 = await h.run({ cfg, targets: many })
  assert.equal(r2.status, 'hidden', 'รอบ 23:00 ก็ถูกซ่อน')
  hide = false
  h.clock.t += 600e3
  const r3 = await h.run({ cfg, targets: many })
  assert.equal(r3.status, 'ok', 'รอบเก็บตกยังอ่านได้ — สองรอบที่ซ่อนไม่นับ')
  assert.ok(r3.opened.facebook > 0)
  const opened = usageRows(accountDir(h.storeDir)).filter((r) => r.result === 'open').length
  assert.equal(opened, 2 + r3.opened.facebook, 'เพจที่เปิดตอนซ่อน (รอบละ 1) ยังนับเข้าเพดาน')
  h.clock.t += 600e3
  const r4 = await h.run({ cfg, targets: many })
  assert.equal(r4.status, 'ok', 'ยังเหลืออีก 1 รอบตามเวลา (วันละ 2)')
  h.clock.t += 600e3
  const r5 = await h.run({ cfg, targets: many })
  assert.equal(r5.status, 'already_today', 'ครบ 2 รอบที่อ่านจริงแล้ว')
})

test('แท็บ Reels (เพจ reels: true · บัญชี AssetX): เปิดเพิ่ม 1 เพจ นับเพดาน · เก็บยอดวิวต่อคลิป · คลิปแรง ≥ 2 เท่าของค่ากลาง + ≥ 1,000 วิว รายงานครั้งเดียว', async () => {
  const { parseCount } = await import('./social-watch.js')
  assert.equal(parseCount('642'), 642); assert.equal(parseCount('1.2K'), 1200); assert.equal(parseCount('3,456'), 3456); assert.equal(parseCount('1.5M'), 1500000); assert.equal(parseCount(''), null)
  const tiles = [['1', '642'], ['2', '729'], ['3', '564'], ['4', '592'], ['5', '570'], ['6', '477'], ['7', '4.8K'], ['8', '610']].map(([id, text]) => ({ id: `90${id}`, text }))
  const h = harness({ aliases: ['research', 'assetx'], reelTiles: tiles }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const target = [{ name: 'เพจคลิป', url: 'https://www.facebook.com/ReelsPage', group: 'competitor', every_days: 2, reels: true }]
  const out = await h.run({ cfg: { ...OWN_CFG, reels_open_hot: 0 }, targets: target })
  assert.equal(out.status, 'ok')
  assert.equal(out.opened.facebook, 2, 'หน้าเพจ + แท็บ Reels (ปิดการเปิดคลิปแรงในเทสต์นี้)')
  assert.ok(openCalls(h.oc).some((c) => c.args[2] === 'https://www.facebook.com/ReelsPage/reels/'))
  assert.equal(out.reels.length, 1); assert.equal(out.reels[0].id, '907'); assert.equal(out.reels[0].views, 4800)
  const store = JSON.parse(fs.readFileSync(pageStorePath(h.storeDir, targetId(target[0])), 'utf8'))
  assert.equal(Object.keys(store.reels).length, 8)
  assert.equal(store.reels['907'].reported, TODAY)
  assert.equal(usageRows(accountDir(h.storeDir)).filter((r) => r.result === 'open').length, 2)
  // บัญชีร่วม: ไม่อ่านแท็บ Reels (ไม่เพิ่มภาระให้บัญชีของ DVX)
  const sh = harness({ reelTiles: tiles })
  const o2 = await sh.run({ targets: target })
  assert.equal(o2.opened.facebook, 1)
})

test('คลิปแรง: เปิดหน้าคลิป (กด See more ขยายข้อความ) อ่านคำบรรยาย+ยอด · ผ่าน topic gate = ไอเดียคลิป (กุญแจ reel_<id>) · นับเพดานคลิปละ 1 เพจ · ข้อมูลบุคคลถูกลบ', async () => {
  const tiles = [['1', '642'], ['2', '729'], ['3', '564'], ['4', '592'], ['5', '570'], ['6', '477'], ['7', '4.8K'], ['8', '610']].map(([id, text]) => ({ id: `90${id}`, text }))
  const caption = '🔥 **มีโฉนดอยู่ในมือ วางแผนใช้ทรัพย์เป็นเงินทุนได้อย่างไร?**\nขายฝากที่ดินกับจำนองต่างกันอย่างไร ทักไลน์ @landdeal โทร 081-234-5678'
  const h = harness({ aliases: ['research', 'assetx'], reelTiles: tiles, reelCaption: caption }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const target = [{ name: 'เพจคลิป', url: 'https://www.facebook.com/ReelsPage', group: 'competitor', every_days: 2, reels: true }]
  const out = await h.run({ cfg: OWN_CFG, targets: target })
  assert.equal(out.status, 'ok')
  assert.equal(out.opened.facebook, 3, 'หน้าเพจ + แท็บ Reels + คลิปแรง 1 คลิป')
  assert.ok(openCalls(h.oc).some((c) => c.args[2] === 'https://www.facebook.com/reel/907'))
  const row = out.rows.find((r) => r.key === 'reel_907')
  assert.ok(row, 'คลิปแรงเข้าคิวไอเดีย')
  assert.equal(row.row.external_key, `sw:fb:${targetId(target[0])}:reel_907`)
  assert.match(row.row.title, /มีโฉนดอยู่ในมือ/)
  assert.doesNotMatch(row.row.summary, /081-234-5678|@landdeal|\*\*/, 'เบอร์/LINE/markdown ไม่หลุด')
  assert.match(row.row.summary, /วิว/)
  assert.equal(out.reels[0].queued, true)
  assert.match(out.reels[0].caption, /มีโฉนดอยู่ในมือ/)
  const store = JSON.parse(fs.readFileSync(pageStorePath(h.storeDir, targetId(target[0])), 'utf8'))
  assert.equal(store.reels['907'].page_m.shares, 1200, 'ยอดหน้าคลิปเก็บแยก (อาจเป็นของคลิปถัดไป)')
  assert.deepEqual(store.reels['907'].m, { views: 4800 }, 'ไอเดียใช้แค่ยอดวิวจากไทล์')
  const { facebookSamples } = await import('./hook-lessons.js')
  const samples = facebacebookSafe(facebookSamples, { posts: { a: { caption: 'x1', m: { reactions: 5 } }, b: { caption: 'x2', m: { reactions: 5 } }, c: { caption: 'x3', m: { reactions: 5 } }, d: { caption: 'x4', m: { reactions: 5 } } }, reels: store.reels })
  assert.ok(samples.some((s) => s.source === 'reels' && /มีโฉนดอยู่ในมือ/.test(s.text) && s.x > 2), 'คลิปที่อ่านคำบรรยายแล้วเป็นตัวอย่างของบทเรียน hook')
})
function facebacebookSafe(fn, json) { return fn(json, 'เพจคลิป') }

// ── 19 ธ.ค. 2569: เพจที่มีเครื่องหมายยืนยัน (post_url · story_message) · คอมเมนต์ของเจ้าของเพจ · เพจศึกษา (ideas: false) · ภาพคลังรอบ dry-run ──
test('FB_JS ส่วนเพิ่มที่ 2: story_message สำรอง · ยอดจาก ", N comments" · post_url จากลิงก์คอมเมนต์ · caption_old ไว้ย้ายแถวเดิม', () => {
  assert.ok(FB_JS.includes('AssetX addition 2'))
  for (const must of ['data-ad-rendering-role="story_message"', 'post.post_url = postUrl', 'post.caption_old = captionOld', '(?:^|,\\s*)([\\d.,]+\\s*[KkMm]?)\\s+comments?$']) {
    assert.ok(FB_JS.includes(must), `ขาด: ${must}`)
  }
  // ตัวเลือกเดิมยังมาก่อน (เพจทั่วไปได้แคปชั่นเหมือนเดิม กุญแจเดิมไม่เปลี่ยน)
  assert.ok(FB_JS.indexOf('data-ad-comet-preview="message"') < FB_JS.indexOf('data-ad-rendering-role="story_message"'))
  const rx = /(?:^|,\s*)([\d.,]+\s*[KkMm]?)\s+comments?$/i
  assert.equal(rx.exec("Comment on My Page's post, 3 comments")[1], '3')
  assert.equal(rx.exec('12 comments')[1], '12')
  assert.equal(rx.exec('View 5 more comments'), null, 'ปุ่มดูคอมเมนต์เพิ่มไม่ใช่ยอด')
})

test('post_url: ตัด comment_id/tracking ได้ลิงก์โพสต์ · กุญแจ u<ลิงก์> เท่ากับกรณี permalink · ลิงก์คลิป/รูปยังมาก่อน', async () => {
  const { legacyKeys, cleanPostLink } = await import('./social-watch.js')
  const raw = 'https://www.facebook.com/MyPage/posts/pfbid0AbC123?comment_id=555&__cft__[0]=zz&__tn__=R'
  const p = { post_url: raw, caption: 'โพสต์ใหม่', fbids: [] }
  assert.equal(fbLink(p, 'https://www.facebook.com/MyPage'), 'https://www.facebook.com/MyPage/posts/pfbid0AbC123')
  assert.equal(fbKey(p), fbKey({ perma: 'https://www.facebook.com/MyPage/posts/pfbid0AbC123' }))
  assert.match(fbKey(p), /^u/)
  assert.equal(cleanPostLink('https://www.facebook.com/permalink.php?story_fbid=77&id=88&comment_id=9'), 'https://www.facebook.com/permalink.php?story_fbid=77&id=88')
  assert.equal(fbKey({ ...p, fbids: ['42'] }), 'p42', 'มีรูปใช้ fbid ตามเดิม')
  // กุญแจเดิม: ลองทั้งแคปชั่นแบบเก่า (ส่วนหัวของเพจ) และแบบใหม่ · โพสต์ที่มีคลิป/รูป/permalink ไม่มีกุญแจเดิม
  const old = 'Active\nMy Page\nAccounts with a verified badge'
  const keys = legacyKeys({ ...p, caption_old: old })
  assert.equal(keys.length, 2)
  assert.ok(keys.includes(fbKey({ caption: old })) && keys.includes(fbKey({ caption: 'โพสต์ใหม่' })))
  assert.deepEqual(legacyKeys({ fbids: ['1'], caption: 'x' }), [])
  assert.deepEqual(legacyKeys({ caption: 'ไม่มีลิงก์' }), [], 'กุญแจเดิมเท่ากุญแจใหม่ = ไม่ต้องย้าย')
})

test('mergePosts: ย้ายแถวที่เก็บใต้กุญแจเดิม — คง first_seen/ประวัติ/ธง idea · แคปชั่นส่วนหัวถูกแทน · ไม่เสนอไอเดียซ้ำ', async () => {
  const { legacyKeys } = await import('./social-watch.js')
  const oldCap = 'Active\nMy Page\nAccounts with a verified badge\nขายฝากที่ดิน'
  const oldKey = fbKey({ caption: oldCap })
  const store = { posts: { [oldKey]: { first_seen: '2026-12-01', posted: null, format: 'text', link: 'https://www.facebook.com/MyPage', caption: oldCap, tags: [], m0: {}, hist: [['2026-12-01', 50, null, null, null]], idea: '2026-12-01' } } }
  const incoming = { post_url: 'https://www.facebook.com/MyPage/posts/pfbid0X?comment_id=1', caption: 'ขายฝากที่ดิน เช็กอะไรก่อนเซ็น', caption_old: oldCap }
  const key = fbKey(incoming)
  const seen = mergePosts(store, [{ key, format: 'text', link: fbLink(incoming, ''), caption: incoming.caption, m: { reactions: 80 }, legacy: legacyKeys(incoming) }], TODAY)
  assert.deepEqual(seen, [key])
  assert.equal(Object.keys(store.posts).length, 1, 'ไม่เกิดแถวซ้ำ')
  for (let i = 0; i < 4; i++) store.posts[`b${i}`] = { first_seen: TODAY, caption: 'โพสต์ปกติ', m: { reactions: 10 }, hist: [] }
  const rec = store.posts[key]
  assert.equal(rec.first_seen, '2026-12-01'); assert.equal(rec.idea, '2026-12-01'); assert.equal(rec.hist.length, 2)
  assert.equal(rec.caption, 'ขายฝากที่ดิน เช็กอะไรก่อนเซ็น')
  assert.equal(rec.link, 'https://www.facebook.com/MyPage/posts/pfbid0X')
  assert.deepEqual(outliers(store, seen, TODAY), [], 'ธง idea เดิมกันเสนอซ้ำ')
  delete rec.idea
  assert.equal(outliers(store, seen, TODAY).length, 1, 'ตัวควบคุม: ไม่มีธงจะถูกเสนอเป็นไอเดีย')
})

test('pickCommentPosts: ลิงก์โพสต์จริงเท่านั้น (ไม่ใช่หน้าวิดีโอ) · ยังไม่เคยอ่าน · ไม่ใช่โพสต์ที่ไม่มีคอมเมนต์ · เอ็นเกจสูงก่อน', async () => {
  const { pickCommentPosts } = await import('./social-watch.js')
  const page = 'https://www.facebook.com/MyPage'
  const store = { posts: {
    a: { link: `${page}/`, m: { reactions: 999 } },
    b: { link: `${page}/posts/b`, m: { reactions: 10 } },
    c: { link: `${page}/posts/c`, m: { reactions: 50, comments: 0 } },
    d: { link: `${page}/posts/d`, m: { reactions: 40 }, owner_comments: { read: '2026-12-01' } },
    e: { link: `${page}/posts/e`, m: { reactions: 20, comments: 3 } },
    v: { link: 'https://www.facebook.com/watch/?v=123', m: { reactions: 500, comments: 9 } },
    r: { link: 'https://www.facebook.com/reel/456', m: { reactions: 400, comments: 9 } },
  } }
  assert.deepEqual(pickCommentPosts(store, ['a', 'b', 'c', 'd', 'e', 'v', 'r'], page, 5), ['e', 'b'], 'หน้าวิดีโอ/คลิปไม่เปิด')
  assert.deepEqual(pickCommentPosts(store, ['a', 'b', 'c', 'd', 'e'], page, 1), ['e'])
})

const withComments = () => fixturePosts().map((p) => ({ ...p, m: { ...p.m, comments: 2 } }))
const STUDY_TARGET = [{ name: 'เพจศึกษา', url: 'https://www.facebook.com/StudyPage', group: 'media', every_days: 7, ideas: false, owner_comments: { max_posts: 2 } }]
const OWNER_RESULT = {
  vis: 'visible', blocked: null, scoped: true, caption: '',
  items: [
    { reply: false, pinned: false, at: 'Thursday, December 17, 2026 at 1:35 AM', reactions: 5, text: 'วันนัดจดทะเบียน เอกสารขาดใบเดียวก็ต้องเลื่อน\nสนใจโทร 081-234-5678 ไลน์ @landdeal' },
    { reply: false, pinned: false, at: 'Thursday, December 17, 2026 at 1:36 AM', reactions: 13, text: '1. บัตรประชาชนตัวจริง\n2. ทะเบียนบ้าน\nเตรียมให้ครบก่อนวันนัด' },
    { reply: true, pinned: false, at: null, reactions: null, text: '@… ขอบคุณค่ะ' },
  ],
  others: 7, pinned_others: 1, total: 10,
}

test('คอมเมนต์ของเจ้าของเพจ (owner_comments · บัญชี AssetX): เปิดโพสต์ละ 1 เพจ นับเพดาน · เก็บเฉพาะข้อความของเจ้าของเพจที่ล้างข้อมูลบุคคลแล้ว · คนอื่นนับจำนวน · เพจศึกษาไม่เข้าคิวไอเดีย', async () => {
  const h = harness({ aliases: ['research', 'assetx'], owner: OWNER_RESULT, posts: withComments }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const out = await h.run({ cfg: OWN_CFG, targets: STUDY_TARGET })
  assert.equal(out.status, 'ok')
  assert.equal(out.opened.facebook, 3, 'หน้าเพจ + หน้าโพสต์ 2 โพสต์')
  assert.equal(usageRows(accountDir(h.storeDir)).filter((r) => r.result === 'open').length, 3, 'จดก่อนเปิดทุกหน้า')
  const opened = openCalls(h.oc).map((c) => c.args[2])
  assert.ok(opened.includes('https://www.facebook.com/photo/?fbid=900004') && opened.includes('https://www.facebook.com/photo/?fbid=900001'), 'เอ็นเกจสูงสุด 2 โพสต์')
  assert.equal(out.rows.length, 0, 'เพจศึกษา: โพสต์แรงไม่เข้าคิวไอเดีย')
  assert.equal(out.pages[0].hits, 1, 'ยังนับโพสต์แรงไว้ดู')
  assert.equal(out.comments.length, 2)
  assert.match(out.lines.join('\n'), /คอมเมนต์เจ้าของเพจ 6 ข้อความจาก 2 โพสต์/)
  const store = JSON.parse(fs.readFileSync(pageStorePath(h.storeDir, targetId(STUDY_TARGET[0])), 'utf8'))
  const oc4 = store.posts.p900004.owner_comments
  assert.equal(oc4.read, TODAY); assert.equal(oc4.items.length, 3); assert.equal(oc4.others, 7); assert.equal(oc4.pinned_others, 1)
  assert.deepEqual(oc4.items.map((c) => c.order), [1, 2, 3])
  assert.equal(oc4.items[1].reactions, 13)
  const all = JSON.stringify(store)
  assert.doesNotMatch(all, /081-234-5678|@landdeal/, 'เบอร์/LINE ในข้อความของเจ้าของเพจถูกลบ')
  // รอบถัดไป: โพสต์ที่อ่านแล้วไม่เปิดซ้ำ
  const { pickCommentPosts } = await import('./social-watch.js')
  assert.deepEqual(pickCommentPosts(store, Object.keys(store.posts), STUDY_TARGET[0].url, 5).sort(), ['p900002', 'p900003'])
  // บัญชีร่วม: ไม่อ่านคอมเมนต์ (ไม่เพิ่มภาระบัญชีของ DVX)
  const sh = harness({ owner: OWNER_RESULT, posts: withComments })
  const o2 = await sh.run({ targets: STUDY_TARGET })
  assert.equal(o2.opened.facebook, 1)
})

test('คอมเมนต์ของเจ้าของเพจ: เพดานเหลือ 1 = เปิดได้ 1 โพสต์แล้วหยุด · commentsMax (--comments) แทนค่าคอนฟิก · เจอหน้า checkpoint = พักบัญชี หยุดเลน', async () => {
  const tight = { ...OWN_CFG, own_account: { ...OWN_CFG.own_account, daily_cap: { facebook: 2 }, max_targets_per_run: { facebook: 2 } } }
  const h = harness({ aliases: ['research', 'assetx'], owner: OWNER_RESULT, posts: withComments }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const out = await h.run({ cfg: tight, targets: STUDY_TARGET })
  assert.equal(out.opened.facebook, 2)
  assert.match(out.lines.join('\n'), /หมดโควตา\/งบเวลา/)
  const m = harness({ aliases: ['research', 'assetx'], owner: OWNER_RESULT, posts: withComments }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const o3 = await m.run({ cfg: OWN_CFG, targets: STUDY_TARGET, targetFilter: 'StudyPage', commentsMax: 3 })
  assert.equal(o3.opened.facebook, 4, 'หน้าเพจ + 3 โพสต์ตามที่เจ้าของสั่ง')
  const b = harness({ aliases: ['research', 'assetx'], owner: { blocked: 'checkpoint', items: [] }, posts: withComments }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const o4 = await b.run({ cfg: OWN_CFG, targets: STUDY_TARGET })
  assert.equal(o4.status, 'blocked')
  assert.ok(o4.result.includes('blocked:facebook'))
  assert.equal(readState(accountDir(b.storeDir)).last_blocked, TODAY)
  assert.equal(o4.opened.facebook, 2, 'หยุดหลังหน้าโพสต์แรกที่เจอ checkpoint')
})

test('dry-run: เก็บภาพคลังหลังรอบไว้ที่ dry-run/<tid>.json (คลังจริง/สถานะไม่ถูกแตะ) — ขั้นศึกษาเพจอ่านต่อได้', async () => {
  const h = harness({ aliases: ['research', 'assetx'], owner: OWNER_RESULT, posts: withComments }, { deps: { resolveChromeDir: () => 'Profile 12' } })
  const out = await h.run({ cfg: OWN_CFG, targets: STUDY_TARGET, dryRun: true })
  assert.equal(out.status, 'ok')
  assert.ok(!fs.existsSync(path.join(h.storeDir, 'facebook')))
  assert.ok(!fs.existsSync(path.join(h.storeDir, 'state.json')))
  const snap = JSON.parse(fs.readFileSync(path.join(h.storeDir, 'dry-run', `${targetId(STUDY_TARGET[0])}.json`), 'utf8'))
  assert.equal(snap.dry_run, TODAY); assert.equal(snap.target, 'เพจศึกษา')
  assert.equal(Object.keys(snap.posts).length, 4)
  assert.equal(Object.values(snap.posts).filter((p) => p.owner_comments).length, 2)
})
