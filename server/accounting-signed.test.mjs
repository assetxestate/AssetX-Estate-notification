import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BEFORE_DIR, SIGNED_NAME, originalBehind, parseTargets, placeSigned, signedStates } from './accounting-signed.js'

const hasPython = (() => { try { execFileSync('python', ['-I', '-c', 'import pypdf, PIL'], { stdio: 'ignore' }); return true } catch { return false } })()
const needsPython = { skip: !hasPython && 'ไม่มี python + pypdf + Pillow' }
// เลขเอกสาร เดือน และยอดในไฟล์นี้สมมติทั้งหมด (รีโปสาธารณะ ห้ามใช้ของจริง)
const MONTH = path.join('ปี 2574', 'เดือน 1')
const OLD_MONTH = path.join('ปี 2573', 'เดือน 10')
const RENT = path.join(MONTH, 'ค่าเช่าอาคาร(ชำระเงินแล้ว)')
const POST = path.join(MONTH, 'ค่าจัดส่งเอกสาร(ชำระเงินแล้ว)')
const CLOSED = path.join(MONTH, 'ค่า ภงด.1,3,53(ชำระเงินแล้ว+)')
const INV = 'INV2031010001_ค่าเช่าอาคาร_ใบแจ้งหนี้.pdf'
const RE = 'RE2031010001_ค่าเช่าอาคาร_ใบเสร็จรับเงิน.pdf'
const FORM = 'ใบขออนุมัติเบิกเงิน.pdf'
const WHT = 'หนังสือรับรองหัก ณ ที่จ่าย.pdf'

// PDF หนึ่งหน้าที่มีตัวอักษรจริง (แทนไฟล์จากโปรแกรม ยังไม่เซ็น)
function textPdf(text) {
  const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const at = objects.map((body, i) => { const start = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return start })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`
  return `${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
}

const py = (code, ...args) => execFileSync('python', ['-I', '-c', `import io,json,sys\nfrom PIL import Image\nfrom pypdf import PdfReader,PdfWriter\nfrom pypdf.generic import *\nImage.init()\n${code}`, ...args.map(String)], { encoding: 'utf8' })

// ไฟล์สแกนจำลอง: หน้าละหนึ่งรูป ไม่มีตัวอักษร · นามสกุลรูป = รูปถ่ายใบเดียว
const makeScan = (file, shades) => py(
  'ims=[Image.new("RGB",(620,877),(int(s),200,200)) for s in sys.argv[2:]]\nims[0].save(sys.argv[1],**({"save_all":True,"append_images":ims[1:]} if sys.argv[1].endswith(".pdf") else {}))',
  file, ...shades)
// แอปสแกนที่ฝังตัวอักษร: รูปเต็มหน้า แล้ววางเนื้อหน้าของอีกไฟล์ทับ
const makeOcrScan = (file, textFile) => py(
  'b=io.BytesIO()\nImage.new("RGB",(595,842),(90,200,200)).save(b,"PDF")\nw=PdfWriter()\nw.add_page(PdfReader(b).pages[0])\nw.pages[0].merge_page(PdfReader(sys.argv[1]).pages[0])\nw.write(sys.argv[2])',
  textFile, file)

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'signed-test-'))
  const inboxDir = path.join(root, 'กล่อง')
  const expenseRoot = path.join(root, 'รายการ')
  for (const dir of [RENT, POST, CLOSED, path.join(OLD_MONTH, 'ค่าเช่าอาคาร(ชำระเงินแล้ว)')]) fs.mkdirSync(path.join(expenseRoot, dir), { recursive: true })
  fs.mkdirSync(inboxDir)
  const put = (rel, text) => fs.writeFileSync(path.join(expenseRoot, rel), textPdf(text))
  put(path.join(RENT, INV), 'INV2031010001 1,234.00')
  put(path.join(RENT, RE), 'RE2031010001 1,234.00')
  put(path.join(POST, FORM), '000002')
  put(path.join(POST, 'สลิปการโอนเงิน.pdf'), 'slip')
  put(path.join(CLOSED, FORM), 'closed')
  put(path.join(OLD_MONTH, 'ค่าเช่าอาคาร(ชำระเงินแล้ว)', INV), 'old month')
  const listing = () => fs.readdirSync(expenseRoot, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => { const full = path.join(e.parentPath, e.name); return `${path.relative(expenseRoot, full)}|${fs.readFileSync(full).toString('base64')}` }).sort()
  return {
    inboxDir, listing,
    at: (rel) => path.join(expenseRoot, rel),
    inbox: (name) => path.join(inboxDir, name),
    place: (srcName, pairs, now) => placeSigned({ srcName, pairs, inboxDir, expenseRoot, months: [MONTH], ...(now ? { now: new Date(now) } : {}) }),
    clean: () => fs.rmSync(root, { recursive: true, force: true }),
  }
}
const withSetup = (run) => () => { const s = setup(); try { run(s) } finally { s.clean() } }

