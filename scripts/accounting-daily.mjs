#!/usr/bin/env node
// งานตรวจเอกสารบัญชีประจำวันบนเครื่องเจ้าของ (เจ้าของขอ 25 พ.ย. 2569: ตรวจวันละรอบ 08:30 น.)
// สคริปต์นี้คือ "มือ" ที่ Claude แบบไม่มีหน้าต่างได้รับอนุญาตให้ใช้ — ทำได้เฉพาะสิ่งที่ระบุไว้ ไม่ลบและไม่เขียนทับไฟล์เอกสาร
// (ข้อยกเว้นเดียวของการเขียนทับ: คำสั่ง signed ให้ฉบับเซ็นแทนไฟล์เดิม และย้ายฉบับก่อนเซ็นไปเก็บ ไม่ลบ)
// ตัวเรียก: scripts/accounting-daily.ps1 (Task Scheduler) · คำสั่งให้ Claude: scripts/accounting-daily-prompt.md
//
//   check                      ดึงไฟล์จากกล่องบนระบบ แล้วบอกว่ามีของใหม่ไหม (exit 10 = มี · 0 = ไม่มี)
//   scan                       แสดงไฟล์ในกล่องรับเอกสาร และโฟลเดอร์ของเดือนนี้กับเดือนก่อน (* = ใหม่ตั้งแต่รอบที่แล้ว)
//   file <ไฟล์ในกล่อง> <โฟลเดอร์ปลายทาง> <ชื่อไฟล์ใหม่>
//                              คัดลอกไฟล์จากกล่องเข้าโฟลเดอร์รายการ (ต้องมีอยู่แล้ว · ไม่เขียนทับ) แล้วย้ายต้นฉบับไป กล่องรับเอกสาร/จัดแล้ว
//                              โฟลเดอร์ปลายทางเขียนต่อจาก "รายการค่าใช้จ่าย และการชำระเงิน" เช่น "ปี 2569/เดือน 11/ค่าเช่าอาคาร(ชำระเงินแล้ว)"
//   signed <ไฟล์ในกล่อง> "<หน้า>=<โฟลเดอร์รายการ>/<ชื่อไฟล์เดิม>" […]
//                              ฉบับเซ็นแทนไฟล์เดิมที่ยังไม่เซ็น ชื่อเดิม ไฟล์เดียว (เจ้าของสั่ง 26 ธ.ค. 2569) · ทุกหน้าต้องมีปลายทาง หน้าที่ไม่ใช้ใส่ 3=- หมุนใส่ 2@90=…
//                              ฉบับก่อนเซ็นเก็บที่ กล่องรับเอกสาร/ฉบับก่อนเซ็น · กติกาอยู่ใน server/accounting-signed.js
//   hold <ไฟล์ในกล่อง>         ย้ายไฟล์ที่ซ้ำหรือไม่ใช่เอกสารบัญชีไป กล่องรับเอกสาร/ไม่ได้จัด (ไม่ลบ)
//   landlord-receipt <โฟลเดอร์รายการ> <rent|utility> <วันที่จ่าย> <ยอดในสลิป> [<ค่าน้ำ> <ค่าไฟ>]
//                              ออกใบเสร็จรับเงินของผู้ให้เช่าเมื่อสลิปตรงกับใบแจ้งหนี้ในโฟลเดอร์ (ตรวจยอดกับ PDF ทั้งสองใบ · ไม่ออกซ้ำ)
//   report <ไฟล์ข้อความ>     ส่งสรุปเข้าห้องบอทเทเลแกรม (ห้ามชื่อลูกค้า ยอดเงิน เลขบัญชี)
//   done                       จดเวลารอบนี้ (ใช้เทียบของใหม่ในรอบถัดไป)
//
// เอกสารบัญชีทั้งหมดอยู่นอกรีโป · สถานะของงานนี้อยู่ใน .local/accounting/ (ไม่ขึ้น git)
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pullInbox } from '../server/accounting-inbox.js'
import { SIGNED_NAME, originalBehind, placeSigned, signedStates } from '../server/accounting-signed.js'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
config({ path: path.join(repo, '.env.local'), quiet: true })

