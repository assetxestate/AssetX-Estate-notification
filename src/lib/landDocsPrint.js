// ตัวพิมพ์ชุดเอกสารขายฝาก: สัญญา (ต้นฉบับ + คู่ฉบับ) · ใบสรุปยอด + ตารางงวด · ท.ด.21 · รายการเอกสารที่ต้องเตรียม
// ทำ HTML หน้าเดียวแล้วเปิดในหน้าต่างใหม่ให้ตรวจก่อน ผู้ใช้กดพิมพ์เอง (ระบบไม่สั่งพิมพ์)
// @page margin 0 ทุกหน้า: Chrome ไม่มีที่พิมพ์หัว/ท้ายกระดาษ (about:blank วันที่) ลงบนสัญญา · ขอบบน/ล่างของเอกสารยาวใช้ thead/tfoot ของตารางที่ซ้ำทุกหน้า
// ท.ด.21 วางข้อความบนภาพแบบฟอร์มเปล่าด้วย SVG (y = เส้นฐานของตัวอักษร ตรงเส้นประ) แล้วสคริปต์ในหน้าต่างย่อช่องที่ยาวและตัดบรรทัดข้อความอำนาจหลังฟอนต์โหลด
// หน้าต่างใหม่ไม่มีตัวแปร CSS ของแอป จึงใช้รหัสสีจริง (CLAUDE.md) · ไม่ import config.js เพราะใช้ import.meta.env ทำให้เทสต์บน Node ล้ม

import {
  buildKhaifakContract,
  buildKhaifakSummary,
  caseLabel,
  khaifakChecklist,
  normalizeKhaifakCase,
  poaGroupAmounts,
  poaPowersText,
  td21Values,
  validateKhaifak,
} from './landDocs.js'
import { moneyText, personName } from './thaiDocText.js'
import { TD21_FIELDS, TD21_FONT_SIZE, TD21_LABELS, TD21_MIN_FONT_SIZE, TD21_PAGE, TD21_POWERS } from './td21Fields.js'

// สีปุ่มบนแถบ = BRAND_HEX.teal แบบเดียวกับ src/lib/contractSummaryReport.js
const TOOLBAR_ACCENT = '#2DD4BF'

export const KHAIFAK_DOCS = Object.freeze({
  contract: 'สัญญาขายฝาก (ต้นฉบับ + คู่ฉบับ)',
  summary: 'ใบสรุปยอด + ตารางงวด',
  td21: 'ท.ด.21 หนังสือมอบอำนาจ',
  checklist: 'รายการเอกสารที่ต้องเตรียม',
})

export const TD21_FORM_IMAGE = '/forms/td21-p1.png'

// รายการเอกสารใช้เตรียมของล่วงหน้าได้แม้ข้อมูลยังไม่ครบ (พิมพ์พร้อมป้าย "ร่าง") · เอกสารอื่นต้องผ่านด่านก่อน
const DRAFT_OK = new Set(['checklist'])

export function printableDocs(c, gate) {
  const errorCount = gate.errors.length
  return Object.entries(KHAIFAK_DOCS).map(([key, label]) => {
    let reason = ''
    if (key === 'td21' && !c.poa.enabled) reason = 'ไม่ได้ใช้หนังสือมอบอำนาจ'
    else if (errorCount && !DRAFT_OK.has(key)) reason = `ยังมีข้อที่ต้องแก้ ${errorCount} ข้อ`
    return { key, label, enabled: !reason, reason, draft: Boolean(errorCount) && DRAFT_OK.has(key) }
  })
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch])
const multiline = (value) => esc(value).replace(/\r?\n/g, '<br>')
// ข้อความสัญญา: ห้ามตัดบรรทัดกลางเลขบัตรประชาชน และกลางคำนิยามในเครื่องหมายคำพูด (“ผู้ขายฝาก” ถูกตัดเป็น “ผู้ / ขายฝาก”)
const prose = (value) => multiline(value).replace(/\d-\d{4}-\d{5}-\d{2}-\d|“[^”<]{1,24}”/g, (match) => `<span class="nw">${match}</span>`)
const money2 = (value) => (value === null || value === undefined || value === '' ? '' : moneyText(value, { decimals: 2 }))
const coord = (n) => String(Math.round(n * 10) / 10)

