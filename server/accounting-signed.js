// server/accounting-signed.js — ฉบับเซ็นแทนไฟล์เดิมที่ยังไม่เซ็น (เจ้าของสั่ง 26 ธ.ค. 2569: เหลือไฟล์เดียว ยึดฉบับเซ็นล่าสุด)
//
// ไฟล์สแกนหนึ่งไฟล์มีได้หลายเอกสาร จึงระบุปลายทางทีละหน้า: "<หน้า>=<โฟลเดอร์รายการ>/<ชื่อไฟล์เดิม>"
//   "2@90=…" หมุนตามเข็ม 90 องศา (สแกนมาตะแคง) · "3=-" หน้าที่ไม่ใช้ · หลายหน้าชี้ไฟล์เดียวกันได้ · รูปถ่ายแปลงเป็น PDF ให้
// ชื่อไฟล์คงเดิม · ฉบับก่อนเซ็นไม่ถูกลบ เก็บที่ กล่องรับเอกสาร/ฉบับก่อนเซ็น/<โฟลเดอร์เดิม>/ พร้อมทะเบียนว่าไฟล์ไหนแทนฉบับไหน
//   (ไว้ย้อนกลับ และให้ landlord-receipt อ่านยอดเมื่อใบแจ้งหนี้กลายเป็นไฟล์สแกน)
// แทนได้เฉพาะเอกสารชนิดที่ต้องเซ็น ในโฟลเดอร์ของเดือนที่ส่งเข้ามาและยังไม่ปิด (+) · ไม่ผ่านข้อไหน = ไม่แตะไฟล์ใดเลย
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const BEFORE_DIR = 'ฉบับก่อนเซ็น'
const FILED_DIR = 'จัดแล้ว'
const LEDGER = 'signed.jsonl'
// ใบแจ้งหนี้/ใบเสร็จของผู้ให้เช่า (เลขที่ 10 หลักจากเครื่องมือของเรา ไม่ใช่ใบเสร็จของผู้ขาย) · ใบขออนุมัติเบิกเงิน · หนังสือรับรองหัก ณ ที่จ่าย
export const SIGNED_NAME = /^(INV\d{10}_.+_ใบแจ้งหนี้|RE\d{10}_.+_ใบเสร็จรับเงิน|ใบขออนุมัติเบิกเงิน|หนังสือรับรองหัก ณ ที่จ่าย)\.pdf$/
// ชนิดเดียวที่ไม่มีต้นฉบับในโฟลเดอร์ (เจ้าของออกบนเว็บแล้วพิมพ์เซ็น) จึงวางเป็นไฟล์ใหม่ได้
const NEW_NAME = /^หนังสือรับรองหัก ณ ที่จ่าย\.pdf$/

// โปรแกรมอื่น (เช่น ตัวสแกนไวรัส) อาจเปิดไฟล์ค้างชั่วครู่ จึงลองซ้ำ
const REMOVE = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }

const inside = (parent, child) => { const rel = path.relative(parent, child); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) }
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

// drawn = ชื่อรูป/ฟอร์มในรายการของหน้าที่ถูกวาดจริง (None = ตามไม่ครบ ห้ามตัดรูปใดออก) · พื้นที่ที่รูปกินบนหน้า · เนื้อของทุกชิ้นที่วาด (นับที่ซ้อนอยู่ในฟอร์มด้วย)
const PY_HELPERS = `
import hashlib, io, json, os, shutil, sys
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, DictionaryObject, NameObject
def val(d, k):
    return d[k] if d is not None and k in d else None
def det(m):
    return abs(float(m[0]) * float(m[3]) - float(m[1]) * float(m[2]))
def drawn(page):
    top, names, area, data, lost = val(page, "/Resources"), set(), [0.0], [], []
    def walk(body, resources, scale, depth):
        objects, saved = val(resources, "/XObject") or {}, []
        for args, op in ContentStream(body, page.pdf).operations:
            if op == b"q":
                saved.append(scale)
            elif op == b"Q" and saved:
                scale = saved.pop()
            elif op == b"cm":
                scale *= det(args)
            elif op == b"Do" and args and args[0] not in objects:
                lost.append(args[0])
            elif op == b"Do" and args:
                if resources is top:
                    names.add(args[0])
                x = objects[args[0]]
                data.append(getattr(x, "_data", b"") or b"")
                if val(x, "/Subtype") == "/Image":
                    area[0] += scale
                elif depth < 4:
                    walk(x, val(x, "/Resources") or resources, scale * det(val(x, "/Matrix") or (1, 0, 0, 1)), depth + 1)
                else:
                    lost.append(args[0])
    body = page.get_contents()
    if body is not None:
        walk(body, top, 1.0, 0)
    for a in val(page, "/Annots") or []:
        look = val(val(a.get_object(), "/AP"), "/N")
        if look is not None and "/Resources" not in look:
            lost.append(look)
    return None if lost else names, area[0], data
job = json.loads(sys.stdin.buffer.read().decode("utf-8"))
`

