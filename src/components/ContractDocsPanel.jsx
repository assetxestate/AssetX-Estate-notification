// เอกสารของสัญญา บนการ์ดลูกค้า (เจ้าของขอ 10 ธ.ค. 2569: "ตอนนี้ระบบเราไม่มีที่เก็บเอกสาร" — เอกสารสแกนอยู่บน Google Drive และเครื่องเจ้าของ)
// ไฟล์อยู่ใน bucket ปิด contract-files · สารบัญในตาราง customer_documents · API หลังล็อกอิน /api/contract-files (server/contract-files.js)
// ตรรกะล้วน (หมวด เดาหมวด ตรวจไฟล์ เรียง) อยู่ใน src/lib/contractFiles.js
// อัปโหลด: ไฟล์สแกนมักเกิน 4.5 MB จึงส่งตรงจากเบราว์เซอร์เข้าที่เก็บด้วยลิงก์เซ็นชื่อ แล้วให้เซิร์ฟเวอร์อ่านกลับมาเทียบขนาดก่อนลงสารบัญ (commit)
// เปิดไฟล์ด้วยลิงก์ชั่วคราว 5 นาที ไม่มีลิงก์ถาวร
// ปุ่ม "ลบออก" (เจ้าของขอ 15 ธ.ค. 2569 เพราะอัปโหลดไว้เกินที่จำเป็น) = ซ่อนพร้อมเหตุผล (hidden_at) ไฟล์และแถวยังอยู่ เรียกคืนได้จาก "แสดงที่ลบออกแล้ว"
// ลบไฟล์ถาวร (เจ้าของสั่ง 15 ธ.ค. 2569 ช่วงค่ำ: เอกสารส่วนบุคคลที่อัปโหลดเกินไม่ควรค้างในระบบเผื่อถูกเจาะ): ติ๊ก "ลบไฟล์ออกจากที่เก็บด้วย" ในกล่องลบออก
// หรือปุ่ม "ลบไฟล์ถาวร" ในรายการที่ลบออกแล้ว → ยืนยันชั้นสอง (window.confirm) → action purge ลบไฟล์จาก bucket จริง กู้คืนไม่ได้
// แถวสารบัญไม่ถูกลบ (purged_at + เหตุผล) แสดงเป็นประวัติในรายการที่ลบออกแล้ว ไม่มีปุ่มเปิด/เรียกคืน · ต้องรัน supabase_customer_documents_purge.sql ก่อน ไม่งั้นระบบไม่ลบไฟล์
// แผงย่อไว้เป็นค่าเริ่มต้น หัวแผงแสดงจำนวนไฟล์ เช็กลิสต์ และป้าย "อาจซ้ำ" (ชนิดและขนาดไฟล์เท่ากัน = คำใบ้ ระบบไม่เอาออกเอง) กดหัวแผงเพื่อกาง
// ตารางยังไม่ถูกสร้าง (ยังไม่รัน supabase_customer_documents.sql) = แผงบอกชื่อไฟล์ SQL และปิดการอัปโหลด
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BRAND } from '../lib/config.js'
import { withAlpha } from '../lib/theme.js'
import { supabase } from '../lib/supabase.js'
import { errorMessage, friendlyApiError } from '../lib/marketingErrors.js'
import BeDateInput from './BeDateInput.jsx'
import { DOC_CATEGORIES, categoryLabel, checkDocumentFile, cleanTitle, findDuplicateDocs, formatBytes, groupDocuments, guessCategory, missingCategories, thaiDate } from '../lib/contractFiles.js'

const API = '/api/contract-files'
const ACCEPT = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png'
const FALLBACK = 'ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง'
// ข้อความนี้ตั้งใจบอกชื่อไฟล์ SQL ให้เจ้าของ (ตัวกรองข้อความจากเซิร์ฟเวอร์ตัดชื่อไฟล์ .sql ทิ้ง จึงเขียนไว้ที่หน้าจอเอง)
const MISSING_TABLE_MESSAGE = 'ยังไม่ได้ติดตั้งที่เก็บเอกสารของสัญญา — รันไฟล์ supabase_customer_documents.sql ใน Supabase → SQL Editor ครั้งเดียว แล้วกดโหลดใหม่ (ส่วนอื่นของการ์ดใช้ได้ตามปกติ)'
const MISSING_PURGE_MESSAGE = 'ยังไม่ได้เพิ่มช่องบันทึกการลบไฟล์ถาวร — รันไฟล์ supabase_customer_documents_purge.sql ใน Supabase → SQL Editor ครั้งเดียว แล้วลองใหม่ (ไฟล์ยังไม่ถูกลบ)'

