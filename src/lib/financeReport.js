// หน้าสรุปสั้นสำหรับผู้จัดการ (ปุ่ม พิมพ์ / PDF ของหน้า /finance) — เจ้าของขอ 12 ธ.ค. 2569:
// "กดพิมพ์เป็น PDF แล้วสรุปแบบเข้าใจง่าย ๆ บอกรายละเอียดเฉพาะส่วนที่สำคัญ"
// ตรรกะล้วน ไม่ใช้ React: buildManagerReport(summary) → ก้อนข้อมูลของรายงาน · renderManagerReportHtml(model) → HTML หน้าเดียวสำหรับหน้าต่างพิมพ์
// กติกา: ตัวเลขทุกตัวมาจาก summary ของ financeSummary.js เท่านั้น ไม่คำนวณใหม่ ไม่ประมาณ · ค่า null (คิดตามงบไม่ได้) แสดง — ห้ามแสดงเป็น 0 ·
// แสดงเฉพาะส่วนประกอบรายได้ที่ติ๊กนับ สัญญาที่นับ (สัญญาที่ไม่นับบอกแค่ชื่อกับเหตุผล) ยอดค่าใช้จ่ายรายเดือนและผู้รับเงินรายใหญ่ — ไม่มีตารางรายใบ ไม่มีรายการในใบ
// หน้าต่างพิมพ์ไม่มีตัวแปร CSS ของธีม จึงใช้รหัสสีจริงและสีกลาง (ตามกติกาหน้าพิมพ์ใน CLAUDE.md) · ลิงก์ฟอนต์ไม่บล็อกหน้า
import { EXPENSE_BASES, INCOME_PARTS, INVESTOR_PARTS, PAYROLL_LABEL, PAYROLL_NOTE, PAYROLL_REASON_BOOKED, RENT_LABEL, RENT_NOTE, describeFormula, formatAmount, thaiDate, thaiMonth } from './financeSummary.js'

// ค่าเดียวกับ BRAND_HEX ใน config.js — ไม่ import config.js เพราะใช้ import.meta.env ทำให้เทสต์บน Node ล้ม (แบบเดียวกับ landDocsPrint.js)
const BRAND_HEX = Object.freeze({ tealDk: '#0E7490', gold: '#F59E0B', orange: '#F97316', pink: '#EC4899' })

export const COMPANY_NAME = 'บริษัท แอสเสท เอ็กซ์ เอสเตท จำกัด'
export const REPORT_TITLE = 'สรุปรายได้สุทธิของบริษัท'
// หัวคอลัมน์ใบเสร็จในตารางสัญญาที่นับ — เจ้าของสั่ง 15 ธ.ค. 2569 ให้ใช้คำนี้แทน "ใบเสร็จ FlowAccount" (หน้า /finance ยังใช้ชื่อเดิม เพราะโชว์เลขที่ใบเสร็จ)
export const FEE_COLUMN_LABEL = 'ค่านายหน้า+Adv2%'
export const COMPANY_COLUMN_LABEL = 'ดอกเบี้ย (เงินทุนบริษัท)'
export const TOP_VENDORS = 5
export const MONTH_ROWS_PER_COLUMN = 6   // ตารางรายเดือนแบ่งคอลัมน์ละ 6 เดือน (ปีเต็ม = 2 คอลัมน์) ให้ส่วนค่าใช้จ่ายเตี้ยพอจบในหน้าแรก

export const formatBaht = (n) => {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—'
  return formatAmount(n)
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))

