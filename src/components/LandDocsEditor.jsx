// ฟอร์มแฟ้มขายฝากของหน้า /land-docs — แสดงและแก้ข้อมูลก้อนเดียวตามรูปแบบ src/lib/landDocs.js
// หน้าแม่ (src/LandDocsPage.jsx) ถือ state การบันทึก ทะเบียนบุคคล และการพิมพ์ · ไฟล์นี้ไม่เรียก API เอง
// ข้อความด่านตรวจมาจาก validateKhaifak (ตรรกะเดียวกับตัวพิมพ์) แสดงในหมวดของมัน และรวมไว้ในกล่อง "ตรวจและพิมพ์"
import React, { useEffect, useRef, useState } from 'react'
import {
  MARITAL_STATUS, MAX_DEEDS, MAX_EXTRA_CLAUSES, PAYMENT_METHODS, PERSON_ROLES, POA_SPLIT, PROPERTY_KINDS, PROPERTY_USES,
  TENANT_NOTE_TEMPLATE, contractNumber, emptyDeed, normalizePerson, personAge, poaGroupAmounts,
} from '../lib/landDocs.js'
import { printableDocs } from '../lib/landDocsPrint.js'
import { areaSqw, areaText, beDateInput, ceDateShort, formatThaiId, idDigits, isValidThaiId, moneyText, numberText, parseBeDateInput, parseIsoDate, personName, termText, thaiDateShort, toSatang } from '../lib/thaiDocText.js'
import { maskId, messagesBySection, peopleOfRole, setIn } from '../lib/landDocsDraft.js'
import { BANGKOK_NAME, amphoeOptions, placeChange, postcodeFor, postcodeStatus, provinceOptions, resolvePlace, tambonOptions } from '../lib/placePicker.js'
import ThaiDatePicker from './ThaiDatePicker.jsx'

export const SECTION_LABEL = {
  contract: 'สัญญา',
  seller: 'ผู้ขายฝาก',
  buyer: 'ผู้ซื้อฝาก',
  property: 'ทรัพย์และโฉนด',
  terms: 'เงินและเงื่อนไข',
  witnesses: 'พยานในสัญญา',
  poa: 'ท.ด.21',
  note: 'บันทึกภายใน',
}
const CHECKED_SECTIONS = new Set(['contract', 'seller', 'buyer', 'property', 'terms', 'poa'])
const LEVEL_TEXT = { error: 'ต้องแก้', warning: 'ควรตรวจ', note: 'ข้อมูล' }
const PREFIXES = ['นาย', 'นาง', 'นางสาว']

// ---------- ช่องกรอกพื้นฐาน ----------

function Field({ label, hint = '', hintKind = '', wide = false, full = false, as = 'label', children }) {
  const Tag = as
  return (
    <Tag className={`ld-field${wide ? ' wide' : ''}${full ? ' full' : ''}`}>
      <span>{label}</span>
      {children}
      {hint ? <small className={hintKind}>{hint}</small> : null}
    </Tag>
  )
}

function TextInput({ value, onChange, ...rest }) {
  return <input type="text" autoComplete="off" value={value ?? ''} onChange={(event) => onChange(event.target.value)} {...rest} />
}

// ช่องวันที่: พิมพ์ "วว/ดด/ปปปป" เป็นปี พ.ศ. แบบเอกสารราชการ (เจ้าของขอ 4 ธ.ค. 2569) · ในแฟ้มเก็บ ISO ค.ศ. เหมือนเดิม
// ใต้ช่องแสดงวันที่ ค.ศ. ไว้เทียบ · ปุ่มปฏิทินเปิดปฏิทินของเราเอง (ThaiDatePicker: ชื่อเดือนภาษาไทย ปี พ.ศ.)
//   ห้ามกลับไปใช้ปฏิทินของเบราว์เซอร์ (showPicker) ซึ่งแสดงปี ค.ศ. และชื่อเดือนตามภาษาของเครื่อง (เจ้าของทัก 4 ธ.ค. 2569)
// ข้อความที่กำลังพิมพ์อยู่ในช่องเอง และทุกครั้งที่พิมพ์ ค่าในแฟ้มเปลี่ยนตาม: ยังอ่านเป็นวันที่ไม่ได้ = ว่าง
//   ด่านตรวจจึงไม่ใช้วันที่เก่าที่ค้างอยู่ · ค่าที่เปลี่ยนจากที่อื่น (เลือกคนจากทะเบียน เปิดแฟ้ม) แทนข้อความในช่อง
// ค่าเก่าในแฟ้มที่อ่านไม่ได้ (เช่น ปี พ.ศ. ที่เคยพิมพ์ลงช่องแบบ ค.ศ.) แสดงตามที่เก็บพร้อมคำเตือน ไม่ถูกซ่อนเป็นช่องว่าง
const dateDraft = (iso) => (parseIsoDate(iso) ? beDateInput(iso) : String(iso || ''))
const CALENDAR_ICON = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M16 3v4M8 3v4M3 10h18" />
  </svg>
)