// แยกหน้าไฟล์สแกนลงโฟลเดอร์ชั่วคราว แล้วเทียบกับไฟล์เดิมและต้นฉบับ: เนื้อหน้า รูป และ annotation เท่ากันหมด = ไฟล์ที่ยังไม่เซ็น (หรือฉบับเซ็นเดิม) ถูกส่งกลับมา
//   (เทียบเนื้อไฟล์ ไม่ใช่ภาพ ไฟล์ที่โปรแกรมอื่นบันทึกใหม่จึงดูต่างจากเดิมได้ ต้องเปิดดูลายเซ็นก่อนสั่งเสมอ)
// PDF ทั้งไฟล์ของเอกสารใบเดียว = คัดลอกตรง ๆ (ลายเซ็นดิจิทัลไม่หาย) · แอปสแกนบางตัวใช้รายการรูปร่วมกันทุกหน้า จึงตัดรูปของหน้าอื่นออกก่อนแยก
const SPLIT_PY = `${PY_HELPERS}
def own(page):
    try:
        names, _, data = drawn(page)
    except Exception:
        objects = val(val(page, "/Resources"), "/XObject") or {}
        names, data = None, [getattr(objects[k], "_data", b"") or b"" for k in sorted(objects)]
    return names, data
def alone(page):
    resources = val(page, "/Resources")
    objects, names = val(resources, "/XObject"), own(page)[0]
    if objects and names is not None:
        mine = DictionaryObject({k: resources.raw_get(k) for k in resources})
        mine[NameObject("/XObject")] = DictionaryObject({NameObject(k): objects.raw_get(k) for k in names})
        page[NameObject("/Resources")] = mine
    return page
def mark(page):
    h = hashlib.sha256()
    body = page.get_contents()
    h.update(body.get_data() if body is not None else b"")
    for data in own(page)[1]:
        h.update(data)
    for a in val(page, "/Annots") or []:
        a = a.get_object()
        h.update(repr([val(a, k) for k in ("/Subtype", "/Rect", "/Contents", "/InkList")]).encode())
        h.update(getattr(val(val(a, "/AP"), "/N"), "_data", b"") or b"")
    return h.hexdigest()
is_pdf = job["src"].lower().endswith(".pdf")
if is_pdf:
    reader = PdfReader(job["src"])
else:
    from PIL import Image, ImageOps
    im = ImageOps.exif_transpose(Image.open(job["src"]))
    if im.mode[0] in "IF":
        raise ValueError("unsupported image mode " + im.mode)
    if im.mode in ("RGBA", "LA", "PA", "P") or "transparency" in im.info:
        im = im.convert("RGBA")
        im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im)
    buf = io.BytesIO()
    im.convert("RGB").save(buf, "PDF", resolution=max(im.size) / 11.69, quality=95)
    reader = PdfReader(buf)
total = len(reader.pages)
made = []
for i, t in enumerate(job["targets"]):
    out = os.path.join(job["out"], "%d.pdf" % i)
    if is_pdf and t["pages"] == [[n + 1, 0] for n in range(total)]:
        shutil.copyfile(job["src"], out)
    else:
        w = PdfWriter()
        for number, turn in t["pages"]:
            if number > total:
                continue
            w.add_page(alone(reader.pages[number - 1]))
            if turn:
                w.pages[-1].rotate(turn)
        w.write(out)
    marks = [mark(p) for p in PdfReader(out).pages]
    olds = [[mark(p) for p in PdfReader(f).pages] for f in t["olds"]]
    made.append({"pages": len(marks), "oldPages": len(olds[0]) if olds else None, "same": marks in olds})
sys.stdout.write(json.dumps({"pages": total, "made": made}))
`

// หน้าสแกน = ไม่มีตัวอักษร หรือมีรูปกินพื้นที่หน้าเกินครึ่ง (แอปสแกนบางตัวฝังตัวอักษร OCR ไว้ใต้รูป)
const SCANNED_PY = `${PY_HELPERS}
def scanned(page):
    return not (page.extract_text() or "").strip() or drawn(page)[1] >= 0.5 * float(page.mediabox.width) * float(page.mediabox.height)
out = []
for f in job:
    try:
        pages = PdfReader(f).pages
        out.append(all(scanned(p) for p in pages) if len(pages) else None)
    except Exception:
        out.append(None)
sys.stdout.write(json.dumps(out))
`

