// แผง "ตัวเลขนโยบาย" ของหน้าประเมิน (ชุด 2 · 7 ธ.ค. 2569)
// เจ้าของแก้ตัวเลขของบริษัท (อัตราบังคับขายตั้งต้น · ตัวคูณ/เพดาน LTV ตามกลุ่มความเสี่ยง · กรอบวงเงิน · สมมติฐานค่าใช้จ่ายขาย)
// แล้ว "ประกาศเป็นรุ่นใหม่" ลงตาราง valuation_policy_versions ผ่าน /api/valuation-policy — รุ่นเก่าไม่ถูกเขียนทับ ไม่ลบ
// กติกา: ตัวเลขภาษี/กฎหมาย (ค่าโอน ภาษีธุรกิจเฉพาะ อากร หัก ณ ที่จ่าย เพดานดอกเบี้ย) อยู่ในโค้ด ไม่แก้ที่นี่ · หน้า /assess สาธารณะใช้ค่าในโค้ด
// · รายการที่บันทึกแล้วจดรุ่นที่ใช้ไว้กับรายการ ไม่เปลี่ยนตามรุ่นใหม่ · ช่องกรอกเป็นสเกลที่คนอ่าน (ร้อยละ) แปลงเป็นสัดส่วนตอนเก็บ (toDisplayValue/fromDisplayValue)
// · ตัวตรวจทั้งหมดอยู่ใน valuationPolicy.js (normalizePolicyNumbers · validatePublishBody ฝั่งเซิร์ฟเวอร์ตรวจซ้ำ) แผงนี้แค่แสดงผล
import React, { useEffect, useMemo, useState } from 'react'
import { BRAND } from '../lib/config.js'
import { withAlpha } from '../lib/theme.js'
import { showToast } from '../lib/toast.js'
import { PROPERTY_SUBTYPES } from '../lib/valuationOptions.js'
import {
  POLICY_GROUPS, POLICY_FIELDS, DEFAULT_POLICY_NUMBERS, CODE_POLICY, NOTE_MIN, NOTE_MAX, EDITED_BY_MAX,
  toDisplayValue, fromDisplayValue, formatPolicyValue, normalizePolicyNumbers, policyDiff, policyAlert, policySourceText, policyFromRow,
  getPolicyValue, setPolicyValue,
} from '../lib/valuationPolicy.js'
import { publishValuationPolicy, fetchPolicyVersion } from '../lib/valuationPolicyApi.js'

// อ่าน/เขียนตามเส้นทางของช่องด้วยตัวเดียวกับไลบรารี (ชื่อประเภทย่อยมีจุด เช่น "น.ส.3" split('.') เองไม่ได้)
const getPath = getPolicyValue
const setPath = setPolicyValue
const draftFrom = (numbers) => Object.fromEntries(POLICY_FIELDS.map((f) => [f.path, toDisplayValue(f, getPath(numbers, f.path))]))
const unitOf = (field) => (field.kind === 'ratio' || field.kind === 'pct' ? '%' : field.kind === 'int' ? 'ปี' : '')
const rangeText = (field) => {
  if (field.kind === 'choice') return ''
  const lo = field.min != null ? toDisplayValue(field, field.min) : null
  const hi = field.max != null ? toDisplayValue(field, field.max) : null
  if (lo == null && hi == null) return ''
  return `ช่วง ${lo ?? '…'}–${hi ?? '…'}${unitOf(field)}`
}
// ประเภทย่อยทั้งหมดของฟอร์ม (รูปของ PROPERTY_SUBTYPES อาจเป็น {ประเภท: [ย่อย]} หรือรายการ) ไว้บอกว่าประเภทไหนใช้อัตราสำรอง
const allSubtypes = () => {
  const raw = Array.isArray(PROPERTY_SUBTYPES) ? PROPERTY_SUBTYPES : Object.values(PROPERTY_SUBTYPES || {}).flat()
  return raw.map((s) => (s && typeof s === 'object' ? s.value ?? s.label ?? '' : String(s))).filter(Boolean)
}
const shortDate = (iso) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })
}