// เอกสารยาว: ตารางหนึ่งแถวที่ thead/tfoot ซ้ำทุกหน้า = ขอบบน/ล่างของทุกหน้า (เพราะ @page margin 0)
function paper(inner, { first = false } = {}) {
  return `
<section class="sheet flow${first ? '' : ' next'}">
<table class="paper">
<thead><tr><td><div class="pad-top"></div></td></tr></thead>
<tfoot><tr><td><div class="pad-bottom"></div></td></tr></tfoot>
<tbody><tr><td><div class="paper-body">${inner}
</div></td></tr></tbody>
</table>
</section>`
}

function screenLabel(text) {
  return `\n<div class="sheet-label">${esc(text)}</div>`
}

// ---------- สัญญา ----------

function contractSheet(contract, copyLabel, first) {
  const parties = contract.parties.map((text) => `\n  <p class="indent">${prose(text)}</p>`).join('')
  const clauses = contract.clauses.map((clause) => {
    const items = clause.items?.length
      ? `\n      <ul class="deeds">${clause.items.map((item) => `<li>${prose(item)}</li>`).join('')}</ul>`
      : ''
    const note = clause.note
      ? `\n      <p class="clause-note"><b>${esc(clause.note.title)}:</b> ${prose(clause.note.text)}</p>`
      : ''
    return `
  <div class="clause">
    <div class="clause-no">ข้อ ${clause.no}.)</div>
    <div class="clause-body">
      <p>${prose(clause.text)}</p>${items}${note}
    </div>
  </div>`
  }).join('')
  const signs = contract.signatures.map((sign) => `
    <div class="sign">
      <div class="sign-line"><span>ลงชื่อ</span><span class="dots"></span><span>${esc(sign.role)}</span></div>
      <div class="sign-name"><span>(</span><span class="nm">${String(sign.name || '').split(/\s+/).filter(Boolean).map((part) => `<span class="nw">${esc(part)}</span>`).join(' ')}</span><span>)</span></div>
      <div class="sign-date">วันที่ ${esc(contract.dateSlash)}</div>
    </div>`).join('')
  // ย่อหน้าปิดท้ายไปหน้าเดียวกับลายมือชื่อเสมอ: ไม่มีหน้าที่มีแต่ลายมือชื่อ
  return paper(`
<div class="contract">
  <div class="copy-label">${esc(copyLabel)}</div>
  ${contract.contractNo ? `<div class="contract-no">เลขที่สัญญา ${esc(contract.contractNo)}</div>` : ''}
  <h1>${esc(contract.title)}</h1>
  <div class="head">
    ${contract.madeAt ? `<div>ทำที่ ${esc(contract.madeAt)}</div>` : ''}
    <div>วันที่ ${esc(contract.dateLong)}</div>
  </div>${parties}${clauses}
  <div class="end">
    <p class="indent closing">${prose(contract.closing)}</p>
    <div class="signs">${signs}
    </div>
  </div>
</div>`, { first })
}

// ---------- ใบสรุปยอด + ตารางงวด ----------

function moneyRows(rows) {
  return rows.map(([label, value], i) => `
      <tr${i === rows.length - 1 ? ' class="total"' : ''}><td>${esc(label)}</td><td class="num">${esc(money2(value))}</td></tr>`).join('')
}

