// ช่องวันที่ พ.ศ. ที่ใช้ร่วมกัน (ย้ายมาจาก DateField ใน LandDocsEditor.jsx เมื่อ 7 ธ.ค. 2569 เพราะหน้าประเมินต้องใช้ด้วย)
// พิมพ์ "วว/ดด/ปปปป" เป็นปี พ.ศ. แบบเอกสารราชการ (เจ้าของขอ 4 ธ.ค. 2569) · ค่าเข้า/ออกเป็น ISO ค.ศ. (YYYY-MM-DD) เหมือนเดิม
// ใต้ช่องแสดงวันที่ ค.ศ. ไว้เทียบ · ปุ่มปฏิทินเปิดปฏิทินของเราเอง (ThaiDatePicker: ชื่อเดือนภาษาไทย ปี พ.ศ.)
//   ห้ามกลับไปใช้ type="date" หรือปฏิทินของเบราว์เซอร์ (showPicker) ซึ่งแสดงปี ค.ศ. และชื่อเดือนตามภาษาของเครื่อง (เจ้าของทัก 4 ธ.ค. 2569)
// ข้อความที่กำลังพิมพ์อยู่ในช่องเอง และทุกครั้งที่พิมพ์ ค่าที่ส่งออกเปลี่ยนตาม: ยังอ่านเป็นวันที่ไม่ได้ = '' (ว่าง)
//   ตัวตรวจของหน้าแม่จึงไม่ใช้วันที่เก่าที่ค้างอยู่ · ค่าที่เปลี่ยนจากที่อื่น (เปิดรายการเดิม เลือกคนจากทะเบียน) แทนข้อความในช่อง
// ค่าเก่าที่อ่านไม่ได้ (เช่น ปี พ.ศ. ที่เคยพิมพ์ลงช่องแบบ ค.ศ.) แสดงตามที่เก็บพร้อมคำเตือน ไม่ถูกซ่อนเป็นช่องว่าง
// สไตล์อยู่ใน beDate.css (class ld-date* เดิม) · หน้าที่ใช้สไตล์ inline ส่ง inputProps.style และ inline=true ให้ปุ่มปฏิทินเข้าชุด
import React, { useEffect, useRef, useState } from 'react'
import { beDateInput, ceDateShort, parseBeDateInput, parseIsoDate } from '../lib/thaiDocText.js'
import ThaiDatePicker from './ThaiDatePicker.jsx'
import './beDate.css'

const dateDraft = (iso) => (parseIsoDate(iso) ? beDateInput(iso) : String(iso || ''))
const CALENDAR_ICON = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M16 3v4M8 3v4M3 10h18" />
  </svg>
)

// ข้อความใต้ช่องจากสถานะของสิ่งที่พิมพ์ (ตรรกะล้วน ไว้เทสต์ได้) · editing = กำลังพิมพ์อยู่ (รูปแบบยังไม่ครบไม่ต้องขึ้นสีเตือน)
export function beDateHint(draft, { hint = '', editing = false } = {}) {
  const parsed = parseBeDateInput(draft)
  if (parsed.state === 'ok') return { text: [`= ${ceDateShort(parsed.iso)}`, hint].filter(Boolean).join(' · '), kind: '' }
  if (parsed.state === 'ce-year') return { text: `ปี ${parsed.year} เป็นปี ค.ศ. ช่องนี้ใช้ปี พ.ศ. (${parsed.year} + 543 = ${parsed.year + 543})`, kind: 'bad' }
  if (parsed.state === 'no-date') return { text: 'ไม่มีวันที่นี้ในปฏิทิน ตรวจวัน เดือน และปีอีกครั้ง', kind: 'bad' }
  if (parsed.state === 'format') return { text: 'พิมพ์แบบ วว/ดด/ปปปป เป็นปี พ.ศ. เช่น 23/09/2566', kind: editing ? '' : 'bad' }
  return { text: hint, kind: '' }
}

// label = ชื่อช่อง (ใช้กับปฏิทินและ aria) · value = ISO ค.ศ. หรือ '' · onChange(iso) · hint = ข้อความเพิ่มต่อท้าย "= ค.ศ."
// hintClass = class ของข้อความใต้ช่อง (หน้า /land-docs ส่ง '' ให้ใช้ .ld-field small ของตัวเอง) · inline = ปุ่มปฏิทินทรงเดียวกับช่องสไตล์ inline
// inputProps = ส่งต่อให้ <input> (เช่น style ของหน้าประเมิน · id · disabled)
export default function BeDateInput({ label, value, onChange, hint = '', hintClass = 'ld-date-hint', inline = false, inputProps = {} }) {
  const current = value || ''
  const [draft, setDraft] = useState(() => dateDraft(current))
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState(false)
  const emitted = useRef(current)
  const pickButton = useRef(null)
  const dateRow = useRef(null)

  useEffect(() => {
    if (current === emitted.current) return
    emitted.current = current
    setDraft(dateDraft(current))
  }, [current])

  const emit = (iso) => {
    emitted.current = iso
    if (iso !== current) onChange(iso)
  }
  const typed = (text) => {
    setDraft(text)
    emit(parseBeDateInput(text).iso)
  }
  const left = (event) => {
    setEditing(false)
    const parsed = parseBeDateInput(draft)
    if (parsed.state === 'ok') setDraft(beDateInput(parsed.iso))
    inputProps.onBlur?.(event)
  }
  const closePicker = (focusButton) => {
    setPicking(false)
    if (focusButton) pickButton.current?.focus()
  }
  const picked = (iso) => {
    const next = parseIsoDate(iso) ? iso : ''
    setDraft(beDateInput(next))
    emit(next)
    closePicker(true)
  }

  const { text, kind } = beDateHint(draft, { hint, editing })
  const { onBlur: _ignoredBlur, onFocus, style, className, ...rest } = inputProps

  return (
    <>
      <span className={`ld-date${inline ? ' ax-inline' : ''}`} ref={dateRow}>
        <span className="ld-date-box">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="วว/ดด/ปปปป"
            aria-label={label}
            {...rest}
            className={className}
            style={style}
            value={draft}
            onChange={(event) => typed(event.target.value)}
            onFocus={(event) => { setEditing(true); onFocus?.(event) }}
            onBlur={left}
          />
          <span className="ld-date-era" aria-hidden="true">พ.ศ.</span>
        </span>
        <button
          ref={pickButton}
          type="button"
          className="ld-date-pick"
          disabled={Boolean(rest.disabled)}
          onClick={() => setPicking((open) => !open)}
          title="เลือกจากปฏิทิน"
          aria-label={`ปฏิทิน: ${label}`}
          aria-haspopup="dialog"
          aria-expanded={picking}
        >
          {CALENDAR_ICON}
        </button>
        {picking ? <ThaiDatePicker value={current} label={label} anchorRef={pickButton} alignRef={dateRow} onPick={picked} onClose={closePicker} /> : null}
      </span>
      {text ? <small className={[hintClass, kind].filter(Boolean).join(' ')}>{text}</small> : null}
    </>
  )
}
