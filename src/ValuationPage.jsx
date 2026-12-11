import React, { useState, useMemo, useEffect, useRef } from 'react'
import { showToast } from "./lib/toast.js";
import { BRAND as BASE_BRAND } from './lib/config.js'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {
  getValuations as apiGetValuations,
  saveValuation as apiSaveValuation,
  updateValuation as apiUpdateValuation,
  updateValuationStatus as apiUpdateValuationStatus,
  deleteValuation as apiDeleteValuation,
  restoreValuation as apiRestoreValuation,
  softDeleteReady,
  getNearbyAreaPricePoints as apiGetNearbyAreaPricePoints,
} from './lib/api.js'
import { searchGovPrice, extractPrice, recordLabel } from './lib/treasuryApi.js'
import { confidenceBand } from './lib/pricePoints.js'
import { geodesicAreaSqm, parseParcelBoundary, parcelBoundaryToGeoJson } from './lib/parcelBoundary.js'
import { withAlpha } from './lib/theme.js'

// ใช้สีกลางจาก config.js — override เฉพาะคีย์ที่หน้านี้ใช้ต่าง
const BRAND = { ...BASE_BRAND, bgCard: 'var(--ax-c-0d1b2e)', textMut: 'var(--ax-c-475569)', success: 'var(--ax-c-10b981)' }

import {
  ASSESSMENT_TYPES, PROPERTY_TYPES, PROPERTY_SUBTYPES,
  ASSESSMENT_CODE, PROVINCE_CODE, SUBTYPE_CODE, generateAssetCode,
  ROAD_TYPE_OPTIONS, ROAD_WIDTH_OPTIONS, FRONTAGE_OPTIONS, ZONE_OPTIONS, SOIL_OPTIONS,
  FLOOD_LEVELS, TITLE_TYPES, RISK_FACTORS, COMP_ADJ,
  EMPTY_DEED, computeValuation,
} from './lib/valuationOptions.js'
import { ADDRESS_PROVINCES, getDistrictsByProvince, getSubdistrictsByDistrict } from './lib/thaiAddress.js'
import { buildUnderwritingPolicy } from './lib/underwritingPolicy.js'
import { rowToForm, formSnapshotOf } from './lib/valuationWorkflow.js'
import { collateralCard, recoveryInputs, recoveryEdited, recoveryDefaultsOf, RECOVERY_FIELDS, STRESS_DISCOUNTS, fsvRateOf, historyBaseFsvRate, historyRecalc, localDateIso } from './lib/collateralSummary.js'
// ชุด 2 (7 ธ.ค. 2569): ตัวเลขนโยบายแบบมีรุ่น (โหลดจากตารางก่อนคำนวณ · จดรุ่นกับรายการที่บันทึก) · ซ่อนรายการแทนลบ · วันที่แสดงเป็น พ.ศ.
import { CODE_POLICY, POLICY_REASON_TEXT, policyAlert, policySourceText, numbersForRow } from './lib/valuationPolicy.js'
import { fetchValuationPolicy } from './lib/valuationPolicyApi.js'
import { isHiddenRow, hiddenCount, visibleRows, hiddenDateIso } from './lib/valuationSoftDelete.js'
import { thaiDateShort, parseIsoDate } from './lib/thaiDocText.js'
import ValuationPolicyPanel from './components/ValuationPolicyPanel.jsx'
import { leadTicketNo } from './lib/leadSource.js'
import { parseLandsMapsText, landsMapsConflicts, LANDSMAPS_FIELD_LABELS } from './lib/landsmapsPaste.js'
import { TITLE_ENCUMBRANCES, legacyTitleType, deedTypeKeyFor, deedVerdict, formDeedTypeKeys, strictestDeedType, formEncumbrance, deedTypeOf, deedRiskText } from './lib/deedTypes.js'
import { DeedTypeSelect, DeedTypeCard, DeedStatusChip, DEED_STATUS_COLOR } from './components/DeedTypeCard.jsx'
import MarketSurveyPanel from './components/MarketSurveyPanel.jsx'
// ช่องวันที่ พ.ศ. (พิมพ์ วว/ดด/ปปปป + ปฏิทินภาษาไทย) — ห้ามกลับไปใช้ type="date" ซึ่งแสดงปีตามภาษาของเครื่อง (กติกาเดียวกับหน้า /land-docs)
import BeDateInput from './components/BeDateInput.jsx'
import {
  VALUATION_IMAGE_LIMIT,
  deleteValuationPropertyImage,
  uploadValuationPropertyImage,
} from './lib/valuationImages.js'

const fmt = (n) => Math.round(n || 0).toLocaleString('th-TH')
// วันที่สำหรับแสดง/พิมพ์เป็น พ.ศ. (ค่าเก็บเป็น ISO ค.ศ.) · ค่าเก่าที่อ่านไม่ได้แสดงตามที่เก็บ ไม่ซ่อน
const dateTh = (iso) => (parseIsoDate(iso) ? thaiDateShort(iso) : (iso || '—'))
const VALUATION_DRAFT_KEY = 'assetx_valuation_draft'
const PARCEL_BOUNDARY_IMPORT_ENABLED = import.meta.env.VITE_ENABLE_PARCEL_BOUNDARY_IMPORT === 'true'

const INITIAL_FORM = {
  assessmentType: 'ขายฝาก', propertyType: 'ที่ดิน', propertySubtype: 'ที่ดินเปล่า (โฉนด)',
  // วันที่ประเมินตั้งต้นถูกเติมใน createInitialForm() ทุกครั้งที่สร้างฟอร์มใหม่ (ค่าคงที่ระดับโมดูลจะค้างวันที่โหลดหน้า)
  projectName: '', assessmentDate: '', assessorName: '',
  deeds: [EMPTY_DEED()],
  province: 'กรุงเทพมหานคร', district: '', subdistrict: '',
  roadType: '', roadWidth: '', landFrontage: '', distanceFromMain: '',
  zoneColor: '', soilCondition: '', compPrice: '', compSource: '', locationNote: '',
  risks: { hardAccess: false, irregularShape: false, encumbrance: false, dispute: false, noUtilities: false, nuisance: false },
  floodLevel: 'ไม่มีประวัติน้ำท่วม',
  titleType: 'โฉนด (Chanote) ปลอดภาระ',
  comps: [],
  ltvRate: 50, linkedCustomer: '',
  lat: null, lng: null,
  requestedLoan: '', assetCode: '',
  propertyImages: [],
  parcelBoundary: null,
  // สมมติฐานค่าใช้จ่ายขายสำหรับเงินรับคืนสุทธิ (collateralSummary.js) · null = ใช้ค่าตั้งต้นทั้งหมด
  recovery: null,
}

const createInitialForm = () => ({
  ...INITIAL_FORM,
  // วันที่ตามเวลาเครื่อง ณ ตอนสร้างฟอร์ม (toISOString เป็น UTC เคยให้วันก่อนหน้าช่วงหลังเที่ยงคืนถึงเจ็ดโมงเช้า)
  assessmentDate: localDateIso(),
  deeds: INITIAL_FORM.deeds.map(deed => ({ ...deed })),
  comps: INITIAL_FORM.comps.map(comp => ({ ...comp })),
})

function loadValuationDraft() {
  try {
    const raw = localStorage.getItem(VALUATION_DRAFT_KEY)
    if (!raw) return { form: createInitialForm(), step: 1, editing: null }
    const parsed = JSON.parse(raw)
    return {
      form: { ...createInitialForm(), ...(parsed.form || {}) },
      step: Math.min(4, Math.max(1, Number(parsed.step) || 1)),
      // ดราฟต์ของรายการเดิมที่ประเมินค้างไว้: จำเลขรายการด้วย ไม่งั้นรีเฟรชแล้วกดบันทึกจะกลายเป็นรายการใหม่
      editing: parsed.editing?.id ? { id: parsed.editing.id, label: String(parsed.editing.label || ''), rebuilt: false, policy: parsed.editing.policy && typeof parsed.editing.policy === 'object' ? parsed.editing.policy : null } : null,
    }
  } catch {
    return { form: createInitialForm(), step: 1, editing: null }
  }
}

// ── UI Components ──────────────────────────────────────
function Stepper({ step }) {
  const steps = ['ประเภท & โฉนด', 'ปัจจัยทำเล', 'ความเสี่ยง', 'ผลประเมิน']
  return (
    <div className="no-print" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 28, flexWrap: 'wrap', gap: 4 }}>
      {steps.map((s, i) => {
        const num = i + 1; const done = step > num; const active = step === num
        return (
          <React.Fragment key={i}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{ width: 28, height: 28, borderRadius: '50%', background: done ? BRAND.teal : active ? BRAND.gold : BRAND.border, color: done || active ? 'var(--ax-c-000)' : BRAND.textSec, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700 }}>
                {done ? '✓' : num}
              </div>
              <span style={{ fontSize: 12, color: active ? BRAND.gold : done ? BRAND.teal : BRAND.textSec, fontWeight: active ? 700 : 400 }}>{s}</span>
            </div>
            {i < steps.length - 1 && <div style={{ width: 28, height: 2, background: step > i + 1 ? BRAND.teal : BRAND.border, margin: '0 4px' }} />}
          </React.Fragment>
        )
      })}
    </div>
  )
}

const Card = ({ children, style }) => (
  <div style={{ background: BRAND.bgCard, border: `1px solid ${BRAND.border}`, borderRadius: 12, padding: 20, ...style }}>{children}</div>
)
const Label = ({ children }) => <div style={{ fontSize: 12, color: BRAND.textSec, marginBottom: 6 }}>{children}</div>
const inputBase = { width: '100%', background: 'var(--ax-c-050b18)', border: `1px solid ${BRAND.border}`, borderRadius: 8, color: BRAND.textPri, fontSize: 13, padding: '9px 12px', outline: 'none', boxSizing: 'border-box' }
const Inp = (props) => <input {...props} style={{ ...inputBase, ...props.style }} />
const Sel = ({ children, ...props }) => <select {...props} style={{ ...inputBase, ...props.style }}>{children}</select>

// ── History View ───────────────────────────────────────
function printHistoryRow(row) {
  const now = new Date()
  const timeStr = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
  const dateStr = now.toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })
  const f = (v) => Number(v) ? Number(v).toLocaleString('th-TH') : (v || '—')
  const fm = (v) => Number(v) ? '฿' + Number(v).toLocaleString('th-TH') : '—'
  const score = Number(row['Property Score']) || 100
  const scoreColor = score >= 80 ? 'var(--ax-c-16a34a)' : score >= 60 ? 'var(--ax-c-d97706)' : 'var(--ax-c-dc2626)'
  const ltv = Number(row['LTV Rate (%)']) || 0
  const ltvCustomer = Number(row['LTV ลูกค้า (% ต่อตลาด)']) || 0
  const ltvColor = ltvCustomer <= 50 ? 'var(--ax-c-16a34a)' : ltvCustomer <= 70 ? 'var(--ax-c-d97706)' : 'var(--ax-c-dc2626)'
  const location = [row['ตำบล/แขวง'] ? 'ต.' + row['ตำบล/แขวง'] : '', row['อำเภอ/เขต'] ? 'อ.' + row['อำเภอ/เขต'] : '', row['จังหวัด'] || ''].filter(Boolean).join(' ')
  const area = `${row['ไร่'] || 0} ไร่ ${row['งาน'] || 0} งาน ${row['ตร.ว.'] || 0} ตร.ว. (${f(row['ตร.ว.รวม'])} ตร.ว.)`
  const win = window.open('', '_blank')
  win.document.write(`<!DOCTYPE html><html lang="th"><head>
  <meta charset="utf-8">
  <title>AssetX Estate</title>
  <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700;800&display=swap" rel="stylesheet">
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Sarabun', sans-serif; font-size: 11px; color: #1e293b; background: white; line-height: 1.5; padding: 12mm 14mm; }

    /* Header */
    .header { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 10px; border-bottom: 3px solid #1a3a5c; margin-bottom: 12px; }
    .company-name { font-size: 16px; font-weight: 800; color: #1a3a5c; }
    .company-sub { font-size: 10px; color: #64748b; margin-top: 2px; }
    .header-right { text-align: right; font-size: 10px; color: #475569; line-height: 1.8; }
    .header-right strong { color: #1a3a5c; }

    /* Title section */
    .title-section { margin-bottom: 12px; }
    .badges { display: flex; gap: 6px; margin-bottom: 6px; flex-wrap: wrap; }
    .badge { padding: 2px 10px; border-radius: 20px; font-size: 10px; font-weight: 700; border: 1.5px solid; }
    .badge-type { background: #eff6ff; border-color: #3b82f6; color: #1d4ed8; }
    .badge-sub  { background: #f0fdf4; border-color: #16a34a; color: #166534; }
    .title-name { font-size: 17px; font-weight: 800; color: #0f172a; margin-bottom: 3px; }
    .title-loc  { font-size: 11px; color: #64748b; }
    .title-deed { font-size: 11px; color: #475569; margin-top: 2px; }

    /* KPI cards */
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi { border-radius: 8px; padding: 10px 8px; text-align: center; border: 1px solid; }
    .kpi .kpi-lbl { font-size: 9px; color: #64748b; margin-bottom: 4px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.3px; }
    .kpi .kpi-val { font-size: 14px; font-weight: 800; }
    .kpi-gov  { background: #f8faff; border-color: #c7d7f9; } .kpi-gov .kpi-val  { color: #3730a3; }
    .kpi-mkt  { background: #f0fdf4; border-color: #bbf7d0; } .kpi-mkt .kpi-val  { color: #166534; }
    .kpi-fsv  { background: #fff7ed; border-color: #fed7aa; } .kpi-fsv .kpi-val  { color: #c2410c; }
    .kpi-rec  { background: #f0fdfa; border-color: #99f6e4; } .kpi-rec .kpi-val  { color: #0f766e; }

    /* Main content grid */
    .main-grid { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 10px; margin-bottom: 10px; }
    .section { border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; }
    .section-title { background: #1a3a5c; color: white; font-size: 10px; font-weight: 700; padding: 5px 10px; letter-spacing: 0.5px; }
    .section-body { padding: 8px 10px; }
    .data-row { display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid #f1f5f9; font-size: 10.5px; }
    .data-row:last-child { border-bottom: none; }
    .data-key { color: #64748b; }
    .data-val { font-weight: 600; color: #1e293b; text-align: right; max-width: 58%; }

    /* Score box */
    .score-box { display: flex; align-items: center; gap: 14px; padding: 10px; }
    .score-circle { width: 60px; height: 60px; border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center; border: 3px solid ${scoreColor}; flex-shrink: 0; }
    .score-num { font-size: 22px; font-weight: 800; color: ${scoreColor}; line-height: 1; }
    .score-denom { font-size: 9px; color: #94a3b8; }
    .score-detail { flex: 1; }
    .score-label { font-size: 11px; font-weight: 700; color: ${scoreColor}; margin-bottom: 3px; }
    .score-risk { font-size: 10px; color: #64748b; }

    /* LTV section */
    .ltv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 8px 10px; }
    .ltv-box { text-align: center; background: #f8fafc; border-radius: 6px; padding: 8px; }
    .ltv-lbl { font-size: 9px; color: #64748b; margin-bottom: 3px; }
    .ltv-val { font-size: 16px; font-weight: 800; }

    /* Summary */
    .summary-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 10px; }
    .sum-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; text-align: center; }
    .sum-lbl { font-size: 9px; color: #64748b; margin-bottom: 3px; font-weight: 600; }
    .sum-val { font-size: 13px; font-weight: 800; color: #0f766e; }

    /* Signature */
    .sig-section { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 14px; padding-top: 10px; border-top: 1px solid #e2e8f0; }
    .sig-box { text-align: center; }
    .sig-line { border-bottom: 1px solid #94a3b8; margin: 24px 10px 4px; }
    .sig-lbl { font-size: 10px; color: #64748b; }

    /* Footer */
    .footer { margin-top: 10px; padding-top: 6px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; font-size: 9px; color: #94a3b8; }

    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
  </head><body>

  <!-- Header -->
  <div class="header">
    <div>
      <div class="company-name">บริษัท แอสเสท เอ็กซ์ เอสเตท จำกัด</div>
      <div class="company-sub">รายงานประเมินมูลค่าอสังหาริมทรัพย์ / Property Valuation Report</div>
    </div>
    <div class="header-right">
      <div>📅 <strong>${dateStr}</strong> &nbsp; 🕐 ${timeStr}</div>
      <div>ผู้ประเมิน: <strong>${row['ผู้ประเมิน'] || '—'}</strong></div>
      <div>วันที่ประเมิน: <strong>${dateTh(row['วันที่ประเมิน'])}</strong></div>
    </div>
  </div>

  <!-- Title -->
  <div class="title-section">
    <div class="badges">
      <span class="badge badge-type">${row['ประเภทการประเมิน'] || ''}</span>
      <span class="badge badge-sub">${row['ประเภทอสังหาฯ'] || ''} ${row['ประเภทย่อย'] ? '— ' + row['ประเภทย่อย'] : ''}</span>
    </div>
    <div class="title-name">${row['รหัส/ชื่อทรัพย์'] || '—'}</div>
    <div class="title-loc">📍 ${location || '—'}</div>
    <div class="title-deed">โฉนดเลขที่ ${row['เลขโฉนด'] || '—'} &nbsp;|&nbsp; ระวาง ${row['ระวาง'] || '—'} &nbsp;|&nbsp; หน้าสำรวจ ${row['หน้าสำรวจ'] || '—'} &nbsp;|&nbsp; เลขที่ดิน ${row['เลขที่ดิน'] || '—'}</div>
  </div>

  <!-- KPI -->
  <div class="kpi-grid">
    <div class="kpi kpi-gov">
      <div class="kpi-lbl">ราคาประเมินกรมธนารักษ์</div>
      <div class="kpi-val">${f(row['ราคาประเมินรัฐ (บ./ตร.ว.)'])}</div>
      <div style="font-size:9px;color:#64748b">บาท/ตร.ว.</div>
    </div>
    <div class="kpi kpi-mkt">
      <div class="kpi-lbl">มูลค่าตลาดรวม</div>
      <div class="kpi-val">${fm(row['มูลค่าตลาดรวม'])}</div>
      <div style="font-size:9px;color:#64748b">Market Value</div>
    </div>
    <div class="kpi kpi-fsv">
      <div class="kpi-lbl">ราคาบังคับขาย</div>
      <div class="kpi-val">${fm(row['FSV (80%)'])}</div>
      <div style="font-size:9px;color:#64748b">${fsvRateOf(row) != null ? `${Math.round(fsvRateOf(row) * 100)}% ของราคาตลาด` : 'ราคาบังคับขาย'}</div>
    </div>
    <div class="kpi kpi-rec">
      <div class="kpi-lbl">วงเงินแนะนำ</div>
      <div class="kpi-val">${fm(row['วงเงินแนะนำ'])}</div>
      <div style="font-size:9px;color:#64748b">LTV ${ltv}%</div>
    </div>
  </div>

  <!-- Main Grid -->
  <div class="main-grid">
    <!-- Left: Property Detail -->
    <div class="section">
      <div class="section-title">📋 รายละเอียดทรัพย์สิน</div>
      <div class="section-body">
        ${[
          ['เนื้อที่', area],
          ['ราคาตลาด (บ./ตร.ว.)', f(row['ราคาตลาด (บ./ตร.ว.)']) + ' บาท/ตร.ว.'],
          ['ทำเล / ถนน', (row['ทำเล'] || '—') + ' / กว้าง ' + (row['ความกว้างถนน'] || '—')],
          ['หน้ากว้าง', row['หน้ากว้าง'] || '—'],
          ['ระยะห่างถนนใหญ่', row['ระยะห่างถนนใหญ่'] ? row['ระยะห่างถนนใหญ่'] + ' เมตร' : '—'],
          ['ผังเมือง', row['ผังเมือง'] || '—'],
          ['สภาพดิน', row['สภาพดิน'] || '—'],
          ['Comp ราคา (บ./ตร.ว.)', f(row['Comp (บ./ตร.ว.)']) + (row['แหล่ง Comp'] ? ' — ' + row['แหล่ง Comp'] : '')],
          ['หมายเหตุ', row['หมายเหตุ'] || '—'],
        ].map(([k,v]) => `<div class="data-row"><span class="data-key">${k}</span><span class="data-val">${v}</span></div>`).join('')}
      </div>
    </div>

    <!-- Right: Score + LTV -->
    <div style="display:flex;flex-direction:column;gap:10px;">
      <div class="section">
        <div class="section-title">⚠️ Property Score &amp; ความเสี่ยง</div>
        <div class="score-box">
          <div class="score-circle">
            <div class="score-num">${score}</div>
            <div class="score-denom">/100</div>
          </div>
          <div class="score-detail">
            <div class="score-label">${score >= 80 ? '✅ ดีมาก' : score >= 60 ? '⚠️ ปานกลาง' : '🔴 ความเสี่ยงสูง'}</div>
            <div class="score-risk">${row['ปัจจัยเสี่ยง'] || 'ไม่มีปัจจัยเสี่ยง'}</div>
          </div>
        </div>
      </div>
      <div class="section">
        <div class="section-title">💰 วงเงินและ LTV</div>
        <div class="ltv-grid">
          <div class="ltv-box">
            <div class="ltv-lbl">วงเงินที่ขอ</div>
            <div class="ltv-val" style="color:#1a3a5c">${fm(row['วงเงินที่ลูกค้าขอ'])}</div>
          </div>
          <div class="ltv-box">
            <div class="ltv-lbl">LTV ลูกค้า</div>
            <div class="ltv-val" style="color:${ltvColor}">${ltvCustomer ? ltvCustomer + '%' : '—'}</div>
          </div>
        </div>
        <div style="padding:0 10px 8px;">
          ${[
            ['มูลค่าตลาด', fm(row['มูลค่าตลาดรวม'])],
            [fsvRateOf(row) != null ? `ราคาบังคับขาย (${Math.round(fsvRateOf(row) * 100)}%)` : 'ราคาบังคับขาย', fm(row['FSV (80%)'])],
            ['วงเงินแนะนำ (LTV ' + ltv + '%)', fm(row['วงเงินแนะนำ'])],
          ].map(([k,v]) => `<div class="data-row"><span class="data-key">${k}</span><span class="data-val" style="color:#0f766e">${v}</span></div>`).join('')}
        </div>
      </div>
    </div>
  </div>

  <!-- Signature -->
  <div class="sig-section">
    <div class="sig-box">
      <div class="sig-line"></div>
      <div class="sig-lbl">ผู้ประเมิน / Valuator</div>
      <div style="font-size:10px;color:#475569;margin-top:2px">(${row['ผู้ประเมิน'] || '...................................'})</div>
    </div>
    <div class="sig-box">
      <div class="sig-line"></div>
      <div class="sig-lbl">ผู้อนุมัติ / Authorized</div>
      <div style="font-size:10px;color:#475569;margin-top:2px">(...................................)</div>
    </div>
  </div>

  <!-- Footer -->
  <div class="footer">
    <span>บริษัท แอสเสท เอ็กซ์ เอสเตท จำกัด — รายงานฉบับนี้จัดทำเพื่อใช้ภายในเท่านั้น</span>
    <span>พิมพ์: ${now.toLocaleString('th-TH')} &nbsp;|&nbsp; เลขอ้างอิง: ${row['_rowIndex'] || '—'}</span>
  </div>

  <script>window.onload = () => { window.print(); window.close(); }<\/script>
  </body></html>`)
  win.document.close()
}

const INVESTOR_STATUS_COLORS = {
  'รอการพิจารณา': { bg: 'rgba(245,158,11,0.15)', border: 'rgba(245,158,11,0.4)', text: 'var(--ax-c-f59e0b)' },
  'อนุมัติ':        { bg: 'rgba(16,185,129,0.15)', border: 'rgba(16,185,129,0.4)', text: 'var(--ax-c-10b981)' },
  'ปฏิเสธ':         { bg: 'rgba(239,68,68,0.15)',  border: 'rgba(239,68,68,0.4)',  text: 'var(--ax-c-f87171)' },
  'สร้างสัญญาแล้ว': { bg: 'rgba(99,102,241,0.15)', border: 'rgba(99,102,241,0.4)', text: 'var(--ax-c-a5b4fc)' },
}

