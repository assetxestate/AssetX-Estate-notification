// ตัวพิมพ์ชุดเอกสารจำนอง: สัญญากู้เงิน (ต้นฉบับ + คู่ฉบับ) · ใบสรุปยอด + ตารางงวดดอกเบี้ย · ท.ด.21 · รายการเอกสารที่ต้องเตรียม
// ใช้แผ่นและสคริปต์จัดหน้าตัวเดียวกับชุดขายฝาก (src/lib/landDocsPrint.js) · สไตล์ของสัญญากู้เงินต่อท้าย CSS เดิม ชุดขายฝากจึงไม่เปลี่ยนแม้แต่ตัวอักษรเดียว
// สัญญากู้เงินจัดตามไฟล์ Word ของเจ้าของ: Angsana New 14 pt · ขอบบน 1 ซม. ซ้าย/ขวา 2.5 ซม. · ข้อสัญญาต่อกันไม่เว้นบรรทัด ข้อย่อยเยื้องเข้า
// หนังสือสัญญาจำนองที่ดินฉบับทางการ สำนักงานที่ดินพิมพ์ให้เองในวันจดทะเบียน ระบบไม่พิมพ์ฉบับนั้น
import {
  buildMortgageContract,
  buildMortgageSummary,
  mortgageCaseLabel,
  mortgageChecklist,
  mortgageGroupAmounts,
  mortgageKeepPhrases,
  mortgagePowersText,
  mortgageTd21Values,
  normalizeMortgageCase,
  validateMortgage,
} from './landDocsMortgage.js'
import { wordRuns } from './landDocs.js'
import {
  CSS,
  DOTS,
  KEEP_TOGETHER,
  TD21_FORM_IMAGE,
  checklistSheet,
  cleanOrigin,
  esc,
  multiline,
  nowrap,
  openPrintWindow,
  pageHintFor,
  paper,
  printPage,
  screenLabel,
  summarySheet,
  td21Sheet,
  wordDigits,
} from './landDocsPrint.js'

export const MORTGAGE_DOCS = Object.freeze({
  contract: 'สัญญากู้เงิน (ต้นฉบับ + คู่ฉบับ)',
  summary: 'ใบสรุปยอด + ตารางงวดดอกเบี้ย',
  td21: 'ท.ด.21 หนังสือมอบอำนาจ',
  checklist: 'รายการเอกสารที่ต้องเตรียม',
})

// รายการเอกสารพิมพ์ได้แม้ข้อมูลยังไม่ครบ (ป้าย "ร่าง") · เอกสารอื่นต้องผ่านด่านก่อน — กติกาเดียวกับชุดขายฝาก
export function printableMortgageDocs(c, gate) {
  const errorCount = gate.errors.length
  return Object.entries(MORTGAGE_DOCS).map(([key, label]) => {
    let reason = ''
    if (key === 'td21' && !c.poa.enabled) reason = 'ไม่ได้ใช้หนังสือมอบอำนาจ'
    else if (errorCount && key !== 'checklist') reason = `ยังมีข้อที่ต้องแก้ ${errorCount} ข้อ`
    return { key, label, enabled: !reason, reason, draft: Boolean(errorCount) && key === 'checklist' }
  })
}

// ---------- สัญญากู้เงิน ----------

// คำในสัญญากู้เงินที่ตัวตัดคำไทยของเบราว์เซอร์อาจแยกเป็นสองท่อน · ต่อท้ายชุดของสัญญาขายฝาก (ไม่แก้ชุดนั้น)
const LOAN_WORDS = [
  'ผู้ให้กู้', 'ผู้กู้', 'เงินกู้', 'กู้เงิน', 'ดอกเบี้ย', 'ค่าจดจำนอง', 'จำนอง', 'หลักประกัน', 'เบี้ยปรับ', 'ผิดนัด', 'ค่าทนายความ', 'ค่าทวงถาม',
  'ลายลักษณ์อักษร', 'นิติกรรม', 'ดำเนินคดี', 'ผู้มีอำนาจ', 'หนังสือรับรอง', 'นิติบุคคล', 'เงินสด', 'แคชเชียร์เช็ค', 'บัตรประชาชน', 'โฉนดที่ดิน',
].sort((a, b) => b.length - a.length)
export const LOAN_KEEP = new RegExp([KEEP_TOGETHER.source, ...LOAN_WORDS].join('|'), 'g')
const loanProse = (value) => multiline(value).replace(LOAN_KEEP, nowrap)
function loanRunHtml(run) {
  if (typeof run === 'string') return loanProse(run)
  const inner = run.w && run.t.length <= 45 ? nowrap(esc(run.t)) : loanProse(run.t)
  return run.b ? `<b>${inner}</b>` : inner
}
const loanLine = (runs) => runs.map(loanRunHtml).join('')