test('อ่านปลายทางทีละหน้า: หมุน ข้ามหน้าว่าง และหลายหน้าต่อไฟล์', () => {
  const plan = parseTargets(['1=a/x.pdf', '3@90=a/x.pdf', '2=-'])
  assert.deepEqual(plan.targets, [{ rel: path.normalize('a/x.pdf'), pages: [[1, 0], [3, 90]] }])
  assert.deepEqual(plan.skipped, [2])
  for (const bad of [[], ['x.pdf'], ['0=a.pdf'], ['1@45=a.pdf'], ['1=a.pdf', '1=b.pdf'], ['1=-']]) assert.throws(() => parseTargets(bad))
})

test('ชื่อไฟล์ที่แทนได้คือเอกสารที่ต้องเซ็นเท่านั้น', () => {
  for (const ok of [INV, RE, FORM, WHT]) assert.ok(SIGNED_NAME.test(ok), ok)
  for (const no of ['สลิปการโอนเงิน.pdf', 'EXP2031010006_ค่าเช่าอาคาร.pdf', 'รายละเอียด และหลักฐานการจ่ายชำระเงิน.pdf', 'ใบเสร็จรับเงิน.pdf', 'RE7401001_ค่าทำบัญชี.pdf', 'ใบขออนุมัติเบิกเงิน.docx']) assert.ok(!SIGNED_NAME.test(no), no)
})

test('ปลายทางที่ไม่ได้รับอนุญาตถูกปฏิเสธโดยไม่แตะไฟล์ใด', withSetup((s) => {
  fs.writeFileSync(s.inbox('scan.pdf'), textPdf('scan'))
  const before = s.listing()
  const cases = [
    ['../นอก/ใบขออนุมัติเบิกเงิน.pdf', /เดือนนี้หรือเดือนก่อน/],
    [path.join(OLD_MONTH, 'ค่าเช่าอาคาร(ชำระเงินแล้ว)', INV), /เดือนนี้หรือเดือนก่อน/],
    [path.join(MONTH, FORM), /เดือนนี้หรือเดือนก่อน/],
    [path.join(CLOSED, FORM), /ปิดแล้ว/],
    [path.join(MONTH, 'ไม่มีโฟลเดอร์นี้', FORM), /ไม่มีโฟลเดอร์/],
    [path.join(POST, 'สลิปการโอนเงิน.pdf'), /ไม่ใช่เอกสารชนิดที่ต้องเซ็น/],
    [path.join(POST, INV), /ไม่มีไฟล์เดิม/],
  ]
  for (const [rel, why] of cases) assert.throws(() => s.place('scan.pdf', [`1=${rel}`]), why, rel)
  assert.throws(() => s.place('ไม่มี.pdf', [`1=${path.join(RENT, INV)}`]), /ไม่พบไฟล์/)
  assert.deepEqual(s.listing(), before)
  assert.deepEqual(fs.readdirSync(s.inboxDir), ['scan.pdf']) // ไม่มีล็อกหรือโฟลเดอร์เหลือค้าง
}))