// policy = ตัวเลขนโยบายปัจจุบัน ใช้เฉพาะแถวที่ไม่ได้จดรุ่นไว้ (numbersForRow) · แถวที่จดไว้คิดด้วยรุ่นของตัวเอง
// policyStatus = สถานะโหลดรุ่นของหน้าแม่: แถวที่ไม่ได้จดรุ่นไว้แก้ตัวเลข/บันทึกได้เมื่อ 'ready' เท่านั้น (ด่านเดียวกับปุ่มบันทึกของฟอร์มหลัก)
// onHiddenChange(id, hidden) = บอกหน้าแม่เมื่อซ่อน/เรียกคืน (รายการที่กำลังประเมินต่ออยู่ต้องรู้)
function HistoryView({ appsScriptUrl, policy = CODE_POLICY, policyStatus = 'ready', onHiddenChange }) {
  const [rows, setRows] = useState([])
  // ชุด 2: ซ่อนแทนลบ — โหลดแถวที่ซ่อนไว้มาด้วยเพื่อนับและเรียกคืน แต่แสดงเฉพาะที่ไม่ซ่อนจนกว่าจะติ๊ก "แสดงรายการที่ซ่อนไว้"
  const [showHidden, setShowHidden] = useState(false)
  const [hideNote, setHideNote] = useState('')
  const [restoringIdx, setRestoringIdx] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [deletingIdx, setDeletingIdx] = useState(null)
  const [confirmRow, setConfirmRow] = useState(null)
  const [detailRow, setDetailRow] = useState(null)
  const [editRow, setEditRow] = useState(null)
  const [expandedContracted, setExpandedContracted] = useState({})
  const [editForm, setEditForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [sendingRow, setSendingRow] = useState(null)

  const sendToInvestor = async (row) => {
    setSendingRow(row['_rowIndex'])
    try {
      await apiUpdateValuationStatus(row['_rowIndex'], 'รอการพิจารณา')
      setRows(prev => prev.map(r => r['_rowIndex'] === row['_rowIndex'] ? { ...r, 'สถานะ': 'รอการพิจารณา' } : r))
    } catch (e) {
      showToast('เกิดข้อผิดพลาด: ' + e.message)
    } finally {
      setSendingRow(null)
    }
  }

  useEffect(() => {
    apiGetValuations({ includeDeleted: true })
      .then(data => { setRows(data); setLoading(false) })
      .catch(() => { setError('ไม่สามารถโหลดข้อมูลได้'); setLoading(false) })
  }, [])

  // กล่องยืนยันซ่อน: ย้ายโฟกัสเข้าช่องเหตุผลตอนเปิด · Esc ปิด · Tab วนในกล่อง · ปิดแล้วคืนโฟกัสให้ปุ่มที่กด (aria-modal ต้องทำจริง ไม่ใช่แค่ประกาศ)
  const hideDialogRef = useRef(null)
  useEffect(() => {
    if (!confirmRow) return undefined
    const trigger = document.activeElement
    const dialog = hideDialogRef.current
    const focusables = () => Array.from(dialog?.querySelectorAll('textarea, button, input') || []).filter(el => !el.disabled)
    dialog?.querySelector('#hide-valuation-note')?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setConfirmRow(null); setHideNote(''); return }
      if (e.key !== 'Tab') return
      const items = focusables()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      else if (!dialog?.contains(document.activeElement)) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (trigger && typeof trigger.focus === 'function' && document.contains(trigger)) trigger.focus()
    }
  }, [confirmRow])

  // โมดัลแก้เปิดอยู่ระหว่างโหลดรุ่น: พอรู้รุ่นแล้ว อัตราบังคับขายตั้งต้นของแถวที่ไม่ได้จดรุ่นต้องมาจากรุ่นที่โหลดได้ (ช่องคิดใหม่และปุ่มบันทึกถูกกันไว้จนถึงตอนนั้น)
  const prevPolicyStatusRef = useRef(policyStatus)
  useEffect(() => {
    const was = prevPolicyStatusRef.current
    prevPolicyStatusRef.current = policyStatus
    if (was === 'ready' || policyStatus !== 'ready' || !editRow) return
    const rp = numbersForRow(editRow, policy)
    if (rp.fromRow) return
    setEditForm(p => ({ ...p, fsvRate: historyBaseFsvRate(editRow, rp.numbers) }))
  }, [policyStatus, policy, editRow])

  const openEdit = (row) => {
    setEditForm({
      'รหัส/ชื่อทรัพย์': row['รหัส/ชื่อทรัพย์'] || '',
      'วันที่ประเมิน': row['วันที่ประเมิน'] || '',
      'ผู้ประเมิน': row['ผู้ประเมิน'] || '',
      'ประเภทการประเมิน': row['ประเภทการประเมิน'] || '',
      'มูลค่าตลาดรวม': row['มูลค่าตลาดรวม'] || '',
      'FSV (80%)': row['FSV (80%)'] || '',
      'วงเงินแนะนำ': row['วงเงินแนะนำ'] || '',
      'Property Score': row['Property Score'] || '',
      'LTV Rate (%)': row['LTV Rate (%)'] || '',
      'วงเงินที่ลูกค้าขอ': row['วงเงินที่ลูกค้าขอ'] || '',
      'ปัจจัยเสี่ยง': row['ปัจจัยเสี่ยง'] || '',
      'หมายเหตุ': row['หมายเหตุ'] || '',
      'สถานะ': row['สถานะ'] || 'รอดำเนินการ',
      deeds: Array.isArray(row.deeds) && row.deeds.length > 0 ? row.deeds : [EMPTY_DEED()],
      // อัตราบังคับขายจริงของรายการ (fsv ÷ ราคาตลาด) — เดิมคิดใหม่ที่ 80% ตายตัว ทั้งที่ฟอร์มใช้ 60–78% ตามประเภทและความเสี่ยง
      // แถวที่เคยพิมพ์ fsv เองอาจเกิน 100% → บีบไว้ในช่วงที่ระบบใช้จริงก่อนคิดต่อ · ไม่มีข้อมูลใช้อัตราตั้งต้นของประเภทย่อย ไม่ใช่ 72% เสมอ
      // ชุด 2: อัตราตั้งต้นมาจากตัวเลขนโยบาย "ของแถวนี้" (form_snapshot.policy) ไม่ใช่รุ่นปัจจุบัน
      fsvRate: historyBaseFsvRate(row, numbersForRow(row, policy).numbers),
    })
    setEditRow(row)
  }

  const handleUpdate = async () => {
    if (!editRow) return
    // ชุด 2: แถวที่ไม่ได้จดรุ่นไว้คิดด้วยรุ่นปัจจุบัน → ต้องรู้รุ่นปัจจุบันก่อนบันทึก (ด่านเดียวกับปุ่มบันทึกของฟอร์มหลัก ปุ่มปิดอยู่แล้ว ด่านนี้กันทางลัด)
    if (!numbersForRow(editRow, policy).fromRow && policyStatus !== 'ready') { showToast('รอโหลดตัวเลขนโยบายให้เสร็จก่อนบันทึก — รายการนี้ไม่ได้จดรุ่นไว้ จึงต้องคิดด้วยรุ่นปัจจุบัน', 'error'); return }
    // กติกาธุรกิจ: มูลค่าประเมินต้องมีวันที่ประเมินทุกครั้ง (ลบวันที่ทิ้งแล้วบันทึกไม่ได้)
    if (!parseIsoDate(editForm['วันที่ประเมิน'])) { showToast('วันที่ประเมินยังว่างหรืออ่านไม่ได้ พิมพ์ วว/ดด/ปปปป เป็นปี พ.ศ.', 'error'); return }
    setSaving(true)
    try {
      await apiUpdateValuation(editRow['_rowIndex'], editForm)
      setRows(prev => prev.map(r =>
        r['_rowIndex'] === editRow['_rowIndex'] ? { ...r, ...editForm } : r
      ))
      setEditRow(null)
    } catch (e) {
      showToast('เกิดข้อผิดพลาด: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  // ซ่อนรายการ (ชุด 2 แทน "ลบถาวร"): เขียน deleted_at + เหตุผล แถวยังอยู่ สลับดูและเรียกคืนได้ · อัปเดตหน้าจอหลังเซิร์ฟเวอร์ตอบสำเร็จเท่านั้น
  const handleDelete = async (row, note = '') => {
    const rowIndex = row['_rowIndex']
    if (!rowIndex) { showToast('ไม่พบ index ของรายการ — กรุณา reload แล้วลองใหม่'); return }
    setDeletingIdx(rowIndex)
    try {
      // ส่งหมายเหตุเดิมของแถวไปด้วย: ซ่อนซ้ำหลังเรียกคืนต่อท้ายประวัติ ไม่ล้าง · ค่าบนจอใช้ของที่เขียนจริง
      const result = await apiDeleteValuation(rowIndex, note, row.deletedNote)
      setRows(prev => prev.map(r => r['_rowIndex'] === rowIndex ? { ...r, deletedAt: result.deletedAt, deletedNote: result.deletedNote } : r))
      onHiddenChange?.(rowIndex, true)
      setConfirmRow(null)
      setHideNote('')
      showToast('ซ่อนรายการแล้ว — เรียกคืนได้จาก "แสดงรายการที่ซ่อนไว้"', 'success')
    } catch (e) {
      showToast('ซ่อนไม่สำเร็จ: ' + e.message, 'error')
    } finally {
      setDeletingIdx(null)
    }
  }
  const handleRestore = async (row) => {
    const rowIndex = row['_rowIndex']
    setRestoringIdx(rowIndex)
    try {
      const result = await apiRestoreValuation(rowIndex, row.deletedNote)
      setRows(prev => prev.map(r => r['_rowIndex'] === rowIndex ? { ...r, deletedAt: '', deletedNote: result.deletedNote || '' } : r))
      onHiddenChange?.(rowIndex, false)
      showToast('เรียกคืนรายการแล้ว', 'success')
    } catch (e) {
      showToast('เรียกคืนไม่สำเร็จ: ' + e.message, 'error')
    } finally {
      setRestoringIdx(null)
    }
  }

  if (loading) return <div style={{ textAlign: 'center', padding: 40, color: BRAND.textSec }}>กำลังโหลด...</div>
  if (error) return <div style={{ textAlign: 'center', padding: 40, color: 'var(--ax-c-fca5a5)' }}>⚠️ {error}</div>

  const hidden = hiddenCount(rows)
  const shown = showHidden ? rows : visibleRows(rows)
  // softDeleteReady() เป็น false หลังการซ่อนครั้งแรกล้มเพราะยังไม่มีคอลัมน์ (ยังไม่รัน SQL) — หน้าจอบอกตรง ๆ แทนปุ่มที่กดแล้วพัง
  const softDeleteOk = softDeleteReady()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* ซ่อนรายการ (แทนการลบถาวร · ชุด 2) — ไม่ใช้ window.confirm */}
      {confirmRow && (
        <div ref={hideDialogRef} role="dialog" aria-modal="true" aria-labelledby="hide-valuation-title" style={{ position: 'fixed', inset: 0, background: 'var(--ax-c-r0-0-0-a600)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: BRAND.bgCard, border: `1px solid ${BRAND.border}`, borderRadius: 16, padding: 24, maxWidth: 400, width: '100%' }}>
            <div id="hide-valuation-title" style={{ fontWeight: 700, fontSize: 16, color: BRAND.textPri, marginBottom: 6, textAlign: 'center' }}>ซ่อนรายการประเมินนี้?</div>
            <div style={{ fontSize: 13, color: BRAND.textSec, marginBottom: 4, textAlign: 'center' }}>
              {confirmRow['รหัส/ชื่อทรัพย์'] || '—'}
            </div>
            <div style={{ fontSize: 12, color: BRAND.textMut, marginBottom: 12, textAlign: 'center', lineHeight: 1.6 }}>
              รายการจะหายจากหน้าประวัติ หน้านายทุน และตัวเลือกที่อ้างถึง แต่ข้อมูลยังอยู่ในระบบ เรียกคืนได้ทุกเมื่อจาก "แสดงรายการที่ซ่อนไว้" (ระบบไม่ลบข้อมูลลูกค้า)
            </div>
            <label htmlFor="hide-valuation-note" style={{ display: 'block', fontSize: 11, color: BRAND.textSec, marginBottom: 4 }}>เหตุผลที่ซ่อน (ไม่บังคับ · เช่น บันทึกซ้ำ ลูกค้ายกเลิก)</label>
            <textarea id="hide-valuation-note" value={hideNote} onChange={e => setHideNote(e.target.value)} rows={2} maxLength={300}
              style={{ width: '100%', boxSizing: 'border-box', background: 'var(--ax-c-r255-255-255-a60)', border: `1px solid ${BRAND.border}`, borderRadius: 8, color: BRAND.textPri, fontSize: 13, padding: '8px 10px', outline: 'none', resize: 'vertical', fontFamily: 'inherit', marginBottom: 12 }} />
            {!softDeleteOk && <div style={{ fontSize: 12, color: 'var(--ax-c-fca5a5)', marginBottom: 12, lineHeight: 1.5 }}>ยังซ่อนไม่ได้: ต้องรันไฟล์ supabase_valuation_soft_delete.sql ใน Supabase ครั้งเดียว — รายการยังอยู่ ไม่ได้ลบ</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => { setConfirmRow(null); setHideNote('') }}
                style={{ flex: 1, padding: '10px', borderRadius: 10, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 13, cursor: 'pointer', fontWeight: 600 }}
              >
                ยกเลิก
              </button>
              <button
                onClick={() => handleDelete(confirmRow, hideNote)}
                disabled={deletingIdx !== null || !softDeleteOk}
                style={{ flex: 1, padding: '10px', borderRadius: 10, border: 'none', background: BRAND.teal, color: 'var(--ax-c-000)', fontSize: 13, cursor: deletingIdx !== null || !softDeleteOk ? 'not-allowed' : 'pointer', fontWeight: 700, opacity: deletingIdx !== null || !softDeleteOk ? 0.6 : 1 }}
              >
                {deletingIdx !== null ? '⏳ กำลังซ่อน...' : 'ซ่อนรายการ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editRow && (() => {
        const inp = { width: '100%', background: 'var(--ax-c-r255-255-255-a60)', border: `1px solid ${BRAND.border}`, borderRadius: 8, color: BRAND.textPri, fontSize: 13, padding: '8px 10px', outline: 'none', marginTop: 4 }
        const lbl = { fontSize: 11, color: BRAND.textSec, display: 'block', marginBottom: 2 }
        // สูตรคิดใหม่ (LTV ถูกเพดานกลุ่มความเสี่ยงตัด · เปลี่ยนคะแนนแล้วอัตราบังคับขายตามกลุ่มใหม่) อยู่ใน historyRecalc (มีเทสต์)
        // และใช้ตัวเลขนโยบาย "ของแถวนี้" — แก้คะแนนแล้ววงเงินต้องขยับตามคะแนน ไม่ใช่ตามรุ่นที่เปลี่ยนไปหลังบันทึก
        const rowPolicy = numbersForRow(editRow, policy)
        // แถวที่ไม่ได้จดรุ่นไว้ + ยังไม่รู้รุ่นปัจจุบัน (กำลังโหลด/โหลดไม่ได้) = ห้ามคิดใหม่และห้ามบันทึก (ด่านเดียวกับฟอร์มหลัก ไม่ผ่อน)
        const needsPolicy = !rowPolicy.fromRow && policyStatus !== 'ready'
        const RECALC_KEYS = ['มูลค่าตลาดรวม', 'LTV Rate (%)', 'Property Score']
        const ef = (k, v) => setEditForm(p => {
          const next = { ...p, [k]: v }
          if (RECALC_KEYS.includes(k)) Object.assign(next, historyRecalc(next, k, rowPolicy.numbers))
          return next
        })
        // วันที่ประเมิน: ว่าง (ลบทิ้ง) · ค่าเก่าที่ไม่ใช่ ISO (เช่นเคยพิมพ์ พ.ศ. ลงช่อง ค.ศ.) · พิมพ์ใหม่แล้วอ่านไม่ได้ (ช่องส่ง '') = ยังบันทึกไม่ได้ — มูลค่าประเมินต้องมีวันที่ประเมินเสมอ
        const editDateBad = !parseIsoDate(editForm['วันที่ประเมิน'])
        const saveBlocked = saving || editDateBad || needsPolicy
        const saveTitle = needsPolicy ? 'รอโหลดตัวเลขนโยบายให้เสร็จก่อนบันทึก' : editDateBad ? 'วันที่ประเมินยังว่างหรืออ่านไม่ได้ พิมพ์ วว/ดด/ปปปป เป็นปี พ.ศ.' : undefined
        return (
          <div style={{ position: 'fixed', inset: 0, background: 'var(--ax-c-r0-0-0-a750)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
            <div style={{ background: BRAND.bgCard, border: `1px solid ${BRAND.border}`, borderRadius: 16, padding: 24, maxWidth: 580, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <div style={{ fontWeight: 800, fontSize: 16, color: BRAND.textPri }}>✏️ แก้ไขรายการประเมิน</div>
                <button onClick={() => setEditRow(null)} style={{ background: 'none', border: 'none', color: BRAND.textSec, fontSize: 18, cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ fontSize: 11, color: BRAND.textSec, marginBottom: 12, lineHeight: 1.5 }}>{rowPolicy.label}</div>
              {needsPolicy && (
                <div role="alert" style={{ fontSize: 12, color: 'var(--ax-c-fca5a5)', marginBottom: 12, lineHeight: 1.5 }}>
                  {policyStatus === 'loading'
                    ? 'กำลังโหลดตัวเลขนโยบายปัจจุบัน — ช่องที่คิดวงเงินใหม่และปุ่มบันทึกจะเปิดเมื่อโหลดเสร็จ'
                    : 'โหลดตัวเลขนโยบายปัจจุบันไม่ได้ — รายการนี้ไม่ได้จดรุ่นไว้ จึงยังแก้ตัวเลขและบันทึกไม่ได้ (กด "ลองโหลดใหม่" ที่แถบเตือนของหน้าประเมิน)'}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {[['รหัส/ชื่อทรัพย์','text'],['วันที่ประเมิน','date'],['ผู้ประเมิน','text'],['ประเภทการประเมิน','text']].map(([k, t]) => (
                  <div key={k}>
                    <label style={lbl}>{t === 'date' ? `${k} (พ.ศ.)` : k}</label>
                    {t === 'date'
                      ? <BeDateInput label={k} value={editForm[k]} onChange={iso => ef(k, iso)} inline inputProps={{ style: { ...inp, paddingRight: 38 } }} />
                      : <input type={t} value={editForm[k]} onChange={e => ef(k, e.target.value)} style={inp} />}
                  </div>
                ))}
              </div>

              <div style={{ margin: '14px 0 8px', fontSize: 12, fontWeight: 700, color: BRAND.gold }}>💰 ผลการประเมิน</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {[['มูลค่าตลาดรวม','number'],['FSV (80%)','number', `ราคาบังคับขาย (${Math.round((Number(editForm.fsvRate) || 0.72) * 100)}% ของราคาตลาด)`],['วงเงินแนะนำ','number'],['วงเงินที่ลูกค้าขอ','number'],['Property Score','number'],['LTV Rate (%)','number']].map(([k, t, label]) => {
                  const locked = needsPolicy && RECALC_KEYS.includes(k)
                  return (
                    <div key={k}>
                      <label style={lbl}>{label || k}</label>
                      <input type={t} value={editForm[k]} onChange={e => ef(k, e.target.value)} disabled={locked} title={locked ? 'รอโหลดตัวเลขนโยบายให้เสร็จก่อนแก้ช่องนี้' : undefined} style={{ ...inp, opacity: locked ? 0.6 : 1 }} />
                    </div>
                  )
                })}
              </div>

              <div style={{ margin: '14px 0 8px', fontSize: 12, fontWeight: 700, color: BRAND.gold }}>📋 อื่นๆ</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={lbl}>สถานะ</label>
                  <select value={editForm['สถานะ']} onChange={e => ef('สถานะ', e.target.value)} style={{ ...inp, cursor: 'pointer' }}>
                    {['รอดำเนินการ','อนุมัติแล้ว','ปฏิเสธ','ยกเลิก'].map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label style={lbl}>ปัจจัยเสี่ยง</label>
                  <input type="text" value={editForm['ปัจจัยเสี่ยง']} onChange={e => ef('ปัจจัยเสี่ยง', e.target.value)} style={inp} />
                </div>
              </div>
              <div style={{ marginTop: 12 }}>
                <label style={lbl}>หมายเหตุ</label>
                <textarea value={editForm['หมายเหตุ']} onChange={e => ef('หมายเหตุ', e.target.value)}
                  rows={3} style={{ ...inp, resize: 'vertical', fontFamily: 'inherit' }} />
              </div>

              <div style={{ margin: '16px 0 8px', fontSize: 12, fontWeight: 700, color: BRAND.gold }}>
                📄 รายการโฉนด ({(editForm.deeds || []).length} แปลง)
              </div>
              {(editForm.deeds || []).map((deed, idx) => (
                <div key={deed.id || idx} style={{ background: BRAND.bg, borderRadius: 10, padding: 12, marginBottom: 10, border: `1px solid ${BRAND.border}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: BRAND.textPri }}>โฉนดที่ {idx + 1}</div>
                    {(editForm.deeds || []).length > 1 && (
                      <button
                        onClick={() => setEditForm(p => ({ ...p, deeds: p.deeds.filter((_, i) => i !== idx) }))}
                        style={{ fontSize: 10, padding: '3px 8px', borderRadius: 5, border: '1px solid rgba(239,68,68,0.4)', background: 'transparent', color: 'var(--ax-c-fca5a5)', cursor: 'pointer' }}
                      >ลบ</button>
                    )}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={lbl}>เลขโฉนด</label>
                      <input value={deed.titleDeedNo || ''} onChange={e => setEditForm(p => ({ ...p, deeds: p.deeds.map((d, i) => i === idx ? { ...d, titleDeedNo: e.target.value } : d) }))} style={inp} />
                    </div>
                    <div>
                      <label style={lbl}>ไร่</label>
                      <input type="number" value={deed.areaRai ?? 0} onChange={e => setEditForm(p => ({ ...p, deeds: p.deeds.map((d, i) => i === idx ? { ...d, areaRai: +e.target.value } : d) }))} style={inp} />
                    </div>
                    <div>
                      <label style={lbl}>งาน</label>
                      <input type="number" value={deed.areaNgan ?? 0} onChange={e => setEditForm(p => ({ ...p, deeds: p.deeds.map((d, i) => i === idx ? { ...d, areaNgan: +e.target.value } : d) }))} style={inp} />
                    </div>
                    <div>
                      <label style={lbl}>ตร.ว.</label>
                      <input type="number" value={deed.areaSqw ?? 0} onChange={e => setEditForm(p => ({ ...p, deeds: p.deeds.map((d, i) => i === idx ? { ...d, areaSqw: +e.target.value } : d) }))} style={inp} />
                    </div>
                    <div>
                      <label style={lbl}>ราคาประเมินกรมฯ (บ./ตร.ว.)</label>
                      <input type="number" value={deed.govPrice ?? 0} onChange={e => setEditForm(p => ({ ...p, deeds: p.deeds.map((d, i) => i === idx ? { ...d, govPrice: +e.target.value } : d) }))} style={inp} />
                    </div>
                  </div>
                </div>
              ))}
              <button
                onClick={() => setEditForm(p => ({ ...p, deeds: [...(p.deeds || []), EMPTY_DEED()] }))}
                style={{ width: '100%', padding: '8px', borderRadius: 8, border: `1px dashed ${BRAND.gold}`, background: 'transparent', color: BRAND.gold, fontSize: 12, cursor: 'pointer', marginBottom: 4 }}
              >+ เพิ่มโฉนด</button>

              <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                <button onClick={() => setEditRow(null)} style={{ flex: 1, padding: '10px', borderRadius: 10, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 13, cursor: 'pointer' }}>ยกเลิก</button>
                <button onClick={handleUpdate} disabled={saveBlocked} title={saveTitle} style={{ flex: 2, padding: '10px', borderRadius: 10, border: 'none', background: BRAND.teal, color: 'var(--ax-c-000)', fontSize: 13, fontWeight: 700, cursor: saveBlocked ? 'not-allowed' : 'pointer', opacity: saveBlocked ? 0.6 : 1 }}>
                  {saving ? '⏳ กำลังบันทึก...' : '💾 บันทึกการแก้ไข'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Detail Modal */}
      {detailRow && (
        <div style={{ position: 'fixed', inset: 0, background: 'var(--ax-c-r0-0-0-a700)', zIndex: 9998, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
          <div style={{ background: BRAND.bgCard, border: `1px solid ${BRAND.border}`, borderRadius: 16, padding: 24, maxWidth: 640, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ fontWeight: 800, fontSize: 16, color: BRAND.textPri }}>📋 รายละเอียดการประเมิน</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => printHistoryRow(detailRow)} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: BRAND.gold, color: 'var(--ax-c-000)', fontSize: 12, cursor: 'pointer', fontWeight: 700 }}>📄 PDF</button>
                <button onClick={() => setDetailRow(null)} style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 12, cursor: 'pointer' }}>✕ ปิด</button>
              </div>
            </div>
            <div style={{ fontWeight: 700, fontSize: 17, color: BRAND.textPri, marginBottom: 4 }}>{detailRow['รหัส/ชื่อทรัพย์'] || '—'}</div>
            <div style={{ fontSize: 12, color: BRAND.textSec, marginBottom: 16 }}>
              {detailRow['ประเภทการประเมิน']} • {detailRow['ประเภทย่อย']} • {detailRow['จังหวัด']} • วันที่บันทึก: {detailRow['วันที่บันทึก']}
            </div>
            <PropertyImageGallery images={detailRow.propertyImages} compact />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 8, marginBottom: 16 }}>
              {[['มูลค่าตลาด', `฿${fmt(detailRow['มูลค่าตลาดรวม'])}`], [fsvRateOf(detailRow) != null ? `ราคาบังคับขาย (${Math.round(fsvRateOf(detailRow) * 100)}%)` : 'ราคาบังคับขาย', `฿${fmt(detailRow['FSV (80%)'])}`], ['วงเงินแนะนำ', `฿${fmt(detailRow['วงเงินแนะนำ'])}`], ['Property Score', `${detailRow['Property Score']}/100`], ['วงเงินที่ลูกค้าขอ', `฿${fmt(detailRow['วงเงินที่ลูกค้าขอ'])}`], ['LTV ลูกค้า (%)', `${detailRow['LTV ลูกค้า (% ต่อตลาด)'] || '—'}%`]].map(([k, v]) => (
                <div key={k} style={{ background: BRAND.bg, borderRadius: 8, padding: '8px 12px' }}>
                  <div style={{ fontSize: 10, color: BRAND.textMut }}>{k}</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: BRAND.teal }}>{v}</div>
                </div>
              ))}
            </div>
            {/* โฉนดทั้งหมด */}
            {(() => {
              const deeds = Array.isArray(detailRow.deeds) && detailRow.deeds.length > 0 ? detailRow.deeds : null
              if (!deeds) return null
              const totalSqw = deeds.reduce((s, d) => s + (d.areaRai||0)*400 + (d.areaNgan||0)*100 + +(d.areaSqw||0), 0)
              return (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: BRAND.gold, marginBottom: 6 }}>📄 รายการโฉนด ({deeds.length} แปลง • รวม {fmt(totalSqw)} ตร.ว.)</div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                      <thead>
                        <tr style={{ borderBottom: `1px solid ${BRAND.border}` }}>
                          {['#', 'เลขโฉนด', 'เลขที่ดิน', 'เนื้อที่', 'ราคาประเมินรัฐ'].map(h => (
                            <th key={h} style={{ padding: '5px 8px', color: BRAND.textSec, fontWeight: 600, textAlign: 'left', whiteSpace: 'nowrap' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {deeds.map((d, i) => {
                          const sqw = (d.areaRai||0)*400 + (d.areaNgan||0)*100 + +(d.areaSqw||0)
                          const area = [(d.areaRai>0 ? `${d.areaRai} ไร่` : ''), (d.areaNgan>0 ? `${d.areaNgan} งาน` : ''), (d.areaSqw>0 ? `${d.areaSqw} ตร.ว.` : '')].filter(Boolean).join(' ') || `${sqw} ตร.ว.`
                          return (
                            <tr key={i} style={{ borderBottom: `1px solid ${BRAND.border}` }}>
                              <td style={{ padding: '5px 8px', color: BRAND.textMut }}>{i+1}</td>
                              <td style={{ padding: '5px 8px', color: BRAND.teal, fontWeight: 600 }}>{d.titleDeedNo || '—'}</td>
                              <td style={{ padding: '5px 8px', color: BRAND.textPri }}>{d.landNo || '—'}</td>
                              <td style={{ padding: '5px 8px', color: BRAND.textPri, whiteSpace: 'nowrap' }}>{area}</td>
                              <td style={{ padding: '5px 8px', color: BRAND.textPri }}>{d.govPrice ? `฿${fmt(d.govPrice)}/ตร.ว.` : '—'}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            })()}
            {[['📋 รายละเอียดทรัพย์', [['ประเภทอสังหาฯ', detailRow['ประเภทอสังหาฯ']], ['ประเภทย่อย', detailRow['ประเภทย่อย']], ['เนื้อที่รวม', `${detailRow['ตร.ว.รวม'] ? fmt(detailRow['ตร.ว.รวม']) + ' ตร.ว.' : (detailRow['ไร่'] || 0) + ' ไร่ ' + (detailRow['งาน'] || 0) + ' งาน ' + (detailRow['ตร.ว.'] || 0) + ' ตร.ว.'}`], ['ทำเล', detailRow['ทำเล']], ['ผังเมือง', detailRow['ผังเมือง']], ['สภาพดิน', detailRow['สภาพดิน']], ['ผู้ประเมิน', detailRow['ผู้ประเมิน']]]], ['⚠️ ปัจจัยเสี่ยงและหมายเหตุ', [['ปัจจัยเสี่ยง', detailRow['ปัจจัยเสี่ยง']], ['หมายเหตุ', detailRow['หมายเหตุ']], ['Comp ราคา', detailRow['Comp (บ./ตร.ว.)']], ['แหล่ง Comp', detailRow['แหล่ง Comp']]]]].map(([title, fields]) => (
              <div key={title} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: BRAND.gold, marginBottom: 6 }}>{title}</div>
                {fields.map(([k, v]) => (
                  <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: `1px solid ${BRAND.border}`, fontSize: 12 }}>
                    <span style={{ color: BRAND.textSec }}>{k}</span>
                    <span style={{ color: BRAND.textPri, textAlign: 'right', maxWidth: '55%' }}>{v || '—'}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* แถบเครื่องมืออยู่ก่อนข้อความ "ไม่มีรายการ": ซ่อนครบทุกรายการแล้วยังสลับกลับมาดูได้ */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 4 }}>
        <div style={{ fontWeight: 700, fontSize: 16, color: BRAND.textPri }}>
          📋 ประวัติการประเมิน ({shown.length} รายการ)
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: BRAND.textSec, cursor: 'pointer' }}>
          <input type="checkbox" checked={showHidden} onChange={e => setShowHidden(e.target.checked)} />
          แสดงรายการที่ซ่อนไว้{hidden > 0 ? ` (${hidden})` : ''}
        </label>
        {!softDeleteOk && (
          <span style={{ fontSize: 11, padding: '2px 10px', borderRadius: 20, border: `1px solid ${BRAND.gold}`, color: BRAND.gold }}>ยังไม่ได้รัน supabase_valuation_soft_delete.sql — ซ่อนรายการไม่ได้</span>
        )}
      </div>
      {shown.length === 0 && (
        <div style={{ textAlign: 'center', padding: 40, color: BRAND.textSec }}>
          {rows.length === 0 ? 'ยังไม่มีข้อมูลการประเมิน' : `ไม่มีรายการที่แสดง · ซ่อนไว้ ${hidden} รายการ`}
        </div>
      )}
      {[...shown].reverse().map((row, i) => {
        const isContracted = row['สถานะ'] === 'สร้างสัญญาแล้ว'
        const isHidden = isHiddenRow(row)
        const isExpanded = expandedContracted[row['_rowIndex'] || i]
        return (
        <Card key={row['_rowIndex'] || i} style={{ padding: 16, opacity: isHidden ? 0.65 : isContracted ? 0.75 : 1, borderStyle: isHidden ? 'dashed' : 'solid' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: isContracted && !isExpanded ? 0 : 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ fontWeight: 700, color: isContracted ? BRAND.textSec : BRAND.textPri, fontSize: 15 }}>{row['รหัส/ชื่อทรัพย์'] || '—'}</div>
                {isHidden && (
                  <span style={{ padding: '2px 8px', borderRadius: 6, border: `1px solid ${BRAND.gold}`, color: BRAND.gold, fontSize: 10, fontWeight: 700 }}>ซ่อนไว้</span>
                )}
                {isContracted && (
                  <button
                    onClick={() => setExpandedContracted(p => ({ ...p, [row['_rowIndex'] || i]: !isExpanded }))}
                    style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid rgba(99,102,241,0.3)', background: 'rgba(99,102,241,0.08)', color: 'var(--ax-c-a5b4fc)', fontSize: 10, cursor: 'pointer' }}
                  >
                    {isExpanded ? '▲ ย่อ' : '▼ ดูข้อมูล'}
                  </button>
                )}
              </div>
              <div style={{ fontSize: 12, color: BRAND.textSec, marginTop: 2 }}>
                {row['ประเภทการประเมิน']} • {row['ประเภทย่อย']} • {row['จังหวัด']}
              </div>
              {isHidden && (
                <div style={{ fontSize: 11, color: BRAND.gold, marginTop: 2 }}>
                  ซ่อนเมื่อ {dateTh(hiddenDateIso(row.deletedAt))}{row.deletedNote ? ` · ${row.deletedNote}` : ''}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 11, color: BRAND.textMut }}>{row['วันที่บันทึก']}</div>
                {(() => {
                  const st = INVESTOR_STATUS_COLORS[row['สถานะ']]
                  return st ? (
                    <span style={{ background: st.bg, border: `1px solid ${st.border}`, borderRadius: 20, padding: '2px 10px', fontSize: 11, color: st.text }}>{row['สถานะ']}</span>
                  ) : (
                    <span style={{ background: 'rgba(100,116,139,0.15)', border: '1px solid rgba(100,116,139,0.4)', borderRadius: 20, padding: '2px 10px', fontSize: 11, color: BRAND.textSec }}>{row['สถานะ'] || 'รอดำเนินการ'}</span>
                  )
                })()}
              </div>
              {/* ปุ่มส่งนายทุน — แสดงเมื่อยังไม่ถูกอนุมัติ/ปฏิเสธ/สร้างสัญญาแล้ว */}
              {(row['สถานะ'] !== 'อนุมัติ' && row['สถานะ'] !== 'ปฏิเสธ' && row['สถานะ'] !== 'สร้างสัญญาแล้ว') && (
                <button
                  onClick={() => sendToInvestor(row)}
                  disabled={sendingRow === row['_rowIndex']}
                  title="ส่งให้นายทุนตัดสินใจ"
                  style={{ padding: '5px 9px', borderRadius: 8, border: '1px solid rgba(45,212,191,0.4)', background: 'rgba(45,212,191,0.1)', color: BRAND.teal, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', fontWeight: 600 }}
                >
                  {sendingRow === row['_rowIndex'] ? '⏳' : '📤 ส่งนายทุน'}
                </button>
              )}
              {row['สถานะ'] !== 'สร้างสัญญาแล้ว' && (
                <button
                  onClick={() => openEdit(row)}
                  title="แก้ไขข้อมูล"
                  style={{ padding: '5px 9px', borderRadius: 8, border: `1px solid rgba(99,102,241,0.3)`, background: 'rgba(99,102,241,0.08)', color: 'var(--ax-c-a5b4fc)', fontSize: 14, cursor: 'pointer', lineHeight: 1 }}
                >
                  ✏️
                </button>
              )}
              <button
                onClick={() => setDetailRow(row)}
                title="ดูรายละเอียด"
                style={{ padding: '5px 9px', borderRadius: 8, border: `1px solid rgba(45,212,191,0.3)`, background: 'rgba(45,212,191,0.08)', color: BRAND.teal, fontSize: 14, cursor: 'pointer', lineHeight: 1 }}
              >
                👁️
              </button>
              <button
                onClick={() => printHistoryRow(row)}
                title="โหลด PDF"
                style={{ padding: '5px 9px', borderRadius: 8, border: `1px solid rgba(245,158,11,0.3)`, background: 'rgba(245,158,11,0.08)', color: BRAND.gold, fontSize: 14, cursor: 'pointer', lineHeight: 1 }}
              >
                📄
              </button>
              {isHidden ? (
                <button
                  onClick={() => handleRestore(row)}
                  disabled={restoringIdx === row['_rowIndex']}
                  title="เรียกคืนรายการที่ซ่อนไว้"
                  style={{ padding: '5px 9px', borderRadius: 8, border: `1px solid ${BRAND.teal}`, background: 'transparent', color: BRAND.teal, fontSize: 12, cursor: 'pointer', fontWeight: 600, whiteSpace: 'nowrap' }}
                >
                  {restoringIdx === row['_rowIndex'] ? '⏳' : '↩ เรียกคืน'}
                </button>
              ) : (
                <button
                  onClick={() => { setHideNote(''); setConfirmRow(row) }}
                  title="ซ่อนรายการนี้ (ไม่ลบข้อมูล เรียกคืนได้)"
                  style={{ padding: '5px 9px', borderRadius: 8, border: `1px solid rgba(239,68,68,0.3)`, background: 'rgba(239,68,68,0.08)', color: 'var(--ax-c-f87171)', fontSize: 14, cursor: 'pointer', lineHeight: 1 }}
                >
                  🗑️
                </button>
              )}
            </div>
          </div>
          {(!isContracted || isExpanded) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8 }}>
                {[
                  ['มูลค่าตลาด', `฿${fmt(row['มูลค่าตลาดรวม'])}`],
                  [fsvRateOf(row) != null ? `บังคับขาย ${Math.round(fsvRateOf(row) * 100)}%` : 'ราคาบังคับขาย', `฿${fmt(row['FSV (80%)'])}`],
                  ['วงเงินแนะนำ', `฿${fmt(row['วงเงินแนะนำ'])}`],
                  ['Score', `${row['Property Score']}/100`],
                ].map(([k, v]) => (
                  <div key={k} style={{ background: BRAND.bg, borderRadius: 8, padding: '8px 10px', textAlign: 'center' }}>
                    <div style={{ fontSize: 10, color: BRAND.textMut }}>{k}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.teal, marginTop: 2 }}>{v}</div>
                  </div>
                ))}
              </div>
              {/* โฉนด summary */}
              {(() => {
                const deeds = Array.isArray(row.deeds) && row.deeds.length > 0 ? row.deeds : null
                if (!deeds) return null
                const totalSqw = deeds.reduce((s, d) => s + (d.areaRai||0)*400 + (d.areaNgan||0)*100 + +(d.areaSqw||0), 0)
                return (
                  <div style={{ padding: '8px 12px', borderRadius: 8, background: BRAND.bg, border: `1px solid ${BRAND.border}`, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: BRAND.textSec }}>📄 {deeds.length} โฉนด • {fmt(totalSqw)} ตร.ว. รวม</span>
                    <span style={{ color: BRAND.border }}>|</span>
                    {deeds.map((d, i) => (
                      <span key={i} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 6, background: 'rgba(45,212,191,0.08)', border: `1px solid rgba(45,212,191,0.2)`, color: BRAND.teal }}>
                        {d.titleDeedNo || `แปลง${i+1}`}
                        {(d.areaRai||d.areaNgan||d.areaSqw) ? ` (${[(d.areaRai>0?d.areaRai+' ไร่':''), (d.areaNgan>0?d.areaNgan+' งาน':''), (d.areaSqw>0?d.areaSqw+' ตร.ว.':'')].filter(Boolean).join(' ')})` : ''}
                      </span>
                    ))}
                  </div>
                )
              })()}
              {(row.propertyImages || []).length > 0 && (
                <div style={{ padding: '8px 12px', borderRadius: 8, background: BRAND.bg, border: `1px solid ${BRAND.border}`, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: BRAND.textSec }}>📷 {(row.propertyImages || []).length} รูป</span>
                  {(row.propertyImages || []).filter(img => img?.url).slice(0, 5).map((image, idx) => (
                    <a key={image.path || image.url || idx} href={image.url} target="_blank" rel="noopener noreferrer" style={{ width: 46, height: 34, borderRadius: 6, overflow: 'hidden', border: `1px solid ${BRAND.border}`, display: 'block', background: 'var(--ax-c-050b18)' }}>
                      <img src={image.url} alt={`รูปทรัพย์ ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
        )
      })}
    </div>
  )
}

// ── Step 1 ─────────────────────────────────────────────
function Step1({ form, update, updateDeed, addDeed, removeDeed, customers, assetCode }) {
  const subtypes = PROPERTY_SUBTYPES[form.propertyType] || ['อื่นๆ']
  const provinceChoices = form.province && !ADDRESS_PROVINCES.includes(form.province)
    ? [form.province, ...ADDRESS_PROVINCES]
    : ADDRESS_PROVINCES
  const districtOptions = useMemo(() => getDistrictsByProvince(form.province), [form.province])
  // วางข้อความจากกล่องผลลัพธ์ LandsMaps (เจ้าของค้นและคัดลอกเอง) แล้วกรอกช่องของแปลงให้ · pasteIdx = แปลงที่เปิดกล่องวางอยู่
  const [pasteIdx, setPasteIdx] = useState(null)
  const [pasteText, setPasteText] = useState('')
  const [pasteResult, setPasteResult] = useState(null)
  const applyLandsMaps = (idx, text) => {
    const { fields, found } = parseLandsMapsText(text)
    if (found.length === 0) { setPasteResult({ idx, tone: 'error', text: 'อ่านข้อมูลจากข้อความนี้ไม่ได้ ให้คัดลอกกล่องผลลัพธ์ของ LandsMaps ตั้งแต่ "เลขโฉนดที่ดิน" ถึง "ค่าพิกัดแปลง"' }); return }
    const conflicts = landsMapsConflicts(fields, form.deeds[idx])
    if (conflicts.length > 0 && !window.confirm('ข้อมูลที่วางไม่ตรงกับที่กรอกไว้ในแปลงนี้\n' + conflicts.map(c => `${LANDSMAPS_FIELD_LABELS[c.key]}: ${c.from} → ${c.to}`).join('\n') + '\n\nเขียนทับด้วยข้อมูลที่วางหรือไม่')) return
    for (const key of ['titleDeedNo', 'surveyPage', 'landNo', 'mapSheet', 'areaRai', 'areaNgan', 'areaSqw', 'govPrice']) {
      if (fields[key] !== undefined) updateDeed(idx, key, fields[key])
    }
    const skipped = []
    // ที่ตั้งและพิกัดเป็นของทั้งรายการ: กรอกจากแปลงแรกเท่านั้น และเฉพาะชื่อที่มีในตัวเลือกของฟอร์ม
    if (idx === 0) {
      const province = fields.province && ADDRESS_PROVINCES.includes(fields.province) ? fields.province : ''
      if (province) {
        const district = getDistrictsByProvince(province).includes(fields.district) ? fields.district : ''
        const subdistrict = district && getSubdistrictsByDistrict(province, district).includes(fields.subdistrict) ? fields.subdistrict : ''
        update('province', province); update('district', district); update('subdistrict', subdistrict)
        if (fields.district && !district) skipped.push('district')
        if (fields.subdistrict && !subdistrict) skipped.push('subdistrict')
      } else if (fields.province) skipped.push('province', 'district', 'subdistrict')
      if (fields.lat !== undefined) { update('lat', fields.lat); update('lng', fields.lng) }
    } else skipped.push(...['province', 'district', 'subdistrict', 'coords'].filter(k => found.includes(k)))
    const filled = found.filter(k => !skipped.includes(k)).map(k => LANDSMAPS_FIELD_LABELS[k])
    const missing = Object.keys(LANDSMAPS_FIELD_LABELS).filter(k => !found.includes(k)).map(k => LANDSMAPS_FIELD_LABELS[k])
    setPasteResult({ idx, tone: 'ok', text: `กรอกให้แล้ว: ${filled.join(' · ')}` + (missing.length ? `\nไม่พบในข้อความ: ${missing.join(' · ')}` : '') + (idx > 0 && skipped.length ? '\nที่ตั้งและพิกัดใช้ของแปลงแรก ไม่ได้เปลี่ยน' : idx === 0 && skipped.length ? `\nชื่อไม่ตรงกับตัวเลือกในฟอร์ม กรุณาเลือกเอง: ${[...new Set(skipped)].map(k => LANDSMAPS_FIELD_LABELS[k]).join(' · ')}` : '') + '\nตรวจตัวเลขกับโฉนดอีกครั้งก่อนบันทึก' })
    setPasteText('')
  }
  const subdistrictOptions = useMemo(() => getSubdistrictsByDistrict(form.province, form.district), [form.province, form.district])
  const districtChoices = form.district && !districtOptions.includes(form.district)
    ? [form.district, ...districtOptions]
    : districtOptions
  const subdistrictChoices = form.subdistrict && !subdistrictOptions.includes(form.subdistrict)
    ? [form.subdistrict, ...subdistrictOptions]
    : subdistrictOptions
  const lockedSelectStyle = { opacity: 0.55, cursor: 'not-allowed' }

  const handleProvinceSelect = (province) => {
    update('province', province)
    update('district', '')
    update('subdistrict', '')
  }

  const handleDistrictSelect = (district) => {
    update('district', district)
    update('subdistrict', '')
  }

  // ── กรมธนารักษ์ lookup ────────────────────────────────
  const [trdLookup, setTrdLookup] = useState(null)
  const [imageUploading, setImageUploading] = useState(false)
  const [imageError, setImageError] = useState('')
  async function handleGovLookup(idx) {
    const deed = form.deeds[idx]
    if (!deed.landNo) { showToast('กรุณากรอกเลขที่ดินก่อน'); return }
    setTrdLookup({ deedIdx: idx, loading: true, records: [], error: null })
    try {
      const { records, total } = await searchGovPrice({
        province: form.province,
        landNo: deed.landNo,
        mapSheet: deed.mapSheet,
      })
      if (records.length === 1) {
        updateDeed(idx, 'govPrice', extractPrice(records[0]))
        setTrdLookup(null)
      } else {
        setTrdLookup({ deedIdx: idx, loading: false, records, total, error: null })
      }
    } catch (e) {
      setTrdLookup({ deedIdx: idx, loading: false, records: [], total: 0, error: e.message })
    }
  }

  const handleCustomerSelect = (val) => {
    update('linkedCustomer', val)
    if (!val) return
    const cust = customers.find(c => String(c.id || c.name) === val)
    if (!cust) return
    if (cust.type === 'ขายฝาก' || cust.type === 'จำนอง') update('assessmentType', cust.type)
    if (cust.name) update('projectName', cust.name)
  }

  const handleImageSelect = async (event) => {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (files.length === 0) return

    const currentImages = Array.isArray(form.propertyImages) ? form.propertyImages : []
    const slots = Math.max(0, VALUATION_IMAGE_LIMIT - currentImages.length)
    if (slots === 0) {
      showToast(`แนบรูปได้สูงสุด ${VALUATION_IMAGE_LIMIT} รูปต่อรายการประเมิน`)
      return
    }

    setImageUploading(true)
    setImageError('')
    const uploaded = []
    try {
      for (const file of files.slice(0, slots)) {
        const image = await uploadValuationPropertyImage(file, {
          assetCode: form.assetCode || assetCode,
          projectName: form.projectName,
          assessmentDate: form.assessmentDate,
        })
        uploaded.push(image)
      }
      if (uploaded.length > 0) {
        update('propertyImages', [...currentImages, ...uploaded])
        showToast(`อัปโหลดรูปทรัพย์ ${uploaded.length} รูปแล้ว`, 'success')
      }
      if (files.length > slots) {
        showToast(`แนบได้อีก ${slots} รูป จึงข้ามรูปที่เกินจากจำนวนสูงสุด`)
      }
    } catch (e) {
      setImageError(e.message)
      showToast(e.message)
    } finally {
      setImageUploading(false)
    }
  }

  const handleRemoveImage = async (image) => {
    const images = Array.isArray(form.propertyImages) ? form.propertyImages : []
    update('propertyImages', images.filter(item => item.path !== image.path && item.url !== image.url))
    try {
      await deleteValuationPropertyImage(image)
    } catch (e) {
      showToast('ลบไฟล์รูปจาก Storage ไม่สำเร็จ: ' + e.message)
    }
  }

  // ── ดึงข้อมูลโฉนดจากประวัติเดิม (ลูกค้าที่มีสัญญาแล้ว + ประวัติการประเมิน) ─────────────────
  const [deedPicker, setDeedPicker] = useState(null) // { query, candidates, loading }

  // ตาราง customers เก็บโฉนดแบบ { no, area: "0-1-75.4 ไร่", amphoe, landNo, mapRef, tambon, province, surveyPage }
  function parseCustomerDeedArea(areaStr) {
    const parts = String(areaStr || '').replace(/ไร่|งาน|ตร\.?ว\.?/g, '').trim().split('-').map(s => parseFloat(s) || 0)
    return { areaRai: parts[0] || 0, areaNgan: parts[1] || 0, areaSqw: parts[2] || 0 }
  }

  function customerToDeedCandidate(cust) {
    if (!Array.isArray(cust.deeds) || cust.deeds.length === 0) return null
    return {
      key: 'cust-' + (cust.id || cust.name),
      source: 'ลูกค้าเดิม',
      label: cust.name,
      subLabel: cust.type || '',
      deeds: cust.deeds.map(d => ({
        id: Date.now() + Math.random(),
        titleDeedNo: d.no || '',
        mapSheet: d.mapRef || '',
        surveyPage: d.surveyPage || '',
        landNo: d.landNo || '',
        govPrice: 0,
        ...parseCustomerDeedArea(d.area),
      })),
      province: cust.deeds[0]?.province || '',
      district: cust.deeds[0]?.amphoe || '',
      subdistrict: cust.deeds[0]?.tambon || '',
    }
  }

  // ตาราง valuations เก็บโฉนดตรงกับ shape ของฟอร์มอยู่แล้ว
  function valuationToDeedCandidate(row) {
    if (!Array.isArray(row.deeds) || row.deeds.length === 0) return null
    return {
      key: 'val-' + row._rowIndex,
      source: 'ประวัติประเมิน',
      label: row['ชื่อลูกค้า'] || row['รหัส/ชื่อทรัพย์'] || '—',
      subLabel: row['วันที่ประเมิน'] ? dateTh(row['วันที่ประเมิน']) : '',
      deeds: row.deeds.map(d => ({ ...d, id: Date.now() + Math.random() })),
      province: row['จังหวัด'] || '',
      district: row['อำเภอ/เขต'] || '',
      subdistrict: row['ตำบล/แขวง'] || '',
    }
  }

  async function openDeedPicker() {
    const fromCustomers = customers.map(customerToDeedCandidate).filter(Boolean)
    setDeedPicker({ query: '', candidates: fromCustomers, loading: true })
    try {
      const rows = await apiGetValuations()
      const fromValuations = rows.map(valuationToDeedCandidate).filter(Boolean)
      setDeedPicker({ query: '', candidates: [...fromCustomers, ...fromValuations], loading: false })
    } catch (e) {
      setDeedPicker({ query: '', candidates: fromCustomers, loading: false })
      showToast('โหลดประวัติการประเมินไม่สำเร็จ (แสดงเฉพาะข้อมูลลูกค้าเดิม): ' + e.message)
    }
  }

  function applyDeedHistory(candidate) {
    update('deeds', candidate.deeds.map(d => ({ ...d, id: Date.now() + Math.random() })))
    update('parcelBoundary', candidate.deeds[0]?.parcelBoundary || null)
    if (candidate.province) update('province', candidate.province)
    if (candidate.district) update('district', candidate.district)
    if (candidate.subdistrict) update('subdistrict', candidate.subdistrict)
    setDeedPicker(null)
    showToast('✅ ดึงข้อมูลโฉนดจาก ' + candidate.label + ' สำเร็จ')
  }

  const deedPickerMatches = useMemo(() => {
    if (!deedPicker?.candidates) return []
    const q = deedPicker.query.trim().toLowerCase()
    return deedPicker.candidates
      .filter(c => {
        if (!q) return true
        const haystack = [c.label, ...(c.deeds || []).map(d => d.titleDeedNo)].filter(Boolean).join(' ').toLowerCase()
        return haystack.includes(q)
      })
      .slice(0, 20)
  }, [deedPicker])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: 18, color: BRAND.textPri, marginBottom: 4 }}>📋 ประเภทการประเมินและข้อมูลโฉนด</div>
        <div style={{ fontSize: 12, color: BRAND.textSec }}>เลือกประเภทและกรอกข้อมูลทรัพย์สิน</div>
      </div>

      {/* Customer Link */}
      {customers.length > 0 && (
        <Card style={{ borderColor: 'rgba(45,212,191,0.3)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.teal, marginBottom: 12 }}>👤 เชื่อมข้อมูลลูกค้า <span style={{ fontSize: 11, fontWeight: 400, color: BRAND.textMut }}>(ไม่บังคับ)</span></div>
          <Label>เลือกลูกค้าจากระบบ</Label>
          <Sel value={form.linkedCustomer} onChange={e => handleCustomerSelect(e.target.value)}>
            <option value="">— ไม่เลือก / กรอกเอง —</option>
            {customers.map(c => (
              <option key={c.id || c.name} value={String(c.id || c.name)}>
                {c.name} ({c.type})
              </option>
            ))}
          </Sel>
          {form.linkedCustomer && (
            <div style={{ marginTop: 8, fontSize: 12, color: BRAND.teal }}>✅ เชื่อมกับลูกค้าแล้ว — ระบบเติมข้อมูลบางส่วนให้อัตโนมัติ</div>
          )}
        </Card>
      )}

      {/* ดึงข้อมูลโฉนดจากประวัติเดิม */}
      <Card style={{ borderColor: 'rgba(245,158,11,0.3)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold }}>📂 ดึงข้อมูลโฉนดจากประวัติเดิม <span style={{ fontSize: 11, fontWeight: 400, color: BRAND.textMut }}>(ไม่บังคับ)</span></div>
            <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 2 }}>กรณีโฉนดเดิมไม่เปลี่ยน — คัดลอกเลขโฉนด/ระวาง/เนื้อที่/ราคาประเมินรัฐจากรายการประเมินเก่าได้เลย ไม่ต้องกรอกใหม่</div>
          </div>
          <button onClick={openDeedPicker} disabled={deedPicker?.loading} style={{ fontSize: 12, padding: '6px 14px', borderRadius: 8, border: `1px solid ${BRAND.gold}`, background: 'rgba(245,158,11,0.08)', color: BRAND.gold, cursor: deedPicker?.loading ? 'wait' : 'pointer', fontWeight: 600, whiteSpace: 'nowrap' }}>
            {deedPicker?.loading ? '⏳ กำลังโหลด...' : '🔍 ค้นหาโฉนดเดิม'}
          </button>
        </div>

        {deedPicker && !deedPicker.loading && (
          <div style={{ marginTop: 14 }}>
            <Inp
              autoFocus
              value={deedPicker.query}
              onChange={e => setDeedPicker(p => ({ ...p, query: e.target.value }))}
              placeholder="พิมพ์ชื่อลูกค้า / รหัสทรัพย์ / เลขโฉนด เพื่อค้นหา..."
              style={{ marginBottom: 10 }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
              {deedPickerMatches.length === 0 && (
                <div style={{ textAlign: 'center', padding: '16px 0', color: BRAND.textMut, fontSize: 12 }}>ไม่พบรายการที่มีข้อมูลโฉนด</div>
              )}
              {deedPickerMatches.map(c => (
                <div key={c.key} onClick={() => applyDeedHistory(c)}
                  style={{ padding: '10px 12px', borderRadius: 8, border: `1px solid ${BRAND.border}`, background: BRAND.bg, cursor: 'pointer' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: BRAND.textPri }}>{c.label}</span>
                    <span style={{ fontSize: 10, color: BRAND.textMut, whiteSpace: 'nowrap' }}>{c.source === 'ลูกค้าเดิม' ? `👤 ${c.subLabel || 'ลูกค้าเดิม'}` : `📋 ${c.subLabel || 'ประวัติประเมิน'}`}</span>
                  </div>
                  <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 3 }}>
                    📄 {c.deeds.map(d => d.titleDeedNo).filter(Boolean).join(', ') || '—'}
                    {' · '}{[c.subdistrict, c.district, c.province].filter(Boolean).join(' ')}
                  </div>
                </div>
              ))}
            </div>
            <button onClick={() => setDeedPicker(null)} style={{ marginTop: 10, fontSize: 11, padding: '4px 10px', borderRadius: 6, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, cursor: 'pointer' }}>ยกเลิก</button>
          </div>
        )}
      </Card>

      {/* Assessment type */}
      <Card>
        <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>⚡ ประเภทการประเมิน</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
          {ASSESSMENT_TYPES.map(t => (
            <button key={t.value} onClick={() => update('assessmentType', t.value)} style={{ padding: '10px 8px', borderRadius: 10, border: `1px solid ${form.assessmentType === t.value ? BRAND.gold : BRAND.border}`, background: form.assessmentType === t.value ? 'rgba(245,158,11,0.12)' : BRAND.bg, color: BRAND.textPri, cursor: 'pointer', textAlign: 'center', fontSize: 12 }}>
              <div style={{ fontSize: 20, marginBottom: 4 }}>{t.icon}</div>
              <div style={{ fontWeight: 600 }}>{t.value}</div>
              {t.desc && <div style={{ fontSize: 10, color: BRAND.textSec, marginTop: 2 }}>{t.desc}</div>}
            </button>
          ))}
        </div>
      </Card>

      {/* Property type */}
      <Card>
        <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>🏗️ ประเภทอสังหาริมทรัพย์</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8, marginBottom: 12 }}>
          {PROPERTY_TYPES.map(t => (
            <button key={t.value} onClick={() => { update('propertyType', t.value); update('propertySubtype', (PROPERTY_SUBTYPES[t.value] || ['อื่นๆ'])[0]) }} style={{ padding: '10px 6px', borderRadius: 10, border: `1px solid ${form.propertyType === t.value ? BRAND.teal : BRAND.border}`, background: form.propertyType === t.value ? 'rgba(45,212,191,0.1)' : BRAND.bg, color: BRAND.textPri, cursor: 'pointer', textAlign: 'center', fontSize: 11 }}>
              <div style={{ fontSize: 18, marginBottom: 4 }}>{t.icon}</div>
              <div style={{ fontWeight: 600 }}>{t.value}</div>
            </button>
          ))}
        </div>
        <Label>ประเภทย่อย</Label>
        <Sel value={form.propertySubtype} onChange={e => update('propertySubtype', e.target.value)}>
          {subtypes.map(s => <option key={s}>{s}</option>)}
        </Sel>
      </Card>

      <Card style={{ borderColor: 'rgba(45,212,191,0.3)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.teal }}>📷 รูปภาพทรัพย์ประกอบการประเมิน</div>
            <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 2 }}>
              ระบบจะบีบอัดรูปก่อนเก็บใน Supabase Storage และนำไปแสดงในผลประเมิน
            </div>
          </div>
          <label style={{
            padding: '8px 12px',
            borderRadius: 8,
            border: `1px solid ${imageUploading ? BRAND.border : BRAND.teal}`,
            background: imageUploading ? 'rgba(148,163,184,0.08)' : 'rgba(45,212,191,0.10)',
            color: imageUploading ? BRAND.textMut : BRAND.teal,
            fontSize: 12,
            fontWeight: 800,
            cursor: imageUploading ? 'wait' : 'pointer',
            whiteSpace: 'nowrap',
          }}>
            {imageUploading ? 'กำลังอัปโหลด...' : '+ แนบรูป'}
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={imageUploading}
              onChange={handleImageSelect}
              style={{ display: 'none' }}
            />
          </label>
        </div>

        {imageError && (
          <div style={{ padding: 10, borderRadius: 8, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--ax-c-fca5a5)', fontSize: 11, marginBottom: 10 }}>
            {imageError}
          </div>
        )}

        {(form.propertyImages || []).length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))', gap: 10 }}>
            {(form.propertyImages || []).map((image, idx) => (
              <div key={image.path || image.url || idx} style={{ border: `1px solid ${BRAND.border}`, borderRadius: 8, overflow: 'hidden', background: BRAND.bg }}>
                <a href={image.url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', aspectRatio: '4 / 3', background: 'var(--ax-c-050b18)' }}>
                  <img src={image.url} alt={`รูปทรัพย์ ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                </a>
                <div style={{ padding: 8 }}>
                  <div style={{ fontSize: 11, color: BRAND.textPri, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    รูปที่ {idx + 1}
                  </div>
                  <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 2 }}>
                    {image.width || '-'}×{image.height || '-'} px
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(image)}
                    disabled={imageUploading}
                    style={{ width: '100%', marginTop: 6, padding: '5px 8px', borderRadius: 6, border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.08)', color: 'var(--ax-c-fca5a5)', fontSize: 10, cursor: imageUploading ? 'not-allowed' : 'pointer' }}
                  >
                    ลบรูป
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ padding: 12, borderRadius: 8, background: 'var(--ax-c-050b18)', border: `1px dashed ${BRAND.border}`, color: BRAND.textSec, fontSize: 12, textAlign: 'center' }}>
            ยังไม่มีรูปแนบ
          </div>
        )}
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <Card>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>📌 ข้อมูลการประเมิน</div>
          {assetCode && (
            <div style={{ marginBottom: 10, padding: '8px 12px', borderRadius: 8, background: 'rgba(45,212,191,0.08)', border: `1px solid ${BRAND.teal}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
              <div>
                <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 2 }}>รหัสทรัพย์ (Auto)</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: BRAND.teal, letterSpacing: 1 }}>{assetCode}</div>
              </div>
              <button onClick={() => { navigator.clipboard?.writeText(assetCode) }} style={{ fontSize: 11, padding: '3px 8px', borderRadius: 6, border: `1px solid ${BRAND.teal}`, background: 'transparent', color: BRAND.teal, cursor: 'pointer' }}>คัดลอก</button>
            </div>
          )}
          <Label>ชื่อโครงการ / หมายเหตุเพิ่มเติม</Label>
          <Inp value={form.projectName} onChange={e => update('projectName', e.target.value)} placeholder="เช่น ที่ดินเลียบคลองฯ ซ.20" style={{ marginBottom: 10 }} />
          <Label>วันที่ประเมิน (พ.ศ.)</Label>
          <div style={{ marginBottom: 10 }}>
            <BeDateInput label="วันที่ประเมิน" value={form.assessmentDate} onChange={iso => update('assessmentDate', iso)} inline inputProps={{ style: { ...inputBase, paddingRight: 38 } }} />
          </div>
          <Label>ผู้ประเมิน</Label>
          <Inp value={form.assessorName} onChange={e => update('assessorName', e.target.value)} placeholder="ชื่อผู้ประเมิน" style={{ marginBottom: 10 }} />
          {/* ช่องเดียวกับขั้นที่ 4: รู้วงเงินตั้งแต่ต้นแล้วการ์ดสรุปในขั้นสุดท้ายจะเทียบกับเงินรับคืนสุทธิให้ทันที (ไม่บังคับกรอก) */}
          <Label>วงเงินที่ลูกค้าขอ (บาท) · ไม่บังคับ แต่ไม่มีก็เทียบวงเงินไม่ได้</Label>
          <Inp type="number" min="0" step="10000" inputMode="numeric" value={form.requestedLoan} onChange={e => update('requestedLoan', e.target.value)} placeholder="เช่น 1500000" />
          {Number(form.requestedLoan) > 0 && <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 4 }}>= {fmt(Number(form.requestedLoan))} บาท</div>}
        </Card>
      </div>

      {/* Multi-deed section */}
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold }}>📄 รายการโฉนด ({form.deeds.length} แปลง)</div>
            <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 2 }}>เพิ่มได้หลายโฉนดในการประเมินเดียว</div>
          </div>
          <button
            onClick={addDeed}
            style={{ fontSize: 12, padding: '6px 14px', borderRadius: 8, border: `1px solid ${BRAND.teal}`, background: 'rgba(45,212,191,0.08)', color: BRAND.teal, cursor: 'pointer', fontWeight: 600, whiteSpace: 'nowrap' }}
          >
            + เพิ่มโฉนด
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {form.deeds.map((deed, idx) => {
            const deedSqw = deed.areaRai * 400 + deed.areaNgan * 100 + +deed.areaSqw
            return (
              <div key={deed.id} style={{ padding: 14, borderRadius: 10, border: `1px solid ${BRAND.border}`, background: BRAND.bg }}>
                {/* Deed header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ width: 24, height: 24, borderRadius: '50%', background: BRAND.teal, color: 'var(--ax-c-000)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800 }}>{idx + 1}</div>
                    <span style={{ fontSize: 12, fontWeight: 600, color: BRAND.textPri }}>
                      {deed.titleDeedNo ? `โฉนด ${deed.titleDeedNo}` : `โฉนดแปลงที่ ${idx + 1}`}
                    </span>
                    {deedSqw > 0 && <span style={{ fontSize: 11, color: BRAND.teal }}>{deed.areaRai > 0 ? `${deed.areaRai} ไร่ ` : ''}{deed.areaNgan > 0 ? `${deed.areaNgan} งาน ` : ''}{deed.areaSqw > 0 ? `${deed.areaSqw} ตร.ว.` : ''}</span>}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      onClick={() => {
                        const q = [deed.titleDeedNo ? `เลขโฉนด ${deed.titleDeedNo}` : '', form.province ? `จังหวัด${form.province}` : ''].filter(Boolean).join(' ')
                        window.open(`https://landsmaps.dol.go.th/${q ? '?q=' + encodeURIComponent(q) : ''}`, '_blank')
                      }}
                      style={{ fontSize: 10, padding: '3px 8px', borderRadius: 5, border: `1px solid ${BRAND.gold}`, background: 'transparent', color: BRAND.gold, cursor: 'pointer' }}
                    >🌐 LandMap</button>
                    <button
                      type="button"
                      aria-expanded={pasteIdx === idx}
                      onClick={() => { setPasteIdx(pasteIdx === idx ? null : idx); setPasteText(''); setPasteResult(null) }}
                      style={{ fontSize: 10, padding: '3px 8px', borderRadius: 5, border: `1px solid ${BRAND.teal}`, background: pasteIdx === idx ? 'rgba(45,212,191,0.12)' : 'transparent', color: BRAND.teal, cursor: 'pointer' }}
                    >📋 วางข้อมูลจาก LandsMaps</button>
                    {form.deeds.length > 1 && (
                      <button
                        onClick={() => removeDeed(idx)}
                        style={{ fontSize: 10, padding: '3px 8px', borderRadius: 5, border: '1px solid rgba(239,68,68,0.4)', background: 'transparent', color: 'var(--ax-c-f87171)', cursor: 'pointer' }}
                      >✕ ลบ</button>
                    )}
                  </div>
                </div>

                {pasteIdx === idx && (
                  <div style={{ marginBottom: 12, padding: 10, borderRadius: 8, border: `1px dashed ${BRAND.teal}`, background: 'rgba(45,212,191,0.06)' }}>
                    <div style={{ fontSize: 12, color: BRAND.textSec, marginBottom: 6, lineHeight: 1.6 }}>
                      กด 🌐 LandMap ค้นเลขโฉนด แล้วลากคลุมข้อความในกล่องผลลัพธ์ตั้งแต่ "เลขโฉนดที่ดิน" ถึง "ค่าพิกัดแปลง" คัดลอกมาวางในช่องนี้ ระบบจะกรอกช่องของแปลงนี้ให้ทันที
                    </div>
                    <textarea
                      rows={4}
                      value={pasteText}
                      onChange={e => setPasteText(e.target.value)}
                      onPaste={e => { const t = e.clipboardData?.getData('text'); if (t) { e.preventDefault(); setPasteText(t); applyLandsMaps(idx, t) } }}
                      placeholder="วางข้อความจาก LandsMaps ที่นี่"
                      style={{ ...inputBase, resize: 'vertical', fontSize: 12 }}
                    />
                    {pasteText.trim() && (
                      <button type="button" onClick={() => applyLandsMaps(idx, pasteText)} style={{ marginTop: 6, fontSize: 12, padding: '6px 14px', borderRadius: 8, border: `1px solid ${BRAND.teal}`, background: 'transparent', color: BRAND.teal, cursor: 'pointer', fontWeight: 600 }}>กรอกจากข้อความนี้</button>
                    )}
                    {pasteResult?.idx === idx && (
                      <div role="status" style={{ marginTop: 8, fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-wrap', color: pasteResult.tone === 'error' ? 'var(--ax-c-f87171)' : BRAND.textPri }}>{pasteResult.text}</div>
                    )}
                  </div>
                )}

                {/* ประเภทเอกสารสิทธิ์ของแปลง (deedTypes.js) — บันทึกไปกับ deeds[] */}
                {(() => {
                  const deedKey = deedTypeKeyFor(deed, form)
                  const verdict = deedVerdict(deedKey, form.assessmentType)
                  return (
                    <div style={{ marginBottom: 10 }}>
                      <Label>ประเภทเอกสารสิทธิ์</Label>
                      <DeedTypeSelect value={deedKey} onChange={v => updateDeed(idx, 'docType', v)} style={inputBase} />
                      {verdict && (
                        <div style={{ marginTop: 6, fontSize: 12, color: DEED_STATUS_COLOR[verdict.status], lineHeight: 1.5 }}>
                          {verdict.icon} {verdict.txLabel}{verdict.statusLabel} — <span style={{ color: BRAND.textSec }}>{verdict.note}</span>
                        </div>
                      )}
                    </div>
                  )
                })()}

                {/* Deed fields grid */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <Label style={{ margin: 0 }}>เลขโฉนดที่ดิน</Label>
                      <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      </div>
                    </div>
                    <Inp value={deed.titleDeedNo} onChange={e => updateDeed(idx, 'titleDeedNo', e.target.value)} placeholder="เช่น 89062" />
                  </div>
                  <div>
                    <Label>เลขที่ดิน</Label>
                    <Inp value={deed.landNo} onChange={e => updateDeed(idx, 'landNo', e.target.value)} placeholder="เช่น 10" />
                  </div>
                  <div>
                    <Label>ระวาง</Label>
                    <Inp value={deed.mapSheet} onChange={e => updateDeed(idx, 'mapSheet', e.target.value)} placeholder="เช่น 5237I" />
                  </div>
                  <div>
                    <Label>หน้าสำรวจ</Label>
                    <Inp value={deed.surveyPage} onChange={e => updateDeed(idx, 'surveyPage', e.target.value)} placeholder="เช่น 12560" />
                  </div>
                </div>

                {/* Area + govPrice */}
                <div style={{ display: 'grid', gridTemplateColumns: '3fr 2fr', gap: 10, marginTop: 10 }}>
                  <div>
                    <Label>เนื้อที่ (ไร่ - งาน - ตร.ว.)</Label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
                      {[['areaRai','ไร่'],['areaNgan','งาน'],['areaSqw','ตร.ว.']].map(([k, lbl]) => (
                        <div key={k}>
                          <input type="number" min="0" value={deed[k]} onChange={e => updateDeed(idx, k, +e.target.value)} style={{ ...inputBase, textAlign: 'center', padding: '8px 4px' }} />
                          <div style={{ fontSize: 10, color: BRAND.textSec, textAlign: 'center', marginTop: 2 }}>{lbl}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <Label style={{ margin: 0 }}>ราคาประเมินรัฐ (บ./ตร.ว.)</Label>
                      <button
                        type="button"
                        onClick={() => handleGovLookup(idx)}
                        disabled={trdLookup?.deedIdx === idx && trdLookup?.loading}
                        style={{ fontSize: 10, padding: '2px 7px', borderRadius: 5, border: '1px solid rgba(245,158,11,0.5)', background: 'rgba(245,158,11,0.08)', color: BRAND.gold, cursor: 'pointer', whiteSpace: 'nowrap', lineHeight: 1.6 }}
                      >
                        {trdLookup?.deedIdx === idx && trdLookup?.loading ? '⏳ กำลังค้นหา...' : '🏛️ กรมธนารักษ์'}
                      </button>
                    </div>
                    <input type="number" min="0" value={deed.govPrice} onChange={e => updateDeed(idx, 'govPrice', +e.target.value)} style={inputBase} />

                    {/* Treasury lookup results */}
                    {trdLookup?.deedIdx === idx && !trdLookup.loading && (
                      <div style={{ marginTop: 6, padding: '10px 12px', background: 'var(--ax-c-0a1628)', border: '1px solid rgba(245,158,11,0.35)', borderRadius: 8, fontSize: 12 }}>
                        {trdLookup.error ? (
                          <div style={{ color: 'var(--ax-c-fca5a5)' }}>❌ {trdLookup.error}</div>
                        ) : trdLookup.records.length === 0 ? (
                          <div style={{ color: BRAND.textSec }}>ไม่พบข้อมูล — ลองตรวจสอบเลขที่ดินหรือระวาง</div>
                        ) : (
                          <>
                            <div style={{ color: BRAND.textSec, marginBottom: 4, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span>พบ {trdLookup.total.toLocaleString('th-TH')} รายการ</span>
                              {trdLookup.total > 10 && (
                                <span style={{ color: 'var(--ax-c-fbbf24)', fontSize: 9 }}>ระบุระวางเพื่อลดผลลัพธ์</span>
                              )}
                            </div>
                            <div style={{ maxHeight: 240, overflowY: 'auto' }}>
                            {trdLookup.records.slice(0, 15).map((r, i) => {
                              const price = extractPrice(r)
                              return (
                                <button key={i}
                                  onClick={() => { updateDeed(trdLookup.deedIdx, 'govPrice', price); setTrdLookup(null) }}
                                  style={{ display: 'block', width: '100%', textAlign: 'left', padding: '5px 8px', margin: '2px 0', borderRadius: 6, border: '1px solid rgba(245,158,11,0.2)', background: 'rgba(245,158,11,0.05)', color: BRAND.textPri, cursor: 'pointer' }}
                                >
                                  <div style={{ color: BRAND.gold, fontWeight: 700, fontSize: 12 }}>{price.toLocaleString('th-TH')} ฿/ตร.ว.</div>
                                  <div style={{ color: BRAND.textSec, fontSize: 9, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{recordLabel(r)}</div>
                                </button>
                              )
                            })}
                            </div>
                            {trdLookup.total > 15 && (
                              <div style={{ color: BRAND.textSec, fontSize: 9, marginTop: 4, textAlign: 'center' }}>แสดง 15 จาก {trdLookup.total} รายการ — กรอกระวางเพื่อกรอง</div>
                            )}
                          </>
                        )}
                        <button onClick={() => setTrdLookup(null)} style={{ fontSize: 10, color: BRAND.textSec, background: 'none', border: 'none', cursor: 'pointer', marginTop: 4, padding: 0 }}>✕ ปิด</button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Summary row */}
        {form.deeds.length > 1 && (() => {
          const totalSqw = form.deeds.reduce((s, d) => s + d.areaRai * 400 + d.areaNgan * 100 + +d.areaSqw, 0)
          const totalRai = Math.floor(totalSqw / 400)
          const rem1 = totalSqw % 400
          const totalNgan = Math.floor(rem1 / 100)
          const totalSqwRem = rem1 % 100
          return (
            <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 8, background: 'rgba(45,212,191,0.08)', border: `1px solid rgba(45,212,191,0.3)`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: 12, color: BRAND.teal, fontWeight: 700 }}>รวมเนื้อที่ทั้งหมด</div>
              <div style={{ fontSize: 13, fontWeight: 800, color: BRAND.teal }}>
                {totalRai > 0 ? `${totalRai} ไร่ ` : ''}{totalNgan > 0 ? `${totalNgan} งาน ` : ''}{totalSqwRem > 0 ? `${totalSqwRem.toFixed(1)} ตร.ว.` : ''} ({Math.round(totalSqw).toLocaleString('th-TH')} ตร.ว.)
              </div>
            </div>
          )
        })()}
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <Card>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>📍 ที่ตั้ง</div>
          <Label>จังหวัด</Label>
          <Sel value={form.province} onChange={e => handleProvinceSelect(e.target.value)} style={{ marginBottom: 10 }}>
            <option value="">— เลือกจังหวัด —</option>
            {provinceChoices.map(p => <option key={p} value={p}>{p}</option>)}
          </Sel>
          <Label>อำเภอ / เขต</Label>
          <Sel
            value={form.district}
            onChange={e => handleDistrictSelect(e.target.value)}
            disabled={!form.province}
            style={{ marginBottom: 10, ...(!form.province ? lockedSelectStyle : {}) }}
          >
            <option value="">{form.province ? '— เลือกอำเภอ / เขต —' : 'เลือกจังหวัดก่อน'}</option>
            {districtChoices.map(d => <option key={d} value={d}>{d}</option>)}
          </Sel>
          <Label>ตำบล / แขวง</Label>
          <Sel
            value={form.subdistrict}
            onChange={e => update('subdistrict', e.target.value)}
            disabled={!form.province || !form.district}
            style={!form.province || !form.district ? lockedSelectStyle : {}}
          >
            <option value="">{form.district ? '— เลือกตำบล / แขวง —' : 'เลือกอำเภอก่อน'}</option>
            {subdistrictChoices.map(s => <option key={s} value={s}>{s}</option>)}
          </Sel>
        </Card>
      </div>

    </div>
  )
}

// ── Map Picker ─────────────────────────────────────────
const calculateGeodesicArea = geodesicAreaSqm

function squareWaToThaiArea(totalSqw) {
  const roundedSqw = Math.round(totalSqw * 10) / 10
  const rai = Math.floor(roundedSqw / 400)
  const remainingAfterRai = roundedSqw - (rai * 400)
  const ngan = Math.floor(remainingAfterRai / 100)
  const sqw = Math.round((remainingAfterRai - (ngan * 100)) * 10) / 10
  return { rai, ngan, sqw }
}

function createBoundaryLayer(points) {
  const boundary = points.length >= 3
    ? L.polygon(points, { color: 'var(--ax-c-ef4444)', weight: 3, fillColor: 'var(--ax-c-ef4444)', fillOpacity: 0.18 })
    : L.polyline(points, { color: 'var(--ax-c-ef4444)', weight: 3, dashArray: '7 7' })
  const vertices = points.map((point, index) => L.circleMarker(point, {
    radius: 6,
    color: '#FFFFFF',
    weight: 2,
    fillColor: 'var(--ax-c-ef4444)',
    fillOpacity: 1,
  }).bindTooltip(String(index + 1), { permanent: true, direction: 'center', className: 'measurement-point-label' }))
  return L.layerGroup([boundary, ...vertices])
}

function MapPicker({ form, update, updateDeed }) {
  const savedParcelBoundary = form.parcelBoundary || form.deeds[0]?.parcelBoundary || null
  const savedBoundaryPoints = Array.isArray(savedParcelBoundary?.points) ? savedParcelBoundary.points : []
  const mapRef = useRef(null)
  const mapInstanceRef = useRef(null)
  const markerRef = useRef(null)
  const measurementLayerRef = useRef(null)
  const baseLayersRef = useRef(null)
  const measurementModeRef = useRef(false)
  const measurementPointsRef = useRef(savedBoundaryPoints)
  const boundaryFileInputRef = useRef(null)
  const targetDeedIndexRef = useRef(0)
  const [searching, setSearching] = useState(false)
  const [geocoding, setGeocoding] = useState(false)
  const [measuring, setMeasuring] = useState(false)
  const [measurementPoints, setMeasurementPoints] = useState(savedBoundaryPoints)
  const [targetDeedIndex, setTargetDeedIndex] = useState(0)
  const [mapStyle, setMapStyle] = useState('satellite')
  const [showBoundaryImporter, setShowBoundaryImporter] = useState(false)
  const [boundaryText, setBoundaryText] = useState('')
  const [boundaryError, setBoundaryError] = useState('')
  const formatCoordPair = (lat, lng) => lat != null && lng != null ? `${lat}, ${lng}` : ''
  const [coordInput, setCoordInput] = useState(() => formatCoordPair(form.lat, form.lng))
  const mapHeight = typeof window !== 'undefined' && window.innerWidth < 640 ? 260 : 320

  const persistParcelBoundary = (boundary) => {
    update('parcelBoundary', boundary)
    if (updateDeed) updateDeed(targetDeedIndexRef.current, 'parcelBoundary', boundary)
  }

  useEffect(() => {
    if (mapInstanceRef.current || !mapRef.current) return
    fixLeafletIcons()

    const map = L.map(mapRef.current, {
      dragging: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      touchZoom: true,
    }).setView([13.0, 101.5], 6)
    const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxNativeZoom: 19,
      maxZoom: 21,
    })
    const satelliteLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles © Esri',
      maxNativeZoom: 18,
      maxZoom: 21,
    }).addTo(map)
    const labelLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Labels © Esri',
      maxNativeZoom: 18,
      maxZoom: 21,
    }).addTo(map)
    baseLayersRef.current = { streetLayer, satelliteLayer, labelLayer }

    map.on('click', async (e) => {
      const { lat, lng } = e.latlng
      if (measurementModeRef.current) {
        const nextPoints = [...measurementPointsRef.current, { lat, lng }]
        measurementPointsRef.current = nextPoints
        setMeasurementPoints(nextPoints)
        persistParcelBoundary({
          points: nextPoints,
          source: 'manual',
          sourceLabel: 'วาดบนแผนที่',
          updatedAt: new Date().toISOString(),
        })

        if (measurementLayerRef.current) measurementLayerRef.current.remove()
        measurementLayerRef.current = createBoundaryLayer(nextPoints).addTo(map)
        return
      }
      update('lat', lat)
      update('lng', lng)
      setCoordInput(formatCoordPair(lat.toFixed(6), lng.toFixed(6)))
      if (markerRef.current) {
        markerRef.current.setLatLng([lat, lng])
      } else {
        markerRef.current = L.marker([lat, lng]).addTo(map)
        markerRef.current.bindPopup('📍 ตำแหน่งทรัพย์สิน').openPopup()
      }
      setGeocoding(true)
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&accept-language=th`)
        const data = await res.json()
        if (data.address) {
          const addr = data.address
          const province = (addr.state || '').replace(/^จังหวัด/, '').trim()
          const district = (addr.county || addr.city_district || addr.town || '').replace(/^(อำเภอ|เขต)/, '').trim()
          const subdistrict = (addr.suburb || addr.village || addr.quarter || '').replace(/^(ตำบล|แขวง)/, '').trim()
          if (province) update('province', province)
          if (district) update('district', district)
          if (subdistrict) update('subdistrict', subdistrict)
        }
      } catch {}
      setGeocoding(false)
    })

    mapInstanceRef.current = map

    if (form.lat && form.lng) {
      markerRef.current = L.marker([form.lat, form.lng]).addTo(map)
      map.setView([form.lat, form.lng], 18)
    }
    if (measurementPointsRef.current.length > 0) {
      measurementLayerRef.current = createBoundaryLayer(measurementPointsRef.current).addTo(map)
      map.fitBounds(L.latLngBounds(measurementPointsRef.current), { padding: [28, 28], maxZoom: 19 })
    }

    return () => {
      map.remove()
      mapInstanceRef.current = null
      markerRef.current = null
      measurementLayerRef.current = null
      baseLayersRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapInstanceRef.current
    const lat = Number(form.lat), lng = Number(form.lng)
    if (!map || form.lat == null || form.lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return
    const current = markerRef.current?.getLatLng()
    if (current && Math.abs(current.lat - lat) < 1e-7 && Math.abs(current.lng - lng) < 1e-7) return
    if (markerRef.current) markerRef.current.setLatLng([lat, lng])
    else markerRef.current = L.marker([lat, lng]).addTo(map)
    map.setView([lat, lng], Math.max(map.getZoom(), 18))
    setCoordInput(formatCoordPair(lat.toFixed(6), lng.toFixed(6)))
  }, [form.lat, form.lng])

  const measuredSqm = useMemo(() => calculateGeodesicArea(measurementPoints), [measurementPoints])
  const measuredSqw = measuredSqm / 4
  const measuredThaiArea = useMemo(() => squareWaToThaiArea(measuredSqw), [measuredSqw])
  const selectedDeed = form.deeds[targetDeedIndex] || form.deeds[0] || {}
  const registeredSqw = (Number(selectedDeed.areaRai) || 0) * 400
    + (Number(selectedDeed.areaNgan) || 0) * 100
    + (Number(selectedDeed.areaSqw) || 0)
  const areaDifferencePercent = registeredSqw > 0
    ? Math.abs(measuredSqw - registeredSqw) / registeredSqw * 100
    : null
  const areaComparison = areaDifferencePercent == null
    ? { color: BRAND.textSec, label: 'ยังไม่มีเนื้อที่หน้าโฉนดสำหรับตรวจเทียบ' }
    : areaDifferencePercent <= 3
      ? { color: BRAND.success, label: 'เนื้อที่ใกล้เคียงข้อมูลหน้าโฉนด' }
      : areaDifferencePercent <= 10
        ? { color: BRAND.gold, label: 'เนื้อที่คลาดเคลื่อน ควรตรวจตำแหน่งมุมอีกครั้ง' }
        : { color: 'var(--ax-c-f87171)', label: 'เนื้อที่คลาดเคลื่อนสูง ห้ามใช้แทนแนวเขตทางการ' }

  const toggleMeasuring = () => {
    const nextMode = !measurementModeRef.current
    measurementModeRef.current = nextMode
    setMeasuring(nextMode)
  }

  const clearMeasurement = () => {
    measurementPointsRef.current = []
    setMeasurementPoints([])
    persistParcelBoundary(null)
    setBoundaryError('')
    if (measurementLayerRef.current) {
      measurementLayerRef.current.remove()
      measurementLayerRef.current = null
    }
  }

  const redrawMeasurement = (points, metadata = {}) => {
    measurementPointsRef.current = points
    setMeasurementPoints(points)
    persistParcelBoundary(points.length > 0 ? {
      points,
      source: metadata.source || form.parcelBoundary?.source || 'manual',
      sourceLabel: metadata.sourceLabel || form.parcelBoundary?.sourceLabel || 'วาดบนแผนที่',
      fileName: metadata.fileName || form.parcelBoundary?.fileName || '',
      updatedAt: new Date().toISOString(),
    } : null)
    if (measurementLayerRef.current) measurementLayerRef.current.remove()
    if (!mapInstanceRef.current || points.length === 0) {
      measurementLayerRef.current = null
      return
    }
    measurementLayerRef.current = createBoundaryLayer(points).addTo(mapInstanceRef.current)
  }

  const undoMeasurementPoint = () => redrawMeasurement(measurementPointsRef.current.slice(0, -1))

  const handleTargetDeedChange = (index) => {
    targetDeedIndexRef.current = index
    setTargetDeedIndex(index)
    const boundary = form.deeds[index]?.parcelBoundary || null
    const points = Array.isArray(boundary?.points) ? boundary.points : []
    measurementPointsRef.current = points
    setMeasurementPoints(points)
    update('parcelBoundary', boundary)
    if (measurementLayerRef.current) {
      measurementLayerRef.current.remove()
      measurementLayerRef.current = null
    }
    if (mapInstanceRef.current && points.length > 0) {
      measurementLayerRef.current = createBoundaryLayer(points).addTo(mapInstanceRef.current)
      mapInstanceRef.current.fitBounds(L.latLngBounds(points), { padding: [28, 28], maxZoom: 19 })
    }
  }

  const loadBoundary = (text, fileName = '') => {
    try {
      const parsed = parseParcelBoundary(text, fileName)
      redrawMeasurement(parsed.points, {
        source: 'import',
        sourceLabel: `นำเข้า ${parsed.format}`,
        fileName,
      })
      mapInstanceRef.current?.fitBounds(L.latLngBounds(parsed.points), { padding: [28, 28], maxZoom: 19 })
      setBoundaryError('')
      setBoundaryText('')
      setShowBoundaryImporter(false)
      showToast(`นำเข้าแนวเขต ${parsed.points.length} จุดสำเร็จ`)
    } catch (error) {
      const message = error.message === 'Boundary requires at least three valid points'
        ? 'ต้องมีพิกัดที่ถูกต้องอย่างน้อย 3 จุด'
        : error.message
      setBoundaryError(message)
    }
  }

  const handleBoundaryFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      setBoundaryError('ไฟล์ต้องมีขนาดไม่เกิน 5 MB')
      return
    }
    try {
      loadBoundary(await file.text(), file.name)
    } catch {
      setBoundaryError('ไม่สามารถอ่านไฟล์นี้ได้')
    }
  }

  const exportBoundary = () => {
    if (measurementPoints.length < 3) return
    const geoJson = parcelBoundaryToGeoJson(measurementPoints, {
      source: form.parcelBoundary?.sourceLabel || 'AssetX Estate',
      measuredSqm: Math.round(measuredSqm * 10) / 10,
    })
    const blobUrl = URL.createObjectURL(new Blob([JSON.stringify(geoJson, null, 2)], { type: 'application/geo+json' }))
    const link = document.createElement('a')
    link.href = blobUrl
    link.download = `${form.assetCode || 'assetx-parcel'}-boundary.geojson`
    link.click()
    URL.revokeObjectURL(blobUrl)
  }

  const changeMapStyle = (nextStyle) => {
    const map = mapInstanceRef.current
    const layers = baseLayersRef.current
    if (!map || !layers || nextStyle === mapStyle) return
    if (nextStyle === 'satellite') {
      map.removeLayer(layers.streetLayer)
      layers.satelliteLayer.addTo(map)
      layers.labelLayer.addTo(map)
    } else {
      map.removeLayer(layers.satelliteLayer)
      map.removeLayer(layers.labelLayer)
      layers.streetLayer.addTo(map)
    }
    setMapStyle(nextStyle)
  }

  const applyMeasuredArea = () => {
    if (measurementPoints.length < 3 || !updateDeed) return
    if (registeredSqw > 0) {
      const confirmed = window.confirm(
        `เนื้อที่หน้าโฉนดเดิม ${registeredSqw.toLocaleString('th-TH')} ตร.ว.\n` +
        `เนื้อที่วัดจากภาพประมาณ ${measuredSqw.toLocaleString('th-TH', { maximumFractionDigits: 1 })} ตร.ว.\n` +
        `คลาดเคลื่อน ${areaDifferencePercent.toLocaleString('th-TH', { maximumFractionDigits: 1 })}%\n\n` +
        'เส้นที่วาดไม่ใช่แนวเขตทางกฎหมาย ต้องการแทนที่เนื้อที่หน้าโฉนดหรือไม่?'
      )
      if (!confirmed) return
    }
    updateDeed(targetDeedIndex, 'areaRai', measuredThaiArea.rai)
    updateDeed(targetDeedIndex, 'areaNgan', measuredThaiArea.ngan)
    updateDeed(targetDeedIndex, 'areaSqw', measuredThaiArea.sqw)
    showToast(`นำพื้นที่ ${measuredThaiArea.rai} ไร่ ${measuredThaiArea.ngan} งาน ${measuredThaiArea.sqw} ตร.ว. ไปใช้แล้ว`)
  }

  const handleSearch = async () => {
    const parts = [form.subdistrict, form.district, form.province].filter(Boolean)
    if (parts.length === 0) {
      showToast('กรุณากรอก จังหวัด/อำเภอ/ตำบล ใน Step 1 ก่อน')
      return
    }
    setSearching(true)
    try {
      const q = encodeURIComponent(parts.join(' ') + ' ประเทศไทย')
      const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1`)
      const data = await res.json()
      if (data.length > 0) {
        placeMarker(parseFloat(data[0].lat), parseFloat(data[0].lon))
      } else {
        showToast('ไม่พบตำแหน่ง กรุณาคลิกบนแผนที่แทน')
      }
    } catch {
      showToast('เกิดข้อผิดพลาดในการค้นหาตำแหน่ง')
    } finally {
      setSearching(false)
    }
  }

  const placeMarker = async (lat, lng) => {
    if (!mapInstanceRef.current) return
    update('lat', lat)
    update('lng', lng)
    setCoordInput(formatCoordPair(lat, lng))
    mapInstanceRef.current.setView([lat, lng], 18)
    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng])
    } else {
      markerRef.current = L.marker([lat, lng]).addTo(mapInstanceRef.current)
      markerRef.current.bindPopup('📍 ตำแหน่งทรัพย์สิน').openPopup()
    }
    setGeocoding(true)
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&accept-language=th`)
      const data = await res.json()
      if (data.address) {
        const addr = data.address
        const province = (addr.state || '').replace(/^จังหวัด/, '').trim()
        const district = (addr.county || addr.city_district || addr.town || '').replace(/^(อำเภอ|เขต)/, '').trim()
        const subdistrict = (addr.suburb || addr.village || addr.quarter || '').replace(/^(ตำบล|แขวง)/, '').trim()
        if (province) update('province', province)
        if (district) update('district', district)
        if (subdistrict) update('subdistrict', subdistrict)
      }
    } catch {}
    setGeocoding(false)
  }

  const parseCoordPair = (value) => {
    const matches = String(value || '').match(/-?\d+(?:\.\d+)?/g) || []
    if (matches.length < 2) return null
    const lat = Number(matches[0])
    const lng = Number(matches[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
    return { lat, lng }
  }

  const handleCoordConfirm = () => {
    const pair = parseCoordPair(coordInput)
    if (!pair || pair.lat < -90 || pair.lat > 90 || pair.lng < -180 || pair.lng > 180) {
      showToast('พิกัดไม่ถูกต้อง\nวางได้เช่น 16.3395405|103.43032410 หรือ 16.3395405, 103.43032410')
      return
    }
    setCoordInput(formatCoordPair(pair.lat, pair.lng))
    placeMarker(pair.lat, pair.lng)
  }

  const handleClear = () => {
    update('lat', null)
    update('lng', null)
    setCoordInput('')
    if (markerRef.current) {
      markerRef.current.remove()
      markerRef.current = null
    }
  }

  return (
    <Card style={{ borderColor: 'rgba(45,212,191,0.3)' }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.teal, marginBottom: 12 }}>🗺️ ปักหมุดสถานที่ทรัพย์สิน</div>

      {/* ช่องกรอกพิกัดด้วยมือ */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 1fr) auto', gap: 8, marginBottom: 10, alignItems: 'flex-end' }}>
        <div>
          <Label>พิกัด Latitude / Longitude</Label>
          <Inp
            value={coordInput}
            onChange={e => setCoordInput(e.target.value)}
            onPaste={e => {
              const text = e.clipboardData?.getData('text') || ''
              const pair = parseCoordPair(text)
              if (pair) {
                e.preventDefault()
                setCoordInput(formatCoordPair(pair.lat, pair.lng))
              }
            }}
            onKeyDown={e => e.key === 'Enter' && handleCoordConfirm()}
            placeholder="เช่น 16.3395405|103.43032410"
          />
        </div>
        <button onClick={handleCoordConfirm} style={{ padding: '9px 18px', borderRadius: 8, border: `1px solid ${BRAND.teal}`, background: 'rgba(45,212,191,0.12)', color: BRAND.teal, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
          📍 ยืนยัน
        </button>
      </div>

      {/* ปุ่มค้นหา + สถานะ */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button onClick={handleSearch} disabled={searching} style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${BRAND.border}`, background: BRAND.bg, color: BRAND.textSec, fontSize: 12, cursor: 'pointer' }}>
          {searching ? '⏳ กำลังค้นหา...' : '🔍 ค้นหาจากที่อยู่ (Step 1)'}
        </button>
        {form.lat && form.lng && (
          <>
            <div style={{ padding: '6px 10px', borderRadius: 8, background: 'rgba(45,212,191,0.08)', border: `1px solid rgba(45,212,191,0.3)`, fontSize: 11, color: BRAND.teal }}>
              ✅ บันทึกแล้ว: {Number(form.lat).toFixed(5)}, {Number(form.lng).toFixed(5)}
            </div>
            <button onClick={handleClear} style={{ padding: '6px 10px', borderRadius: 8, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 11, cursor: 'pointer' }}>
              ✕ ล้าง
            </button>
          </>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', border: `1px solid ${BRAND.border}`, borderRadius: 7, overflow: 'hidden' }}>
          {[['satellite', 'ภาพถ่ายดาวเทียม'], ['street', 'แผนที่ถนน']].map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => changeMapStyle(value)}
              style={{ padding: '6px 10px', border: 'none', borderRight: value === 'satellite' ? `1px solid ${BRAND.border}` : 'none', background: mapStyle === value ? 'rgba(45,212,191,0.16)' : BRAND.bg, color: mapStyle === value ? BRAND.teal : BRAND.textSec, fontSize: 11, fontWeight: mapStyle === value ? 700 : 500, cursor: 'pointer' }}
            >
              {label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 10, color: BRAND.textMut }}>ซูมเข้าใกล้แล้วคลิกตามหมุดเขตหรือมุมรั้วที่มองเห็น</div>
          <button
            type="button"
            onClick={() => window.open('https://landsmaps.dol.go.th/', '_blank', 'noopener,noreferrer')}
            style={{ padding: '6px 9px', borderRadius: 7, border: `1px solid ${BRAND.gold}`, background: 'rgba(245,158,11,0.08)', color: BRAND.gold, fontSize: 10, fontWeight: 700, cursor: 'pointer' }}
          >
            เปิด LandsMaps (ยืนยัน ThaiID)
          </button>
        </div>
      </div>
      <div style={{ borderRadius: 10, overflow: 'hidden', border: `1px solid ${BRAND.border}` }}>
        <div ref={mapRef} style={{ width: '100%', height: mapHeight }} />
      </div>
      <div style={{ marginTop: 10, padding: 12, borderRadius: 8, border: `1px solid ${measuring ? BRAND.teal : BRAND.border}`, background: measuring ? 'rgba(45,212,191,0.08)' : BRAND.bg }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            ref={boundaryFileInputRef}
            type="file"
            accept=".geojson,.json,.kml,.txt,application/geo+json,application/json,application/vnd.google-earth.kml+xml,text/plain"
            onChange={handleBoundaryFile}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            onClick={toggleMeasuring}
            style={{ padding: '7px 12px', borderRadius: 7, border: `1px solid ${BRAND.teal}`, background: measuring ? BRAND.teal : 'rgba(45,212,191,0.1)', color: measuring ? 'var(--ax-c-062a2a)' : BRAND.teal, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            {measuring ? 'หยุดเพิ่มจุด' : 'วัดพื้นที่บนแผนที่'}
          </button>
          {PARCEL_BOUNDARY_IMPORT_ENABLED && (
            <>
              <button
                type="button"
                onClick={() => boundaryFileInputRef.current?.click()}
                style={{ padding: '7px 10px', borderRadius: 7, border: `1px solid ${BRAND.gold}`, background: 'rgba(245,158,11,0.08)', color: BRAND.gold, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
              >
                นำเข้า GeoJSON / KML
              </button>
              <button
                type="button"
                onClick={() => { setShowBoundaryImporter(value => !value); setBoundaryError('') }}
                style={{ padding: '7px 10px', borderRadius: 7, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 11, cursor: 'pointer' }}
              >
                วางข้อมูลแนวเขต
              </button>
            </>
          )}
          {measurementPoints.length > 0 && (
            <>
              <button type="button" onClick={undoMeasurementPoint} style={{ padding: '7px 10px', borderRadius: 7, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 11, cursor: 'pointer' }}>
                ย้อนจุดล่าสุด
              </button>
              <button type="button" onClick={clearMeasurement} style={{ padding: '7px 10px', borderRadius: 7, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 11, cursor: 'pointer' }}>
                ล้างแนวเขต
              </button>
              {PARCEL_BOUNDARY_IMPORT_ENABLED && measurementPoints.length >= 3 && (
                <button type="button" onClick={exportBoundary} style={{ padding: '7px 10px', borderRadius: 7, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 11, cursor: 'pointer' }}>
                  ส่งออก GeoJSON
                </button>
              )}
            </>
          )}
          <span style={{ fontSize: 11, color: measuring ? BRAND.teal : BRAND.textSec }}>
            {measuring ? `คลิกตามมุมเขตที่ดิน (${measurementPoints.length} จุด)` : 'คลิกอย่างน้อย 3 จุดเพื่อสร้างแนวเขต'}
          </span>
        </div>

        {PARCEL_BOUNDARY_IMPORT_ENABLED && showBoundaryImporter && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 7, border: `1px solid ${BRAND.border}`, background: 'var(--ax-c-r5-11-24-a550)' }}>
            <Label>วาง GeoJSON, KML หรือพิกัด Latitude, Longitude แยกบรรทัด</Label>
            <textarea
              value={boundaryText}
              onChange={event => setBoundaryText(event.target.value)}
              placeholder={'13.4048000, 101.1810700\n13.4049000, 101.1815000\n13.4044000, 101.1817000'}
              style={{ width: '100%', minHeight: 100, boxSizing: 'border-box', resize: 'vertical', background: BRAND.bg, border: `1px solid ${boundaryError ? 'var(--ax-c-f87171)' : BRAND.border}`, borderRadius: 7, color: BRAND.textPri, padding: 9, fontSize: 11, lineHeight: 1.5, outline: 'none' }}
            />
            {boundaryError && <div style={{ marginTop: 5, color: 'var(--ax-c-f87171)', fontSize: 10 }}>{boundaryError}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 7, marginTop: 7 }}>
              <button type="button" onClick={() => { setShowBoundaryImporter(false); setBoundaryError('') }} style={{ padding: '6px 10px', borderRadius: 6, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 10, cursor: 'pointer' }}>
                ยกเลิก
              </button>
              <button type="button" onClick={() => loadBoundary(boundaryText)} style={{ padding: '6px 12px', borderRadius: 6, border: 'none', background: BRAND.gold, color: 'var(--ax-c-111827)', fontSize: 10, fontWeight: 800, cursor: 'pointer' }}>
                แสดงแนวเขต
              </button>
            </div>
          </div>
        )}

        {measurementPoints.length > 0 && form.parcelBoundary?.sourceLabel && (
          <div style={{ marginTop: 7, color: BRAND.textMut, fontSize: 10 }}>
            แหล่งแนวเขต: {form.parcelBoundary.sourceLabel}{form.parcelBoundary.fileName ? ` (${form.parcelBoundary.fileName})` : ''} · บันทึกในแบบประเมินแล้ว
          </div>
        )}

        {measurementPoints.length >= 3 && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${BRAND.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, color: BRAND.teal }}>
                พื้นที่ประมาณ {measuredThaiArea.rai} ไร่ {measuredThaiArea.ngan} งาน {measuredThaiArea.sqw.toLocaleString('th-TH')} ตร.ว.
              </div>
              <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 2 }}>
                ประมาณ {Math.round(measuredSqm).toLocaleString('th-TH')} ตร.ม. ({measuredSqw.toLocaleString('th-TH', { maximumFractionDigits: 1 })} ตร.ว.)
              </div>
              <div style={{ fontSize: 10, color: areaComparison.color, marginTop: 5, fontWeight: 700 }}>
                {registeredSqw > 0
                  ? `${areaComparison.label} — หน้าโฉนด ${registeredSqw.toLocaleString('th-TH')} ตร.ว. ต่าง ${areaDifferencePercent.toLocaleString('th-TH', { maximumFractionDigits: 1 })}%`
                  : areaComparison.label}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {form.deeds.length > 1 && (
                <select value={targetDeedIndex} onChange={e => handleTargetDeedChange(Number(e.target.value))} style={{ ...inputBase, width: 'auto', padding: '7px 28px 7px 9px', fontSize: 11 }}>
                  {form.deeds.map((deed, index) => <option key={index} value={index}>โฉนด {deed.titleDeedNo || `รายการที่ ${index + 1}`}</option>)}
                </select>
              )}
              <button type="button" onClick={applyMeasuredArea} style={{ padding: '8px 12px', borderRadius: 7, border: 'none', background: BRAND.teal, color: 'var(--ax-c-062a2a)', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}>
                ใช้เป็นพื้นที่ประมาณการ
              </button>
            </div>
          </div>
        )}
      </div>
      <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 6 }}>
        {geocoding
          ? <span style={{ color: BRAND.teal }}>⏳ กำลังดึงที่อยู่จากพิกัด...</span>
          : '💡 วางพิกัดจาก LandsMaps ได้ในช่องเดียว เช่น 16.3395405|103.43032410 / คลิกบนแผนที่ / หรือกด "ค้นหาจากที่อยู่"'
        }
      </div>
      <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 7, border: '1px solid rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.07)', color: 'var(--ax-c-fbbf24)', fontSize: 10, lineHeight: 1.6 }}>
        แนวเขตสีแดงเป็นการวาดประมาณจากภาพถ่ายดาวเทียม อาจเหลื่อมจากระวางกรมที่ดิน แม้เนื้อที่จะใกล้เคียงกัน การตรวจรูปแปลงใน LandsMaps ต้องสแกน QR และยืนยันตัวตนผ่านแอป ThaiID ก่อน และต้องตรวจเอกสารสำนักงานที่ดินก่อนใช้ตัดสินใจหรือทำนิติกรรม
      </div>
    </Card>
  )
}

