// ปฏิทินเลือกวันที่ ชื่อเดือนภาษาไทย ปี พ.ศ. — ใช้กับช่องวันที่ พ.ศ. (BeDateInput.jsx) ทั้งหน้า /land-docs และหน้าประเมิน
// เจ้าของทักวันที่ 4 ธ.ค. 2569: ปฏิทินของเบราว์เซอร์ (showPicker) แสดงปี ค.ศ. และชื่อเดือนภาษาอังกฤษ และปรับไม่ได้ จึงวาดเอง
// ค่าเข้าและออกเป็น ISO ค.ศ. เหมือนช่องวันที่ ปฏิทินแสดงเป็น พ.ศ. เท่านั้น
// วางเป็น portal ที่ body (position: fixed ติดปุ่มปฏิทิน): ไม่อยู่ใน <label> ของช่อง คลิกพื้นที่ว่างในปฏิทินจึงไม่ไปโฟกัสช่องพิมพ์
//   และไม่ถูกกล่องที่ตัดขอบบัง · สีใช้ตัวแปรธีมทั้งหมด (โหมดสว่าง/มืด) · สไตล์อยู่ใน beDate.css (z-index สูงกว่าโมดัลของหน้าประเมิน)
// คีย์บอร์ด: ลูกศร = วันก่อน/ถัดไป/สัปดาห์ · PageUp/PageDown = เดือน · Home/End = ต้น/ท้ายสัปดาห์ · Enter = เลือก · Esc = ปิด
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BE_OFFSET, THAI_MONTHS, THAI_WEEKDAYS, THAI_WEEKDAYS_SHORT,
  addDays, addMonths, calendarCells, daysInMonth, isoDate, parseIsoDate, todayIso, weekdayOf,
} from '../lib/thaiDocText.js'
import './beDate.css'

const YEARS_BACK = 100 // วันเกิดของผู้สูงอายุ
const YEARS_AHEAD = 20 // วันบัตรหมดอายุ
const DAY_STEPS = new Map([['ArrowLeft', -1], ['ArrowRight', 1], ['ArrowUp', -7], ['ArrowDown', 7]])

const chevron = (d) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)
const CHEVRON_LEFT = chevron('M15 6l-6 6 6 6')
const CHEVRON_RIGHT = chevron('M9 6l6 6-6 6')

const dayLabel = (cell) => `${cell.d} ${THAI_MONTHS[cell.m - 1]} ${cell.y + BE_OFFSET}`