// ลายมือชื่อ 2 × 2 ตามฉบับของเจ้าของ: ผู้กู้ · ผู้ให้กู้ แล้วพยานสองคน · ชื่อพยานที่ยังไม่รู้ = เส้นจุดให้เขียนเอง
function loanSign(sign) {
  const name = sign.name ? loanLine(wordRuns(sign.name)) : '<span class="name-dots"></span>'
  return `
      <div class="lsign">
        <div class="line">ลงชื่อ<span class="dots">${DOTS}</span>${esc(sign.role)}</div>
        <div class="under">(${'\u00a0'}${name}${'\u00a0'})</div>
      </div>`
}

// บล็อกลูกของ .contract = หน่วยที่ paginateContract วางลงหน้า (หัว คู่สัญญา ข้อละบล็อก ย่อหน้าปิดท้าย + ลายมือชื่อ)
// ข้อสัญญาใช้โครง .clause/.clause-body แบบเดียวกับสัญญาขายฝาก แต่ไม่มีช่องเลขข้อ (เลขข้ออยู่ต้นย่อหน้า "ข้อ 1." ตามฉบับของเจ้าของ)
// ข้อย่อยใช้ class lsub (ห้ามใช้ sub: CSS กลางจัด .sub กึ่งกลางไว้ให้บรรทัดใต้หัวใบสรุปยอด)
export function loanContractSheet(contract, copyLabel, first) {
  const parties = contract.parties.map((runs, i) => `
  <div class="party${i ? ' lender' : ''}"><p>${loanLine(runs)}</p></div>`).join('')
  const clauses = contract.clauses.map((clause) => `
  <div class="clause">
    <div class="clause-no"></div>
    <div class="clause-body">
      ${clause.paragraphs.map((p) => `<p${p.level ? ' class="lsub"' : ''}>${loanLine(p.runs) || '&nbsp;'}</p>`).join('\n      ')}
    </div>
  </div>`).join('')
  return paper(wordDigits(`
<div class="contract">
  <div class="copy-label">${esc(copyLabel)}</div>
  <h1>${esc(contract.title)}</h1>
  <div class="loan-head">${contract.madeAt ? `
    <p>${loanProse(`ทำที่ ${contract.madeAt}`)}</p>` : ''}
    <p>${loanProse(`เมื่อวันที่ ${contract.dateLong}`)}</p>
  </div>${parties}
  <p class="agreement">${loanProse(contract.agreement)}</p>${clauses}
  <div class="end">
    <p class="closing">${loanProse(contract.closing)}</p>
    <div class="loan-signs">${contract.signatures.map(loanSign).join('')}
    </div>
  </div>
</div>`), { first, kind: 'contract-sheet loan' })
}

// ระยะเป็น pt จากไฟล์ Word ของเจ้าของ: ขอบบน 567 twip (28.35pt) ซ้าย 1418 (70.9pt) ขวา 1416 (70.8pt) · ข้อสัญญาเยื้อง 720 twip (36pt)
// ย่อหน้าผู้กู้และย่อหน้า "คู่สัญญาทั้งสองฝ่าย…" เยื้องบรรทัดแรก 993 twip (49.65pt) · ปิดท้ายเยื้อง 720 · Angsana New 14pt บรรทัดละ 18.98pt (อัตราส่วนเดียวกับสัญญาขายฝาก)
export const LOAN_CSS = `
  .contract-sheet.loan { font-size: 14pt; line-height: 18.98pt; }
  .no-angsana .contract-sheet.loan { font-size: 9.55pt; }
  .contract-sheet.loan .pad-top { height: 28.35pt; }
  .contract-sheet.loan .pad-bottom { height: 43pt; }
  .contract-sheet.loan .paper-body { padding: 0 70.8pt 0 70.9pt; }
  .contract-sheet.loan .contract-page { padding: 28.35pt 70.8pt 0 70.9pt; }
  .contract-sheet.loan .contract-page.long { padding-bottom: 43pt; }
  .contract-sheet.loan .page-area { height: 769pt; }
  .contract-sheet.loan .contract-page.long .page-area { min-height: 769pt; }
  .contract-sheet.loan .page-no { right: 70.8pt; bottom: 14.2pt; }
  .contract-sheet.loan .contract > * { margin-top: 0; }
  .contract-sheet.loan .contract > .copy-label { font-size: 18pt; }
  .contract-sheet.loan .contract h1 { margin: 6pt 0 4pt; font-size: 18pt; line-height: 24pt; }
  .contract-sheet.loan .loan-head p { text-align: right; }
  .contract-sheet.loan .party p:first-child { text-indent: 49.65pt; }
  .contract-sheet.loan .party.lender p:first-child { text-indent: 0; }
  .contract-sheet.loan .agreement { font-weight: 400; text-indent: 49.65pt; }
  .contract-sheet.loan .clause-no { display: none; }
  .contract-sheet.loan .clause-body p { padding-left: 36pt; text-indent: 31pt; }
  .contract-sheet.loan .clause-body p.lsub { text-indent: 56pt; }
  .contract-sheet.loan .closing { text-indent: 36pt; }
  .contract-sheet.loan .loan-signs { display: grid; grid-template-columns: 1fr 1fr; column-gap: 18pt; row-gap: 22pt; margin-top: 34pt; }
  .contract-sheet.loan .lsign { text-align: center; break-inside: avoid; }
  .contract-sheet.loan .lsign .line { white-space: nowrap; }
  .contract-sheet.loan .lsign .dots { display: inline-block; width: 128pt; overflow: hidden; white-space: nowrap; vertical-align: bottom; }
  .contract-sheet.loan .lsign .name-dots { display: inline-block; width: 128pt; border-bottom: .8pt dotted #000; vertical-align: -1.4pt; }`

