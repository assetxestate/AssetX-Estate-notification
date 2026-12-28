// ตัวพิมพ์ชุดเอกสารขายฝาก: สัญญา (ต้นฉบับ + คู่ฉบับ) · ใบสรุปยอด + ตารางงวด · ท.ด.21 · รายการเอกสารที่ต้องเตรียม
// ทำ HTML หน้าเดียวแล้วเปิดในหน้าต่างใหม่ให้ตรวจก่อน ผู้ใช้กดพิมพ์เอง (ระบบไม่สั่งพิมพ์)
// สัญญาจัดหน้าตามฉบับที่เจ้าของใช้จริง (24 ธ.ค. 2569): Angsana New · ขอบกระดาษและระยะบรรทัดวัดจากไฟล์ Word/PDF เดิม · แบ่งเป็นหน้า A4 พร้อม "หน้า X จาก Y" ต่อฉบับ
// @page margin 0 ทุกหน้า: Chrome ไม่มีที่พิมพ์หัว/ท้ายกระดาษ (about:blank วันที่) ลงบนสัญญา · ขอบบน/ล่างของเอกสารยาวใช้ thead/tfoot ของตารางที่ซ้ำทุกหน้า
// ท.ด.21 วางข้อความบนภาพแบบฟอร์มเปล่าด้วย SVG (y = เส้นฐานของตัวอักษร ตรงเส้นประ) แล้วสคริปต์ในหน้าต่างย่อช่องที่ยาวและตัดบรรทัดข้อความอำนาจหลังฟอนต์โหลด
// หน้าต่างใหม่ไม่มีตัวแปร CSS ของแอป จึงใช้รหัสสีจริง (CLAUDE.md) · ไม่ import config.js เพราะใช้ import.meta.env ทำให้เทสต์บน Node ล้ม

import {
  buildKhaifakContract,
  buildKhaifakSummary,
  caseLabel,
  khaifakChecklist,
  lineText,
  normalizeKhaifakCase,
  poaGroupAmounts,
  poaKeepPhrases,
  poaPowersText,
  td21Values,
  validateKhaifak,
  wordRuns,
} from './landDocs.js'
import { moneyText } from './thaiDocText.js'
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
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch])
export const multiline = (value) => esc(value).replace(/\r?\n/g, '<br>')
// ข้อความสัญญา: ชิ้นที่ห้ามถูกตัดคนละบรรทัด
// คำประสมที่ตัวตัดคำไทยของเบราว์เซอร์แยกเป็นสองท่อน ("ส่ง / มอบ" "บาท / ถ้วน") · ตรวจคำใหม่ได้ด้วย Intl.Segmenter('th', { granularity: 'word' })
export const WHOLE_WORDS = [
  'ขายฝาก', 'ซื้อฝาก', 'สินไถ่', 'ไถ่ถอน', 'ไถ่คืน', 'ส่งมอบ', 'คู่สัญญา', 'คู่ฉบับ', 'ลงนาม', 'ลายมือชื่อ', 'ต่อหน้า', 'ล่วงหน้า', 'ดังกล่าว', 'ดังต่อไปนี้',
  'บาทถ้วน', 'จำนวนเงิน', 'เงินต้น', 'เงินได้', 'คงเหลือ', 'ค่าใช้จ่าย', 'ค่านายหน้า', 'ค่าธรรมเนียม', 'ค่าอากรแสตมป์', 'ค่าส่วนกลาง', 'ค่าไฟฟ้า', 'หลักฐาน',
  'วันที่', 'ระยะเวลา', 'กำหนดเวลา', 'ครบกำหนด', 'ทุกครั้ง', 'ทุกประการ', 'รายละเอียด', 'ความหมาย', 'ถูกต้อง', 'สำคัญ', 'ร่วมกัน', 'สถานที่',
  'สิ่งปลูกสร้าง', 'ว่างเปล่า', 'ต่อเติม', 'ถมดิน', 'ขุดดิน', 'พืชยืนต้น', 'รื้อถอน', 'ครอบครอง', 'ผู้เช่า', 'ผู้อื่น', 'ผู้ชำระ', 'บอกเลิก', 'ดำเนินการ', 'รับผิดชอบ', 'เสียหาย', 'ใกล้เคียง',
  'อัคคีภัย', 'เฟอร์นิเจอร์', 'บิวท์อิน', 'เครื่องปรับอากาศ', 'ผ้าม่าน', 'ปั๊มน้ำ',
]
export const KEEP_TOGETHER = new RegExp([
  String.raw`\d-\d{4}-\d{5}-\d{2}-\d`, // เลขบัตรประชาชน
  '“[^”<]{1,24}”', // คำนิยาม (เคยถูกตัดเป็น “ผู้ / ขายฝาก”)
  String.raw`\d{1,2} [ก-๙.]+ (?:พ\.ศ\. )?\d{4}(?!\d)`, // วันที่
  String.raw`\d[\d,.]* (?:บาท|เดือน|ปี|วัน|ตารางวา)`,
  String.raw`ร้อยละ [\d.]+`,
  String.raw`ทุกวันที่ \d{1,2} ของเดือน`,
  '(?:หนึ่ง|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า)(?:สิบ(?:เอ็ด)?|ร้อย|พัน|หมื่น|แสน|ล้าน)', // จำนวนเงินเป็นตัวอักษร ตัดได้ระหว่างหลัก
  ...WHOLE_WORDS,
].join('|'), 'g')
export const nowrap = (html) => `<span class="nw">${html}</span>`
export const prose = (value) => multiline(value).replace(KEEP_TOGETHER, nowrap)
export const money2 = (value) => (value === null || value === undefined || value === '' ? '' : moneyText(value, { decimals: 2 }))
const coord = (n) => String(Math.round(n * 10) / 10)