// ── Market Search Panel ─────────────────────────────────
function MarketSearchPanel({ form, update, calc }) {
  const [manualPrice, setManualPrice] = useState('')
  const [manualSource, setManualSource] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState('')
  const [aiResult, setAiResult] = useState(null)
  const [urlInput, setUrlInput] = useState('')
  const [urlLoading, setUrlLoading] = useState(false)
  const [urlError, setUrlError] = useState('')
  const [urlResult, setUrlResult] = useState(null)
  const displayedAiSources = (aiResult?.sources || []).filter(source => (
    !source.qualityChecks?.isOutOfArea &&
    (!source.qualityChecks?.strictAreaRequired || source.qualityChecks?.locationAcceptableMatch)
  ))

  const location = [form.district, form.province].filter(Boolean).join(' ')
  const type = form.propertyType || 'ที่ดิน'
  const q = encodeURIComponent(`${type} ${location} ราคา`)
  const qEn = encodeURIComponent(`${type} ${form.province} price per rai`)

  const portals = [
    {
      name: 'DDproperty',
      icon: '🏠',
      url: `https://www.ddproperty.com/property-for-sale?freetext=${encodeURIComponent(`${type} ${location}`)}`,
      color: 'var(--ax-c-e53e3e)',
    },
    {
      name: 'Fazwaz',
      icon: '🏡',
      url: `https://www.fazwaz.com/search?search=${q}`,
      color: 'var(--ax-c-d69e2e)',
    },
    {
      name: 'Hipflat',
      icon: '🏘️',
      url: `https://www.hipflat.com/th/search?query=${q}`,
      color: 'var(--ax-c-38a169)',
    },
    {
      name: 'Livinginsider',
      icon: '🔑',
      url: `https://www.livinginsider.com/search?keyword=${encodeURIComponent(`${type} ${location}`)}`,
      color: 'var(--ax-c-3182ce)',
    },
    {
      name: 'Google ราคาตลาด',
      icon: '🔍',
      url: `https://www.google.com/search?q=${encodeURIComponent(`ราคา${type} ${location} ตร.ว. 2568`)}`,
      color: '#805AD5',
    },
    {
      name: 'Pantip ราคาที่ดิน',
      icon: '💬',
      url: `https://pantip.com/search?q=${encodeURIComponent(`ราคาที่ดิน ${location}`)}`,
      color: 'var(--ax-c-dd6b20)',
    },
  ]

  const applyComp = (price, source) => {
    if (!price) return
    update('compPrice', Math.round(Number(price)))
    update('compSource', source || 'Tavily market comp')
  }

  const handleAiSearch = async () => {
    setAiLoading(true)
    setAiError('')
    setAiResult(null)

    try {
      const res = await fetch('/api/market-comps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valuation: {
            ...form,
            totalSqw: calc?.totalSqw,
          },
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.success === false) {
        throw new Error(data.error || 'ค้นหา Comp ด้วย AI ไม่สำเร็จ')
      }
      setAiResult(data)
    } catch (e) {
      const message = e.message || 'ค้นหา Comp ด้วย AI ไม่สำเร็จ'
      setAiError(message)
      showToast('ค้นหา Comp ด้วย AI ไม่สำเร็จ: ' + message)
    } finally {
      setAiLoading(false)
    }
  }

  const handleUrlAnalyze = async () => {
    const url = urlInput.trim()
    if (!url) {
      showToast('กรุณาวาง URL ที่ต้องการให้ Tavily อ่าน')
      return
    }

    setUrlLoading(true)
    setUrlError('')
    setUrlResult(null)
    try {
      const res = await fetch('/api/market-comp-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          valuation: {
            ...form,
            totalSqw: calc?.totalSqw,
          },
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.success === false) {
        throw new Error(data.error || 'อ่าน URL ด้วย Tavily ไม่สำเร็จ')
      }
      setUrlResult(data)
    } catch (e) {
      const message = e.message || 'อ่าน URL ด้วย Tavily ไม่สำเร็จ'
      setUrlError(message)
      showToast('อ่าน URL ด้วย Tavily ไม่สำเร็จ: ' + message)
    } finally {
      setUrlLoading(false)
    }
  }

  return (
    <Card style={{ borderColor: 'rgba(45,212,191,0.3)' }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.teal, marginBottom: 4 }}>🔍 ค้นหาราคาตลาดจริง</div>
      <div style={{ fontSize: 11, color: BRAND.textSec, marginBottom: 12 }}>
        กดปุ่มด้านล่างเพื่อดูราคาตลาดจริง → จดราคา → กรอกใน "Comp" ด้านบน
        {location && <span style={{ color: BRAND.teal }}> ({type} · {location})</span>}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: 12, borderRadius: 10, border: `1px solid ${BRAND.border}`, background: 'rgba(45,212,191,0.06)', marginBottom: 12 }}>
        <button
          onClick={handleAiSearch}
          disabled={aiLoading}
          style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: aiLoading ? BRAND.border : BRAND.teal, color: aiLoading ? BRAND.textMut : 'var(--ax-c-000)', fontSize: 12, fontWeight: 800, cursor: aiLoading ? 'wait' : 'pointer', whiteSpace: 'nowrap' }}
        >
          {aiLoading ? 'กำลังหา Comp...' : 'หา Comp ด้วย AI'}
        </button>
        <div style={{ flex: 1, minWidth: 220, fontSize: 11, color: BRAND.textSec }}>
          ใช้จังหวัด/อำเภอ/ตำบล ประเภททรัพย์ ขนาดที่ดิน และปัจจัยทำเลที่กรอกไว้ เพื่อค้นหาราคาประกาศใกล้เคียงผ่าน Tavily
        </div>
      </div>

      {aiError && (
        <div style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.08)', color: 'var(--ax-c-fca5a5)', fontSize: 11, marginBottom: 12 }}>
          {aiError}
        </div>
      )}

      {aiResult && (
        <div style={{ border: `1px solid rgba(45,212,191,0.25)`, borderRadius: 10, padding: 12, background: 'var(--ax-c-r15-23-42-a450)', marginBottom: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 11, color: BRAND.textMut, marginBottom: 3 }}>คำค้นที่ใช้</div>
              <div style={{ fontSize: 12, color: BRAND.textPri }}>{aiResult.query}</div>
            </div>
            {aiResult.priceSummary && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {[
                  { label: 'เฉลี่ย', value: aiResult.priceSummary.average },
                  { label: 'มัธยฐาน', value: aiResult.priceSummary.median },
                ].map(item => (
                  <button
                    key={item.label}
                    onClick={() => applyComp(item.value, `Tavily ${item.label} (${aiResult.priceSummary.sampleSize} sources)`)}
                    disabled={aiResult.priceSummary.usesFallbackSamples}
                    style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid rgba(45,212,191,0.35)`, background: aiResult.priceSummary.usesFallbackSamples ? BRAND.border : 'rgba(45,212,191,0.12)', color: aiResult.priceSummary.usesFallbackSamples ? BRAND.textMut : BRAND.teal, fontSize: 11, fontWeight: 800, cursor: aiResult.priceSummary.usesFallbackSamples ? 'not-allowed' : 'pointer' }}
                  >
                    {aiResult.priceSummary.usesFallbackSamples ? `${item.label}ต้องตรวจ` : `ใช้${item.label} ฿${fmt(item.value)}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {aiResult.recency && (
            <div style={{ fontSize: 10, color: BRAND.textMut, marginBottom: 10 }}>
              เทียบตามประเภทย่อย: {aiResult.targetBasis?.label || form.propertySubtype || 'ไม่ระบุ'} · {aiResult.recency.dateFilterApplied === false ? `ค้นแบบไม่บังคับวันที่ หลังรอบกรองช่วง ${aiResult.recency.startDate} ถึง ${aiResult.recency.endDate} ไม่พบราคาที่ใช้ได้` : `กรองข้อมูลอัปเดตช่วง ${aiResult.recency.startDate} ถึง ${aiResult.recency.endDate}`}
              {aiResult.distanceSorted && <span style={{ color: BRAND.teal }}> · เรียงจากพิกัดใกล้ทรัพย์ที่สุดเมื่อพบพิกัดในแหล่งข้อมูล</span>}
              {(aiResult.searchMode === 'relaxed' || aiResult.searchMode === 'relaxed_no_date') && <span style={{ color: BRAND.gold }}> · ใช้การค้นแบบกว้างขึ้นเพราะรอบแรกไม่พบราคาที่ดึงมาใช้ได้</span>}
              {aiResult.searchMode === 'relaxed_no_date' && <span style={{ color: BRAND.gold }}> · บางเว็บประกาศไม่มีวันที่อัปเดต จึงต้องตรวจสถานะประกาศด้วยตนเอง</span>}
              {aiResult.priceSummary?.usesFallbackSamples && <span style={{ color: BRAND.gold }}> · ตัวอย่างที่ครบเกณฑ์ยังไม่พอ จึงแสดงราคาจากแหล่งที่พบราคาไว้ให้ตรวจเอง</span>}
            </div>
          )}
          {aiResult.fallbackQuery && (
            <div style={{ fontSize: 10, color: BRAND.textMut, marginBottom: 10 }}>
              คำค้นสำรอง: {aiResult.fallbackQuery}
            </div>
          )}
          {aiResult.nearbyDifferentBasisSources?.length > 0 && (
            <div style={{ fontSize: 10, color: BRAND.gold, marginBottom: 10 }}>
              พบข้อมูลทำเลใกล้เคียงแต่คนละประเภท {aiResult.nearbyDifferentBasisSources.length} รายการ เก็บไว้เทียบบริบทเท่านั้น ไม่รวมในราคาเฉลี่ย/มัธยฐาน
            </div>
          )}
          {aiResult.filteredOutOfAreaCount > 0 && (
            <div style={{ fontSize: 10, color: 'var(--ax-c-fca5a5)', marginBottom: 10 }}>
              ตัดผลลัพธ์นอกพื้นที่ที่ระบุออกแล้ว {aiResult.filteredOutOfAreaCount} รายการ
            </div>
          )}

          {aiResult.answer && (
            <div style={{ fontSize: 12, lineHeight: 1.6, color: BRAND.textSec, marginBottom: 10 }}>
              {aiResult.answer}
            </div>
          )}

          {aiResult.priceSummary && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(120px, 1fr))', gap: 8, marginBottom: 10 }}>
              {[
                ['ต่ำสุด', aiResult.priceSummary.low],
                ['มัธยฐาน', aiResult.priceSummary.median],
                ['สูงสุด', aiResult.priceSummary.high],
                ['ผ่านเกณฑ์', `${aiResult.priceSummary.qualifiedSampleSize || 0}/${aiResult.priceSummary.sampleSize}`],
              ].map(([label, value]) => (
                <div key={label} style={{ border: `1px solid ${BRAND.border}`, borderRadius: 8, padding: 8, background: BRAND.bg }}>
                  <div style={{ fontSize: 10, color: BRAND.textMut, marginBottom: 4 }}>{label}</div>
                  <div style={{ fontSize: 13, color: BRAND.textPri, fontWeight: 800 }}>{label === 'ผ่านเกณฑ์' ? value : `฿${fmt(value)}`}</div>
                </div>
              ))}
            </div>
          )}
          {!aiResult.priceSummary && (
            <div style={{ padding: 12, borderRadius: 8, border: '1px solid rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.08)', color: BRAND.gold, fontSize: 11, marginBottom: 10 }}>
              ยังไม่พบราคาที่ดึงมาใช้คำนวณได้จากผลค้นนี้ ให้ตรวจแหล่งข้อมูลด้านล่าง หรือกรอก Comp เองจากเว็บประกาศ/แลนด์แมพ
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
            {displayedAiSources.map(source => (
              <div key={source.url || source.title} style={{ border: `1px solid ${BRAND.border}`, borderRadius: 8, padding: 10, background: BRAND.bg }}>
                <a href={source.url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', color: BRAND.textPri, fontSize: 12, fontWeight: 700, textDecoration: 'none', marginBottom: 6 }}>
                  {source.title || 'แหล่งข้อมูล'} ↗
                </a>
                <div style={{ fontSize: 11, lineHeight: 1.5, color: BRAND.textSec, marginBottom: 8 }}>
                  {source.content || 'ไม่มีสรุปจากแหล่งนี้'}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ padding: '3px 7px', borderRadius: 999, fontSize: 10, fontWeight: 800, color: source.quality === 'strong' ? 'var(--ax-c-042f2e)' : source.quality === 'usable' ? 'var(--ax-c-111827)' : 'var(--ax-c-fecaca)', background: source.quality === 'strong' ? BRAND.teal : source.quality === 'usable' ? BRAND.gold : 'rgba(239,68,68,0.12)', border: `1px solid ${source.quality === 'weak' ? 'rgba(239,68,68,0.35)' : 'transparent'}` }}>
                    {source.quality === 'strong' ? 'ข้อมูลครบ' : source.quality === 'usable' ? 'พอใช้' : 'ต้องตรวจเพิ่ม'} · {source.qualityScore}
                  </span>
                  {source.comparisonRole === 'nearby_cross_basis' && <span style={{ padding: '3px 7px', borderRadius: 999, fontSize: 10, color: BRAND.gold, border: '1px solid rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.08)' }}>เทียบทำเล คนละประเภท</span>}
                  {source.assetBasis?.label && <span style={{ padding: '3px 7px', borderRadius: 999, fontSize: 10, color: source.qualityChecks?.basisMatches ? BRAND.teal : BRAND.gold, border: `1px solid ${source.qualityChecks?.basisMatches ? 'rgba(45,212,191,0.35)' : 'rgba(245,158,11,0.35)'}`, background: source.qualityChecks?.basisMatches ? 'rgba(45,212,191,0.08)' : 'rgba(245,158,11,0.08)' }}>{source.assetBasis.label}</span>}
                  {source.priceBasis === 'derived_from_total_price' && <span style={{ padding: '3px 7px', borderRadius: 999, fontSize: 10, color: BRAND.teal, border: '1px solid rgba(45,212,191,0.35)', background: 'rgba(45,212,191,0.08)' }}>คำนวณจากราคารวม ฿{fmt(source.totalPrice)} / {fmt(source.listingAreaSqw)} ตร.ว.</span>}
                  {source.qualityChecks?.locationStrictMatch && <span style={{ padding: '3px 7px', borderRadius: 999, fontSize: 10, color: BRAND.teal, border: '1px solid rgba(45,212,191,0.35)', background: 'rgba(45,212,191,0.08)' }}>ตรงตำบล</span>}
                  {!source.qualityChecks?.locationStrictMatch && source.qualityChecks?.locationDistrictMatch && <span style={{ padding: '3px 7px', borderRadius: 999, fontSize: 10, color: BRAND.gold, border: '1px solid rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.08)' }}>ตรงอำเภอ</span>}
                  {Number.isFinite(source.distanceM) && <span style={{ padding: '3px 7px', borderRadius: 999, fontSize: 10, color: BRAND.textPri, border: `1px solid ${BRAND.border}`, background: 'var(--ax-c-r255-255-255-a40)' }}>ห่าง {source.distanceM < 1000 ? `${fmt(source.distanceM)} ม.` : `${source.distanceKm.toLocaleString('th-TH', { maximumFractionDigits: 2 })} กม.`}</span>}
                  {aiResult.distanceSorted && !Number.isFinite(source.distanceM) && <span style={{ fontSize: 10, color: BRAND.textMut }}>ไม่พบพิกัดในแหล่งนี้</span>}
                  {source.publishedDate && <span style={{ fontSize: 10, color: BRAND.textMut }}>อัปเดต {source.publishedDate}</span>}
                  {!source.publishedDate && source.extractedYear && <span style={{ fontSize: 10, color: BRAND.textMut }}>พบปี {source.extractedYear}</span>}
                </div>
                {source.missing?.length > 0 && (
                  <div style={{ fontSize: 10, color: BRAND.textMut, marginBottom: 8 }}>
                    ขาด: {source.missing.slice(0, 3).join(', ')}
                  </div>
                )}
                {source.pricePerSqw && (
                  <button
                    onClick={() => applyComp(source.pricePerSqw, source.title || source.url)}
                    disabled={source.quality === 'weak' || !source.qualityChecks?.basisMatches}
                    style={{ padding: '6px 10px', borderRadius: 8, border: 'none', background: source.quality === 'weak' || !source.qualityChecks?.basisMatches ? BRAND.border : BRAND.gold, color: source.quality === 'weak' || !source.qualityChecks?.basisMatches ? BRAND.textMut : 'var(--ax-c-111827)', fontSize: 11, fontWeight: 800, cursor: source.quality === 'weak' || !source.qualityChecks?.basisMatches ? 'not-allowed' : 'pointer' }}
                  >
                    {source.quality === 'weak' || !source.qualityChecks?.basisMatches ? 'ยังไม่แนะนำให้ใช้' : `ใช้ราคานี้ ฿${fmt(source.pricePerSqw)}/ตร.ว.`}
                  </button>
                )}
              </div>
            ))}
          </div>
          {displayedAiSources.length === 0 && (
            <div style={{ padding: 12, borderRadius: 8, border: `1px solid ${BRAND.border}`, background: BRAND.bg, color: BRAND.textSec, fontSize: 11 }}>
              Tavily ไม่พบแหล่งข้อมูลที่ตรงกับคำค้นนี้ ลองใช้ปุ่มเว็บประกาศด้านล่างหรือลดความละเอียดจากตำบลเป็นอำเภอ
            </div>
          )}

          <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 10 }}>
            {aiResult.note}
          </div>
        </div>
      )}

      <div style={{ border: `1px solid rgba(245,158,11,0.25)`, borderRadius: 10, padding: 12, background: 'rgba(245,158,11,0.05)', marginBottom: 14 }}>
        <div style={{ fontSize: 12, fontWeight: 800, color: BRAND.gold, marginBottom: 4 }}>อ่าน Comp จาก URL ที่สนใจ</div>
        <div style={{ fontSize: 11, color: BRAND.textSec, marginBottom: 10 }}>
          วางลิงก์ประกาศหรือหน้ารายละเอียดทรัพย์ที่เปิดดูแล้ว ให้ Tavily อ่านเฉพาะหน้านั้นและสรุปข้อมูลราคา/เนื้อที่/ประเภททรัพย์
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 1fr) auto', gap: 8, alignItems: 'center' }}>
          <input
            value={urlInput}
            onChange={e => setUrlInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleUrlAnalyze()}
            placeholder="วาง URL จาก DDproperty / Livinginsider / LandsMaps / เว็บประกาศ..."
            style={{ width: '100%', background: 'var(--ax-c-050b18)', border: `1px solid ${BRAND.border}`, borderRadius: 8, color: BRAND.textPri, fontSize: 12, padding: '9px 10px', outline: 'none', boxSizing: 'border-box' }}
          />
          <button
            type="button"
            onClick={handleUrlAnalyze}
            disabled={urlLoading || !urlInput.trim()}
            style={{ padding: '9px 14px', borderRadius: 8, border: 'none', background: urlLoading || !urlInput.trim() ? BRAND.border : BRAND.gold, color: urlLoading || !urlInput.trim() ? BRAND.textMut : 'var(--ax-c-111827)', fontSize: 12, fontWeight: 800, cursor: urlLoading || !urlInput.trim() ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
          >
            {urlLoading ? 'กำลังอ่าน...' : 'อ่าน URL นี้'}
          </button>
        </div>

        {urlError && (
          <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.08)', color: 'var(--ax-c-fca5a5)', fontSize: 11 }}>
            {urlError}
          </div>
        )}

        {urlResult?.source && (() => {
          const source = urlResult.source
          return (
            <div style={{ marginTop: 12, border: `1px solid ${BRAND.border}`, borderRadius: 8, padding: 10, background: BRAND.bg }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                <a href={source.url} target="_blank" rel="noopener noreferrer" style={{ color: BRAND.textPri, fontSize: 12, fontWeight: 800, textDecoration: 'none' }}>
                  {source.title || 'หน้าที่ Tavily อ่าน'} ↗
                </a>
                <span style={{ fontSize: 10, color: source.quality === 'strong' ? BRAND.teal : source.quality === 'usable' ? BRAND.gold : 'var(--ax-c-fca5a5)' }}>
                  {source.quality === 'strong' ? 'ข้อมูลครบ' : source.quality === 'usable' ? 'พอใช้' : 'ต้องตรวจเพิ่ม'} · {source.qualityScore}
                </span>
              </div>
              {source.facts?.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  {source.facts.map(fact => (
                    <span key={fact} style={{ padding: '3px 7px', borderRadius: 999, fontSize: 10, color: BRAND.teal, border: '1px solid rgba(45,212,191,0.30)', background: 'rgba(45,212,191,0.08)' }}>{fact}</span>
                  ))}
                </div>
              )}
              <div style={{ fontSize: 11, color: BRAND.textSec, lineHeight: 1.55, marginBottom: 8 }}>
                {source.content || 'Tavily อ่านเนื้อหาจากหน้านี้ได้ แต่ไม่มีข้อความพอสรุป'}
              </div>
              {source.reviewPoints?.length > 0 && (
                <div style={{ fontSize: 10, color: BRAND.textMut, marginBottom: 8 }}>
                  ต้องตรวจเพิ่ม: {source.reviewPoints.join(', ')}
                </div>
              )}
              <div style={{ fontSize: 11, color: source.pricePerSqw && source.qualityChecks?.basisMatches ? BRAND.teal : BRAND.gold, marginBottom: 8 }}>
                {source.recommendation}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {source.pricePerSqw && (
                  <button
                    type="button"
                    onClick={() => applyComp(source.pricePerSqw, source.title || source.url)}
                    disabled={source.quality === 'weak' || !source.qualityChecks?.basisMatches}
                    style={{ padding: '7px 10px', borderRadius: 8, border: 'none', background: source.quality === 'weak' || !source.qualityChecks?.basisMatches ? BRAND.border : BRAND.gold, color: source.quality === 'weak' || !source.qualityChecks?.basisMatches ? BRAND.textMut : 'var(--ax-c-111827)', fontSize: 11, fontWeight: 800, cursor: source.quality === 'weak' || !source.qualityChecks?.basisMatches ? 'not-allowed' : 'pointer' }}
                  >
                    {source.quality === 'weak' || !source.qualityChecks?.basisMatches ? 'ยังไม่แนะนำให้ใช้' : `ใช้ราคานี้ ฿${fmt(source.pricePerSqw)}/ตร.ว.`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setManualSource(source.title || source.url)
                    if (source.pricePerSqw) setManualPrice(String(source.pricePerSqw))
                  }}
                  style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  ส่งไปช่องกรอกเอง
                </button>
              </div>
              <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 8 }}>{urlResult.note}</div>
            </div>
          )
        })()}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 16 }}>
        {portals.map(p => (
          <a
            key={p.name}
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderRadius: 10, border: `1px solid ${BRAND.border}`, background: BRAND.bg, textDecoration: 'none', color: BRAND.textPri }}
          >
            <span style={{ fontSize: 18 }}>{p.icon}</span>
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: p.color }}>{p.name}</div>
              <div style={{ fontSize: 10, color: BRAND.textSec }}>เปิดดูราคา ↗</div>
            </div>
          </a>
        ))}
      </div>

      <div style={{ borderTop: `1px solid ${BRAND.border}`, paddingTop: 12 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.gold, marginBottom: 8 }}>📝 กรอกราคาที่หามาได้</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 4 }}>ราคาตลาด Comp (บาท/ตร.ว.)</div>
            <input
              type="number"
              value={manualPrice}
              onChange={e => setManualPrice(e.target.value)}
              placeholder="เช่น 25000"
              style={{ width: '100%', background: 'var(--ax-c-r255-255-255-a60)', border: `1px solid ${BRAND.border}`, borderRadius: 8, color: BRAND.textPri, fontSize: 13, padding: '8px 10px', outline: 'none', boxSizing: 'border-box' }}
            />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 4 }}>แหล่งที่มา</div>
            <input
              value={manualSource}
              onChange={e => setManualSource(e.target.value)}
              placeholder="เช่น DDproperty ซ.20"
              style={{ width: '100%', background: 'var(--ax-c-r255-255-255-a60)', border: `1px solid ${BRAND.border}`, borderRadius: 8, color: BRAND.textPri, fontSize: 13, padding: '8px 10px', outline: 'none', boxSizing: 'border-box' }}
            />
          </div>
          <button
            disabled={!manualPrice}
            onClick={() => {
              update('compPrice', parseFloat(manualPrice))
              update('compSource', manualSource || 'ค้นหาราคาตลาด')
              setManualPrice('')
              setManualSource('')
            }}
            style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: manualPrice ? BRAND.teal : BRAND.border, color: manualPrice ? 'var(--ax-c-000)' : BRAND.textMut, fontSize: 12, fontWeight: 700, cursor: manualPrice ? 'pointer' : 'not-allowed', whiteSpace: 'nowrap' }}
          >
            ✓ เติม
          </button>
        </div>
      </div>
    </Card>
  )
}