test('สแกนไฟล์เดียวหลายเอกสาร: แทนไฟล์เดิมชื่อเดิม เก็บฉบับก่อนเซ็นไว้ และรู้ว่าไฟล์ไหนแทนฉบับไหน', needsPython, withSetup((s) => {
  const unsigned = fs.readFileSync(s.at(path.join(RENT, INV)))
  const count = s.listing().length
  makeScan(s.inbox('scan.pdf'), [10, 20, 30, 40])
  const lines = s.place('scan.pdf', [`1=${path.join(RENT, INV)}`, `2@90=${path.join(RENT, RE)}`, '3=-', `4=${path.join(RENT, WHT)}`])
  assert.equal(lines.length, 4)
  assert.match(lines[3], /ไม่ได้ใช้หน้า 3 .*จัดแล้ว\/scan\.pdf/)
  assert.equal(s.listing().length, count + 1) // เพิ่มเฉพาะหนังสือรับรองที่ไม่เคยมีไฟล์ · ใบแจ้งหนี้/ใบเสร็จไม่มีไฟล์ที่สอง
  assert.deepEqual(signedStates(s.inboxDir, [INV, RE, WHT].map((n) => s.at(path.join(RENT, n)))), ['placed', 'placed', 'placed'])
  assert.deepEqual([INV, RE].map((n) => py('print(PdfReader(sys.argv[1]).pages[0].rotation)', s.at(path.join(RENT, n))).trim()), ['0', '90'])
  assert.deepEqual(signedStates(s.inboxDir, [s.at(path.join(POST, FORM))]), ['program'])
  const kept = originalBehind(s.inboxDir, s.at(path.join(RENT, INV)))
  assert.ok(kept.includes(BEFORE_DIR))
  assert.deepEqual(fs.readFileSync(kept), unsigned)
  assert.equal(originalBehind(s.inboxDir, s.at(path.join(RENT, WHT))), null) // ไม่เคยมีต้นฉบับ
  assert.equal(originalBehind(s.inboxDir, s.at(path.join(POST, FORM))), null) // ยังไม่ถูกแทน
  assert.ok(!fs.existsSync(s.inbox('scan.pdf')) && fs.existsSync(path.join(s.inboxDir, 'จัดแล้ว', 'scan.pdf')))
  assert.ok(!fs.existsSync(s.inbox('.signed.lock')))
}))

test('ส่งไฟล์ที่ยังไม่เซ็นกลับมา · หน้าไม่ครบ · จำนวนหน้าไม่เท่าเดิม = ไม่แทน', needsPython, withSetup((s) => {
  const before = s.listing()
  fs.copyFileSync(s.at(path.join(RENT, INV)), s.inbox('same.pdf'))
  assert.throws(() => s.place('same.pdf', [`1=${path.join(RENT, INV)}`]), /ยังไม่ได้เซ็น/)
  makeScan(s.inbox('two.pdf'), [10, 20])
  assert.throws(() => s.place('two.pdf', [`1=${path.join(RENT, INV)}`]), /หน้า 2 .*ยังไม่มีปลายทาง/)
  assert.throws(() => s.place('two.pdf', [`1=${path.join(RENT, INV)}`, `2=${path.join(RENT, INV)}`]), /จำนวนหน้าไม่เท่า/)
  assert.throws(() => s.place('two.pdf', [`1=${path.join(RENT, INV)}`, '2=-', `3=${path.join(RENT, RE)}`]), /ไม่มีหน้า 3/)
  fs.writeFileSync(s.inbox('broken.pdf'), 'ไม่ใช่ pdf')
  assert.throws(() => s.place('broken.pdf', [`1=${path.join(RENT, INV)}`]), /อ่านไฟล์สแกน/)
  assert.deepEqual(s.listing(), before)
  assert.ok(!fs.existsSync(path.join(s.inboxDir, BEFORE_DIR)))
}))

test('ต้นฉบับที่ยังไม่เซ็นถูกส่งมาอีกหลังได้ฉบับเซ็นแล้ว = ไม่ทับฉบับเซ็น', needsPython, withSetup((s) => {
  const target = path.join(POST, FORM)
  fs.copyFileSync(s.at(target), s.inbox('unsigned.pdf'))
  makeScan(s.inbox('scan.pdf'), [10])
  s.place('scan.pdf', [`1=${target}`])
  const signed = fs.readFileSync(s.at(target))
  assert.throws(() => s.place('unsigned.pdf', [`1=${target}`]), /ยังไม่ได้เซ็น/)
  assert.deepEqual(fs.readFileSync(s.at(target)), signed)
}))

test('รูปถ่ายกลายเป็น PDF ชื่อเดิม · ฉบับล่าสุดชนะ ฉบับก่อนหน้าอยู่ครบ และส่งฉบับ 1 → 2 → 1 ก็ยังหาต้นฉบับเจอ', needsPython, withSetup((s) => {
  const target = path.join(POST, FORM)
  makeScan(s.inbox('photo.jpg'), [50])
  s.place('photo.jpg', [`1=${target}`], '2026-12-27T03:00:00Z')
  const first = fs.readFileSync(s.at(target))
  assert.equal(first.subarray(0, 5).toString(), '%PDF-')
  fs.copyFileSync(path.join(s.inboxDir, 'จัดแล้ว', 'photo.jpg'), s.inbox('again.jpg'))
  assert.throws(() => s.place('again.jpg', [`1=${target}`]), /ส่งไฟล์เดิมซ้ำ/)
  makeScan(s.inbox('photo.jpg'), [90])
  s.place('photo.jpg', [`1=${target}`], '2026-12-28T03:00:00Z')
  assert.notDeepEqual(fs.readFileSync(s.at(target)), first)
  const kept = fs.readdirSync(path.join(s.inboxDir, BEFORE_DIR, POST)).sort()
  assert.equal(kept.length, 2)
  assert.deepEqual(fs.readFileSync(path.join(s.inboxDir, BEFORE_DIR, POST, kept[1])), first)
  assert.equal(fs.readdirSync(path.join(s.inboxDir, 'จัดแล้ว')).length, 2) // ชื่อซ้ำไม่ทับของเดิม
  s.place('again.jpg', [`1=${target}`], '2026-12-29T03:00:00Z')
  assert.equal(fs.readFileSync(originalBehind(s.inboxDir, s.at(target)), 'latin1'), textPdf('000002'))
}))

