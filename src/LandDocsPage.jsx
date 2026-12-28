// หน้าแฟ้มเอกสารนิติกรรมที่ดิน (/land-docs) — ชุดขายฝาก และชุดจำนอง (เพิ่ม 28 ธ.ค. 2569): กรอกข้อมูลของดีลครั้งเดียว แล้วพิมพ์สัญญา ใบสรุปยอด ท.ด.21 และรายการเอกสาร
// ประเภทดีลอยู่ในข้อมูลของแฟ้ม (data.kind · แฟ้มเก่าที่ไม่มีค่านี้ = ขายฝาก) เลือกตอนเริ่มแฟ้มใหม่ เปลี่ยนภายหลังไม่ได้
// ข้อมูลอยู่ในตาราง land_doc_cases / land_doc_people ผ่าน /api/land-docs (server/land-docs.js · service role เท่านั้น · ไม่มีการลบ ใช้ที่เก็บแทน)
// ระหว่างกรอก ร่างถูกเก็บในเครื่องนี้ (localStorage) จนบันทึกขึ้นระบบสำเร็จ — เน็ตหลุดหรือปิดหน้าไม่ทำให้ข้อมูลหาย
// ข้อความตรวจทั้งหมดมาจาก validateKhaifak (src/lib/landDocs.js) / validateMortgage (src/lib/landDocsMortgage.js) ชุดเดียวกับตัวพิมพ์ — หน้านี้ไม่ตัดสินเอง
import React, { useEffect, useMemo, useRef, useState } from 'react'
import './landDocs.css'
import LandDocsEditor, { CheckAndPrint, sectionLabels } from './components/LandDocsEditor.jsx'
import MortgageEditor from './components/MortgageEditor.jsx'
import { CASE_STATUS, PERSON_ROLES } from './lib/landDocs.js'
import { DEAL_KINDS, caseKind, emptyLandDocCase, landDocCaseLabel, normalizeLandDocCase, validateLandDocCase } from './lib/landDocsKind.js'
import { openKhaifakPrint } from './lib/landDocsPrint.js'
import { openMortgagePrint } from './lib/landDocsMortgagePrint.js'
import { cleanText, personName } from './lib/thaiDocText.js'
import {
  archiveLandDocCase, archiveLandDocPerson, getLandDocCase, listLandDocs, saveLandDocCase, saveLandDocPerson, setLandDocCaseStatus,
} from './lib/landDocsApi.js'
import {
  DRAFT_PREFIX, bangkokTodayIso, caseListRow, caseSnapshot, clearDraft, draftDecision, maskId, messagesBySection,
  peopleOfRole, prefillFromLast, readDraft, setIn, stableStringify, witnessPersonData, writeDraft,
} from './lib/landDocsDraft.js'

const storage = (() => {
  try { return window.localStorage } catch { return null }
})()

const ROLE_ORDER = ['investor', 'attorney', 'witness']
const NEW_CASE = Object.freeze({ id: null, version: null, status: 'draft', archived_at: null, updated_at: null, label: '' })