const runPython = (code, input) => JSON.parse(execFileSync('python', ['-I', '-c', code],
  { input: JSON.stringify(input), encoding: 'utf8', timeout: 120000, stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 8 * 1024 * 1024 }))

// เอกสารใบเดียวกันแม้โฟลเดอร์เปลี่ยนคำต่อท้ายสถานะ: ปี/เดือน/รายการ/ชื่อไฟล์
const itemKey = (file) => path.normalize(file).split(path.sep).slice(-4).join('/').replace(/\([^()/]*\)(?=\/[^/]*$)/, '')

// ทะเบียนฉบับเซ็นที่คำสั่งนี้วางไว้ เฉพาะของเอกสารใบนี้ เรียงใหม่ไปเก่า: { at, sha256, file, before }
function recordsFor(inboxDir, file) {
  let text = ''
  try { text = fs.readFileSync(path.join(inboxDir, BEFORE_DIR, LEDGER), 'utf8') } catch { return [] }
  return text.split('\n').flatMap((line) => { try { return [JSON.parse(line)] } catch { return [] } })
    .filter((r) => r?.sha256 && r.file && itemKey(r.file) === itemKey(file)).reverse()
}

// placed = คำสั่ง signed วางไว้ (ตรวจลายเซ็นก่อนวางแล้ว) · scan = ไฟล์สแกนที่เจ้าของบันทึกทับเอง ยังไม่มีใครตรวจลายเซ็น · program = ไฟล์จากโปรแกรม · null = อ่านไม่ได้
export function signedStates(inboxDir, files) {
  const known = files.map((f) => { try { const own = sha256(f); return recordsFor(inboxDir, f).some((r) => r.sha256 === own) } catch { return false } })
  const rest = files.filter((_, i) => !known[i])
  let scans = rest.map(() => null)
  if (rest.length) { try { scans = runPython(SCANNED_PY, rest) } catch { /* ไม่มี python = ไม่แสดงป้าย */ } }
  return known.map((k) => {
    if (k) return 'placed'
    const scan = scans.shift()
    return scan === null ? null : scan ? 'scan' : 'program'
  })
}

// ไฟล์นี้เป็นฉบับเซ็นที่คำสั่ง signed วางไว้ → ต้นฉบับที่มันแทน (ไล่ย้อนผ่านฉบับเซ็นรุ่นก่อน ๆ) · ไม่ใช่ หรือหาต้นฉบับไม่พบ = null
export function originalBehind(inboxDir, file) {
  let current = file
  for (const r of recordsFor(inboxDir, file)) {
    if (r.sha256 !== sha256(current)) continue
    if (!r.before) return null
    current = path.join(inboxDir, BEFORE_DIR, r.before)
    if (!fs.existsSync(current)) return null
  }
  return current === file ? null : current
}

// "1=…" "2@90=…" "3=-" → รายการต่อไฟล์ปลายทาง (คงลำดับหน้าตามที่เขียน)
export function parseTargets(pairs) {
  if (!pairs?.length) throw new Error('ต้องบอกปลายทางของแต่ละหน้า เช่น "1=ปี 2569/เดือน 12/ค่าเช่าอาคาร(ชำระเงินแล้ว)/INV….pdf"')
  const used = new Set()
  const targets = new Map()
  const skipped = []
  for (const pair of pairs) {
    const hit = /^(\d{1,3})(?:@(90|180|270))?=(.+)$/.exec(String(pair))
    if (!hit || Number(hit[1]) < 1) throw new Error(`อ่านปลายทางไม่ได้: ${pair}`)
    const page = Number(hit[1])
    if (used.has(page)) throw new Error(`ระบุหน้า ${page} ซ้ำ`)
    used.add(page)
    const rel = hit[3].trim()
    if (rel === '-') { skipped.push(page); continue }
    const key = path.normalize(rel)
    if (!targets.has(key)) targets.set(key, [])
    targets.get(key).push([page, Number(hit[2] || 0)])
  }
  if (!targets.size) throw new Error('ไม่มีหน้าไหนมีปลายทาง')
  return { used, skipped, targets: [...targets].map(([rel, pages]) => ({ rel, pages })) }
}