async function api(url, body) {
  const response = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(friendlyApiError(response.status, data, FALLBACK)), { status: response.status, missingTable: data?.missingTable === true, missingColumn: data?.missingColumn === true })
  return data
}

// ชนิดไฟล์จากนามสกุล เมื่อเบราว์เซอร์ไม่บอก type (เกิดกับไฟล์จากบางแอป)
const typeOf = (file) => file.type || ({ pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }[String(file.name).split('.').pop().toLowerCase()] || '')

const input = { background: 'var(--ax-bg-card)', border: `1px solid ${BRAND.border}`, borderRadius: 7, color: BRAND.textPri, fontSize: 12, padding: '6px 10px', outline: 'none', minWidth: 0 }
const button = (kind = 'ghost') => ({
  padding: '5px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
  background: kind === 'solid' ? BRAND.teal : 'transparent',
  border: `1px solid ${kind === 'danger' ? withAlpha(BRAND.orange, '99') : BRAND.teal}`,
  color: kind === 'solid' ? 'var(--ax-c-062723)' : kind === 'danger' ? BRAND.orange : BRAND.teal,
})
const chip = (color) => ({ fontSize: 10, color, background: withAlpha(color, '22'), padding: '2px 8px', borderRadius: 20, whiteSpace: 'nowrap' })
const label = { fontSize: 10, color: BRAND.textSec }

