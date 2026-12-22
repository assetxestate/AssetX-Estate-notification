// หน้าสรุปรายได้สุทธิ (/finance) — ผู้จัดการมอบหมายเจ้าของ 12 ธ.ค. 2569:
// รายได้ทุกสัญญา (สัญญาที่ใช้เงินทุนของบริษัทนับเฉพาะดอกเบี้ย — เจ้าของสั่ง 22 ธ.ค. 2569) รวมยอดแอดวานซ์ หักค่าใช้จ่ายบริษัทจาก FlowAccount
// ข้อมูลสองทาง: ระบบนี้ (สัญญา สลิป ชำระเพิ่ม วงเงินเพิ่ม) + สำเนา FlowAccount จาก /api/finance (Claude ซิงก์ด้วย scripts/finance-sync.mjs)
// ตรรกะทั้งหมดอยู่ใน src/lib/financeSummary.js — หน้านี้แค่โหลด แสดง และจำตัวเลือกของเครื่องนี้ใน localStorage
// ไม่มีการเขียนกลับระบบใด ๆ · ตัวเลขทุกตัวมาจากเอกสาร/สลิปจริง ไม่ประมาณการ · ส่วนแยก Advance 2% = 2% ของวงเงินจริง (เจ้าของยืนยัน 14 ธ.ค. 2569 ว่าเป็นยอดจริง ไม่ใช่ค่าประมาณ)
// ค่าจ้างพนักงาน (เจ้าของแจ้ง 14 ธ.ค. 2569 ว่าไม่ได้ลง FlowAccount แต่ทำไฟล์แยก): /api/finance ส่งไฟล์เงินเดือน (ยอดรวมรายเดือน) มาด้วย หน้านี้หักเพิ่มเมื่อติ๊ก
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BRAND } from './lib/config.js'
import { withAlpha } from './lib/theme.js'
import { getAllTopups, getContractStatuses, getCustomers, getPaymentAdditions, getPaymentRecords } from './lib/api.js'
import {
  DEFAULT_PREFS, EXPENSE_BASES, INCOME_PARTS, INVESTOR_PARTS, INCOME_TYPE_LABEL, PAYROLL_LABEL, PAYROLL_NOTE, RENT_LABEL, RENT_NOTE, buildFinanceSummary, describeFormula, docsVsPnlNote, excludedReasonLine, expenseDocTags, formatAmount, hasExpenseItems, rentOfDoc, isoDay, thaiDate, thaiMonth, validatePayroll, validateSnapshot,
} from './lib/financeSummary.js'
import { openManagerReport } from './lib/financeReport.js'
import FinanceSharePanel from './components/FinanceSharePanel.jsx'

const PREFS_KEY = 'assetx_finance_prefs_v1'
const FLOWACCOUNT_URL = 'https://flowaccount.com'

// หน้านี้สรุปรายได้สุทธิของปีนี้ (เจ้าของสั่ง 22 ธ.ค. 2569): เปิดมาเป็นปีปัจจุบันเสมอ ไม่จำช่วงที่เลือกครั้งก่อน · ปีอื่น/ทั้งหมดกดเลือกเอง
// ตัวเลือกอื่น (ส่วนรายได้ วิธีหัก ติ๊กรายสัญญา) ยังจำในเครื่องเหมือนเดิม
const thisYear = () => ({ preset: 'year', year: new Date().getFullYear() })

function loadPrefs() {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY)
    if (!raw) return { ...DEFAULT_PREFS, ...thisYear(), parts: { ...DEFAULT_PREFS.parts }, include: {} }
    const saved = JSON.parse(raw)
    return {
      ...DEFAULT_PREFS,
      ...saved,
      ...thisYear(),
      parts: { ...DEFAULT_PREFS.parts, ...(saved.parts || {}) },
      include: { ...(saved.include || {}) },
    }
  } catch {
    return { ...DEFAULT_PREFS, ...thisYear(), parts: { ...DEFAULT_PREFS.parts }, include: {} }
  }
}

function savePrefs(prefs) {
  try { window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* เครื่องนี้ไม่ให้เก็บ ก็ไม่เป็นไร */ }
}

const baht = (n) => formatAmount(n)
// ยอดที่ติดลบได้ (รายได้สุทธิ): −฿ แบบเดียวกับรายงานผู้จัดการ (16 ธ.ค. 2569)
const signedBaht = (n) => (Number(n) < 0 ? `−฿${baht(-Number(n))}` : `฿${baht(n)}`)

const card = {
  background: BRAND.bgCard,
  border: `1px solid ${BRAND.border}`,
  borderRadius: 14,
  padding: '18px 20px',
}

const thStyle = { textAlign: 'left', fontSize: 11, color: BRAND.textSec, fontWeight: 700, padding: '8px 10px', borderBottom: `1px solid ${BRAND.border}`, whiteSpace: 'nowrap' }
const tdStyle = { fontSize: 13, color: BRAND.textPri, padding: '10px 10px', borderBottom: `1px solid ${BRAND.borderLt}`, verticalAlign: 'top' }
const numStyle = { ...tdStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
const btn = (active) => ({
  padding: '6px 12px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
  background: active ? withAlpha(BRAND.teal, '26') : BRAND.bgGlass,
  border: `1px solid ${active ? BRAND.teal : BRAND.border}`,
  color: active ? BRAND.teal : BRAND.textSec,
})
const selectStyle = { padding: '6px 10px', borderRadius: 8, fontSize: 12, background: BRAND.bgGlass, border: `1px solid ${BRAND.border}`, color: BRAND.textPri }

function Kpi({ label, value, sub, color }) {
  return (
    <div style={{ ...card, borderColor: color || BRAND.border }}>
      <div style={{ fontSize: 11, color: BRAND.textSec, marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color: color || BRAND.textPri, letterSpacing: '-0.5px', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 4 }}>{sub}</div>}
    </div>
  )
}

function Notice({ tone = 'info', children }) {
  const color = tone === 'warn' ? BRAND.gold : tone === 'error' ? BRAND.pink : BRAND.teal
  return (
    <div style={{ background: withAlpha(color, '14'), border: `1px solid ${withAlpha(color, '66')}`, borderRadius: 10, padding: '10px 14px', fontSize: 12, color: BRAND.textPri, lineHeight: 1.6 }}>
      {children}
    </div>
  )
}

