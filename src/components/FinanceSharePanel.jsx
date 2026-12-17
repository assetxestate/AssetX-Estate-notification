// แผง "ลิงก์ให้ผู้จัดการ" บนหน้า /finance (เจ้าของสั่ง 14 ธ.ค. 2569) — สร้างลิงก์ชั่วคราวที่เปิดได้โดยไม่ล็อกอิน
// ก้อนที่ส่งไปแช่แข็ง = buildManagerReport(summary) ชุดเดียวกับปุ่ม พิมพ์ / PDF ตามตัวเลือกที่ตั้งอยู่ตอนกด
// PIN แสดงครั้งเดียวตอนสร้าง (เซิร์ฟเวอร์เก็บแค่แฮช) · รายการลิงก์เดิมดูสถานะและยกเลิกได้ · ตรรกะล้วนอยู่ใน src/lib/financeShare.js
// ลิงก์เดิม (เจ้าของขอ 16 ธ.ค. 2569): "คัดลอกลิงก์" เฉพาะที่ยังใช้ได้ · "ดูเนื้อหา" ทุกสถานะ เปิดหน้าต่างใหม่ด้วยตัวเรนเดอร์เดียวกับหน้าของผู้จัดการ
//   ผ่าน action preview (ล็อกอินเท่านั้น ไม่ใช้ PIN ไม่นับครั้งที่ผิด) · PIN เดิมยังขอดูไม่ได้ เพราะเซิร์ฟเวอร์เก็บแค่แฮช
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { BRAND } from '../lib/config.js'
import { withAlpha } from '../lib/theme.js'
import { buildManagerReport, formatBaht, renderManagerReportHtml } from '../lib/financeReport.js'
import { MAX_PIN_ATTEMPTS, SHARE_DAY_OPTIONS, SHARE_DEFAULT_DAYS, STATUS_LABEL, cleanLabel, describeReportOptions, sameReportOptions, shareUrl } from '../lib/financeShare.js'
import { thaiDate } from '../lib/financeSummary.js'

const API = '/api/finance-share'

const btn = (active, tone = BRAND.teal) => ({
  padding: '6px 12px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
  background: active ? withAlpha(tone, '26') : BRAND.bgGlass,
  border: `1px solid ${active ? tone : BRAND.border}`,
  color: active ? tone : BRAND.textSec,
})
const field = { padding: '6px 10px', borderRadius: 8, fontSize: 12, background: BRAND.bgGlass, border: `1px solid ${BRAND.border}`, color: BRAND.textPri }
const mono = { fontFamily: 'ui-monospace, Consolas, monospace', fontVariantNumeric: 'tabular-nums' }