// เอกสารยาว: ตารางหนึ่งแถวที่ thead/tfoot ซ้ำทุกหน้า = ขอบบน/ล่างของทุกหน้า (เพราะ @page margin 0)
export function paper(inner, { first = false, kind = '' } = {}) {
  return `
<section class="sheet flow${kind ? ` ${kind}` : ''}${first ? '' : ' next'}">
<table class="paper">
<thead><tr><td><div class="pad-top"></div></td></tr></thead>
<tfoot><tr><td><div class="pad-bottom"></div></td></tr></tfoot>
<tbody><tr><td><div class="paper-body">${inner}
</div></td></tr></tbody>
</table>
</section>`
}

export function screenLabel(text) {
  return `\n<div class="sheet-label">${esc(text)}</div>`
}

// ---------- สัญญา ----------

// ชิ้นที่ต้องอยู่บรรทัดเดียวกัน (ตัวตัดคำของเบราว์เซอร์ไม่รู้จักชื่อ เคยตัดชื่อตำบลเป็นสองท่อน) · ยาวผิดปกติปล่อยให้ตัดได้ กันล้นขอบกระดาษ
export function runHtml(run) {
  if (typeof run === 'string') return prose(run)
  const inner = run.w && run.t.length <= 45 ? nowrap(esc(run.t)) : prose(run.t)
  return run.b ? `<b>${inner}</b>` : inner
}
export const lineHtml = (line) => line.map(runHtml).join('')

// "(1) …" ที่ยาวเกินบรรทัด: บรรทัดต่อไปเยื้องตรงกับข้อความ ไม่ใช่ตรงกับเลข
const lineClass = (value) => (/^\(\d+\)\s/.test(value) ? ' class="step"' : '')