export function ContractDocsPanel({ customer }) {
  const customerId = customer?.id
  const contractType = customer?.type || ''
  const fileInput = useRef(null)
  const [expanded, setExpanded] = useState(false) // ย่อไว้ก่อน (เจ้าของขอ 15 ธ.ค. 2569) · รายการโหลดตั้งแต่แรกเพื่อให้หัวแผงบอกจำนวนไฟล์และเช็กลิสต์ได้
  const [docs, setDocs] = useState(null) // null = ยังไม่โหลด
  const [hiddenDocs, setHiddenDocs] = useState(null)
  const [showHidden, setShowHidden] = useState(false)
  const [state, setState] = useState({ loading: true, error: '', missingTable: false, ready: true })
  const [pending, setPending] = useState([]) // ไฟล์ที่เลือกแล้วรอยืนยันหมวด/ชื่อ ก่อนอัปโหลด
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // { id, version, title, category, docDate, note }
  const [hiding, setHiding] = useState(null) // { id, version, title, note, purge } · purge = ลบไฟล์ออกจากที่เก็บด้วย
  const [fallbackLink, setFallbackLink] = useState(null) // { id, url } เมื่อเบราว์เซอร์กันหน้าต่างใหม่

  const load = useCallback(async () => {
    if (!customerId) return
    setState((s) => ({ ...s, loading: true, error: '' }))
    try {
      const data = await api(`${API}?customer=${encodeURIComponent(customerId)}`)
      setDocs(data.documents || [])
      setState({ loading: false, error: '', missingTable: false, ready: data.ready !== false })
    } catch (err) {
      setDocs(null)
      setState({ loading: false, error: err.missingTable ? MISSING_TABLE_MESSAGE : errorMessage(err, 'โหลดรายการเอกสารไม่สำเร็จ'), missingTable: Boolean(err.missingTable), ready: true })
    }
  }, [customerId])
  useEffect(() => { load() }, [load])

  const loadHidden = useCallback(async () => {
    try { setHiddenDocs((await api(`${API}?customer=${encodeURIComponent(customerId)}&hidden=1`)).documents || []) } catch (err) { setError(errorMessage(err, 'โหลดรายการที่ลบออกไม่สำเร็จ')) }
  }, [customerId])
  useEffect(() => { if (showHidden && hiddenDocs === null) loadHidden() }, [showHidden, hiddenDocs, loadHidden])

  const pick = (files) => {
    setError(''); setNotice('')
    const items = Array.from(files || []).map((file, index) => {
      const type = typeOf(file)
      return { key: `${Date.now()}-${index}`, file, type, category: guessCategory(file.name), title: cleanTitle(file.name), docDate: '', problems: checkDocumentFile({ name: file.name, type, size: file.size }).problems, status: 'wait', message: '' }
    })
    setPending((current) => [...current, ...items])
    if (fileInput.current) fileInput.current.value = ''
  }
  const patchPending = (key, patch) => setPending((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)))

  // อัปโหลดทีละไฟล์: ขอลิงก์ → ส่งตรงเข้าที่เก็บ → ให้เซิร์ฟเวอร์เทียบขนาดแล้วลงสารบัญ · ไฟล์ที่ล้มค้างไว้ให้ลองใหม่ ไฟล์ที่สำเร็จออกจากรายการรอ
  const uploadAll = async () => {
    const queue = pending.filter((item) => item.status !== 'done' && !item.problems.length)
    if (!queue.length) return
    setError(''); setNotice('')
    let done = 0
    for (const item of queue) {
      patchPending(item.key, { status: 'uploading', message: `กำลังอัปโหลด ${formatBytes(item.file.size)} — อย่าปิดหน้านี้` })
      setBusy(`กำลังอัปโหลด ${done + 1}/${queue.length}`)
      try {
        const ticket = await api(API, { action: 'upload-url', customerId, category: item.category, fileName: item.file.name, bytes: item.file.size, type: item.type })
        const sent = await supabase.storage.from(ticket.bucket).uploadToSignedUrl(ticket.path, ticket.token, item.file, { contentType: item.type })
        if (sent.error) throw new Error('ส่งไฟล์เข้าที่เก็บไม่สำเร็จ ลองใหม่อีกครั้ง')
        const { document } = await api(API, { action: 'commit', customerId, path: ticket.path, fileName: item.file.name, title: item.title, bytes: item.file.size, type: item.type, docDate: item.docDate || null })
        setDocs((current) => [document, ...(current || [])])
        patchPending(item.key, { status: 'done', message: '' })
        done += 1
      } catch (err) {
        patchPending(item.key, { status: 'error', message: errorMessage(err, 'อัปโหลดไม่สำเร็จ ลองใหม่อีกครั้ง') })
        if (err.missingTable) setState((s) => ({ ...s, missingTable: true, error: MISSING_TABLE_MESSAGE }))
      }
    }
    setBusy('')
    setPending((current) => current.filter((item) => item.status !== 'done'))
    if (done) setNotice(`บันทึกเอกสารแล้ว ${done} ไฟล์`)
  }

  // เปิดหน้าต่างก่อนขอลิงก์ (เบราว์เซอร์ยอมเปิดเฉพาะตอนคลิก) · ขอลิงก์ไม่ได้ปิดหน้าต่างทิ้ง · ถูกกันหน้าต่าง = แสดงลิงก์ให้กดเอง
  const open = async (doc) => {
    setError(''); setFallbackLink(null)
    const win = window.open('', '_blank')
    try {
      setBusy('กำลังเปิดไฟล์')
      const { url } = await api(`${API}?customer=${encodeURIComponent(customerId)}&doc=${doc.id}`)
      if (win) { win.opener = null; win.location = url } else setFallbackLink({ id: doc.id, url })
    } catch (err) {
      if (win) win.close()
      setError(errorMessage(err, 'เปิดไฟล์ไม่สำเร็จ'))
    } finally { setBusy('') }
  }

  const replaceDoc = (document) => {
    setDocs((current) => (current || []).map((d) => (d.id === document.id ? document : d)))
    setHiddenDocs((current) => (current ? current.map((d) => (d.id === document.id ? document : d)) : current))
  }
  const saveEdit = async () => {
    if (!editing) return
    setError('')
    try {
      setBusy('กำลังบันทึก')
      const { document } = await api(API, { action: 'update', id: editing.id, version: editing.version, title: editing.title, category: editing.category, docDate: editing.docDate || null, note: editing.note })
      replaceDoc(document)
      setEditing(null)
      setNotice('บันทึกรายละเอียดเอกสารแล้ว')
    } catch (err) {
      setError(errorMessage(err, FALLBACK))
      if (err.status === 409) load()
    } finally { setBusy('') }
  }
  const hide = async () => {
    if (!hiding) return
    setError('')
    try {
      setBusy('กำลังเอาออก')
      const { document } = await api(API, { action: 'hide', id: hiding.id, version: hiding.version, hidden: true, note: hiding.note })
      setDocs((current) => (current || []).filter((d) => d.id !== document.id))
      setHiddenDocs((current) => (current ? [document, ...current] : current))
      setHiding(null)
      setNotice('เอาเอกสารออกจากรายการแล้ว (ไฟล์ยังเก็บไว้ เรียกคืนได้จาก แสดงที่ลบออกแล้ว)')
    } catch (err) {
      setError(errorMessage(err, FALLBACK))
      if (err.status === 409) load()
    } finally { setBusy('') }
  }
  const unhide = async (doc) => {
    setError('')
    try {
      setBusy('กำลังเรียกคืน')
      const { document } = await api(API, { action: 'hide', id: doc.id, version: doc.version, hidden: false })
      setHiddenDocs((current) => (current || []).filter((d) => d.id !== document.id))
      setDocs((current) => [document, ...(current || [])])
      setNotice('เรียกคืนรายการแล้ว')
    } catch (err) {
      setError(errorMessage(err, FALLBACK))
      if (err.status === 409) { loadHidden(); load() }
    } finally { setBusy('') }
  }
  // ลบไฟล์ออกจากที่เก็บถาวร: ยืนยันชั้นสองด้วยชื่อไฟล์ก่อนส่ง · แถวย้ายไปรายการที่ลบออกแล้วพร้อมป้าย ลบไฟล์ถาวรแล้ว
  const purge = async (doc, note) => {
    if (!window.confirm(`ลบไฟล์ "${doc.title}" ออกจากที่เก็บถาวร?\nกู้คืนไม่ได้ (แถวในสารบัญยังอยู่เป็นประวัติ)`)) return
    setError('')
    try {
      setBusy('กำลังลบไฟล์ถาวร')
      const { document } = await api(API, { action: 'purge', id: doc.id, version: doc.version, note })
      setDocs((current) => (current || []).filter((d) => d.id !== document.id))
      setHiddenDocs((current) => (current ? [document, ...current.filter((d) => d.id !== document.id)] : current))
      setHiding(null)
      setNotice('ลบไฟล์ออกจากที่เก็บถาวรแล้ว (แถวในสารบัญยังอยู่เป็นประวัติ ดูได้จาก แสดงที่ลบออกแล้ว)')
    } catch (err) {
      setError(err.missingColumn ? MISSING_PURGE_MESSAGE : errorMessage(err, FALLBACK))
      if (err.status === 409) { load(); loadHidden() }
    } finally { setBusy('') }
  }

  const list = docs || []
  const missing = missingCategories(list, contractType)
  const groups = groupDocuments(list)
  const duplicates = findDuplicateDocs(list)
  const uploadable = pending.filter((item) => item.status !== 'done' && !item.problems.length).length
  const canUpload = !state.missingTable && state.ready && !busy

  const row = (doc, { hidden = false } = {}) => (
    <div key={doc.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 8, background: 'var(--ax-bg-card)', border: `1px solid ${BRAND.borderLt}` }}>
      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: BRAND.textPri, overflowWrap: 'anywhere' }}>{doc.title}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 3, alignItems: 'center' }}>
          {doc.doc_date && <span style={chip(BRAND.teal)}>วันที่เอกสาร {thaiDate(doc.doc_date)}</span>}
          {!hidden && duplicates.others.has(doc.id) && <span style={chip(BRAND.orange)} title="ชนิดและขนาดไฟล์เท่ากันทุกไบต์ — เปิดดูแล้วตัดสินเอง ระบบไม่เอาออกให้">อาจซ้ำ · ขนาดเท่ากับอีก {duplicates.others.get(doc.id)} ไฟล์</span>}
          <span style={label}>{doc.mime_type === 'application/pdf' ? 'PDF' : 'รูป'} · {formatBytes(doc.size_bytes)} · อัปโหลด {thaiDate(doc.created_at)}</span>
          {doc.note && <span style={{ ...label, overflowWrap: 'anywhere' }}>· {doc.note}</span>}
        </div>
        {hidden && doc.hidden_note && <div style={{ ...label, color: BRAND.orange, marginTop: 3, overflowWrap: 'anywhere' }}>{doc.hidden_note}</div>}
        {fallbackLink?.id === doc.id && <a href={fallbackLink.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 11, color: BRAND.teal }}>เบราว์เซอร์กันหน้าต่างใหม่ — กดที่นี่เพื่อเปิดไฟล์ (ลิงก์ใช้ได้ 5 นาที)</a>}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {doc.purged_at
          ? <span style={chip(BRAND.orange)} title="ไฟล์ถูกลบออกจากที่เก็บแล้ว แถวนี้เก็บไว้เป็นประวัติ">ลบไฟล์ถาวรแล้ว {thaiDate(doc.purged_at)}</span>
          : <button type="button" disabled={Boolean(busy)} onClick={() => open(doc)} style={button('solid')}>เปิด</button>}
        {hidden
          ? (!doc.purged_at && (
            <>
              <button type="button" disabled={Boolean(busy)} onClick={() => unhide(doc)} style={button()}>เรียกคืน</button>
              <button type="button" disabled={Boolean(busy)} onClick={() => purge(doc, 'ลบจากรายการที่ลบออกแล้ว')} style={button('danger')}>ลบไฟล์ถาวร</button>
            </>
          ))
          : (
            <>
              <button type="button" disabled={Boolean(busy)} onClick={() => { setHiding(null); setEditing({ id: doc.id, version: doc.version, title: doc.title, category: doc.category, docDate: doc.doc_date || '', note: doc.note || '' }) }} style={button()}>แก้</button>
              <button type="button" disabled={Boolean(busy)} onClick={() => { setEditing(null); setHiding({ id: doc.id, version: doc.version, title: doc.title, note: '', purge: false }) }} style={button('danger')}>ลบออก</button>
            </>
          )}
      </div>
      {editing?.id === doc.id && (
        <div style={{ flexBasis: '100%', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, paddingTop: 6, borderTop: `1px solid ${BRAND.borderLt}` }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <label style={label}>ชื่อที่แสดง</label>
            <input value={editing.title} onChange={(e) => setEditing((c) => ({ ...c, title: e.target.value }))} style={input} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <label style={label}>หมวด</label>
            <select value={editing.category} onChange={(e) => setEditing((c) => ({ ...c, category: e.target.value }))} style={input}>
              {DOC_CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <label style={label}>วันที่ของเอกสาร (พ.ศ. · ไม่กรอกได้)</label>
            <BeDateInput label="วันที่ของเอกสาร" value={editing.docDate} onChange={(iso) => setEditing((c) => ({ ...c, docDate: iso }))} inline hintClass="" inputProps={{ style: input }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <label style={label}>หมายเหตุ</label>
            <input value={editing.note} onChange={(e) => setEditing((c) => ({ ...c, note: e.target.value }))} style={input} placeholder="เช่น สำเนาหน้า 1–2" />
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'end' }}>
            <button type="button" disabled={Boolean(busy)} onClick={saveEdit} style={button('solid')}>บันทึก</button>
            <button type="button" onClick={() => setEditing(null)} style={button()}>ยกเลิก</button>
          </div>
        </div>
      )}
      {hiding?.id === doc.id && (
        <div style={{ flexBasis: '100%', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', paddingTop: 6, borderTop: `1px solid ${BRAND.borderLt}` }}>
          <label style={{ flexBasis: '100%', display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: BRAND.orange, cursor: 'pointer' }}>
            <input type="checkbox" checked={Boolean(hiding.purge)} onChange={(e) => setHiding((c) => ({ ...c, purge: e.target.checked }))} />
            ลบไฟล์ออกจากที่เก็บด้วย — กู้คืนไม่ได้ (สำหรับเอกสารส่วนบุคคลที่อัปโหลดเกิน · แถวในสารบัญยังอยู่เป็นประวัติ)
          </label>
          <span style={{ fontSize: 11, color: BRAND.orange }}>{hiding.purge ? 'ลบไฟล์ออกจากที่เก็บถาวร — เหตุผล:' : 'เอาออกจากรายการ (ไฟล์และรายการยังเก็บไว้ในระบบ เรียกคืนได้) — เหตุผล:'}</span>
          <input value={hiding.note} onChange={(e) => setHiding((c) => ({ ...c, note: e.target.value }))} style={{ ...input, flex: '1 1 160px' }} placeholder="เช่น อัปโหลดซ้ำ" />
          <button type="button" disabled={Boolean(busy)} onClick={() => (hiding.purge ? purge(hiding, hiding.note) : hide())} style={{ ...button('danger'), ...(hiding.purge ? { background: withAlpha(BRAND.orange, '22') } : {}) }}>{hiding.purge ? 'ยืนยันลบไฟล์ถาวร' : 'ยืนยันลบออก'}</button>
          <button type="button" onClick={() => setHiding(null)} style={button()}>ยกเลิก</button>
        </div>
      )}
    </div>
  )

  return (
    <div data-panel="contract-docs" data-open={expanded ? '1' : '0'} style={{ marginBottom: 16, padding: expanded ? '12px 14px' : '8px 14px', background: withAlpha(BRAND.teal, '0a'), border: `1px solid ${withAlpha(BRAND.teal, '33')}`, borderRadius: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: expanded ? 8 : 0 }}>
        {/* หัวแผงเป็นปุ่มย่อ/กาง: ย่อไว้เป็นค่าเริ่มต้น แต่ยังบอกจำนวนไฟล์ เช็กลิสต์ และไฟล์ที่อาจซ้ำ */}
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded((o) => !o)} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', color: BRAND.textPri, textAlign: 'left', font: 'inherit' }}>
          <span aria-hidden="true" style={{ fontSize: 10, color: BRAND.textSec, display: 'inline-block', transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>▼</span>
          <span style={{ fontSize: 14 }}>📁</span>
          <span style={{ fontWeight: 600, color: BRAND.textPri, fontSize: 13 }}>เอกสารของสัญญา</span>
          {docs && <span style={chip(BRAND.teal)}>{list.length} ไฟล์</span>}
          {docs && duplicates.count > 0 && <span style={chip(BRAND.orange)}>อาจซ้ำ {duplicates.count} ไฟล์</span>}
          {docs && missing.map((item) => <span key={item.id} style={chip(BRAND.gold)}>ยังไม่มี: {item.label}</span>)}
          {!expanded && <span style={label}>{docs ? 'กดเพื่อดูรายการ' : state.loading ? 'กำลังโหลด…' : 'กดเพื่อเปิด'}</span>}
        </button>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {expanded && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: BRAND.textSec, cursor: 'pointer' }}>
              <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> แสดงที่ลบออกแล้ว
            </label>
          )}
          <input ref={fileInput} type="file" accept={ACCEPT} multiple style={{ display: 'none' }} onChange={(e) => pick(e.target.files)} />
          <button type="button" disabled={!canUpload} onClick={() => { setExpanded(true); fileInput.current?.click() }} style={{ ...button('solid'), opacity: canUpload ? 1 : 0.5 }}>+ เพิ่มเอกสาร</button>
        </div>
      </div>

      {/* ข้อความเรื่องตาราง/โหลดไม่สำเร็จแสดงแม้ย่ออยู่ เพราะอธิบายว่าทำไมปุ่มเพิ่มเอกสารถูกปิด */}
      {state.missingTable && (
        <div style={{ fontSize: 11, color: BRAND.orange, marginTop: expanded ? 0 : 6, marginBottom: expanded ? 8 : 0, lineHeight: 1.5 }}>
          {state.error} <button type="button" onClick={load} style={{ ...button(), marginLeft: 6 }}>โหลดใหม่</button>
        </div>
      )}
      {!state.missingTable && state.error && <div style={{ fontSize: 11, color: 'var(--ax-danger-text)', marginTop: expanded ? 0 : 6, marginBottom: expanded ? 8 : 0 }}>{state.error} <button type="button" onClick={load} style={{ ...button(), marginLeft: 6 }}>โหลดใหม่</button></div>}

      {expanded && (
        <>
      {!state.ready && !state.missingTable && <div style={{ fontSize: 11, color: BRAND.orange, marginBottom: 8 }}>ที่เก็บไฟล์ยังไม่พร้อม เปิดดูได้ แต่ยังอัปโหลดไม่ได้ ลองโหลดใหม่อีกครั้ง</div>}
      {error && <div style={{ fontSize: 11, color: 'var(--ax-danger-text)', marginBottom: 8 }}>{error}</div>}
      {notice && <div style={{ fontSize: 11, color: BRAND.teal, marginBottom: 8 }}>{notice}</div>}
      {busy && <div style={{ fontSize: 11, color: BRAND.textSec, marginBottom: 8 }}>{busy}…</div>}

      {pending.length > 0 && (
        <div style={{ marginBottom: 10, padding: '8px 10px', borderRadius: 8, border: `1px dashed ${withAlpha(BRAND.teal, '66')}`, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11, color: BRAND.textSec }}>ตรวจหมวดและชื่อก่อนอัปโหลด (ระบบเดาหมวดจากชื่อไฟล์ เปลี่ยนได้)</div>
          {pending.map((item) => (
            <div key={item.key} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, alignItems: 'end', opacity: item.status === 'uploading' ? 0.7 : 1 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                <label style={label}>ไฟล์ · {formatBytes(item.file.size)}</label>
                <div style={{ fontSize: 11, color: BRAND.textPri, overflowWrap: 'anywhere' }}>{item.file.name}</div>
                {item.problems.length > 0 && <div style={{ fontSize: 10, color: 'var(--ax-danger-text)' }}>{item.problems.join(' · ')}</div>}
                {item.message && <div style={{ fontSize: 10, color: item.status === 'error' ? 'var(--ax-danger-text)' : BRAND.textSec }}>{item.message}</div>}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <label style={label}>หมวด</label>
                <select value={item.category} disabled={item.status === 'uploading'} onChange={(e) => patchPending(item.key, { category: e.target.value })} style={input}>
                  {DOC_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <label style={label}>ชื่อที่แสดง</label>
                <input value={item.title} disabled={item.status === 'uploading'} onChange={(e) => patchPending(item.key, { title: e.target.value })} style={input} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <label style={label}>วันที่ของเอกสาร (พ.ศ. · ไม่กรอกได้)</label>
                <BeDateInput label="วันที่ของเอกสาร" value={item.docDate} onChange={(iso) => patchPending(item.key, { docDate: iso })} inline hintClass="" inputProps={{ style: input, disabled: item.status === 'uploading' }} />
              </div>
              <div>
                <button type="button" disabled={item.status === 'uploading'} onClick={() => setPending((current) => current.filter((p) => p.key !== item.key))} style={button()}>เอาออก</button>
              </div>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" disabled={!canUpload || !uploadable} onClick={uploadAll} style={{ ...button('solid'), opacity: canUpload && uploadable ? 1 : 0.5 }}>อัปโหลด {uploadable} ไฟล์</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => setPending([])} style={button()}>ยกเลิกทั้งหมด</button>
          </div>
        </div>
      )}

      {state.loading && docs === null && <div style={{ fontSize: 12, color: BRAND.textSec }}>กำลังโหลดรายการเอกสาร…</div>}
      {docs && !list.length && !state.loading && <div style={{ fontSize: 12, color: BRAND.textSec }}>ยังไม่มีเอกสารของสัญญานี้ในระบบ — กด + เพิ่มเอกสาร เพื่อแนบไฟล์สแกน (PDF JPG PNG ไม่เกิน 50 MB ต่อไฟล์)</div>}
      {groups.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {groups.map((group) => (
            <div key={group.category}>
              <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.teal, marginBottom: 4 }}>{group.label} <span style={{ fontWeight: 400, color: BRAND.textSec }}>({group.items.length})</span></div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{group.items.map((doc) => row(doc))}</div>
            </div>
          ))}
        </div>
      )}

      {showHidden && (
        <div style={{ marginTop: 12, paddingTop: 8, borderTop: `1px solid ${BRAND.borderLt}` }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.orange, marginBottom: 4 }}>ที่ลบออกแล้ว {hiddenDocs ? `(${hiddenDocs.length})` : ''} <span style={{ fontWeight: 400, color: BRAND.textSec }}>— ไฟล์ยังเก็บไว้ กด เรียกคืน ได้ · ลบไฟล์ถาวร = ลบออกจากที่เก็บ กู้คืนไม่ได้ · รายการที่ลบไฟล์แล้วเหลือไว้เป็นประวัติ</span></div>
          {hiddenDocs === null && <div style={{ fontSize: 11, color: BRAND.textSec }}>กำลังโหลด…</div>}
          {hiddenDocs && !hiddenDocs.length && <div style={{ fontSize: 11, color: BRAND.textSec }}>ไม่มีรายการที่ลบออก</div>}
          {hiddenDocs && hiddenDocs.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{hiddenDocs.map((doc) => row({ ...doc, title: `${doc.title} · ${categoryLabel(doc.category)}` }, { hidden: true }))}</div>}
        </div>
      )}
        </>
      )}
    </div>
  )
}

export default ContractDocsPanel