function stamp(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${thaiDate(day)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function callApi(payload) {
  const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', cache: 'no-store', body: JSON.stringify(payload) })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || `เซิร์ฟเวอร์ตอบ ${res.status}`)
  return body
}

export default function FinanceSharePanel({ summary, onClose }) {
  const [days, setDays] = useState(SHARE_DEFAULT_DAYS)
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState(null)
  const [copied, setCopied] = useState('')
  const [shares, setShares] = useState(null)
  const [listError, setListError] = useState('')

  const refresh = useCallback(async () => {
    setListError('')
    try {
      const res = await fetch(`${API}?list=1`, { credentials: 'same-origin', cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || `เซิร์ฟเวอร์ตอบ ${res.status}`)
      setShares(Array.isArray(body.shares) ? body.shares : [])
    } catch (err) {
      setShares([])
      setListError(err?.message || String(err))
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  // ก้อนที่จะถูกแช่แข็งถ้ากดสร้างตอนนี้ — แสดงตัวเลือกและตัวเลขหลักให้เห็นก่อนกด (15 ธ.ค. 2569: ลิงก์ที่สร้างตอนติ๊กต่างกันทำให้ตัวเลขไม่ตรงกับหน้า)
  const preview = useMemo(() => {
    if (!summary) return null
    try {
      const model = buildManagerReport(summary)
      return { options: describeReportOptions(model), totals: model.totals }
    } catch { return null }
  }, [summary])

  const create = async () => {
    if (!summary || busy) return
    setBusy(true)
    setError('')
    setCopied('')
    try {
      const model = buildManagerReport(summary)
      const body = await callApi({ action: 'create', model, days, label: cleanLabel(label || `สรุป ${model.periodLabel}`) })
      setCreated({ ...body, url: shareUrl(window.location.origin, body.token) })
      refresh()
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (token) => {
    if (!window.confirm('ยกเลิกลิงก์นี้? ผู้จัดการจะเปิดไม่ได้อีก (ยกเลิกแล้วคืนไม่ได้ สร้างใหม่ได้)')) return
    setError('')
    try {
      await callApi({ action: 'revoke', token })
      if (created?.token === token) setCreated((c) => (c ? { ...c, revoked: true } : c))
      refresh()
    } catch (err) {
      setError(err?.message || String(err))
    }
  }

  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); setCopied(what) } catch { setCopied('') ; setError('คัดลอกไม่ได้ กรุณาเลือกข้อความแล้วคัดลอกเอง') }
  }

  // ดูเนื้อหาในลิงก์เดิม — เปิดหน้าต่างทันทีตอนกด (ไม่งั้นเบราว์เซอร์บล็อก pop-up) แล้วค่อยเขียนรายงานลงไปเมื่อได้ข้อมูล
  const openPreview = async (s) => {
    setError('')
    const win = window.open('', '_blank')
    if (!win) { setError('เบราว์เซอร์บล็อกหน้าต่างใหม่ — อนุญาต pop-up ของเว็บนี้แล้วกดอีกครั้ง'); return }
    win.document.open()
    win.document.write('<!doctype html><html lang="th"><head><meta charset="utf-8"><title>กำลังโหลด…</title></head><body style="font-family:sans-serif;padding:24px;color:#333">กำลังโหลดเนื้อหาในลิงก์…</body></html>')
    win.document.close()
    try {
      const body = await callApi({ action: 'preview', token: s.token })
      const hint = `ตัวอย่างสำหรับเจ้าของ · เนื้อหาเดียวกับที่ผู้จัดการเห็นในลิงก์ …${s.token.slice(-6)} · สถานะ ${STATUS_LABEL[body.status] || body.status} · หมดอายุ ${stamp(body.expires_at)} · เปิดโดยไม่ใส่รหัสเข้าใช้งาน และไม่นับครั้งที่ใส่ผิด`
      win.document.open()
      win.document.write(renderManagerReportHtml(body.model, { autoPrint: false, hint }))
      win.document.close()
    } catch (err) {
      try { win.close() } catch { /* หน้าต่างถูกปิดไปแล้ว */ }
      setError(err?.message || String(err))
    }
  }

  const periodLabel = summary?.period?.label || 'ทั้งหมดตั้งแต่เริ่มบันทึก'

  return (
    <div className="fin-no-print" style={{ background: BRAND.bgCard, border: `1px solid ${BRAND.border}`, borderRadius: 14, padding: '16px 20px', marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
        <div style={{ fontSize: 14, fontWeight: 800 }}>🔗 ลิงก์ชั่วคราวให้ผู้จัดการดูหน้าสรุป (ไม่ต้องล็อกอิน)</div>
        <div style={{ flex: 1 }} />
        {onClose && <button type="button" style={btn(false)} onClick={onClose}>ปิด</button>}
      </div>
      <div style={{ fontSize: 12, color: BRAND.textSec, lineHeight: 1.6, marginBottom: 10 }}>
        ระบบแช่แข็งหน้าสรุปตามช่องติ๊กและตัวเลือกที่ตั้งอยู่ในหน้านี้ตอนกดสร้าง (ชุดเดียวกับปุ่ม 🖨 พิมพ์ / PDF) ผู้จัดการเปิดลิงก์แล้วใส่รหัสเข้าใช้งาน 6 หลัก ·
        ลิงก์หมดอายุเอง ยกเลิกก่อนได้ · ใส่รหัสเข้าใช้งานผิดครบ {MAX_PIN_ATTEMPTS} ครั้งลิงก์ล็อก · ตัวเลขในลิงก์ไม่เปลี่ยนตามหน้านี้ เปลี่ยนช่องติ๊กหรือซิงก์ใหม่แล้วต้องสร้างลิงก์ใหม่
      </div>
      {preview && (
        <div data-testid="share-preview" style={{ background: withAlpha(BRAND.orange, '14'), border: `1px solid ${withAlpha(BRAND.orange, '66')}`, borderRadius: 10, padding: '10px 14px', marginBottom: 12, fontSize: 12, lineHeight: 1.7 }}>
          <div style={{ fontWeight: 800, color: BRAND.textPri }}>ลิงก์ที่จะสร้างตอนนี้จะมี</div>
          <div>{preview.options.text}</div>
          <div style={{ ...mono, color: BRAND.textSec }}>
            รายได้ที่นับ ฿{formatBaht(preview.totals.income)} · ค่าใช้จ่าย {preview.totals.expenses === null ? '—' : `฿${formatBaht(preview.totals.expenses)}`} · รายได้สุทธิ {preview.totals.net === null ? '—' : `${preview.totals.net < 0 ? '−' : ''}฿${formatBaht(Math.abs(preview.totals.net))}`}
          </div>
          <div style={{ color: BRAND.textMut }}>ไม่ตรงกับที่ต้องการให้ผู้จัดการเห็น = ปิดแผงนี้ ไปเปลี่ยนช่องติ๊ก/วิธีหักค่าใช้จ่าย/ช่วงเวลาในหน้าก่อน แล้วค่อยกดสร้าง</div>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <label style={{ fontSize: 12, color: BRAND.textSec }}>ใช้ได้
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ ...field, marginLeft: 6 }}>
            {SHARE_DAY_OPTIONS.map((d) => <option key={d} value={d}>{d} วัน</option>)}
          </select>
        </label>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={`ป้ายกำกับ (เห็นเฉพาะคุณ) เช่น สรุป ${periodLabel}`} style={{ ...field, flex: 1, minWidth: 220 }} maxLength={60} />
        <button type="button" onClick={create} disabled={!summary || busy} style={{ ...btn(Boolean(summary) && !busy), opacity: summary && !busy ? 1 : 0.6 }}>{busy ? 'กำลังสร้าง...' : 'สร้างลิงก์'}</button>
      </div>
      {error && <div role="alert" style={{ fontSize: 12, color: BRAND.pink, marginBottom: 10 }}>{error}</div>}

      {created && (
        <div style={{ background: withAlpha(BRAND.teal, '14'), border: `1px solid ${withAlpha(BRAND.teal, '66')}`, borderRadius: 10, padding: '12px 14px', marginBottom: 12, fontSize: 13, lineHeight: 1.7 }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>{created.revoked ? 'ลิงก์นี้ถูกยกเลิกแล้ว' : 'สร้างลิงก์แล้ว · ใช้ได้ถึง ' + stamp(created.expires_at)}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ color: BRAND.textSec, minWidth: 40 }}>ลิงก์</span>
            <code style={{ ...mono, fontSize: 12, wordBreak: 'break-all', flex: 1 }}>{created.url}</code>
            <button type="button" style={btn(copied === 'url')} onClick={() => copy(created.url, 'url')}>{copied === 'url' ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}</button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            <span style={{ color: BRAND.textSec, minWidth: 40 }}>รหัสเข้าใช้งาน</span>
            <code style={{ ...mono, fontSize: 20, fontWeight: 800, letterSpacing: '0.2em' }}>{created.pin}</code>
            <button type="button" style={btn(copied === 'pin')} onClick={() => copy(created.pin, 'pin')}>{copied === 'pin' ? 'คัดลอกแล้ว' : 'คัดลอกรหัสเข้าใช้งาน'}</button>
          </div>
          <div style={{ fontSize: 12, color: BRAND.textSec, marginTop: 6 }}>
            ส่งลิงก์กับรหัสเข้าใช้งานคนละช่องทาง (เช่น ลิงก์ทาง LINE · รหัสบอกทางโทรศัพท์) · รหัสเข้าใช้งานแสดงครั้งเดียว ระบบไม่เก็บไว้ ลืมแล้วสร้างลิงก์ใหม่ · ในหน้ามีชื่อลูกค้าและยอดเงิน ส่งเฉพาะคนที่ควรเห็น
          </div>
        </div>
      )}

      <div style={{ fontSize: 12, fontWeight: 700, color: BRAND.textSec, marginBottom: 2 }}>ลิงก์ที่เคยสร้าง</div>
      <div style={{ fontSize: 11, color: BRAND.textMut, marginBottom: 6 }}>ดูเนื้อหา = เห็นแบบเดียวกับผู้จัดการ ไม่ต้องใส่รหัสเข้าใช้งาน · คัดลอกลิงก์เดิมไปส่งซ้ำได้ แต่รหัสเข้าใช้งานดูย้อนหลังไม่ได้ ลืมรหัสให้สร้างลิงก์ใหม่</div>
      {listError && <div style={{ fontSize: 12, color: BRAND.pink }}>{listError}</div>}
      {shares === null && !listError && <div style={{ fontSize: 12, color: BRAND.textMut }}>กำลังโหลด...</div>}
      {Array.isArray(shares) && shares.length === 0 && !listError && <div style={{ fontSize: 12, color: BRAND.textMut }}>ยังไม่มี</div>}
      {Array.isArray(shares) && shares.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ color: BRAND.textSec, textAlign: 'left' }}>
              <th style={{ padding: '4px 6px', fontWeight: 700 }}>ป้ายกำกับ</th>
              <th style={{ padding: '4px 6px', fontWeight: 700 }}>ตัวเลือกที่แช่แข็งในลิงก์</th>
              <th style={{ padding: '4px 6px', fontWeight: 700 }}>สร้างเมื่อ</th>
              <th style={{ padding: '4px 6px', fontWeight: 700 }}>หมดอายุ</th>
              <th style={{ padding: '4px 6px', fontWeight: 700 }}>สถานะ</th>
              <th style={{ padding: '4px 6px' }} />
            </tr>
          </thead>
          <tbody>
            {shares.map((s) => (
              <tr key={s.token} style={{ borderTop: `1px solid ${BRAND.border}`, opacity: s.status === 'active' ? 1 : 0.6 }}>
                <td style={{ padding: '6px' }}>{s.label || '—'}<div style={{ ...mono, fontSize: 10, color: BRAND.textMut }}>…{s.token.slice(-6)}</div></td>
                <td style={{ padding: '6px', lineHeight: 1.5 }}>
                  {s.options || s.period || '—'}
                  {typeof s.net === 'number' && <div style={{ ...mono, color: BRAND.textSec }}>รายได้สุทธิ {s.net < 0 ? '−' : ''}฿{formatBaht(Math.abs(s.net))}</div>}
                  {s.status === 'active' && preview && s.options && !sameReportOptions(s.options, preview.options.text) && (
                    <div style={{ color: BRAND.pink, fontWeight: 700 }}>ต่างจากตัวเลือกในหน้านี้ตอนนี้ — ผู้จัดการเห็นชุดในลิงก์ ไม่ใช่ชุดในหน้า</div>
                  )}
                </td>
                <td style={{ padding: '6px', whiteSpace: 'nowrap' }}>{stamp(s.created_at)}</td>
                <td style={{ padding: '6px', whiteSpace: 'nowrap' }}>{stamp(s.expires_at)}</td>
                <td style={{ padding: '6px', color: s.status === 'active' ? BRAND.teal : BRAND.textSec }}>{STATUS_LABEL[s.status] || s.status}{s.status === 'active' && s.attemptsLeft < MAX_PIN_ATTEMPTS ? ` · ใส่รหัสเข้าใช้งานผิดแล้ว ${MAX_PIN_ATTEMPTS - s.attemptsLeft} ครั้ง` : ''}</td>
                <td style={{ padding: '6px' }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button type="button" style={btn(false)} onClick={() => openPreview(s)} title="เปิดหน้าต่างใหม่ ดูสิ่งที่ผู้จัดการเห็นในลิงก์นี้ (ไม่ต้องใส่รหัสเข้าใช้งาน ไม่นับครั้งที่ใส่ผิด)">ดูเนื้อหา</button>
                    {s.status === 'active' && (
                      <button type="button" style={btn(copied === `row:${s.token}`)} onClick={() => copy(shareUrl(window.location.origin, s.token), `row:${s.token}`)} title="คัดลอกลิงก์เดิมไปส่งซ้ำ · รหัสเข้าใช้งานยังเป็นตัวเดิม ระบบไม่มีรหัสให้ดูย้อนหลัง">{copied === `row:${s.token}` ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}</button>
                    )}
                    {s.status === 'active' && <button type="button" style={btn(false, BRAND.pink)} onClick={() => revoke(s.token)}>ยกเลิก</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