const ALERT_STYLE = {
  ok: { border: BRAND.teal, bg: withAlpha(BRAND.teal, '14'), text: BRAND.textPri },
  info: { border: BRAND.gold, bg: withAlpha(BRAND.gold, '14'), text: BRAND.textPri },
  warn: { border: BRAND.orange, bg: withAlpha(BRAND.orange, '14'), text: BRAND.textPri },
  danger: { border: 'var(--ax-c-ef4444)', bg: withAlpha(BRAND.pink, '14'), text: BRAND.textPri },
}
const S = {
  card: { background: BRAND.bgCard, border: `1px solid ${BRAND.border}`, borderRadius: 12, padding: 18 },
  h: { fontWeight: 800, fontSize: 15, color: BRAND.textPri, margin: 0 },
  sub: { fontSize: 12, color: BRAND.textSec, lineHeight: 1.6 },
  label: { fontSize: 12, color: BRAND.textSec, display: 'block', marginBottom: 4 },
  input: { width: '100%', boxSizing: 'border-box', background: 'var(--ax-c-r255-255-255-a60)', border: `1px solid ${BRAND.border}`, borderRadius: 8, color: BRAND.textPri, fontSize: 13, padding: '8px 10px', outline: 'none' },
  meta: { fontSize: 11, color: BRAND.textMut, marginTop: 4, lineHeight: 1.5 },
  bad: { fontSize: 11, color: 'var(--ax-c-fca5a5)', marginTop: 4, lineHeight: 1.5 },
  btn: { padding: '8px 14px', borderRadius: 8, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 12, cursor: 'pointer', fontWeight: 600 },
  primary: { padding: '10px 18px', borderRadius: 8, border: 'none', background: BRAND.gold, color: 'var(--ax-c-000)', fontSize: 13, cursor: 'pointer', fontWeight: 700 },
  chip: { display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11, border: `1px solid ${BRAND.border}`, color: BRAND.textSec },
}