// "12 ธ.ค. 69 14:05" ตามเวลาเครื่องที่กดพิมพ์
export function formatGeneratedAt(date) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${thaiDate(iso)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// ชื่อสัญญา + บรรทัดย่อย (ประเภท/ชื่อเต็ม · ประเภทรายได้) — ชื่อเต็มที่มีประเภทอยู่แล้วไม่พิมพ์ประเภทซ้ำ · สัญญาที่ไม่นับไม่ใส่ประเภทรายได้ เพราะเหตุผลที่ไม่นับบอกอยู่แล้ว
// ช่องสัญญา = ชื่อ + ประเภท (ขายฝาก / จำนอง) เท่านั้น — ไม่ใส่ชื่อเต็ม/ทำเล และไม่ใส่ประเภทรายได้ ("รับค่าคอมมิชชั่น (มี Advance 2%)" ฯลฯ)
// เจ้าของสั่ง 15 ธ.ค. 2569 สองรอบ: ยาวจนช่องแคบ · "ถ้าจะใส่ แค่ให้รู้ว่าเป็นขายฝากหรือจำนองก็พอ" · คอลัมน์ ค่านายหน้า+Adv2% แยกให้เห็นอยู่แล้ว · หน้า /finance ยังแสดงครบ
function contractDisplay(r) {
  return { name: r.name || r.label || r.id, sub: r.type || '' }
}

// ถ้อยคำในรายงานผู้จัดการไม่อ้างชื่อโปรแกรมบัญชี (เจ้าของสั่ง 17 ธ.ค. 2569 · หน้า /finance ยังใช้ถ้อยคำเต็ม) — บรรทัด "ที่มา:" ท้ายหมายเหตุยังบอกแหล่งข้อมูล
// คำที่ส่งต่อมาจาก financeSummary.js (สูตร ป้ายส่วนรายได้ คำอธิบายและคำกำกับเดือนของค่าจ้าง) แปลงที่นี่ · เทสต์ตรวจว่าทั้งรายงานไม่มีชื่อโปรแกรมนอกบรรทัดที่มา
const PLAIN_WORDING = [
  ['ค่าบริการตามใบเสร็จ FlowAccount', 'ค่าบริการตามใบเสร็จรับเงิน'],
  ['ค่าใช้จ่ายตามงบกำไรขาดทุนใน FlowAccount', 'ค่าใช้จ่ายตามงบกำไรขาดทุนของบริษัท'],
  ['ค่าใช้จ่ายตามเอกสาร EXP ใน FlowAccount', 'ค่าใช้จ่ายตามเอกสาร EXP'],
  ['ที่หักไว้อยู่ใน FlowAccount แล้ว', 'ที่หักไว้อยู่ในค่าใช้จ่ายของบริษัทแล้ว'],
  ['อยู่ในงบ FlowAccount แล้ว', 'อยู่ในงบกำไรขาดทุนแล้ว'],
  // เหตุผลที่คิดค่าใช้จ่ายไม่ได้ (summary.expenseReason) และคำกำกับเดือนของลิงก์ที่สร้างก่อน 15 ธ.ค. 2569
  ['FlowAccount ลงเงินเดือนไว้ด้วย', 'ลงเงินเดือนไว้ในงบด้วย'],
  ['ข้อมูล FlowAccount มี', 'ข้อมูลบัญชีมี'],
  ['สำเนา FlowAccount', 'สำเนาข้อมูลบัญชี'],
  ['ซิงก์ FlowAccount ใหม่', 'ซิงก์ข้อมูลบัญชีใหม่'],
  ['ซิงก์ FlowAccount', 'ซิงก์ข้อมูลบัญชี'],
]
export function plainWording(text) {
  let out = String(text ?? '')
  for (const [from, to] of PLAIN_WORDING) out = out.split(from).join(to)
  return out
}

// ก้อนข้อมูลของรายงาน — ทุกค่าอ้างกลับไปที่ summary ได้ (เทสต์เทียบตรง ๆ)
export function buildManagerReport(summary, { now = new Date(), companyName = COMPANY_NAME } = {}) {
  if (!summary || typeof summary !== 'object') throw new Error('ยังไม่มีข้อมูลสรุปให้พิมพ์')
  const parts = summary.parts || {}
  const totals = summary.totals || {}
  const counts = summary.counts || {}
  const pnlMode = summary.expenseBasis === 'pnl'
  const basis = EXPENSE_BASES.find((b) => b.key === (summary.expenseBasis || 'docs')) || EXPENSE_BASES[0]

  // ช่วงที่ไม่มีดอกเบี้ยของสัญญาเงินทุนบริษัท ไม่แสดงกล่องยอดศูนย์
  // ส่วนประกอบรายได้: เฉพาะที่ติ๊กนับ · ที่ไม่ติ๊กบอกแค่ชื่อ (ให้ผู้จัดการรู้ว่ายังไม่รวมอะไร)
  const incomeParts = INCOME_PARTS.filter((p) => parts[p.key] && !(p.key === 'company' && !(Number(totals.company) > 0))).map((p) => ({ key: p.key, label: plainWording(p.label), amount: Number(totals[p.key]) || 0 }))
  const unmatched = Array.isArray(summary.unmatchedReceipts) ? summary.unmatchedReceipts : []
  const unmatchedCounted = Boolean(parts.fee && summary.includeUnmatched && unmatched.length)
  if (unmatchedCounted) incomeParts.push({ key: 'unmatched', label: `ใบเสร็จรับเงินที่ไม่ตรงกับสัญญาในระบบ (${unmatched.length} ฉบับ)`, amount: Number(totals.unmatched) || 0 })
  // เงินของนายทุนไม่นับเสมอ (22 ธ.ค. 2569) · ดอกเบี้ยเงินทุนบริษัทที่ไม่ติ๊ก สัญญาไปอยู่ในส่วน "ไม่นับสัญญา" พร้อมเหตุผลเอง
  const notCounted = INVESTOR_PARTS.map((p) => plainWording(p.label))

  const rows = Array.isArray(summary.rows) ? summary.rows : []
  const contractRow = (r) => ({
    ...contractDisplay(r),
    principal: Number(r.principalWithTopups ?? r.principal) || 0,
    receipts: (r.feeDocs || []).map((d) => ({ serial: d.serial, date: d.date, total: Number(d.total) || 0 })),
    fee: Number(r.fee) || 0,
    // สัญญาเงินทุนบริษัท: ใบเสร็จเป็นใบเสร็จค่าดอกเบี้ย ไม่มีค่านายหน้า (เจ้าของแจ้ง 17 ธ.ค. 2569) — ลิงก์เก่าไม่มีช่องนี้ แสดงแบบเดิม
    interestReceipts: Boolean(r.interestReceipts),
    // แยกค่านายหน้า / Advance 2% ต่อสัญญา (เจ้าของสั่ง 15 ธ.ค. 2569 ให้คืนบรรทัดนี้ในรายงาน) — ตัวเลขจาก summary ไม่คำนวณใหม่ · สัญญาที่ไม่มี Advance = advance 0
    advance: Number(r.advanceEstimate) || 0,
    service: Number(r.serviceEstimate) || 0,
    // มีคอลัมน์ดอกเบี้ยเงินทุนบริษัท (22 ธ.ค. 2569): ยอดของสัญญานั้นอยู่คอลัมน์นี้ช่องเดียว สองคอลัมน์ของนายทุนเป็น —
    company: r.interestReceipts ? Number(r.companyInterest) || 0 : null,
    upfront: r.interestReceipts && parts.company ? null : Number(r.upfront) || 0,
    interest: r.interestReceipts && parts.company ? null : Number(r.interest) || 0,
    counted: Number(r.counted) || 0,
    note: r.note || '',
  })
  const included = rows.filter((r) => r.included).map(contractRow)
  // สัญญาที่ไม่นับมีตัวเลขชุดเดียวกับที่นับ (เจ้าของสั่ง 16 ธ.ค. 2569: เห็นรายละเอียดในรายงานด้วย แต่เป็นแถวสีเทาอ่อนใต้แถวรวม) · counted ของแถวที่ไม่นับเป็น 0 เสมอ ยอดรวมไม่เปลี่ยน
  const excluded = rows.filter((r) => !r.included).map((r) => ({ ...contractRow(r), reason: r.excludeReason || 'ไม่นับ' }))
  const reasonMap = new Map()
  for (const e of excluded) reasonMap.set(e.reason, (reasonMap.get(e.reason) || 0) + 1)
  const excludedByReason = [...reasonMap.entries()].map(([reason, count]) => ({ reason, count }))

  const columns = [
    { key: 'contract', label: 'สัญญา' },
    { key: 'principal', label: 'วงเงิน', num: true },
    ...(parts.fee ? [{ key: 'fee', label: FEE_COLUMN_LABEL, num: true }] : []),
    // ช่วงที่ไม่มีสัญญาเงินทุนบริษัทไม่ต้องมีคอลัมน์ว่าง
    ...(parts.company && rows.some((r) => r.interestReceipts) ? [{ key: 'company', label: COMPANY_COLUMN_LABEL, num: true }] : []),
    { key: 'counted', label: 'นับเป็นรายได้', num: true },
  ]

  // ค่าเช่าอาคารสำนักงานที่ไม่นับ (ติ๊กในหน้า /finance · 16 ธ.ค. 2569): ยุบเข้าแถวเดือนและยอดผู้รับเงินเลย ไม่มีแถวหักออก — ผู้จัดการเห็นตัวเลขเดียว จำนวนที่ไม่นับอยู่ในหมายเหตุ
  const rs = summary.rent || {}
  const rentRemoved = summary.excludeRent ? (rs.removed === null || rs.removed === undefined ? null : Number(rs.removed) || 0) : 0
  const rentByMonth = new Map(rentRemoved > 0 ? (rs.byMonth || []).map((r) => [r.month, Number(r.amount) || 0]) : [])
  const cut = (n, r) => Math.round(((Number(n) || 0) - (r || 0)) * 100) / 100
  const rent = {
    excluded: Boolean(summary.excludeRent),
    removed: rentRemoved,
    docs: rentRemoved > 0 ? (rs.docs || []).length : 0,
    label: RENT_LABEL,
    note: RENT_NOTE,
  }

  // ค่าใช้จ่าย: รายเดือนตามวิธีที่เลือก · แบบเอกสารมีผู้รับเงินรายใหญ่ · แบบงบมีกลุ่มบัญชี
  const months = pnlMode
    ? (summary.pnlMonthly || []).map((p) => ({ month: p.period, total: cut(p.totalExpenses, rentByMonth.get(p.period)), count: null }))
    : (summary.expensesByMonth || []).map((m) => ({ month: m.month, total: cut(m.total, rentRemoved > 0 ? m.rent : 0), count: m.count }))
  const expenseDocsTotal = Number(totals.expenseDocs) || 0
  const vendorBase = cut(expenseDocsTotal, rentRemoved > 0 ? rentRemoved : 0)
  const topVendors = pnlMode ? [] : (summary.expensesByVendor || [])
    .map((v) => ({ vendor: v.vendor, total: cut(v.total, rentRemoved > 0 ? v.rent : 0), count: v.count }))
    .filter((v) => v.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, TOP_VENDORS)
    .map((v) => ({ ...v, share: vendorBase > 0 ? Math.round((v.total / vendorBase) * 1000) / 10 : null }))
  const pnlGroups = pnlMode ? (summary.pnlBasis?.groups || []).map((g) => ({ code: g.code, name: g.name, value: Number(g.value) || 0 })) : []
  const pnlEntries = pnlMode ? (summary.pnlBasis?.entries || []) : []
  const pnlEntriesLabel = !pnlEntries.length ? ''
    : summary.pnlBasis.basis === 'annual'
      ? `งบรายปี ${pnlEntries.map((p) => `ปี ${Number(p.period) + 543}`).join(', ')}`
      : `งบรายเดือน ${pnlEntries.length} เดือน (${thaiMonth(pnlEntries[0].period)} – ${thaiMonth(pnlEntries[pnlEntries.length - 1].period)})`

  const expenses = totals.expenses === null || totals.expenses === undefined ? null : Number(totals.expenses)
  const expenseFlowAccount = totals.expenseFlowAccount === null || totals.expenseFlowAccount === undefined
    ? (totals.expenses === null || totals.expenses === undefined ? null : Number(totals.expenses))   // summary รุ่นก่อนไม่มีช่องนี้ = ค่าใช้จ่ายทั้งก้อนเป็นของ FlowAccount
    : Number(totals.expenseFlowAccount)
  const net = totals.net === null || totals.net === undefined ? null : Number(totals.net)
  const income = Number(totals.income) || 0
  const advanceEstimate = Number(totals.advanceEstimate) || 0

  // ค่าจ้างพนักงานจากไฟล์เงินเดือน (นอก FlowAccount · 14 ธ.ค. 2569): รายเดือนเฉพาะเมื่อติ๊กหัก · ไม่ติ๊ก/ไม่มีไฟล์ บอกในหมายเหตุว่ายังไม่รวม
  const pr = summary.payroll || {}
  const payrollIncluded = Boolean(summary.includePayroll && summary.hasPayroll)
  const payroll = {
    included: payrollIncluded,
    hasFile: Boolean(summary.hasPayroll),
    total: payrollIncluded ? Number(totals.payroll) || 0 : 0,
    countedMonths: payrollIncluded ? Number(pr.countedMonths) || 0 : 0,
    netTotal: payrollIncluded ? Number(pr.netTotal) || 0 : 0,   // จ่ายสุทธิรวมทุกเดือน รวมเดือนที่อยู่ในงบแล้ว — แถวรวมของส่วนค่าจ้าง (16 ธ.ค. 2569)
    aheadMonths: payrollIncluded ? (pr.aheadMonths || []).slice() : [],
    flowaccountSalaryRemoved: payrollIncluded && pnlMode ? Number(pr.flowaccountSalaryRemoved) || 0 : 0,   // เงินเดือนที่ FlowAccount ลงไว้ซึ่งหักออกจากงบ (15 ธ.ค. 2569)
    inPnlMonths: payrollIncluded && pnlMode ? (pr.inPnlMonths || []).slice() : [],   // เดือนที่เงินเดือนอยู่ในงบแล้ว (โมดูลเงินเดือน · 16 ธ.ค. 2569)
    months: payrollIncluded
      // คำกำกับเดือน: ผู้จัดการเห็นเฉพาะ "นับล่วงหน้า" — เดือนที่ FlowAccount ลงเงินเดือนไว้ไม่ต้องบอก (เจ้าของสั่ง 15 ธ.ค. 2569: เป็นตัวเลขเดียวกัน) ยอดที่หักออกจากงบอยู่ในหมายเหตุบรรทัดเดียว
      ? (pr.rows || []).map((r) => ({ month: r.month, headcount: Number(r.headcount) || 0, gross: Number(r.gross) || 0, net: Number(r.net) || 0, amount: Number(r.amount) || 0, counted: Boolean(r.counted), inPnl: Boolean(r.inPnl), reason: plainWording(String(r.reason || '').split(' · ').filter((x) => x && x !== PAYROLL_REASON_BOOKED).join(' · ')) }))
      : [],
    label: PAYROLL_LABEL,
    note: plainWording(PAYROLL_NOTE),
    basis: pnlMode ? 'pnl' : 'docs',
  }

  const notes = []
  if (!summary.hasSnapshot) notes.push('ยังไม่มีสำเนาข้อมูลบัญชีในระบบ — ค่าบริการตามใบเสร็จและค่าใช้จ่ายในรายงานนี้จึงเป็นศูนย์ ต้องซิงก์ก่อนส่งผู้จัดการ')
  // ยอดรวมขึ้นก่อนให้ตรงกับการ์ด "รายได้ที่นับ" แล้วแยกเป็นส่วน (เจ้าของสั่ง 22 ธ.ค. 2569: เดิมบอกแต่ละส่วนโดยไม่มียอดรวม อ่านแล้วเหมือนไม่ตรงกับการ์ด)
  const companyIncluded = included.filter((r) => r.interestReceipts)
  const companyReceipts = companyIncluded.reduce((s, r) => s + r.receipts.length, 0)
  const unmatchedReceipts = unmatchedCounted ? unmatched.length : 0
  const feeAmount = Number(totals.fee) || 0
  const sections = []
  if (parts.fee) {
    sections.push(`ค่าบริการนายหน้าและประสานงาน: สัญญา ${included.length - companyIncluded.length} ฉบับ · ใบเสร็จรับเงิน ${(counts.receipts ?? 0) - companyReceipts - unmatchedReceipts} ฉบับ · ${formatBaht(feeAmount)} บาท${advanceEstimate > 0 ? ` (ค่านายหน้า ${formatBaht(feeAmount - advanceEstimate)} บาท + Advance 2% ของวงเงิน ${formatBaht(advanceEstimate)} บาท)` : ''}`)
  }
  if (parts.company && companyIncluded.length) {
    sections.push(`ดอกเบี้ยจากสัญญาที่ใช้เงินทุนของบริษัท: สัญญา ${companyIncluded.length} ฉบับ · ใบเสร็จรับเงิน ${companyReceipts} ฉบับ · ${formatBaht(totals.company)} บาท (ไม่มีค่านายหน้า)`)
  }
  if (unmatchedReceipts) sections.push(`ใบเสร็จรับเงินที่ไม่ตรงกับสัญญาในระบบ: ${unmatchedReceipts} ฉบับ · ${formatBaht(totals.unmatched)} บาท`)
  if (sections.length) {
    notes.push(`รายได้ที่นับจากใบเสร็จรับเงินที่บริษัทออกให้กับลูกค้า รวมสัญญา ${counts.included ?? included.length} ฉบับ · ใบเสร็จรับเงิน ${counts.receipts ?? 0} ฉบับ · ${formatBaht(totals.income)} บาท${sections.length > 1 ? ` แยกเป็น ${sections.length} ส่วน` : ''}`)
    sections.forEach((t, i) => notes.push(sections.length > 1 ? `ส่วนที่ ${i + 1} ${t}` : t))
  }
  notes.push(`ไม่รวม: ${notCounted.join(' · ')} ของสัญญาที่ไม่ได้ใช้เงินทุนบริษัท เพราะเป็นเงินของนายทุน ไม่ใช่รายได้ของบริษัท`)
  if (excluded.length) notes.push(`ไม่นับสัญญา ${excluded.length} ฉบับ: ${excludedByReason.map((x) => `${x.reason} ${x.count} ฉบับ`).join(' · ')}`)
  // คำอธิบายวิธีหักในรายงานสั้นกว่าหน้า /finance (เจ้าของสั่ง 16 ธ.ค. 2569): ตามงบเขียนแค่ "งบกำไรขาดทุนของบริษัท" ไม่บอกว่ารวมค่าเสื่อม/รายการปรับปรุง เพราะรายงานไม่มีตัวเลขของส่วนนั้น
  const basisNote = pnlMode ? 'ค่าใช้จ่ายรวมในงบกำไรขาดทุนของบริษัท' : basis.note
  notes.push(`วิธีหักค่าใช้จ่าย ${basis.label}: ${basisNote}${pnlMode ? (pnlEntriesLabel ? ` · ${pnlEntriesLabel}` : '') : ` · ${counts.expenses ?? 0} ฉบับ`}`)
  if (expenses === null) notes.push(`${pnlMode && totals.expensePnl === null ? 'คิดค่าใช้จ่ายตามงบในช่วงนี้ไม่ได้' : `คิดค่าใช้จ่ายโดยไม่นับ${RENT_LABEL}ไม่ได้`} จึงไม่แสดงตัวเลข (ไม่ใช่ศูนย์): ${plainWording(summary.expenseReason)}`.trim())
  if (rent.excluded && rentRemoved !== null) {
    notes.push(rentRemoved > 0
      ? `ไม่นับ${RENT_LABEL} ${formatBaht(rentRemoved)} บาท (${rent.docs} ฉบับ) เป็นค่าใช้จ่ายในรายงานนี้ ยอดรายเดือนและยอดรวมหักออกแล้ว · ${RENT_NOTE}`
      : `เลือกไม่นับ${RENT_LABEL} แต่ช่วงนี้ไม่มีใบค่าเช่า`)
  }
  if (payrollIncluded) {
    const booked = (pr.rows || []).filter((r) => r.removed > 0 || (r.removed === undefined && r.bookedInFlowAccount)).length
    if (payroll.inPnlMonths.length) {
      const first = payroll.inPnlMonths[0]
      const last = payroll.inPnlMonths[payroll.inPnlMonths.length - 1]
      notes.push(`เงินเดือน ${first === last ? thaiMonth(first) : `${thaiMonth(first)} – ${thaiMonth(last)}`} (${payroll.inPnlMonths.length} เดือน) อยู่ในค่าใช้จ่ายตามงบแล้ว พร้อมประกันสังคมส่วนนายจ้าง`)
    }
    if (payroll.countedMonths > 0 || !payroll.inPnlMonths.length) {
      notes.push(`ค่าจ้างพนักงาน ${formatBaht(payroll.total)} บาท (${payroll.countedMonths} เดือน) ตามไฟล์รายงานจ่ายเงินเดือน · ${plainWording(PAYROLL_NOTE)}${payroll.flowaccountSalaryRemoved > 0 ? ` · หักเงินเดือนที่ลงบัญชีไว้ ${formatBaht(payroll.flowaccountSalaryRemoved)} บาท (${booked} เดือน) ออกจากงบ` : ''}${payroll.aheadMonths.length ? ` · ${payroll.aheadMonths.map(thaiMonth).join(', ')} นับล่วงหน้าตามไฟล์` : ''}`)
    }
  } else if (summary.hasPayroll) {
    notes.push('ยังไม่รวมค่าจ้างพนักงานจากไฟล์เงินเดือน (ไม่ได้ติ๊กหักในหน้า รายได้สุทธิ)')
  } else {
    notes.push('ยังไม่มีไฟล์เงินเดือนในระบบ ค่าใช้จ่ายในรายงานนี้จึงยังไม่รวมค่าจ้างพนักงาน (ค่าจ้างไม่อยู่ในเอกสารค่าใช้จ่าย)')
  }
  if (!pnlMode && summary.pnl?.length) {
    for (const p of summary.pnl) notes.push(`เทียบงบกำไรขาดทุนของบริษัท ปี ${Number(p.period) + 543}: ค่าใช้จ่ายตามงบ ${formatBaht(p.totalExpenses)} บาท (ต่างจากเอกสารได้ เพราะงบคิดทรัพย์สินเป็นค่าเสื่อม)`)
  }
  notes.push(`ที่มา: ข้อมูล FlowAccount${summary.snapshotAt ? ` ณ วันที่ ${thaiDate(summary.snapshotAt)}` : ''} และสลิป/สัญญาในระบบ AssetX · ตัวเลขทุกตัวมาจากเอกสารและสลิปจริง ไม่มีการประมาณ`)

  return {
    companyName,
    title: REPORT_TITLE,
    periodLabel: summary.period?.label || 'ทั้งหมดตั้งแต่เริ่มบันทึก',
    generatedAt: formatGeneratedAt(now),
    snapshotAt: summary.snapshotAt ? thaiDate(summary.snapshotAt) : '',
    hasSnapshot: Boolean(summary.hasSnapshot),
    formula: plainWording(describeFormula(summary)),
    expenseBasis: summary.expenseBasis === 'pnl' ? 'pnl' : 'docs',
    expenseBasisLabel: basis.label,
    expenseReason: plainWording(summary.expenseReason),
    pnlEntriesLabel,
    totals: { income, expenses, expenseFlowAccount, payroll: payroll.total, net, advanceEstimate, expenseDocs: expenseDocsTotal, rent: rentRemoved },
    counts: { contracts: counts.contracts ?? rows.length, included: counts.included ?? included.length, receipts: counts.receipts ?? 0, expenses: counts.expenses ?? 0, payrollMonths: payroll.countedMonths },
    payroll,
    rent,   // ไม่นับค่าเช่าอาคารสำนักงาน (16 ธ.ค. 2569) — ก้อนลิงก์รุ่นก่อนไม่มีช่องนี้ = นับค่าเช่าตามเดิม
    incomeParts,
    notCounted,
    columns,
    included,
    unmatchedRows: unmatchedCounted ? unmatched.map((r) => ({ contact: r.contact, serial: r.serial, date: r.date, total: Number(r.total) || 0 })) : [],
    excluded,
    excludedByReason,
    months,
    topVendors,
    pnlGroups,
    notes,
  }
}

const chunk = (arr, size) => {
  const out = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

const CSS = `
  @page { size: A4 portrait; margin: 0; }   /* ขอบ 0 = เบราว์เซอร์ไม่พิมพ์วันที่ ชื่อหน้า about:blank และเลขหน้าในขอบกระดาษ (เจ้าของสั่ง 15 ธ.ค. 2569) · ขอบจริงมาจาก .sheet ด้านล่าง */
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body { font-family: 'Sarabun', 'Leelawadee UI', Tahoma, sans-serif; color: #111; font-size: 11pt; line-height: 1.5; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .toolbar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 12px; padding: 8px 14px; background: #f4f6f9; border-bottom: 1px solid #d9dee5; font-size: 10pt; color: #333; }
  .toolbar button { padding: 6px 14px; border-radius: 6px; border: 1px solid ${BRAND_HEX.tealDk}; background: ${BRAND_HEX.tealDk}; color: #fff; font: inherit; font-weight: 700; cursor: pointer; }
  .toolbar .hint { color: #666; }
  .page { max-width: 186mm; margin: 0 auto; padding: 10mm 0 16mm; }
  /* ตารางห่อทั้งหน้า: thead/tfoot ของตารางซ้ำบนทุกหน้าพิมพ์ จึงใช้เป็นขอบบน/ล่างของทุกหน้าแทน @page margin (หน้า 2 ขึ้นไปก็มีขอบ) · บนจอสูง 0 */
  .sheet { width: 100%; border-collapse: collapse; }
  .sheet > thead > tr, .sheet > tbody > tr, .sheet > tfoot > tr { break-inside: auto; }
  .sheet > thead > tr > td, .sheet > tbody > tr > td, .sheet > tfoot > tr > td { border: 0; padding: 0; vertical-align: top; }
  .sheet .edge { height: 0; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; border-bottom: 3px solid ${BRAND_HEX.tealDk}; padding-bottom: 8px; margin-bottom: 12px; }
  .head .company { font-size: 10pt; color: #555; }
  .head h1 { font-size: 18pt; margin: 2px 0 0; line-height: 1.25; }
  .head .period { font-size: 12pt; font-weight: 700; color: ${BRAND_HEX.tealDk}; }
  .head .meta { text-align: right; font-size: 9pt; color: #555; line-height: 1.6; white-space: nowrap; }
  .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
  .kpi { border: 1px solid #d9dee5; border-top-width: 4px; border-radius: 6px; padding: 8px 12px 10px; }
  .kpi .label { font-size: 9pt; color: #555; }
  .kpi .value { font-size: 17pt; font-weight: 800; font-variant-numeric: tabular-nums; margin-top: 2px; line-height: 1.2; }
  .kpi .sub { font-size: 8.5pt; color: #666; margin-top: 3px; }
  .formula { font-size: 9.5pt; color: #444; margin: 8px 0 0; }
  h2 { font-size: 12pt; margin: 16px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #d9dee5; color: ${BRAND_HEX.tealDk}; break-after: avoid; }
  table { width: 100%; border-collapse: collapse; font-size: 10pt; }
  th { text-align: left; font-size: 8.5pt; color: #555; font-weight: 700; border-bottom: 1px solid #b7bec8; padding: 4px 6px; white-space: nowrap; }
  td { padding: 4px 6px; border-bottom: 1px solid #e6e9ee; vertical-align: top; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tr { break-inside: avoid; }
  tr.total td { font-weight: 800; border-top: 1px solid #b7bec8; border-bottom: none; }
  .muted { color: #666; font-size: 8.5pt; }
  .parts { display: grid; grid-template-columns: repeat(auto-fit, minmax(60mm, 1fr)); gap: 8px; margin-bottom: 8px; }
  .part { border: 1px solid #d9dee5; border-radius: 6px; padding: 6px 10px; display: flex; justify-content: space-between; gap: 10px; font-size: 10pt; }
  .part b { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .two { display: grid; grid-template-columns: 3fr 2fr; gap: 16px; align-items: start; }
  .two td { font-size: 9.5pt; padding: 3px 5px; }
  .wide { display: grid; gap: 12px; }
  .cols { display: grid; gap: 12px; align-items: start; }
  .cols td { white-space: nowrap; padding: 3px 5px; font-size: 9.5pt; }
  .keep { break-inside: avoid; }
  /* หัวส่วนกับแถวสีเทาไม่แยกหน้า (เจ้าของทัก 16 ธ.ค. 2569: หัวค้างท้ายหน้า แถวไปหน้าถัดไป) — ทั้งส่วนยาวเกินหน้าเดียวเบราว์เซอร์จึงตัด */
  tbody.excl { break-inside: avoid; }
  tr.excl-head { break-after: avoid; }
  tbody.excl td { color: #9a9a9a; }
  tbody.excl .muted { color: #a6a6a6; }
  tbody.excl b { font-weight: 400; }
  tr.excl-head td { padding-top: 10px; font-size: 8.5pt; font-weight: 700; }
  .excluded { font-size: 9pt; color: #444; margin-top: 8px; }
  .excluded li { margin: 1px 0; }
  ul { margin: 4px 0 0; padding-left: 18px; }
  .notes li { font-size: 9.5pt; color: #333; margin: 3px 0; }
  .warn { border: 1px solid ${BRAND_HEX.gold}; background: #fff8e6; border-radius: 6px; padding: 6px 10px; font-size: 9.5pt; margin-bottom: 10px; }
  @media print { .no-print { display: none !important; } .page { max-width: none; padding: 0 14mm; } .sheet .edge { height: 12mm; } }
`

// autoPrint = true สำหรับหน้าต่างพิมพ์ของเจ้าของ · false สำหรับหน้าลิงก์ชั่วคราวของผู้จัดการ (แสดงใน iframe ให้กดพิมพ์เอง) · hint = ข้อความบนแถบเครื่องมือ
export function renderManagerReportHtml(model, { autoPrint = true, hint = '' } = {}) {
  const m = model
  const netColor = m.totals.net === null ? '#777' : m.totals.net < 0 ? BRAND_HEX.pink : BRAND_HEX.tealDk
  // ติดลบพิมพ์ −฿1,234 (เครื่องหมายลบหน้าสกุลเงิน) · null = — ไม่ใช่ศูนย์
  const money = (n) => (n === null ? '—' : n < 0 ? `−฿${formatBaht(Math.abs(n))}` : `฿${formatBaht(n)}`)
  // บรรทัดแยก ค่านายหน้า / Advance 2% ใต้ยอดใบเสร็จ (เจ้าของสั่ง 15 ธ.ค. 2569 "เคยมีแล้วหายไป") — แสดงเฉพาะเมื่อมี Advance
  const feeSplit = (service, advance) => advance > 0 ? `<div class="muted">ค่านายหน้า ${esc(formatBaht(service))} + Advance 2% ${esc(formatBaht(advance))}</div>` : ''

  const partsHtml = m.incomeParts.length
    ? `<div class="parts">${m.incomeParts.map((p) => `<div class="part"><span>${esc(p.label)}</span><b>฿${esc(formatBaht(p.amount))}</b></div>`).join('')}</div>`
    : '<div class="warn">ยังไม่เลือกส่วนประกอบรายได้ รายได้ที่นับจึงเป็นศูนย์</div>'

  const cell = (r, c) => {
    if (c.key === 'contract') return `<td><div>${esc(r.name)}</div>${r.sub ? `<div class="muted">${esc(r.sub)}</div>` : ''}</td>`
    if (c.key === 'fee') {
      const docs = r.receipts.map((d) => `<div class="muted">${esc(d.serial)} · ${esc(thaiDate(d.date))}</div>`).join('')
      if (r.interestReceipts) return `<td class="num"><div>—</div>${docs}${docs ? '<div class="muted">ใบเสร็จค่าดอกเบี้ย · ไม่มีค่านายหน้า</div>' : ''}</td>`
      return `<td class="num"><div>${esc(formatBaht(r.fee))}</div>${docs}${feeSplit(r.service, r.advance)}</td>`
    }
    if (c.key === 'counted') return `<td class="num"><b>${esc(formatBaht(r.counted))}</b></td>`
    return `<td class="num">${esc(formatBaht(r[c.key]))}</td>`
  }
  const totalCell = (c) => {
    if (c.key === 'contract') return `<td>รวมที่นับ (สัญญา ${m.counts.included} ฉบับ)</td>`
    if (c.key === 'principal') return '<td></td>'
    if (c.key === 'counted') return `<td class="num">฿${esc(formatBaht(m.totals.income))}</td>`
    const sum = m.included.reduce((s, r) => s + (Number(r[c.key]) || 0), 0) + (c.key === 'fee' ? m.unmatchedRows.reduce((s, r) => s + r.total, 0) : 0)
    // แถวรวมของคอลัมน์ค่านายหน้า+Adv2% แยกยอดรวมเช่นกัน (Advance รวม = ผลบวกของรายสัญญา · ส่วนที่เหลือเป็นค่านายหน้า)
    const advanceSum = c.key === 'fee' ? m.included.reduce((s, r) => s + (Number(r.advance) || 0), 0) : 0
    return `<td class="num">${esc(formatBaht(sum))}${feeSplit(sum - advanceSum, advanceSum)}</td>`
  }
  const unmatchedHtml = m.unmatchedRows.map((r) => `<tr>${m.columns.map((c) => {
    if (c.key === 'contract') return `<td><div>${esc(r.contact)}</div><div class="muted">ใบเสร็จรับเงินที่ไม่ตรงกับสัญญาในระบบ</div></td>`
    if (c.key === 'fee') return `<td class="num"><div>${esc(formatBaht(r.total))}</div><div class="muted">${esc(r.serial)} · ${esc(thaiDate(r.date))}</div></td>`
    if (c.key === 'counted') return `<td class="num"><b>${esc(formatBaht(r.total))}</b></td>`
    return '<td class="num">—</td>'
  }).join('')}</tr>`).join('')
  // สัญญาที่ไม่นับ: แถวสีเทาอ่อนในตารางเดียวกัน ใต้แถวรวม (เจ้าของสั่ง 16 ธ.ค. 2569) คอลัมน์ชุดเดียวกับที่นับ ช่องนับเป็นรายได้เขียน "ไม่นับ"
  // ลิงก์ผู้จัดการที่สร้างก่อนหน้านี้แช่แข็งรายการไม่นับแบบชื่ออย่างเดียว (ไม่มีตัวเลข) → แสดงเป็นรายชื่อใต้ตารางแบบเดิม
  const excludedRows = m.excluded.filter((e) => typeof e.principal === 'number')
  const excludedLabel = `ไม่นับสัญญา ${m.excluded.length} ฉบับ`
  const excludedReasons = `(${m.excludedByReason.map((x) => `${esc(x.reason)} ${x.count} ฉบับ`).join(' · ')})`
  const excludedCell = (r, c) => {
    if (c.key === 'contract') return `<td><div>${esc(r.name)}</div><div class="muted">${esc([r.sub, r.reason].filter(Boolean).join(' · '))}</div></td>`
    if (c.key === 'counted') return '<td class="num">ไม่นับ</td>'
    return cell(r, c)
  }
  const excludedBody = excludedRows.length
    ? `<tbody class="excl"><tr class="excl-head"><td colspan="${m.columns.length}">${excludedLabel} ${excludedReasons} · ไม่รวมในยอดข้างบน</td></tr>${excludedRows.map((r) => `<tr>${m.columns.map((c) => excludedCell(r, c)).join('')}</tr>`).join('')}</tbody>`
    : ''
  // แถวรวมอยู่ใน tbody (ไม่ใช่ tfoot) เพราะ tfoot ถูกวาดไว้ล่างสุดของตารางเสมอ แถวสีเทาจะไปอยู่เหนือแถวรวม
  const contractsHtml = m.included.length || m.unmatchedRows.length || excludedRows.length
    ? `<table>
      <thead><tr>${m.columns.map((c) => `<th${c.num ? ' class="num"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${m.included.map((r) => `<tr>${m.columns.map((c) => cell(r, c)).join('')}</tr>`).join('')}${unmatchedHtml}</tbody>
      <tbody><tr class="total">${m.columns.map(totalCell).join('')}</tr></tbody>${excludedBody}
    </table>`
    : '<div class="muted">ไม่มีสัญญาที่นับในช่วงที่เลือก</div>'
  const excludedHtml = m.excluded.length && !excludedRows.length
    ? `<div class="excluded"><b>${excludedLabel}</b> ${excludedReasons}
      <ul>${m.excluded.map((e) => `<li>${esc(e.name)}${e.sub ? ` <span class="muted">${esc(e.sub)}</span>` : ''} — ${esc(e.reason)}</li>`).join('')}</ul></div>`
    : ''

  // รายเดือน: คอลัมน์ละ 6 เดือน ไม่เกิน 4 คอลัมน์ (ช่วงยาวมากก็เพิ่มแถวต่อคอลัมน์แทน) · ≤ 2 คอลัมน์วางคู่กับผู้รับเงินรายใหญ่ · มากกว่านั้นกินเต็มความกว้างแล้วผู้รับเงินต่อด้านล่าง
  const rowsPerColumn = Math.max(MONTH_ROWS_PER_COLUMN, Math.ceil(m.months.length / 4))
  const monthChunks = chunk(m.months, rowsPerColumn)
  const wideMonths = monthChunks.length > 2
  const monthTable = (rows) => `<table><tbody>${rows.map((r) => `<tr><td>${esc(thaiMonth(r.month))}</td>${r.count === null ? '' : `<td class="muted">${r.count} ฉบับ</td>`}<td class="num">${esc(formatBaht(r.total))}</td></tr>`).join('')}</tbody></table>`
  // ยอดรวมของตารางรายเดือนคือส่วน FlowAccount (ก้อนรายงานรุ่นก่อนไม่มี expenseFlowAccount = ทั้งก้อน) · ค่าจ้างพนักงานมีตารางของตัวเองด้านล่าง
  const flowTotal = m.totals.expenseFlowAccount === undefined ? m.totals.expenses : m.totals.expenseFlowAccount
  // หักตามงบ + ติ๊กหักค่าจ้าง: ยอดรวมเป็นยอดหลังหักเงินเดือนที่ FlowAccount ลงไว้ออกแล้ว — ไม่มีแถวหักออกในรายงานผู้จัดการ (เจ้าของสั่ง 15 ธ.ค. 2569 "ไม่ต้องใส่ข้อความ เป็นตัวเลขเดียวกัน")
  // จำนวนที่หักออกบอกครั้งเดียวในหมายเหตุ · แถวรวมยังแสดงแม้ช่วงนี้ไม่มีงบรายเดือนให้ลงตาราง เมื่อมีการหักออก
  // ไม่นับค่าเช่าอาคารสำนักงาน (16 ธ.ค. 2569): แถวเดือนหักค่าเช่าแล้วตั้งแต่ buildManagerReport · ป้ายแถวรวมบอกว่าไม่นับ (ก้อนลิงก์รุ่นก่อนไม่มี m.rent = นับตามเดิม)
  const rentOff = Boolean(m.rent && m.rent.excluded && m.rent.removed > 0)
  const hasRemoval = Boolean((m.payroll && m.payroll.included && m.payroll.flowaccountSalaryRemoved > 0) || rentOff)
  const totalTags = [m.pnlEntriesLabel || '', rentOff ? `ไม่นับ${m.rent.label || RENT_LABEL}` : ''].filter(Boolean)
  const totalTable = `<table><tfoot><tr class="total"><td>รวมค่าใช้จ่าย${m.expenseBasis === 'pnl' ? 'ตามงบกำไรขาดทุน' : 'ตามเอกสาร'}${totalTags.length ? ` (${esc(totalTags.join(' · '))})` : ''}</td><td class="num">${money(flowTotal)}</td></tr></tfoot></table>`
  const monthsHtml = m.months.length
    ? `<div class="cols" style="grid-template-columns: repeat(${monthChunks.length}, 1fr)">${monthChunks.map(monthTable).join('')}</div>
       ${totalTable}`
    : `<div class="muted">${m.expenseBasis === 'pnl' ? 'สำเนาไม่มีงบรายเดือนในช่วงนี้' : 'ไม่มีเอกสารค่าใช้จ่ายในช่วงที่เลือก'}</div>${hasRemoval ? totalTable : ''}`
  // ค่าจ้างพนักงาน (ไฟล์เงินเดือน นอก FlowAccount): รายเดือน คอลัมน์ละ 6 เดือน เหมือนตาราง FlowAccount · เดือนที่รอวันจ่ายแสดง — ไม่ใช่ 0
  const pay = m.payroll && m.payroll.included ? m.payroll : null
  const payChunks = pay ? chunk(pay.months, Math.max(MONTH_ROWS_PER_COLUMN, Math.ceil(pay.months.length / 4))) : []
  const payTable = (rows) => `<table><tbody>${rows.map((r) => `<tr><td>${esc(thaiMonth(r.month))}</td><td class="muted">${r.headcount} คน${r.reason ? ` · ${esc(plainWording(r.reason))}` : ''}</td><td class="num">${r.counted ? esc(formatBaht(r.amount)) : r.inPnl ? `<span class="muted">${esc(formatBaht(r.net))}</span>` : '—'}</td></tr>`).join('')}</tbody></table>`
  // หักตามงบที่มีเดือนอยู่ในงบแล้ว: แถวรวมเป็นจ่ายสุทธิรวมทุกเดือนแบบเดียวกับหน้าเว็บ (16 ธ.ค. 2569) · ลิงก์เก่าไม่มี inPnl/netTotal = แถวรวมแบบเดิม
  const payInPnl = pay && pay.netTotal !== undefined ? pay.months.filter((r) => r.inPnl).length : 0
  const payTotalLabel = !payInPnl
    ? `รวมค่าจ้างพนักงาน (${pay ? pay.countedMonths : 0} เดือน)`
    : payInPnl === pay.months.length
      ? `รวมค่าจ้างพนักงาน ${pay.months.length} เดือน (อยู่ในงบกำไรขาดทุนแล้ว ไม่หักซ้ำ)`
      : `รวมค่าจ้างพนักงาน ${pay.months.length} เดือน (อยู่ในงบกำไรขาดทุนแล้ว ${payInPnl} เดือน ไม่หักซ้ำ · หักจากไฟล์ ${pay.countedMonths} เดือน ${money(pay.total)})`
  const payrollHtml = pay
    ? `<div class="keep">
    <h2>ค่าจ้างพนักงาน · ตามไฟล์รายงานจ่ายเงินเดือน</h2>
    ${pay.months.length
      ? `<div class="cols" style="grid-template-columns: repeat(${payChunks.length}, 1fr)">${payChunks.map(payTable).join('')}</div>
       <table><tfoot><tr class="total"><td>${payTotalLabel}</td><td class="num">${money(payInPnl ? pay.netTotal : pay.total)}</td></tr></tfoot></table>`
      : '<div class="muted">ไม่มีเดือนเงินเดือนในช่วงที่เลือก</div>'}
    <div class="muted" style="margin-top:4px">${esc(pay.note)}</div>
  </div>`
    : ''
  const breakdownHtml = m.expenseBasis === 'pnl'
    ? (m.pnlGroups.length ? `<div class="muted" style="margin-bottom:4px">ตามงบ แยกกลุ่มบัญชี</div><table><tbody>${m.pnlGroups.map((g) => `<tr><td>${esc(g.name)} <span class="muted">${esc(g.code)}</span></td><td class="num">${esc(formatBaht(g.value))}</td></tr>`).join('')}</tbody></table>` : '')
    : (m.topVendors.length ? `<div class="muted" style="margin-bottom:4px">ผู้รับเงินที่จ่ายมากสุด ${m.topVendors.length} ราย</div><table><tbody>${m.topVendors.map((v) => `<tr><td>${esc(v.vendor)} <span class="muted">${v.count} ฉบับ${v.share === null ? '' : ` · ${v.share}%`}</span></td><td class="num">${esc(formatBaht(v.total))}</td></tr>`).join('')}</tbody></table>` : '')

  return `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(m.title)} · ${esc(m.periodLabel)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;700;800&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<style>${CSS}</style>
</head>
<body>
<div class="toolbar no-print">
  <button type="button" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
  <span class="hint">${esc(hint || 'หน้าสรุปสั้นสำหรับผู้จัดการ · กระดาษ A4 แนวตั้ง · ตัวเลขตามตัวเลือกที่ตั้งไว้ในหน้า รายได้สุทธิ ตอนกดพิมพ์')}</span>
</div>
<table class="sheet"><thead><tr><td class="edge"></td></tr></thead><tbody><tr><td>
<div class="page">
  <div class="head">
    <div>
      <div class="company">${esc(m.companyName)}</div>
      <h1>${esc(m.title)}</h1>
      <div class="period">ช่วงเวลา: ${esc(m.periodLabel)}</div>
    </div>
  </div>
  ${m.hasSnapshot ? '' : '<div class="warn">ยังไม่มีสำเนาข้อมูลบัญชีในระบบ — ตัวเลขค่าบริการและค่าใช้จ่ายในหน้านี้เป็นศูนย์ ไม่ควรส่งผู้จัดการจนกว่าจะซิงก์</div>'}
  <div class="kpis">
    <div class="kpi" style="border-top-color:${BRAND_HEX.gold}"><div class="label">รายได้ที่นับ</div><div class="value">${money(m.totals.income)}</div><div class="sub">จากสัญญา ${m.counts.included} ฉบับ · ใบเสร็จรับเงิน ${m.counts.receipts} ฉบับ</div></div>
    <div class="kpi" style="border-top-color:${BRAND_HEX.orange}"><div class="label">ค่าใช้จ่ายบริษัท</div><div class="value">${money(m.totals.expenses)}</div><div class="sub">${esc(m.totals.expenses === null ? (m.rent && m.rent.excluded && m.rent.removed === null ? 'คิดโดยไม่นับค่าเช่าไม่ได้' : 'คิดตามงบในช่วงนี้ไม่ได้') : (pay && pay.total > 0 ? `${m.expenseBasis === 'pnl' ? 'งบกำไรขาดทุน' : 'เอกสารค่าใช้จ่าย'} ${formatBaht(flowTotal)} + ค่าจ้างพนักงาน ${formatBaht(pay.total)}` : m.expenseBasis === 'pnl' ? (m.pnlEntriesLabel || 'ตามงบกำไรขาดทุน') : `เอกสารค่าใช้จ่าย ${m.counts.expenses} ฉบับ`) + (rentOff ? ` · ไม่นับ${m.rent.label || RENT_LABEL}` : ''))}</div></div>
    <div class="kpi" style="border-top-color:${netColor}"><div class="label">รายได้สุทธิ</div><div class="value" style="color:${netColor}">${money(m.totals.net)}</div><div class="sub">${esc(m.totals.net === null ? (m.rent && m.rent.excluded && m.rent.removed === null ? 'คิดไม่ได้: แยกค่าเช่าออกจากค่าใช้จ่ายไม่ได้' : 'คิดไม่ได้: ค่าใช้จ่ายตามงบในช่วงนี้ไม่ครบ') : m.totals.net < 0 ? 'ติดลบ: ค่าใช้จ่ายมากกว่ารายได้ที่นับ' : 'รายได้ที่นับ − ค่าใช้จ่าย')}</div></div>
  </div>
  <div class="formula">${esc(m.formula)}</div>

  <h2>รายได้ที่นับ</h2>
  ${partsHtml}
  ${contractsHtml}
  ${excludedHtml}

  <div class="keep">
    <h2>ค่าใช้จ่ายบริษัท · ${esc(m.expenseBasisLabel)}</h2>
    ${m.totals.expenses === null ? `<div class="warn">${m.rent && m.rent.excluded && m.rent.removed === null ? `คิดค่าใช้จ่ายโดยไม่นับ${esc(m.rent.label || RENT_LABEL)}ไม่ได้` : 'คิดค่าใช้จ่ายตามงบในช่วงนี้ไม่ได้'} จึงไม่แสดงตัวเลข (ไม่ใช่ศูนย์): ${esc(plainWording(m.expenseReason))}</div>` : ''}
    <div class="${wideMonths ? 'wide' : 'two'}">
      <div>${monthsHtml}</div>
      <div>${breakdownHtml}</div>
    </div>
  </div>
  ${payrollHtml}

  <h2>หมายเหตุ</h2>
  <ul class="notes">${m.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
  <!-- ไม่มีบรรทัดท้ายรายงาน (เจ้าของสั่ง 17 ธ.ค. 2569): ชื่อบริษัท ชื่อรายงาน ช่วงเวลา อยู่ที่หัวแล้ว และบรรทัดนี้เคยล้นไปเป็นหน้าสุดท้ายที่ว่างเปล่า -->
</div>
</td></tr></tbody><tfoot><tr><td class="edge"></td></tr></tfoot></table>
${autoPrint ? `<script>
// สั่งพิมพ์เองครั้งเดียวเมื่อหน้าพร้อม: รอฟอนต์ไม่เกิน 1.5 วินาทีหลัง load · ถ้า load ไม่มา (เช่น ลิงก์ฟอนต์ค้าง) พิมพ์เองที่ 3 วินาที — หน้าต้องไม่ค้างเพราะเน็ต
(function () {
  var done = false
  var armed = false
  function go() { if (done) return; done = true; window.print() }
  function arm() {
    if (armed) return
    armed = true
    var fallback = setTimeout(go, 1500)
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { clearTimeout(fallback); setTimeout(go, 250) })
  }
  if (document.readyState === 'complete') arm()
  else window.addEventListener('load', arm)
  setTimeout(arm, 3000)
})()
</script>` : ''}
</body>
</html>`
}

// เปิดหน้าต่างใหม่แล้วเขียนรายงานลงไป (ฝั่งเบราว์เซอร์เท่านั้น) — หน้าต่างสั่งพิมพ์เองเมื่อโหลดเสร็จ และยังเปิดค้างให้ดูก่อนส่ง
export function openManagerReport(summary, opts = {}) {
  const html = renderManagerReportHtml(buildManagerReport(summary, opts))
  const win = window.open('', '_blank')
  if (!win) throw new Error('เบราว์เซอร์บล็อกหน้าต่างใหม่ — อนุญาต pop-up ของเว็บนี้แล้วกดอีกครั้ง')
  win.document.open()
  win.document.write(html)
  win.document.close()
  return win
}