// ── Step 2 ─────────────────────────────────────────────
function CompAdjPanel({ form, update, calc }) {
  const comps = form.comps || []
  const addComp = () => update('comps', [...comps, { price: '', date: '', size: '200–500 ตร.ว.', access: 'ถนนหลัก', utilities: 'ครบทุกอย่าง' }])
  const removeComp = i => update('comps', comps.filter((_, idx) => idx !== i))
  const updateComp = (i, k, v) => update('comps', comps.map((c, idx) => idx === i ? { ...c, [k]: v } : c))
  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold }}>📐 Comparable Sales — Adjusted</div>
        <button onClick={addComp} style={{ padding: '5px 14px', borderRadius: 8, background: 'rgba(45,212,191,0.15)', border: '1px solid rgba(45,212,191,0.4)', color: BRAND.teal, fontSize: 12, cursor: 'pointer' }}>+ เพิ่ม Comp</button>
      </div>
      {comps.length === 0 && (
        <div style={{ textAlign: 'center', padding: '14px 0', fontSize: 12, color: BRAND.textMut }}>ยังไม่มี Comp — กด "+ เพิ่ม Comp" เพื่อบันทึกราคาอ้างอิงพร้อม adjustment อัตโนมัติ</div>
      )}
      {comps.map((c, i) => {
        const months = c.date ? Math.max(0, (Date.now() - new Date(c.date)) / (1000 * 60 * 60 * 24 * 30)) : 0
        const adjPrice = +c.price > 0 ? Math.round(+c.price * (1 + 0.005 * months) * (1 + (COMP_ADJ.size[c.size] ?? 0)) * (1 + (COMP_ADJ.access[c.access] ?? 0)) * (1 + (COMP_ADJ.utilities[c.utilities] ?? 0))) : null
        return (
          <div key={i} style={{ marginBottom: 10, padding: 12, background: BRAND.bg, borderRadius: 10, border: `1px solid ${BRAND.border}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: BRAND.textPri }}>Comp {i + 1}</span>
              <button onClick={() => removeComp(i)} style={{ background: 'none', border: 'none', color: BRAND.textSec, cursor: 'pointer', fontSize: 16 }}>✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div><Label>ราคา (บาท/ตร.ว.)</Label><Inp type="number" min="0" value={c.price} onChange={e => updateComp(i, 'price', e.target.value)} placeholder="เช่น 8500" /></div>
              <div><Label>วันที่ขาย Comp (พ.ศ.)</Label><BeDateInput label={`วันที่ขาย Comp ${i + 1}`} value={c.date} onChange={iso => updateComp(i, 'date', iso)} inline inputProps={{ style: { ...inputBase, paddingRight: 38 } }} /></div>
              <div><Label>ขนาดแปลง Comp</Label>
                <Sel value={c.size} onChange={e => updateComp(i, 'size', e.target.value)}>
                  {Object.keys(COMP_ADJ.size).map(k => <option key={k}>{k}</option>)}
                </Sel>
              </div>
              <div><Label>การเข้าถึง Comp</Label>
                <Sel value={c.access} onChange={e => updateComp(i, 'access', e.target.value)}>
                  {Object.keys(COMP_ADJ.access).map(k => <option key={k}>{k}</option>)}
                </Sel>
              </div>
              <div><Label>สาธารณูปโภค Comp</Label>
                <Sel value={c.utilities} onChange={e => updateComp(i, 'utilities', e.target.value)}>
                  {Object.keys(COMP_ADJ.utilities).map(k => <option key={k}>{k}</option>)}
                </Sel>
              </div>
              {adjPrice && (
                <div style={{ padding: '8px 10px', borderRadius: 8, background: 'rgba(45,212,191,0.08)', border: '1px solid rgba(45,212,191,0.3)', textAlign: 'center', alignSelf: 'end' }}>
                  <div style={{ fontSize: 10, color: BRAND.textSec }}>Adjusted Price</div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: BRAND.teal }}>฿{fmt(adjPrice)}/ตร.ว.</div>
                </div>
              )}
            </div>
          </div>
        )
      })}
      {calc.compAvgAdjPrice && (
        <div style={{ marginTop: 4, padding: '12px 16px', borderRadius: 10, background: 'rgba(45,212,191,0.08)', border: '1px solid rgba(45,212,191,0.4)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 11, color: BRAND.textSec }}>ราคาตลาด Adjusted เฉลี่ย ({comps.filter(c => +c.price > 0).length} Comps)</div>
            <div style={{ fontSize: 18, fontWeight: 800, color: BRAND.teal }}>฿{fmt(calc.compAvgAdjPrice)}/ตร.ว.</div>
          </div>
          <button
            onClick={() => { update('compPrice', calc.compAvgAdjPrice); update('compSource', `Comp Adjusted เฉลี่ย ${comps.filter(c => +c.price > 0).length} รายการ`) }}
            style={{ padding: '8px 16px', borderRadius: 8, background: 'rgba(45,212,191,0.2)', border: '1px solid rgba(45,212,191,0.5)', color: BRAND.teal, fontSize: 12, cursor: 'pointer', fontWeight: 700 }}
          >ใช้ราคานี้ →</button>
        </div>
      )}
    </Card>
  )
}

function NearbyPricePointsPanel({ points = [], loading, form, update }) {
  const hasLocation = form.lat && form.lng
  const avgPrice = points.length > 0
    ? Math.round(points.reduce((sum, p) => sum + (Number(p.price_per_sqw) || 0), 0) / points.length)
    : null

  return (
    <Card style={{ borderColor: 'rgba(45,212,191,0.3)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.teal }}>Nearby price points</div>
          <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 2 }}>Internal comps near this pin, ordered by subtype match and distance.</div>
        </div>
        {avgPrice && (
          <button
            onClick={() => { update('compPrice', avgPrice); update('compSource', `Nearby internal price points (${points.length})`) }}
            style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${BRAND.teal}`, background: 'rgba(45,212,191,0.12)', color: BRAND.teal, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            Use avg ฿{fmt(avgPrice)}/sqw
          </button>
        )}
      </div>

      {!hasLocation && (
        <div style={{ fontSize: 12, color: BRAND.textMut, padding: '10px 0' }}>Pin the property on the map to search nearby internal price points.</div>
      )}
      {hasLocation && loading && (
        <div style={{ fontSize: 12, color: BRAND.textSec, padding: '10px 0' }}>Loading nearby price points...</div>
      )}
      {hasLocation && !loading && points.length === 0 && (
        <div style={{ fontSize: 12, color: BRAND.textMut, padding: '10px 0' }}>No nearby internal price points yet. Saving valuations with a pin and market price will build this database.</div>
      )}
      {points.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
          {points.map((p) => {
            const band = confidenceBand(p.confidence_score)
            return (
              <button
                key={p.id}
                onClick={() => { update('compPrice', Number(p.price_per_sqw) || ''); update('compSource', `Nearby ${p.source_type || 'price point'} #${p.id}`) }}
                style={{ textAlign: 'left', padding: 10, borderRadius: 8, border: `1px solid ${BRAND.border}`, background: BRAND.bg, color: BRAND.textPri, cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                  <span style={{ fontSize: 15, fontWeight: 800, color: BRAND.teal }}>฿{fmt(p.price_per_sqw)}/sqw</span>
                  <span style={{ fontSize: 10, color: band.color, whiteSpace: 'nowrap' }}>{band.label}</span>
                </div>
                <div style={{ fontSize: 11, color: BRAND.textSec }}>{Math.round(p.distance_m).toLocaleString('th-TH')} m · {p.property_subtype || p.property_type || 'property'}</div>
                <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.source_note || p.source_type || 'internal comp'}</div>
              </button>
            )
          })}
        </div>
      )}
    </Card>
  )
}

function Step2({ form, update, updateDeed, calc, comps = [], nearbyPricePoints = [], nearbyLoading = false, valuationId = null }) {
  // ราคาอ้างอิงจากประวัติในพื้นที่เดียวกัน
  const relevantComps = comps.filter(c =>
    c['จังหวัด'] === form.province && c['ประเภทอสังหาฯ'] === form.propertyType
  )
  const avgGovPrice = relevantComps.length > 0
    ? Math.round(relevantComps.reduce((s, c) => s + (parseFloat(c['ราคาประเมินรัฐ (บ./ตร.ว.)']) || 0), 0) / relevantComps.length)
    : null
  const avgMarketPrice = relevantComps.length > 0
    ? Math.round(relevantComps.reduce((s, c) => s + (parseFloat(c['ราคาตลาด (บ./ตร.ว.)']) || 0), 0) / relevantComps.length)
    : null
  const avgComp = relevantComps.filter(c => parseFloat(c['Comp (บ./ตร.ว.)']) > 0)
  const avgCompPrice = avgComp.length > 0
    ? Math.round(avgComp.reduce((s, c) => s + (parseFloat(c['Comp (บ./ตร.ว.)']) || 0), 0) / avgComp.length)
    : null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: 18, color: BRAND.textPri, marginBottom: 4 }}>📖 ปัจจัยทำเลและสภาพที่ดิน</div>
        <div style={{ fontSize: 12, color: BRAND.textSec }}>ข้อมูลเหล่านี้ส่งผลต่อราคาตลาดโดยตรง</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <Card>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>🛣️ ทำเลและการเข้าถึง</div>
          <Label>ทำเล / ระยะจากถนนใหญ่</Label>
          <Sel value={form.roadType} onChange={e => update('roadType', e.target.value)} style={{ marginBottom: 10 }}>
            <option value="">— เลือกทำเล —</option>
            {ROAD_TYPE_OPTIONS.map(o => <option key={o.value}>{o.value}</option>)}
          </Sel>
          <Label>ความกว้างถนนหน้าที่ดิน</Label>
          <Sel value={form.roadWidth} onChange={e => update('roadWidth', e.target.value)} style={{ marginBottom: 10 }}>
            <option value="">— เลือกความกว้าง —</option>
            {ROAD_WIDTH_OPTIONS.map(o => <option key={o.value}>{o.value}</option>)}
          </Sel>
          <Label>หน้ากว้างที่ดิน</Label>
          <Sel value={form.landFrontage} onChange={e => update('landFrontage', e.target.value)} style={{ marginBottom: 10 }}>
            <option value="">— เลือกหน้ากว้าง —</option>
            {FRONTAGE_OPTIONS.map(o => <option key={o.value}>{o.value}</option>)}
          </Sel>
          <Label>ระยะห่างถนนใหญ่ (เมตร)</Label>
          <Inp value={form.distanceFromMain} onChange={e => update('distanceFromMain', e.target.value)} placeholder="เช่น 845 เมตร" />
        </Card>
        <Card>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>🏙️ ลักษณะที่ดินและผังเมือง</div>
          <Label>ผังเมือง (สี)</Label>
          <Sel value={form.zoneColor} onChange={e => update('zoneColor', e.target.value)} style={{ marginBottom: 10 }}>
            <option value="">— เลือกผังเมือง —</option>
            <optgroup label="🔴 พาณิชยกรรม">
              {ZONE_OPTIONS.filter(o => o.value.startsWith('พ')).map(o => <option key={o.value} value={o.value}>{o.value}</option>)}
            </optgroup>
            <optgroup label="🟡 ที่อยู่อาศัย">
              {ZONE_OPTIONS.filter(o => o.value.startsWith('ย')).map(o => <option key={o.value} value={o.value}>{o.value}</option>)}
            </optgroup>
            <optgroup label="🟣 อุตสาหกรรมและคลังสินค้า">
              {ZONE_OPTIONS.filter(o => o.value.startsWith('อ') || o.value.startsWith('ค —')).map(o => <option key={o.value} value={o.value}>{o.value}</option>)}
            </optgroup>
            <optgroup label="🩷 ชนบทและชุมชน">
              {ZONE_OPTIONS.filter(o => o.value.startsWith('ช')).map(o => <option key={o.value} value={o.value}>{o.value}</option>)}
            </optgroup>
            <optgroup label="🟢 เกษตรกรรม">
              {ZONE_OPTIONS.filter(o => o.value.startsWith('ก')).map(o => <option key={o.value} value={o.value}>{o.value}</option>)}
            </optgroup>
            <optgroup label="🌿 อนุรักษ์และสิ่งแวดล้อม">
              {ZONE_OPTIONS.filter(o => ['ส —','ปา','ทพ','สท','วท','ล —','ลช','ลท','ลป','สน —','สล'].some(p => o.value.startsWith(p))).map(o => <option key={o.value} value={o.value}>{o.value}</option>)}
            </optgroup>
            <optgroup label="🔵 สถาบัน / สาธารณูปการ / ทหาร">
              {ZONE_OPTIONS.filter(o => ['สศ','สน —','สร','ทห'].some(p => o.value.startsWith(p))).map(o => <option key={o.value} value={o.value}>{o.value}</option>)}
            </optgroup>
            <optgroup label="⚫ คมนาคม / เสี่ยงภัย">
              {ZONE_OPTIONS.filter(o => o.value.startsWith('คข') || o.value.startsWith('อภ')).map(o => <option key={o.value} value={o.value}>{o.value}</option>)}
            </optgroup>
          </Sel>
          <Label>สภาพดิน</Label>
          <Sel value={form.soilCondition} onChange={e => update('soilCondition', e.target.value)} style={{ marginBottom: 10 }}>
            <option value="">— เลือกสภาพดิน —</option>
            {SOIL_OPTIONS.map(o => <option key={o.value}>{o.value}</option>)}
          </Sel>
          <Label>ราคาตลาดอ้างอิง Comp (บาท/ตร.ว.)</Label>
          <Inp type="number" min="0" value={form.compPrice} onChange={e => update('compPrice', e.target.value)} placeholder="ระบุถ้ามี" style={{ marginBottom: 10 }} />
          <Label>แหล่งที่มา Comp</Label>
          <Inp value={form.compSource} onChange={e => update('compSource', e.target.value)} placeholder="เช่น ซ.20 ถนนแล้ว" />
          {relevantComps.length > 0 && (
            <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, background: 'rgba(245,158,11,0.06)', border: `1px solid rgba(245,158,11,0.25)` }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.gold, marginBottom: 8 }}>
                📊 ราคาอ้างอิงจากประวัติ {form.province} ({form.propertyType}) — {relevantComps.length} รายการ
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {avgGovPrice > 0 && (
                  <button
                    onClick={() => setForm(prev => ({ ...prev, deeds: prev.deeds.map(d => ({ ...d, govPrice: avgGovPrice })) }))}
                    style={{ padding: '6px 8px', borderRadius: 6, border: `1px solid rgba(245,158,11,0.4)`, background: 'transparent', color: BRAND.textPri, fontSize: 11, cursor: 'pointer', textAlign: 'left' }}
                  >
                    <div style={{ color: BRAND.textSec, fontSize: 10 }}>เฉลี่ยราคาประเมินรัฐ</div>
                    <div style={{ fontWeight: 700, color: BRAND.gold }}>฿{fmt(avgGovPrice)}/ตร.ว.</div>
                    <div style={{ fontSize: 10, color: BRAND.teal }}>👆 คลิกเติม</div>
                  </button>
                )}
                {avgCompPrice > 0 && (
                  <button
                    onClick={() => { update('compPrice', avgCompPrice); update('compSource', `ค่าเฉลี่ยจากประวัติ ${form.province}`) }}
                    style={{ padding: '6px 8px', borderRadius: 6, border: `1px solid rgba(245,158,11,0.4)`, background: 'transparent', color: BRAND.textPri, fontSize: 11, cursor: 'pointer', textAlign: 'left' }}
                  >
                    <div style={{ color: BRAND.textSec, fontSize: 10 }}>เฉลี่ยราคาตลาด Comp</div>
                    <div style={{ fontWeight: 700, color: BRAND.gold }}>฿{fmt(avgCompPrice)}/ตร.ว.</div>
                    <div style={{ fontSize: 10, color: BRAND.teal }}>👆 คลิกเติม</div>
                  </button>
                )}
                {avgMarketPrice > 0 && !avgCompPrice && (
                  <button
                    onClick={() => { update('compPrice', avgMarketPrice); update('compSource', `ค่าเฉลี่ยตลาดจากประวัติ ${form.province}`) }}
                    style={{ padding: '6px 8px', borderRadius: 6, border: `1px solid rgba(245,158,11,0.4)`, background: 'transparent', color: BRAND.textPri, fontSize: 11, cursor: 'pointer', textAlign: 'left' }}
                  >
                    <div style={{ color: BRAND.textSec, fontSize: 10 }}>เฉลี่ยราคาตลาดรวม</div>
                    <div style={{ fontWeight: 700, color: BRAND.gold }}>฿{fmt(avgMarketPrice)}/ตร.ว.</div>
                    <div style={{ fontSize: 10, color: BRAND.teal }}>👆 คลิกเติม Comp</div>
                  </button>
                )}
              </div>
            </div>
          )}
        </Card>
      </div>
      <Card style={{ borderColor: 'rgba(45,212,191,0.3)' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.teal, marginBottom: 12 }}>🧮 ผลคำนวณราคาตลาดเบื้องต้น</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12 }}>
          {[
            { label: 'ราคาประเมินรัฐ', value: `฿${fmt(calc.weightedGovPrice)}`, sub: 'บาท/ตร.ว. (ถัวเฉลี่ย)' },
            { label: 'ราคาตลาดคำนวณ', value: `฿${fmt(calc.calculatedMarketPrice)}`, sub: 'บาท/ตร.ว.' },
            { label: 'ราคาตลาด/ตร.ว.', value: `฿${fmt(calc.effectiveMarketPrice)}`, sub: 'บาท/ตร.ว.' },
            { label: 'มูลค่าตลาดรวม', value: `฿${fmt(calc.marketValue)}`, sub: 'บาท', hi: true },
          ].map(item => (
            <div key={item.label} style={{ textAlign: 'center', padding: 12, background: BRAND.bg, borderRadius: 10, border: `1px solid ${item.hi ? 'rgba(45,212,191,0.3)' : BRAND.border}` }}>
              <div style={{ fontSize: 11, color: BRAND.textSec, marginBottom: 6 }}>{item.label}</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: item.hi ? BRAND.teal : BRAND.textPri }}>{item.value}</div>
              <div style={{ fontSize: 10, color: BRAND.textMut }}>{item.sub}</div>
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <Label>หมายเหตุทำเล / สภาพพื้นที่</Label>
        <textarea value={form.locationNote} onChange={e => update('locationNote', e.target.value)} placeholder="บันทึกเพิ่มเติม เช่น สภาพพื้นที่ ทิศทาง สิ่งแวดล้อม..." style={{ width: '100%', background: BRAND.bg, border: `1px solid ${BRAND.border}`, borderRadius: 8, color: BRAND.textPri, fontSize: 13, padding: '10px 12px', outline: 'none', resize: 'vertical', minHeight: 80, boxSizing: 'border-box' }} />
      </Card>
      <MarketSurveyPanel form={form} update={update} calc={calc} valuationId={valuationId} />
      <CompAdjPanel form={form} update={update} calc={calc} />
      <NearbyPricePointsPanel points={nearbyPricePoints} loading={nearbyLoading} form={form} update={update} />
      <MarketSearchPanel form={form} update={update} calc={calc} />
      <MapPicker form={form} update={update} updateDeed={updateDeed} />
    </div>
  )
}