test('สแกนใบเดียวกันวางผิดเดือนแล้ววางใหม่ = แต่ละใบยังชี้ต้นฉบับของตัวเอง · โฟลเดอร์เปลี่ยนสถานะแล้วยังหาเจอ', needsPython, withSetup((s) => {
  const other = path.join(MONTH, 'ค่าโทรศัพท์(รอชำระเงิน)')
  fs.mkdirSync(s.at(other))
  fs.writeFileSync(s.at(path.join(other, FORM)), textPdf('000003'))
  for (const [i, rel] of [path.join(POST, FORM), path.join(other, FORM)].entries()) {
    makeScan(s.inbox('scan.pdf'), [10])
    s.place('scan.pdf', [`1=${rel}`], `2026-12-2${i + 1}T03:00:00Z`)
  }
  assert.equal(fs.readFileSync(originalBehind(s.inboxDir, s.at(path.join(POST, FORM))), 'latin1'), textPdf('000002'))
  const paid = path.join(MONTH, 'ค่าโทรศัพท์(ชำระเงินแล้ว)')
  fs.renameSync(s.at(other), s.at(paid))
  assert.equal(fs.readFileSync(originalBehind(s.inboxDir, s.at(path.join(paid, FORM))), 'latin1'), textPdf('000003'))
}))

test('ล้มกลางทาง = ทุกไฟล์กลับเป็นเหมือนเดิม ไฟล์สแกนยังอยู่ในกล่อง และสั่งใหม่ได้', needsPython, withSetup((s) => {
  const before = s.listing()
  const pairs = [`1=${path.join(RENT, INV)}`, `2=${path.join(POST, FORM)}`]
  makeScan(s.inbox('scan.pdf'), [10, 20])
  // ไฟล์ขวางที่เก็บฉบับก่อนเซ็นของรายการที่สอง
  fs.mkdirSync(path.join(s.inboxDir, BEFORE_DIR, MONTH), { recursive: true })
  fs.writeFileSync(path.join(s.inboxDir, BEFORE_DIR, POST), 'ขวาง')
  assert.throws(() => s.place('scan.pdf', pairs), /ไฟล์เดิมอยู่ครบ/)
  assert.deepEqual(s.listing(), before)
  fs.rmSync(path.join(s.inboxDir, BEFORE_DIR, POST))
  // ย้ายไฟล์สแกนไม่ได้ (ขั้นสุดท้าย) หลังวางครบทุกไฟล์แล้ว
  fs.writeFileSync(path.join(s.inboxDir, 'จัดแล้ว'), 'ขวาง')
  assert.throws(() => s.place('scan.pdf', pairs), /ไฟล์เดิมอยู่ครบ/)
  assert.deepEqual(s.listing(), before)
  assert.ok(fs.existsSync(s.inbox('scan.pdf')))
  fs.rmSync(path.join(s.inboxDir, 'จัดแล้ว'))
  assert.equal(s.place('scan.pdf', pairs).length, 2)
  assert.equal(fs.readFileSync(originalBehind(s.inboxDir, s.at(path.join(POST, FORM))), 'latin1'), textPdf('000002'))
}))