function checkTarget(rel, { expenseRoot, months }) {
  const dest = path.resolve(expenseRoot, rel)
  const dir = path.dirname(dest)
  const name = path.basename(dest)
  if (!inside(expenseRoot, dest) || !months.some((m) => inside(path.join(expenseRoot, m), dir))) throw new Error(`แทนได้เฉพาะไฟล์ในโฟลเดอร์รายการของเดือนนี้หรือเดือนก่อน: ${rel}`)
  if (path.relative(expenseRoot, dir).split(path.sep).some((part) => part.endsWith('+)'))) throw new Error(`โฟลเดอร์นี้ปิดแล้ว ไม่แตะ: ${rel}`)
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`ไม่มีโฟลเดอร์รายการนี้: ${rel}`)
  if (!SIGNED_NAME.test(name.normalize('NFC'))) throw new Error(`ไม่ใช่เอกสารชนิดที่ต้องเซ็น ไม่แทนไฟล์: ${name}`)
  const exists = fs.existsSync(dest)
  if (!exists && !NEW_NAME.test(name.normalize('NFC'))) throw new Error(`ไม่มีไฟล์เดิมชื่อนี้ในโฟลเดอร์: ${name}`)
  return { rel: path.relative(expenseRoot, dest), dest, name, exists }
}

const stampOf = (now) => new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '')

// กันสองงานวางฉบับเซ็นพร้อมกัน (แชตกับงานตามเวลา) · ล็อกค้างเกิน 10 นาที = งานก่อนล้มไปแล้ว
function takeLock(inboxDir) {
  const lock = path.join(inboxDir, '.signed.lock')
  try { if (Date.now() - fs.statSync(lock).mtimeMs > 10 * 60 * 1000) fs.rmSync(lock) } catch { /* ไม่มีล็อก */ }
  try { fs.closeSync(fs.openSync(lock, 'wx')) } catch { throw new Error('มีอีกงานกำลังวางฉบับเซ็นอยู่ ไม่ได้แตะไฟล์ใด ลองใหม่อีกครั้ง') }
  return () => fs.rmSync(lock, REMOVE)
}

// วางทับในจังหวะเดียว: เขียนเป็นไฟล์ข้าง ๆ ให้ครบก่อนแล้วเปลี่ยนชื่อทับ ชื่อเดิมจึงไม่มีช่วงที่ว่างหรือครึ่งไฟล์
function swapIn(from, dest) {
  const part = `${dest}.part`
  try {
    fs.copyFileSync(from, part)
    fs.renameSync(part, dest)
  } finally { fs.rmSync(part, { force: true }) }
}

