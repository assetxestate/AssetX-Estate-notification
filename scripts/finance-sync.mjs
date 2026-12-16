#!/usr/bin/env node
// ซิงก์สำเนาข้อมูล FlowAccount สำหรับหน้า /finance (สรุปรายได้สุทธิ)
//   node scripts/finance-sync.mjs push <ไฟล์.json>   ตรวจแล้วอัปโหลดเป็นไฟล์ใหม่ใน bucket ปิด finance-snapshots/snapshots/
//   node scripts/finance-sync.mjs latest             อ่านสำเนาล่าสุดจาก bucket แล้วสรุปให้ดู
//   node scripts/finance-sync.mjs check <ไฟล์.json>  ตรวจไฟล์อย่างเดียว ไม่อัปโหลด
//   node scripts/finance-sync.mjs payroll-check <ไฟล์.json>   ตรวจไฟล์เงินเดือน (ยอดรวมรายเดือนจาก scripts/finance-payroll-import.py)
//   node scripts/finance-sync.mjs payroll-push <ไฟล์.json>    ตรวจแล้วอัปโหลดเป็นไฟล์ใหม่ใน finance-snapshots/payroll/ (14 ธ.ค. 2569)
//   node scripts/finance-sync.mjs payroll-latest              อ่านไฟล์เงินเดือนล่าสุดจาก bucket
// ไฟล์ JSON (version 1) ได้มาจากการที่ Claude ดึง FlowAccount ผ่านตัวเชื่อม claude.ai แล้วเขียนลง .local/finance/ (นอก git):
//   { version: 1, fetched_at, source, receipts: [{serial,date,contact,total,status,note?}], invoices: [...],
//     expenses: [{serial,date,contact,total,status, items?:[{desc,qty,unit,total,category,account}], vat?, wht?, payment?, reference?, note?}],
//     pnl: [{period,totalRevenue,totalExpenses,netProfit,revenue:[],expenses:[]}],
//     reported: { receipts_total, expenses_total } }   ← ยอดรวมที่ FlowAccount รายงานเอง ใช้เทียบกับผลบวกของแถว
//   items ฯลฯ = รายการในใบค่าใช้จ่าย (ตั้งแต่ 12 ธ.ค. 2569 · ดู docs/finance-summary.md) ยอดรายการ+VAT ไม่จำเป็นต้องเท่ายอดใบ ไม่ใช่เงื่อนไขตรวจ
// กติกา: ไม่เขียนทับไฟล์เดิม (ชื่อไฟล์ = เวลา) · ไม่ลบ · ใช้ service key จาก .env.local เท่านั้น · ห้ามเอาไฟล์สำเนาเข้า git
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { validatePayroll, validateSnapshot, round2 } from '../src/lib/financeSummary.js'
import { FINANCE_BUCKET, PAYROLL_FOLDER, SNAPSHOT_FOLDER, readLatestPayroll, readLatestSnapshot } from '../server/finance.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SELF = 'node scripts/finance-sync.mjs'

function die(message) {
  console.error(message)
  process.exit(1)
}

function loadEnv() {
  const file = path.join(root, '.env.local')
  if (!fs.existsSync(file)) die('ไม่พบ .env.local')
  const env = {}
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line || line.startsWith('#') || !line.includes('=')) continue
    const i = line.indexOf('=')
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"|"$/g, '')
  }
  return env
}

function database() {
  const env = loadEnv()
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) die('ต้องมี VITE_SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY ใน .env.local')
  return createClient(url, key, { auth: { persistSession: false } })
}

function sum(list, key = 'total') {
  return round2((list || []).reduce((s, d) => s + (Number(d?.[key]) || 0), 0))
}

function summarize(snapshot) {
  const receipts = snapshot.receipts || []
  const expenses = snapshot.expenses || []
  const years = [...new Set([...receipts, ...expenses].map((d) => String(d.date).slice(0, 4)))].sort()
  const annual = (snapshot.pnl || []).filter((p) => /^\d{4}$/.test(String(p.period))).map((p) => p.period).sort()
  const monthly = (snapshot.pnl || []).filter((p) => /^\d{4}-\d{2}$/.test(String(p.period))).map((p) => p.period).sort()
  const lines = [
    `ดึงเมื่อ ${snapshot.fetched_at} · ${snapshot.source || ''}`,
    `ใบเสร็จ ${receipts.length} ใบ รวม ${sum(receipts).toLocaleString('en-US')} บาท`,
    `ค่าใช้จ่าย ${expenses.length} ใบ รวม ${sum(expenses).toLocaleString('en-US')} บาท`,
    `งบกำไรขาดทุน รายปี ${annual.join(', ') || '-'} · รายเดือน ${monthly.length ? `${monthly.length} เดือน (${monthly[0]} – ${monthly[monthly.length - 1]})` : '-'}`,
    `ปีที่มีข้อมูล ${years.join(', ')}`,
  ]
  return lines.join('\n')
}