// ── Step 3 ─────────────────────────────────────────────
function PolicyGatePanel({ policy, compact = false }) {
  if (!policy) return null
  const visibleFlags = policy.activeFlags.slice(0, compact ? 3 : 6)
  const visibleConditions = policy.conditions.slice(0, compact ? 4 : 8)
  return (
    <Card style={{ borderColor: `${withAlpha(policy.decision.color, '55')}`, background: compact ? 'var(--ax-c-r15-23-42-a350)' : BRAND.bgCard }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 800, color: BRAND.gold }}>ด่านนโยบายวงเงิน</div>
          <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 3 }}>{policy.decision.reason}</div>
        </div>
        <div style={{ padding: '5px 12px', borderRadius: 20, border: `1px solid ${withAlpha(policy.decision.color, '66')}`, background: `${withAlpha(policy.decision.color, '0c')}`, color: policy.decision.color, fontSize: 12, fontWeight: 800, textAlign: 'right' }}>
          {policy.decisionLabelTh || policy.decision.status}
          {policy.decisionLabelTh && policy.decisionLabelTh !== policy.decision.status && <div style={{ fontSize: 9, fontWeight: 600, opacity: 0.8 }}>{policy.decision.status}</div>}
        </div>
      </div>

      {/* ข้อมูลไม่พอ = ไม่มีตัวเลขวงเงิน (แสดง — ไม่ใช่ ฿0 ซึ่งอ่านเป็นวงเงินจริงได้) */}
      <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : 'repeat(3, 1fr)', gap: 8, marginBottom: 12 }}>
        {[
          ['วงเงินปลอดภัย', policy.exposureBands.safe],
          ['วงเงินแนะนำ', policy.exposureBands.recommended],
          ['วงเงินสูงสุด', policy.exposureBands.maximum],
        ].map(([label, value]) => (
          <div key={label} style={{ padding: 10, borderRadius: 8, background: BRAND.bg, border: `1px solid ${BRAND.border}` }}>
            <div style={{ fontSize: 10, color: BRAND.textSec }}>{label}</div>
            <div style={{ fontSize: 15, fontWeight: 800, color: value == null ? BRAND.textMut : label === 'วงเงินแนะนำ' ? BRAND.teal : BRAND.textPri }}>{value == null ? '—' : `฿${fmt(value)}`}</div>
          </div>
        ))}
      </div>

      {visibleFlags.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ax-c-fca5a5)', marginBottom: 6 }}>ธงเสี่ยง</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {visibleFlags.map((flag) => (
              <span key={flag.key} style={{ padding: '4px 8px', borderRadius: 8, background: withAlpha('var(--ax-c-ef4444)', '17'), border: `1px solid ${withAlpha('var(--ax-c-ef4444)', '4d')}`, color: 'var(--ax-c-fca5a5)', fontSize: 11 }}>
                {flag.label}
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.teal, marginBottom: 6 }}>เงื่อนไขก่อนอนุมัติ</div>
        <div style={{ display: 'grid', gap: 6 }}>
          {visibleConditions.map((condition) => (
            <div key={condition} style={{ fontSize: 11, color: BRAND.textSec, lineHeight: 1.45 }}>• {condition}</div>
          ))}
        </div>
      </div>
    </Card>
  )
}