export function placeSigned({ srcName, pairs, inboxDir, expenseRoot, months, now = new Date() }) {
  const base = path.basename(String(srcName || ''))
  const src = path.join(inboxDir, base)
  if (!base || !fs.existsSync(src) || !fs.statSync(src).isFile()) throw new Error(`ไม่พบไฟล์ในกล่องรับเอกสาร: ${base}`)
  if (!/\.(pdf|jpe?g|png)$/i.test(base)) throw new Error('ไฟล์ฉบับเซ็นต้องเป็น PDF หรือรูป jpg/png')
  const plan = parseTargets(pairs)

  const unlock = takeLock(inboxDir)
  let tmp = ''
  try {
    const targets = plan.targets.map((t) => ({ ...checkTarget(t.rel, { expenseRoot, months }), pages: t.pages }))
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'assetx-signed-'))
    let split
    try {
      split = runPython(SPLIT_PY, { src, out: tmp, targets: targets.map((t) => ({ pages: t.pages, olds: t.exists ? [t.dest, originalBehind(inboxDir, t.dest)].filter(Boolean) : [] })) })
    } catch { throw new Error('อ่านไฟล์สแกนหรือไฟล์เดิมไม่ได้ (ไฟล์เสีย มีรหัสผ่าน หรือรูปชนิดที่ไม่รองรับ) ไม่ได้แตะไฟล์ใด') }
    const beyond = [...plan.used].filter((p) => p > split.pages)
    if (beyond.length) throw new Error(`ไฟล์สแกนมี ${split.pages} หน้า ไม่มีหน้า ${beyond.join(', ')}`)
    const missing = Array.from({ length: split.pages }, (_, i) => i + 1).filter((p) => !plan.used.has(p))
    if (missing.length) throw new Error(`หน้า ${missing.join(', ')} ของไฟล์สแกนยังไม่มีปลายทาง (หน้าที่ไม่ใช้ให้ใส่ ${missing[0]}=-)`)
    split.made.forEach((made, i) => {
      if (made.same) throw new Error(`หน้า ${targets[i].pages.map(([p]) => p).join(', ')} เหมือนไฟล์เดิมทุกอย่าง (ยังไม่ได้เซ็น หรือส่งไฟล์เดิมซ้ำ): ${targets[i].rel}`)
      if (made.oldPages !== null && made.oldPages !== made.pages) throw new Error(`จำนวนหน้าไม่เท่าไฟล์เดิม (${made.pages} กับ ${made.oldPages}): ${targets[i].rel}`)
    })

    // เก็บสำเนาฉบับก่อนเซ็นให้ครบ → จดทะเบียน → วางทับทีละไฟล์ → ย้ายไฟล์สแกน
    // ไฟดับตรงไหนไฟล์ในโฟลเดอร์ก็ยังอยู่ครบและหาต้นฉบับเจอ · ล้มกลางทาง (เช่น ไฟล์เปิดค้าง) = คืนทุกไฟล์กลับที่เดิม
    const keepRoot = path.join(inboxDir, BEFORE_DIR)
    const steps = targets.map((t, i) => ({
      ...t, made: path.join(tmp, `${i}.pdf`), copied: false, placed: false,
      kept: t.exists ? path.join(keepRoot, path.dirname(t.rel), `${path.basename(t.name, '.pdf')} (${stampOf(now)}).pdf`) : null,
    }))
    const filed = path.join(inboxDir, FILED_DIR, base)
    const filedAs = fs.existsSync(filed) ? path.join(inboxDir, FILED_DIR, `${stampOf(now)} ${base}`) : filed
    try {
      for (const s of steps) {
        if (!s.kept) continue
        fs.mkdirSync(path.dirname(s.kept), { recursive: true })
        fs.copyFileSync(s.dest, s.kept, fs.constants.COPYFILE_EXCL)
        s.copied = true
        if (sha256(s.kept) !== sha256(s.dest)) throw new Error('เก็บสำเนาฉบับก่อนเซ็นไม่ครบ')
      }
      fs.mkdirSync(keepRoot, { recursive: true })
      fs.appendFileSync(path.join(keepRoot, LEDGER), steps.map((s) => `${JSON.stringify({ at: now.toISOString(), sha256: sha256(s.made), file: s.rel, before: s.kept && path.relative(keepRoot, s.kept) })}\n`).join(''))
      for (const s of steps) {
        if (!s.kept && fs.existsSync(s.dest)) throw new Error('มีไฟล์ชื่อนี้ขึ้นมาระหว่างทาง')
        swapIn(s.made, s.dest)
        s.placed = true
        if (sha256(s.dest) !== sha256(s.made)) throw new Error('วางไฟล์แล้วเนื้อไฟล์ไม่ตรง')
      }
      fs.mkdirSync(path.dirname(filedAs), { recursive: true })
      fs.renameSync(src, filedAs)
    } catch (error) {
      const stuck = steps.filter((s) => {
        if (!s.placed) { try { if (s.copied) fs.rmSync(s.kept) } catch { /* สำเนาที่เหลือค้างไม่มีผล */ } return false }
        try { if (s.kept) fs.renameSync(s.kept, s.dest); else fs.rmSync(s.dest); return false } catch { return true }
      }).length
      const why = String(error?.code || error?.message || error).slice(0, 80)
      throw new Error(stuck
        ? `วางฉบับเซ็นไม่ได้ และคืนไฟล์เดิมไม่ได้ ${stuck} ไฟล์ (ฉบับก่อนเซ็นอยู่ใน กล่องรับเอกสาร/${BEFORE_DIR}): ${why}`
        : `วางฉบับเซ็นไม่ได้ ไฟล์เดิมอยู่ครบ (อาจมีไฟล์เปิดค้างอยู่): ${why}`)
    }
    const lines = steps.map((s) => `${s.exists ? 'แทนฉบับเดิมด้วยฉบับเซ็นแล้ว' : 'วางฉบับเซ็นแล้ว'}: ${s.rel}`)
    if (plan.skipped.length) lines.push(`ไม่ได้ใช้หน้า ${plan.skipped.join(', ')} ถ้าไม่ใช่หน้าว่างต้องบอกในสรุป (ไฟล์สแกนเต็มอยู่ที่ ${FILED_DIR}/${path.basename(filedAs)})`)
    return lines
  } finally {
    // งานเสร็จหรือถูกปฏิเสธไปแล้ว ลบของชั่วคราวไม่ได้ก็ไม่เปลี่ยนผล
    for (const clean of [() => tmp && fs.rmSync(tmp, REMOVE), unlock]) { try { clean() } catch { /* เหลือค้างไม่มีผล */ } }
  }
}