const accountingRoot = process.env.ACCOUNTING_ROOT_DIR || path.join(path.dirname(repo), 'เอกสารบัญชี')
const inboxDir = process.env.ACCOUNTING_INBOX_DIR || path.join(accountingRoot, 'กล่องรับเอกสาร')
const expenseRoot = path.join(accountingRoot, 'เอกสารบัญชี', 'รายการค่าใช้จ่าย และการชำระเงิน')
const stateDir = path.join(repo, '.local', 'accounting')
const stateFile = path.join(stateDir, 'last-run.json')
const DOC_EXT = new Set(['.jpg', '.jpeg', '.png', '.pdf'])

const lastRun = () => { try { return Date.parse(JSON.parse(fs.readFileSync(stateFile, 'utf8')).at) || 0 } catch { return 0 } }
const inside = (parent, child) => { const rel = path.relative(parent, child); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) }
const fail = (text) => { console.error(text); process.exit(1) }

// โฟลเดอร์ของเดือนนี้และเดือนก่อน ตามเวลาไทย · ปีเป็น พ.ศ. · เดือนไม่เติมศูนย์ (แบบที่เจ้าของใช้)
export function monthFolders(now = new Date()) {
  const t = new Date(now.getTime() + 7 * 3600 * 1000)
  const out = []
  for (const back of [0, 1]) {
    const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - back, 1))
    out.push(path.join(`ปี ${d.getUTCFullYear() + 543}`, `เดือน ${d.getUTCMonth() + 1}`))
  }
  return out
}

function walk(dir, base = dir, out = []) {
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full, base, out)
    else out.push({ rel: path.relative(base, full), mtime: fs.statSync(full).mtimeMs, size: fs.statSync(full).size })
  }
  return out
}

const inboxFiles = () => {
  try { return fs.readdirSync(inboxDir, { withFileTypes: true }).filter((e) => e.isFile() && DOC_EXT.has(path.extname(e.name).toLowerCase())).map((e) => e.name) } catch { return [] }
}

function newInMonthFolders(since) {
  const hits = []
  for (const folder of monthFolders()) {
    for (const f of walk(path.join(expenseRoot, folder))) {
      // ไฟล์ชั่วคราวของ Word (~$...) ไม่นับ
      if (f.mtime > since && !path.basename(f.rel).startsWith('~$')) hits.push(path.join(folder, f.rel))
    }
  }
  return hits
}

const command = process.argv[2]