test('มีอีกงานวางอยู่ = ไม่แตะไฟล์ใด · ล็อกที่ค้างจากงานที่ล้มไปแล้วไม่กันตลอดไป', needsPython, withSetup((s) => {
  const before = s.listing()
  makeScan(s.inbox('scan.pdf'), [10])
  fs.writeFileSync(s.inbox('.signed.lock'), '')
  assert.throws(() => s.place('scan.pdf', [`1=${path.join(POST, FORM)}`]), /มีอีกงานกำลังวาง/)
  assert.deepEqual(s.listing(), before)
  assert.ok(fs.existsSync(s.inbox('.signed.lock'))) // ล็อกของอีกงานไม่ถูกลบ
  const old = new Date(Date.now() - 11 * 60 * 1000)
  fs.utimesSync(s.inbox('.signed.lock'), old, old)
  assert.equal(s.place('scan.pdf', [`1=${path.join(POST, FORM)}`]).length, 1)
}))

test('PDF ทั้งไฟล์ของใบเดียว = คัดลอกตรง ๆ · แอปที่ใช้รายการรูปร่วมกันทุกหน้า = แต่ละใบมีแค่รูปของตัวเอง', needsPython, withSetup((s) => {
  makeScan(s.inbox('one.pdf'), [10])
  const sent = fs.readFileSync(s.inbox('one.pdf'))
  s.place('one.pdf', [`1=${path.join(RENT, INV)}`])
  assert.deepEqual(fs.readFileSync(s.at(path.join(RENT, INV))), sent)

  makeScan(s.inbox('shared.pdf'), [60, 70])
  py(`r=PdfReader(io.BytesIO(open(sys.argv[1],"rb").read()))
w=PdfWriter(clone_from=r)
pool=DictionaryObject()
for i,p in enumerate(w.pages):
    name=NameObject("/Pic%d"%i)
    pool[name]=p["/Resources"]["/XObject"].raw_get("/image")
    body=DecodedStreamObject()
    body.set_data(b"q 595 0 0 842 0 0 cm /Pic%d Do Q"%i)
    p[NameObject("/Contents")]=w._add_object(body)
both=w._add_object(DictionaryObject({NameObject("/XObject"):pool}))
for p in w.pages: p[NameObject("/Resources")]=both
w.write(sys.argv[1])`, s.inbox('shared.pdf'))
  s.place('shared.pdf', [`1=${path.join(RENT, RE)}`, `2=${path.join(POST, FORM)}`])
  const names = (rel) => py('print(json.dumps(sorted(PdfReader(sys.argv[1]).pages[0]["/Resources"]["/XObject"])), sum(1 for o in PdfReader(sys.argv[1]).xref[0]))', s.at(rel)).trim().split(' ')[0]
  assert.equal(names(path.join(RENT, RE)), '["/Pic0"]')
  assert.equal(names(path.join(POST, FORM)), '["/Pic1"]')
}))

test('รูป PNG พื้นโปร่งใสได้พื้นขาว ไม่ใช่หน้าดำ · รูป 16 บิตที่แปลงไม่ได้ = ไม่แทน', needsPython, withSetup((s) => {
  const target = path.join(POST, FORM)
  py('Image.new("I;16",(60,80)).save(sys.argv[1])', s.inbox('deep.png'))
  assert.throws(() => s.place('deep.png', [`1=${target}`]), /รูปชนิดที่ไม่รองรับ/)
  py('im=Image.new("RGBA",(60,80),(0,0,0,0))\nim.paste((0,0,0,255),(0,0,60,8))\nim.save(sys.argv[1])', s.inbox('ink.png'))
  s.place('ink.png', [`1=${target}`])
  const shade = Number(py('im=PdfReader(sys.argv[1]).pages[0].images[0].image.convert("L")\nprint(im.getpixel((30,60)))', s.at(target)))
  assert.ok(shade > 250, `พื้นกระดาษต้องขาว ได้ ${shade}`)
}))

test('เซ็นในแอปบนไฟล์เดิมนับเป็นฉบับเซ็น · รูปถ่ายที่มือถือจดทิศไว้ได้หน้าตั้งตรง', needsPython, withSetup((s) => {
  const [form, invoice] = [path.join(POST, FORM), path.join(RENT, INV)]
  py(`w=PdfWriter(clone_from=PdfReader(sys.argv[1]))
line=ArrayObject([NumberObject(n) for n in (90,80,200,120)])
ink=DictionaryObject({NameObject("/Type"):NameObject("/Annot"),NameObject("/Subtype"):NameObject("/Ink"),NameObject("/Rect"):line,NameObject("/InkList"):ArrayObject([line])})
w.pages[0][NameObject("/Annots")]=ArrayObject([w._add_object(ink)])
w.write(sys.argv[2])`, s.at(form), s.inbox('ink.pdf'))
  s.place('ink.pdf', [`1=${form}`])
  assert.deepEqual(signedStates(s.inboxDir, [s.at(form)]), ['placed'])
  py('im=Image.new("RGB",(400,300),(9,9,9))\nex=Image.Exif()\nex[0x0112]=6\nim.save(sys.argv[1],exif=ex)', s.inbox('phone.jpg'))
  s.place('phone.jpg', [`1=${invoice}`])
  assert.equal(py('b=PdfReader(sys.argv[1]).pages[0].mediabox\nprint(b.height>b.width)', s.at(invoice)).trim(), 'True')
}))