function Step3({ form, update, calc, policy }) {
  const { riskScore, riskBand } = calc
  const scoreColor = riskScore <= 15 ? 'var(--ax-c-10b981)' : riskScore <= 30 ? 'var(--ax-c-84cc16)' : riskScore <= 50 ? 'var(--ax-c-f59e0b)' : riskScore <= 70 ? 'var(--ax-c-f97316)' : 'var(--ax-c-ef4444)'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: 18, color: BRAND.textPri, marginBottom: 4 }}>⚠️ ปัจจัยความเสี่ยงทรัพย์</div>
        <div style={{ fontSize: 12, color: BRAND.textSec }}>ระบุระดับความเสี่ยงแต่ละด้านเพื่อคำนวณ FSV ที่แม่นยำขึ้น</div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <Card>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>🌊 ประวัติน้ำท่วม</div>
          <Label>ระดับความเสี่ยงน้ำท่วม</Label>
          <Sel value={form.floodLevel} onChange={e => update('floodLevel', e.target.value)}>
            {FLOOD_LEVELS.map(f => (
              <option key={f.value} value={f.value}>{f.value}{f.score > 0 ? ` (+${f.score} pts)` : ''}</option>
            ))}
          </Sel>
        </Card>
        <Card>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>📄 เอกสารสิทธิ์</div>
          <Label>ประเภทเอกสาร (เลือกรายแปลงในขั้นที่ 1)</Label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {formDeedTypeKeys(form).map(key => {
              const verdict = deedVerdict(key, form.assessmentType)
              return verdict
                ? <span key={key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: BRAND.textPri }}>{deedTypeOf(key).code} <DeedStatusChip tx={verdict.tx} status={verdict.status} active /></span>
                : <span key={key} style={{ fontSize: 12, color: BRAND.textPri }}>{deedTypeOf(key).code}</span>
            })}
          </div>
          <Label>ภาระในสารบัญจดทะเบียน</Label>
          <Sel value={formEncumbrance(form)} onChange={e => update('titleEncumbrance', e.target.value)}>
            {TITLE_ENCUMBRANCES.map(e => {
              const score = TITLE_TYPES.find(t => t.value === legacyTitleType('chanote', e.value))?.score || 0
              return <option key={e.value} value={e.value}>{e.label}{score > 0 ? ` (+${score} pts)` : ''}</option>
            })}
          </Sel>
        </Card>
      </div>

      <Card>
        <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 10 }}>📜 ข้อจำกัดของเอกสารสิทธิ์</div>
        <DeedTypeCard typeKey={strictestDeedType(formDeedTypeKeys(form), form.assessmentType)} assessmentType={form.assessmentType} compact />
        <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 8 }}>รายละเอียดทุกประเภท ที่มาของกฎหมาย และข้อจำกัดอื่น (สินสมรส ผู้เยาว์ อายัด ฯลฯ) ดูที่แท็บ ⚖️ กฎหมาย → เอกสารสิทธิ์</div>
      </Card>

      <Card>
        <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>🚩 ปัจจัยเสี่ยงเพิ่มเติม</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {RISK_FACTORS.map(rf => (
            <label key={rf.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderRadius: 10, cursor: 'pointer', border: `1px solid ${form.risks[rf.key] ? 'rgba(239,68,68,0.4)' : BRAND.border}`, background: form.risks[rf.key] ? 'rgba(239,68,68,0.08)' : BRAND.bg }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <input type="checkbox" checked={!!form.risks[rf.key]} onChange={e => update('risks', { ...form.risks, [rf.key]: e.target.checked })} style={{ width: 16, height: 16, accentColor: 'var(--ax-c-ef4444)', cursor: 'pointer' }} />
                <span style={{ fontSize: 13, color: BRAND.textPri }}>{rf.label}</span>
              </div>
              <span style={{ fontSize: 11, color: 'var(--ax-c-f87171)', fontWeight: 600 }}>+{rf.score} pts</span>
            </label>
          ))}
        </div>
        <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', background: BRAND.bg, borderRadius: 12, border: `1px solid ${withAlpha(scoreColor, '40')}` }}>
          <div>
            <div style={{ fontSize: 11, color: BRAND.textSec, marginBottom: 4 }}>Risk Score</div>
            <div style={{ fontSize: 36, fontWeight: 800, color: scoreColor, lineHeight: 1 }}>{riskScore}</div>
            <div style={{ fontSize: 12, color: BRAND.textSec }}>/100</div>
            <div style={{ marginTop: 6, display: 'inline-block', padding: '2px 12px', borderRadius: 20, fontSize: 12, fontWeight: 700, background: `${withAlpha(scoreColor, '20')}`, color: scoreColor, border: `1px solid ${withAlpha(scoreColor, '50')}` }}>
              ความเสี่ยง{riskBand.label}
            </div>
          </div>
          <svg width="80" height="80" style={{ transform: 'rotate(-90deg)' }}>
            <circle cx="40" cy="40" r="32" fill="none" stroke={BRAND.border} strokeWidth="8" />
            <circle cx="40" cy="40" r="32" fill="none" stroke={scoreColor} strokeWidth="8" strokeDasharray={`${(riskScore / 100) * 201} 201`} strokeLinecap="round" />
          </svg>
        </div>
      </Card>

      <Card>
        <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>🏦 กำหนด LTV RATE</div>
        <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 8, background: `${withAlpha(riskBand.color, '18')}`, border: `1px solid ${withAlpha(riskBand.color, '40')}`, fontSize: 12, display: 'flex', gap: 16 }}>
          <span><span style={{ color: BRAND.textSec }}>LTV สูงสุด (Risk Band): </span><span style={{ fontWeight: 700, color: riskBand.color }}>{riskBand.ltvMax}%</span></span>
          <span><span style={{ color: BRAND.textSec }}>FSV Rate: </span><span style={{ fontWeight: 700, color: riskBand.color }}>{Math.round(calc.fsvRate * 100)}%</span></span>
        </div>
        <input type="range" min="20" max="75" step="5" value={form.ltvRate} onChange={e => update('ltvRate', +e.target.value)} style={{ width: '100%', accentColor: BRAND.gold, cursor: 'pointer' }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11, color: BRAND.textSec }}>
          <span>20% — อนุรักษ์นิยม</span>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontWeight: 700, fontSize: 18, color: BRAND.gold }}>{form.ltvRate}%</div>
            {form.ltvRate > riskBand.ltvMax && (
              <div style={{ fontSize: 10, color: 'var(--ax-c-f97316)' }}>จะถูก cap ที่ {riskBand.ltvMax}%</div>
            )}
          </div>
          <span>75% — สูงสุด</span>
        </div>
      </Card>

      <PolicyGatePanel policy={policy} />
    </div>
  )
}