if (command === 'check') {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  let pulled = 0
  if (url && key) {
    try {
      pulled = (await pullInbox(createClient(url, key, { auth: { persistSession: false } }), { inboxDir })).length
    } catch (error) {
      console.log(`ดึงจากระบบไม่ได้: ${String(error?.message || error).slice(0, 120)}`)
    }
  }
  const waiting = inboxFiles().length
  const changed = newInMonthFolders(lastRun()).length
  console.log(`ดึงใหม่ ${pulled} · รอในกล่อง ${waiting} · ไฟล์ใหม่ในโฟลเดอร์เดือน ${changed}`)
  // ตั้ง exitCode แล้วปล่อยให้จบเอง: process.exit ขณะการเชื่อมต่อยังปิดไม่เสร็จทำให้ Node บน Windows ล้ม
  // --quick (งานเฝ้ากล่องทุกนาที): เรียก Claude เฉพาะเมื่อเพิ่งดึงไฟล์ใหม่ลงมา — ไฟล์ที่ค้างในกล่องจากรอบก่อนไม่นับ
  // ไม่งั้นไฟล์ที่จัดไม่ได้จะปลุก Claude ซ้ำทุกนาที · ของค้างและไฟล์ที่วางเองในโฟลเดอร์เดือนเป็นหน้าที่ของรอบ 08:30 น.
  const quick = process.argv.includes('--quick')
  process.exitCode = (quick ? pulled : waiting || changed) ? 10 : 0
} else if (command === 'scan') {
  const since = lastRun()
  console.log(`รอบที่แล้ว: ${since ? new Date(since).toISOString() : 'ยังไม่เคยรัน'}`)
  console.log(`\n[กล่องรับเอกสาร] ${inboxDir}`)
  for (const name of inboxFiles()) console.log(`  ${name}`)
  try {
    const notes = fs.readFileSync(path.join(inboxDir, 'notes.jsonl'), 'utf8').trim().split('\n').slice(-30)
    console.log('  คำบรรยายที่ส่งมากับไฟล์ (ล่าสุด):')
    for (const line of notes) { try { const n = JSON.parse(line); if (n.caption) console.log(`    ${n.file}: ${n.caption}`) } catch { /* ข้ามบรรทัดเสีย */ } }
  } catch { /* ยังไม่มีไฟล์คำบรรยาย */ }
  for (const folder of monthFolders()) {
    const root = path.join(expenseRoot, folder)
    console.log(`\n[${folder}] ${fs.existsSync(root) ? '' : '(ยังไม่มีโฟลเดอร์นี้)'}`)
    const files = walk(root).sort((a, b) => a.rel.localeCompare(b.rel, 'th'))
    // ฉบับเซ็นใช้ชื่อเดิม ดูจากชื่อไม่รู้ว่าเซ็นแล้วหรือยัง จึงดูจากทะเบียนของคำสั่ง signed และเนื้อไฟล์ · ไฟล์สแกนนอกทะเบียน = บันทึกทับเอง ยังไม่มีใครตรวจลายเซ็น
    const toSign = files.filter((f) => SIGNED_NAME.test(path.basename(f.rel).normalize('NFC')) && !f.rel.split(path.sep).some((part) => part.endsWith('+)')))
    const LABEL = { placed: ' · ได้ฉบับเซ็นแล้ว', scan: ' · ฉบับสแกน ยังไม่ได้ตรวจลายเซ็น', program: ' · ยังไม่ใช่ฉบับสแกน' }
    const states = signedStates(inboxDir, toSign.map((f) => path.join(root, f.rel)))
    const signLabel = new Map(toSign.map((f, i) => [f.rel, LABEL[states[i]] || '']))
    for (const f of files) {
      if (path.basename(f.rel).startsWith('~$')) continue
      console.log(`  ${f.mtime > since ? '*' : ' '} ${f.rel}  (${Math.round(f.size / 1024)} KB)${signLabel.get(f.rel) || ''}`)
    }
  }
} else if (command === 'file') {
  const [, , , srcName, destRel, newName] = process.argv
  if (!srcName || !destRel || !newName) fail('ใช้: file <ไฟล์ในกล่อง> <โฟลเดอร์ปลายทาง> <ชื่อไฟล์ใหม่>')
  const src = path.join(inboxDir, path.basename(srcName))
  if (!fs.existsSync(src)) fail(`ไม่พบไฟล์ในกล่องรับเอกสาร: ${path.basename(srcName)}`)
  const destDir = path.resolve(expenseRoot, destRel)
  if (!inside(expenseRoot, destDir)) fail('โฟลเดอร์ปลายทางต้องอยู่ใต้ "รายการค่าใช้จ่าย และการชำระเงิน"')
  if (!fs.existsSync(destDir) || !fs.statSync(destDir).isDirectory()) fail(`ไม่มีโฟลเดอร์ปลายทาง (งานนี้ไม่สร้างโฟลเดอร์เอง): ${destRel}`)
  if (path.basename(newName) !== newName || /[<>:"|?*]/.test(newName)) fail('ชื่อไฟล์ใหม่ไม่ถูกต้อง')
  if (path.extname(newName).toLowerCase() !== path.extname(src).toLowerCase()) fail('นามสกุลไฟล์ใหม่ต้องตรงกับไฟล์ต้นทาง')
  const dest = path.join(destDir, newName)
  if (fs.existsSync(dest)) fail(`มีไฟล์ชื่อนี้อยู่แล้ว ไม่เขียนทับ: ${newName}`)
  fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL)
  if (fs.statSync(dest).size !== fs.statSync(src).size) fail('คัดลอกแล้วขนาดไม่ตรง ต้นฉบับยังอยู่ในกล่อง')
  const filedDir = path.join(inboxDir, 'จัดแล้ว')
  fs.mkdirSync(filedDir, { recursive: true })
  fs.renameSync(src, path.join(filedDir, path.basename(src)))
  console.log(`จัดเข้าแล้ว: ${path.join(destRel, newName)}`)
} else if (command === 'signed') {
  const [, , , srcName, ...pairs] = process.argv
  if (!srcName || !pairs.length) fail('ใช้: signed <ไฟล์ในกล่อง> "<หน้า>=<โฟลเดอร์รายการ>/<ชื่อไฟล์เดิม>" […]')
  try {
    for (const line of placeSigned({ srcName, pairs, inboxDir, expenseRoot, months: monthFolders() })) console.log(line)
  } catch (error) { fail(String(error?.message || error)) }
} else if (command === 'hold') {
  const srcName = process.argv[3]
  if (!srcName) fail('ใช้: hold <ไฟล์ในกล่อง>')
  const src = path.join(inboxDir, path.basename(srcName))
  if (!fs.existsSync(src)) fail(`ไม่พบไฟล์ในกล่องรับเอกสาร: ${path.basename(srcName)}`)
  const holdDir = path.join(inboxDir, 'ไม่ได้จัด')
  fs.mkdirSync(holdDir, { recursive: true })
  fs.renameSync(src, path.join(holdDir, path.basename(src)))
  console.log(`ย้ายไป ไม่ได้จัด: ${path.basename(src)}`)
} else if (command === 'landlord-receipt') {
  // ออกใบเสร็จรับเงินของผู้ให้เช่าเมื่อสลิปตรงกับใบแจ้งหนี้ (เจ้าของสั่ง 30 พ.ย. 2569) — เอกสารชนิดเดียวที่งานไม่มีคนดูสร้างได้
  // ตัวเลขทุกตัวถูกตรวจกับใบแจ้งหนี้ในโฟลเดอร์และกับใบเสร็จที่ได้ ก่อนวางไฟล์ · ไม่เขียนทับ · ไม่ผ่านด่านไหน = ไม่ออก
  const [, , , destRel, kind, pay, slipTotal, water, electric] = process.argv
  const usage = 'ใช้: landlord-receipt <โฟลเดอร์รายการ> <rent|utility> <วันที่จ่าย YYYY-MM-DD> <ยอดในสลิป> [<ค่าน้ำ> <ค่าไฟ>]'
  if (!destRel || !['rent', 'utility'].includes(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(pay || '') || !slipTotal) fail(usage)
  const cents = (v) => (/^\d+(\.\d{1,2})?$/.test(String(v || '')) ? Math.round(Number(v) * 100) : NaN)
  const money = (c) => (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const total = cents(slipTotal)
  if (!(total > 0)) fail('ยอดในสลิปต้องเป็นตัวเลข เช่น 1234.50')
  if (kind === 'utility') {
    if (!(cents(water) > 0) || !(cents(electric) > 0)) fail(usage)
    if (cents(water) + cents(electric) !== total) fail('ค่าน้ำ + ค่าไฟ ไม่เท่ากับยอดในสลิป ไม่ออกใบเสร็จ')
  }
  const destDir = path.resolve(expenseRoot, destRel)
  if (!inside(expenseRoot, destDir) || !fs.existsSync(destDir) || !fs.statSync(destDir).isDirectory()) fail(`ไม่มีโฟลเดอร์รายการนี้: ${destRel}`)
  if (!monthFolders().some((m) => inside(path.join(expenseRoot, m), destDir))) fail('ออกได้เฉพาะรายการของเดือนนี้หรือเดือนก่อน')
  const suffix = kind === 'rent' ? '0001' : '0002'
  const names = fs.readdirSync(destDir)
  const invoice = names.find((n) => new RegExp(`^INV\\d{6}${suffix}_.*\\.pdf$`, 'i').test(n))
  if (!invoice) fail('ไม่มีใบแจ้งหนี้ที่ออกจากเครื่องมือในโฟลเดอร์นี้ ไม่ออกใบเสร็จ')
  const ym = invoice.slice(3, 9)
  if (names.some((n) => /^RE\d{10}/i.test(n) || n.startsWith('ใบเสร็จรับเงิน'))) fail('โฟลเดอร์นี้มีใบเสร็จรับเงินอยู่แล้ว ไม่ออกซ้ำ')
  const payAt = Date.parse(`${pay}T00:00:00+07:00`)
  const monthStart = Date.parse(`${ym.slice(0, 4)}-${ym.slice(4)}-01T00:00:00+07:00`)
  if (!(payAt >= monthStart) || payAt > Date.now() || payAt - monthStart > 62 * 86400000) fail('วันที่จ่ายไม่อยู่ในช่วงของใบแจ้งหนี้นี้')
  const { execFileSync } = await import('node:child_process')
  const os = await import('node:os')
  const pdfText = (file) => execFileSync('python', ['-I', '-c',
    'import sys,pypdf;sys.stdout.buffer.write(" ".join((p.extract_text() or "") for p in pypdf.PdfReader(sys.argv[1]).pages).encode("utf-8"))', file],
    { encoding: 'utf8', timeout: 60000 })
  const parts = kind === 'utility' ? [money(cents(water)), money(cents(electric))] : []
  // ตัวเลขเงินทั้งตัวตามลำดับในใบ (234.00 ต้องไม่ผ่านเพราะไปตรงกับท้ายของ 1,234.00) · ตัวสุดท้ายของใบจากเครื่องมือ = ยอดจ่าย
  const figures = (text) => text.match(/(?<![\d,.])\d{1,3}(?:,\d{3})*\.\d{2}(?!\d)/g) || []
  // สลิปต้องเท่ายอดจ่าย ไม่ใช่แค่มียอดนั้นอยู่ในใบ (ใบแจ้งหนี้ค่าเช่ามียอดเต็มก่อนหักภาษี ณ ที่จ่ายด้วย)
  const agrees = (text) => figures(text).at(-1) === money(total) && parts.every((part) => figures(text).includes(part))
  // ฉบับเซ็นที่แทนใบแจ้งหนี้เป็นสแกน อ่านตัวเลขไม่ได้ จึงตรวจกับต้นฉบับที่มันแทนด้วย · ทุกฉบับที่อ่านตัวเลขเงินได้ต้องตรงกับสลิป
  const invoiceFile = path.join(destDir, invoice)
  const invoiceTexts = [invoiceFile, originalBehind(inboxDir, invoiceFile)].filter(Boolean).map(pdfText).filter((text) => /\d\.\d{2}(?!\d)/.test(text))
  if (!invoiceTexts.length) fail('ใบแจ้งหนี้ในโฟลเดอร์เป็นไฟล์สแกนที่ไม่มีต้นฉบับให้ตรวจยอด ไม่ออกใบเสร็จ ให้ออกในแชตกับ Claude')
  if (!invoiceTexts.every(agrees)) fail('ยอดไม่ตรงกับใบแจ้งหนี้ในโฟลเดอร์ ไม่ออกใบเสร็จ')
  const tool = path.join(accountingRoot, 'เครื่องมือบัญชี', 'make-landlord-docs.cjs')
  if (!fs.existsSync(tool)) fail('ไม่พบเครื่องมือออกเอกสารผู้ให้เช่า')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'assetx-landlord-'))
  process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true })) // fail() จบโปรแกรมทันที ไม่ผ่าน finally
  try {
    const toolArgs = [tool, '--month', `${ym.slice(0, 4)}-${ym.slice(4)}`, '--out', tmp]
    if (kind === 'rent') toolArgs.push('--rent-pay', pay)
    else toolArgs.push('--water', (cents(water) / 100).toFixed(2), '--electric', (cents(electric) / 100).toFixed(2), '--utility-pay', pay)
    execFileSync(process.execPath, toolArgs, { stdio: 'ignore', timeout: 120000 })
    const made = fs.readdirSync(tmp).find((n) => n.startsWith(`RE${ym}${suffix}_`) && n.endsWith('.pdf'))
    if (!made) fail('เครื่องมือไม่ได้สร้างใบเสร็จ')
    const receiptText = pdfText(path.join(tmp, made))
    if (!receiptText.includes(invoice.slice(0, 13)) || !agrees(receiptText)) fail('ใบเสร็จที่ได้ไม่ตรงกับใบแจ้งหนี้หรือยอดในสลิป ไม่วางไฟล์')
    // ใส่ค่าน้ำกับค่าไฟสลับกัน ยอดรวมยังเท่าเดิม จึงเทียบลำดับบรรทัดกับใบแจ้งหนี้ด้วย
    const waterFirst = (text) => figures(text).indexOf(parts[0]) < figures(text).indexOf(parts[1])
    if (kind === 'utility' && waterFirst(receiptText) !== waterFirst(invoiceTexts[0])) fail('ค่าน้ำกับค่าไฟสลับช่องกันจากใบแจ้งหนี้ ไม่วางไฟล์')
    const [d, m, y] = [pay.slice(8), pay.slice(5, 7), pay.slice(0, 4)]
    if (!receiptText.includes(`${d}/${m}/${y}`)) fail('วันที่บนใบเสร็จไม่ตรงกับวันที่จ่าย ไม่วางไฟล์')
    fs.copyFileSync(path.join(tmp, made), path.join(destDir, made), fs.constants.COPYFILE_EXCL)
    console.log(`ออกใบเสร็จรับเงินแล้ว: ${made} (ยังต้องพิมพ์ เซ็นทั้งสองฝ่ายพร้อมวันที่ และสแกน)`)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  // สลิปมาแล้ว = จ่ายแล้ว: เปลี่ยนคำต่อท้ายชื่อโฟลเดอร์ · เปลี่ยนไม่ได้ (มีไฟล์เปิดค้าง) ก็ไม่เป็นไร แจ้งไว้เฉย ๆ
  if (path.basename(destDir).endsWith('(รอชำระเงิน)')) {
    const renamed = destDir.replace(/\(รอชำระเงิน\)$/, '(ชำระเงินแล้ว)')
    try {
      if (fs.existsSync(renamed)) throw new Error('มีโฟลเดอร์ชื่อนี้อยู่แล้ว')
      fs.renameSync(destDir, renamed)
      console.log(`เปลี่ยนชื่อโฟลเดอร์เป็น: ${path.basename(renamed)}`)
    } catch (error) {
      console.log(`ยังเปลี่ยนชื่อโฟลเดอร์ไม่ได้: ${String(error?.message || error).slice(0, 80)}`)
    }
  }
} else if (command === 'report') {
  const file = process.argv[3]
  if (!file) fail('ใช้: report <ไฟล์ข้อความ>')
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').trim().slice(0, 3500)
  if (!text) fail('ข้อความว่าง')
  const token = process.env.ASSETX_TELEGRAM_BOT_TOKEN
  const chatId = String(process.env.ASSETX_TELEGRAM_ALLOWED_CHAT_ID || '').trim()
  if (!token || !chatId) fail('ไม่พบ ASSETX_TELEGRAM_BOT_TOKEN / ASSETX_TELEGRAM_ALLOWED_CHAT_ID ใน .env.local')
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  })
  if (!response.ok) fail(`Telegram ${response.status}`)
  console.log('ส่งสรุปแล้ว')
} else if (command === 'done') {
  fs.mkdirSync(stateDir, { recursive: true })
  fs.writeFileSync(stateFile, JSON.stringify({ at: new Date().toISOString() }))
  console.log('จดเวลารอบนี้แล้ว')
} else {
  fail('คำสั่งที่ใช้ได้: check · scan · file · signed · hold · landlord-receipt · report · done')
}