test('รูปสแกนที่ซ้อนอยู่ในฟอร์ม: แยกหน้าแล้วรูปยังอยู่ และฉบับใหม่ไม่ถูกมองว่าเหมือนฉบับเก่า', needsPython, withSetup((s) => {
  const target = path.join(POST, FORM)
  for (const [day, shade] of [[1, 10], [2, 90]]) {
    makeScan(s.inbox('nested.pdf'), [shade, 200])
    py(`w=PdfWriter(clone_from=PdfReader(io.BytesIO(open(sys.argv[1],"rb").read())))
for p in w.pages:
    form=DecodedStreamObject()
    form.set_data(b"q 595 0 0 842 0 0 cm /image Do Q")
    form.update({NameObject("/Type"):NameObject("/XObject"),NameObject("/Subtype"):NameObject("/Form"),NameObject("/BBox"):ArrayObject([NumberObject(n) for n in (0,0,595,842)])})
    p["/Resources"]["/XObject"][NameObject("/Fm0")]=w._add_object(form)
    body=DecodedStreamObject()
    body.set_data(b"/Fm0 Do")
    p[NameObject("/Contents")]=w._add_object(body)
w.write(sys.argv[1])`, s.inbox('nested.pdf'))
    s.place('nested.pdf', [`1=${target}`, '2=-'], `2026-12-2${day}T03:00:00Z`)
    const seen = py('p=PdfReader(sys.argv[1]).pages[0]\nprint(p["/Resources"]["/XObject"]["/image"].decode_as_image().getpixel((9,9))[0])', s.at(target))
    assert.ok(Math.abs(Number(seen) - shade) < 6, `ต้องเป็นรูปของฉบับที่ ${day}`)
  }
}))

test('ตราลายเซ็นแบบ annotation ที่ยืมรูปจากรายการของหน้า: แยกหน้าแล้วรูปยังอยู่', needsPython, withSetup((s) => {
  const target = path.join(POST, FORM)
  makeScan(s.inbox('stamp.pdf'), [10, 60])
  py(`w=PdfWriter(clone_from=PdfReader(io.BytesIO(open(sys.argv[1],"rb").read())))
pages=w.pages
pages[0]["/Resources"]["/XObject"][NameObject("/Sign")]=pages[1]["/Resources"]["/XObject"].raw_get("/image")
box=ArrayObject([NumberObject(n) for n in (0,0,90,40)])
look=DecodedStreamObject()
look.set_data(b"q 90 0 0 40 0 0 cm /Sign Do Q")
look.update({NameObject("/Type"):NameObject("/XObject"),NameObject("/Subtype"):NameObject("/Form"),NameObject("/BBox"):box})
stamp=DictionaryObject({NameObject("/Type"):NameObject("/Annot"),NameObject("/Subtype"):NameObject("/Stamp"),NameObject("/Rect"):box,NameObject("/AP"):DictionaryObject({NameObject("/N"):w._add_object(look)})})
pages[0][NameObject("/Annots")]=ArrayObject([w._add_object(stamp)])
w.write(sys.argv[1])`, s.inbox('stamp.pdf'))
  s.place('stamp.pdf', [`1=${target}`, '2=-'])
  assert.equal(py('print(sorted(PdfReader(sys.argv[1]).pages[0]["/Resources"]["/XObject"]))', s.at(target)).trim(), "['/Sign', '/image']")
}))