function PropertyImageGallery({ images = [], compact = false }) {
  const visibleImages = Array.isArray(images) ? images.filter(img => img?.url).slice(0, compact ? 4 : 8) : []
  if (visibleImages.length === 0) return null

  return (
    <Card style={{ borderColor: 'rgba(45,212,191,0.3)', padding: compact ? 12 : 16 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.teal, marginBottom: 10 }}>📷 รูปภาพทรัพย์ ({images.length} รูป)</div>
      <div style={{ display: 'grid', gridTemplateColumns: compact ? 'repeat(4, 1fr)' : 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
        {visibleImages.map((image, idx) => (
          <a key={image.path || image.url || idx} href={image.url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', aspectRatio: '4 / 3', borderRadius: 8, overflow: 'hidden', border: `1px solid ${BRAND.border}`, background: 'var(--ax-c-050b18)' }}>
            <img src={image.url} alt={`รูปทรัพย์ ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          </a>
        ))}
      </div>
    </Card>
  )
}

// ── การ์ดหลักประกัน 6 ตัวเลข (ชุด 1 · collateralSummary.js) ─────────────────────
const verdictColor = (verdict) => verdict === 'ok' ? BRAND.success : verdict === 'thin' ? 'var(--ax-c-f59e0b)' : verdict === 'below' ? 'var(--ax-c-ef4444)' : BRAND.textSec
const confidenceColor = (level) => level === 'สูง' ? BRAND.success : level === 'ปานกลาง' ? 'var(--ax-c-f59e0b)' : 'var(--ax-c-f97316)'

// ข้อมูลตั้งต้นไม่พอ (เนื้อที่ 0 · ราคาราชการ 0 · ไม่มีประเภท): ไม่แสดงตัวเลขเงินเลย บอกว่าขาดอะไรและพากลับไปกรอก
function InsufficientNotice({ card, onGoToStep }) {
  return (
    <div style={{ padding: '14px 18px', borderRadius: 12, border: '1px solid var(--ax-c-f59e0b)', background: withAlpha('var(--ax-c-f59e0b)', '14') }}>
      <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--ax-c-f59e0b)' }}>ข้อมูลไม่พอสำหรับตัวเลขเงิน</div>
      <div style={{ fontSize: 12, color: BRAND.textPri, marginTop: 6, lineHeight: 1.6 }}>
        ยังขาด: <b>{card.missing.join(' · ')}</b> — ระบบไม่แสดงราคา วงเงิน และผลพิจารณาจนกว่าจะเติมครบ
      </div>
      {onGoToStep && (
        <button type="button" className="no-print" onClick={() => onGoToStep(1)} style={{ marginTop: 10, padding: '8px 14px', borderRadius: 8, border: `1px solid ${BRAND.border}`, background: BRAND.bg, color: BRAND.textPri, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
          ← กลับไปกรอกขั้นที่ 1
        </button>
      )}
    </div>
  )
}

// 6 กล่อง: ราคาราชการ · ราคาตลาด+ที่มา · ราคาขายเร็ว · เงินรับคืนสุทธิ · วงเงินที่ขอเทียบเงินรับคืนสุทธิ · ความเชื่อมั่น
// ตัวเลขทุกตัวมาจาก collateralCard() ไม่คิดเองในหน้าจอ · แสดง % ทิศเดียวกับ LTV (วงเงิน ÷ ฐาน) เท่านั้น
function CollateralTiles({ card, calc, form, update }) {
  const { gov, market, scenario, recovery, coverage, confidence } = card
  const vColor = verdictColor(coverage.verdict)
  const parcels = Array.isArray(form.deeds) ? form.deeds.length : 1
  // ฟอร์มประเมินไม่มีช่องราคาราชการสิ่งปลูกสร้าง (กรอกได้ในแผงนายทุนตอนสรุปส่ง) → ทรัพย์ที่ไม่ใช่ที่ดินเปล่าต้องบอกว่าฐานค่าโอน/ภาษียังเป็นที่ดินอย่างเดียว
  const landOnlyBase = gov.building <= 0 && (form.propertyType !== 'ที่ดิน' || /สิ่งปลูกสร้าง/.test(form.propertySubtype || ''))
  const tiles = [
    { label: gov.label, value: `฿${fmt(gov.total)}`, sub: `${fmt(gov.perSqw)} บาท/ตร.ว.${parcels > 1 ? ` (ถัวเฉลี่ย ${parcels} แปลง)` : ''}${gov.building > 0 ? ` · สิ่งปลูกสร้าง ฿${fmt(gov.building)}` : ''}` },
    { label: 'ราคาตลาด', value: `฿${fmt(market.value)}`, sub: `${fmt(market.perSqw)} บาท/ตร.ว. · ที่มา: ${market.label}` },
    { label: 'ราคาขายเร็ว', value: `฿${fmt(scenario.value)}`, sub: `${scenario.ratePct}% ของราคาตลาด · ความเสี่ยง${calc.riskBand?.label || '—'}` },
    { label: 'เงินรับคืนสุทธิถ้าต้องขาย', value: `฿${fmt(recovery.netRecovery)}`, sub: `หักค่าโอน ภาษี ค่าขาย${recovery.seniorClaims > 0 ? ' และภาระเดิม' : ''} ≈ ฿${fmt(recovery.totalCosts)}${landOnlyBase ? ' · ฐานค่าโอน/ภาษี = ราคาราชการที่ดิน ยังไม่รวมสิ่งปลูกสร้าง (ใส่ได้ในสรุปส่งนายทุน)' : ''}`, hi: true },
    // ช่องกรอกวงเงินอยู่ในกล่องนี้ทั้งสองแบบ: ถ้าใส่เฉพาะตอนยังไม่มีวงเงิน พิมพ์ตัวแรกแล้วช่องจะหายและหลุดโฟกัส (ทีมตรวจ 4 ธ.ค. 2569)
    coverage.verdict === 'no-loan'
      ? { label: 'วงเงินที่ขอเทียบเงินรับคืนสุทธิ', value: '—', sub: 'ยังไม่ระบุวงเงินที่ลูกค้าขอ', color: BRAND.textSec, input: true }
      : {
        label: 'วงเงินที่ขอเทียบเงินรับคืนสุทธิ',
        value: coverage.loanPctOfNet != null ? `${coverage.loanPctOfNet}%` : 'ไม่เหลือเงินคืน',
        sub: `${coverage.label}${coverage.cushionBaht != null ? ` · ${coverage.cushionBaht >= 0 ? 'เหลือ' : 'ขาด'} ฿${fmt(Math.abs(coverage.cushionBaht))}` : ''}${coverage.overRecommended > 0 ? ` · เกินวงเงินแนะนำตาม LTV ฿${fmt(coverage.overRecommended)}` : ''}`,
        color: vColor,
        input: true,
      },
    { label: 'ความเชื่อมั่นของราคาตลาด', value: confidence.level, sub: confidence.reason, color: confidenceColor(confidence.level) },
  ]
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        {tiles.map(t => (
          <div key={t.label} style={{ padding: 14, borderRadius: 12, border: `1px solid ${t.color ? withAlpha(t.color, '66') : t.hi ? withAlpha(BRAND.teal, '66') : BRAND.border}`, background: t.hi ? withAlpha(BRAND.teal, '0f') : BRAND.bgCard, minWidth: 0 }}>
            <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 6 }}>{t.label}</div>
            <div style={{ fontSize: 17, fontWeight: 800, color: t.color || (t.hi ? BRAND.teal : BRAND.textPri), overflowWrap: 'anywhere' }}>{t.value}</div>
            {t.input && (
              <input className="no-print" type="number" min="0" step="10000" inputMode="numeric" value={form.requestedLoan} onChange={e => update('requestedLoan', e.target.value)} placeholder="กรอกวงเงินที่ขอ (บาท)" style={{ ...inputBase, marginTop: 8, fontSize: 12, padding: '6px 8px' }} />
            )}
            <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 4, lineHeight: 1.5 }}>{t.sub}</div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 8, lineHeight: 1.6 }}>
        {(card.caveats || []).map(c => <div key={c}>• {c}</div>)}
      </div>
    </div>
  )
}

// สมมติฐานค่าใช้จ่ายขาย (form.recovery · ค่าตั้งต้นจากตัวเลขนโยบายรุ่นที่ใช้อยู่ numbers.recovery) + รายการหัก + ถ้าขายได้ต่ำกว่าอีก 10–40%
// ช่องกรอกเป็น no-print: บนกระดาษเหลือบรรทัดสมมติฐานและตารางหักซึ่งเป็นข้อความล้วน
function RecoveryAssumptions({ form, update, card, numbers }) {
  const policyRecovery = numbers ? numbers.recovery : undefined
  const inputs = recoveryInputs(form, policyRecovery)
  const r = card.recovery
  const edited = recoveryEdited(form, policyRecovery)
  const defaults = recoveryDefaultsOf(policyRecovery)
  const set = (key, value) => update('recovery', { ...(form.recovery && typeof form.recovery === 'object' ? form.recovery : {}), [key]: value })
  const breakdown = [
    ['ค่าธรรมเนียมโอน', r.transferFee],
    [r.salesTaxKind === 'sbt' ? 'ภาษีธุรกิจเฉพาะ' : 'อากรแสตมป์', r.sbt + r.stamp],
    ['ภาษีเงินได้หัก ณ ที่จ่าย', r.wht],
    ['ค่านายหน้าขาย', r.brokerFee],
    r.otherCost > 0 && ['ค่าใช้จ่ายอื่น', r.otherCost],
    r.seniorClaims > 0 && ['ภาระที่ต้องชำระก่อนได้เงิน', r.seniorClaims],
  ].filter(Boolean)
  const rowStyle = { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '5px 0', borderBottom: `1px solid ${BRAND.border}`, fontSize: 12 }
  return (
    <details style={{ border: `1px solid ${BRAND.border}`, borderRadius: 12, background: BRAND.bgCard, padding: '12px 16px' }}>
      <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 700, color: BRAND.gold }}>
        สมมติฐานค่าใช้จ่ายขาย (แก้ได้)
        <span style={{ display: 'block', fontSize: 11, color: BRAND.textSec, fontWeight: 400, marginTop: 4, lineHeight: 1.5 }}>{r.assumptionLabel}</span>
      </summary>
      {/* ทั้งตารางช่องกรอกเป็น no-print: บนกระดาษช่องถูกซ่อนอยู่แล้ว เหลือแต่ป้ายกับคำอธิบายที่อ่านเป็นช่องว่าง ค่าที่ใช้อยู่ในบรรทัดสรุปด้านบนครบแล้ว */}
      <div className="no-print" style={{ marginTop: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        {RECOVERY_FIELDS.map(f => (
          <div key={f.key}>
            <Label>{f.label}{f.unit ? ` (${f.unit})` : ''}{f.base ? ` · ${f.base}` : ''}</Label>
            {f.type === 'select'
              ? <Sel className="no-print" value={inputs[f.key]} onChange={e => set(f.key, e.target.value)}>{f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</Sel>
              : <Inp className="no-print" type="number" inputMode="decimal" min={f.min ?? 0} max={f.max} step={f.unit === '%' ? '0.1' : f.unit === 'ปี' ? '1' : '1000'}
                  value={form.recovery && form.recovery[f.key] != null ? form.recovery[f.key] : ''} placeholder={`ค่าตั้งต้น ${defaults[f.key]}`}
                  disabled={f.key === 'holdingYears' && inputs.sellerType === 'company'} onChange={e => set(f.key, e.target.value)} />}
            {f.help && <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 4, lineHeight: 1.5 }}>{f.help}</div>}
          </div>
        ))}
      </div>
      {edited && (
        <button type="button" className="no-print" onClick={() => update('recovery', null)} style={{ marginTop: 10, padding: '6px 12px', borderRadius: 8, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 11, cursor: 'pointer' }}>
          คืนค่าตั้งต้นทั้งหมด
        </button>
      )}
      <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textSec, marginBottom: 4 }}>รายการหักจากราคาขายเร็ว ฿{fmt(r.scenarioValue)} (ฐานภาษี ฿{fmt(r.taxBase)})</div>
          {breakdown.map(([k, v]) => (
            <div key={k} style={rowStyle}><span style={{ color: BRAND.textSec }}>{k}</span><span style={{ color: BRAND.textPri }}>฿{fmt(v)}</span></div>
          ))}
          <div style={{ ...rowStyle, fontWeight: 700 }}><span style={{ color: BRAND.textPri }}>เงินรับคืนสุทธิ</span><span style={{ color: BRAND.teal }}>฿{fmt(r.netRecovery)}</span></div>
        </div>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textSec, marginBottom: 4 }}>ถ้าขายได้ต่ำกว่าราคาขายเร็วอีก</div>
          {r.stress.map(s => (
            <div key={s.discountPct} style={rowStyle}>
              <span style={{ color: BRAND.textSec }}>−{s.discountPct}% (฿{fmt(s.value)})</span>
              <span style={{ color: s.below ? 'var(--ax-c-ef4444)' : BRAND.textPri }}>฿{fmt(s.netRecovery)}{s.below ? ' · ต่ำกว่าวงเงิน' : ''}</span>
            </div>
          ))}
          {STRESS_DISCOUNTS.length > 0 && r.requestedLoan > 0 && <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 4 }}>เทียบกับวงเงินที่ขอ ฿{fmt(r.requestedLoan)}</div>}
        </div>
      </div>
    </details>
  )
}

// ── Step 4 ─────────────────────────────────────────────
// policy = ผลด่านนโยบาย (buildUnderwritingPolicy) · valuationPolicy = ตัวเลขนโยบายรุ่นที่ใช้คำนวณ (ชุด 2) · policyReady = โหลดรุ่นเสร็จแล้ว (ปุ่ม AI เปิด)
function Step4({ form, calc, update, policy, card, onGoToStep, underwritingMemo, underwritingLoading, underwritingError, onGenerateUnderwriting, onCopyUnderwriting, valuationPolicy = CODE_POLICY, policyReady = true }) {
  const reqLoan = parseFloat(form.requestedLoan) || 0
  const loanToGovLtv = calc.govPriceTotal > 0 ? (reqLoan / calc.govPriceTotal) * 100 : 0
  const reqLtv = calc.marketValue > 0 ? (reqLoan / calc.marketValue) * 100 : 0
  const reqLtvVsFsv = calc.fsv > 0 ? (reqLoan / calc.fsv) * 100 : 0
  // ข้อมูลไม่พอ (การ์ด 6 ตัวเลขบอก) = ส่วนรายละเอียดก็ต้องไม่โชว์ ฿0 / 0.00% ที่อ่านเป็นผลประเมินจริงได้
  const insufficient = card?.status === 'insufficient'
  const money = (v) => insufficient ? '—' : `฿${fmt(v)}`
  // วงเงินแนะนำที่ใช้เทียบ = ค่าจากด่านนโยบาย ซึ่งถูกจำกัดด้วยเงินรับคืนสุทธิแล้ว (แถว "วงเงินแนะนำ (LTV xx%)" ยังเป็นตัวเลขตาม LTV ล้วน)
  const effectiveRecommended = insufficient ? 0 : Math.min(calc.recommendedLoan, policy?.exposureBands?.recommended ?? calc.recommendedLoan)
  const recommendedCapped = !insufficient && effectiveRecommended < calc.recommendedLoan
  const isOverLimit = !insufficient && reqLoan > effectiveRecommended
  const reqColor = reqLoan === 0 || insufficient ? BRAND.textSec : isOverLimit ? 'var(--ax-c-ef4444)' : BRAND.success
  const formatLtv = (value, base) => base > 0 && !insufficient ? `${value.toFixed(2)}%` : '—'
  const formatCushion = (base) => {
    if (!reqLoan || !base || insufficient) return '—'
    const diff = base - reqLoan
    return `${diff >= 0 ? 'เหลือกันชน' : 'เกินฐานราคา'} ฿${fmt(Math.abs(diff))}`
  }
  const ltvCompareRows = [
    {
      label: 'เทียบราคาประเมินราชการ',
      base: calc.govPriceTotal,
      unit: calc.weightedGovPrice,
      ltv: loanToGovLtv,
      note: 'ฐานอ้างอิงราชการ',
    },
    {
      label: 'เทียบราคาซื้อขาย/ตลาดจริง',
      base: calc.marketValue,
      unit: calc.effectiveMarketPrice,
      ltv: reqLtv,
      note: form.compPrice ? 'ใช้ราคา Comp/ตลาดที่กรอก' : 'ใช้ราคาตลาดจากสูตรประเมิน',
    },
    {
      label: 'เทียบราคาบังคับขาย',
      base: calc.fsv,
      unit: calc.totalSqw > 0 ? calc.fsv / calc.totalSqw : 0,
      ltv: reqLtvVsFsv,
      note: `ฐานขายเร็ว ${Math.round(calc.fsvRate * 100)}% ของราคาตลาด`,
    },
  ]
  return (
    <div id="print-area" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 48, height: 48, background: BRAND.teal, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, fontWeight: 800, color: 'var(--ax-c-000)' }}>X</div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 15, color: BRAND.textPri }}>บริษัท แอสเสท เอ็กซ์ เอสเตท จำกัด</div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: 11, color: BRAND.textSec }}>
          <div>รายงานประเมินมูลค่าอสังหาริมทรัพย์</div>
          <div>วันที่ {dateTh(form.assessmentDate)} | ผู้ประเมิน: {form.assessorName || '—'}</div>
          {/* รุ่นตัวเลขนโยบายที่ใช้คำนวณ — เป็นข้อความ จึงติดไปในกระดาษด้วย */}
          <div>{policySourceText(valuationPolicy)}</div>
        </div>
      </div>

      <div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <span style={{ background: 'rgba(245,158,11,0.15)', border: '1px solid rgba(245,158,11,0.4)', borderRadius: 20, padding: '3px 12px', fontSize: 12, color: BRAND.gold }}>{form.assessmentType}</span>
          <span style={{ background: 'rgba(45,212,191,0.1)', border: '1px solid rgba(45,212,191,0.3)', borderRadius: 20, padding: '3px 12px', fontSize: 12, color: BRAND.teal }}>{form.propertySubtype}</span>
        </div>
        <div style={{ fontSize: 22, fontWeight: 800, color: BRAND.textPri }}>{form.projectName || form.propertySubtype}</div>
        <div style={{ fontSize: 13, color: BRAND.textSec }}>
          โฉนดเลขที่ {form.deeds.map(d => d.titleDeedNo).filter(Boolean).join(', ') || '—'} ({form.deeds.length} แปลง) | {form.subdistrict ? `ต.${form.subdistrict} ` : ''}{form.district ? `อ.${form.district} ` : ''}{form.province}
        </div>
      </div>

      <PropertyImageGallery images={form.propertyImages} />

      {/* เอกสารที่ทำธุรกรรมนี้ไม่ได้ตามกฎหมาย (deedTypes.js) — ตัวเลขด้านล่างใช้อ้างอิงมูลค่าเท่านั้น */}
      {(policy?.activeFlags || []).some(f => f.blocks) && (
        <div style={{ padding: '12px 16px', borderRadius: 10, border: '1px solid var(--ax-c-ef4444)', background: withAlpha('var(--ax-c-ef4444)', '14') }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ax-c-ef4444)' }}>⛔ {policy.activeFlags.filter(f => f.blocks).map(f => f.label).join(' · ')}</div>
          <div style={{ fontSize: 12, color: BRAND.textPri, marginTop: 4, lineHeight: 1.55 }}>{policy.activeFlags.find(f => f.blocks)?.condition} — วงเงินด้านล่างใช้อ้างอิงมูลค่าเท่านั้น จนกว่าจะเปลี่ยนเป็นเอกสารที่จดทะเบียนได้</div>
        </div>
      )}

      {/* การ์ด 6 ตัวเลข (ชุด 1): ตัวเลขเงินทั้งหมดมาจาก collateralCard() · ข้อมูลไม่พอ = ไม่แสดงเงินเลย */}
      {card && card.status === 'insufficient'
        ? <InsufficientNotice card={card} onGoToStep={onGoToStep} />
        : card && <CollateralTiles card={card} calc={calc} form={form} update={update} />}
      {card && card.status === 'ok' && <RecoveryAssumptions form={form} update={update} card={card} numbers={valuationPolicy.numbers} />}

      {/* ส่วนที่เหลือพับไว้บนจอ (กางเองตอนพิมพ์ใน handlePrint) */}
      <details style={{ border: `1px solid ${BRAND.border}`, borderRadius: 12, padding: '12px 16px' }}>
      <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 4 }}>
        รายละเอียดการประเมิน
        <span style={{ display: 'block', fontSize: 11, color: BRAND.textSec, fontWeight: 400, marginTop: 2 }}>ทำเล · ความเสี่ยง · ด่านนโยบายวงเงิน · เทียบวงเงินที่ขอกับสามฐานราคา · วิเคราะห์ด้วย AI</span>
      </summary>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, marginTop: 12 }}>
        <Card>
          <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>📋 รายละเอียดทรัพย์</div>
          {[
            ['ประเภทการประเมิน', form.assessmentType],
            ['ประเภทอสังหาริมทรัพย์', `${form.propertyType} — ${form.propertySubtype}`],
            ['เนื้อที่รวม', `${fmt(calc.totalSqw)} ตร.ว. (${form.deeds.length} แปลง)`],
            ['ราคาประเมินกรมธนารักษ์', insufficient ? '—' : `${fmt(calc.weightedGovPrice)} บาท/ตร.ว. (ถัวเฉลี่ย)`],
            ['ทำเล', form.roadType || '—'], ['ถนนหน้าที่ดิน', form.roadWidth || '—'],
            ['หน้ากว้าง', form.landFrontage || '—'], ['ผังเมือง', form.zoneColor || '—'],
            ['สภาพดิน', form.soilCondition || '—'],
          ].map(([k, v]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: `1px solid ${BRAND.border}`, fontSize: 12 }}>
              <span style={{ color: BRAND.textSec }}>{k}</span>
              <span style={{ color: BRAND.textPri, textAlign: 'right', maxWidth: '55%' }}>{v}</span>
            </div>
          ))}
        </Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Card>
            <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>⚠️ ความเสี่ยงและ SCORE</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <div style={{ fontSize: 28, fontWeight: 800, color: calc.riskBand?.color || BRAND.gold }}>Risk {calc.riskScore}</div>
              <div style={{ fontSize: 12, color: BRAND.textSec }}>/100</div>
            </div>
            <div style={{ marginTop: 4, display: 'inline-block', padding: '2px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700, background: `${withAlpha(calc.riskBand?.color || BRAND.gold, '20')}`, color: calc.riskBand?.color || BRAND.gold, border: `1px solid ${withAlpha(calc.riskBand?.color || BRAND.gold, '50')}` }}>ความเสี่ยง{calc.riskBand?.label}</div>
            <div style={{ marginTop: 6, fontSize: 11, color: BRAND.textSec }}>FSV Rate: {Math.round(calc.fsvRate * 100)}% | LTV Cap: {calc.riskBand?.ltvMax}%</div>
            {RISK_FACTORS.filter(rf => form.risks[rf.key]).length === 0 && (!form.floodLevel || form.floodLevel === 'ไม่มีประวัติน้ำท่วม') && !deedRiskText(form)
              ? <div style={{ marginTop: 6, fontSize: 12, color: BRAND.success }}>ไม่พบปัจจัยเสี่ยง</div>
              : <div style={{ marginTop: 6, fontSize: 11, color: 'var(--ax-c-fca5a5)' }}>{[form.floodLevel !== 'ไม่มีประวัติน้ำท่วม' ? form.floodLevel : null, deedRiskText(form) || null, ...RISK_FACTORS.filter(rf => form.risks[rf.key]).map(rf => rf.label)].filter(Boolean).join(', ')}</div>
            }
          </Card>
          <Card>
            <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>💰 สรุปวงเงิน</div>
            {[['มูลค่าตลาด', calc.marketValue], [`ราคาบังคับขาย (${Math.round(calc.fsvRate*100)}%)`, calc.fsv], [`วงเงินแนะนำ (LTV ${calc.cappedLtv}%)`, calc.recommendedLoan]].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: `1px solid ${BRAND.border}`, fontSize: 12 }}>
                <span style={{ color: BRAND.textSec }}>{k}</span>
                <span style={{ color: BRAND.textPri, fontWeight: 600 }}>{money(v)}</span>
              </div>
            ))}
            <div style={{ marginTop: 12, padding: 12, background: 'rgba(45,212,191,0.08)', border: '1px solid rgba(45,212,191,0.3)', borderRadius: 10, textAlign: 'center' }}>
              <div style={{ fontSize: 11, color: BRAND.textSec }}>วงเงินขายฝากที่แนะนำ</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: insufficient ? BRAND.textSec : BRAND.teal }}>{money(effectiveRecommended)}</div>
              {insufficient && <div style={{ fontSize: 10, color: BRAND.textSec, marginTop: 2 }}>ยังคิดไม่ได้ · ขาด {card.missing.join(' · ')}</div>}
              {recommendedCapped && <div style={{ fontSize: 10, color: 'var(--ax-c-f97316)', marginTop: 2 }}>จำกัดด้วยเงินรับคืนสุทธิถ้าต้องขาย (ตาม LTV อย่างเดียวได้ ฿{fmt(calc.recommendedLoan)})</div>}
            </div>
          </Card>

          <PolicyGatePanel policy={policy} compact />

          {/* วงเงินที่ลูกค้าเสนอขอ */}
          <Card style={{ borderColor: underwritingMemo ? 'rgba(45,212,191,0.35)' : BRAND.border }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: BRAND.gold }}>Hermes Underwriting Memo</div>
                <div style={{ fontSize: 10, color: BRAND.textSec, marginTop: 3 }}>วิเคราะห์ MV/QSV/FSV, LTV, ความเสี่ยง และเงื่อนไขอนุมัติ</div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={onGenerateUnderwriting}
                  disabled={underwritingLoading || !policyReady}
                  title={policyReady ? undefined : 'รอโหลดตัวเลขนโยบายให้เสร็จก่อน'}
                  style={{
                    padding: '9px 12px',
                    borderRadius: 8,
                    border: '1px solid rgba(45,212,191,0.45)',
                    background: underwritingLoading ? 'rgba(45,212,191,0.08)' : 'rgba(45,212,191,0.16)',
                    color: underwritingLoading ? BRAND.textSec : BRAND.teal,
                    fontSize: 11,
                    fontWeight: 800,
                    cursor: underwritingLoading ? 'not-allowed' : 'pointer',
                  }}
                >
                  {underwritingLoading ? 'กำลังประเมินด้วย AI...' : 'ประเมินด้วย AI'}
                </button>
              </div>
            </div>
            {underwritingError && (
              <div style={{ padding: 10, borderRadius: 8, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', color: 'var(--ax-c-fca5a5)', fontSize: 11, marginBottom: 10 }}>
                {underwritingError}
              </div>
            )}
            {underwritingMemo ? (
              <>
                <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.65, maxHeight: 520, overflow: 'auto', padding: 12, borderRadius: 8, background: 'var(--ax-c-050b18)', border: `1px solid ${BRAND.border}`, color: BRAND.textPri, fontSize: 12 }}>
                  {underwritingMemo}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                  <button
                    type="button"
                    onClick={onCopyUnderwriting}
                    disabled={underwritingLoading}
                    style={{
                      padding: '9px 12px',
                      borderRadius: 8,
                      border: `1px solid ${underwritingLoading ? BRAND.border : 'rgba(245,158,11,0.45)'}`,
                      background: underwritingLoading ? 'rgba(148,163,184,0.06)' : 'rgba(245,158,11,0.12)',
                      color: underwritingLoading ? BRAND.textMut : BRAND.gold,
                      fontSize: 11,
                      fontWeight: 800,
                      cursor: underwritingLoading ? 'not-allowed' : 'pointer',
                    }}
                  >
                    คัดลอก Memo
                  </button>
                </div>
              </>
            ) : (
              <div style={{ padding: 12, borderRadius: 8, background: 'var(--ax-c-050b18)', border: `1px solid ${BRAND.border}`, color: BRAND.textSec, fontSize: 11 }}>
                กดปุ่มเพื่อให้ Hermes วิเคราะห์หลักประกันจากข้อมูลประเมินปัจจุบันและ nearby price points
              </div>
            )}
          </Card>

          <Card style={{ borderColor: reqLoan > 0 ? `${withAlpha(reqColor, '50')}` : BRAND.border }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.gold, marginBottom: 12 }}>🙋 วงเงินที่ลูกค้าเสนอขอ</div>
            <Label>ระบุวงเงินที่ลูกค้าต้องการ (บาท)</Label>
            <input
              type="number" min="0" step="10000"
              value={form.requestedLoan}
              onChange={e => update('requestedLoan', e.target.value)}
              placeholder="เช่น 1500000"
              style={{ ...inputBase, marginBottom: 14, fontSize: 15, fontWeight: 600 }}
            />

            {reqLoan > 0 && (
              <>
                <div style={{ marginBottom: 12, padding: 12, borderRadius: 10, background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.28)' }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: BRAND.gold, marginBottom: 8 }}>สรุปเทียบวงเงินขายฝากกับฐานราคา</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 0.95fr 0.7fr 1fr', gap: 8, paddingBottom: 6, borderBottom: `1px solid ${BRAND.border}`, fontSize: 10, color: BRAND.textSec }}>
                    <div>ฐานราคา</div>
                    <div style={{ textAlign: 'right' }}>มูลค่ารวม</div>
                    <div style={{ textAlign: 'right' }}>LTV</div>
                    <div style={{ textAlign: 'right' }}>ส่วนต่าง</div>
                  </div>
                  {ltvCompareRows.map((row) => (
                    <div key={row.label} style={{ display: 'grid', gridTemplateColumns: '1.25fr 0.95fr 0.7fr 1fr', gap: 8, padding: '8px 0', borderBottom: `1px solid ${BRAND.border}`, alignItems: 'center' }}>
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textPri }}>{row.label}</div>
                        <div style={{ fontSize: 9, color: BRAND.textMut }}>{row.unit && !insufficient ? `${fmt(row.unit)} บาท/ตร.ว. · ${row.note}` : row.note}</div>
                      </div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: BRAND.textPri, textAlign: 'right' }}>{money(row.base)}</div>
                      <div style={{ fontSize: 12, fontWeight: 800, color: row.ltv > 75 ? 'var(--ax-c-ef4444)' : row.ltv > 60 ? 'var(--ax-c-f59e0b)' : BRAND.success, textAlign: 'right' }}>{formatLtv(row.ltv, row.base)}</div>
                      <div style={{ fontSize: 10, color: row.base >= reqLoan ? BRAND.success : 'var(--ax-c-ef4444)', textAlign: 'right' }}>{formatCushion(row.base)}</div>
                    </div>
                  ))}
                  <div style={{ marginTop: 8, fontSize: 10, color: BRAND.textSec }}>
                    วงเงินขายฝากที่นำมาเทียบ: ฿{fmt(reqLoan)} · วงเงินแนะนำจากระบบ: {money(effectiveRecommended)}{recommendedCapped ? ' (จำกัดด้วยเงินรับคืนสุทธิ)' : ''}
                  </div>
                </div>
                {/* ตารางเปรียบเทียบ */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
                  {[
                    { label: 'LTV ต่อราคาตลาด', value: formatLtv(reqLtv, calc.marketValue), sub: `฿${fmt(reqLoan)} ÷ ${money(calc.marketValue)}` },
                    { label: `LTV ต่อราคาบังคับขาย (${Math.round(calc.fsvRate*100)}%)`, value: formatLtv(reqLtvVsFsv, calc.fsv), sub: `฿${fmt(reqLoan)} ÷ ${money(calc.fsv)}` },
                  ].map(item => (
                    <div key={item.label} style={{ padding: 12, borderRadius: 10, background: BRAND.bg, border: `1px solid ${BRAND.border}`, textAlign: 'center' }}>
                      <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 4 }}>{item.label}</div>
                      <div style={{ fontSize: 20, fontWeight: 800, color: reqColor }}>{item.value}</div>
                      <div style={{ fontSize: 10, color: BRAND.textMut, marginTop: 3 }}>{item.sub}</div>
                    </div>
                  ))}
                </div>

                {/* ผลเทียบวงเงินแนะนำ (ข้อมูลไม่พอ = บอกตรง ๆ ไม่โชว์ "เกินวงเงิน ฿0") */}
                {insufficient ? (
                  <div style={{ padding: '10px 14px', borderRadius: 10, background: withAlpha('var(--ax-c-f59e0b)', '14'), border: `1px solid ${withAlpha('var(--ax-c-f59e0b)', '59')}`, fontSize: 12, color: BRAND.textPri }}>
                    ยังเทียบกับวงเงินแนะนำไม่ได้ · ขาด {card.missing.join(' · ')}
                  </div>
                ) : (
                <div style={{ padding: '10px 14px', borderRadius: 10, background: isOverLimit ? 'rgba(239,68,68,0.08)' : 'rgba(16,185,129,0.08)', border: `1px solid ${isOverLimit ? 'rgba(239,68,68,0.35)' : 'rgba(16,185,129,0.35)'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <div>
                    <div style={{ fontSize: 11, color: BRAND.textSec }}>เทียบกับวงเงินแนะนำ (฿{fmt(effectiveRecommended)}{recommendedCapped ? ' จำกัดด้วยเงินรับคืนสุทธิ' : ''})</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: reqColor, marginTop: 2 }}>
                      {isOverLimit
                        ? `⚠️ เกินวงเงิน ฿${fmt(reqLoan - effectiveRecommended)}`
                        : `✅ อยู่ในวงเงิน เหลือ ฿${fmt(effectiveRecommended - reqLoan)}`}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 10, color: BRAND.textSec }}>ส่วนต่าง LTV</div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: reqColor }}>
                      {isOverLimit ? '+' : '-'}{Math.abs(reqLtv - form.ltvRate).toFixed(2)}%
                    </div>
                  </div>
                </div>
                )}
              </>
            )}
          </Card>
        </div>
      </div>
      </details>
      {form.lat && form.lng && (
        <MiniMap lat={form.lat} lng={form.lng} label={form.projectName || form.province}
          boundaries={(form.deeds.some(d => d.parcelBoundary?.points?.length >= 3) ? form.deeds.map(d => d.parcelBoundary?.points) : [form.parcelBoundary?.points]).filter(p => Array.isArray(p) && p.length >= 3)} />
      )}
      <div style={{ fontSize: 11, color: BRAND.textMut, textAlign: 'center', marginTop: 8 }}>
        บริษัท แอสเสท เอ็กซ์ เอสเตท จำกัด — Generated: {new Date().toLocaleString('th-TH')}
      </div>
    </div>
  )
}

// ── Mini Map (Step 4) ───────────────────────────────────
function MiniMap({ lat, lng, label, boundaries = [] }) {
  const mapRef = useRef(null)
  const mapInstanceRef = useRef(null)

  useEffect(() => {
    if (mapInstanceRef.current || !mapRef.current) return
    fixLeafletIcons()

    const map = L.map(mapRef.current, { zoomControl: false, dragging: false, scrollWheelZoom: false })
      .setView([lat, lng], 15)
    const shapes = boundaries.filter(points => Array.isArray(points) && points.length >= 3)
    if (shapes.length) {
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles © Esri', maxNativeZoom: 18, maxZoom: 21 }).addTo(map)
      shapes.forEach(points => L.polygon(points, { color: 'var(--ax-c-ef4444)', weight: 3, fillColor: 'var(--ax-c-ef4444)', fillOpacity: 0.12 }).addTo(map))
      map.fitBounds(L.latLngBounds(shapes.flat()), { padding: [36, 36], maxZoom: 19 })
    } else {
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map)
      const marker = L.marker([lat, lng]).addTo(map)
      marker.bindPopup(`📍 ${label || 'ทรัพย์สิน'}`).openPopup()
    }
    mapInstanceRef.current = map

    return () => { map.remove(); mapInstanceRef.current = null }
  }, [])

  return (
    <Card style={{ borderColor: 'rgba(45,212,191,0.3)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.teal }}>🗺️ ตำแหน่งทรัพย์สิน</div>
        <a
          href={`https://www.google.com/maps?q=${lat},${lng}`}
          target="_blank" rel="noopener noreferrer"
          style={{ fontSize: 11, color: BRAND.gold, textDecoration: 'none' }}
        >
          เปิด Google Maps ↗
        </a>
      </div>
      <div ref={mapRef} style={{ width: '100%', height: boundaries.length ? 320 : 200, borderRadius: 10, border: `1px solid ${BRAND.border}` }} />
      <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 6 }}>
        พิกัด: {Number(lat).toFixed(5)}, {Number(lng).toFixed(5)}{boundaries.length > 0 && ' · เส้นแดง = แนวเขตที่วาดเองจากภาพถ่ายดาวเทียม เป็นค่าประมาณ ไม่ใช่แนวเขตทางการ'}
      </div>
    </Card>
  )
}

// ── fix icons helper ────────────────────────────────────
function fixLeafletIcons() {
  delete L.Icon.Default.prototype._getIconUrl
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
    iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
    shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  })
}