function summarySheet(summary, first) {
  const schedule = summary.schedule.map((row) => `
      <tr><td class="c">${row.no}</td><td class="c">${esc(row.dateText)}</td><td class="num">${esc(money2(row.amount))}</td><td class="num">${esc(money2(row.remaining))}</td></tr>`).join('')
  const bank = summary.bank
  const bankBox = bank.name || bank.accountName || bank.accountNo
    ? `
  <div class="bank">
    <div class="bank-title">ช่องทางชำระสินไถ่</div>
    ${bank.name ? `<div>ธนาคาร ${esc(bank.name)}</div>` : ''}
    ${bank.accountName ? `<div>ชื่อบัญชี ${esc(bank.accountName)}</div>` : ''}
    ${bank.accountNo ? `<div>เลขที่บัญชี <b>${esc(bank.accountNo)}</b></div>` : ''}
    <div class="muted">โอนแล้วส่งสลิปเป็นหลักฐานการชำระทุกครั้ง</div>
  </div>`
    : ''
  return paper(`
<div class="summary">
  <h1>${esc(summary.title)}</h1>
  <p class="sub">ผู้ขายฝาก ${esc(summary.sellerName)}${summary.contractNo ? ` · สัญญาเลขที่ ${esc(summary.contractNo)}` : ''}</p>
  <p class="sub">ระยะเวลาสัญญา ${esc(summary.signDate)} ถึง ${esc(summary.endDate)}</p>
  <div class="two">
    <table class="money">
      <caption>ยอดเงินที่ผู้ขายฝากได้รับ (บาท)</caption>${moneyRows(summary.net)}
    </table>
    <table class="money">
      <caption>ดอกเบี้ย (บาท)</caption>${moneyRows(summary.interest)}
    </table>
  </div>
  <table class="schedule">
    <thead><tr><th>งวดที่</th><th>วันครบกำหนดชำระ</th><th>ยอดชำระ (บาท)</th><th>ดอกเบี้ยคงเหลือ (บาท)</th></tr></thead>
    <tbody>
      <tr class="start"><td></td><td class="c">ยอดตั้งต้น</td><td></td><td class="num">${esc(money2(summary.startRemaining))}</td></tr>${schedule}
    </tbody>
  </table>
  ${summary.finalNote ? `<p class="final">${esc(summary.finalNote)}</p>` : ''}${bankBox}
</div>`, { first })
}

// ---------- รายการเอกสารที่ต้องเตรียม ----------

function checklistSheet(sections, label, errorCount, first) {
  const body = sections.map((section) => `
  <h2>${esc(section.title)}</h2>
  <ul class="checks">${section.items.map((item) => `
    <li><span class="box"></span><span>${esc(item)}</span></li>`).join('')}
  </ul>`).join('')
  const draft = errorCount
    ? `\n  <div class="draft-banner">ร่าง — ข้อมูลในระบบยังต้องแก้อีก ${errorCount} ข้อ ใช้รายการนี้เตรียมเอกสารล่วงหน้าเท่านั้น</div>`
    : ''
  return paper(`
<div class="checklist">${draft}
  <h1>รายการเอกสารที่ต้องเตรียม</h1>
  <p class="sub">${esc(label)}</p>
  <p class="caveat">รายการนี้มาจากงานที่เคยทำ — ตรวจกับสำนักงานที่ดินที่จะไปอีกครั้งก่อนวันนัด</p>${body}
</div>`, { first })
}

// ---------- ท.ด.21 ----------