function timeText(iso) {
  const date = new Date(iso || '')
  if (!iso || Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const metaOf = (row) => ({
  id: row.id, version: row.version, status: row.status, archived_at: row.archived_at || null, updated_at: row.updated_at, label: row.label,
})

// แฟ้มที่มีร่างค้างในเครื่องนี้ (ไว้ติดป้ายในรายการ) · 'new' = แฟ้มใหม่ที่ยังไม่ได้บันทึก
function localDraftIds() {
  const ids = new Set()
  try {
    for (let i = 0; i < (storage?.length || 0); i += 1) {
      const key = storage.key(i)
      if (key?.startsWith(DRAFT_PREFIX)) ids.add(key.slice(DRAFT_PREFIX.length))
    }
  } catch { /* ที่เก็บถูกบล็อก: ไม่มีป้าย */ }
  return ids
}

function setUrl(id) {
  const next = id ? `/land-docs?id=${id}` : '/land-docs'
  if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(window.history.state, '', next)
}

const upsertCaseRow = (list, row) => [caseListRow(row), ...list.filter((item) => item.id !== row.id)]
const upsertPersonRow = (list, row) => [...list.filter((item) => item.id !== row.id), row]

function Flash({ flash, onClose }) {
  if (!flash) return null
  return (
    <div className={`ld-banner ${flash.kind}`} role={flash.kind === 'error' ? 'alert' : 'status'}>
      <span>{flash.text}</span>
      <div>
        {flash.action ? (
          <button type="button" className="ld-btn small" onClick={() => { onClose(); flash.action.run() }}>{flash.action.label}</button>
        ) : null}
        <button type="button" className="ld-btn small" onClick={onClose}>ปิด</button>
      </div>
    </div>
  )
}

export default function LandDocsPage({ onBack }) {
  const [lists, setLists] = useState({ cases: [], people: [] })
  const [archived, setArchived] = useState(null)
  const [showArchived, setShowArchived] = useState(false)
  const [sideTab, setSideTab] = useState('cases')
  const [loading, setLoading] = useState(true)
  const [setupMissing, setSetupMissing] = useState(false)
  const [listError, setListError] = useState('')
  const [current, setCurrent] = useState(null) // null = ยังไม่ได้เปิดแฟ้ม · id null = แฟ้มใหม่ที่ยังไม่บันทึก
  const [data, setData] = useState(() => emptyLandDocCase())
  const [savedSnap, setSavedSnap] = useState(() => caseSnapshot(emptyLandDocCase()))
  const [busy, setBusy] = useState('')
  const [flash, setFlash] = useState(null)
  const [staleDraft, setStaleDraft] = useState(null)
  const [draftTick, setDraftTick] = useState(0)

  const today = bangkokTodayIso()
  const c = useMemo(() => normalizeLandDocCase(data), [data])
  const gate = useMemo(() => validateLandDocCase(c, { today }), [c, today])
  const mortgage = c.kind === 'mortgage'
  const snap = useMemo(() => stableStringify(c), [c])
  const dirty = Boolean(current) && snap !== savedSnap
  const readOnly = Boolean(current) && (current.status === 'registered' || Boolean(current.archived_at))
  const canSave = Boolean(current) && !readOnly && !setupMissing
  const drafts = useMemo(() => localDraftIds(), [draftTick, current, lists]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- ร่างในเครื่อง ----------
  const draftRef = useRef({ timer: null, pending: null, lastOk: true })
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty

  const flushDraft = () => {
    const ref = draftRef.current
    clearTimeout(ref.timer)
    ref.timer = null
    const pending = ref.pending
    ref.pending = null
    if (pending) ref.lastOk = writeDraft(storage, pending.caseId, pending)
    return ref.lastOk
  }
  const cancelDraft = () => {
    clearTimeout(draftRef.current.timer)
    draftRef.current.timer = null
    draftRef.current.pending = null
  }

  useEffect(() => {
    if (!current || readOnly) return
    if (dirty) {
      clearTimeout(draftRef.current.timer)
      draftRef.current.pending = { caseId: current.id, data, baseVersion: current.version ?? null }
      draftRef.current.timer = setTimeout(() => {
        flushDraft()
        setDraftTick((n) => n + 1)
      }, 500)
    } else if (!staleDraft) {
      cancelDraft()
      clearDraft(storage, current.id)
    }
  }, [data, current, dirty, readOnly, staleDraft]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onUnload = (event) => {
      // ร่างเขียนลงเครื่องไม่ได้ (ที่เก็บเต็ม/ถูกบล็อก) และยังมีการแก้ที่ไม่ได้บันทึก → ให้เบราว์เซอร์ถามก่อนปิด
      if (!flushDraft() && dirtyRef.current) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      flushDraft()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (flash?.kind !== 'ok') return undefined
    const timer = setTimeout(() => setFlash((value) => (value === flash ? null : value)), 4000)
    return () => clearTimeout(timer)
  }, [flash])

  // ---------- ข้อผิดพลาด ----------
  const handleError = (error, { onConflict } = {}) => {
    if (error?.missingTable) {
      setSetupMissing(true)
      setFlash({ kind: 'warn', text: error.message })
    } else if ((error?.conflict || error?.locked) && onConflict) {
      setFlash({ kind: 'error', text: error.message, action: { label: 'โหลดข้อมูลล่าสุด', run: onConflict } })
    } else {
      setFlash({ kind: 'error', text: error?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่' })
    }
  }

  // ---------- รายการ ----------
  const loadLists = async () => {
    try {
      const result = await listLandDocs()
      setLists(result)
      setListError('')
      setSetupMissing(false)
    } catch (error) {
      if (error?.missingTable) setSetupMissing(true)
      else setListError(error?.message || 'โหลดรายการแฟ้มไม่สำเร็จ')
    } finally {
      setLoading(false)
    }
  }

  const toggleArchived = async () => {
    if (showArchived) {
      setShowArchived(false)
      return
    }
    setShowArchived(true)
    try {
      setArchived(await listLandDocs({ archived: true }))
    } catch (error) {
      handleError(error)
    }
  }

  // ---------- เปิดแฟ้ม ----------
  // แฟ้มจากระบบ + ร่างในเครื่อง: ร่างที่ต่อจากรุ่นเดียวกันเปิดต่อเลย · ร่างที่เก่ากว่าการบันทึกล่าสุดให้เจ้าของเลือก
  const applyRow = (row) => {
    const serverData = normalizeLandDocCase(row.data)
    const meta = metaOf(row)
    const locked = meta.status === 'registered' || Boolean(meta.archived_at)
    const draft = readDraft(storage, row.id)
    const decision = draftDecision(draft, row)
    setCurrent(meta)
    setSavedSnap(caseSnapshot(serverData))
    setStaleDraft(null)
    if (decision === 'resume' && !locked) {
      setData(draft.data)
      return `เปิดต่อจากร่างที่แก้ค้างไว้ในเครื่องนี้ (${timeText(draft.savedAt)}) — ยังไม่ได้บันทึกขึ้นระบบ`
    }
    setData(serverData)
    if (decision === 'same') clearDraft(storage, row.id)
    else if (decision !== 'none') setStaleDraft({ ...draft, locked })
    return ''
  }

  const carriedNote = () => {
    if (!dirtyRef.current || !current) return ''
    return current.id
      ? `การแก้ของแฟ้มก่อนหน้า (${current.label || 'ไม่มีชื่อ'}) ยังไม่ได้บันทึก — เก็บเป็นร่างในเครื่องนี้แล้ว เปิดแฟ้มนั้นอีกครั้งเพื่อทำต่อ`
      : `แฟ้มใหม่ที่กรอกค้างไว้ยังไม่ได้บันทึก — เก็บเป็นร่างในเครื่องนี้แล้ว กด "แฟ้ม${DEAL_KINDS[c.kind]}ใหม่ (ยังไม่ได้บันทึก)" เพื่อทำต่อ`
  }

  const openCase = async (id, { keepDraft = true } = {}) => {
    const carried = current?.id === id ? '' : carriedNote()
    if (keepDraft) flushDraft()
    else cancelDraft()
    setFlash(null)
    setBusy('load')
    try {
      const row = await getLandDocCase(id)
      const note = applyRow(row)
      setUrl(row.id)
      setDraftTick((n) => n + 1)
      const text = [note, carried].filter(Boolean).join(' · ')
      if (text) setFlash({ kind: 'info', text })
    } catch (error) {
      handleError(error)
    } finally {
      setBusy('')
    }
  }

  const reloadCurrent = () => {
    if (current?.id) openCase(current.id)
  }

  useEffect(() => {
    loadLists()
    const id = Number(new URLSearchParams(window.location.search).get('id'))
    if (Number.isInteger(id) && id > 0) openCase(id)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- แฟ้มใหม่ ----------
  // kind = ประเภทของแฟ้มที่จะเริ่ม (ไม่ส่ง = เปิดร่างแฟ้มใหม่ที่ค้างอยู่ หรือขายฝาก)
  // ร่างแฟ้มใหม่ในเครื่องมีที่เดียว: ร่างค้างเป็นอีกประเภท = เปิดร่างนั้นก่อน ให้บันทึกหรือทิ้งเอง (ไม่ทิ้งข้อมูลที่กรอกไว้เงียบ ๆ)
  const startNewCase = async ({ carry = true, kind = null } = {}) => {
    const carried = carry && current?.id ? carriedNote() : ''
    flushDraft()
    setFlash(null)
    setStaleDraft(null)
    const draft = readDraft(storage, null)
    if (draft) {
      const draftKind = caseKind(draft.data)
      const other = kind && kind !== draftKind
      setCurrent(NEW_CASE)
      setSavedSnap(caseSnapshot(emptyLandDocCase(draftKind)))
      setData(draft.data)
      setUrl(null)
      setFlash({
        kind: other ? 'warn' : 'info',
        text: [
          other
            ? `มีร่างแฟ้ม${DEAL_KINDS[draftKind]}ใหม่ที่ยังไม่ได้บันทึกค้างอยู่ (แก้ล่าสุด ${timeText(draft.savedAt)}) — บันทึกแฟ้มนี้ หรือทิ้งร่างนี้ก่อน แล้วค่อยเริ่มแฟ้ม${DEAL_KINDS[kind]}ใหม่`
            : `เปิดร่างแฟ้มใหม่ที่ยังไม่ได้บันทึก (แก้ล่าสุด ${timeText(draft.savedAt)})`,
          carried,
        ].filter(Boolean).join(' · '),
        action: other
          ? { label: `ทิ้งร่างนี้แล้วเริ่มแฟ้ม${DEAL_KINDS[kind]}ใหม่`, run: () => discardNewCase({ restart: true, kind }) }
          : { label: 'ทิ้งร่างนี้แล้วเริ่มแฟ้มว่าง', run: () => discardNewCase({ restart: true, kind: draftKind }) },
      })
      return
    }
    const newKind = kind || 'khaifak'
    let base = emptyLandDocCase(newKind)
    let filled = []
    // คนของสำนักงาน (ผู้รับมอบอำนาจ พยาน) เติมจากแฟ้มล่าสุดประเภทไหนก็ได้ · ข้อมูลบริษัทผู้ให้กู้เติมจากแฟ้มจำนองล่าสุด
    const last = lists.cases[0]
    const lastMortgage = newKind === 'mortgage' ? lists.cases.find((row) => row.kind === 'mortgage') : null
    if ((last || lastMortgage) && !setupMissing) {
      setBusy('load')
      try {
        const lastData = last ? (await getLandDocCase(last.id)).data : null
        const companyData = !lastMortgage ? null : lastMortgage.id === last?.id ? lastData : (await getLandDocCase(lastMortgage.id)).data
        ;({ data: base, filled } = prefillFromLast(lastData, { kind: newKind, companyData }))
      } catch {
        // เติมจากแฟ้มล่าสุดไม่ได้: เริ่มจากแฟ้มว่าง
      }
      setBusy('')
    }
    setCurrent(NEW_CASE)
    setSavedSnap(caseSnapshot(base))
    setData(base)
    setUrl(null)
    const notes = []
    if (filled.length) notes.push(`เติมจากแฟ้มล่าสุดให้แล้ว: ${filled.join(' · ')} — ตรวจว่ายังใช้คนเดิม`)
    if (carried) notes.push(carried)
    if (notes.length) setFlash({ kind: 'info', text: notes.join(' · ') })
  }

  const discardNewCase = ({ restart = false, kind = null } = {}) => {
    const question = restart
      ? 'ทิ้งร่างแฟ้มใหม่นี้แล้วเริ่มแฟ้มว่าง? ข้อมูลที่กรอกไว้จะหายและกู้คืนไม่ได้'
      : 'ทิ้งแฟ้มใหม่ที่ยังไม่ได้บันทึก? ข้อมูลที่กรอกไว้จะหายและกู้คืนไม่ได้'
    if (!window.confirm(question)) return
    cancelDraft()
    clearDraft(storage, null)
    setCurrent(null)
    setData(emptyLandDocCase())
    setSavedSnap(caseSnapshot(emptyLandDocCase()))
    setFlash(null)
    setDraftTick((n) => n + 1)
    if (restart) startNewCase({ carry: false, kind })
  }

  const revert = () => {
    if (!current?.id) return
    if (!window.confirm('ทิ้งการแก้ที่ยังไม่ได้บันทึก แล้วกลับไปใช้ข้อมูลที่บันทึกไว้ในระบบ?')) return
    cancelDraft()
    clearDraft(storage, current.id)
    openCase(current.id, { keepDraft: false })
  }

  // ---------- บันทึก ----------
  const saveCase = async () => {
    if (!canSave || busy || !dirty) return null
    const wasNew = current.id === null
    setBusy('save')
    try {
      const row = await saveLandDocCase({ id: current.id, version: current.version, data })
      if (wasNew) {
        cancelDraft()
        clearDraft(storage, null)
      }
      clearDraft(storage, row.id)
      setCurrent(metaOf(row))
      setSavedSnap(caseSnapshot(row.data))
      setLists((value) => ({ ...value, cases: upsertCaseRow(value.cases, row) }))
      setUrl(row.id)
      setDraftTick((n) => n + 1)
      setFlash({ kind: 'ok', text: wasNew ? `สร้างแฟ้มแล้ว (เลขแฟ้ม ${row.id})` : `บันทึกแล้ว ${timeText(row.updated_at)}` })
      return row
    } catch (error) {
      handleError(error, { onConflict: reloadCurrent })
      return null
    } finally {
      setBusy('')
    }
  }

  const saveRef = useRef(saveCase)
  saveRef.current = saveCase
  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && String(event.key).toLowerCase() === 's') {
        event.preventDefault()
        saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const changeStatus = async (status) => {
    if (!current?.id || status === current.status) return
    if (dirty) {
      setFlash({ kind: 'warn', text: 'บันทึกหรือยกเลิกการแก้ก่อน แล้วค่อยเปลี่ยนสถานะ' })
      return
    }
    if (status === 'registered' && !window.confirm('ยืนยันว่าจดทะเบียนที่สำนักงานที่ดินเรียบร้อยแล้ว?\nแฟ้มจะถูกล็อกไม่ให้แก้ เพื่อให้ข้อมูลตรงกับเอกสารที่เซ็นไปแล้ว (ยังพิมพ์ซ้ำได้)')) return
    if (current.status === 'registered' && !window.confirm('ปลดล็อกแฟ้มที่จดทะเบียนแล้ว?\nถ้าแก้ข้อมูล เอกสารที่พิมพ์ใหม่จะไม่ตรงกับฉบับที่เซ็นไปแล้ว')) return
    if (status === 'cancelled' && !window.confirm('ทำเครื่องหมายว่าดีลนี้ไม่เกิด?\nข้อมูลยังอยู่ครบ เปลี่ยนกลับได้')) return
    setBusy('status')
    try {
      const row = await setLandDocCaseStatus({ id: current.id, version: current.version, status })
      setCurrent(metaOf(row))
      setSavedSnap(caseSnapshot(row.data))
      setLists((value) => ({ ...value, cases: upsertCaseRow(value.cases, row) }))
      setFlash({ kind: 'ok', text: `เปลี่ยนสถานะเป็น "${CASE_STATUS[row.status]}" แล้ว` })
    } catch (error) {
      handleError(error, { onConflict: reloadCurrent })
    } finally {
      setBusy('')
    }
  }

  const archiveCase = async (archive) => {
    if (!current?.id) return
    if (archive) {
      if (dirty) {
        setFlash({ kind: 'warn', text: 'บันทึกหรือยกเลิกการแก้ก่อน แล้วค่อยย้ายไปที่เก็บ' })
        return
      }
      if (!window.confirm('ย้ายแฟ้มนี้ไปที่เก็บ?\nข้อมูลไม่ถูกลบ ดูและกู้คืนได้จาก "ดูที่เก็บ" ในรายการแฟ้ม')) return
    }
    setBusy('archive')
    try {
      const row = await archiveLandDocCase(current.id, archive)
      setCurrent(metaOf(row))
      setLists((value) => ({
        ...value,
        cases: archive ? value.cases.filter((item) => item.id !== row.id) : upsertCaseRow(value.cases, row),
      }))
      setArchived((value) => value && {
        ...value,
        cases: archive ? upsertCaseRow(value.cases, row) : value.cases.filter((item) => item.id !== row.id),
      })
      setFlash({ kind: 'ok', text: archive ? 'ย้ายไปที่เก็บแล้ว — ข้อมูลยังอยู่ กู้คืนได้' : 'กู้คืนแฟ้มแล้ว' })
    } catch (error) {
      handleError(error)
    } finally {
      setBusy('')
    }
  }

  // ---------- ทะเบียนบุคคล ----------
  const savePerson = async (role, person, personId, idPath) => {
    if (!personName(person)) {
      setFlash({ kind: 'warn', text: 'ใส่ชื่อก่อนบันทึกเข้าทะเบียน' })
      return null
    }
    if (setupMissing) {
      setFlash({ kind: 'warn', text: 'ทะเบียนบุคคลใช้ได้หลังรัน supabase_land_docs.sql ใน Supabase' })
      return null
    }
    const existing = personId ? lists.people.find((row) => row.id === personId) : null
    if (existing && !window.confirm(`อัปเดตข้อมูลของ ${existing.label} ในทะเบียนด้วยข้อมูลในแฟ้มนี้?\nแฟ้มอื่นที่ใช้คนนี้ไปแล้วไม่เปลี่ยน`)) return null
    setBusy('person')
    try {
      const row = await saveLandDocPerson({ id: existing?.id ?? null, version: existing?.version ?? null, role, data: person })
      setLists((value) => ({ ...value, people: upsertPersonRow(value.people, row) }))
      if (idPath) setData((value) => setIn(value, idPath, row.id))
      setFlash({ kind: 'ok', text: existing ? `อัปเดต ${row.label} ในทะเบียนแล้ว` : `เพิ่ม ${row.label} เข้าทะเบียน${PERSON_ROLES[role]}แล้ว` })
      return row
    } catch (error) {
      if (error?.existing) {
        const twin = lists.people.find((row) => row.id === error.existing.id)
        setFlash({
          kind: 'warn',
          text: error.message,
          action: twin ? { label: `อัปเดต ${twin.label} ด้วยข้อมูลในแฟ้มนี้`, run: () => savePerson(role, person, twin.id, idPath) } : null,
        })
      } else {
        handleError(error, { onConflict: loadLists })
      }
      return null
    } finally {
      setBusy('')
    }
  }

  const saveWitnesses = async (names) => {
    if (setupMissing) {
      setFlash({ kind: 'warn', text: 'ทะเบียนบุคคลใช้ได้หลังรัน supabase_land_docs.sql ใน Supabase' })
      return
    }
    const known = new Set(peopleOfRole(lists.people, 'witness').map((row) => row.label))
    const fresh = [...new Set(names.map((name) => cleanText(name, 120)).filter(Boolean))].filter((name) => !known.has(name))
    if (!fresh.length) {
      setFlash({ kind: 'info', text: 'ชื่อพยานเหล่านี้อยู่ในทะเบียนแล้ว' })
      return
    }
    setBusy('person')
    const added = []
    try {
      for (const name of fresh) added.push(await saveLandDocPerson({ role: 'witness', data: witnessPersonData(name) }))
      setFlash({ kind: 'ok', text: `เพิ่มพยานเข้าทะเบียนแล้ว: ${added.map((row) => row.label).join(', ')}` })
    } catch (error) {
      handleError(error)
    } finally {
      if (added.length) setLists((value) => ({ ...value, people: added.reduce(upsertPersonRow, value.people) }))
      setBusy('')
    }
  }

  const archivePerson = async (person, archive) => {
    if (archive && !window.confirm(`ย้าย ${person.label} ออกจากรายชื่อ (ไปที่เก็บ)?\nแฟ้มที่ใช้คนนี้อยู่แล้วไม่เปลี่ยน · กู้คืนได้จาก "ดูที่เก็บ"`)) return
    setBusy('person')
    try {
      const row = await archiveLandDocPerson(person.id, archive)
      setLists((value) => ({ ...value, people: archive ? value.people.filter((item) => item.id !== row.id) : upsertPersonRow(value.people, row) }))
      setArchived((value) => value && {
        ...value,
        people: archive ? upsertPersonRow(value.people, row) : value.people.filter((item) => item.id !== row.id),
      })
      setFlash({ kind: 'ok', text: archive ? `ย้าย ${row.label} ไปที่เก็บแล้ว` : `กู้คืน ${row.label} แล้ว` })
    } catch (error) {
      handleError(error)
    } finally {
      setBusy('')
    }
  }

  // ---------- ร่างเก่ากว่าระบบ ----------
  const useLocalDraft = () => {
    setData(staleDraft.data)
    setStaleDraft(null)
    setFlash({ kind: 'info', text: 'ใช้ร่างในเครื่องแล้ว — ตรวจแล้วกดบันทึกเพื่อแทนข้อมูลในระบบ' })
  }
  const dropLocalDraft = () => {
    if (current) clearDraft(storage, current.id)
    setStaleDraft(null)
    setDraftTick((n) => n + 1)
  }

  // ---------- พิมพ์ ----------
  // เปิดหน้าต่างก่อน await ใด ๆ (เบราว์เซอร์บล็อก pop-up ที่ไม่ได้เปิดจากการกดโดยตรง) แล้วค่อยบันทึกแฟ้มให้ตรงกับที่พิมพ์
  const print = (docs) => {
    try {
      if (caseKind(data) === 'mortgage') openMortgagePrint(data, { docs, today })
      else openKhaifakPrint(data, { docs, today })
    } catch (error) {
      setFlash({ kind: 'error', text: error.message })
      return
    }
    if (dirty && canSave) saveCase()
  }

  const jump = (section) => {
    document.getElementById(`ld-sec-${section}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // ---------- หน้าจอ ----------
  const bySection = messagesBySection(gate)
  const sectionState = (key) => {
    const items = bySection[key] || []
    if (items.some((item) => item.level === 'error')) return 'error'
    if (items.some((item) => item.level === 'warning')) return 'warning'
    return ''
  }
  const visible = showArchived ? archived || { cases: [], people: [] } : lists
  const newDraftShown = !showArchived && ((current && current.id === null) || drafts.has('new'))
  // ประเภทของแฟ้มใหม่ที่ยังไม่บันทึก: เปิดอยู่ = ข้อมูลบนจอ · ไม่ได้เปิด = ร่างในเครื่อง
  const newDraftKind = current && current.id === null ? c.kind : caseKind(readDraft(storage, null)?.data)

  let statusLine = ''
  if (current) {
    if (current.id === null) {
      statusLine = setupMissing
        ? 'โหมดในเครื่อง — ร่างเก็บในเครื่องนี้เท่านั้น ยังบันทึกขึ้นระบบไม่ได้'
        : `ยังไม่ได้บันทึกขึ้นระบบ${dirty ? ' — ร่างเก็บในเครื่องนี้ระหว่างกรอก' : ''}`
    } else {
      statusLine = `${CASE_STATUS[current.status] || current.status} · ${dirty ? 'มีการแก้ที่ยังไม่บันทึก' : `บันทึกล่าสุด ${timeText(current.updated_at)}`}`
    }
  }

  return (
    <main className="ld-shell">
      <header className="ld-header">
        <div>
          <button type="button" className="ld-link" onClick={onBack}>← กลับหน้าหลัก</button>
          <h1>เอกสารที่ดิน</h1>
          <p>ชุดขายฝาก และชุดจำนอง · กรอกข้อมูลของดีลครั้งเดียว ระบบทำสัญญา ใบสรุปยอด ท.ด.21 และรายการเอกสาร จากข้อมูลชุดเดียวกัน แล้วตรวจก่อนพิมพ์</p>
        </div>
      </header>

      {setupMissing ? (
        <div className="ld-banner warn">
          <span>
            ยังไม่ได้ติดตั้งตารางของแฟ้มเอกสารที่ดิน — รันไฟล์ <code>supabase_land_docs.sql</code> ใน Supabase (SQL Editor) หนึ่งครั้ง
            ระหว่างนี้กรอกและพิมพ์ได้ แต่ข้อมูลเก็บเป็นร่างในเครื่องนี้เท่านั้น และยังใช้ทะเบียนบุคคลไม่ได้
          </span>
        </div>
      ) : null}
      {listError ? (
        <div className="ld-banner error">
          <span>{listError}</span>
          <div><button type="button" className="ld-btn small" onClick={loadLists}>ลองใหม่</button></div>
        </div>
      ) : null}

      <div className="ld-layout">
        <aside className="ld-side" aria-label="รายการแฟ้มและทะเบียนบุคคล">
          <div className="ld-tabs">
            <button type="button" className={sideTab === 'cases' ? 'active' : ''} onClick={() => setSideTab('cases')}>
              แฟ้ม ({visible.cases.length})
            </button>
            <button type="button" className={sideTab === 'people' ? 'active' : ''} onClick={() => setSideTab('people')}>
              ทะเบียนบุคคล ({visible.people.length})
            </button>
          </div>
          <div className="ld-side-tools">
            {sideTab === 'cases' && !showArchived ? (
              <div className="ld-new-buttons">
                <button type="button" className="ld-btn small primary" onClick={() => startNewCase({ kind: 'khaifak' })} disabled={Boolean(busy)}>+ แฟ้มขายฝากใหม่</button>
                <button type="button" className="ld-btn small primary" onClick={() => startNewCase({ kind: 'mortgage' })} disabled={Boolean(busy)}>+ แฟ้มจำนองใหม่</button>
              </div>
            ) : (
              <span className="ld-muted">{showArchived ? 'รายการในที่เก็บ (ไม่ถูกลบ)' : 'เพิ่มคนจากในแฟ้ม'}</span>
            )}
            {!setupMissing ? (
              <button type="button" className="ld-link" onClick={toggleArchived}>{showArchived ? 'กลับรายการปัจจุบัน' : 'ดูที่เก็บ'}</button>
            ) : null}
          </div>
          <div className="ld-side-list">
            {sideTab === 'cases' ? (
              <>
                {newDraftShown ? (
                  <button type="button" className={`ld-row draft${current && current.id === null ? ' selected' : ''}`} onClick={() => startNewCase()} disabled={Boolean(busy)}>
                    <strong>แฟ้ม{DEAL_KINDS[newDraftKind]}ใหม่ (ยังไม่ได้บันทึก)</strong>
                    <small><span className="ld-chip" data-status="unsaved">ร่างในเครื่องนี้</span></small>
                  </button>
                ) : null}
                {loading ? <div className="ld-empty">กำลังโหลด…</div> : null}
                {!loading && !visible.cases.length && !newDraftShown ? (
                  <div className="ld-empty">
                    {showArchived ? 'ไม่มีแฟ้มในที่เก็บ' : setupMissing ? 'รายการแฟ้มใช้ได้หลังติดตั้งตาราง' : 'ยังไม่มีแฟ้ม — กด "+ แฟ้มขายฝากใหม่" หรือ "+ แฟ้มจำนองใหม่" เพื่อเริ่ม'}
                  </div>
                ) : null}
                {visible.cases.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    className={`ld-row${current?.id === row.id ? ' selected' : ''}${drafts.has(String(row.id)) ? ' draft' : ''}`}
                    onClick={() => openCase(row.id)}
                    disabled={Boolean(busy)}
                  >
                    <strong>{row.label || `แฟ้มเลขที่ ${row.id}`}</strong>
                    <small>
                      <span className="ld-chip" data-status={row.status}>{CASE_STATUS[row.status] || row.status}</span>
                      {drafts.has(String(row.id)) ? <span className="ld-chip" data-status="unsaved">มีการแก้ที่ยังไม่บันทึก</span> : null}
                      แก้ล่าสุด {timeText(row.updated_at)}
                    </small>
                  </button>
                ))}
              </>
            ) : (
              <>
                {!visible.people.length ? (
                  <div className="ld-empty">
                    {showArchived
                      ? 'ไม่มีรายชื่อในที่เก็บ'
                      : 'ยังไม่มีรายชื่อ — ในแฟ้ม กด "เพิ่มคนนี้เข้าทะเบียน" ที่หมวดผู้ซื้อฝากหรือผู้รับมอบอำนาจ ครั้งต่อไปเลือกจากรายชื่อได้เลยไม่ต้องพิมพ์ใหม่'}
                  </div>
                ) : null}
                {ROLE_ORDER.map((role) => {
                  const rows = peopleOfRole(visible.people, role)
                  if (!rows.length) return null
                  return (
                    <div key={role}>
                      <div className="ld-group-title">{PERSON_ROLES[role]} ({rows.length})</div>
                      {rows.map((row) => (
                        <div key={row.id} className="ld-person-row">
                          <span>
                            <b>{row.label}</b>
                            {maskId(row.data?.idNo) ? <small className="ld-muted">บัตร {maskId(row.data.idNo)}</small> : null}
                          </span>
                          <button type="button" className="ld-btn small" onClick={() => archivePerson(row, !showArchived)} disabled={Boolean(busy)}>
                            {showArchived ? 'กู้คืน' : 'ย้ายไปที่เก็บ'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )
                })}
                {!showArchived && visible.people.length ? (
                  <p className="ld-hint" style={{ padding: '8px 12px' }}>
                    แก้ข้อมูลในทะเบียน: เปิดแฟ้มที่ใช้คนนั้น แก้ในหมวดของเขา แล้วกด "อัปเดตข้อมูลในทะเบียน"
                  </p>
                ) : null}
              </>
            )}
          </div>
        </aside>

        <div className="ld-main">
          {!current ? (
            <>
              <Flash flash={flash} onClose={() => setFlash(null)} />
              <section className="ld-section">
                <header><h2>เริ่มจากตรงไหน</h2></header>
                <ol className="ld-steps">
                  <li>เริ่มแฟ้มขายฝากหรือแฟ้มจำนองใหม่ หรือเลือกแฟ้มเดิมจากรายการด้านซ้าย</li>
                  <li>กรอกทีละหมวด — ข้อที่ต้องแก้ขึ้นในหมวดนั้นทันที และรวมไว้ในกล่อง "ตรวจและพิมพ์" ท้ายหน้า</li>
                  <li>คนที่ใช้ซ้ำ (นายทุน ผู้รับมอบอำนาจ พยาน) บันทึกเข้าทะเบียนครั้งเดียว ครั้งต่อไปเลือกจากรายชื่อ</li>
                  <li>ผ่านด่านตรวจแล้วเลือกเอกสาร กดเปิดหน้าพิมพ์ ตรวจทุกหน้าก่อนพิมพ์จริง</li>
                </ol>
                <div className="ld-new-buttons">
                  <button type="button" className="ld-btn primary" onClick={() => startNewCase({ kind: 'khaifak' })} disabled={Boolean(busy)}>+ เริ่มแฟ้มขายฝากใหม่</button>
                  <button type="button" className="ld-btn primary" onClick={() => startNewCase({ kind: 'mortgage' })} disabled={Boolean(busy)}>+ เริ่มแฟ้มจำนองใหม่</button>
                </div>
              </section>
            </>
          ) : (
            <>
              <div className="ld-bar">
                <div className="ld-bar-title">
                  <strong>{current.id ? landDocCaseLabel(c) : `แฟ้มใหม่ · ${landDocCaseLabel(c)}`}</strong>
                  <small>{statusLine}</small>
                </div>
                <div className="ld-counts">
                  {gate.errors.length
                    ? <button type="button" className="ld-count error" onClick={() => jump('print')}>ต้องแก้ {gate.errors.length}</button>
                    : <span className="ld-count ok">ผ่านด่านตรวจ</span>}
                  {gate.warnings.length
                    ? <button type="button" className="ld-count warning" onClick={() => jump('print')}>ควรตรวจ {gate.warnings.length}</button>
                    : null}
                </div>
                {current.id ? (
                  <select
                    className="ld-select"
                    aria-label="สถานะแฟ้ม"
                    value={current.status}
                    onChange={(event) => changeStatus(event.target.value)}
                    disabled={Boolean(busy) || Boolean(current.archived_at) || setupMissing}
                  >
                    {Object.entries(CASE_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                ) : null}
                {canSave ? (
                  <button type="button" className="ld-btn primary" onClick={saveCase} disabled={!dirty || Boolean(busy)} title="Ctrl+S">
                    {busy === 'save' ? 'กำลังบันทึก…' : dirty ? 'บันทึก' : 'บันทึกแล้ว'}
                  </button>
                ) : null}
                {dirty && current.id && !readOnly ? (
                  <button type="button" className="ld-btn small" onClick={revert} disabled={Boolean(busy)}>ยกเลิกการแก้</button>
                ) : null}
                {current.id === null ? (
                  <button type="button" className="ld-btn small danger" onClick={() => discardNewCase()} disabled={Boolean(busy)}>ทิ้งแฟ้มนี้</button>
                ) : null}
                {current.id && !current.archived_at ? (
                  <button type="button" className="ld-btn small" onClick={() => archiveCase(true)} disabled={Boolean(busy)}>ย้ายไปที่เก็บ</button>
                ) : null}
                <nav className="ld-jump" aria-label="ไปที่หมวด">
                  {Object.entries(sectionLabels(c)).map(([key, label]) => (
                    <button key={key} type="button" data-state={sectionState(key)} onClick={() => jump(key)}>{label}</button>
                  ))}
                  <button type="button" onClick={() => jump('print')}>ตรวจและพิมพ์</button>
                </nav>
                <Flash flash={flash} onClose={() => setFlash(null)} />
              </div>

              {staleDraft ? (
                <div className="ld-banner warn">
                  <span>
                    {staleDraft.locked
                      ? `มีร่างในเครื่องนี้ที่แก้ไว้เมื่อ ${timeText(staleDraft.savedAt)} แต่แฟ้มนี้${current.archived_at ? 'อยู่ในที่เก็บ' : 'จดทะเบียนแล้ว'} จึงใช้ร่างนั้นไม่ได้`
                      : `มีร่างในเครื่องนี้ที่แก้ไว้เมื่อ ${timeText(staleDraft.savedAt)} แต่แฟ้มในระบบถูกบันทึกจากที่อื่นหลังจากนั้น (${timeText(current.updated_at)}) — เลือกว่าจะใช้ข้อมูลชุดไหน`}
                  </span>
                  <div>
                    {!staleDraft.locked ? <button type="button" className="ld-btn small" onClick={useLocalDraft}>ใช้ร่างในเครื่องนี้</button> : null}
                    <button type="button" className="ld-btn small" onClick={dropLocalDraft}>{staleDraft.locked ? 'ทิ้งร่าง' : 'ใช้ข้อมูลในระบบ (ทิ้งร่าง)'}</button>
                  </div>
                </div>
              ) : null}
              {current.archived_at ? (
                <div className="ld-banner warn">
                  <span>แฟ้มนี้อยู่ในที่เก็บ (ย้ายเมื่อ {timeText(current.archived_at)}) — ดูและพิมพ์ได้ แก้ไม่ได้จนกว่าจะกู้คืน</span>
                  <div><button type="button" className="ld-btn small" onClick={() => archiveCase(false)} disabled={Boolean(busy)}>กู้คืน</button></div>
                </div>
              ) : current.status === 'registered' ? (
                <div className="ld-banner ok">
                  <span>จดทะเบียนแล้ว — ข้อมูลถูกล็อกให้ตรงกับเอกสารที่เซ็นไปแล้ว พิมพ์ซ้ำได้ · ถ้าจำเป็นต้องแก้ เปลี่ยนสถานะกลับเป็น "{CASE_STATUS.draft}"</span>
                </div>
              ) : null}

              <fieldset className="ld-fieldset" disabled={readOnly}>
                {mortgage ? (
                  <MortgageEditor
                    data={data}
                    onData={setData}
                    c={c}
                    gate={gate}
                    people={lists.people}
                    busy={Boolean(busy)}
                    onSavePerson={savePerson}
                    onSaveWitnesses={saveWitnesses}
                  />
                ) : (
                  <LandDocsEditor
                    data={data}
                    onData={setData}
                    c={c}
                    gate={gate}
                    people={lists.people}
                    busy={Boolean(busy)}
                    onSavePerson={savePerson}
                    onSaveWitnesses={saveWitnesses}
                  />
                )}
              </fieldset>
              <CheckAndPrint c={c} gate={gate} dirty={dirty} canSave={canSave} onPrint={print} onJump={jump} />
            </>
          )}
        </div>
      </div>
    </main>
  )
}