// ---------- ประกอบทั้งชุด ----------

export function renderMortgagePrintHtml(rawCase, { docs = Object.keys(MORTGAGE_DOCS), today = '', origin = '' } = {}) {
  const c = normalizeMortgageCase(rawCase)
  const gate = validateMortgage(c, { today })
  const k = gate.computed
  const wanted = Object.keys(MORTGAGE_DOCS).filter((key) => docs.includes(key))
  if (!wanted.length) throw new Error('เลือกเอกสารที่จะพิมพ์อย่างน้อย 1 อย่าง')
  const availability = new Map(printableMortgageDocs(c, gate).map((item) => [item.key, item]))
  const refused = wanted.filter((key) => !availability.get(key).enabled)
  if (refused.length) {
    throw new Error(refused.map((key) => `${MORTGAGE_DOCS[key]}: ${availability.get(key).reason}`).join(' · '))
  }

  const label = mortgageCaseLabel(c)
  const imageUrl = `${cleanOrigin(origin)}${TD21_FORM_IMAGE}`
  const parts = []
  const add = (screenText, html) => {
    parts.push(screenLabel(screenText), html)
  }

  if (wanted.includes('contract')) {
    const contract = buildMortgageContract(c, k)
    add('สัญญากู้เงิน · ต้นฉบับ', loanContractSheet(contract, 'ต้นฉบับ', parts.length === 0))
    add('สัญญากู้เงิน · คู่ฉบับ', loanContractSheet(contract, 'คู่ฉบับ', false))
  }
  if (wanted.includes('summary')) {
    add('ใบสรุปยอด + ตารางงวดดอกเบี้ย (ส่งให้ผู้กู้)', summarySheet(buildMortgageSummary(c, k), parts.length === 0))
  }
  if (wanted.includes('td21')) {
    const groups = mortgageGroupAmounts(c, k)
    const keepPhrases = mortgageKeepPhrases(c)
    groups.forEach((group, i) => {
      const place = [group.tambon, group.amphoe].filter(Boolean).join(' ')
      const title = groups.length > 1 ? `ท.ด.21 ฉบับที่ ${i + 1}/${groups.length} · ${place}` : `ท.ด.21 · ${place}`
      const powers = mortgagePowersText(c, k, group)
      const keep = [...new Set([...keepPhrases, ...(powers.match(KEEP_TOGETHER) || [])])].sort((a, b) => b.length - a.length)
      add(title, td21Sheet(mortgageTd21Values(c, k, group), powers, keep, imageUrl, parts.length === 0))
    })
  }
  if (wanted.includes('checklist')) {
    add('รายการเอกสารที่ต้องเตรียม', checklistSheet(mortgageChecklist(c, k), label, gate.errors.length, parts.length === 0))
  }

  return printPage({
    title: label,
    names: wanted.map((key) => MORTGAGE_DOCS[key]).join(' · '),
    pageHint: pageHintFor(wanted),
    images: wanted.includes('td21') ? imageUrl : '',
    parts,
    css: CSS + LOAN_CSS,
  })
}

export function openMortgagePrint(rawCase, { docs, today = '' } = {}) {
  return openPrintWindow(renderMortgagePrintHtml(rawCase, { docs, today, origin: window.location.origin }))
}