// keep = คำที่ห้ามตัดกลางคำตอนขึ้นบรรทัดใหม่ในข้อความอำนาจ (ชื่อและนามสกุลผู้ขายฝาก)
function td21Sheet(values, powersText, keep, imageUrl, first) {
  const fields = Object.entries(TD21_FIELDS).map(([name, [left, right, baseline, align]]) => {
    const value = values[name]
    if (value === undefined || value === null || value === '') return ''
    const center = align === 'center'
    return `\n  <text x="${coord(center ? (left + right) / 2 : left)}" y="${coord(baseline)}" font-size="${TD21_FONT_SIZE}" data-w="${coord(right - left)}" data-size="${TD21_FONT_SIZE}" data-label="${esc(TD21_LABELS[name] || name)}"${center ? ' text-anchor="middle"' : ''}>${esc(value)}</text>`
  }).join('')
  const lines = TD21_POWERS.lines.map(([left, right, baseline]) => `\n    <text x="${coord(left)}" y="${coord(baseline)}" font-size="${TD21_FONT_SIZE}" data-line-w="${coord(right - left)}"></text>`).join('')
  return `
<section class="sheet td21-sheet${first ? '' : ' next'}">
<svg class="td21" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TD21_PAGE.width} ${TD21_PAGE.height}" preserveAspectRatio="xMidYMin meet">
  <image href="${esc(imageUrl)}" x="0" y="0" width="${TD21_PAGE.width}" height="${TD21_PAGE.height}" preserveAspectRatio="none"/>
  <text class="probe" x="0" y="-40" font-size="${TD21_FONT_SIZE}" visibility="hidden"></text>${fields}
  <g class="powers" data-text="${esc(powersText)}" data-keep="${esc(JSON.stringify(keep))}" data-size="${TD21_FONT_SIZE}" data-min="${TD21_MIN_FONT_SIZE + 0.5}">${lines}
  </g>
</svg>
</section>`
}