// props: policy = นโยบายปัจจุบัน (จาก fetchValuationPolicy) · status = 'loading'|'ready'|'blocked' · history = รายการรุ่น (ไม่มีตัวเลข)
//        onPublished(policy) = หน้าแม่สลับไปใช้รุ่นใหม่ทันที · onRetry() = โหลดใหม่
export default function ValuationPolicyPanel({ policy = CODE_POLICY, status = 'loading', history = [], onPublished, onRetry }) {
  const [draft, setDraft] = useState(() => draftFrom(policy.numbers))
  const [dirty, setDirty] = useState(false)
  // ช่องที่คนพิมพ์เอง (คงไว้เมื่อรุ่นปัจจุบันเปลี่ยนระหว่างแก้) · baseChanged = รุ่นที่ร่างนี้ยึดเปลี่ยนไปแล้ว เตือนค้างจนยกเลิก/ประกาศ
  const [editedPaths, setEditedPaths] = useState(() => new Set())
  const [baseChanged, setBaseChanged] = useState(false)
  const [seenKey, setSeenKey] = useState(`${policy.source}:${policy.version}`)
  const [note, setNote] = useState('')
  const [editedBy, setEditedBy] = useState('')
  const [publishing, setPublishing] = useState(false)
  const [publishError, setPublishError] = useState('')
  const [serverProblems, setServerProblems] = useState([])
  const [viewed, setViewed] = useState(null)
  const [viewLoading, setViewLoading] = useState(0)

  // รุ่นปัจจุบันเปลี่ยน (โหลดเสร็จ/ประกาศใหม่/โหลดรุ่นล่าสุด): ยังไม่ได้แก้ = ตามรุ่นใหม่ทั้งร่าง
  // แก้อยู่ = ช่องที่พิมพ์เองคงไว้ ช่องที่ยังไม่แตะตามรุ่นใหม่ (ไม่งั้นประกาศแล้วช่องที่ไม่ได้แตะถอยกลับไปเป็นค่ารุ่นเก่า/ค่าในโค้ดเงียบ ๆ)
  // และเตือนค้างไว้จนกว่าจะยกเลิกหรือประกาศ (รีวิว 7 ธ.ค. 2569 ข้อ 2/9: เดิมเตือนแค่เฟรมเดียว)
  const policyKey = `${policy.source}:${policy.version}`
  useEffect(() => {
    if (policyKey === seenKey) return
    setSeenKey(policyKey)
    if (!dirty) { setDraft(draftFrom(policy.numbers)); return }
    setDraft((prev) => {
      const fresh = draftFrom(policy.numbers)
      for (const path of editedPaths) if (path in prev) fresh[path] = prev[path]
      return fresh
    })
    setBaseChanged(true)
  }, [policyKey, seenKey, dirty, policy.numbers, editedPaths])

  const candidate = useMemo(() => {
    const raw = JSON.parse(JSON.stringify(policy.numbers))
    for (const f of POLICY_FIELDS) setPath(raw, f.path, fromDisplayValue(f, draft[f.path]))
    return normalizePolicyNumbers(raw)
  }, [draft, policy.numbers])
  const problemByPath = useMemo(() => {
    const map = new Map()
    for (const p of [...candidate.problems, ...serverProblems]) if (p && p.path && !map.has(p.path)) map.set(p.path, p.message)
    return map
  }, [candidate.problems, serverProblems])
  const diffs = useMemo(() => (candidate.problems.length ? [] : policyDiff(policy.numbers, candidate.numbers)), [candidate, policy.numbers])
  const currentVsCode = useMemo(() => policyDiff(DEFAULT_POLICY_NUMBERS, policy.numbers), [policy.numbers])

  const alert = policyAlert(policy)
  const firstPin = status === 'ready' && policy.source === 'code' && policy.reason === 'noVersion'
  // รุ่นในตารางเสีย (แก้ตรงในฐานข้อมูล หรือโค้ดบีบช่วงแคบลง): แผงนี้คือทางออกเดียว — ประกาศรุ่นแก้ต่อจากรุ่นที่เสีย (base_version = รุ่นเสีย เซิร์ฟเวอร์ตรวจซ้ำ)
  // ด่านของหน้าประเมิน (blocked กันบันทึก) ไม่ผ่อน: ปลดเองเมื่อโหลดรุ่นแก้ได้
  const corrective = policy.reason === 'invalidVersion' && Number(policy.badVersion) > 0
  const baseVersion = corrective ? Number(policy.badVersion) : policy.version
  const noteOk = note.trim().length >= NOTE_MIN
  const blockers = []
  if (status === 'loading') blockers.push('กำลังโหลดรุ่นปัจจุบัน')
  if (status === 'blocked' && !corrective) blockers.push('ยังไม่รู้รุ่นปัจจุบัน (โหลดไม่ได้) ประกาศทับไม่ได้')
  if (policy.reason === 'missingTable') blockers.push('ยังไม่ได้รัน supabase_valuation_policy.sql')
  if (candidate.problems.length) blockers.push(`ตัวเลข ${candidate.problems.length} ช่องยังใช้ไม่ได้`)
  if (!diffs.length && !firstPin && !corrective) blockers.push('ตัวเลขยังไม่ต่างจากรุ่นปัจจุบัน')
  if (!noteOk) blockers.push(`ต้องใส่หมายเหตุอย่างน้อย ${NOTE_MIN} ตัวอักษร`)
  const canPublish = !publishing && blockers.length === 0
  // ระหว่างโหลดรุ่นยังไม่รู้ว่าค่าบนช่องเป็นของรุ่นไหน ปิดช่องไว้ (ไม่งั้นพิมพ์ทับค่าในโค้ดแล้วรุ่นจริงมาทีหลัง)
  const inputsLocked = status === 'loading'

  const change = (field, text) => {
    setDirty(true)
    setServerProblems([])
    setEditedPaths((prev) => new Set(prev).add(field.path))
    setDraft((prev) => ({ ...prev, [field.path]: text }))
  }
  const resetToCurrent = () => { setDraft(draftFrom(policy.numbers)); setDirty(false); setEditedPaths(new Set()); setBaseChanged(false); setServerProblems([]) }
  // เติมค่าในโค้ดทุกช่อง = ทุกช่องถือว่าคนเลือกเอง (รุ่นเปลี่ยนระหว่างนี้ไม่ทับ)
  const resetToCode = () => { setDraft(draftFrom(DEFAULT_POLICY_NUMBERS)); setDirty(true); setEditedPaths(new Set(POLICY_FIELDS.map((f) => f.path))); setServerProblems([]) }

  const publish = async () => {
    if (!canPublish) return
    setPublishing(true)
    setPublishError('')
    try {
      const next = await publishValuationPolicy({ numbers: candidate.numbers, note: note.trim(), editedBy: editedBy.trim(), baseVersion })
      setNote('')
      setDirty(false)
      setEditedPaths(new Set())
      setBaseChanged(false)
      setServerProblems([])
      setViewed(null)
      onPublished?.(next)
      showToast(`ประกาศตัวเลขนโยบายรุ่น ${next.version} แล้ว — รายการที่บันทึกต่อจากนี้ใช้รุ่นนี้`, 'success')
    } catch (e) {
      if (e.conflict) setPublishError('มีรุ่นใหม่ถูกประกาศไปก่อนแล้ว — กด "โหลดรุ่นล่าสุด" แล้วตรวจตัวเลขของคุณอีกครั้งก่อนประกาศ (ตัวเลขที่แก้ยังอยู่บนหน้าจอ)')
      else if (e.noChange) setPublishError('ตัวเลขไม่ต่างจากรุ่นปัจจุบัน ไม่มีอะไรให้ประกาศ')
      else if (e.missingTable) setPublishError('ยังไม่ได้รัน supabase_valuation_policy.sql ใน Supabase — ประกาศรุ่นไม่ได้จนกว่าจะรัน')
      else setPublishError(e.message || 'ประกาศไม่สำเร็จ')
      if (Array.isArray(e.problems) && e.problems.length) setServerProblems(e.problems)
    } finally {
      setPublishing(false)
    }
  }

  const viewVersion = async (version) => {
    setViewLoading(version)
    try {
      const row = await fetchPolicyVersion(version)
      const past = policyFromRow(row, 'table')
      setViewed({ policy: past, diffs: policyDiff(past.numbers, policy.numbers) })
    } catch (e) {
      showToast(`โหลดรุ่น ${version} ไม่สำเร็จ: ${e.message}`, 'error')
    } finally {
      setViewLoading(0)
    }
  }

  const fallbackSubtypes = allSubtypes().filter((s) => !(s in DEFAULT_POLICY_NUMBERS.baseFsvRate))
  const banner = ALERT_STYLE[status === 'blocked' ? 'danger' : alert]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={S.card}>
        <h2 style={S.h}>⚙️ ตัวเลขนโยบายของหน้าประเมิน</h2>
        <div style={{ ...S.sub, marginTop: 6 }}>
          ตัวเลขที่บริษัทกำหนดเอง แก้แล้ว "ประกาศเป็นรุ่นใหม่" ทุกรายการที่บันทึกหลังจากนั้นใช้รุ่นใหม่และจดเลขรุ่นไว้กับรายการ · รายการที่บันทึกไปแล้วไม่เปลี่ยน
        </div>
        <div role={status === 'blocked' ? 'alert' : 'status'} style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, border: `1px solid ${banner.border}`, background: banner.bg, color: banner.text, fontSize: 13, lineHeight: 1.6 }}>
          {status === 'loading' ? 'กำลังโหลดรุ่นปัจจุบัน…' : policySourceText(policy)}
          {policy.source === 'table' && policy.note ? <div style={S.sub}>หมายเหตุรุ่นนี้: {policy.note}{policy.editedBy ? ` — ${policy.editedBy}` : ''}</div> : null}
          {status === 'blocked' && !corrective && <div style={{ ...S.sub, color: 'var(--ax-c-fca5a5)' }}>ไม่รู้ว่ารุ่นจริงในตารางคืออะไร หน้าประเมินจึงยังบันทึกผลไม่ได้ และแผงนี้ยังประกาศรุ่นใหม่ไม่ได้</div>}
          {policy.reason === 'missingTable' && <div style={S.sub}>รันไฟล์ supabase_valuation_policy.sql ใน Supabase ครั้งเดียว แล้วกดโหลดใหม่ จึงจะประกาศรุ่นได้ · ระหว่างนี้หน้าประเมินใช้ค่าในโค้ด</div>}
          {policy.reason === 'noVersion' && <div style={S.sub}>ตารางพร้อมแล้วแต่ยังไม่มีรุ่น: กด "ประกาศเป็นรุ่นใหม่" ได้ทันทีแม้ไม่แก้ตัวเลข เพื่อปักรุ่น 1 = ค่าในโค้ด</div>}
          {policy.reason === 'invalidVersion' && (policy.badProblems || []).length > 0 && (
            <ul style={{ ...S.sub, margin: '6px 0 0', paddingLeft: 18 }}>{policy.badProblems.slice(0, 6).map((p) => <li key={p.path}>{p.label}: {p.message}</li>)}</ul>
          )}
          {corrective && (
            <div style={{ ...S.sub, color: status === 'blocked' ? 'var(--ax-c-fca5a5)' : BRAND.textPri }}>
              ทางออก: ตรวจตัวเลขด้านล่างแล้ว "ประกาศเป็นรุ่น {baseVersion + 1}" แทนรุ่น {baseVersion} ที่เสีย (ประกาศได้แม้ตัวเลขเท่าค่าในโค้ด){status === 'blocked' ? ' — หน้าประเมินจะบันทึกได้อีกครั้งเมื่อโหลดรุ่นแก้ได้' : ''}
            </div>
          )}
          {status !== 'loading' && (
            <button type="button" onClick={onRetry} style={{ ...S.btn, marginTop: 8 }}>โหลดรุ่นล่าสุด</button>
          )}
        </div>
        <ul style={{ ...S.sub, margin: '12px 0 0', paddingLeft: 18 }}>
          <li>ตัวเลขภาษีและกฎหมาย (ค่าโอน ภาษีธุรกิจเฉพาะ อากรแสตมป์ ขั้นบันไดหัก ณ ที่จ่าย เพดานดอกเบี้ย) อยู่ในโค้ด ไม่แก้ที่นี่</li>
          <li>หน้าประเมินออนไลน์สาธารณะ /assess ใช้ค่าในโค้ด ไม่ตามรุ่นนี้</li>
          <li>รุ่นเก่าไม่ถูกเขียนทับหรือลบ · ดูย้อนหลังได้ที่รายการรุ่นด้านล่าง</li>
        </ul>
      </div>

      {POLICY_GROUPS.map((group) => {
        const fields = POLICY_FIELDS.filter((f) => f.group === group.key)
        return (
          <div key={group.key} style={S.card}>
            <div style={{ fontWeight: 700, fontSize: 14, color: BRAND.gold }}>{group.label}</div>
            <div style={{ ...S.sub, marginBottom: 12 }}>{group.note}</div>
            {group.key === 'fsv' && fallbackSubtypes.length > 0 && (
              <div style={{ ...S.meta, marginBottom: 10 }}>ประเภทย่อยที่ใช้อัตรา "ประเภทย่อยอื่น": {fallbackSubtypes.join(' · ')}</div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
              {fields.map((field) => {
                const codeValue = getPath(DEFAULT_POLICY_NUMBERS, field.path)
                const currentValue = getPath(policy.numbers, field.path)
                const problem = problemByPath.get(field.path)
                const inputId = `policy-${field.path.replace(/[^\w฀-๿]+/g, '-')}`
                return (
                  <div key={field.path}>
                    <label htmlFor={inputId} style={S.label}>{field.label}{unitOf(field) ? ` (${unitOf(field)})` : ''}</label>
                    {field.kind === 'choice' ? (
                      <select id={inputId} value={draft[field.path] ?? ''} onChange={(e) => change(field, e.target.value)} disabled={inputsLocked} style={{ ...S.input, cursor: inputsLocked ? 'wait' : 'pointer' }}>
                        {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    ) : (
                      <input id={inputId} type="text" inputMode="decimal" value={draft[field.path] ?? ''} onChange={(e) => change(field, e.target.value)} disabled={inputsLocked}
                        aria-invalid={Boolean(problem)} style={{ ...S.input, borderColor: problem ? 'var(--ax-c-ef4444)' : BRAND.border, opacity: inputsLocked ? 0.6 : 1 }} />
                    )}
                    <div style={S.meta}>
                      ค่าในโค้ด {formatPolicyValue(field, codeValue)}
                      {currentValue !== codeValue ? ` · รุ่นปัจจุบัน ${formatPolicyValue(field, currentValue)}` : ''}
                      {rangeText(field) ? ` · ${rangeText(field)}` : ''}
                    </div>
                    {problem && <div style={S.bad}>{problem}</div>}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}

      <div style={S.card}>
        <div style={{ fontWeight: 700, fontSize: 14, color: BRAND.gold }}>ประกาศเป็นรุ่นใหม่</div>
        <div style={{ ...S.sub, marginBottom: 12 }}>
          รุ่นถัดไป = {baseVersion + 1} · ต่อจาก{corrective ? `รุ่น ${baseVersion} ที่ตัวเลขเสีย` : policy.source === 'table' || policy.source === 'cache' ? `รุ่น ${policy.version}` : 'ค่าในโค้ด'}
        </div>
        {diffs.length > 0 ? (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: BRAND.textSec, marginBottom: 4 }}>สิ่งที่เปลี่ยน ({diffs.length} ช่อง)</div>
            {diffs.map((d) => (
              <div key={d.path} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12, padding: '4px 0', borderBottom: `1px solid ${BRAND.border}` }}>
                <span style={{ color: BRAND.textSec }}>{d.label}</span>
                <span style={{ color: BRAND.textPri, whiteSpace: 'nowrap' }}>{d.fromText} → <b>{d.toText}</b></span>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ ...S.meta, marginBottom: 12 }}>{firstPin ? 'ยังไม่แก้ตัวเลข: รุ่น 1 จะเท่ากับค่าในโค้ด' : 'ยังไม่มีช่องที่ต่างจากรุ่นปัจจุบัน'}</div>
        )}
        {dirty && baseChanged && <div role="alert" style={{ ...S.bad, marginBottom: 8 }}>รุ่นปัจจุบันเปลี่ยนระหว่างที่แก้ — ช่องที่ยังไม่ได้แตะถูกปรับตามรุ่นใหม่แล้ว ช่องที่พิมพ์ไว้ ({editedPaths.size}) คงเดิม ตรวจรายการ "สิ่งที่เปลี่ยน" อีกครั้งก่อนประกาศ</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
          <div>
            <label htmlFor="policy-note" style={S.label}>หมายเหตุของรุ่น (บังคับ · อย่างน้อย {NOTE_MIN} ตัวอักษร)</label>
            <textarea id="policy-note" value={note} onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))} rows={2} maxLength={NOTE_MAX}
              placeholder="ทำไมถึงเปลี่ยน เช่น ปรับเพดาน LTV กลุ่มเสี่ยงสูงตามที่นายทุนแจ้ง" style={{ ...S.input, resize: 'vertical', fontFamily: 'inherit' }} />
            <div style={S.meta}>ห้ามใส่ชื่อลูกค้า เลขรายการ หรือตัวเลขเงินของดีลใดดีลหนึ่ง (หมายเหตุอยู่ในประวัติรุ่นถาวร)</div>
          </div>
          <div>
            <label htmlFor="policy-edited-by" style={S.label}>ผู้แก้ (ไม่บังคับ)</label>
            <input id="policy-edited-by" type="text" value={editedBy} onChange={(e) => setEditedBy(e.target.value.slice(0, EDITED_BY_MAX))} maxLength={EDITED_BY_MAX} style={S.input} placeholder="ชื่อเล่นหรือตำแหน่ง" />
          </div>
        </div>
        {publishError && <div role="alert" style={{ ...S.bad, fontSize: 12, marginTop: 10 }}>{publishError}</div>}
        {!canPublish && !publishing && blockers.length > 0 && <div style={{ ...S.meta, marginTop: 10 }}>ยังประกาศไม่ได้: {blockers.join(' · ')}</div>}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
          <button type="button" onClick={publish} disabled={!canPublish} style={{ ...S.primary, opacity: canPublish ? 1 : 0.5, cursor: canPublish ? 'pointer' : 'not-allowed' }}>
            {publishing ? 'กำลังประกาศ…' : `ประกาศเป็นรุ่น ${baseVersion + 1}`}
          </button>
          <button type="button" onClick={resetToCurrent} disabled={!dirty} style={{ ...S.btn, opacity: dirty ? 1 : 0.5 }}>ยกเลิกที่แก้ (กลับเป็นรุ่นปัจจุบัน)</button>
          <button type="button" onClick={resetToCode} disabled={inputsLocked} style={{ ...S.btn, opacity: inputsLocked ? 0.5 : 1 }} title="เติมค่าในโค้ดลงช่องกรอก ยังไม่ประกาศจนกว่าจะกดประกาศ">คืนเป็นค่าในโค้ด (ยังไม่ประกาศ)</button>
        </div>
      </div>

      <div style={S.card}>
        <div style={{ fontWeight: 700, fontSize: 14, color: BRAND.gold }}>รายการรุ่น</div>
        {currentVsCode.length > 0 && <div style={{ ...S.sub, marginTop: 4 }}>รุ่นปัจจุบันต่างจากค่าในโค้ด {currentVsCode.length} ช่อง</div>}
        {history.length === 0 ? (
          <div style={{ ...S.meta, marginTop: 8 }}>ยังไม่มีรุ่นในตาราง</div>
        ) : (
          <div style={{ marginTop: 8 }}>
            {history.map((h) => (
              <div key={h.version} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '6px 0', borderBottom: `1px solid ${BRAND.border}`, fontSize: 12 }}>
                <span style={{ ...S.chip, color: h.version === policy.version ? BRAND.teal : BRAND.textSec, borderColor: h.version === policy.version ? BRAND.teal : BRAND.border }}>
                  รุ่น {h.version}{h.version === policy.version ? ' · ใช้อยู่' : ''}
                </span>
                <span style={{ color: BRAND.textSec }}>{shortDate(h.createdAt)}{h.editedBy ? ` · ${h.editedBy}` : ''}</span>
                <span style={{ color: BRAND.textPri, flex: 1, minWidth: 160 }}>{h.note || '—'}</span>
                <button type="button" onClick={() => viewVersion(h.version)} disabled={viewLoading === h.version} style={S.btn}>
                  {viewLoading === h.version ? 'กำลังโหลด…' : 'ดูรุ่นนี้'}
                </button>
              </div>
            ))}
          </div>
        )}
        {viewed && (
          <div style={{ marginTop: 12, padding: 12, borderRadius: 10, border: `1px solid ${BRAND.border}`, background: BRAND.bg }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.textPri }}>รุ่น {viewed.policy.version} เทียบรุ่นปัจจุบัน{policy.version ? ` (รุ่น ${policy.version})` : ''}</div>
              <button type="button" onClick={() => setViewed(null)} style={S.btn}>ปิด</button>
            </div>
            {viewed.policy.problems.length > 0 && <div style={S.bad}>รุ่นนี้มีตัวเลขที่ใช้ไม่ได้ {viewed.policy.problems.length} ช่อง</div>}
            {viewed.diffs.length === 0 ? (
              <div style={{ ...S.meta, marginTop: 6 }}>ตัวเลขเท่ากับรุ่นปัจจุบันทุกช่อง</div>
            ) : viewed.diffs.map((d) => (
              <div key={d.path} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12, padding: '4px 0', borderBottom: `1px solid ${BRAND.border}` }}>
                <span style={{ color: BRAND.textSec }}>{d.label}</span>
                <span style={{ color: BRAND.textPri, whiteSpace: 'nowrap' }}>รุ่น {viewed.policy.version}: {d.fromText} → ปัจจุบัน: <b>{d.toText}</b></span>
              </div>
            ))}
            <div style={{ ...S.meta, marginTop: 8 }}>ย้อนกลับไปใช้รุ่นเก่า = พิมพ์ตัวเลขของรุ่นนั้นแล้วประกาศเป็นรุ่นใหม่ ระบบไม่ลบหรือสลับรุ่นย้อนหลัง</div>
          </div>
        )}
      </div>
    </div>
  )
}