test('ป้ายฉบับสแกน: สแกนที่ฝังตัวอักษรนับเป็นสแกน · ไฟล์จากโปรแกรมที่มีรูปเล็กไม่นับ แม้รูปซ้อนอยู่ในฟอร์มที่ย่อขนาด', needsPython, withSetup((s) => {
  const form = s.at(path.join(POST, FORM))
  const program = s.at(path.join(RENT, INV))
  py(`b=io.BytesIO()
Image.new("RGB",(100,100),(20,20,200)).save(b,"PDF")
w=PdfWriter(clone_from=PdfReader(sys.argv[1]))
pic=PdfReader(b).pages[0]["/Resources"]["/XObject"].raw_get("/image").get_object().clone(w)
seal=DecodedStreamObject()
seal.set_data(b"q 590 0 0 840 0 0 cm /Im0 Do Q")
seal.update({NameObject("/Type"):NameObject("/XObject"),NameObject("/Subtype"):NameObject("/Form"),NameObject("/BBox"):ArrayObject([NumberObject(n) for n in (0,0,590,840)]),NameObject("/Resources"):DictionaryObject({NameObject("/XObject"):DictionaryObject({NameObject("/Im0"):pic.indirect_reference})})})
p=w.pages[0]
p["/Resources"][NameObject("/XObject")]=DictionaryObject({NameObject("/Seal"):w._add_object(seal),NameObject("/Im0"):pic.indirect_reference})
body=DecodedStreamObject()
body.set_data(p.get_contents().get_data()+b" q 0.1 0 0 0.1 400 60 cm /Seal Do Q")
p[NameObject("/Contents")]=w._add_object(body)
w.write(sys.argv[2])`, program, program)
  makeOcrScan(form, program)
  assert.deepEqual(signedStates(s.inboxDir, [form, program]), ['scan', 'program'])
}))

// เครื่องมือออกใบเสร็จจำลอง: พิมพ์ยอดตามที่ถูกสั่งแบบเดียวกับของจริง (ยอดจ่ายอยู่ท้ายสุด · ค่าเช่ามียอดเต็มและภาษีที่หักอยู่ในใบด้วย)
const RENT_FIGURES = '1,300.00 66.00 1,234.00'
const FAKE_TOOL = `const fs = require('fs'), path = require('path')
const textPdf = ${textPdf}
const a = {}
for (let i = 2; i < process.argv.length; i += 2) a[process.argv[i]] = process.argv[i + 1]
const rent = a['--rent-pay'], no = a['--month'].replace('-', '') + (rent ? '0001' : '0002')
const [water, electric] = [Number(a['--water']), Number(a['--electric'])]
const figures = rent ? '${RENT_FIGURES}' : [water, electric, water + electric].map((n) => n.toLocaleString('en-US', { minimumFractionDigits: 2 })).join(' ')
const date = (rent || a['--utility-pay']).split('-').reverse().join('/')
fs.writeFileSync(path.join(a['--out'], 'RE' + no + '_x_ใบเสร็จรับเงิน.pdf'), textPdf('RE' + no + ' INV' + no + ' ' + date + ' ' + figures))
`