// anchorRef — ปุ่มปฏิทิน (คลิกปุ่มนี้ไม่นับเป็นคลิกนอกปฏิทิน) · alignRef — กล่องที่ปฏิทินวางชิดใต้ (ไม่ส่ง = ปุ่ม)
// onPick(iso) — เลือกวัน ('' = ล้าง) · onClose(focusButton) — ปิดโดยไม่เลือก (true = ส่งโฟกัสกลับปุ่มปฏิทิน)
export default function ThaiDatePicker({ value, label, anchorRef, alignRef, onPick, onClose }) {
  const today = todayIso()
  const selected = parseIsoDate(value) ? value : ''
  const [active, setActive] = useState(() => selected || today)
  const box = useRef(null)
  const focusActive = useRef(true) // เปิดแล้วโฟกัสวันที่เลือกอยู่ (หรือวันนี้)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  const view = parseIsoDate(active) || parseIsoDate(today)
  const cells = calendarCells(view.y, view.m)
  const weeks = [0, 1, 2, 3, 4, 5].map((row) => cells.slice(row * 7, row * 7 + 7))
  const thisYear = parseIsoDate(today).y
  const years = []
  for (let y = Math.max(1900, Math.min(thisYear - YEARS_BACK, view.y)); y <= Math.min(2200, Math.max(thisYear + YEARS_AHEAD, view.y)); y += 1) years.push(y)

  // วางใต้ช่องวันที่ ชิดซ้ายของช่อง (alignRef · ไม่ส่งมาใช้ปุ่ม) เหมือนปฏิทินที่หล่นลงจากช่อง · ล้นจอด้านล่างให้ขึ้นด้านบน
  // ล้นขอบขวาให้เลื่อนเข้า · เลื่อนหน้าหรือย่อหน้าต่างแล้ววางใหม่
  // ตั้ง top/left ที่ DOM เองเท่านั้น (ไม่ใส่ใน style ของ JSX) React จึงไม่เขียนทับตอนวาดใหม่
  useLayoutEffect(() => {
    const place = () => {
      const node = box.current
      const target = alignRef?.current || anchorRef.current
      if (!node || !target) return
      const rect = target.getBoundingClientRect()
      const width = node.offsetWidth
      const height = node.offsetHeight
      const left = Math.max(8, Math.min(rect.left, document.documentElement.clientWidth - width - 8))
      let top = rect.bottom + 6
      if (top + height > window.innerHeight - 8 && rect.top - height - 6 >= 8) top = rect.top - height - 6
      node.style.left = `${Math.round(left)}px`
      node.style.top = `${Math.round(top)}px`
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchorRef, alignRef])

  // คลิกหรือแตะนอกปฏิทิน (ที่ไม่ใช่ปุ่มปฏิทิน) = ปิด
  // Esc = ปิด: ฟังที่ document ไม่ใช่ที่กล่อง เพราะโฟกัสอาจหลุดไปที่ body (คลิกพื้นที่ว่างในปฏิทิน · วันที่โฟกัสอยู่หายไปตอนเปลี่ยนเดือน)
  useEffect(() => {
    const onDown = (event) => {
      if (box.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return
      closeRef.current(false)
    }
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeRef.current(true)
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('touchstart', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('touchstart', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [anchorRef])

  // หลังเปิด หรือหลังเลื่อนวันด้วยคีย์บอร์ด: โฟกัสช่องของวันนั้น
  useEffect(() => {
    if (!focusActive.current) return
    focusActive.current = false
    box.current?.querySelector(`[data-iso="${active}"]`)?.focus()
  })

  const go = (iso, { focus = false } = {}) => {
    if (!parseIsoDate(iso)) return
    // โฟกัสอยู่ที่ช่องวันอยู่แล้ว: ให้ตามไปวันใหม่ (ช่องเดิมอาจถูกถอดออกเมื่อเปลี่ยนเดือน) · อยู่ที่ปุ่มเลื่อนเดือนหรือช่องเลือก: ไม่ดึงไป
    const onDay = Boolean(document.activeElement?.dataset?.iso && box.current?.contains(document.activeElement))
    focusActive.current = focus || onDay
    setActive(iso)
  }
  const setMonth = (m) => go(isoDate(view.y, m, Math.min(view.d, daysInMonth(view.y, m))))
  const setYear = (y) => go(isoDate(y, view.m, Math.min(view.d, daysInMonth(y, view.m))))

  const onDayKey = (event) => {
    const from = event.currentTarget.dataset.iso
    let next = ''
    if (DAY_STEPS.has(event.key)) next = addDays(from, DAY_STEPS.get(event.key))
    else if (event.key === 'PageUp') next = addMonths(from, -1)
    else if (event.key === 'PageDown') next = addMonths(from, 1)
    else if (event.key === 'Home') next = addDays(from, -weekdayOf(from))
    else if (event.key === 'End') next = addDays(from, 6 - weekdayOf(from))
    else return
    event.preventDefault()
    go(next, { focus: true })
  }

  // โฟกัสออกไปนอกปฏิทิน (กด Tab ออก) = ปิด · คลิกพื้นที่ว่างในปฏิทินไม่มี relatedTarget จึงไม่ปิด
  const onBlur = (event) => {
    const next = event.relatedTarget
    if (!next || box.current?.contains(next) || anchorRef.current?.contains(next)) return
    closeRef.current(false)
  }

  return createPortal(
    <div ref={box} className="ld-cal" role="dialog" aria-label={`เลือกวันที่: ${label}`} onBlur={onBlur}>
      <div className="ld-cal-head">
        <button type="button" className="ld-cal-nav" onClick={() => go(addMonths(active, -1))} title="เดือนก่อน" aria-label="เดือนก่อน">{CHEVRON_LEFT}</button>
        <select className="ld-cal-month" aria-label="เดือน" value={view.m} onChange={(event) => setMonth(Number(event.target.value))}>
          {THAI_MONTHS.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
        </select>
        <span className="ld-cal-era" aria-hidden="true">พ.ศ.</span>
        <select className="ld-cal-year" aria-label="ปี พ.ศ." value={view.y} onChange={(event) => setYear(Number(event.target.value))}>
          {years.map((y) => <option key={y} value={y}>{y + BE_OFFSET}</option>)}
        </select>
        <button type="button" className="ld-cal-nav" onClick={() => go(addMonths(active, 1))} title="เดือนถัดไป" aria-label="เดือนถัดไป">{CHEVRON_RIGHT}</button>
      </div>
      <table className="ld-cal-grid">
        <thead>
          <tr>{THAI_WEEKDAYS_SHORT.map((name, index) => <th key={name} scope="col" abbr={THAI_WEEKDAYS[index]} title={THAI_WEEKDAYS[index]}>{name}</th>)}</tr>
        </thead>
        <tbody>
          {weeks.map((week, row) => (
            <tr key={row}>
              {week.map((cell) => (
                <td key={`${cell.y}-${cell.m}-${cell.d}`}>
                  {cell.iso ? (
                    <button
                      type="button"
                      data-iso={cell.iso}
                      tabIndex={cell.iso === active ? 0 : -1}
                      className={`ld-cal-day${cell.inMonth ? '' : ' out'}${cell.iso === selected ? ' sel' : ''}${cell.iso === today ? ' today' : ''}`}
                      aria-label={dayLabel(cell)}
                      aria-pressed={cell.iso === selected}
                      aria-current={cell.iso === today ? 'date' : undefined}
                      onClick={() => onPick(cell.iso)}
                      onKeyDown={onDayKey}
                    >
                      {cell.d}
                    </button>
                  ) : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ld-cal-foot">
        <button type="button" className="ld-cal-link" onClick={() => onPick('')}>ล้าง</button>
        <button type="button" className="ld-cal-link" onClick={() => onPick(today)}>วันนี้</button>
      </div>
    </div>,
    document.body,
  )
}