function DateField({ label, value, onChange, hint = '', wide = false }) {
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
  const left = () => {
    setEditing(false)
    const parsed = parseBeDateInput(draft)
    if (parsed.state === 'ok') setDraft(beDateInput(parsed.iso))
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

  const parsed = parseBeDateInput(draft)
  let text = hint
  let kind = ''
  if (parsed.state === 'ok') {
    text = [`= ${ceDateShort(parsed.iso)}`, hint].filter(Boolean).join(' · ')
  } else if (parsed.state === 'ce-year') {
    text = `ปี ${parsed.year} เป็นปี ค.ศ. ช่องนี้ใช้ปี พ.ศ. (${parsed.year} + 543 = ${parsed.year + 543})`
    kind = 'bad'
  } else if (parsed.state === 'no-date') {
    text = 'ไม่มีวันที่นี้ในปฏิทิน ตรวจวัน เดือน และปีอีกครั้ง'
    kind = 'bad'
  } else if (parsed.state === 'format') {
    text = 'พิมพ์แบบ วว/ดด/ปปปป เป็นปี พ.ศ. เช่น 23/09/2566'
    kind = editing ? '' : 'bad'
  }

  return (
    <Field label={label} hint={text} hintKind={kind} wide={wide}>
      <span className="ld-date" ref={dateRow}>
        <span className="ld-date-box">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="วว/ดด/ปปปป"
            value={draft}
            onChange={(event) => typed(event.target.value)}
            onFocus={() => setEditing(true)}
            onBlur={left}
          />
          <span className="ld-date-era" aria-hidden="true">พ.ศ.</span>
        </span>
        <button
          ref={pickButton}
          type="button"
          className="ld-date-pick"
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
    </Field>
  )
}

function Check({ checked, onChange, label }) {
  return (
    <label className="ld-check">
      <input type="checkbox" checked={Boolean(checked)} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

function Options({ table, empty }) {
  return (
    <>
      {empty !== undefined ? <option value="">{empty}</option> : null}
      {Object.entries(table).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </>
  )
}

function Messages({ items, onJump }) {
  if (!items?.length) return null
  return (
    <ul className="ld-msgs">
      {items.map((item, i) => {
        // ในกล่องตรวจและพิมพ์: บอกหมวดหน้าข้อความ และมีปุ่มเล็กท้ายข้อความพาไปหมวดนั้น (ข้อความยาวไม่ถูกขีดเส้นใต้ทั้งย่อหน้า)
        const label = SECTION_LABEL[item.section] || item.section
        const jump = Boolean(onJump && item.section)
        return (
          <li key={`${item.level}-${i}`} className={item.level}>
            <b>{LEVEL_TEXT[item.level]}</b>
            {jump ? <><span className="ld-msg-sec">{label}:</span>{' '}</> : null}
            {item.message}
            {jump ? (
              <button type="button" className="ld-msg-jump" onClick={() => onJump(item.section)}>ไปที่{label} →</button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

function Section({ id, index, title, messages = [], children }) {
  const errors = messages.filter((m) => m.level === 'error').length
  const warnings = messages.filter((m) => m.level === 'warning').length
  return (
    <section className="ld-section" id={`ld-sec-${id}`}>
      <header>
        <h2>{index}. {title}</h2>
        <div className="ld-counts">
          {errors > 0 ? <span className="ld-count error">ต้องแก้ {errors}</span> : null}
          {warnings > 0 ? <span className="ld-count warning">ควรตรวจ {warnings}</span> : null}
          {!errors && !warnings && CHECKED_SECTIONS.has(id) ? <span className="ld-count ok">ครบ</span> : null}
        </div>
      </header>
      <Messages items={messages} />
      {children}
    </section>
  )
}

// ---------- ทะเบียนบุคคล ----------

function RegistryBar({ role, people, personId, person, busy, onPick, onSave }) {
  const options = peopleOfRole(people, role)
  const linked = personId ? options.find((row) => row.id === personId) : null
  const roleLabel = PERSON_ROLES[role]
  return (
    <div className="ld-registry">
      <select
        className="ld-select"
        value=""
        aria-label={`เลือก${roleLabel}จากทะเบียน`}
        disabled={!options.length}
        onChange={(event) => {
          const row = options.find((item) => String(item.id) === event.target.value)
          if (row) onPick(row)
        }}
      >
        <option value="">{options.length ? `เลือก${roleLabel}จากทะเบียน…` : `ยังไม่มี${roleLabel}ในทะเบียน`}</option>
        {options.map((row) => (
          <option key={row.id} value={row.id}>{row.label}{maskId(row.data?.idNo) ? ` · บัตร ${maskId(row.data.idNo)}` : ''}</option>
        ))}
      </select>
      <button type="button" className="ld-btn small" disabled={!personName(person) || busy} onClick={onSave}>
        {linked ? 'อัปเดตข้อมูลในทะเบียน' : 'เพิ่มคนนี้เข้าทะเบียน'}
      </button>
      <small>
        {linked
          ? `คัดข้อมูลมาจากทะเบียน (${linked.label}) — แก้ในแฟ้มนี้ไม่เปลี่ยนทะเบียนจนกว่าจะกดอัปเดต`
          : 'เลือกจากทะเบียนแล้วระบบคัดข้อมูลทั้งชุดมาใส่ ไม่ต้องพิมพ์ใหม่'}
      </small>
    </div>
  )
}

// ---------- ที่ตั้ง: จังหวัด → อำเภอ/เขต → ตำบล/แขวง (+ รหัสไปรษณีย์) ----------
// เจ้าของขอ 4 ธ.ค. 2569: เลือกจากรายการตามลำดับ และให้ระบบเติมรหัสไปรษณีย์ เพื่อกันพิมพ์ผิด (ตรรกะล้วนใน src/lib/placePicker.js)
// รายชื่อ (thaiGeo.json + thaiPostcodes.json) โหลดเมื่อเปิดฟอร์ม ไม่อยู่ในก้อนหลัก · โหลดไม่ได้ = ช่องพิมพ์เองแบบเดิม ฟอร์มไม่ค้าง
// ค่าที่เก็บไว้แต่ไม่อยู่ในรายการ (แฟ้มเก่าที่พิมพ์เอง) แสดงเป็นตัวเลือกแรกพร้อมคำเตือน ไม่ถูกลบหรือแก้เงียบ ๆ
// ชื่อที่ไม่มีในรายการ (เช่น ชื่อเก่าตามโฉนด) เลือก "พิมพ์เอง…" ท้ายรายการ — โหมดนี้จำเฉพาะตอนเปิดหน้าอยู่
// รหัสไปรษณีย์แก้เองได้ (บางที่อยู่ใช้รหัสต่างจากรหัสของตำบล) แต่หน้าจอเทียบกับรหัสของตำบลที่เลือกให้เห็นเสมอ
const SUB_LABEL = 'ตำบล / แขวง'
const DISTRICT_LABEL = 'อำเภอ / เขต'
const PICK_MANUAL = '__manual__'
const PICK_STORED = '__stored__'
let placeData = null
let placeDataReady = null

async function fetchPlaceData() {
  const [geo, zips] = await Promise.all([import('../lib/thaiGeo.json'), import('../lib/thaiPostcodes.json')])
  placeDataReady = { geo: geo.default, zips: zips.default, provinces: provinceOptions(geo.default) }
  return placeDataReady
}

function usePlaceData() {
  const [state, setState] = useState(() => (placeDataReady ? { status: 'ready', ...placeDataReady } : { status: 'loading' }))
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        if (!placeData) placeData = fetchPlaceData()
        const data = await placeData
        if (alive) setState((now) => (now.status === 'ready' ? now : { status: 'ready', ...data }))
      } catch {
        placeData = null // เปิดฟอร์มครั้งหน้าลองโหลดใหม่
        if (alive) setState({ status: 'failed' })
      }
    }
    load()
    return () => { alive = false }
  }, [])
  return state
}

function PlaceSelect({ label, selected, stored, options, disabled, placeholder, hint, hintKind, onPick }) {
  return (
    <Field label={label} hint={hint} hintKind={hintKind}>
      <select value={selected || (stored ? PICK_STORED : '')} disabled={disabled} onChange={(event) => onPick(event.target.value)}>
        {stored ? <option value={PICK_STORED}>{stored} (ไม่อยู่ในรายการ)</option> : null}
        <option value="">{placeholder}</option>
        {options.map((name) => <option key={name} value={name}>{name}</option>)}
        {disabled ? null : <option value={PICK_MANUAL}>พิมพ์เอง (ชื่อไม่มีในรายการ)…</option>}
      </select>
    </Field>
  )
}

// value = ก้อนที่มี province / amphoe / tambon (+ postcode) · onChange(ค่าที่เปลี่ยน) — ผู้เรียกรวมเข้าก้อนเอง
// source = เอกสารที่ใช้ตรวจชื่อเมื่อพิมพ์เอง (ทะเบียนบ้าน / โฉนด)
function PlacePicker({ value, onChange, withPostcode = false, source }) {
  const place = value || {}
  const data = usePlaceData()
  const [manual, setManual] = useState(false)
  const raw = (key) => String(place[key] ?? '').trim()

  // subject = ชั้นที่รหัสมาจาก ("ตำบลที่เลือก" หรือ "อำเภอที่เลือก" เมื่อทั้งอำเภอใช้รหัสเดียวและยังไม่ได้เลือกตำบล)
  const postcodeField = (expected, listMode, subject = 'ตำบลที่เลือก') => {
    if (!withPostcode) return null
    const [hint, kind] = {
      match: [`ตรงกับรหัสของ${subject}`, 'good'],
      missing: [`รหัสของ${subject}คือ ${expected}`, ''],
      differs: [`ไม่ตรงกับรหัสของ${subject} (${expected}) — ตรวจกับที่อยู่จริงอีกครั้ง`, 'bad'],
      format: ['รหัสไปรษณีย์เป็นตัวเลข 5 หลัก', 'bad'],
      empty: [listMode ? 'ระบบเติมให้เมื่อเลือกตำบล' : '', ''],
      unknown: ['', ''],
    }[postcodeStatus(expected, place.postcode)]
    return (
      <Field label="รหัสไปรษณีย์" hint={hint} hintKind={kind}>
        <TextInput value={place.postcode} onChange={(next) => onChange({ postcode: next })} inputMode="numeric" maxLength={5} />
      </Field>
    )
  }

  if (manual || data.status === 'failed') {
    const resolved = data.status === 'ready' ? resolvePlace(data.geo, place) : null
    const expected = resolved ? postcodeFor(data.zips, resolved.province, resolved.amphoe, resolved.tambon) : ''
    const bangkok = resolved?.province === BANGKOK_NAME
    // ชื่อที่พิมพ์เองตรงกับรายการถึงชั้นไหน รหัสที่เทียบให้ก็มาจากชั้นนั้น (ตำบลที่พิมพ์ไม่อยู่ในรายการ = รหัสของอำเภอ ถ้าทั้งอำเภอใช้รหัสเดียว)
    const subject = resolved?.tambon ? (bangkok ? 'แขวงนี้' : 'ตำบลนี้') : (bangkok ? 'เขตนี้' : 'อำเภอนี้')
    return (
      <>
        <Field label="จังหวัด"><TextInput value={place.province} onChange={(next) => onChange({ province: next })} /></Field>
        <Field label={DISTRICT_LABEL}><TextInput value={place.amphoe} onChange={(next) => onChange({ amphoe: next })} /></Field>
        <Field label={SUB_LABEL}><TextInput value={place.tambon} onChange={(next) => onChange({ tambon: next })} /></Field>
        {postcodeField(expected, false, subject)}
        <div className="ld-place-note">
          <span>{data.status === 'failed' ? 'โหลดรายชื่อจังหวัดไม่ได้ พิมพ์เองไปก่อน' : 'กำลังพิมพ์ชื่อเอง'} — ตรวจกับ{source}ให้ตรงทุกตัวอักษร</span>
          {data.status === 'ready' ? <button type="button" className="ld-link" onClick={() => setManual(false)}>กลับไปเลือกจากรายการ</button> : null}
        </div>
      </>
    )
  }

  if (data.status !== 'ready') {
    const waiting = (label, key) => (
      <Field label={label}>
        <select value="" disabled><option value="">{raw(key) || 'กำลังโหลดรายชื่อ…'}</option></select>
      </Field>
    )
    return <>{waiting('จังหวัด', 'province')}{waiting(DISTRICT_LABEL, 'amphoe')}{waiting(SUB_LABEL, 'tambon')}{postcodeField('', true)}</>
  }

  const resolved = resolvePlace(data.geo, place)
  const bangkok = resolved.province === BANGKOK_NAME
  const pick = (level) => (picked) => {
    if (picked === PICK_MANUAL) { setManual(true); return }
    if (picked === PICK_STORED) return
    onChange(placeChange(data.zips, resolved, level, picked, { withPostcode }))
  }
  const offHint = (key, parent, waitText) => {
    if (!resolved.offList[key]) return ['', '']
    return parent ? [`“${raw(key)}” ไม่อยู่ในรายการของ${parent} — เลือกใหม่จากรายการ`, 'bad'] : [waitText, '']
  }
  const [provinceHint, provinceKind] = resolved.offList.province ? [`“${raw('province')}” ไม่อยู่ในรายการ — เลือกจังหวัดจากรายการ`, 'bad'] : ['', '']
  const [amphoeHint, amphoeKind] = offHint('amphoe', resolved.province, 'เลือกจังหวัดจากรายการก่อน')
  const [tambonHint, tambonKind] = offHint('tambon', resolved.amphoe, 'เลือกอำเภอ / เขตจากรายการก่อน')
  return (
    <>
      <PlaceSelect
        label="จังหวัด" selected={resolved.province} stored={resolved.offList.province ? raw('province') : ''}
        options={data.provinces} placeholder="— เลือกจังหวัด —" hint={provinceHint} hintKind={provinceKind} onPick={pick('province')}
      />
      <PlaceSelect
        label={DISTRICT_LABEL} selected={resolved.amphoe} stored={resolved.offList.amphoe ? raw('amphoe') : ''}
        options={amphoeOptions(data.geo, resolved.province)} disabled={!resolved.province}
        placeholder={resolved.province ? (bangkok ? '— เลือกเขต —' : '— เลือกอำเภอ —') : 'เลือกจังหวัดก่อน'}
        hint={amphoeHint} hintKind={amphoeKind} onPick={pick('amphoe')}
      />
      <PlaceSelect
        label={SUB_LABEL} selected={resolved.tambon} stored={resolved.offList.tambon ? raw('tambon') : ''}
        options={tambonOptions(data.geo, resolved.province, resolved.amphoe)} disabled={!resolved.amphoe}
        placeholder={resolved.amphoe ? (bangkok ? '— เลือกแขวง —' : '— เลือกตำบล —') : 'เลือกอำเภอก่อน'}
        hint={tambonHint} hintKind={tambonKind} onPick={pick('tambon')}
      />
      {postcodeField(
        postcodeFor(data.zips, resolved.province, resolved.amphoe, resolved.tambon),
        true,
        resolved.tambon ? (bangkok ? 'แขวงที่เลือก' : 'ตำบลที่เลือก') : (bangkok ? 'เขตที่เลือก' : 'อำเภอที่เลือก'),
      )}
    </>
  )
}

// ---------- บุคคล ----------

function idHint(value) {
  const digits = idDigits(value)
  if (!digits.length) return ['ตัวเลข 13 หลักตามบัตร (มีขีดหรือไม่มีก็ได้)', '']
  if (digits.length !== 13) return [`ได้ ${digits.length} หลัก ต้องมี 13 หลัก`, 'bad']
  if (!isValidThaiId(digits)) return ['หลักสุดท้ายไม่ตรงกับเลขที่เหลือ — ดูจากบัตรอีกครั้ง', 'bad']
  return [`ถูกต้อง · ${formatThaiId(digits)}`, 'good']
}

// kind: seller = คู่สัญญา (มีสถานภาพสมรส) · buyer = คู่สัญญา + ผู้มอบอำนาจใน ท.ด.21 + บัญชีรับชำระ · attorney = ผู้รับมอบอำนาจ
function PersonFields({ value, onChange, kind, signDate }) {
  const p = value || {}
  const address = p.address || {}
  const bank = p.bank || {}
  const set = (key) => (next) => onChange({ ...p, [key]: next })
  const setAddress = (key) => (next) => onChange({ ...p, address: { ...address, [key]: next } })
  const patchAddress = (patch) => onChange({ ...p, address: { ...address, ...patch } })
  const setBank = (key) => (next) => onChange({ ...p, bank: { ...bank, [key]: next } })
  const [hint, hintKind] = idHint(p.idNo)
  const age = personAge(p, signDate)
  const forPoa = kind !== 'seller'
  const optional = kind === 'attorney' ? ' (ไม่บังคับ)' : ''
  return (
    <>
      <div className="ld-grid">
        <Field label="คำนำหน้า"><TextInput value={p.prefix} onChange={set('prefix')} list="ld-prefixes" placeholder="นาย / นาง / นางสาว" /></Field>
        <Field label="ชื่อ"><TextInput value={p.firstName} onChange={set('firstName')} /></Field>
        <Field label="นามสกุล"><TextInput value={p.lastName} onChange={set('lastName')} /></Field>
        <Field label="เลขบัตรประชาชน" hint={hint} hintKind={hintKind}>
          <TextInput value={p.idNo} onChange={set('idNo')} inputMode="numeric" maxLength={17} />
        </Field>
        <DateField label={`วันออกบัตร${optional}`} value={p.idIssueDate} onChange={set('idIssueDate')} />
        {p.idLifetime ? null : <DateField label={`วันบัตรหมดอายุ${optional}`} value={p.idExpiryDate} onChange={set('idExpiryDate')} />}
        <Field label="บัตรตลอดชีพ" as="div"><Check checked={p.idLifetime} onChange={set('idLifetime')} label="บัตรไม่มีวันหมดอายุ" /></Field>
        <DateField label="วันเกิด" value={p.birthDate} onChange={set('birthDate')} hint={age !== null ? `อายุ ${age} ปี ณ วันทำสัญญา` : ''} />
        <Field label="อายุ (เมื่อไม่ทราบวันเกิด)" hint={p.birthDate ? 'มีวันเกิดแล้ว ระบบคิดอายุจากวันเกิด' : ''}>
          <TextInput value={p.age} onChange={set('age')} inputMode="numeric" maxLength={3} />
        </Field>
        {forPoa ? (
          <>
            <Field label="เชื้อชาติ"><TextInput value={p.ethnicity} onChange={set('ethnicity')} /></Field>
            <Field label="สัญชาติ"><TextInput value={p.nationality} onChange={set('nationality')} /></Field>
            <Field label="ชื่อบิดา" wide><TextInput value={p.father} onChange={set('father')} /></Field>
            <Field label="ชื่อมารดา" wide><TextInput value={p.mother} onChange={set('mother')} /></Field>
          </>
        ) : null}
        {kind === 'seller' ? (
          <Field label="สถานภาพสมรส" hint="ใช้ตัดสินว่าต้องมีคู่สมรสให้ความยินยอมหรือไม่">
            <select value={p.maritalStatus || ''} onChange={(event) => set('maritalStatus')(event.target.value)}>
              <Options table={MARITAL_STATUS} empty="— เลือก —" />
            </select>
          </Field>
        ) : null}
        <Field label="เบอร์โทร (ไม่บังคับ)"><TextInput value={p.phone} onChange={set('phone')} inputMode="tel" /></Field>
      </div>
      <h3>ที่อยู่ตามทะเบียนบ้าน</h3>
      <div className="ld-grid">
        <Field label="บ้านเลขที่"><TextInput value={address.houseNo} onChange={setAddress('houseNo')} /></Field>
        <Field label="หมู่ที่"><TextInput value={address.moo} onChange={setAddress('moo')} inputMode="numeric" /></Field>
        <Field label="หมู่บ้าน / อาคาร"><TextInput value={address.village} onChange={setAddress('village')} /></Field>
        <Field label="ตรอก / ซอย"><TextInput value={address.soi} onChange={setAddress('soi')} /></Field>
        <Field label="ถนน"><TextInput value={address.road} onChange={setAddress('road')} /></Field>
        <PlacePicker value={address} onChange={patchAddress} withPostcode source="ทะเบียนบ้าน" />
      </div>
      {kind === 'buyer' ? (
        <>
          <h3>บัญชีรับชำระสินไถ่ (พิมพ์ในใบสรุปยอด)</h3>
          <div className="ld-grid">
            <Field label="ธนาคาร"><TextInput value={bank.name} onChange={setBank('name')} /></Field>
            <Field label="ชื่อบัญชี" wide><TextInput value={bank.accountName} onChange={setBank('accountName')} /></Field>
            <Field label="เลขที่บัญชี"><TextInput value={bank.accountNo} onChange={setBank('accountNo')} inputMode="numeric" /></Field>
          </div>
        </>
      ) : null}
    </>
  )
}

// ---------- โฉนด ----------

function DeedList({ deeds, onChange }) {
  const setField = (i, key) => (next) => onChange(deeds.map((deed, j) => (j === i ? { ...deed, [key]: next } : deed)))
  const patchDeed = (i) => (patch) => onChange(deeds.map((deed, j) => (j === i ? { ...deed, ...patch } : deed)))
  const add = () => {
    const last = deeds[deeds.length - 1] || {}
    onChange([...deeds, { ...emptyDeed(), tambon: last.tambon || '', amphoe: last.amphoe || '', province: last.province || '' }])
  }
  const remove = (i) => {
    const deed = deeds[i]
    const filled = Object.values(deed).some((v) => String(v || '').trim())
    if (filled && !window.confirm(`ลบโฉนดแปลงที่ ${i + 1}${deed.deedNo ? ` (เลขที่ ${deed.deedNo})` : ''} ออกจากแฟ้มนี้?`)) return
    onChange(deeds.filter((_, j) => j !== i))
  }
  return (
    <>
      {deeds.map((deed, i) => (
        <div className="ld-deed" key={i}>
          <div className="ld-deed-head">
            <span>{deeds.length > 1 ? `โฉนดแปลงที่ ${i + 1}` : 'โฉนด'}{areaSqw(deed) > 0 ? ` · ${areaText(deed)}` : ''}</span>
            {deeds.length > 1 ? <button type="button" className="ld-btn small danger" onClick={() => remove(i)}>ลบแปลงนี้</button> : null}
          </div>
          <div className="ld-grid">
            <Field label="โฉนดที่ดินเลขที่"><TextInput value={deed.deedNo} onChange={setField(i, 'deedNo')} inputMode="numeric" /></Field>
            <Field label="เลขที่ดิน"><TextInput value={deed.landNo} onChange={setField(i, 'landNo')} inputMode="numeric" /></Field>
            <Field label="หน้าสำรวจ"><TextInput value={deed.surveyPage} onChange={setField(i, 'surveyPage')} inputMode="numeric" /></Field>
            <Field label="ระวาง (ถ้ามี)"><TextInput value={deed.mapSheet} onChange={setField(i, 'mapSheet')} placeholder="เช่น 5036 IV 0000-00" /></Field>
            <Field label="ไร่"><TextInput value={deed.rai} onChange={setField(i, 'rai')} inputMode="decimal" /></Field>
            <Field label="งาน"><TextInput value={deed.ngan} onChange={setField(i, 'ngan')} inputMode="numeric" /></Field>
            <Field label="ตารางวา"><TextInput value={deed.wa} onChange={setField(i, 'wa')} inputMode="decimal" /></Field>
            <PlacePicker value={deed} onChange={patchDeed(i)} source="โฉนด" />
          </div>
        </div>
      ))}
      <button type="button" className="ld-btn small" onClick={add} disabled={deeds.length >= MAX_DEEDS}>+ เพิ่มโฉนดอีกแปลง</button>
    </>
  )
}

// ---------- เงิน ----------

function CalcBox({ k, feeToBuyer }) {
  if (!k?.ready) {
    return <div className="ld-calc"><div className="ld-calc-empty">ใส่ราคา อัตรา ระยะเวลา และเดือนที่ชำระล่วงหน้าให้ครบ เพื่อดูยอดที่ระบบคำนวณ</div></div>
  }
  const first = k.schedule[0]
  const last = k.schedule[k.schedule.length - 1]
  const rows = [
    ['สินไถ่ต่อเดือน', `${moneyText(k.monthly)} บาท`],
    ['สินไถ่ในสัญญา (ยอดไถ่คืน)', `${moneyText(k.redemption)} บาท`, true],
    k.prepaid > 0 ? [`ชำระล่วงหน้า ${k.prepaid} เดือน (หักวันทำสัญญา)`, `${moneyText(k.prepaidAmount)} บาท`] : null,
    k.brokerFee > 0 ? ['ค่านายหน้า', `${moneyText(k.brokerFee)} บาท`] : null,
    k.netBeforeLandOffice !== null ? ['ผู้ขายฝากได้รับก่อนหักค่าดำเนินการที่ดิน', `${moneyText(k.netBeforeLandOffice)} บาท`] : null,
    k.netToSeller !== null ? ['ผู้ขายฝากได้รับสุทธิ', `${moneyText(k.netToSeller)} บาท`, true] : null,
    ['งวดสินไถ่หลังวันทำสัญญา', `${k.installments} งวด${first ? ` · ${thaiDateShort(first.date)} ถึง ${thaiDateShort(last.date)}` : ''}`],
    k.endDate ? ['ครบกำหนดไถ่', thaiDateShort(k.endDate)] : null,
    feeToBuyer && k.effectiveAnnualRate !== null ? ['อัตรารวมค่านายหน้าที่ผู้ซื้อฝากได้', `ร้อยละ ${numberText(k.effectiveAnnualRate)} ต่อปี`] : null,
  ].filter(Boolean)
  return (
    <div className="ld-calc" aria-label="ยอดที่ระบบคำนวณ">
      {rows.map(([label, value, total]) => (
        <div key={label} className={total ? 'total' : ''}><span>{label}</span><b>{value}</b></div>
      ))}
    </div>
  )
}

function TermsFields({ terms, onChange, k, kind }) {
  const set = (key) => (next) => onChange({ ...terms, [key]: next })
  const clauses = terms.extraClauses || []
  const fireValue = terms.fireInsurance === true ? 'yes' : terms.fireInsurance === false ? 'no' : ''
  return (
    <>
      <div className="ld-grid">
        <Field label="ราคาขายฝาก (บาท)"><TextInput value={terms.price} onChange={set('price')} inputMode="decimal" placeholder="เช่น 1,500,000" /></Field>
        <Field label="สินไถ่ร้อยละต่อเดือน" hint={k.annualRate ? `= ร้อยละ ${numberText(k.annualRate)} ต่อปี (เพดาน 15)` : 'เพดานไม่เกินร้อยละ 15 ต่อปี'}>
          <TextInput value={terms.ratePerMonth} onChange={set('ratePerMonth')} inputMode="decimal" placeholder="เช่น 1.25" />
        </Field>
        <Field label="ระยะเวลา (เดือน)" hint={termText(terms.termMonths)}><TextInput value={terms.termMonths} onChange={set('termMonths')} inputMode="numeric" /></Field>
        <Field label="ชำระสินไถ่ล่วงหน้า (เดือน)" hint="ไม่มีให้ใส่ 0"><TextInput value={terms.prepaidMonths} onChange={set('prepaidMonths')} inputMode="numeric" /></Field>
        <Field label="ชำระเงินต้นได้หลัง (เดือน) · ข้อ 4" hint="ชำระได้ตั้งแต่วันทำสัญญาให้ใส่ 0"><TextInput value={terms.principalAfterMonths} onChange={set('principalAfterMonths')} inputMode="numeric" /></Field>
        <Field label="วิธีจ่ายค่าซื้อฝาก">
          <select value={terms.paymentMethod} onChange={(event) => set('paymentMethod')(event.target.value)}><Options table={PAYMENT_METHODS} /></select>
        </Field>
        <Field label="ค่านายหน้าคิดเป็น">
          <select value={terms.brokerFeeMode} onChange={(event) => set('brokerFeeMode')(event.target.value)}>
            <option value="percent">ร้อยละของราคาขายฝาก</option>
            <option value="amount">จำนวนเงิน (บาท)</option>
          </select>
        </Field>
        <Field label={terms.brokerFeeMode === 'amount' ? 'ค่านายหน้า (บาท)' : 'ค่านายหน้า (ร้อยละ)'} hint="ไม่มีให้เว้นว่าง">
          <TextInput value={terms.brokerFeeValue} onChange={set('brokerFeeValue')} inputMode="decimal" />
        </Field>
        <Field label="ค่าดำเนินการ ณ กรมที่ดิน (บาท)" hint="ยังไม่ทราบให้เว้นว่าง ใบสรุปยอดเว้นช่องไว้"><TextInput value={terms.landOfficeCost} onChange={set('landOfficeCost')} inputMode="decimal" /></Field>
        <Field label="ประกันอัคคีภัย (ข้อ 6)">
          <select value={fireValue} onChange={(event) => set('fireInsurance')(event.target.value === 'yes' ? true : event.target.value === 'no' ? false : null)}>
            <option value="">ตามสภาพทรัพย์ ({kind === 'building' ? 'มีสิ่งปลูกสร้าง = ใส่' : 'ที่ดิน = ไม่ใส่'})</option>
            <option value="yes">ใส่</option>
            <option value="no">ไม่ใส่</option>
          </select>
        </Field>
      </div>
      <div className="ld-checks">
        <Check checked={terms.halfMonthPayments} onChange={set('halfMonthPayments')} label="ให้ผู้ขายฝากแบ่งชำระสินไถ่ราย 15 วันได้ (ข้อ 5)" />
        <Check checked={terms.commonFee} onChange={set('commonFee')} label="ทรัพย์มีค่าส่วนกลาง (คอนโด หมู่บ้านจัดสรร) — ใส่ในข้อ 6 และข้อ 7" />
        <Check checked={terms.feeToBuyer} onChange={set('feeToBuyer')} label="ผู้ซื้อฝากได้รับค่านายหน้านี้เองหรือได้ส่วนแบ่ง (นับรวมในเพดานร้อยละ 15)" />
      </div>
      <h3>ข้อเพิ่มเติมท้ายสัญญา</h3>
      {clauses.map((text, i) => (
        <div className="ld-clause" key={i}>
          <Field label={`ข้อเพิ่มเติม ${i + 1}`}>
            <textarea value={text} onChange={(event) => onChange({ ...terms, extraClauses: clauses.map((x, j) => (j === i ? event.target.value : x)) })} />
          </Field>
          <button type="button" className="ld-btn small danger" onClick={() => onChange({ ...terms, extraClauses: clauses.filter((_, j) => j !== i) })}>ลบ</button>
        </div>
      ))}
      <button type="button" className="ld-btn small" disabled={clauses.length >= MAX_EXTRA_CLAUSES} onClick={() => onChange({ ...terms, extraClauses: [...clauses, ''] })}>+ เพิ่มข้อ</button>
      <CalcBox k={k} feeToBuyer={terms.feeToBuyer} />
    </>
  )
}

// ---------- ท.ด.21 ----------

function AmountsFields({ groups, amounts, onChange, k }) {
  const sum = (key) => groups.reduce((total, g) => total + (toSatang(g[key]) || 0), 0) / 100
  const set = (key, field) => (next) => onChange(setIn(amounts || {}, [key, field], next))
  return (
    <>
      <h3>ราคาและสินไถ่ของ ท.ด.21 แต่ละฉบับ</h3>
      <p className="ld-hint">โฉนดอยู่ {groups.length} กลุ่ม ระบบทำ ท.ด.21 {groups.length} ฉบับ — ใส่ยอดของแต่ละฉบับเอง (ระบบไม่แบ่งเงินให้) รวมกันต้องเท่ากับสัญญา</p>
      {groups.map((g, i) => (
        <div className="ld-deed" key={g.key}>
          <div className="ld-deed-head">
            <span>ฉบับที่ {i + 1}: ต.{g.tambon} อ.{g.amphoe} จ.{g.province} · โฉนด {g.deeds.map((d) => d.deedNo).filter(Boolean).join(', ')}</span>
          </div>
          <div className="ld-grid">
            <Field label="ราคาขายฝาก (บาท)"><TextInput value={amounts?.[g.key]?.price || ''} onChange={set(g.key, 'price')} inputMode="decimal" /></Field>
            <Field label="สินไถ่ (บาท)"><TextInput value={amounts?.[g.key]?.redemption || ''} onChange={set(g.key, 'redemption')} inputMode="decimal" /></Field>
          </div>
        </div>
      ))}
      {k.ready ? (
        <div className="ld-calc">
          <div><span>ราคารวมทุกฉบับ / ในสัญญา</span><b>{moneyText(sum('price')) || '0'} / {moneyText(k.price)} บาท</b></div>
          <div><span>สินไถ่รวมทุกฉบับ / ในสัญญา</span><b>{moneyText(sum('redemption')) || '0'} / {moneyText(k.redemption)} บาท</b></div>
        </div>
      ) : null}
    </>
  )
}

function WitnessInputs({ names, onChange, people, onSave, busy, prefix }) {
  const options = peopleOfRole(people, 'witness')
  const setName = (i, next) => onChange(names.map((name, j) => (j === i ? next : name)))
  return (
    <>
      <div className="ld-grid">
        {[0, 1].map((i) => (
          <Field key={i} as="div" label={`พยานคนที่ ${i + 1}`} wide>
            <TextInput value={names[i]} onChange={(next) => setName(i, next)} aria-label={`${prefix}พยานคนที่ ${i + 1}`} placeholder="คำนำหน้า ชื่อ นามสกุล" />
            {options.length ? (
              <select
                className="ld-select"
                value=""
                aria-label={`เลือก${prefix}พยานคนที่ ${i + 1} จากทะเบียน`}
                onChange={(event) => {
                  const row = options.find((item) => String(item.id) === event.target.value)
                  if (row) setName(i, row.label)
                }}
              >
                <option value="">เลือกจากทะเบียน…</option>
                {options.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
              </select>
            ) : null}
          </Field>
        ))}
      </div>
      {onSave ? (
        <p>
          <button type="button" className="ld-btn small" disabled={busy || !names.some((name) => String(name || '').trim())} onClick={() => onSave(names)}>
            บันทึกชื่อพยานเข้าทะเบียน
          </button>
        </p>
      ) : null}
    </>
  )
}

// ---------- ฟอร์มทั้งแฟ้ม ----------

export default function LandDocsEditor({ data, onData, c, gate, people, busy, onSavePerson, onSaveWitnesses }) {
  const k = gate.computed
  const bySection = messagesBySection(gate)
  const update = (path, value) => onData((current) => setIn(current, path, value))
  const signDate = c.contract.signDate
  const number = contractNumber(c)

  // เลือกคนจากทะเบียน: คัดข้อมูลทั้งชุดมาใส่แฟ้ม (สำเนา) · ถ้าช่องนี้มีคนอื่นอยู่แล้วถามก่อนแทนที่
  const pick = (path, idPath, row, currentPerson) => {
    const current = personName(currentPerson)
    if (current && current !== row.label && !window.confirm(`แทนที่ข้อมูลของ ${current} ด้วย ${row.label} จากทะเบียน?`)) return
    onData((d) => setIn(setIn(d, path, normalizePerson(row.data)), idPath, row.id))
  }
  // บันทึกคนนี้เข้าทะเบียน (หน้าแม่ผูกเลขในทะเบียนกลับเข้าแฟ้มที่ idPath)
  const saveToRegistry = (role, person, personId, idPath) => onSavePerson(role, person, personId, idPath)
  const changeKind = (kind) => onData((d) => {
    let next = setIn(d, ['property', 'kind'], kind)
    const note = String(d.property.conditionNote || '').trim()
    if (kind === 'tenant' && !note) next = setIn(next, ['property', 'conditionNote'], TENANT_NOTE_TEMPLATE)
    if (kind !== 'tenant' && note === TENANT_NOTE_TEMPLATE.trim()) next = setIn(next, ['property', 'conditionNote'], '')
    return next
  })
  const groups = data.poa.enabled ? poaGroupAmounts(c, k) : []

  return (
    <>
      <datalist id="ld-prefixes">{PREFIXES.map((prefix) => <option key={prefix} value={prefix} />)}</datalist>

      <Section id="contract" index={1} title="สัญญา" messages={bySection.contract}>
        <div className="ld-grid">
          <DateField label="วันทำสัญญา (วันไปจดทะเบียน)" value={data.contract.signDate} onChange={(v) => update(['contract', 'signDate'], v)} />
          <Field label="เลขลำดับสัญญา" hint={number ? `เลขที่สัญญา ${number}` : ''}>
            <TextInput value={data.contract.runningNo} onChange={(v) => update(['contract', 'runningNo'], v)} inputMode="numeric" />
          </Field>
          <Field label="สำนักงานที่ดินที่จะไปจดทะเบียน" wide>
            <TextInput value={data.contract.landOffice} onChange={(v) => update(['contract', 'landOffice'], v)} placeholder="เช่น สำนักงานที่ดินจังหวัด… สาขา…" />
          </Field>
          <Field label="สัญญาทำที่ (ถ้าไม่ใช่สำนักงานที่ดิน)" wide hint="เว้นว่าง = ใช้ชื่อสำนักงานที่ดิน">
            <TextInput value={data.contract.madeAt} onChange={(v) => update(['contract', 'madeAt'], v)} />
          </Field>
        </div>
      </Section>

      <Section id="seller" index={2} title="ผู้ขายฝาก (เจ้าของที่ดิน)" messages={bySection.seller}>
        <PersonFields kind="seller" value={data.seller} onChange={(v) => update(['seller'], v)} signDate={signDate} />
      </Section>

      <Section id="buyer" index={3} title="ผู้ซื้อฝาก (นายทุน)" messages={bySection.buyer}>
        <RegistryBar
          role="investor" people={people} personId={data.buyerPersonId} person={data.buyer} busy={busy}
          onPick={(row) => pick(['buyer'], ['buyerPersonId'], row, data.buyer)}
          onSave={() => saveToRegistry('investor', data.buyer, data.buyerPersonId, ['buyerPersonId'])}
        />
        <PersonFields kind="buyer" value={data.buyer} onChange={(v) => update(['buyer'], v)} signDate={signDate} />
      </Section>

      <Section id="property" index={4} title="ทรัพย์และโฉนด" messages={bySection.property}>
        <div className="ld-grid">
          <Field label="สภาพทรัพย์" hint="เลือกถ้อยคำข้อ 9 ของสัญญา (การส่งมอบเมื่อไม่ไถ่)">
            <select value={data.property.kind} onChange={(event) => changeKind(event.target.value)}><Options table={PROPERTY_KINDS} /></select>
          </Field>
          <Field label="การใช้ประโยชน์ขณะขายฝาก" hint="ใช้ตัดสินว่า พ.ร.บ.ขายฝาก 2562 ใช้กับดีลนี้หรือไม่" wide>
            <select value={data.property.use} onChange={(event) => update(['property', 'use'], event.target.value)}><Options table={PROPERTY_USES} empty="— เลือก —" /></select>
          </Field>
          {data.property.kind === 'building' ? (
            <Field label="สิ่งปลูกสร้าง" full hint="เช่น บ้านเดี่ยว 2 ชั้น จำนวน 1 หลัง บ้านเลขที่ …">
              <TextInput value={data.property.buildingText} onChange={(v) => update(['property', 'buildingText'], v)} />
            </Field>
          ) : null}
          <Field label="สภาพทรัพย์สิน (พิมพ์ใต้ข้อ 1 ของสัญญา · ไม่มีให้เว้นว่าง)" full>
            <textarea value={data.property.conditionNote} onChange={(event) => update(['property', 'conditionNote'], event.target.value)} />
          </Field>
        </div>
        <h3>โฉนด</h3>
        <DeedList deeds={data.property.deeds} onChange={(deeds) => update(['property', 'deeds'], deeds)} />
      </Section>

      <Section id="terms" index={5} title="เงินและเงื่อนไข" messages={bySection.terms}>
        <TermsFields terms={data.terms} onChange={(v) => update(['terms'], v)} k={k} kind={data.property.kind} />
      </Section>

      <Section id="witnesses" index={6} title="พยานในสัญญา" messages={bySection.witnesses}>
        <p className="ld-hint">ชื่อพิมพ์ในวงเล็บใต้ช่องลงชื่อพยาน · เว้นว่างได้ถ้าจะเขียนเองในวันทำสัญญา</p>
        <WitnessInputs names={data.witnesses} onChange={(v) => update(['witnesses'], v)} people={people} onSave={onSaveWitnesses} busy={busy} prefix="" />
      </Section>

      <Section id="poa" index={7} title="หนังสือมอบอำนาจ ท.ด.21" messages={bySection.poa}>
        <Check checked={data.poa.enabled} onChange={(v) => update(['poa', 'enabled'], v)} label="ผู้ซื้อฝากไม่ไปเอง — มอบอำนาจให้ผู้รับมอบอำนาจไปจดทะเบียนแทน (ทำ ท.ด.21)" />
        {data.poa.enabled ? (
          <div className="ld-sub">
            <h3>ผู้รับมอบอำนาจ</h3>
            <RegistryBar
              role="attorney" people={people} personId={data.poa.attorneyPersonId} person={data.poa.attorney} busy={busy}
              onPick={(row) => pick(['poa', 'attorney'], ['poa', 'attorneyPersonId'], row, data.poa.attorney)}
              onSave={() => saveToRegistry('attorney', data.poa.attorney, data.poa.attorneyPersonId, ['poa', 'attorneyPersonId'])}
            />
            <PersonFields kind="attorney" value={data.poa.attorney} onChange={(v) => update(['poa', 'attorney'], v)} signDate={signDate} />
            <h3>หนังสือมอบอำนาจ</h3>
            <div className="ld-grid">
              <Field label="เขียนที่" wide><TextInput value={data.poa.writtenAt} onChange={(v) => update(['poa', 'writtenAt'], v)} /></Field>
              <DateField label="วันที่ในหนังสือมอบอำนาจ" value={data.poa.date} onChange={(v) => update(['poa', 'date'], v)} hint="เว้นว่าง = ใช้วันทำสัญญา" />
              <Field label="โฉนดหลายแปลง" wide>
                <select value={data.poa.split} onChange={(event) => update(['poa', 'split'], event.target.value)}><Options table={POA_SPLIT} /></select>
              </Field>
            </div>
            {groups.length > 1 ? <AmountsFields groups={groups} amounts={data.poa.amounts} onChange={(v) => update(['poa', 'amounts'], v)} k={k} /> : null}
            <h3>พยานใน ท.ด.21</h3>
            <WitnessInputs names={data.poa.witnesses} onChange={(v) => update(['poa', 'witnesses'], v)} people={people} onSave={onSaveWitnesses} busy={busy} prefix="ท.ด.21 " />
          </div>
        ) : null}
      </Section>

      <Section id="note" index={8} title="บันทึกภายใน" messages={bySection.note}>
        <Field label="ไม่พิมพ์ลงเอกสาร — จดสิ่งที่ต้องตามหรือข้อตกลงที่ยังไม่ลงตัว" full>
          <textarea value={data.note} onChange={(event) => update(['note'], event.target.value)} />
        </Field>
      </Section>
    </>
  )
}

// ---------- ตรวจและพิมพ์ (หน้าแม่วางไว้นอกส่วนที่ล็อก: แฟ้มที่จดทะเบียนแล้วยังพิมพ์ซ้ำได้) ----------

export function CheckAndPrint({ c, gate, dirty, canSave, onPrint, onJump }) {
  const docs = printableDocs(c, gate)
  const [off, setOff] = useState({})
  const [showAll, setShowAll] = useState(false)
  const chosen = docs.filter((doc) => doc.enabled && !off[doc.key]).map((doc) => doc.key)
  const errors = gate.errors.map((item) => ({ ...item, level: 'error' }))
  const warnings = gate.warnings.map((item) => ({ ...item, level: 'warning' }))
  const shownErrors = showAll ? errors : errors.slice(0, 6)
  return (
    <section className="ld-section ld-print" id="ld-sec-print">
      <header>
        <h2>ตรวจและพิมพ์</h2>
        <div className="ld-counts">
          {errors.length ? <span className="ld-count error">ต้องแก้ {errors.length}</span> : <span className="ld-count ok">ผ่านด่านตรวจ</span>}
          {warnings.length ? <span className="ld-count warning">ควรตรวจ {warnings.length}</span> : null}
        </div>
      </header>
      {errors.length ? (
        <>
          <p className="ld-hint">ยังมีข้อที่ต้องแก้ {errors.length} ข้อ — สัญญา ใบสรุปยอด และ ท.ด.21 พิมพ์ได้เมื่อแก้ครบ (รายการเอกสารพิมพ์เป็นร่างไว้เตรียมของได้) · กดข้อความเพื่อไปที่หมวดนั้น</p>
          <Messages items={shownErrors} onJump={onJump} />
          {errors.length > 6 ? (
            <button type="button" className="ld-link" onClick={() => setShowAll((value) => !value)}>{showAll ? 'ย่อรายการ' : `ดูทั้งหมด ${errors.length} ข้อ`}</button>
          ) : null}
        </>
      ) : (
        <p className="ld-hint">ข้อมูลผ่านด่านตรวจของระบบแล้ว — ระบบตรวจรูปแบบ ตัวเลข และข้อกฎหมายที่รู้ แต่ไม่รู้ว่าข้อมูลตรงกับเอกสารจริงหรือไม่ ตรวจกับบัตรและโฉนดตัวจริงอีกครั้งก่อนไปสำนักงานที่ดิน</p>
      )}
      {warnings.length ? (
        <>
          <h3>ข้อที่ต้องตัดสินใจหรือตรวจเอง ({warnings.length})</h3>
          <Messages items={warnings} onJump={onJump} />
        </>
      ) : null}
      <h3>เลือกเอกสาร</h3>
      <div className="ld-docs">
        {docs.map((doc) => (
          <label key={doc.key} className={`ld-doc${doc.enabled ? '' : ' off'}`}>
            <input
              type="checkbox"
              checked={doc.enabled && !off[doc.key]}
              disabled={!doc.enabled}
              onChange={(event) => setOff((current) => ({ ...current, [doc.key]: !event.target.checked }))}
            />
            <span>
              <b>{doc.label}{doc.draft ? <span className="ld-tag">ร่าง</span> : null}</b>
              {doc.reason ? <small>{doc.reason}</small> : null}
            </span>
          </label>
        ))}
      </div>
      <div className="ld-print-actions">
        <button type="button" className="ld-btn primary" disabled={!chosen.length} onClick={() => onPrint(chosen)}>
          เปิดหน้าพิมพ์ ({chosen.length} รายการ)
        </button>
        <span className="ld-hint">
          เปิดเป็นหน้าต่างใหม่ — ตั้งค่าตอนพิมพ์: กระดาษ A4 · ขนาด 100% (ไม่ย่อให้พอดีหน้า) · ใช้ Chrome หรือ Edge
          {dirty && canSave ? ' · กดแล้วระบบบันทึกแฟ้มให้ด้วย' : ''}
        </span>
      </div>
    </section>
  )
}