// ด่านเทียบยอดของ landlord-receipt ห้ามผ่อน: ตรวจผ่านคำสั่งจริงในโฟลเดอร์จำลอง
test('คำสั่งจริง: ป้ายใน scan · เดือนเก่าไม่แตะ · ใบเสร็จผู้ให้เช่าออกเฉพาะเมื่อสลิปเท่ายอดจ่าย ทั้งก่อนและหลังใบแจ้งหนี้กลายเป็นฉบับเซ็น', needsPython, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'signed-test-'))
  try {
    const thai = new Date(Date.now() + 7 * 3600 * 1000)
    const day = thai.toISOString().slice(0, 10)
    const ym = day.slice(0, 7).replace('-', '')
    const month = (back) => { const d = new Date(Date.UTC(thai.getUTCFullYear(), thai.getUTCMonth() - back, 1)); return path.join(`ปี ${d.getUTCFullYear() + 543}`, `เดือน ${d.getUTCMonth() + 1}`) }
    const [rent, utility] = ['ค่าเช่าอาคาร', 'ค่าน้ำ+ค่าไฟ'].map((n) => path.join(month(0), `${n}(รอชำระเงิน)`))
    const old = path.join(month(2), 'ค่าเช่าอาคาร(ชำระเงินแล้ว)')
    const [rentInv, utilityInv] = [`INV${ym}0001_ค่าเช่าอาคาร_ใบแจ้งหนี้.pdf`, `INV${ym}0002_ค่าน้ำ+ค่าไฟ_ใบแจ้งหนี้.pdf`]
    const inboxDir = path.join(root, 'กล่องรับเอกสาร')
    const tools = path.join(root, 'เครื่องมือบัญชี')
    const temp = path.join(root, 'temp')
    const at = (...parts) => path.join(root, 'เอกสารบัญชี', 'รายการค่าใช้จ่าย และการชำระเงิน', ...parts)
    for (const dir of [inboxDir, tools, temp, at(rent), at(utility), at(old)]) fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(tools, 'make-landlord-docs.cjs'), FAKE_TOOL)
    fs.writeFileSync(at(rent, rentInv), textPdf(RENT_FIGURES))
    fs.writeFileSync(at(old, rentInv), textPdf(RENT_FIGURES))
    fs.writeFileSync(at(utility, utilityInv), textPdf('234.00 1,000.00 1,234.00'))
    const run = (...args) => {
      const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'accounting-daily.mjs'), ...args],
        { env: { ...process.env, ACCOUNTING_ROOT_DIR: root, ACCOUNTING_INBOX_DIR: inboxDir, TEMP: temp, TMP: temp, TMPDIR: temp }, encoding: 'utf8' })
      return `${r.status} ${r.stdout}${r.stderr}`
    }
    const send = (item, name, ...shades) => { makeScan(path.join(inboxDir, 'scan.pdf'), shades); return run('signed', 'scan.pdf', `1=${item}/${name}`) }
    const label = (name) => run('scan').split('\n').find((l) => l.includes(name)).split(' KB)')[1].trim()

    const refused = () => {
      for (const wrong of ['999.00', '234.00', '1300.00', '66.00']) assert.match(run('landlord-receipt', rent, 'rent', day, wrong), /^1 ยอดไม่ตรง/, wrong) // ท้ายของ 1,234.00 · ยอดก่อนหักภาษี · ภาษีที่หัก
    }
    assert.equal(label(rentInv), '· ยังไม่ใช่ฉบับสแกน')
    refused()
    assert.match(send(old, rentInv, 10), /^1 .*เดือนนี้หรือเดือนก่อน/)
    assert.match(send(rent, rentInv, 10), /^0 แทนฉบับเดิม/)
    assert.equal(label(rentInv), '· ได้ฉบับเซ็นแล้ว')
    refused()
    assert.match(run('landlord-receipt', rent, 'rent', day, '1234.00'), /^0 ออกใบเสร็จรับเงินแล้ว/)
    const paid = rent.replace('(รอชำระเงิน)', '(ชำระเงินแล้ว)')
    assert.deepEqual(fs.readdirSync(at(paid)).sort(), [rentInv, `RE${ym}0001_x_ใบเสร็จรับเงิน.pdf`])
    fs.rmSync(at(paid, `RE${ym}0001_x_ใบเสร็จรับเงิน.pdf`))

    const split = (water, electric) => run('landlord-receipt', utility, 'utility', day, '1234.00', water, electric)
    assert.match(split('235.00', '999.00'), /^1 ยอดไม่ตรง/)
    assert.match(split('1000.00', '234.00'), /^1 ค่าน้ำกับค่าไฟสลับช่อง/)
    assert.deepEqual(fs.readdirSync(at(utility)), [utilityInv])
    assert.match(split('234.00', '1000.00'), /^0 ออกใบเสร็จรับเงินแล้ว/)

    // ฉบับที่มาแทนอ่านตัวเลขได้และบอกยอดอื่น → ไม่ผ่านทั้งสองยอด · เจ้าของบันทึกสแกนทับเอง ไม่มีในทะเบียน → บอกเหตุผลตรง ๆ
    fs.writeFileSync(path.join(inboxDir, 'other.pdf'), textPdf('2,345.00'))
    assert.match(run('signed', 'other.pdf', `1=${paid}/${rentInv}`), /^0 แทนฉบับเดิม/)
    for (const amount of ['1234.00', '2345.00']) assert.match(run('landlord-receipt', paid, 'rent', day, amount), /^1 ยอดไม่ตรง/, amount)
    makeScan(at(paid, rentInv), [77])
    assert.equal(label(rentInv), '· ฉบับสแกน ยังไม่ได้ตรวจลายเซ็น')
    assert.match(run('landlord-receipt', paid, 'rent', day, '1234.00'), /^1 .*ไม่มีต้นฉบับให้ตรวจยอด/)
    // เครื่องมือพิมพ์ยอดไม่ตรงกับใบแจ้งหนี้ → ไม่วางใบเสร็จ
    fs.writeFileSync(at(paid, rentInv), textPdf('corrected 2,345.00'))
    assert.match(run('landlord-receipt', paid, 'rent', day, '2345.00'), /^1 ใบเสร็จที่ได้ไม่ตรง/)
    assert.deepEqual(fs.readdirSync(at(paid)), [rentInv])
    assert.deepEqual(fs.readdirSync(temp), []) // ถูกปฏิเสธกลางทางก็ไม่ทิ้งไฟล์ชั่วคราว
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