// ── Main ───────────────────────────────────────────────
// editId = เลขรายการประเมินที่เปิดมาจากหน้านายทุน (ปุ่ม "ประเมินละเอียด") → โหลดรายการนั้นเข้าฟอร์ม และบันทึกกลับรายการเดิม
export default function ValuationPage({ onBack, appsScriptUrl, customers = [], editId = null, onEditDone }) {
  const initialDraft = useMemo(() => loadValuationDraft(), [])
  const [view, setView] = useState('form')
  const [step, setStep] = useState(initialDraft.step)
  const [form, setForm] = useState(initialDraft.form)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [comps, setComps] = useState([])
  const [nearbyPricePoints, setNearbyPricePoints] = useState([])
  const [nearbyLoading, setNearbyLoading] = useState(false)
  const [underwritingMemo, setUnderwritingMemo] = useState('')
  const [underwritingLoading, setUnderwritingLoading] = useState(false)
  const [underwritingError, setUnderwritingError] = useState('')
  const [valuationSeq, setValuationSeq] = useState(1)
  // รายการเดิมที่กำลังประเมินต่อ: { id, label, rebuilt } · null = ประเมินรายการใหม่
  const [editing, setEditing] = useState(initialDraft.editing)
  const [editLoading, setEditLoading] = useState(false)
  // resumed = เปิดมาเจองานที่ทำค้างไว้ของรายการเดียวกัน (ดราฟต์ในเครื่อง) · reloadTick > 0 = เจ้าของสั่งทิ้งดราฟต์ โหลดจากที่บันทึกไว้
  const [resumed, setResumed] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  // ชุด 2: ตัวเลขนโยบายแบบมีรุ่น — ต้องรู้รุ่นก่อนบันทึก · 'loading' = ยังไม่รู้ (ปุ่มบันทึก/AI ปิด) · 'blocked' = โหลดไม่ได้และไม่มีสำรองในเครื่อง
  // ห้ามเปลี่ยนเป็นใช้ค่าในโค้ดเงียบ ๆ เมื่อโหลดล้ม: รายการที่บันทึกจะจดรุ่นผิด (resolvePolicyLoad แยกสาเหตุให้แล้ว)
  const [policy, setPolicy] = useState(CODE_POLICY)
  const [policyStatus, setPolicyStatus] = useState('loading')
  const [policyHistory, setPolicyHistory] = useState([])
  const [policyTick, setPolicyTick] = useState(0)
  useEffect(() => {
    let cancelled = false
    setPolicyStatus('loading')
    fetchValuationPolicy()
      .then(({ policy: loaded, history }) => {
        if (cancelled) return
        setPolicy(loaded)
        setPolicyHistory(history)
        setPolicyStatus(policyAlert(loaded) === 'danger' ? 'blocked' : 'ready')
      })
      .catch(() => { if (!cancelled) setPolicyStatus('blocked') })
    return () => { cancelled = true }
  }, [policyTick])
  const retryPolicy = () => setPolicyTick(t => t + 1)
  const policyReady = policyStatus === 'ready'
  const policyLevel = policyStatus === 'blocked' ? 'danger' : policyAlert(policy)
  const handlePublishedPolicy = (next) => {
    setPolicy(next)
    setPolicyStatus('ready')
    setPolicyHistory(h => [{ version: next.version, note: next.note, editedBy: next.editedBy, createdAt: next.createdAt }, ...h.filter(x => x.version !== next.version)].slice(0, 20))
  }
  // ชุด 2: ซ่อน/เรียกคืนรายการที่กำลังประเมินต่ออยู่จากหน้าประวัติ → ฟอร์มรู้ทันที (ปุ่มบันทึกถูกกันจนเรียกคืน · ด่านจริงอยู่ใน handleSave ซึ่งถามฐานข้อมูลอีกครั้ง)
  const handleHiddenChange = (id, hidden) => setEditing(e => (e && String(e.id) === String(id) ? { ...e, hidden } : e))

  useEffect(() => {
    if (!editId) return
    // กด "ประเมินละเอียด" ซ้ำกับรายการที่ทำค้างไว้: ทำต่อจากดราฟต์ ไม่โหลดข้อมูลเดิมมาทับ (ไม่งั้นที่กรอกไว้หายทั้งหมด)
    if (reloadTick === 0 && initialDraft.editing && String(initialDraft.editing.id) === String(editId)) {
      setResumed(true)
      setView('form')
      // ชุด 2: ร่างค้างของรายการที่ถูกซ่อนไปแล้ว — เปิดต่อได้ (ไม่ทิ้งที่กรอก) แต่บอกและกันบันทึกจนเรียกคืน
      let cancelledResume = false
      apiGetValuations({ includeDeleted: true })
        .then(all => {
          if (cancelledResume) return
          const row = all.find(r => String(r._rowIndex) === String(editId))
          if (row && isHiddenRow(row)) { setEditing(e => (e ? { ...e, hidden: true } : e)); showToast('รายการนี้ถูกซ่อนไว้ — เรียกคืนจากประวัติก่อนบันทึก (ร่างที่ค้างยังอยู่)') }
        })
        .catch(() => {})
      return () => { cancelledResume = true }
    }
    let cancelled = false
    setEditLoading(true)
    apiGetValuations()
      .then(async rows => {
        if (cancelled) return
        const row = rows.find(r => String(r._rowIndex) === String(editId))
        if (!row) {
          // รายการที่ถูกซ่อน (ชุด 2) ไม่อยู่ในรายการปกติ — บอกให้เรียกคืนก่อน ไม่เปิดฟอร์มทับ
          const all = await apiGetValuations({ includeDeleted: true }).catch(() => [])
          if (cancelled) return
          const hiddenRow = all.find(r => String(r._rowIndex) === String(editId) && isHiddenRow(r))
          showToast(hiddenRow ? 'รายการนี้ถูกซ่อนไว้ — เรียกคืนจากประวัติก่อนแก้' : 'ไม่พบรายการประเมินที่เลือก')
          return
        }
        const loaded = rowToForm(row, createInitialForm())
        setForm(loaded.form)
        setStep(1)
        setView('form')
        setSaved(false)
        setUnderwritingMemo(row.underwritingMemo || '')
        setUnderwritingError('')
        setResumed(false)
        // จำรุ่นตัวเลขนโยบายที่รายการนี้เคยบันทึกไว้ (ไม่มี = บันทึกก่อนชุด 2) เพื่อเตือนเมื่อรุ่นปัจจุบันต่างออกไป
        setEditing({ id: row._rowIndex, label: row.leadSource ? leadTicketNo(row._rowIndex) : (row['รหัส/ชื่อทรัพย์'] || `รายการ ${row._rowIndex}`), rebuilt: loaded.rebuilt, policy: loaded.policy ? { version: loaded.policy.version, source: loaded.policy.source } : null })
      })
      .catch(e => showToast('เปิดรายการประเมินไม่สำเร็จ: ' + e.message))
      .finally(() => { if (!cancelled) setEditLoading(false) })
    return () => { cancelled = true }
  }, [editId, reloadTick])
  const compsLoadedRef = useRef(false)
  const seqLoadedRef = useRef(false)

  // ประเมินรายการเดิม: แก้ฟอร์มหลังบันทึกแล้วต้องบันทึกซ้ำได้ (รายการใหม่คงพฤติกรรมเดิม กันบันทึกซ้ำเป็นสองรายการ)
  useEffect(() => { if (editing) setSaved(false) }, [form, editing])

  const update = (key, val) => setForm(prev => ({ ...prev, [key]: val }))
  const updateDeed = (idx, key, val) => setForm(prev => ({ ...prev, deeds: prev.deeds.map((d, i) => i === idx ? { ...d, [key]: val } : d) }))
  const addDeed = () => setForm(prev => ({ ...prev, deeds: [...prev.deeds, EMPTY_DEED()] }))
  const removeDeed = (idx) => setForm(prev => ({ ...prev, deeds: prev.deeds.filter((_, i) => i !== idx) }))

  useEffect(() => {
    localStorage.setItem(VALUATION_DRAFT_KEY, JSON.stringify({
      form,
      step,
      editing: editing ? { id: editing.id, label: editing.label, policy: editing.policy || null } : null,
      updatedAt: new Date().toISOString(),
    }))
  }, [form, step, editing])

  // โหลด sequence number จากจำนวนประเมินทั้งหมด
  useEffect(() => {
    if (seqLoadedRef.current) return
    seqLoadedRef.current = true
    apiGetValuations()
      .then(rows => {
        const curYear = String(new Date().getFullYear()).slice(-2)
        const thisYearCount = rows.filter(r => {
          const code = r['รหัส/ชื่อทรัพย์'] || r['projectName'] || ''
          return code.endsWith(`-${curYear}`)
        }).length
        setValuationSeq(thisYearCount + 1)
      })
      .catch(() => {})
  }, [])

  // Auto-generate รหัสทรัพย์ เมื่อเปลี่ยนประเภท/จังหวัด/ประเภทย่อย
  useEffect(() => {
    const code = generateAssetCode(form.assessmentType, form.province, form.propertySubtype, valuationSeq)
    setForm(prev => ({ ...prev, assetCode: code }))
  }, [form.assessmentType, form.province, form.propertySubtype, valuationSeq])

  useEffect(() => {
    if (step !== 2 || compsLoadedRef.current) return
    compsLoadedRef.current = true
    apiGetValuations()
      .then(data => setComps(data))
      .catch(() => {})
  }, [step])

  useEffect(() => {
    if (step !== 2 || !form.lat || !form.lng) {
      setNearbyPricePoints([])
      return
    }
    let cancelled = false
    setNearbyLoading(true)
    apiGetNearbyAreaPricePoints({
      lat: form.lat,
      lng: form.lng,
      province: form.province,
      propertyType: form.propertyType,
      propertySubtype: form.propertySubtype,
      radiusM: 5000,
      limit: 8,
    })
      .then(points => { if (!cancelled) setNearbyPricePoints(points) })
      .catch(() => { if (!cancelled) setNearbyPricePoints([]) })
      .finally(() => { if (!cancelled) setNearbyLoading(false) })
    return () => { cancelled = true }
  }, [step, form.lat, form.lng, form.province, form.propertyType, form.propertySubtype])

  // ตัวคำนวณทั้งสามใช้ตัวเลขนโยบายรุ่นเดียวกัน (policy.numbers) · ยังโหลดไม่เสร็จ = ค่าในโค้ดชั่วคราว แต่ปุ่มบันทึกปิดอยู่
  const calc = useMemo(() => computeValuation(form, policy.numbers), [form, policy])
  // การ์ดหลักประกัน 6 ตัวเลข (ชุด 1) ป้อนให้ด่านนโยบายด้วย: สถานะ "ข้อมูลไม่พอ" และธงเงินรับคืนสุทธิต่ำกว่าวงเงิน
  const collateral = useMemo(() => collateralCard(form, calc, { numbers: policy.numbers }), [form, calc, policy])
  const underwritingPolicy = useMemo(
    () => buildUnderwritingPolicy(form, calc, nearbyPricePoints, { card: collateral, numbers: policy.numbers }),
    [form, calc, nearbyPricePoints, collateral, policy]
  )

  const handleGenerateUnderwriting = async () => {
    if (underwritingLoading) return
    // ข้อมูลไม่พอ = ตัวเลขเงินเป็น 0 ทั้งชุด ส่งให้ AI เขียนบันทึกไม่ได้ (จะเขียนรอบ ฿0 เหมือนเป็นผลจริง)
    if (collateral.status === 'insufficient') { setUnderwritingError(`ยังวิเคราะห์ไม่ได้ ข้อมูลไม่พอ: ${collateral.missing.join(' · ')}`); return }
    setUnderwritingLoading(true)
    setUnderwritingError('')
    setUnderwritingMemo('')
    try {
      const res = await fetch('/api/underwrite-valuation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valuation: { ...form, ...calc },
          underwritingPolicy,
          nearbyPricePoints,
          missingFields: underwritingPolicy.missingFields,
          instructions: 'จัดทำ preliminary internal underwriting memo สำหรับทีม AssetX',
        }),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || 'สร้าง Underwriting Memo ไม่สำเร็จ')
      }

      const reader = res.body?.getReader()
      if (!reader) throw new Error('ไม่สามารถอ่านผลลัพธ์จาก Hermes ได้')

      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { value, done } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const data = line.slice(6).trim()
          if (!data || data === '[DONE]') continue
          try {
            const parsed = JSON.parse(data)
            if (parsed.text) setUnderwritingMemo(prev => prev + parsed.text)
          } catch {
            setUnderwritingMemo(prev => prev + data)
          }
        }
      }
    } catch (e) {
      setUnderwritingError(e.message)
      showToast('สร้าง Underwriting Memo ไม่สำเร็จ: ' + e.message)
    } finally {
      setUnderwritingLoading(false)
    }
  }

  const handleCopyUnderwriting = async () => {
    const text = underwritingMemo.trim()
    if (!text) {
      showToast('ยังไม่มี Underwriting Memo ให้คัดลอก')
      return
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const textarea = document.createElement('textarea')
        textarea.value = text
        textarea.setAttribute('readonly', '')
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        document.execCommand('copy')
        document.body.removeChild(textarea)
      }
      showToast('คัดลอก Underwriting Memo แล้ว', 'success')
    } catch (e) {
      showToast('คัดลอก Memo ไม่สำเร็จ: ' + e.message)
    }
  }

  const handleSave = async () => {
    // ชุด 2: ต้องรู้รุ่นตัวเลขนโยบายก่อนบันทึก — ไม่งั้นรายการจะจดรุ่นผิด (ปุ่มปิดอยู่แล้ว ด่านนี้กันทางลัด)
    if (!policyReady) {
      showToast(policyStatus === 'loading'
        ? 'กำลังโหลดตัวเลขนโยบาย รอสักครู่แล้วกดบันทึกอีกครั้ง'
        : `ยังบันทึกไม่ได้: โหลดตัวเลขนโยบายไม่ได้ (${POLICY_REASON_TEXT[policy.reason] || 'ไม่ทราบสาเหตุ'}) — กด "ลองโหลดใหม่" ที่แถบเตือนด้านบน`, 'error')
      return
    }
    // กติกาธุรกิจ: มูลค่าประเมินต้องบันทึกวันที่ประเมินทุกครั้ง — ช่องตั้งต้นเป็นวันนี้อยู่แล้ว ว่าง/อ่านไม่ได้ = พิมพ์ผิดในขั้นที่ 1
    if (!parseIsoDate(form.assessmentDate)) {
      showToast('วันที่ประเมินยังว่างหรืออ่านไม่ได้ กลับไปแก้ที่ขั้นที่ 1 (พิมพ์ วว/ดด/ปปปป เป็นปี พ.ศ.)', 'error')
      return
    }
    // ข้อมูลตั้งต้นไม่พอ = ตัวเลขเงินทุกช่องเป็น 0 — ห้ามเขียนทับคอลัมน์ของรายการ/lead เดิมด้วย 0 (ร่างยังอยู่ในเครื่อง)
    if (collateral.status === 'insufficient') {
      showToast(`ยังบันทึกไม่ได้ ข้อมูลไม่พอ: ${collateral.missing.join(' · ')}`)
      return
    }
    setSaving(true)
    try {
      // ชุด 2: รายการเดิมที่ถูกซ่อนไว้ระหว่างทาง (จากหน้าประวัติในแท็บนี้หรือเครื่องอื่น) ห้ามเขียนทับ — ถามฐานข้อมูลก่อนทุกครั้ง ไม่เชื่อสถานะบนจออย่างเดียว
      if (editing) {
        const target = (await apiGetValuations({ includeDeleted: true })).find(r => String(r._rowIndex) === String(editing.id)) || null
        if (!target) { showToast('ไม่พบรายการเดิมในระบบ — ยังไม่บันทึก (ที่กรอกยังอยู่)', 'error'); return }
        if (isHiddenRow(target)) { setEditing(e => (e ? { ...e, hidden: true } : e)); showToast('รายการนี้ถูกซ่อนไว้ — เรียกคืนจากประวัติก่อนบันทึก (ที่กรอกยังอยู่)', 'error'); return }
        if (editing.hidden) setEditing(e => (e ? { ...e, hidden: false } : e))
      }
      const primaryDeed = form.deeds[0] || {}
      const result = await apiSaveValuation({
        ...form,
        ...calc,
        savedAt: new Date().toISOString(),
        projectName: form.assetCode || form.projectName,
        // ส่งข้อมูลโฉนดแรกใน top-level fields (backward compat)
        titleDeedNo: primaryDeed.titleDeedNo || '',
        mapSheet: primaryDeed.mapSheet || '',
        surveyPage: primaryDeed.surveyPage || '',
        landNo: primaryDeed.landNo || '',
        areaRai: primaryDeed.areaRai || 0,
        areaNgan: primaryDeed.areaNgan || 0,
        areaSqw: primaryDeed.areaSqw || 0,
        govPrice: calc.weightedGovPrice,
        // ข้อจำกัดเอกสารสิทธิ์ (เช่น "น.ส.3: ขายฝากได้แบบมีเงื่อนไข") ต่อท้ายคอลัมน์ปัจจัยเสี่ยง — ประเภทรายแปลงอยู่ใน deeds[].docType
        deedRiskText: deedRiskText(form),
        // ฟอร์มทั้งชุด + ผลวิเคราะห์ AI เก็บไว้กับรายการ (เปิดมาประเมินต่อได้ครบ)
        // + รุ่นและตัวเลขนโยบายที่ใช้คำนวณครั้งนี้ (snapshot.policy) — หน้าประวัติและสรุปส่งนายทุนคิดด้วยชุดนี้ ไม่ตามรุ่นที่เปลี่ยนภายหลัง
        formSnapshot: formSnapshotOf(form, { assessed: true, policy, at: new Date().toISOString() }),
        underwritingMemo: underwritingMemo.trim(),
      }, editing ? { updateId: editing.id } : {})
      setSaved(true)
      if (result?.dropped?.length) showToast('บันทึกผลประเมินแล้ว แต่ยังเก็บฟอร์มทั้งชุดและผลวิเคราะห์ AI ไม่ได้: ต้องรันไฟล์ supabase_valuation_workflow.sql ใน Supabase ก่อน')
      else if (editing) showToast(`บันทึกกลับรายการ ${editing.label} แล้ว`, 'success')
    } catch (e) {
      showToast('เกิดข้อผิดพลาด: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  const handlePrint = () => {
    const printArea = document.getElementById('print-area')
    if (!printArea) return
    // ส่วนที่พับเก็บบนจอ (details) ต้องกางครบในกระดาษ — กางบนสำเนา ไม่แตะหน้าจอจริง
    const printCopy = printArea.cloneNode(true)
    printCopy.querySelectorAll('details').forEach((d) => d.setAttribute('open', ''))
    printCopy.querySelectorAll('.no-print').forEach((el) => el.remove())
    const now = new Date()
    const timeStr = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
    const dateStr = now.toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })
    const win = window.open('', '_blank')
    win.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title></title>
        <style>
          @page { size: A4 portrait; margin: 0; }
          * { box-sizing: border-box; font-family: 'Sarabun', 'Segoe UI', sans-serif; }
          body { margin: 6mm; padding: 0; background: white; color: black; }
          #pdf-header {
            display: flex; justify-content: space-between; align-items: center;
            padding: 6px 10px; background: #1a3a5c; color: white;
            border-radius: 8px; margin-bottom: 8px; font-size: 11px;
          }
          #pdf-header .left { font-weight: 700; font-size: 13px; }
          #pdf-header .right { text-align: right; line-height: 1.6; }
          #wrap { zoom: 0.62; display: flex; flex-direction: column; gap: 8px; }
          #wrap > div:first-child { display: none !important; }
          #wrap * { color: black !important; background: white !important; border-color: #ccc !important; box-shadow: none !important; }
          #wrap input, #wrap select, #wrap button, .no-print { display: none !important; }
          #wrap details > summary { list-style: none; }
          .card, [class*="card"] { border: 1px solid #ccc !important; padding: 8px !important; border-radius: 8px; }
          img { max-width: 100%; }
        </style>
      </head>
      <body>
        <div id="pdf-header">
          <div class="left">บริษัท แอสเสท เอ็กซ์ เอสเตท จำกัด<br><span style="font-size:10px;font-weight:400;">รายงานประเมินมูลค่าอสังหาริมทรัพย์</span></div>
          <div class="right">
            <span>📅 ${dateStr} &nbsp; 🕐 ${timeStr}</span><br>
            <span>ผู้ประเมิน: ${form.assessorName || '—'} &nbsp;|&nbsp; วันที่ประเมิน: ${dateTh(form.assessmentDate)}</span><br>
            <span>${policySourceText(policy)}</span>
          </div>
        </div>
        <div id="wrap">${printCopy.innerHTML}</div>
        <script>window.onload = () => { window.print(); window.close(); }<\/script>
      </body>
      </html>
    `)
    win.document.close()
  }

  const handleReset = () => {
    localStorage.removeItem(VALUATION_DRAFT_KEY)
    setForm(createInitialForm())
    setStep(1)
    setView('form')
    setSaved(false)
    setUnderwritingMemo('')
    setUnderwritingError('')
    setEditing(null)
    onEditDone?.()
  }

  const btn = (primary, ghost) => ({
    padding: '12px 20px', borderRadius: 10, border: ghost ? `1px solid ${BRAND.border}` : 'none',
    fontWeight: 700, fontSize: 13, cursor: 'pointer',
    background: primary ? BRAND.gold : ghost ? 'transparent' : BRAND.border,
    color: primary ? 'var(--ax-c-000)' : ghost ? BRAND.textSec : BRAND.textSec,
  })

  return (
    <>
      {/* Print Styles */}
      <style>{`
        .measurement-point-label {
          width: 14px;
          height: 14px;
          padding: 0;
          border: 0;
          border-radius: 50%;
          background: transparent;
          box-shadow: none;
          color: #fff;
          font-size: 9px;
          font-weight: 800;
          line-height: 14px;
          text-align: center;
        }
        .measurement-point-label::before { display: none; }
      `}</style>

      <div style={{ maxWidth: 1040, margin: '0 auto', padding: '20px 16px' }}>
        {/* Top Nav */}
        {/* ปุ่มมี 3 ปุ่มแล้ว (ชุด 2 เพิ่ม ตัวเลขนโยบาย) จอ 390px ต้องให้ขึ้นบรรทัดใหม่ได้ ไม่งั้นล้นแนวนอน */}
        <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
          <button onClick={handleReset} style={{ ...btn(view === 'form'), background: view === 'form' ? BRAND.gold : BRAND.border, color: view === 'form' ? 'var(--ax-c-000)' : BRAND.textSec }}>
            📋 ประเมินใหม่
          </button>
          <button onClick={() => setView('history')} style={{ ...btn(false), background: view === 'history' ? withAlpha(BRAND.teal, '26') : BRAND.border, color: view === 'history' ? BRAND.teal : BRAND.textSec, border: view === 'history' ? `1px solid ${BRAND.teal}` : 'none' }}>
            📂 ประวัติการประเมิน
          </button>
          <button onClick={() => setView('policy')} style={{ ...btn(false), background: view === 'policy' ? withAlpha(BRAND.teal, '26') : BRAND.border, color: view === 'policy' ? BRAND.teal : BRAND.textSec, border: view === 'policy' ? `1px solid ${BRAND.teal}` : 'none' }}>
            ⚙️ ตัวเลขนโยบาย
          </button>
          <span style={{ alignSelf: 'center', fontSize: 11, color: BRAND.textSec }}>
            บันทึกดราฟต์อัตโนมัติ
          </span>
          <button onClick={onBack} style={{ ...btn(false), marginLeft: 'auto' }}>← กลับหน้าหลัก</button>
        </div>

        {/* สถานะตัวเลขนโยบาย (ชุด 2): เด่นเมื่อไม่รู้ความจริง — โหลดไม่ได้และไม่มีรุ่นสำรองในเครื่อง = บันทึกไม่ได้ */}
        {view !== 'policy' && (policyStatus !== 'ready' || policyLevel !== 'ok') && (
          <div className="no-print" role={policyStatus === 'blocked' ? 'alert' : 'status'} data-policy-status={policyStatus}
            style={{ marginBottom: 16, padding: '10px 14px', borderRadius: 10, fontSize: 13, lineHeight: 1.6, color: BRAND.textPri,
              border: `1px solid ${policyLevel === 'danger' ? 'var(--ax-c-ef4444)' : policyLevel === 'warn' ? BRAND.orange : policyLevel === 'info' ? BRAND.gold : BRAND.border}`,
              background: policyLevel === 'danger' ? withAlpha(BRAND.pink, '14') : policyLevel === 'warn' ? withAlpha(BRAND.orange, '14') : withAlpha(BRAND.gold, '0d') }}>
            {policyStatus === 'loading'
              ? 'กำลังโหลดตัวเลขนโยบาย… ปุ่มบันทึกและประเมินด้วย AI จะเปิดเมื่อโหลดเสร็จ'
              : <b style={{ fontWeight: policyLevel === 'danger' ? 700 : 500 }}>{policySourceText(policy)}</b>}
            {policyStatus === 'blocked' && <span> — ยังบันทึกผลประเมินไม่ได้จนกว่าจะโหลดรุ่นได้ (ตัวเลขที่เห็นคิดจากค่าในโค้ดชั่วคราว)</span>}
            {policyStatus !== 'loading' && policyLevel !== 'info' && (
              <button type="button" onClick={retryPolicy} style={{ marginLeft: 10, padding: '4px 10px', borderRadius: 8, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textPri, fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>ลองโหลดใหม่</button>
            )}
            {policyStatus === 'ready' && policyLevel === 'info' && policy.reason === 'missingTable' && <span> — รันไฟล์ supabase_valuation_policy.sql ใน Supabase ครั้งเดียวแล้วกด ⚙️ ตัวเลขนโยบาย เพื่อประกาศรุ่น</span>}
            {policyStatus === 'ready' && policyLevel === 'info' && policy.reason === 'noVersion' && <span> — ยังไม่เคยประกาศรุ่น กด ⚙️ ตัวเลขนโยบาย เพื่อปักรุ่น 1</span>}
          </div>
        )}

        {/* กำลังประเมินรายการเดิม (เปิดมาจากหน้านายทุน) */}
        {view === 'form' && (editing || editLoading) && (
          <div className="no-print" role="status" style={{ marginBottom: 16, padding: '10px 14px', borderRadius: 10, border: `1px solid ${BRAND.teal}`, background: 'rgba(45,212,191,0.08)', color: BRAND.textPri, fontSize: 13, lineHeight: 1.6 }}>
            {editLoading ? 'กำลังเปิดรายการประเมิน…' : (
              <>
                <b>กำลังประเมินรายการ {editing.label}</b> · กดบันทึกในขั้นสุดท้ายแล้วผลจะกลับไปที่รายการเดิม ไม่สร้างรายการใหม่
                {resumed && (
                  <div>
                    เปิดงานที่ทำค้างไว้บนเครื่องนี้ (ยังไม่ได้บันทึกกลับรายการ) ·{' '}
                    <button type="button" onClick={() => { if (window.confirm('ทิ้งสิ่งที่กรอกค้างไว้ แล้วเริ่มจากข้อมูลที่บันทึกไว้ล่าสุดของรายการนี้?')) setReloadTick(t => t + 1) }}
                      style={{ padding: 0, border: 0, background: 'none', color: BRAND.teal, font: 'inherit', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}>
                      เริ่มใหม่จากข้อมูลที่บันทึกไว้
                    </button>
                  </div>
                )}
                {editing.rebuilt && <div style={{ color: BRAND.gold }}>รายการนี้ยังไม่เคยประเมินละเอียด: ตรวจช่องประเภทเอกสารสิทธิ์ ประวัติน้ำท่วม และความเสี่ยงอีกครั้ง เพราะข้อมูลที่ผู้ส่งกรอกมาไม่ครบทุกช่อง</div>}
                {editing.hidden && <div role="alert" style={{ color: 'var(--ax-c-fca5a5)' }}>รายการนี้ถูกซ่อนไว้ในประวัติ — เรียกคืนก่อน จึงบันทึกกลับได้ (ที่กรอกยังอยู่ในเครื่อง)</div>}
                {editing.policy && Number(editing.policy.version) > 0 && policyReady && policy.version !== Number(editing.policy.version) && (
                  <div style={{ color: BRAND.gold }}>ครั้งก่อนบันทึกด้วยตัวเลขนโยบายรุ่น {editing.policy.version} · ตอนนี้ใช้รุ่น {policy.version || 'ค่าในโค้ด'} — ตัวเลขบนจออาจต่างจากที่บันทึกไว้ และบันทึกครั้งนี้จะจดรุ่นปัจจุบัน</div>
                )}
              </>
            )}
          </div>
        )}

        {/* History View */}
        {view === 'history' && <HistoryView appsScriptUrl={appsScriptUrl} policy={policy} policyStatus={policyStatus} onHiddenChange={handleHiddenChange} />}
        {view === 'policy' && <ValuationPolicyPanel policy={policy} status={policyStatus} history={policyHistory} onPublished={handlePublishedPolicy} onRetry={retryPolicy} />}

        {/* Form View */}
        {view === 'form' && (
          <>
            <Stepper step={step} />
            {step === 1 && <Step1 form={form} update={update} updateDeed={updateDeed} addDeed={addDeed} removeDeed={removeDeed} customers={customers} assetCode={form.assetCode} />}
            {step === 2 && <Step2 form={form} update={update} updateDeed={updateDeed} calc={calc} comps={comps} nearbyPricePoints={nearbyPricePoints} nearbyLoading={nearbyLoading} valuationId={editing?.id || null} />}
            {step === 3 && <Step3 form={form} update={update} calc={calc} policy={underwritingPolicy} />}
            {step === 4 && (
              <Step4
                form={form}
                calc={calc}
                update={update}
                policy={underwritingPolicy}
                card={collateral}
                onGoToStep={setStep}
                underwritingMemo={underwritingMemo}
                underwritingLoading={underwritingLoading}
                underwritingError={underwritingError}
                onGenerateUnderwriting={handleGenerateUnderwriting}
                onCopyUnderwriting={handleCopyUnderwriting}
                valuationPolicy={policy}
                policyReady={policyReady}
              />
            )}

            <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24, gap: 10, flexWrap: 'wrap' }}>
              <button onClick={() => setStep(s => s - 1)} disabled={step === 1} style={{ ...btn(false), opacity: step === 1 ? 0.4 : 1 }}>← ย้อนกลับ</button>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {step === 4 && (
                  <>
                    <button onClick={handleReset} style={btn(false)}>+ ทรัพย์ใหม่</button>
                    {editing && saved && <button onClick={onBack} style={{ ...btn(false), color: BRAND.teal }}>← กลับไปส่งสรุปให้นายทุน</button>}
                    <button onClick={handlePrint} style={{ ...btn(false), color: BRAND.gold }}>📄 PDF</button>
                    <button onClick={handleSave} disabled={saving || saved || !policyReady || Boolean(editing?.hidden)} title={editing?.hidden ? 'รายการนี้ถูกซ่อนไว้ — เรียกคืนจากประวัติก่อนบันทึก' : policyReady ? undefined : 'รอโหลดตัวเลขนโยบายให้เสร็จก่อนบันทึก'} style={{ ...btn(true), opacity: saved || !policyReady || editing?.hidden ? 0.7 : 1, cursor: policyReady && !editing?.hidden ? 'pointer' : 'not-allowed' }}>
                      {saving ? 'กำลังบันทึก...' : saved ? '✅ บันทึกแล้ว' : editing ? `💾 บันทึกกลับรายการ ${editing.label}` : '💾 บันทึกข้อมูล'}
                    </button>
                  </>
                )}
                {step < 4 && (
                  <button onClick={() => setStep(s => s + 1)} style={btn(true)}>
                    {step === 3 ? 'ดูผลประเมิน →' : 'ถัดไป →'}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  )
}
