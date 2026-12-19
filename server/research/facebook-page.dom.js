// Facebook page reader for OpenCLI `browser eval` — copied from DivisionX Card deploy/agents/social_watch.py (FB_JS)
// + ONE AssetX addition (2026-11-03, marked "AssetX addition"): reaction count from aria-label "Like: 47 people" when the
// "All reactions:" text line is gone (observed on 2026-11-03: Facebook now renders counts digit-by-digit with decoys, so the
// innerText path returns null). Relay this to the DVX session so both copies stay in sync (agreement section 7 / 10).
// Loaded with fs.readFileSync and passed to OpenCLI as-is. Never paste this into a JS template literal:
// `\/`, `\d`, `\s` would be mangled and the login/checkpoint detector would silently stop working.
// Returns only captions + counts + media ids. No commenter names or comment text.
// Synced with DVX commit 2e6fcdd (2026-11-03): also returns vis = document.visibilityState. A background window that Windows counts as
// occluded is "hidden" → Chrome stops painting → Facebook never loads the next posts (root cause of "1 post per page" on 2026-11-03).
// The reader (social-watch.js) stops the lane when vis is hidden and fewer than fb_low_posts were read.
// Source of truth for DOM fixes is the DVX file; after re-running scratchpad extract-fbjs.mjs, re-apply the AssetX additions.
// AssetX addition 2 (2026-12-19, found while adding the verified page My Property Pro): story_message caption fallback,
// ", N comments" / ", N shares" aria-labels, post_url from comment links, caption_old for moving records stored under the old key.