function checkFile(file) {
  const text = fs.readFileSync(path.resolve(file), 'utf8')
  const snapshot = JSON.parse(text)
  const errors = validateSnapshot(snapshot)
  if (errors.length) die(`ไฟล์ไม่ผ่านการตรวจ:\n- ${errors.join('\n- ')}`)
  const warn = []
  const reported = snapshot.reported || {}
  if (Number.isFinite(Number(reported.receipts_total)) && round2(reported.receipts_total) !== sum(snapshot.receipts)) {
    warn.push(`ยอดใบเสร็จรวม ${sum(snapshot.receipts)} ไม่เท่ากับที่ FlowAccount รายงาน ${reported.receipts_total}`)
  }
  if (Number.isFinite(Number(reported.expenses_total)) && round2(reported.expenses_total) !== sum(snapshot.expenses)) {
    warn.push(`ยอดค่าใช้จ่ายรวม ${sum(snapshot.expenses)} ไม่เท่ากับที่ FlowAccount รายงาน ${reported.expenses_total}`)
  }
  for (const p of snapshot.pnl || []) {
    const ex = sum(p.expenses, 'value')
    if (Number.isFinite(Number(p.totalExpenses)) && ex !== round2(p.totalExpenses)) warn.push(`งบ ${p.period}: ค่าใช้จ่ายแยกกลุ่มรวม ${ex} ไม่เท่ากับยอดรวม ${p.totalExpenses}`)
    const rv = sum(p.revenue, 'value')
    if (Number.isFinite(Number(p.totalRevenue)) && rv !== round2(p.totalRevenue)) warn.push(`งบ ${p.period}: รายได้แยกกลุ่มรวม ${rv} ไม่เท่ากับยอดรวม ${p.totalRevenue}`)
  }
  // งบรายเดือนของปีไหนมีอยู่ ผลรวมต้องเท่ากับงบรายปีของปีนั้น (หน้า /finance ใช้ทั้งสองแบบสลับกันตามช่วงที่เลือก)
  for (const a of (snapshot.pnl || []).filter((p) => /^\d{4}$/.test(String(p.period)))) {
    const months = (snapshot.pnl || []).filter((p) => /^\d{4}-\d{2}$/.test(String(p.period)) && String(p.period).startsWith(a.period))
    if (!months.length) continue
    const ex = sum(months, 'totalExpenses')
    if (ex !== round2(a.totalExpenses)) warn.push(`งบ ${a.period}: ค่าใช้จ่ายรายเดือน ${months.length} เดือนรวม ${ex} ไม่เท่ากับงบรายปี ${a.totalExpenses}`)
    const rv = sum(months, 'totalRevenue')
    if (rv !== round2(a.totalRevenue)) warn.push(`งบ ${a.period}: รายได้รายเดือนรวม ${rv} ไม่เท่ากับงบรายปี ${a.totalRevenue}`)
  }
  if (warn.length) die(`ยอดไม่ตรง (แก้ไฟล์ก่อนอัปโหลด):\n- ${warn.join('\n- ')}`)
  return snapshot
}

async function ensureBucket(db) {
  const { data, error } = await db.storage.getBucket(FINANCE_BUCKET)
  if (data) return
  if (error && !/not found/i.test(String(error.message || ''))) throw error
  const created = await db.storage.createBucket(FINANCE_BUCKET, { public: false, fileSizeLimit: 5 * 1024 * 1024, allowedMimeTypes: ['application/json'] })
  if (created.error) throw created.error
  console.log(`สร้าง bucket ปิด ${FINANCE_BUCKET} แล้ว`)
}

async function push(file) {
  if (!file) die(`ใช้: ${SELF} push <ไฟล์.json>`)
  const snapshot = checkFile(file)
  const db = database()
  await ensureBucket(db)
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const name = `${SNAPSHOT_FOLDER}/${stamp}.json`
  const body = Buffer.from(JSON.stringify(snapshot), 'utf8')
  const { error } = await db.storage.from(FINANCE_BUCKET).upload(name, body, { contentType: 'application/json', upsert: false })
  if (error) throw error
  console.log(`อัปโหลด ${FINANCE_BUCKET}/${name} (${body.length.toLocaleString('en-US')} ไบต์)`)
  console.log(summarize(snapshot))
}

async function latest() {
  const db = database()
  const { snapshot, reason, file } = await readLatestSnapshot(db)
  if (!snapshot) die(reason === 'bucket' ? `ยังไม่มี bucket ${FINANCE_BUCKET} — ยังไม่เคย push` : 'ยังไม่มีไฟล์สำเนาใน bucket')
  console.log(`ไฟล์ล่าสุด ${file}`)
  console.log(summarize(snapshot))
}