// สคริปต์ในหน้าต่างพิมพ์ (ส่งเป็นข้อความผ่าน toString ห้ามอ้างตัวแปรนอกฟังก์ชัน):
// 1) ช่องเดี่ยวยาวเกินเส้นประ → ย่อตัวอักษรถึง MIN แล้วบีบด้วย textLength
// 2) ข้อความอำนาจ → ตัดคำไทยด้วย Intl.Segmenter ใส่ 4 บรรทัดตามความยาวเส้นประของแต่ละบรรทัด ไม่พอให้ลดขนาดทีละ 0.25 pt
// 3) เปิดปุ่มพิมพ์เมื่อฟอนต์และภาพพร้อม (หรือครบ 6 วินาที) และจัดใหม่อีกรอบเมื่อฟอนต์โหลดเสร็จช้า
//    ไฟล์ฟอนต์ของ Google ต้องไม่บล็อกสคริปต์นี้ (ลิงก์ใช้ media=print + onload) ไม่งั้นเน็ตค้างแล้วหน้าว่างและปุ่มไม่ขึ้นเลย
// 4) ช่องที่ต้องบีบหรือเหลือตัวเล็กกว่า 8 pt ขึ้นชื่อช่องบนแถบ ให้ย่อข้อความในหน้ากรอกหรือตรวจว่าอ่านออก
function td21LayoutScript(minFont) {
  const wordSeg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'word' }) : null
  const graphemeSeg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'grapheme' }) : null
  const segment = (text) => (wordSeg ? Array.from(wordSeg.segment(text), (s) => s.segment) : text.split(/(\s+)/).filter(Boolean))
  // คำใน keep เป็นหนึ่งหน่วยเสมอ (ชื่อคนไม่ถูกตัดกลางชื่อ) ที่เหลือตัดตามคำไทย
  const words = (text, keep) => {
    const out = []
    let rest = text
    while (rest) {
      let at = -1
      let phrase = ''
      for (const candidate of keep) {
        const i = candidate ? rest.indexOf(candidate) : -1
        if (i >= 0 && (at < 0 || i < at)) {
          at = i
          phrase = candidate
        }
      }
      if (at < 0) {
        out.push(...segment(rest))
        break
      }
      if (at > 0) out.push(...segment(rest.slice(0, at)))
      out.push(phrase)
      rest = rest.slice(at + phrase.length)
    }
    return out
  }
  const graphemes = (text) => (graphemeSeg
    ? Array.from(graphemeSeg.segment(text), (s) => s.segment)
    : (text.match(/.[ัิ-ฺ็-๎]*/gu) || []))

  function fit(el) {
    const max = parseFloat(el.getAttribute('data-w'))
    const size = parseFloat(el.getAttribute('data-size'))
    el.removeAttribute('textLength')
    el.removeAttribute('lengthAdjust')
    el.setAttribute('font-size', String(size))
    const len = el.getComputedTextLength()
    if (!(len > max)) return false
    const next = Math.max(minFont, Math.floor((size * max / len) * 10) / 10)
    el.setAttribute('font-size', String(next))
    if (el.getComputedTextLength() > max) {
      el.setAttribute('textLength', String(max))
      el.setAttribute('lengthAdjust', 'spacingAndGlyphs')
      return true
    }
    return next < 8
  }

  // ใส่ข้อความลงบรรทัดตามความกว้างแต่ละบรรทัด · คืน null ถ้าเกินจำนวนบรรทัด
  function breakLines(text, keep, widths, measure) {
    const lines = []
    const queue = words(text, keep)
    let current = ''
    while (queue.length) {
      if (lines.length >= widths.length) return null
      const seg = queue.shift()
      const trial = current ? current + seg : seg.replace(/^\s+/, '')
      if (!trial) continue
      if (measure(trial) <= widths[lines.length]) {
        current = trial
        continue
      }
      if (current) {
        lines.push(current.replace(/\s+$/, ''))
        current = ''
        queue.unshift(seg)
        continue
      }
      // คำเดียวยาวกว่าบรรทัด: ตัดตามตัวอักษร (ไม่แยกสระ/วรรณยุกต์ออกจากพยัญชนะ)
      const parts = graphemes(trial)
      let piece = ''
      while (parts.length && measure(piece + parts[0]) <= widths[lines.length]) piece += parts.shift()
      if (!piece) piece = parts.shift() || ''
      lines.push(piece)
      if (parts.length) queue.unshift(parts.join(''))
    }
    if (current) lines.push(current.replace(/\s+$/, ''))
    return lines.length <= widths.length ? lines : null
  }

  function layoutPowers(group) {
    const text = group.getAttribute('data-text') || ''
    let keep = []
    try {
      keep = JSON.parse(group.getAttribute('data-keep') || '[]')
    } catch {
      keep = []
    }
    const rows = Array.from(group.querySelectorAll('text'))
    const widths = rows.map((row) => parseFloat(row.getAttribute('data-line-w')))
    const probe = group.ownerSVGElement.querySelector('text.probe')
    const measure = (value) => {
      probe.textContent = value
      return probe.getComputedTextLength()
    }
    const smallest = parseFloat(group.getAttribute('data-min'))
    let size = parseFloat(group.getAttribute('data-size'))
    let lines = null
    while (size >= smallest) {
      probe.setAttribute('font-size', String(size))
      lines = breakLines(text, keep, widths, measure)
      if (lines) break
      size = Math.round((size - 0.25) * 100) / 100
    }
    let overflow = false
    if (!lines) {
      // เล็กสุดแล้วยังไม่พอ: ข้อความที่เหลือทั้งหมดไปบรรทัดสุดท้ายแล้วบีบ (ขึ้นคำเตือนบนแถบ)
      overflow = true
      size = smallest
      probe.setAttribute('font-size', String(size))
      lines = breakLines(text, keep, widths.slice(0, -1).concat([1e9]), measure) || [text]
    }
    rows.forEach((row, i) => {
      row.setAttribute('font-size', String(size))
      row.removeAttribute('textLength')
      row.removeAttribute('lengthAdjust')
      row.textContent = lines[i] || ''
      if (overflow && i === rows.length - 1 && row.getComputedTextLength() > widths[i]) {
        row.setAttribute('textLength', String(widths[i]))
        row.setAttribute('lengthAdjust', 'spacingAndGlyphs')
      }
    })
    probe.textContent = ''
    return overflow || size < 8
  }

  function run() {
    const tight = []
    document.querySelectorAll('svg.td21 text[data-w]').forEach((el) => {
      if (fit(el)) tight.push(el.getAttribute('data-label'))
    })
    document.querySelectorAll('svg.td21 g.powers').forEach((group) => {
      if (layoutPowers(group)) tight.push('ข้อความอำนาจ')
    })
    const warning = document.getElementById('layout-warning')
    if (warning) {
      const names = Array.from(new Set(tight))
      warning.hidden = names.length === 0
      warning.textContent = names.length
        ? `ท.ด.21 ข้อความยาวจนตัวอักษรเล็กหรือถูกบีบ: ${names.join(' · ')} — ย่อข้อความในหน้ากรอก หรือตรวจว่าอ่านออกก่อนพิมพ์`
        : ''
    }
    const button = document.getElementById('print-btn')
    if (button) {
      button.disabled = false
      button.textContent = 'พิมพ์'
    }
  }

  const waitImage = (src) => new Promise((resolve) => {
    const img = new Image()
    img.onload = resolve
    img.onerror = resolve
    img.src = src
  })
  const images = (document.body.getAttribute('data-images') || '').split(' ').filter(Boolean).map(waitImage)
  // ไฟล์ฟอนต์โหลดแบบไม่บล็อกหน้า (media=print แล้วสลับเป็น all เมื่อโหลดเสร็จ) — รอไฟล์นี้ก่อนแล้วจึงรอตัวฟอนต์
  const css = document.getElementById('font-css')
  const cssReady = new Promise((resolve) => {
    if (!css || css.sheet) {
      resolve()
      return
    }
    css.addEventListener('load', resolve)
    css.addEventListener('error', resolve)
  })
  const fonts = document.fonts && document.fonts.load
    ? cssReady.then(() => Promise.all([
        document.fonts.load('12px Sarabun', 'กขคงabc123'),
        document.fonts.load('600 12px Sarabun', 'กขคงabc123'),
        document.fonts.load('700 12px Sarabun', 'กขคงabc123'),
      ])).then(() => document.fonts.ready)
    : Promise.resolve()
  let done = false
  const finish = () => {
    if (done) return
    done = true
    run()
  }
  Promise.all([fonts].concat(images)).then(finish, finish)
  setTimeout(finish, 6000)
  // ฟอนต์มาช้ากว่า 6 วินาที: ขนาดที่วัดไว้ใช้ฟอนต์สำรอง ต้องจัดใหม่
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { if (done) run() })
}