export const DOTS = '…'.repeat(40)
export const space = (n) => '\u00a0'.repeat(n)
// หัวสัญญาเว้นสองวรรคระหว่างคำ ตามฉบับจริง · คำที่ไม่ยาวกว่าช่องขวาไม่ถูกตัดกลางคำ
const spaced = (value) => value.split(' ').map((word) => (word.length <= 30 ? nowrap(esc(word)) : esc(word))).join(`${space(1)} `)
// Angsana New มีตัวเลขสองขนาด: Word พิมพ์ตัวใหญ่ แต่เบราว์เซอร์สลับเป็นตัวเล็กเมื่ออยู่ในข้อความไทย (ฟีเจอร์ ccmp ของฟอนต์)
// class n ปิดฟีเจอร์นี้เฉพาะที่ตัวเลข (ปิดทั้งข้อความไม่ได้ สระและวรรณยุกต์จะลอยผิดที่) · ความกว้างเท่าเดิม · ข้ามแท็กและรหัสอักขระอย่าง &#39;
export const wordDigits = (html) => html.replace(/<[^>]*>|&#?\w+;|\d[\d.,/-]*/g, (part) => (/^\d/.test(part) ? `<span class="n">${part}</span>` : part))

function clauseSheet(clause) {
  const lines = clause.lines.map((line) => `<p${lineClass(lineText(line))}>${lineHtml(line) || '&nbsp;'}</p>`)
  const many = clause.items?.length > 1
  for (const item of clause.items || []) {
    const [numbers, place] = item.lines
    lines.push(`<div class="deed${many ? ' many' : ''}"><p>${lineHtml(numbers)}</p><p>${lineHtml(place)}</p></div>`)
  }
  if (clause.note) {
    clause.note.text.split('\n').forEach((line, i) => {
      const title = i === 0 ? `<b>${esc(clause.note.title)}:</b> ` : ''
      lines.push(`<p${i === 0 ? ' class="note"' : lineClass(line)}>${title}${prose(line) || '&nbsp;'}</p>`)
    })
  }
  return `
  <div class="clause">
    <div class="clause-no">ข้อ ${clause.no}.)</div>
    <div class="clause-body">
      ${lines.join('\n      ')}
    </div>
  </div>`
}

function signSheet(sign, dateSlash) {
  const name = sign.name ? lineHtml(wordRuns(sign.name, { b: true })) : '<span class="blank"></span>'
  return `
      <div class="sign${sign.role === 'พยาน' ? ' witness' : ''}">
        <b>ลงชื่อ</b><b class="dots">${DOTS}</b><b>${esc(sign.role)}</b>
        <div class="under">(${space(1)} ${name}${space(1)} )</div>
        <div class="under">วันที่ ${esc(dateSlash)}</div>
      </div>`
}

// บล็อกลูกของ .contract คือหน่วยที่ paginateContract วางลงหน้า: หัวสัญญา คู่สัญญา ข้อละบล็อก และย่อหน้าปิดท้าย + ลายมือชื่อเป็นบล็อกเดียว (ไม่มีหน้าที่มีแต่ลายมือชื่อ)
function contractSheet(contract, copyLabel, first) {
  const parties = contract.parties.map((party) => `
  <div class="party">${party.lines.map((line) => `<p>${lineHtml(line)}</p>`).join('')}</div>`).join('')
  return paper(wordDigits(`
<div class="contract">
  <div class="copy-label">${esc(copyLabel)}</div>
  <h1>${esc(contract.title)}</h1>
  <div class="head">
    <div class="head-no">${contract.contractNo ? `สัญญาเลขที่ <span class="du">${space(2)}${esc(contract.contractNo)}</span>` : ''}</div>
    <div class="head-side">
      <p>คู่สัญญาจำนวน<span class="du">${space(15)}${contract.copies}${space(10)}</span>ฉบับ</p>${contract.madeAt ? `
      <p>${spaced(`ทำที่ ${contract.madeAt}`)}</p>` : ''}
      <p>${spaced(`วันที่ ${contract.dateLong}`)}</p>
    </div>
  </div>${parties}
  <p class="agreement">${prose(contract.agreement)}</p>${contract.clauses.map(clauseSheet).join('')}
  <div class="end">
    <p class="closing">${prose(contract.closing)}</p>
    <div class="signs">${contract.signatures.map((sign) => signSheet(sign, contract.dateSlash)).join('')}
    </div>
  </div>
</div>`), { first, kind: 'contract-sheet' })
}

// จัดหน้าสัญญาในหน้าต่างพิมพ์ (ส่งเป็นข้อความผ่าน toString ห้ามอ้างตัวแปรนอกฟังก์ชัน) · คืน true ถ้ามีย่อหน้าที่ยาวเกินหนึ่งหน้า
// - ย้ายบล็อกลงกล่องหน้า A4 จริง บนจอจึงเห็นการแบ่งหน้าตรงกับกระดาษ และเลขหน้านับแยกฉบับ (ตัวนับหน้าของ CSS นับรวมทั้งงานพิมพ์)
// - ข้อสัญญาอยู่หน้าเดียวกันทั้งข้อ ยกเว้นข้อที่ยาวเกิน 40% ของหน้า (โฉนดหลายแปลง) แบ่งตรงจุดที่ขึ้นบรรทัดใหม่
// - ย่อหน้าปิดท้ายกับลายมือชื่ออยู่ด้วยกันเสมอ และหน้านั้นต้องมีข้อสัญญาอย่างน้อยหนึ่งข้อ (ไม่ให้หน้าลงชื่อแยกจากเนื้อสัญญา)
// - ระยะระหว่างข้อหนึ่งบรรทัดตามฉบับจริง ลดเท่าที่จำเป็นเฉพาะเมื่อทำให้จำนวนหน้าน้อยลง (ฉบับจริงจบใน 2 หน้า)
// - เรียกซ้ำได้: เก็บเนื้อหาต้นทางไว้กับแผ่นแล้วจัดใหม่ทั้งหมด · สคริปต์ไม่ทำงาน = พิมพ์แบบไหลต่อกันจากตาราง .paper ข้อความไม่หาย
export function paginateContract(sheet) {
  if (!sheet.contractSource) sheet.contractSource = sheet.querySelector('.contract')
  const blocks = Array.from(sheet.contractSource.children)
  const make = (className) => {
    const el = document.createElement('div')
    el.className = className
    return el
  }
  let tooLong = false

  const build = (gap) => {
    tooLong = false
    const holder = make('contract-pages')
    holder.style.setProperty('--gap', `${gap}pt`)
    sheet.replaceChildren(holder)
    const pages = []
    let body = null
    let limit = 0
    const newPage = () => {
      const page = make('contract-page')
      const area = make('page-area')
      body = make('contract')
      area.appendChild(body)
      page.appendChild(area)
      holder.appendChild(page)
      pages.push(page)
      if (!limit) limit = area.getBoundingClientRect().height
    }
    const fits = () => body.getBoundingClientRect().height <= limit + 0.5
    // หน้าเปล่าทั้งหน้ายังไม่พอ: ปล่อยให้หน้านั้นยาวเกิน (ห้ามตัดข้อความทิ้ง) แล้วเตือนบนแถบ
    const checkLong = () => {
      if (fits()) return
      tooLong = true
      pages[pages.length - 1].classList.add('long')
    }
    const placeWhole = (block) => {
      body.appendChild(block)
      if (!fits() && body.children.length > 1) {
        block.remove()
        newPage()
        body.appendChild(block)
      }
      checkLong()
    }
    const openClause = (clause, numbered) => {
      const shell = clause.cloneNode(false)
      const inner = clause.querySelector('.clause-body').cloneNode(false)
      shell.append(clause.querySelector('.clause-no').cloneNode(numbered), inner)
      body.appendChild(shell)
      return inner
    }
    const placeSplit = (clause) => {
      const lines = Array.from(clause.querySelector('.clause-body').children, (line) => line.cloneNode(true))
      let inner = openClause(clause, true)
      inner.append(...lines.slice(0, 2))
      if (!fits() && body.children.length > 1) {
        inner.parentNode.remove()
        newPage()
        inner = openClause(clause, true)
      }
      inner.replaceChildren()
      for (const line of lines) {
        inner.appendChild(line)
        if (!fits() && inner.children.length > 1) {
          line.remove()
          newPage()
          inner = openClause(clause, false)
          inner.appendChild(line)
        }
        checkLong()
      }
    }

    newPage()
    for (const block of blocks) {
      const copy = block.cloneNode(true)
      if (block.classList.contains('clause')) {
        body.appendChild(copy)
        const split = !fits() && copy.getBoundingClientRect().height > limit * 0.4
        copy.remove()
        if (split) {
          placeSplit(block)
          continue
        }
      }
      placeWhole(copy)
    }
    const before = pages.length > 1 && body.children.length === 1 ? pages[pages.length - 2].querySelector('.contract') : null
    if (before && before.children.length > 1 && before.lastElementChild.classList.contains('clause')) {
      body.prepend(before.lastElementChild)
      if (!fits()) before.appendChild(body.firstElementChild)
    }
    pages.forEach((page, i) => {
      const foot = make('page-no')
      foot.innerHTML = `หน้า <span class="n">${i + 1}</span> จาก <span class="n">${pages.length}</span>`
      page.appendChild(foot)
    })
    return pages.length
  }

  sheet.classList.add('paged')
  const fewest = build(9)
  for (const gap of [17.2, 15, 13, 11, 9]) {
    if (build(gap) === fewest) break
  }
  return tooLong
}

// ---------- ใบสรุปยอด + ตารางงวด ----------

export function moneyRows(rows) {
  return rows.map(([label, value], i) => `
      <tr${i === rows.length - 1 ? ' class="total"' : ''}><td>${esc(label)}</td><td class="num">${esc(money2(value))}</td></tr>`).join('')
}

// ชุดจำนองใช้แผ่นเดียวกัน: partyLabel partyName netCaption bankTitle มาจาก buildMortgageSummary · ชุดขายฝากไม่ส่งมา จึงได้ถ้อยคำเดิมทุกตัวอักษร
export function summarySheet(summary, first) {
  const schedule = summary.schedule.map((row) => `
      <tr><td class="c">${row.no}</td><td class="c">${esc(row.dateText)}</td><td class="num">${esc(money2(row.amount))}</td><td class="num">${esc(money2(row.remaining))}</td></tr>`).join('')
  const bank = summary.bank
  const bankBox = bank.name || bank.accountName || bank.accountNo
    ? `
  <div class="bank">
    <div class="bank-title">${esc(summary.bankTitle ?? 'ช่องทางชำระสินไถ่')}</div>
    ${bank.name ? `<div>ธนาคาร ${esc(bank.name)}</div>` : ''}
    ${bank.accountName ? `<div>ชื่อบัญชี ${esc(bank.accountName)}</div>` : ''}
    ${bank.accountNo ? `<div>เลขที่บัญชี <b>${esc(bank.accountNo)}</b></div>` : ''}
    <div class="muted">โอนแล้วส่งสลิปเป็นหลักฐานการชำระทุกครั้ง</div>
  </div>`
    : ''
  return paper(`
<div class="summary">
  <h1>${esc(summary.title)}</h1>
  <p class="sub">${esc(summary.partyLabel ?? 'ผู้ขายฝาก')} ${esc(summary.partyName ?? summary.sellerName)}${summary.contractNo ? ` · สัญญาเลขที่ ${esc(summary.contractNo)}` : ''}</p>
  <p class="sub">ระยะเวลาสัญญา ${esc(summary.signDate)} ถึง ${esc(summary.endDate)}</p>
  <div class="two">
    <table class="money">
      <caption>${esc(summary.netCaption ?? 'ยอดเงินที่ผู้ขายฝากได้รับ (บาท)')}</caption>${moneyRows(summary.net)}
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

export function checklistSheet(sections, label, errorCount, first) {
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

// keep = คำที่ห้ามตัดกลางคำตอนขึ้นบรรทัดใหม่ในข้อความอำนาจ (poaKeepPhrases + KEEP_TOGETHER: ชื่อผู้ขายฝาก สิ่งปลูกสร้าง กำหนดเวลา จำนวนเงิน)
export function td21Sheet(values, powersText, keep, imageUrl, first) {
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
// 5) สัญญา: แบ่งหน้าด้วย paginate (paginateContract) · เครื่องที่ไม่มีฟอนต์ Angsana New ใช้ Sarabun ขนาดที่ตัดบรรทัดใกล้เคียงกันแทน แล้วเตือนบนแถบ
export function td21LayoutScript(minFont, paginate) {
  const wordSeg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'word' }) : null
  const graphemeSeg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'grapheme' }) : null
  const segment = (text) => (wordSeg ? Array.from(wordSeg.segment(text), (s) => s.segment) : text.split(/(\s+)/).filter(Boolean))
  // วงเล็บเปิดอยู่บรรทัดเดียวกับคำหลัง วงเล็บปิดอยู่บรรทัดเดียวกับคำหน้า
  const glueBrackets = (parts) => {
    const out = []
    let open = ''
    for (const part of parts) {
      if (part === '(') {
        open += part
        continue
      }
      if (part[0] === ')' && !open && out.length) out[out.length - 1] += part
      else out.push(open + part)
      open = ''
    }
    if (open) out.push(open)
    return out
  }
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
    return glueBrackets(out)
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

  // document.fonts.check ตอบ true แม้เครื่องไม่มีฟอนต์นั้น จึงวัดความกว้างเทียบกับฟอนต์พื้นฐานสองตัว
  const hasFont = (name) => {
    const ctx = document.createElement('canvas').getContext('2d')
    const widthOf = (family) => {
      ctx.font = `40px ${family}`
      return ctx.measureText('ผู้ขายฝาก กขคง 0123456789 mmmlli').width
    }
    return ['monospace', 'serif'].some((base) => widthOf(`"${name}", ${base}`) !== widthOf(base))
  }

  function run() {
    const notes = []
    const contracts = Array.from(document.querySelectorAll('.contract-sheet'))
    if (contracts.length) {
      const angsana = hasFont('Angsana New')
      document.body.classList.toggle('no-angsana', !angsana)
      if (!angsana) notes.push('เครื่องนี้ไม่มีฟอนต์ Angsana New สัญญาจึงใช้ฟอนต์ Sarabun แทน ตัวหนังสือจะไม่เหมือนฉบับเดิม — พิมพ์จากคอมที่มีฟอนต์นี้')
      if (contracts.map((sheet) => paginate(sheet)).some(Boolean)) notes.push('สัญญามีย่อหน้าที่ยาวเกินหนึ่งหน้า — แบ่งเป็นหลายบรรทัดในหน้ากรอก แล้วเปิดดูอีกครั้ง')
    }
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
      if (names.length) notes.push(`ท.ด.21 ข้อความยาวจนตัวอักษรเล็กหรือถูกบีบ: ${names.join(' · ')} — ย่อข้อความในหน้ากรอก หรือตรวจว่าอ่านออกก่อนพิมพ์`)
      warning.hidden = notes.length === 0
      warning.textContent = notes.join(' | ')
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

export const CSS = `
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
  .nw { white-space: nowrap; }

  /* สัญญา: ระยะทั้งหมดเป็น pt วัดจากไฟล์ Word/PDF ของสัญญาที่ใช้จริง (ขอบบน 12.5 ขวา 15 ล่าง 20 ซ้าย 25.4 มม. · ตัวหนังสือ 13.5pt บรรทัดละ 18.3pt)
     geometricPrecision = ความกว้างตัวอักษรบนจอเท่ากับตอนพิมพ์ การตัดบรรทัดและการแบ่งหน้าจึงตรงกัน */
  .contract-sheet { position: relative; font-family: 'Angsana New', 'Sarabun', 'Leelawadee UI', Tahoma, serif; font-size: 13.5pt; line-height: 18.3pt; text-rendering: geometricPrecision; --gap: 17.2pt; }
  .no-angsana .contract-sheet { font-family: 'Sarabun', 'Leelawadee UI', Tahoma, sans-serif; font-size: 9.2pt; }
  .contract-sheet .n { font-feature-settings: 'ccmp' 0; }
  .contract-sheet .pad-top { height: 35.45pt; }
  .contract-sheet .pad-bottom { height: 56.75pt; }
  .contract-sheet .paper-body { padding: 0 42.45pt 0 72pt; }
  .contract-page { position: relative; width: 210mm; height: 296.6mm; padding: 35.45pt 42.45pt 0 72pt; background: #fff; }
  .contract-page + .contract-page { break-before: page; }
  .contract-page.long { height: auto; min-height: 296.6mm; padding-bottom: 56.75pt; }
  .page-area { height: 749pt; }
  .contract-page.long .page-area { height: auto; min-height: 749pt; }
  .page-no { position: absolute; right: 42.45pt; bottom: 15.6pt; font-size: 1.037em; font-weight: 700; }
  .contract { display: flow-root; }
  .contract p { text-wrap: pretty; }
  .contract > * { margin-top: var(--gap); }
  .contract-page .contract > :first-child { margin-top: 0; }
  .contract > .copy-label { position: absolute; top: 18pt; left: 508.6pt; width: 72pt; margin: 0; text-align: center; color: #f00; font-size: 1.333em; line-height: 24pt; }
  .contract h1 { margin: 16.4pt 0 0; font-size: 1.037em; line-height: inherit; text-decoration: underline; text-decoration-thickness: .4pt; text-underline-offset: 1.4pt; text-decoration-skip-ink: none; }
  .contract .head { display: flex; margin-top: 14.4pt; padding-bottom: 2.6pt; font-weight: 700; line-height: 17.3pt; }
  .head-no { flex: 1; }
  .head-side { flex: 0 0 161.8pt; }
  .head-side p { padding-left: 24pt; text-indent: -24pt; }
  .du { text-decoration: underline dotted; text-decoration-thickness: .8pt; text-underline-offset: 1.6pt; text-decoration-skip-ink: none; }
  .party p:first-child, .closing { text-indent: 35.45pt; }
  .agreement { font-weight: 700; }
  .clause { display: flex; }
  .clause-no { flex: 0 0 35.3pt; white-space: nowrap; }
  .clause-body { flex: 1; min-width: 0; }
  .clause-body .step { padding-left: 14pt; text-indent: -14pt; }
  .clause-body .note { margin-top: 5pt; }
  .deed { padding-left: 14pt; }
  .deed.many { padding-left: 49.8pt; }
  .deed.many p:first-child { text-indent: -47pt; }
  .end { break-inside: avoid; }
  .signs { width: 188.6pt; margin: 54.9pt 0 0 290.7pt; }
  .sign { display: grid; grid-template-columns: auto minmax(0, 133.5pt) auto; justify-content: start; white-space: nowrap; break-inside: avoid; }
  .sign + .sign { margin-top: 18.3pt; }
  .sign:not(.witness) + .witness { margin-top: calc(var(--gap) * 2.2 - 1.5pt); }
  .sign .dots { overflow: hidden; }
  .sign .under { grid-column: 2; justify-self: center; margin: 0 -36pt; text-align: center; white-space: normal; }
  .sign .blank { display: inline-block; width: 128pt; border-bottom: .6pt solid #000; vertical-align: -1.4pt; }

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
    body { background: #e5e7eb; padding: 0 12px 32px; }
    .sheet, .contract-page { box-shadow: 0 2px 14px rgba(0,0,0,.18); margin-bottom: 18px; }
    .sheet { max-width: 100%; }
    .sheet.paged { max-width: none; background: none; box-shadow: none; }
    .sheet-label { width: 210mm; max-width: 100%; margin: 0 auto 6px; font: 600 13px/1.4 'Sarabun', sans-serif; color: #1f2937; }
    .toolbar { position: sticky; top: 0; z-index: 10; margin: 0 -12px 16px; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 8px 16px; background: #111827; color: #e5e7eb; font: 13px/1.5 'Sarabun', sans-serif; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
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

export function cleanOrigin(origin) {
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
    const keepPhrases = poaKeepPhrases(c, k)
    groups.forEach((group, i) => {
      const place = [group.tambon, group.amphoe].filter(Boolean).join(' ')
      const title = groups.length > 1 ? `ท.ด.21 ฉบับที่ ${i + 1}/${groups.length} · ${place}` : `ท.ด.21 · ${place}`
      const powers = poaPowersText(c, k, group)
      // คำยาวมาก่อน: ตำแหน่งเดียวกันต้องได้คำที่ยาวกว่า ("บ้านเลขที่ 10/2" ก่อน "บ้าน…")
      const keep = [...new Set([...keepPhrases, ...(powers.match(KEEP_TOGETHER) || [])])].sort((a, b) => b.length - a.length)
      add(title, td21Sheet(td21Values(c, k, group), powers, keep, imageUrl, parts.length === 0))
    })
  }
  if (wanted.includes('checklist')) {
    add('รายการเอกสารที่ต้องเตรียม', checklistSheet(khaifakChecklist(c, k), label, gate.errors.length, parts.length === 0))
  }

  return printPage({
    title: label,
    names: wanted.map((key) => KHAIFAK_DOCS[key]).join(' · '),
    pageHint: pageHintFor(wanted),
    images: wanted.includes('td21') ? imageUrl : '',
    parts,
  })
}

// คำแนะนำบนแถบ: สัญญาแบ่งหน้าบนจอแล้ว ส่วนใบสรุปยอดและรายการเอกสารไหลต่อกัน ดูการแบ่งหน้าตอนสั่งพิมพ์
export function pageHintFor(wanted) {
  const flowing = wanted.filter((key) => key === 'summary' || key === 'checklist').map((key) => (key === 'summary' ? 'ใบสรุปยอด' : 'รายการเอกสาร'))
  return [
    wanted.includes('contract') ? 'สัญญาบนจอแบ่งหน้าตรงกับกระดาษ' : '',
    flowing.length ? `${flowing.join('และ')}ดูการแบ่งหน้าในหน้าต่างพิมพ์` : '',
  ].filter(Boolean).map((hint) => ` · ${hint}`).join('')
}

// หน้าต่างพิมพ์ทั้งหน้า (ชุดขายฝากและชุดจำนองใช้ตัวเดียวกัน) · css: ชุดจำนองต่อท้ายสไตล์ของสัญญากู้เงิน ชุดขายฝากใช้ CSS เดิม
export function printPage({ title, names, pageHint = '', images = '', parts, css = CSS }) {
  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link id="font-css" href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<style>${css}
</style>
</head>
<body data-images="${esc(images)}">
<div class="toolbar">
  <div><b>${esc(names)}</b><span class="hint"> · ตรวจทุกหน้าก่อนพิมพ์ · กระดาษ A4 ขนาด 100% (ไม่ย่อให้พอดีหน้า)${pageHint}</span><span id="layout-warning" class="warn" hidden></span></div>
  <button id="print-btn" type="button" onclick="window.print()" disabled>กำลังจัดหน้า…</button>
</div>${parts.join('')}
<script>(${td21LayoutScript.toString()})(${TD21_MIN_FONT_SIZE}, ${paginateContract.toString()});</script>
</body>
</html>`
}

export function openKhaifakPrint(rawCase, { docs, today = '' } = {}) {
  return openPrintWindow(renderKhaifakPrintHtml(rawCase, { docs, today, origin: window.location.origin }))
}

export function openPrintWindow(html) {
  const win = window.open('', '_blank')
  if (!win) throw new Error('เบราว์เซอร์บล็อกหน้าต่างใหม่ — อนุญาต pop-up ของเว็บนี้แล้วกดอีกครั้ง')
  win.document.open()
  win.document.write(html)
  win.document.close()
  return win
}