// ---- ไฟล์เงินเดือน (ค่าจ้างพนักงานนอก FlowAccount) ----
// ไฟล์ออกจาก scripts/finance-payroll-import.py มีแค่ยอดรวมรายเดือน (validatePayroll ปฏิเสธช่องรายคน) · ตรวจผลบวกกับ reported ก่อนอัปโหลด
function summarizePayroll(payroll) {
  const months = payroll.months || []
  const gross = round2(months.reduce((s, m) => s + (Number(m.gross) || 0), 0))
  const net = round2(months.reduce((s, m) => s + (Number(m.net) || 0), 0))
  const booked = months.filter((m) => m.booked_in_flowaccount).length
  const inPnl = months.filter((m) => m.in_pnl === true).map((m) => m.month)
  const lines = [
    `นำเข้าเมื่อ ${payroll.generated_at} · ${payroll.source || ''}`,
    `${months.length} เดือน (${months[0]?.month || '-'} – ${months[months.length - 1]?.month || '-'}) · รวมรายได้ทุกเดือน ${gross.toLocaleString('en-US')} บาท · จ่ายสุทธิ (ยอดที่หน้าเว็บหัก) ${net.toLocaleString('en-US')} บาท`,
    `เดือนที่ FlowAccount ลงเงินเดือนไว้แล้ว ${booked} เดือน${payroll.booked_through ? ` (ถึง ${payroll.booked_through})` : ''}`,
    `เงินเดือนอยู่ในงบแล้ว (หักตามงบใช้ยอดในงบ ไม่หักจากไฟล์) ${inPnl.length} เดือน${inPnl.length ? ` (${inPnl[0]} – ${inPnl[inPnl.length - 1]})` : ''}`,
  ]
  if (Array.isArray(payroll.warnings) && payroll.warnings.length) lines.push(`ข้อสังเกต: ${payroll.warnings.join(' · ')}`)
  return lines.join('\n')
}

function checkPayrollFile(file) {
  const payroll = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'))
  const errors = validatePayroll(payroll)
  if (errors.length) die(`ไฟล์เงินเดือนไม่ผ่านการตรวจ:\n- ${errors.join('\n- ')}`)
  const reported = payroll.reported || {}
  const gross = round2((payroll.months || []).reduce((s, m) => s + (Number(m.gross) || 0), 0))
  const net = round2((payroll.months || []).reduce((s, m) => s + (Number(m.net) || 0), 0))
  const warn = []
  if (Number.isFinite(Number(reported.gross_total)) && round2(reported.gross_total) !== gross) warn.push(`รวมรายได้ ${gross} ไม่เท่ากับที่ตัวนำเข้ารายงาน ${reported.gross_total}`)
  if (Number.isFinite(Number(reported.net_total)) && round2(reported.net_total) !== net) warn.push(`จ่ายสุทธิ ${net} ไม่เท่ากับที่ตัวนำเข้ารายงาน ${reported.net_total}`)
  if (Number.isFinite(Number(reported.months)) && Number(reported.months) !== (payroll.months || []).length) warn.push('จำนวนเดือนไม่ตรงกับที่ตัวนำเข้ารายงาน')
  if (warn.length) die(`ยอดไม่ตรง (สร้างไฟล์ใหม่ด้วย finance-payroll-import.py):\n- ${warn.join('\n- ')}`)
  return payroll
}

async function payrollPush(file) {
  if (!file) die(`ใช้: ${SELF} payroll-push <ไฟล์.json>`)
  const payroll = checkPayrollFile(file)
  const db = database()
  await ensureBucket(db)
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const name = `${PAYROLL_FOLDER}/${stamp}.json`
  const body = Buffer.from(JSON.stringify(payroll), 'utf8')
  const { error } = await db.storage.from(FINANCE_BUCKET).upload(name, body, { contentType: 'application/json', upsert: false })
  if (error) throw error
  console.log(`อัปโหลด ${FINANCE_BUCKET}/${name} (${body.length.toLocaleString('en-US')} ไบต์)`)
  console.log(summarizePayroll(payroll))
}

async function payrollLatest() {
  const db = database()
  const { payroll, reason, file } = await readLatestPayroll(db)
  if (!payroll) die(reason === 'bucket' ? `ยังไม่มี bucket ${FINANCE_BUCKET} — ยังไม่เคย push` : 'ยังไม่มีไฟล์เงินเดือนใน bucket')
  console.log(`ไฟล์ล่าสุด ${file}`)
  console.log(summarizePayroll(payroll))
}

const [cmd, arg] = process.argv.slice(2)
const commands = {
  push,
  latest,
  check: async (f) => { if (!f) die(`ใช้: ${SELF} check <ไฟล์.json>`); console.log(summarize(checkFile(f))); console.log('ผ่านการตรวจ') },
  'payroll-check': async (f) => { if (!f) die(`ใช้: ${SELF} payroll-check <ไฟล์.json>`); console.log(summarizePayroll(checkPayrollFile(f))); console.log('ผ่านการตรวจ') },
  'payroll-push': payrollPush,
  'payroll-latest': payrollLatest,
}
if (!commands[cmd]) die(`ใช้: ${SELF} <push <ไฟล์.json> | latest | check <ไฟล์.json> | payroll-check <ไฟล์.json> | payroll-push <ไฟล์.json> | payroll-latest>`)
commands[cmd](arg).catch((error) => die(`ล้มเหลว: ${error?.message || error}`))