(() => {
  const clean = s => (s || '').replace(/[\u200b-\u200f\u034f\u2060\ufeff]/g, '');
  const path = location.pathname;
  if (/^\/(login|checkpoint)/.test(path)) return { blocked: path.split('/')[1], posts: [] };
  if (document.querySelector('input[name="pass"]') && !document.querySelector('div[aria-posinset]'))
    return { blocked: 'login', posts: [] };
  const MUL = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, 'พัน': 1e3, 'หมื่น': 1e4, 'แสน': 1e5, 'ล้าน': 1e6 };
  const num = s => {
    const m = String(s || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KkMm]|พัน|หมื่น|แสน|ล้าน)?/);
    return m ? Math.round(parseFloat(m[1]) * (MUL[m[2]] || 1)) : null;
  };
  const N = '([\\d.,]+\\s*(?:[KkMm]|พัน|หมื่น|แสน|ล้าน)?)';
  const RX = {
    comments: [new RegExp('^' + N + '\\s+comments?$', 'i'), new RegExp('^ความคิดเห็น\\s*' + N + '\\s*รายการ$')],
    shares: [new RegExp('^' + N + '\\s+shares?$', 'i'), new RegExp('^(?:แชร์|การแชร์)\\s*' + N + '\\s*ครั้ง$')],
    views: [new RegExp('^' + N + '\\s+(?:views?|plays?)$', 'i'), new RegExp('^(?:การดู|ดู|ยอดดู)\\s*' + N + '\\s*ครั้ง$')],
  };
  const UI = /^(?:·\s*)?(See translation|See original|Rate this translation|See more|… ?See more|ดูคำแปล|ดูต้นฉบับ|ให้คะแนนคำแปลนี้|ดูเพิ่มเติม|Send message|ส่งข้อความ|Like|Comment|Share|ถูกใจ|แสดงความคิดเห็น|แชร์|Follow|ติดตาม|·)$/;
  const STOP = /^(All reactions:?|ความรู้สึกทั้งหมด:?|Like|ถูกใจ)$/i;
  const posts = [];
  for (const a of document.querySelectorAll('div[aria-posinset]')) {
    const txt = clean(a.innerText).trim();
    if (!txt) continue;
    // ⚠️ 22 ต.ค. 2026 — บางโพสต์มีป้ายซ่อนคำว่า "Facebook" ซ้ำหลายสิบบรรทัดนำหน้า (เห็นใน innerText)
    //    ไม่กรองแล้วแคปชั่นสำรองกลายเป็น "Facebook" 32 บรรทัด + ชื่อเพจ (เจอที่ Pokémon Trainers Thailand)
    const lines = txt.split('\n').map(s => s.trim()).filter(l => l && l !== 'Facebook');
    const m = { reactions: null, comments: null, shares: null, views: null };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (m.reactions == null && /^(All reactions:?|ความรู้สึกทั้งหมด:?)$/i.test(l)) m.reactions = num(lines[i + 1]);
      for (const k of ['comments', 'shares', 'views']) {
        if (m[k] != null) continue;
        for (const rx of RX[k]) { const x = l.match(rx); if (x) { m[k] = num(x[1]); break; } }
      }
    }
    // AssetX addition 2026-11-03: counts from aria-label when the text lines are missing (English UI "Like: 47 people" · "12 comments" · "3 shares")
    // AssetX addition 2 (2026-12-19): verified pages label the buttons "Comment on <page>'s post, 3 comments" · "Share <page>'s post, 4 shares"
    // → the count may follow ", " (not only the start). "View 5 more comments" still does not match (no comma before the number).
    if (m.reactions == null || m.comments == null || m.shares == null) {
      for (const el of a.querySelectorAll('[aria-label]')) {
        const lab = (el.getAttribute('aria-label') || '').trim();
        if (m.reactions == null) { const x = lab.match(/^(?:Like|ถูกใจ):\s*([\d.,]+\s*[KkMm]?)/i); if (x) { m.reactions = num(x[1]); continue; } }
        if (m.comments == null) { const x = lab.match(/(?:^|,\s*)([\d.,]+\s*[KkMm]?)\s+comments?$/i); if (x) { m.comments = num(x[1]); continue; } }
        if (m.shares == null) { const x = lab.match(/(?:^|,\s*)([\d.,]+\s*[KkMm]?)\s+shares?$/i); if (x) { m.shares = num(x[1]); continue; } }
      }
    }
    // AssetX addition 2 (2026-12-19): text/photo posts of verified pages have no data-ad-comet-preview="message" element, only
    // data-ad-rendering-role="story_message". Without it the caption fell back to header lines ("Active / <page> / Accounts with a
    // verified badge…") and posts of one page could share a key. caption_old = what the old code returned, so the reader can move
    // records stored under the old key (h<sha(caption)>) instead of counting the same post twice.
    const fallback = () => {
      const end = lines.findIndex(l => STOP.test(l) || RX.views[0].test(l));
      return lines.slice(1, end > 0 ? end : 12)
        .filter(l => l.length > 2 && !UI.test(l) && !/^\d+:\d+ \/ \d+:\d+$/.test(l)).join('\n');
    };
    const tidy = s => s.replace(/…\s*(See more|ดูเพิ่มเติม)\s*$/, '…').trim();
    const msgOld = a.querySelector('[data-ad-comet-preview="message"], [data-ad-preview="message"]');
    const oldText = msgOld ? clean(msgOld.innerText) : '';
    const msgEl = oldText ? msgOld : a.querySelector('[data-ad-rendering-role="story_message"]');
    let caption = msgEl ? clean(msgEl.innerText) : '';
    if (!caption) caption = fallback();
    caption = tidy(caption);
    const captionOld = oldText ? null : tidy(fallback()).slice(0, 700);
    const vEl = a.querySelector('[data-video-id]');
    const vid = vEl ? vEl.getAttribute('data-video-id') : null;
    const fbids = [...new Set([...a.querySelectorAll('a[href*="fbid="]')]
      .map(x => ((x.getAttribute('href') || '').match(/[?&]fbid=(\d+)/) || [])[1]).filter(Boolean))];
    const perma = [...a.querySelectorAll('a[href]')].map(x => x.href)
      .find(h => /\/posts\/|story_fbid=|\/permalink\.php|\/reel\/\d+|\/videos\/\d+/.test(h) && !/comment_id=/.test(h)) || null;
    // AssetX addition 2 (2026-12-19): the timestamp link is "#" until hovered, so on verified pages the only post link left is the
    // inline preview comment ("…/posts/pfbid…?comment_id=…"). The reader strips the query (keeps story_fbid/id/v) to get the post link.
    const postUrl = perma ? null : ([...a.querySelectorAll('a[href]')].map(x => x.href)
      .find(h => /\/posts\/|story_fbid=|\/permalink\.php|\/reel\/\d+|\/videos\/\d+/.test(h)) || null);
    const ext = [...a.querySelectorAll('a[href*="l.facebook.com/l.php"]')].map(x => {
      try { return new URL(new URL(x.href).searchParams.get('u')).hostname; } catch (e) { return null; } }).find(Boolean) || null;
    const format = vid ? 'video' : fbids.length > 1 ? 'album' : fbids.length === 1 ? 'photo' : ext ? 'link' : 'text';
    const post = { pos: Number(a.getAttribute('aria-posinset')) || null, vid, fbids: fbids.slice(0, 4), perma, ext,
      format, caption: caption.slice(0, 700), m };
    if (postUrl) post.post_url = postUrl;
    if (captionOld !== null && captionOld !== post.caption) post.caption_old = captionOld;
    posts.push(post);
  }
  return { blocked: null, posts, vis: document.visibilityState };
})()
