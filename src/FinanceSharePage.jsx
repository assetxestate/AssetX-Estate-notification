// หน้าสาธารณะสำหรับผู้จัดการ: /finance/share/<รหัส> — เปิดได้โดยไม่ล็อกอิน (main.jsx ข้ามด่านล็อกอินให้เส้นทางนี้โดยตั้งใจ)
// ใส่ PIN 6 หลัก → ได้ก้อนรายงานที่เจ้าของแช่แข็งไว้ → แสดงด้วยตัวเรนเดอร์เดียวกับปุ่ม พิมพ์ / PDF (renderManagerReportHtml) ใน iframe
// หน้านี้ไม่อ่านฐานข้อมูล ไม่คำนวณอะไรใหม่ ตัวเลขเป็นของเวลาที่เจ้าของสร้างลิงก์ (บอกไว้บนหน้า)
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BRAND } from './lib/config.js'
import { withAlpha } from './lib/theme.js'
import { PIN_LENGTH, STATUS_LABEL, openFailureMessage, parseShareToken } from './lib/financeShare.js'
import { COMPANY_NAME, REPORT_TITLE, renderManagerReportHtml } from './lib/financeReport.js'
import { thaiDate } from './lib/financeSummary.js'

const API = '/api/finance-share'

function expiryText(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${thaiDate(day)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} น.`
}

const pageStyle = { minHeight: '100vh', background: BRAND.bg, color: BRAND.textPri, fontFamily: 'inherit' }
const cardStyle = { background: BRAND.bgCard, border: `1px solid ${BRAND.border}`, borderRadius: 14, padding: '26px 28px', maxWidth: 440, width: '100%', boxShadow: '0 10px 30px rgba(0,0,0,0.08)' }
const inputStyle = { width: '100%', padding: '12px 14px', borderRadius: 10, border: `1px solid ${BRAND.border}`, background: BRAND.bgGlass, color: BRAND.textPri, fontSize: 24, letterSpacing: '0.35em', textAlign: 'center', fontVariantNumeric: 'tabular-nums', boxSizing: 'border-box' }
const buttonStyle = (enabled) => ({ width: '100%', marginTop: 12, padding: '11px 14px', borderRadius: 10, border: `1px solid ${BRAND.teal}`, background: enabled ? withAlpha(BRAND.teal, '26') : BRAND.bgGlass, color: enabled ? BRAND.teal : BRAND.textMut, fontSize: 14, fontWeight: 700, cursor: enabled ? 'pointer' : 'not-allowed' })

export default function FinanceSharePage() {
  const token = useMemo(() => parseShareToken(window.location.pathname), [])
  const [status, setStatus] = useState(token ? 'checking' : 'missing')
  const [expiresAt, setExpiresAt] = useState('')
  const [attempts, setAttempts] = useState(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [report, setReport] = useState(null)
  const frameRef = useRef(null)

  useEffect(() => {
    if (!token) return
    let alive = true
    fetch(`${API}?token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}))
        if (!alive) return
        setStatus(body.status || 'missing')
        setExpiresAt(body.expires_at || '')
        if (typeof body.attemptsLeft === 'number') setAttempts(body.attemptsLeft)
      })
      .catch(() => { if (alive) { setStatus('active'); setError('ตรวจสถานะลิงก์ไม่สำเร็จ ใส่รหัสเข้าใช้งานได้ตามปกติ') } })
    return () => { alive = false }
  }, [token])

  const submit = async (e) => {
    e.preventDefault()
    if (busy || pin.length !== PIN_LENGTH) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ action: 'open', token, pin }) })
      const body = await res.json().catch(() => ({}))
      if (res.ok && body.model) {
        setReport({ model: body.model, expiresAt: body.expires_at || '', createdAt: body.created_at || '' })
        return
      }
      const st = body.status || 'error'
      if (st === 'wrong-pin') {
        setAttempts(body.attemptsLeft ?? null)
        setError(openFailureMessage('wrong-pin', body.attemptsLeft ?? 0))
      } else {
        setStatus(st === 'error' ? status : st)
        setError(openFailureMessage(st))
      }
      setPin('')
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่')
    } finally {
      setBusy(false)
    }
  }

  const printReport = () => {
    try { frameRef.current?.contentWindow?.focus(); frameRef.current?.contentWindow?.print() } catch { /* เบราว์เซอร์ไม่ให้พิมพ์จาก iframe — ใช้ปุ่มในรายงานแทน */ }
  }

  if (report) {
    const html = renderManagerReportHtml(report.model, { autoPrint: false, hint: `ลิงก์ชั่วคราวจาก AssetX · ตัวเลข ณ เวลาที่จัดทำ ${report.model.generatedAt} · ลิงก์หมดอายุ ${expiryText(report.expiresAt)}` })
    return (
      <div style={{ ...pageStyle, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderBottom: `1px solid ${BRAND.border}`, background: BRAND.bgCard, flexWrap: 'wrap' }}>
          <div style={{ fontWeight: 800, fontSize: 14 }}>{report.model.companyName} · {report.model.title}</div>
          <div style={{ fontSize: 12, color: BRAND.textSec }}>ช่วงเวลา {report.model.periodLabel} · จัดทำ {report.model.generatedAt} · ลิงก์หมดอายุ {expiryText(report.expiresAt)}</div>
          <div style={{ flex: 1 }} />
          <button type="button" onClick={printReport} style={{ ...buttonStyle(true), width: 'auto', marginTop: 0, padding: '7px 14px', fontSize: 12 }}>🖨 พิมพ์ / บันทึกเป็น PDF</button>
        </div>
        <iframe ref={frameRef} title={REPORT_TITLE} srcDoc={html} style={{ flex: 1, width: '100%', minHeight: 'calc(100vh - 56px)', border: 0, background: '#fff' }} />
      </div>
    )
  }

  const blocked = status !== 'active' && status !== 'checking'
  const canSubmit = status === 'active' && pin.length === PIN_LENGTH && !busy
  return (
    <main style={{ ...pageStyle, display: 'grid', placeItems: 'center', padding: 20 }}>
      <div style={cardStyle}>
        <div style={{ fontSize: 12, color: BRAND.textSec }}>{COMPANY_NAME}</div>
        <h1 style={{ fontSize: 20, margin: '4px 0 18px' }}>{REPORT_TITLE}</h1>

        {status === 'checking' && <div style={{ fontSize: 13, color: BRAND.textSec }}>กำลังตรวจลิงก์...</div>}

        {blocked && (
          <div role="alert" style={{ background: withAlpha(BRAND.gold, '14'), border: `1px solid ${withAlpha(BRAND.gold, '66')}`, borderRadius: 10, padding: '12px 14px', fontSize: 13, lineHeight: 1.6 }}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>{STATUS_LABEL[status] || STATUS_LABEL.missing}</div>
            {openFailureMessage(status)}
          </div>
        )}

        {status === 'active' && (
          <form onSubmit={submit}>
            <label htmlFor="share-pin" style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 8 }}>ใส่รหัสเข้าใช้งาน {PIN_LENGTH} หลักที่ได้รับจากผู้ส่ง</label>
            <input
              id="share-pin"
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={PIN_LENGTH}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
              style={inputStyle}
              autoFocus
              aria-describedby="share-pin-help"
            />
            <div id="share-pin-help" style={{ fontSize: 12, color: BRAND.textMut, marginTop: 8, lineHeight: 1.6 }}>
              {expiresAt ? `ลิงก์ใช้ได้ถึง ${expiryText(expiresAt)}` : ''}
              {typeof attempts === 'number' && attempts < 5 ? ` · เหลือลองได้อีก ${attempts} ครั้ง` : ''}
            </div>
            {error && <div role="alert" style={{ marginTop: 10, fontSize: 13, color: BRAND.pink, lineHeight: 1.5 }}>{error}</div>}
            <button type="submit" disabled={!canSubmit} style={buttonStyle(canSubmit)}>{busy ? 'กำลังเปิด...' : 'เปิดหน้าสรุป'}</button>
          </form>
        )}

        <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 18, lineHeight: 1.6 }}>
          {/* ผู้เปิดคือกรรมการบริษัท — ถ้อยคำสุภาพ ไม่สั่ง (เจ้าของสั่ง 17 ธ.ค. 2569) */}
          สรุปฉบับนี้จัดทำ ณ เวลาที่สร้างลิงก์ ตัวเลขจึงไม่เปลี่ยนตามข้อมูลที่บันทึกภายหลัง · เอกสารนี้เป็นข้อมูลภายในของบริษัท ขอความกรุณาไม่ส่งต่อแก่บุคคลภายนอก
        </div>
      </div>
    </main>
  )
}