const CSS = `
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'Sarabun', 'Leelawadee UI', Tahoma, sans-serif; color: #000; font-size: 12pt; line-height: 1.6; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  p { margin: 0; }
  .sheet { width: 210mm; margin: 0 auto; background: #fff; }
  .sheet.next { break-before: page; }
  table.paper { width: 100%; border-collapse: collapse; }
  table.paper > thead > tr > td, table.paper > tfoot > tr > td, table.paper > tbody > tr > td { padding: 0; border: 0; }
  .pad-top { height: 16mm; }
  .pad-bottom { height: 14mm; }
  .paper-body { padding: 0 18mm 0 22mm; }
  h1 { font-size: 16pt; font-weight: 700; text-align: center; margin: 0 0 2mm; line-height: 1.4; }
  h2 { font-size: 13pt; font-weight: 700; margin: 5mm 0 1.5mm; line-height: 1.4; }
  .sub { text-align: center; }
  .muted { color: #374151; }
  .indent { text-indent: 12mm; margin: 0 0 2mm; }
  .nw { white-space: nowrap; }

  .copy-label { text-align: center; font-weight: 700; font-size: 13pt; margin: 0 0 1mm; }
  .copy-label::before, .copy-label::after { content: ''; display: inline-block; width: 18mm; border-top: 1px solid #000; vertical-align: middle; margin: 0 3mm; }
  .contract-no { text-align: right; font-weight: 600; }
  .contract .head { margin: 0 0 4mm 50%; }
  .clause { display: flex; gap: 1.5mm; margin: 0 0 2mm; }
  .clause-no { flex: 0 0 13mm; font-weight: 700; white-space: nowrap; }
  .clause-body { flex: 1; min-width: 0; }
  .deeds { list-style: none; margin: 1mm 0 0; padding: 0 0 0 4mm; }
  .clause-note { margin-top: 1mm; }
  .end { break-inside: avoid; padding-top: 2mm; }
  .closing { margin: 2mm 0 10mm; }
  .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 12mm 12mm; }
  .sign { break-inside: avoid; }
  .sign-line { display: flex; align-items: flex-end; gap: 1.5mm; white-space: nowrap; }
  .sign-line .dots { flex: 1; border-bottom: 1px dotted #000; height: 1.3em; }
  .sign-name { display: flex; justify-content: center; gap: 1mm; margin-top: 1mm; }
  .sign-name .nm { min-width: 52mm; text-align: center; }
  .sign-date { text-align: center; }

  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; margin: 5mm 0; align-items: start; }
  table.money, table.schedule { width: 100%; border-collapse: collapse; }
  table.money { font-size: 11.5pt; }
  table.money caption { text-align: left; font-weight: 700; padding-bottom: 1mm; }
  table.money td, table.schedule th, table.schedule td { border: 1px solid #000; padding: 0.6mm 2mm; }
  table.money td.num { text-align: right; white-space: nowrap; width: 27mm; }
  table.money tr.total td { font-weight: 700; }
  table.schedule th { background: #f3f4f6; font-weight: 700; }
  table.schedule td.num { text-align: right; white-space: nowrap; }
  table.schedule td.c { text-align: center; }
  table.schedule tr { break-inside: avoid; }
  table.schedule tr.start td { color: #374151; }
  .final { margin: 3mm 0; font-weight: 700; }
  .bank { border: 1.5px solid #000; padding: 2mm 4mm; margin-top: 4mm; break-inside: avoid; }
  .bank-title { font-weight: 700; }

  .caveat { border-left: 3px solid #000; padding: 1mm 3mm; margin: 3mm 0; }
  .draft-banner { border: 1.5px dashed #000; padding: 2mm 3mm; margin-bottom: 4mm; font-weight: 700; }
  .checks { list-style: none; margin: 0; padding: 0; }
  .checks li { display: flex; gap: 3mm; margin: 0 0 1.2mm; break-inside: avoid; }
  .checks .box { flex: 0 0 4.2mm; height: 4.2mm; border: 1.2px solid #000; margin-top: 1.7mm; }

  .td21-sheet { height: 296.6mm; overflow: hidden; }
  svg.td21 { display: block; width: 210mm; height: 296.6mm; }
  svg.td21 text { font-family: 'Sarabun', 'Leelawadee UI', Tahoma, sans-serif; fill: #000; }

  @media screen {
    body { background: #e5e7eb; padding: 64px 12px 32px; }
    .sheet { box-shadow: 0 2px 14px rgba(0,0,0,.18); margin-bottom: 18px; max-width: 100%; }
    .sheet-label { width: 210mm; max-width: 100%; margin: 0 auto 6px; font: 600 13px/1.4 'Sarabun', sans-serif; color: #1f2937; }
    .toolbar { position: fixed; top: 0; left: 0; right: 0; z-index: 10; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 8px 16px; background: #111827; color: #e5e7eb; font: 13px/1.5 'Sarabun', sans-serif; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
    .toolbar b { color: #fff; }
    .toolbar .hint { color: #cbd5e1; }
    .toolbar .warn { color: #fecaca; font-weight: 700; margin-left: 6px; }
    .toolbar button { background: ${TOOLBAR_ACCENT}; color: #042f2e; border: 0; border-radius: 8px; padding: 7px 18px; font: inherit; font-weight: 700; cursor: pointer; white-space: nowrap; }
    .toolbar button:disabled { opacity: .6; cursor: wait; }
  }
  @media print {
    body { background: #fff; }
    .toolbar, .sheet-label { display: none !important; }
  }`