// รายการในใบค่าใช้จ่ายหนึ่งใบ — ทุกตัวเลขตามสำเนา FlowAccount ไม่คำนวณเพิ่ม (ยอดรายการ + VAT อาจไม่เท่ายอดใบ ก็แสดงตามเอกสาร)
// ใบที่สำเนายังไม่มีรายการ (ซิงก์ก่อน 12 ธ.ค. 2569) บอกตรง ๆ ไม่เดา
function ExpenseDocDetail({ doc }) {
  const tags = expenseDocTags(doc)
  return (
    <div style={{ padding: '4px 0 8px 22px' }}>
      {hasExpenseItems(doc) ? (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ ...thStyle, padding: '4px 8px' }}>รายการในเอกสาร</th>
              <th style={{ ...thStyle, padding: '4px 8px', textAlign: 'right' }}>จำนวน</th>
              <th style={{ ...thStyle, padding: '4px 8px', textAlign: 'right' }}>ยอด</th>
              <th style={{ ...thStyle, padding: '4px 8px' }}>หมวด · บัญชี</th>
            </tr>
          </thead>
          <tbody>
            {doc.items.map((it, i) => (
              <tr key={i}>
                <td style={{ ...tdStyle, padding: '4px 8px', fontSize: 12 }}>{it.desc || '—'}</td>
                <td style={{ ...numStyle, padding: '4px 8px', fontSize: 12, color: BRAND.textSec }}>{it.qty ?? ''}{it.unit ? ` ${it.unit}` : ''}</td>
                <td style={{ ...numStyle, padding: '4px 8px', fontSize: 12 }}>{baht(it.total)}</td>
                <td style={{ ...tdStyle, padding: '4px 8px', fontSize: 11, color: BRAND.textMut }}>{[it.category, it.account].filter(Boolean).join(' · ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div style={{ fontSize: 11, color: BRAND.textMut }}>ข้อมูลยังไม่มีรายการในเอกสารนี้ — บอก Claude ว่า "ซิงก์ FlowAccount" เพื่อดึงรายการในเอกสาร</div>
      )}
      {(tags.length > 0 || doc.note) && (
        <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 6, lineHeight: 1.6 }}>
          {tags.length > 0 && <div>{tags.join(' · ')}</div>}
          {doc.note && <div>หมายเหตุในเอกสาร: {doc.note}</div>}
        </div>
      )}
    </div>
  )
}

// เอกสารทุกใบของเดือนหรือผู้รับเงินที่กดเลือก พร้อมรายการในใบ — ตารางเต็มความกว้างใต้ตารางสรุป (กดครั้งเดียวเห็นครบ — เจ้าของขอ 12 ธ.ค. 2569)
// ไม่กางในคอลัมน์สรุปเพราะกว้างแค่ ~260px รายการถูกบีบจนอ่านไม่ออก · หนึ่งใบ = แถวหัวใบ (เลขที่ วันที่ ผู้รับเงิน ยอดใบ) ครอบแถวรายการด้วย rowSpan
function ExpenseDocSheet({ title, docs, onClose, rentExcluded = false }) {
  const ref = useRef(null)
  useEffect(() => { ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [])
  const cell = { ...tdStyle, padding: '5px 8px', fontSize: 12 }
  const num = { ...numStyle, padding: '5px 8px', fontSize: 12 }
  const docEdge = { borderBottom: `1px solid ${BRAND.border}` }
  return (
    <div ref={ref} style={{ border: `1px solid ${BRAND.border}`, borderRadius: 10, padding: '10px 12px', overflowX: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <div style={{ fontSize: 12, fontWeight: 800, color: BRAND.textPri }}>{title}</div>
        <div style={{ flex: 1 }} />
        <button type="button" className="fin-no-print" style={btn(false)} onClick={onClose}>ปิด</button>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={thStyle}>เลขที่</th>
            <th style={thStyle}>วันที่</th>
            <th style={thStyle}>ผู้รับเงิน</th>
            <th style={thStyle}>รายการในเอกสาร</th>
            <th style={{ ...thStyle, textAlign: 'right' }}>จำนวน</th>
            <th style={{ ...thStyle, textAlign: 'right' }}>ยอดรายการ</th>
            <th style={thStyle}>หมวด · บัญชี</th>
            <th style={{ ...thStyle, textAlign: 'right' }}>ยอดเอกสาร</th>
          </tr>
        </thead>
        <tbody>
          {docs.map((e) => {
            // ไม่นับค่าเช่า (ติ๊กในการ์ดค่าใช้จ่าย): บอกที่ใบว่าส่วนไหนไม่นับ · ยอดใบยังแสดงตามเอกสาร
            const rent = rentExcluded ? rentOfDoc(e) : null
            const tags = [...(rent > 0 ? [`ไม่นับ: ${RENT_LABEL} ${baht(rent)}`] : []), ...expenseDocTags(e)]
            const rows = hasExpenseItems(e) ? e.items : [null]
            const hasFoot = tags.length > 0 || Boolean(e.note)
            const span = rows.length + (hasFoot ? 1 : 0)
            return (
              <React.Fragment key={e.serial}>
                {rows.map((it, i) => {
                  const last = !hasFoot && i === rows.length - 1
                  return (
                    <tr key={i}>
                      {i === 0 && (
                        <>
                          <td rowSpan={span} style={{ ...cell, ...docEdge, fontWeight: 700, whiteSpace: 'nowrap' }}>{e.serial}</td>
                          <td rowSpan={span} style={{ ...cell, ...docEdge, whiteSpace: 'nowrap' }}>{thaiDate(e.date)}</td>
                          <td rowSpan={span} style={{ ...cell, ...docEdge }}>{e.contact}</td>
                        </>
                      )}
                      {it ? (
                        <>
                          <td style={{ ...cell, ...(last ? docEdge : {}) }}>{it.desc || '—'}</td>
                          <td style={{ ...num, ...(last ? docEdge : {}), color: BRAND.textSec }}>{it.qty ?? ''}{it.unit ? ` ${it.unit}` : ''}</td>
                          <td style={{ ...num, ...(last ? docEdge : {}) }}>{baht(it.total)}</td>
                          <td style={{ ...cell, ...(last ? docEdge : {}), fontSize: 11, color: BRAND.textMut, whiteSpace: 'nowrap' }}>{[it.category, it.account].filter(Boolean).join(' · ') || '—'}</td>
                        </>
                      ) : (
                        <td colSpan={4} style={{ ...cell, ...(last ? docEdge : {}), fontSize: 11, color: BRAND.textMut }}>ข้อมูลยังไม่มีรายการในเอกสารนี้ — บอก Claude ว่า "ซิงก์ FlowAccount" เพื่อดึงรายการในเอกสาร</td>
                      )}
                      {i === 0 && <td rowSpan={span} style={{ ...num, ...docEdge, fontWeight: 700 }}>{baht(e.total)}</td>}
                    </tr>
                  )
                })}
                {hasFoot && (
                  <tr>
                    <td colSpan={4} style={{ ...cell, ...docEdge, fontSize: 11, color: BRAND.textMut, lineHeight: 1.6 }}>
                      {tags.join(' · ')}{e.note ? `${tags.length ? ' · ' : ''}หมายเหตุในเอกสาร: ${e.note}` : ''}
                    </td>
                  </tr>
                )}
              </React.Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// แถวที่กดกางได้ (เดือน · ผู้รับเงิน · ใบ) — ใช้ปุ่มคีย์บอร์ดได้ด้วย
function toggleRowProps(open, onToggle, title) {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-expanded': open,
    title,
    onClick: onToggle,
    onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onToggle() } },
    style: { cursor: 'pointer', background: open ? withAlpha(BRAND.teal, '0d') : 'transparent' },
  }
}
const chevron = (open) => <span aria-hidden="true" style={{ color: BRAND.textMut, display: 'inline-block', width: 14 }}>{open ? '▾' : '▸'}</span>

// รายชื่อเดือนที่มีข้อมูล (จากใบเสร็จ ค่าใช้จ่าย และสลิป) สำหรับช่วงกำหนดเอง — ปีเป็น พ.ศ. ตามกติกาของแอป
function monthOptions(snapshot, paymentRecords) {
  const set = new Set()
  for (const d of [...(snapshot?.receipts || []), ...(snapshot?.expenses || [])]) {
    const m = isoDay(d.date).slice(0, 7)
    if (m) set.add(m)
  }
  for (const recs of Object.values(paymentRecords || {})) {
    for (const r of Object.values(recs || {})) {
      const m = isoDay(r?.paidAt || r?.paidDate).slice(0, 7)
      if (m) set.add(m)
    }
  }
  const now = new Date()
  set.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
  const months = [...set].sort()
  if (months.length < 2) return months
  // เติมเดือนที่หายไประหว่างต้นกับท้าย
  const out = []
  let [y, m] = months[0].split('-').map(Number)
  const last = months[months.length - 1]
  for (let i = 0; i < 240; i += 1) {
    const key = `${y}-${String(m).padStart(2, '0')}`
    out.push(key)
    if (key === last) break
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return out
}

export default function FinancePage({ onBack }) {
  const [prefs, setPrefs] = useState(loadPrefs)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [errors, setErrors] = useState([])
  const [showExpenses, setShowExpenses] = useState(false)
  const [showAllExpenses, setShowAllExpenses] = useState(false)
  // แถวที่กางอยู่ในการ์ดค่าใช้จ่าย (เดือน · ผู้รับเงิน · ใบ) — จำแค่ในหน้า ไม่ลง localStorage
  const [openMonths, setOpenMonths] = useState({})
  const [openVendors, setOpenVendors] = useState({})
  const [openDocs, setOpenDocs] = useState({})
  const [printError, setPrintError] = useState('')
  const [shareOpen, setShareOpen] = useState(false)   // แผงลิงก์ชั่วคราวให้ผู้จัดการ (14 ธ.ค. 2569)
  const toggleIn = (setter) => (key) => setter((o) => ({ ...o, [key]: !o[key] }))
  const toggleMonth = toggleIn(setOpenMonths)
  const toggleVendor = toggleIn(setOpenVendors)
  const toggleDoc = toggleIn(setOpenDocs)

  useEffect(() => { savePrefs(prefs) }, [prefs])

  useEffect(() => {
    let alive = true
    async function load() {
      setLoading(true)
      const problems = []
      const [customers, statuses, paymentRecords, additions, topups, finance] = await Promise.allSettled([
        getCustomers(),
        getContractStatuses(),
        getPaymentRecords(),
        getPaymentAdditions(),
        getAllTopups(),
        fetch('/api/finance', { credentials: 'same-origin' }).then(async (res) => {
          const body = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(body.error || `โหลดสำเนา FlowAccount ไม่สำเร็จ (${res.status})`)
          return body
        }),
      ])
      const pick = (r, label, fallback) => {
        if (r.status === 'fulfilled') return r.value
        problems.push(`${label}: ${r.reason?.message || r.reason}`)
        return fallback
      }
      const custs = pick(customers, 'รายชื่อสัญญา', [])
      const stat = pick(statuses, 'สถานะสัญญา', {})
      const recs = pick(paymentRecords, 'สลิปชำระ', {})
      const adds = pick(additions, 'รายการชำระเพิ่ม (ยอดดอกเบี้ยตามสลิปอาจขาดส่วนชำระเพิ่ม)', [])
      const tops = pick(topups, 'วงเงินเพิ่ม', [])
      const fin = pick(finance, 'สำเนา FlowAccount', { snapshot: null, reason: 'error' })
      let snapshot = fin?.snapshot || null
      if (snapshot) {
        const bad = validateSnapshot(snapshot)
        if (bad.length) { problems.push(`สำเนา FlowAccount รูปแบบไม่ถูกต้อง: ${bad.slice(0, 3).join(' · ')}`); snapshot = null }
      }
      // ไฟล์เงินเดือน (ยอดรวมรายเดือน นอก FlowAccount): รูปแบบผิดก็ตัดทิ้งพร้อมบอก ไม่ให้ตัวเลขผิดเข้าสรุป
      let payroll = fin?.payroll || null
      if (payroll) {
        const bad = validatePayroll(payroll)
        if (bad.length) { problems.push(`ไฟล์เงินเดือนรูปแบบไม่ถูกต้อง: ${bad.slice(0, 3).join(' · ')}`); payroll = null }
      }
      if (fin?.payrollReason === 'error') problems.push('อ่านไฟล์เงินเดือนไม่สำเร็จ ค่าใช้จ่ายในหน้านี้จึงยังไม่รวมค่าจ้างพนักงาน')
      if (!alive) return
      setErrors(problems)
      setData({ customers: custs, statuses: stat, paymentRecords: recs, paymentAdditions: adds, topups: tops, snapshot, snapshotReason: fin?.reason || '', snapshotFile: fin?.file || '', payroll, payrollFile: fin?.payrollFile || '' })
      setLoading(false)
    }
    load()
    return () => { alive = false }
  }, [])

  const summary = useMemo(() => (data ? buildFinanceSummary(data, prefs) : null), [data, prefs])

  // ปุ่ม พิมพ์ / PDF = หน้าสรุปสั้นสำหรับผู้จัดการ (เจ้าของขอ 12 ธ.ค. 2569: เข้าใจง่าย เฉพาะส่วนที่สำคัญ) เปิดในหน้าต่างใหม่แล้วสั่งพิมพ์เอง
  // ตัวเลขตามตัวเลือกที่ตั้งอยู่ในหน้านี้ตอนกด · หน้าเต็มตามที่เห็นยังพิมพ์ได้จากปุ่ม พิมพ์หน้าเต็ม
  const handlePrintSummary = () => {
    if (!summary) return
    setPrintError('')
    try { openManagerReport(summary) } catch (err) { setPrintError(err?.message || String(err)) }
  }
  const months = useMemo(() => (data ? monthOptions(data.snapshot, data.paymentRecords) : []), [data])
  const years = useMemo(() => {
    const set = new Set([...months.map((m) => Number(m.slice(0, 4))), new Date().getFullYear()])   // ปีนี้มีปุ่มเสมอ แม้ต้นปียังไม่มีข้อมูล
    return [...set].sort((a, b) => b - a)
  }, [months])

  const setPart = (key, on) => setPrefs((p) => {
    const next = { ...p, parts: { ...p.parts, [key]: on } }
    if (key !== 'company') return next
    // สลับส่วนเงินทุนบริษัท: ล้างติ๊กรายสัญญาของสัญญากลุ่มนี้ ไม่งั้นติ๊กที่ค้างจากก่อนหน้าทำให้สัญญายังขึ้นว่านับทั้งที่ยอดเป็นศูนย์
    const include = { ...p.include }
    for (const r of summary?.rows || []) if (r.interestReceipts) delete include[r.id]
    return { ...next, include }
  })
  const setInclude = (id, on, defaultIncluded) => setPrefs((p) => {
    const include = { ...p.include }
    if (on === defaultIncluded) delete include[id]
    else include[id] = on
    return { ...p, include }
  })
  const resetIncludes = () => setPrefs((p) => ({ ...p, include: {} }))

  // ส่วนต่างเอกสาร EXP กับงบ: บอกเงินเดือนที่โมดูลเงินเดือนลงเป็นสมุดรายวันแยกให้เห็น (16 ธ.ค. 2569) — ข้อความเดิมบอกแค่ทรัพย์สิน/ค่าเสื่อม
  const pnlNote = (p) => {
    const docsOfYear = (summary?.expenses || []).filter((e) => isoDay(e.date).startsWith(String(p.period)))
    return docsVsPnlNote({
      docCount: docsOfYear.length,
      docTotal: Math.round(docsOfYear.reduce((s, e) => s + (Number(e.total) || 0), 0) * 100) / 100,
      pnlTotal: p.totalExpenses,
      salaryInPnl: summary?.pnlSalaryByYear?.[String(p.period)] || 0,
    }, baht)
  }

  // วิธีหักค่าใช้จ่ายที่เลือก (docs = เอกสาร EXP · pnl = งบกำไรขาดทุน) — ยอดตามงบเป็น null เมื่องบในช่วงไม่ครบ ห้ามแสดงเป็น 0
  const pnlMode = summary?.expenseBasis === 'pnl'
  const expenseUsed = summary ? summary.totals.expenses : 0
  const net = summary ? summary.totals.net : 0
  // เงินเดือนที่ FlowAccount ลงไว้ซึ่งถูกหักออกจากงบ (หักตามงบ + ติ๊กค่าจ้าง) ยุบเข้าแถวเดือนของตารางตามงบรายเดือน — เจ้าของเลือก 15 ธ.ค. 2569 แทนแถว "หักเงินเดือนที่ FlowAccount ลงไว้ออก"
  // เดือนที่ถูกหักแต่ไม่มีงบรายเดือนในตาราง (ยุบไม่ได้) ยังต้องมีแถวหักออกต่างหาก ไม่งั้นผลบวกของตารางไม่เท่าแถวรวม
  const removedByMonth = new Map()
  if (summary && pnlMode && summary.payroll?.flowaccountSalaryRemoved > 0) {
    for (const r of summary.payroll.rows || []) if (r.removed > 0) removedByMonth.set(r.month, r.removed)
  }
  const foldedRemoval = (summary?.pnlMonthly || []).reduce((s, p) => s + (removedByMonth.get(p.period) || 0), 0)
  const unfoldedRemoval = summary ? Math.round(((summary.payroll?.flowaccountSalaryRemoved || 0) - foldedRemoval) * 100) / 100 : 0
  // ค่าเช่าอาคารสำนักงานที่ไม่นับ (ติ๊กในการ์ดค่าใช้จ่าย · 16 ธ.ค. 2569): ยุบเข้าแถวเดือนแบบเดียวกับเงินเดือนข้างบน · หักไม่ได้ (null) = ไม่ยุบ ตัวเลขรวมเป็น — อยู่แล้ว
  const rentOff = Boolean(summary?.excludeRent) && summary?.rent?.removed > 0
  const rentByMonth = new Map(rentOff ? (summary.rent.byMonth || []).map((r) => [r.month, r.amount]) : [])
  const foldedRent = (summary?.pnlMonthly || []).reduce((s, p) => s + (rentByMonth.get(p.period) || 0), 0)
  const unfoldedRent = rentOff ? Math.round((summary.rent.removed - foldedRent) * 100) / 100 : 0
  const basisInfo = EXPENSE_BASES.find((b) => b.key === (summary?.expenseBasis || 'docs')) || EXPENSE_BASES[0]
  const pnlEntriesLabel = (() => {
    const b = summary?.pnlBasis
    if (!b || !b.entries.length) return ''
    if (b.basis === 'annual') return `งบรายปี ${b.entries.map((p) => `ปี ${Number(p.period) + 543}`).join(', ')}`
    return `งบรายเดือน ${b.entries.length} เดือน (${thaiMonth(b.entries[0].period)} – ${thaiMonth(b.entries[b.entries.length - 1].period)})`
  })()

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: '20px 16px 60px' }}>
      <style>{`@media print { .fin-no-print { display: none !important } }`}</style>

      <div className="fin-no-print" style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <button onClick={onBack} style={btn(false)}>← กลับหน้าหลัก</button>
        <div style={{ flex: 1 }} />
        <button onClick={handlePrintSummary} disabled={!summary} style={{ ...btn(Boolean(summary)), opacity: summary ? 1 : 0.5 }} title="หน้าสรุปสั้นสำหรับผู้จัดการ: ตัวเลขหลัก สัญญาที่นับ ค่าใช้จ่ายรายเดือน · เปิดหน้าต่างใหม่แล้วพิมพ์หรือบันทึกเป็น PDF">🖨 พิมพ์ / PDF</button>
        <button onClick={() => window.print()} style={{ ...btn(false), fontWeight: 400 }} title="พิมพ์หน้านี้ทั้งหน้าตามที่เห็น (ตารางเต็ม รวมส่วนที่กางอยู่)">พิมพ์หน้าเต็ม</button>
        <button onClick={() => setShareOpen((v) => !v)} disabled={!summary} style={{ ...btn(shareOpen), opacity: summary ? 1 : 0.5 }} title="สร้างลิงก์ชั่วคราวที่ผู้จัดการเปิดดูหน้าสรุปได้โดยไม่ต้องล็อกอิน (ใส่รหัสเข้าใช้งาน · หมดอายุเอง · ยกเลิกได้)">🔗 ลิงก์ให้ผู้จัดการ</button>
      </div>
      {shareOpen && summary && <FinanceSharePanel summary={summary} onClose={() => setShareOpen(false)} />}
      {printError && (
        <div className="fin-no-print" style={{ marginBottom: 12 }}>
          <Notice tone="warn">{printError}</Notice>
        </div>
      )}

      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: BRAND.textPri, margin: 0 }}>สรุปรายได้สุทธิของบริษัท</h1>
        <div style={{ fontSize: 12, color: BRAND.textSec, marginTop: 4 }}>
          รายได้ตามใบเสร็จที่บริษัทออกใน FlowAccount (ค่าบริการนายหน้าและประสานงาน) และดอกเบี้ยของสัญญาที่ใช้เงินทุนของบริษัท · หักค่าใช้จ่ายบริษัทจาก FlowAccount ตามเอกสาร EXP หรือตามงบกำไรขาดทุน (เลือกในการ์ดค่าใช้จ่าย) · หักค่าจ้างพนักงานตามไฟล์รายงานจ่ายเงินเดือน (การ์ดค่าจ้างพนักงาน)
        </div>
      </div>

      {loading && <div style={{ ...card, color: BRAND.textSec, fontSize: 13 }}>กำลังโหลดสัญญา สลิป และสำเนา FlowAccount…</div>}

      {!loading && summary && (
        <>
          {errors.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <Notice tone="warn">โหลดบางส่วนไม่สำเร็จ ตัวเลขอาจไม่ครบ: {errors.join(' · ')}</Notice>
            </div>
          )}
          {!summary.hasSnapshot && (
            <div style={{ marginBottom: 12 }}>
              <Notice tone="warn">
                ยังไม่มีสำเนาข้อมูล FlowAccount ในระบบ {data.snapshotReason === 'bucket' || data.snapshotReason === 'empty' ? '(ยังไม่เคยซิงก์)' : ''} —
                ค่าบริการตามใบเสร็จและค่าใช้จ่ายจึงเป็นศูนย์ · บอก Claude ว่า "ซิงก์ FlowAccount" เพื่อดึงใบเสร็จและค่าใช้จ่ายล่าสุดเข้ามา (ไม่ต้องรัน SQL)
              </Notice>
            </div>
          )}

          {/* ช่วงเวลา */}
          <div className="fin-no-print" style={{ ...card, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12, padding: '12px 16px' }}>
            <span style={{ fontSize: 12, color: BRAND.textSec, fontWeight: 700 }}>ช่วงเวลา</span>
            {years.map((y) => (
              <button key={y} style={btn(prefs.preset === 'year' && Number(prefs.year) === y)} onClick={() => setPrefs((p) => ({ ...p, preset: 'year', year: y }))}>ปี {y + 543}</button>
            ))}
            <button style={btn(prefs.preset === 'all')} onClick={() => setPrefs((p) => ({ ...p, preset: 'all' }))}>ทุกปีรวมกัน</button>
            <button style={btn(prefs.preset === 'custom')} onClick={() => setPrefs((p) => ({ ...p, preset: 'custom', from: p.from || months[0] || '', to: p.to || months[months.length - 1] || '' }))}>กำหนดเอง</button>
            {prefs.preset === 'custom' && (
              <>
                <select style={selectStyle} value={prefs.from} onChange={(e) => setPrefs((p) => ({ ...p, from: e.target.value }))}>
                  <option value="">ตั้งแต่ต้น</option>
                  {months.map((m) => <option key={m} value={m}>{thaiMonth(m)}</option>)}
                </select>
                <span style={{ fontSize: 12, color: BRAND.textMut }}>ถึง</span>
                <select style={selectStyle} value={prefs.to} onChange={(e) => setPrefs((p) => ({ ...p, to: e.target.value }))}>
                  <option value="">ปัจจุบัน</option>
                  {months.map((m) => <option key={m} value={m}>{thaiMonth(m)}</option>)}
                </select>
              </>
            )}
            <div style={{ flex: 1 }} />
            <span style={{ fontSize: 11, color: BRAND.textMut }}>
              {summary.hasSnapshot ? `ข้อมูล FlowAccount ณ วันที่ ${thaiDate(summary.snapshotAt)}` : 'ยังไม่มีข้อมูล FlowAccount'}
            </span>
          </div>

          {/* ตัวเลขหลัก */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 12 }}>
            <Kpi label={`รายได้ที่นับ${summary.period ? ` · ${summary.period.label}` : ' · ทั้งหมด'}`} value={`฿${baht(summary.totals.income)}`} sub={`จากสัญญา ${summary.counts.included} ฉบับ · ใบเสร็จรับเงิน ${summary.counts.receipts} ฉบับ`} color={BRAND.gold} />
            <Kpi
              label={`ค่าใช้จ่ายบริษัท (${pnlMode ? 'งบกำไรขาดทุน' : 'เอกสาร EXP'}${summary.totals.payroll > 0 ? ' + ค่าจ้าง' : ''})`}
              value={expenseUsed === null ? '—' : `฿${baht(expenseUsed)}`}
              sub={expenseUsed === null
                ? summary.expenseReason
                : (summary.totals.payroll > 0
                  ? `FlowAccount ฿${baht(summary.totals.expenseFlowAccount)} · ค่าจ้างพนักงาน ฿${baht(summary.totals.payroll)} (${summary.counts.payrollMonths} เดือน)`
                  : pnlMode ? pnlEntriesLabel : `เอกสาร ${summary.counts.expenses} ฉบับ จาก FlowAccount`) + (rentOff ? ` · ไม่นับ${RENT_LABEL} ฿${baht(summary.rent.removed)}` : '')}
              color={BRAND.orange}
            />
            <Kpi
              label="รายได้สุทธิ"
              value={net === null ? '—' : signedBaht(net)}
              sub={net === null ? `คิดไม่ได้: ${summary.expenseReason || 'ค่าใช้จ่ายในช่วงนี้คิดไม่ได้'} (ดูการ์ดค่าใช้จ่าย)` : net < 0 ? 'ติดลบ: ค่าใช้จ่ายมากกว่ารายได้ที่นับ' : 'รายได้ที่นับ − ค่าใช้จ่าย'}
              color={net === null ? BRAND.textSec : net < 0 ? BRAND.pink : BRAND.teal}
            />
            <Kpi label="สัญญาที่ไม่นับ" value={`${summary.counts.contracts - summary.counts.included}`} sub={excludedReasonLine(summary.rows)} color={BRAND.textSec} />
          </div>

          {/* นิยามรายได้ */}
          <div style={{ ...card, marginBottom: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: BRAND.textPri, marginBottom: 6 }}>รายได้นับจากอะไร</div>
            <div style={{ fontSize: 11, color: BRAND.textMut, marginBottom: 10 }}>{describeFormula(summary)}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 10 }}>
              {INCOME_PARTS.map((part) => {
                const amount = summary.totals[part.key]
                const on = Boolean(summary.parts[part.key])
                return (
                  <label key={part.key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 10, border: `1px solid ${on ? BRAND.teal : BRAND.border}`, background: on ? withAlpha(BRAND.teal, '0F') : 'transparent', cursor: 'pointer' }}>
                    <input className="fin-no-print" type="checkbox" checked={on} onChange={(e) => setPart(part.key, e.target.checked)} style={{ marginTop: 3 }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: BRAND.textPri }}>{part.label}</span>
                        <span style={{ fontSize: 13, fontWeight: 800, color: on ? BRAND.teal : BRAND.textMut, whiteSpace: 'nowrap' }}>฿{baht(amount)}</span>
                      </div>
                      <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 3 }}>ที่มา: {part.source} · {part.note}</div>
                      {part.key === 'fee' && summary.totals.advanceEstimate > 0 && (
                        <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 3 }}>
                          ประกอบด้วยค่านายหน้า ฿{baht(summary.totals.fee - summary.totals.advanceEstimate)} และ Advance 2% ของวงเงิน ฿{baht(summary.totals.advanceEstimate)}
                        </div>
                      )}
                    </div>
                  </label>
                )
              })}
            </div>
            {/* เงินของนายทุน: แสดงให้ดู ไม่มีช่องติ๊ก (เจ้าของสั่ง 22 ธ.ค. 2569) */}
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${BRAND.borderLt}` }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textSec, marginBottom: 4 }}>เงินของนายทุน · แสดงให้ดูเท่านั้น ไม่นับเป็นรายได้บริษัท</div>
              {INVESTOR_PARTS.map((part) => (
                <div key={part.key} title={part.note} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, color: BRAND.textSec, padding: '3px 0' }}>
                  <span>{part.label}</span>
                  <span style={{ whiteSpace: 'nowrap' }}>฿{baht(summary.totals[part.key])}</span>
                </div>
              ))}
            </div>
            {summary.unmatchedReceipts.length > 0 && (
              <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, fontSize: 12, color: BRAND.textPri, cursor: 'pointer' }}>
                <input className="fin-no-print" type="checkbox" checked={summary.includeUnmatched} onChange={(e) => setPrefs((p) => ({ ...p, includeUnmatched: e.target.checked }))} />
                นับใบเสร็จรับเงินใน FlowAccount ที่ไม่ตรงกับสัญญาในระบบด้วย ({summary.unmatchedReceipts.length} ฉบับ · ฿{baht(summary.unmatchedReceipts.reduce((s, r) => s + r.total, 0))})
              </label>
            )}
          </div>

          {/* รายสัญญา */}
          <div style={{ ...card, padding: 0, overflow: 'hidden', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px 8px' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: BRAND.textPri }}>รายสัญญา</div>
              <div style={{ fontSize: 11, color: BRAND.textMut }}>ติ๊กช่องซ้ายสุดเพื่อเลือกว่าจะนับสัญญานั้นเป็นรายได้หรือไม่ · สัญญาที่ใช้เงินทุนของบริษัทนับเฉพาะดอกเบี้ย · ค่าเริ่มต้นไม่นับสัญญาที่ยกเลิกและรายการที่ซ่อนในระบบ</div>
              <div style={{ flex: 1 }} />
              {Object.keys(prefs.include).length > 0 && <button className="fin-no-print" style={btn(false)} onClick={resetIncludes}>คืนค่าเริ่มต้น</button>}
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>นับ</th>
                    <th style={thStyle}>สัญญา</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>วงเงิน</th>
                    <th style={thStyle}>สถานะ</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>ใบเสร็จรับเงิน (FlowAccount)</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>ดอกเบี้ย (เงินทุนบริษัท)</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>หักล่วงหน้า (ของนายทุน)</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>ดอกเบี้ยตามสลิป (ของนายทุน)</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>นับเป็นรายได้</th>
                    <th style={thStyle}>หมายเหตุ</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.rows.map((r) => (
                    <tr key={r.id} style={{ opacity: r.included ? 1 : 0.55 }}>
                      <td style={tdStyle}>
                        <input type="checkbox" checked={r.included} onChange={(e) => setInclude(r.id, e.target.checked, r.defaultIncluded)} title={r.included ? 'นับอยู่ · กดเพื่อไม่นับ' : 'ไม่นับ · กดเพื่อนับ'} />
                      </td>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700 }}>{r.name || r.label || r.id}</div>
                        <div style={{ fontSize: 11, color: BRAND.textMut }}>{[r.type, r.label && r.label !== r.name ? r.label : '', INCOME_TYPE_LABEL[r.incomeType] || r.incomeType].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td style={numStyle}>
                        {baht(r.principal)}
                        {r.principalWithTopups > r.principal && <div style={{ fontSize: 11, color: BRAND.textMut }}>+วงเงินเพิ่ม {baht(r.principalWithTopups - r.principal)}</div>}
                      </td>
                      <td style={tdStyle}>{r.statusLabel}</td>
                      <td style={numStyle}>
                        <div style={{ fontWeight: 700 }}>{r.interestReceipts ? '—' : baht(r.fee)}</div>
                        {r.feeDocs.map((d) => (
                          <div key={d.serial} style={{ fontSize: 11, color: BRAND.textMut }}>{d.serial} · {thaiDate(d.date)}{r.interestReceipts ? '' : ` · ${baht(d.total)}`}</div>
                        ))}
                        {/* สัญญาเงินทุนบริษัท (เจ้าของแจ้ง 17 ธ.ค. 2569): ใบเสร็จเป็นใบเสร็จค่าดอกเบี้ย ยอดอยู่ในช่องดอกเบี้ย (เงินทุนบริษัท) ช่องเดียว ไม่แสดงซ้ำ */}
                        {r.interestReceipts && r.feeDocs.length > 0 && <div style={{ fontSize: 11, color: BRAND.textSec }}>ใบเสร็จค่าดอกเบี้ย ไม่มีค่านายหน้า</div>}
                        {r.advanceEstimate > 0 && <div style={{ fontSize: 11, color: BRAND.textSec }}>ค่านายหน้า {baht(r.serviceEstimate)} + Advance 2% {baht(r.advanceEstimate)}</div>}
                      </td>
                      <td style={numStyle}>
                        {r.interestReceipts ? baht(r.companyInterest) : '—'}
                        {r.interestReceipts && r.upfront > 0 && <div style={{ fontSize: 11, color: BRAND.textMut }}>หักล่วงหน้า {baht(r.upfront)} + ตามสลิป {baht(r.interest)}</div>}
                      </td>
                      <td style={numStyle}>{r.interestReceipts ? '—' : baht(r.upfront)}</td>
                      <td style={numStyle}>{r.interestReceipts ? '—' : baht(r.interest)}</td>
                      <td style={{ ...numStyle, fontWeight: 800, color: r.included ? BRAND.gold : BRAND.textMut }}>{r.included ? baht(r.counted) : '—'}</td>
                      <td style={{ ...tdStyle, fontSize: 11, color: BRAND.textSec, maxWidth: 260 }}>{[r.excludeReason, r.note].filter(Boolean).join(' · ')}</td>
                    </tr>
                  ))}
                  {summary.unmatchedReceipts.map((r) => (
                    <tr key={r.serial} style={{ opacity: summary.includeUnmatched ? 1 : 0.55 }}>
                      <td style={tdStyle}>—</td>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 700 }}>{r.contact}</div>
                        <div style={{ fontSize: 11, color: BRAND.textMut }}>ใบเสร็จรับเงินใน FlowAccount ที่ไม่ตรงกับสัญญาในระบบ</div>
                      </td>
                      <td style={numStyle}>—</td>
                      <td style={tdStyle}>—</td>
                      <td style={numStyle}><div style={{ fontWeight: 700 }}>{baht(r.total)}</div><div style={{ fontSize: 11, color: BRAND.textMut }}>{r.serial} · {thaiDate(r.date)}</div></td>
                      <td style={numStyle}>—</td>
                      <td style={numStyle}>—</td>
                      <td style={numStyle}>—</td>
                      <td style={{ ...numStyle, fontWeight: 800, color: BRAND.gold }}>{summary.includeUnmatched && summary.parts.fee ? baht(r.total) : '—'}</td>
                      <td style={{ ...tdStyle, fontSize: 11, color: BRAND.textSec }}>{r.note || 'ตรวจว่าเป็นสัญญาไหน'}</td>
                    </tr>
                  ))}
                  {summary.rows.length === 0 && (
                    <tr><td colSpan={10} style={{ ...tdStyle, textAlign: 'center', color: BRAND.textMut }}>ไม่มีสัญญาในช่วงที่เลือก</td></tr>
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <td style={{ ...tdStyle, fontWeight: 800 }} colSpan={4}>รวมที่นับ (สัญญา {summary.counts.included} ฉบับ)</td>
                    <td style={{ ...numStyle, fontWeight: 800 }}>{baht(summary.totals.fee + summary.totals.unmatched)}</td>
                    <td style={{ ...numStyle, fontWeight: 800 }}>{baht(summary.totals.company)}</td>
                    <td style={{ ...numStyle, fontWeight: 800 }}>{baht(summary.totals.upfront)}</td>
                    <td style={{ ...numStyle, fontWeight: 800 }}>{baht(summary.totals.interest)}</td>
                    <td style={{ ...numStyle, fontWeight: 800, color: BRAND.gold }}>{baht(summary.totals.income)}</td>
                    <td style={tdStyle} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* ค่าใช้จ่าย */}
          <div style={{ ...card, marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: BRAND.textPri }}>ค่าใช้จ่ายบริษัท (FlowAccount)</div>
              <div className="fin-no-print" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, color: BRAND.textSec, fontWeight: 700 }}>วิธีหักค่าใช้จ่าย</span>
                {EXPENSE_BASES.map((b) => (
                  <button key={b.key} style={btn(summary.expenseBasis === b.key)} title={b.note} onClick={() => setPrefs((p) => ({ ...p, expenseBasis: b.key }))}>{b.label}</button>
                ))}
              </div>
              <div style={{ flex: 1 }} />
              <button className="fin-no-print" style={btn(showExpenses)} onClick={() => setShowExpenses((v) => !v)}>{showExpenses ? 'ซ่อนรายละเอียด' : 'ดูรายละเอียด'}</button>
            </div>
            <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 6 }}>
              วิธีหักค่าใช้จ่าย <b style={{ color: BRAND.textSec }}>{basisInfo.label}</b> · {basisInfo.note} · ในช่วงที่เลือก
            </div>
            {/* ค่าเช่าอาคารสำนักงาน (เจ้าของขอ 16 ธ.ค. 2569): ติ๊กแล้วไม่นับเป็นค่าใช้จ่ายของหน้านี้ ทั้งสองวิธีหัก · ไม่ติ๊กไม่พิมพ์ในหน้าเต็ม */}
            <label className={summary.excludeRent ? '' : 'fin-no-print'} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 10, padding: '8px 12px', borderRadius: 10, border: `1px solid ${summary.excludeRent ? BRAND.teal : BRAND.border}`, background: summary.excludeRent ? withAlpha(BRAND.teal, '0F') : 'transparent', cursor: 'pointer' }}>
              <input className="fin-no-print" type="checkbox" checked={summary.excludeRent} onChange={(e) => setPrefs((p) => ({ ...p, excludeRent: e.target.checked }))} style={{ marginTop: 3 }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: BRAND.textPri }}>ไม่นับ{RENT_LABEL}เป็นค่าใช้จ่าย</div>
                <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 2 }}>
                  {summary.rent.total === null ? 'บอกไม่ได้ว่าส่วนไหนเป็นค่าเช่า' : `ใบค่าเช่า ${summary.counts.rentDocs} ฉบับในช่วงนี้`} · {RENT_NOTE}
                </div>
              </div>
              <span style={{ fontSize: 13, fontWeight: 800, color: summary.excludeRent ? BRAND.teal : BRAND.textMut, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {summary.rent.total === null ? '—' : summary.excludeRent ? `−฿${baht(summary.rent.total)}` : `฿${baht(summary.rent.total)}`}
              </span>
            </label>
            {expenseUsed === null && (
              <div style={{ marginTop: 10 }}>
                <Notice tone="warn">
                  {pnlMode && summary.totals.expensePnl === null ? 'คิดค่าใช้จ่ายตามงบในช่วงนี้ไม่ได้' : `คิดค่าใช้จ่ายโดยไม่นับ${RENT_LABEL}ไม่ได้`} จึงไม่แสดงตัวเลข (ไม่ใช่ศูนย์): {summary.expenseReason}
                </Notice>
              </div>
            )}
            {!pnlMode && summary.counts.expenses > 0 && summary.counts.expensesWithItems === 0 && (
              <div className="fin-no-print" style={{ marginTop: 10 }}>
                <Notice tone="warn">ข้อมูล FlowAccount ชุดนี้ยังไม่มีรายการในเอกสาร (ซิงก์ก่อนที่ระบบเริ่มเก็บรายการ) — บอก Claude ว่า "ซิงก์ FlowAccount" แล้วกดที่เดือนจะเห็นว่าเอกสารแต่ละฉบับมีรายการอะไร</Notice>
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14, marginTop: 12 }}>
              {pnlMode ? (
                <>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textSec, marginBottom: 6 }}>ค่าใช้จ่ายตามงบ รายเดือน</div>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <tbody>
                        {summary.pnlMonthly.map((p) => {
                          const removed = removedByMonth.get(p.period) || 0
                          const rent = rentByMonth.get(p.period) || 0
                          const cuts = [removed > 0 ? `เงินเดือนที่ FlowAccount ลงไว้ ${baht(removed)}` : '', rent > 0 ? `${RENT_LABEL} ${baht(rent)}` : ''].filter(Boolean)
                          return (
                            <tr key={p.period}>
                              <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 12 }}>
                                {thaiMonth(p.period)}
                                {cuts.length > 0 && <div style={{ fontSize: 11, color: BRAND.textMut }}>งบ {baht(p.totalExpenses)} − {cuts.join(' − ')}</div>}
                              </td>
                              <td style={{ ...numStyle, padding: '5px 8px', fontSize: 12 }}>{baht(cuts.length ? Math.round((p.totalExpenses - removed - rent) * 100) / 100 : p.totalExpenses)}</td>
                            </tr>
                          )
                        })}
                        {summary.pnlMonthly.length === 0 && <tr><td style={{ ...tdStyle, color: BRAND.textMut, fontSize: 12 }}>สำเนาไม่มีงบรายเดือนในช่วงนี้</td></tr>}
                      </tbody>
                      <tfoot>
                        {unfoldedRemoval > 0 && (
                          <tr>
                            <td style={{ ...tdStyle, padding: '6px 8px', fontSize: 11, color: BRAND.textSec }}>หักเงินเดือนที่ FlowAccount ลงไว้ออก (เดือนที่ไม่มีงบรายเดือนในตาราง)</td>
                            <td style={{ ...numStyle, padding: '6px 8px', fontSize: 12, color: BRAND.textSec }}>−{baht(unfoldedRemoval)}</td>
                          </tr>
                        )}
                        {unfoldedRent > 0 && (
                          <tr>
                            <td style={{ ...tdStyle, padding: '6px 8px', fontSize: 11, color: BRAND.textSec }}>ไม่นับ{RENT_LABEL} (เดือนที่ไม่มีงบรายเดือนในตาราง)</td>
                            <td style={{ ...numStyle, padding: '6px 8px', fontSize: 12, color: BRAND.textSec }}>−{baht(unfoldedRent)}</td>
                          </tr>
                        )}
                        {/* ตารางนี้เป็นส่วนของ FlowAccount: ผลบวกรายเดือน (− เงินเดือนที่ลงไว้) = แถวนี้ · ค่าจ้างพนักงานแยกบรรทัดแล้วค่อยรวมเป็น "รวมที่หัก" (เจ้าของ 15 ธ.ค. 2569: แถวรวมเดิมโชว์ยอดรวมค่าจ้างใต้ตารางรายเดือน อ่านแล้วบวกไม่ลง) */}
                        <tr>
                          <td style={{ ...tdStyle, padding: '6px 8px', fontWeight: 800, fontSize: 12 }}>{summary.totals.payroll > 0 ? 'รวมค่าใช้จ่าย FlowAccount' : 'รวมที่หัก'}{(() => { const tags = [pnlEntriesLabel, summary.excludeRent ? `ไม่นับ${RENT_LABEL}` : ''].filter(Boolean); return tags.length ? ` (${tags.join(' · ')})` : '' })()}</td>
                          <td style={{ ...numStyle, padding: '6px 8px', fontWeight: 800, fontSize: 12, color: summary.totals.payroll > 0 ? BRAND.textPri : BRAND.orange }}>{summary.totals.expenseFlowAccount === null ? '—' : baht(summary.totals.expenseFlowAccount)}</td>
                        </tr>
                        {summary.totals.payroll > 0 && (
                          <>
                            <tr>
                              <td style={{ ...tdStyle, padding: '6px 8px', fontSize: 11, color: BRAND.textSec }}>+ ค่าจ้างพนักงานตามไฟล์เงินเดือน ({summary.counts.payrollMonths} เดือน)</td>
                              <td style={{ ...numStyle, padding: '6px 8px', fontSize: 12, color: BRAND.textSec }}>{baht(summary.totals.payroll)}</td>
                            </tr>
                            <tr>
                              <td style={{ ...tdStyle, padding: '6px 8px', fontWeight: 800, fontSize: 12 }}>รวมที่หัก (FlowAccount + ค่าจ้างพนักงาน)</td>
                              <td style={{ ...numStyle, padding: '6px 8px', fontWeight: 800, fontSize: 12, color: BRAND.orange }}>{expenseUsed === null ? '—' : baht(expenseUsed)}</td>
                            </tr>
                          </>
                        )}
                      </tfoot>
                    </table>
                  </div>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textSec, marginBottom: 6 }}>ตามงบ แยกกลุ่มบัญชี</div>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <tbody>
                        {summary.pnlBasis.groups.map((g) => (
                          <tr key={g.code}>
                            <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 12 }}>{g.name}</td>
                            <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 11, color: BRAND.textMut, whiteSpace: 'nowrap' }}>{g.code}</td>
                            <td style={{ ...numStyle, padding: '5px 8px', fontSize: 12 }}>{baht(g.value)}</td>
                          </tr>
                        ))}
                        {summary.pnlBasis.groups.length === 0 && <tr><td style={{ ...tdStyle, color: BRAND.textMut, fontSize: 12 }}>—</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textSec, marginBottom: 6 }}>
                      รายเดือน <span className="fin-no-print" style={{ fontWeight: 400, color: BRAND.textMut }}>· กดที่เดือนเพื่อดูว่าเอกสารแต่ละฉบับมีรายการอะไร</span>
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <tbody>
                        {summary.expensesByMonth.map((m) => (
                          <React.Fragment key={m.month}>
                            <tr {...toggleRowProps(Boolean(openMonths[m.month]), () => toggleMonth(m.month), 'กดเพื่อดูเอกสารและรายการในใบของเดือนนี้')}>
                              <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 12 }}>
                                {chevron(Boolean(openMonths[m.month]))}{thaiMonth(m.month)}
                                {rentOff && m.rent > 0 && <div style={{ fontSize: 11, color: BRAND.textMut }}>เอกสาร {baht(m.total)} − {RENT_LABEL} {baht(m.rent)}</div>}
                              </td>
                              <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 11, color: BRAND.textMut }}>{m.count} ฉบับ</td>
                              <td style={{ ...numStyle, padding: '5px 8px', fontSize: 12 }}>{baht(rentOff && m.rent > 0 ? Math.round((m.total - m.rent) * 100) / 100 : m.total)}</td>
                            </tr>
                          </React.Fragment>
                        ))}
                        {summary.expensesByMonth.length === 0 && <tr><td style={{ ...tdStyle, color: BRAND.textMut, fontSize: 12 }}>ไม่มีเอกสารค่าใช้จ่ายในช่วงนี้</td></tr>}
                      </tbody>
                      <tfoot>
                        {/* ไม่นับค่าเช่า: แถวรายเดือนหักค่าเช่าแล้ว แถวรวมจึงเป็นยอดหลังหัก (expenseFlowAccount) · ไม่ติ๊ก = เอกสาร EXP ทุกใบ */}
                        <tr>
                          <td style={{ ...tdStyle, padding: '6px 8px', fontWeight: 800, fontSize: 12 }} colSpan={2}>{summary.excludeRent ? `รวม (ไม่นับ${RENT_LABEL})` : 'รวม'}</td>
                          <td style={{ ...numStyle, padding: '6px 8px', fontWeight: 800, fontSize: 12, color: BRAND.orange }}>{summary.excludeRent ? (summary.totals.expenseFlowAccount === null ? '—' : baht(summary.totals.expenseFlowAccount)) : baht(summary.totals.expenseDocs)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textSec, marginBottom: 6 }}>
                      ผู้รับเงินที่จ่ายมากสุด <span className="fin-no-print" style={{ fontWeight: 400, color: BRAND.textMut }}>· กดที่ชื่อเพื่อดูเอกสารและรายการ</span>
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <tbody>
                        {summary.expensesByVendor.slice(0, showExpenses ? 50 : 8).map((v) => (
                          <React.Fragment key={v.vendor}>
                            <tr {...toggleRowProps(Boolean(openVendors[v.vendor]), () => toggleVendor(v.vendor), 'กดเพื่อดูเอกสารและรายการในใบของผู้รับเงินรายนี้')}>
                              <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 12 }}>
                                {chevron(Boolean(openVendors[v.vendor]))}{v.vendor}
                                {rentOff && v.rent > 0 && <div style={{ fontSize: 11, color: BRAND.textMut }}>เอกสาร {baht(v.total)} − {RENT_LABEL} {baht(v.rent)}</div>}
                              </td>
                              <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 11, color: BRAND.textMut, whiteSpace: 'nowrap' }}>{v.count} ฉบับ</td>
                              <td style={{ ...numStyle, padding: '5px 8px', fontSize: 12 }}>{baht(rentOff && v.rent > 0 ? Math.round((v.total - v.rent) * 100) / 100 : v.total)}</td>
                            </tr>
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {summary.pnl.length > 0 && (
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textSec, marginBottom: 6 }}>เทียบกับงบกำไรขาดทุนใน FlowAccount</div>
                  {summary.pnl.map((p) => (
                    <div key={p.period} style={{ fontSize: 12, color: BRAND.textPri, padding: '6px 0', borderBottom: `1px solid ${BRAND.borderLt}` }}>
                      <div style={{ fontWeight: 700 }}>ปี {Number(p.period) + 543}</div>
                      <div>รายได้ตามงบ {baht(p.totalRevenue)} · ค่าใช้จ่ายตามงบ {baht(p.totalExpenses)} · {Number(p.netProfit) < 0 ? `ขาดทุน ${baht(-p.netProfit)}` : `กำไร ${baht(p.netProfit)}`}</div>
                      {pnlNote(p) && <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 2 }}>{pnlNote(p)}</div>}
                    </div>
                  ))}
                  {!summary.parts.company && <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 6 }}>รายได้ตามงบรวมดอกเบี้ยของสัญญาเงินทุนบริษัทด้วย จึงสูงกว่ารายได้ที่นับในหน้านี้</div>}
                  {pnlMode && (
                    <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 4 }}>
                      เอกสาร EXP ในช่วงเดียวกันรวม ฿{baht(summary.totals.expenseDocs)} ({summary.counts.expenses} ฉบับ)
                      {/* เทียบกับงบก่อนหักเงินเดือนที่ FlowAccount ลงไว้และก่อนบวกค่าจ้างพนักงาน (pnlBasis.total) — เดิมเทียบกับยอดที่หักรวมค่าจ้าง เลขจึงต่างจากบรรทัดบนหลายแสน (เจ้าของเห็น 15 ธ.ค. 2569) */}
                      {summary.pnlBasis?.total !== null && summary.pnlBasis?.total !== undefined && ` · ต่างจากงบ ฿${baht(Math.abs(summary.totals.expenseDocs - summary.pnlBasis.total))}`}
                    </div>
                  )}
                </div>
              )}
            </div>
            {!pnlMode && (summary.expensesByMonth.some((m) => openMonths[m.month]) || summary.expensesByVendor.some((v) => openVendors[v.vendor])) && (
              <div style={{ marginTop: 14, display: 'grid', gap: 12 }}>
                {summary.expensesByMonth.filter((m) => openMonths[m.month]).map((m) => (
                  <ExpenseDocSheet key={`m-${m.month}`} title={`${thaiMonth(m.month)} · ${m.count} ฉบับ · ฿${baht(m.total)}`} docs={m.docs} rentExcluded={summary.excludeRent} onClose={() => toggleMonth(m.month)} />
                ))}
                {summary.expensesByVendor.filter((v) => openVendors[v.vendor]).map((v) => (
                  <ExpenseDocSheet key={`v-${v.vendor}`} title={`${v.vendor} · ${v.count} ฉบับ · ฿${baht(v.total)}`} docs={v.docs} rentExcluded={summary.excludeRent} onClose={() => toggleVendor(v.vendor)} />
                ))}
              </div>
            )}
            {showExpenses && (
              <div style={{ marginTop: 14, overflowX: 'auto' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textSec, marginBottom: 6 }}>
                  เอกสารค่าใช้จ่ายทุกฉบับในช่วงที่เลือก <span className="fin-no-print" style={{ fontWeight: 400, color: BRAND.textMut }}>· กดที่เอกสารเพื่อดูรายการ</span>
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr><th style={thStyle}>เลขที่</th><th style={thStyle}>วันที่</th><th style={thStyle}>ผู้รับเงิน</th><th style={thStyle}>รายการ</th><th style={{ ...thStyle, textAlign: 'right' }}>ยอด</th></tr>
                  </thead>
                  <tbody>
                    {(showAllExpenses ? summary.expenses : summary.expenses.slice(-40)).map((e) => (
                      <React.Fragment key={e.serial}>
                        <tr {...toggleRowProps(Boolean(openDocs[e.serial]), () => toggleDoc(e.serial), 'กดเพื่อดูรายการในเอกสาร')}>
                          <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 12, whiteSpace: 'nowrap' }}>{chevron(Boolean(openDocs[e.serial]))}{e.serial}</td>
                          <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 12, whiteSpace: 'nowrap' }}>{thaiDate(e.date)}</td>
                          <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 12 }}>{e.contact}</td>
                          <td style={{ ...tdStyle, padding: '5px 8px', fontSize: 11, color: BRAND.textMut, whiteSpace: 'nowrap' }}>{hasExpenseItems(e) ? `${e.items.length} รายการ` : '—'}</td>
                          <td style={{ ...numStyle, padding: '5px 8px', fontSize: 12 }}>{baht(e.total)}</td>
                        </tr>
                        {openDocs[e.serial] && (
                          <tr>
                            <td colSpan={5} style={{ padding: 0, borderBottom: `1px solid ${BRAND.borderLt}` }}><ExpenseDocDetail doc={e} /></td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
                {summary.expenses.length > 40 && !showAllExpenses && (
                  <button className="fin-no-print" style={{ ...btn(false), marginTop: 8 }} onClick={() => setShowAllExpenses(true)}>แสดงทั้งหมด {summary.expenses.length} ฉบับ</button>
                )}
              </div>
            )}
          </div>

          {/* ค่าจ้างพนักงาน — ไฟล์เงินเดือนของเจ้าของ (นอก FlowAccount · 14 ธ.ค. 2569) ยอดรวมรายเดือน ไม่มีข้อมูลรายคน · หักด้วยจ่ายสุทธิ ส่วนที่หักไว้นำส่งอยู่ใน FlowAccount แล้ว (เจ้าของ 15 ธ.ค. 2569) */}
          <div style={{ ...card, marginBottom: 12, borderColor: summary.includePayroll && summary.hasPayroll ? BRAND.orange : BRAND.border }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: summary.hasPayroll ? 'pointer' : 'default' }}>
                <input className="fin-no-print" type="checkbox" checked={summary.includePayroll} disabled={!summary.hasPayroll} onChange={(e) => setPrefs((p) => ({ ...p, includePayroll: e.target.checked }))} />
                <span style={{ fontSize: 13, fontWeight: 800, color: BRAND.textPri }}>{PAYROLL_LABEL}</span>
              </label>
              <div style={{ flex: 1 }} />
              {/* ยอดที่บวกเพิ่มจากไฟล์ · หักตามงบที่ทุกเดือนอยู่ในงบแล้วไม่บวกอะไร = ซ่อน (เจ้าของสั่ง 16 ธ.ค. 2569: ฿0 อ่านแล้วเหมือนค่าจ้างเป็นศูนย์) */}
              {!(summary.hasPayroll && summary.payroll.rows.length > 0 && summary.payroll.inPnlMonths.length === summary.payroll.rows.length) && (
                <span style={{ fontSize: 13, fontWeight: 800, color: summary.includePayroll && summary.hasPayroll ? BRAND.orange : BRAND.textMut, fontVariantNumeric: 'tabular-nums' }}>
                  {summary.hasPayroll ? `฿${baht(summary.payroll.total)}` : '—'}
                </span>
              )}
            </div>
            <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 6 }}>
              {PAYROLL_NOTE}{pnlMode ? (summary.payroll.inPnlMonths?.length ? ' · หักตามงบ: เดือนที่โมดูลเงินเดือนลงงบไว้แล้วใช้ยอดในงบ ไม่หักจากไฟล์ซ้ำ' : ' · หักตามงบ: ใช้ยอดจากไฟล์แทนเงินเดือนที่ FlowAccount ลงไว้') : ''}
              {summary.payroll.generatedAt ? ` · นำเข้า ${thaiDate(summary.payroll.generatedAt)}` : ''}
            </div>
            {!summary.hasPayroll && (
              <div style={{ marginTop: 10 }}>
                <Notice tone="warn">ยังไม่มีไฟล์เงินเดือนในระบบ ค่าใช้จ่ายจึงยังไม่รวมค่าจ้างพนักงาน — บอก Claude ว่า "นำเข้าไฟล์เงินเดือน" พร้อมโฟลเดอร์รายงานจ่ายเงินเดือน</Notice>
              </div>
            )}
            {summary.hasPayroll && !summary.includePayroll && (
              <div style={{ marginTop: 10 }}>
                <Notice tone="warn">ไม่ได้ติ๊กหักค่าจ้างพนักงาน ค่าใช้จ่ายและรายได้สุทธิในหน้านี้จึงยังไม่รวมค่าจ้าง</Notice>
              </div>
            )}
            {summary.payroll.warnings.length > 0 && (
              <div className="fin-no-print" style={{ marginTop: 10 }}>
                <Notice tone="warn">ไฟล์เงินเดือน: {summary.payroll.warnings.join(' · ')}</Notice>
              </div>
            )}
            {/* กล่อง "เงินเดือน N เดือน … ไม่หักจากไฟล์ซ้ำ" ถอดออก 16 ธ.ค. 2569 (เจ้าของ: ไม่ต้องแสดง) — ช่องที่หักของแต่ละแถวเขียน "ในงบ" อยู่แล้ว */}
            {summary.includePayroll && pnlMode && summary.payroll.pnlMissingMonths?.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <Notice tone="warn">งบรายเดือนในสำเนายังไม่มีเงินเดือนของ {summary.payroll.pnlMissingMonths.map(thaiMonth).join(', ')} จึงหักจ่ายสุทธิจากไฟล์แทน — บอก Claude ว่า "ซิงก์ FlowAccount"</Notice>
              </div>
            )}
            {summary.hasPayroll && (
              <div style={{ overflowX: 'auto', marginTop: 12 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={thStyle}>เดือน</th>
                      <th style={thStyle}>วันจ่าย</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>พนักงาน</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>รวมรายได้</th>
                      <th style={{ ...thStyle, textAlign: 'right' }} title="ประกันสังคมส่วนพนักงาน + ภ.ง.ด.1 + หักอื่น ที่หักจากเงินเดือน — ใบนำส่งอยู่ใน FlowAccount แล้ว ไม่นับที่นี่">หักไว้นำส่ง (อยู่ใน FlowAccount)</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>จ่ายสุทธิ</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>ยอดที่หัก</th>
                      <th style={thStyle}>หมายเหตุ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.payroll.rows.map((r) => (
                      <tr key={r.month} style={{ opacity: r.paidByToday ? 1 : 0.75 }}>
                        <td style={{ ...tdStyle, padding: '6px 10px', fontSize: 12 }}>{thaiMonth(r.month)}</td>
                        <td style={{ ...tdStyle, padding: '6px 10px', fontSize: 12 }}>{thaiDate(r.payDate)}</td>
                        <td style={{ ...numStyle, padding: '6px 10px', fontSize: 12 }}>{r.headcount}</td>
                        <td style={{ ...numStyle, padding: '6px 10px', fontSize: 12 }}>{baht(r.gross)}</td>
                        <td style={{ ...numStyle, padding: '6px 10px', fontSize: 12, color: BRAND.textMut }}>{baht(r.withheld)}</td>
                        <td style={{ ...numStyle, padding: '6px 10px', fontSize: 12 }}>{baht(r.net)}</td>
                        <td style={{ ...numStyle, padding: '6px 10px', fontSize: 12, fontWeight: 800, color: r.amount > 0 ? BRAND.orange : BRAND.textMut }}>{r.inPnl ? 'ในงบ' : baht(r.amount)}</td>
                        <td style={{ ...tdStyle, padding: '6px 10px', fontSize: 11, color: BRAND.textSec }}>{r.reason}</td>
                      </tr>
                    ))}
                    {summary.payroll.rows.length === 0 && <tr><td colSpan={8} style={{ ...tdStyle, color: BRAND.textMut, fontSize: 12 }}>ไม่มีเดือนเงินเดือนในช่วงที่เลือก</td></tr>}
                  </tbody>
                  <tfoot>
                    <tr>
                      {/* หักตามงบที่มีเดือนอยู่ในงบแล้ว: แถวรวมแสดงจ่ายสุทธิรวมทุกเดือน ไม่ใช่ 0 (เจ้าของสั่ง 16 ธ.ค. 2569) · ยอดที่บวกเพิ่มจริงยังเป็นตัวเลขบนหัวการ์ด */}
                      {(() => {
                        const pr = summary.payroll
                        const inPnlCount = pr.inPnlMonths.length
                        const ahead = pr.aheadMonths.length ? ` · นับล่วงหน้า ${pr.aheadMonths.length} เดือน` : ''
                        const label = !inPnlCount
                          ? `รวมค่าจ้างที่หัก (${pr.countedMonths} เดือน${ahead})`
                          : inPnlCount === pr.rows.length
                            ? `รวมค่าจ้าง ${pr.rows.length} เดือน (อยู่ในงบ FlowAccount แล้ว ไม่หักซ้ำ)`
                            : `รวมค่าจ้าง ${pr.rows.length} เดือน (อยู่ในงบ FlowAccount แล้ว ${inPnlCount} เดือน ไม่หักซ้ำ · หักจากไฟล์ ${pr.countedMonths} เดือน ฿${baht(pr.total)}${ahead})`
                        return (
                          <>
                            <td colSpan={6} style={{ ...tdStyle, padding: '8px 10px', fontWeight: 800, fontSize: 12 }}>{label}</td>
                            <td style={{ ...numStyle, padding: '8px 10px', fontWeight: 800, fontSize: 12, color: inPnlCount ? BRAND.textPri : BRAND.orange }}>{baht(inPnlCount ? pr.netTotal : pr.total)}</td>
                          </>
                        )
                      })()}
                      <td style={tdStyle} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* สรุปท้าย */}
          <div style={{ ...card, borderColor: net === null ? BRAND.gold : net < 0 ? BRAND.pink : BRAND.teal }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: BRAND.textPri }}>รายได้สุทธิ{summary.period ? ` ${summary.period.label}` : ' ทั้งหมด'}</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: net === null ? BRAND.textSec : net < 0 ? BRAND.pink : BRAND.teal, fontVariantNumeric: 'tabular-nums' }}>{net === null ? '—' : signedBaht(net)}</div>
              <div style={{ fontSize: 12, color: BRAND.textSec }}>
                = รายได้ที่นับ ฿{baht(summary.totals.income)} − ค่าใช้จ่าย{pnlMode ? 'ตามงบ' : ''} FlowAccount{summary.excludeRent ? ` (ไม่นับ${RENT_LABEL})` : ''} {summary.totals.expenseFlowAccount === null ? (summary.excludeRent && summary.totals.rent === null ? '(แยกค่าเช่าออกไม่ได้ในช่วงนี้)' : '(คิดตามงบไม่ได้ในช่วงนี้)') : `฿${baht(summary.totals.expenseFlowAccount)}`}
                {summary.totals.payroll > 0 ? ` − ค่าจ้างพนักงาน ฿${baht(summary.totals.payroll)}` : ''}
              </div>
            </div>
            <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 8, lineHeight: 1.7 }}>
              {describeFormula(summary)} · ใบเสร็จ เอกสารค่าใช้จ่าย และงบกำไรขาดทุนมาจากข้อมูล FlowAccount
              {summary.snapshotAt ? ` ณ วันที่ ${thaiDate(summary.snapshotAt)}` : ''} (ต้องการข้อมูลใหม่ บอก Claude ว่า "ซิงก์ FlowAccount") ·
              หักล่วงหน้าและดอกเบี้ยตามสลิปมาจากระบบนี้ · ตัวเลือกในหน้านี้จำไว้ในเครื่องนี้เท่านั้น ·
              ตรวจต้นทางได้ที่ <a href={FLOWACCOUNT_URL} target="_blank" rel="noreferrer" style={{ color: BRAND.teal }}>FlowAccount</a>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