// ---------- ประกอบทั้งชุด ----------

function cleanOrigin(origin) {
  return String(origin || '').replace(/\/+$/, '')
}

export function renderKhaifakPrintHtml(rawCase, { docs = Object.keys(KHAIFAK_DOCS), today = '', origin = '' } = {}) {
  const c = normalizeKhaifakCase(rawCase)
  const gate = validateKhaifak(c, { today })
  const k = gate.computed
  const wanted = Object.keys(KHAIFAK_DOCS).filter((key) => docs.includes(key))
  if (!wanted.length) throw new Error('เลือกเอกสารที่จะพิมพ์อย่างน้อย 1 อย่าง')
  const availability = new Map(printableDocs(c, gate).map((item) => [item.key, item]))
  const refused = wanted.filter((key) => !availability.get(key).enabled)
  if (refused.length) {
    throw new Error(refused.map((key) => `${KHAIFAK_DOCS[key]}: ${availability.get(key).reason}`).join(' · '))
  }

  const label = caseLabel(c)
  const imageUrl = `${cleanOrigin(origin)}${TD21_FORM_IMAGE}`
  const parts = []
  const add = (screenText, html) => {
    parts.push(screenLabel(screenText), html)
  }

  if (wanted.includes('contract')) {
    const contract = buildKhaifakContract(c, k)
    add('สัญญาขายฝาก · ต้นฉบับ', contractSheet(contract, 'ต้นฉบับ', parts.length === 0))
    add('สัญญาขายฝาก · คู่ฉบับ', contractSheet(contract, 'คู่ฉบับ', false))
  }
  if (wanted.includes('summary')) {
    add('ใบสรุปยอด + ตารางงวด (ส่งให้ผู้ขายฝาก)', summarySheet(buildKhaifakSummary(c, k), parts.length === 0))
  }
  if (wanted.includes('td21')) {
    const groups = poaGroupAmounts(c, k)
    const keepWhole = personName(c.seller).split(/\s+/).filter(Boolean)
    groups.forEach((group, i) => {
      const place = [group.tambon, group.amphoe].filter(Boolean).join(' ')
      const title = groups.length > 1 ? `ท.ด.21 ฉบับที่ ${i + 1}/${groups.length} · ${place}` : `ท.ด.21 · ${place}`
      add(title, td21Sheet(td21Values(c, k, group), poaPowersText(c, k, group), keepWhole, imageUrl, parts.length === 0))
    })
  }
  if (wanted.includes('checklist')) {
    add('รายการเอกสารที่ต้องเตรียม', checklistSheet(khaifakChecklist(c, k), label, gate.errors.length, parts.length === 0))
  }

  const hasTd21 = wanted.includes('td21')
  const names = wanted.map((key) => KHAIFAK_DOCS[key]).join(' · ')
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(label)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link id="font-css" href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<style>${CSS}
</style>
</head>
<body data-images="${hasTd21 ? esc(imageUrl) : ''}">
<div class="toolbar">
  <div><b>${esc(names)}</b><span class="hint"> · ตรวจทุกหน้าก่อนพิมพ์ · กระดาษ A4 ขนาด 100% (ไม่ย่อให้พอดีหน้า) · บนจอไม่แบ่งหน้า ดูการแบ่งหน้าในหน้าต่างพิมพ์</span><span id="layout-warning" class="warn" hidden></span></div>
  <button id="print-btn" type="button" onclick="window.print()" disabled>กำลังจัดหน้า…</button>
</div>${parts.join('')}
<script>(${td21LayoutScript.toString()})(${TD21_MIN_FONT_SIZE});</script>
</body>
</html>`
}

export function openKhaifakPrint(rawCase, { docs, today = '' } = {}) {
  const html = renderKhaifakPrintHtml(rawCase, { docs, today, origin: window.location.origin })
  const win = window.open('', '_blank')
  if (!win) throw new Error('เบราว์เซอร์บล็อกหน้าต่างใหม่ — อนุญาต pop-up ของเว็บนี้แล้วกดอีกครั้ง')
  win.document.open()
  win.document.write(html)
  win.document.close()
  return win
}
