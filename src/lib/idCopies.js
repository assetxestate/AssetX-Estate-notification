// สำเนาบัตรประชาชนและทะเบียนบ้านที่แนบกับ ท.ด.21 พร้อมข้อความรับรองสำเนา (ลายน้ำเอียง) จากข้อมูลในแฟ้ม
// เจ้าของขอ 25 ธ.ค. 2569: เดิมต้องแก้ลายน้ำใน Acrobat ทีละไฟล์ให้ตรงเลขโฉนด สำนักงานที่ดิน และวันที่ของแต่ละงาน
// ถ้อยคำ ลำดับบรรทัด และการจัดวางตามแบบที่เจ้าของส่งมา: AngsanaUPC หนาเอียง 14 pt · เอียง 30 องศา · ทึบ 45% · กลางหน้า ต่ำลง 0.2 นิ้ว
// ไฟล์ทำงานในเบราว์เซอร์ของเครื่องที่เปิดหน้าเท่านั้น ไม่ส่งขึ้นระบบและไม่เก็บ · ช่องลงชื่อเว้นว่างให้เซ็นด้วยมือเสมอ
import { filledDeeds } from './landDocs.js'
import { lenderSigner } from './landDocsMortgage.js'
import { cleanText, parseIsoDate } from './thaiDocText.js'
import { PdfError, buildStampedPdf, openPdf } from './pdfStamp.js'

export const COPY_PEOPLE = Object.freeze({ grantor: 'ผู้มอบอำนาจ', attorney: 'ผู้รับมอบอำนาจ' })
// ผู้มอบอำนาจใน ท.ด.21: ขายฝาก = ผู้ซื้อฝาก · จำนอง = ผู้ให้กู้ (บริษัท = กรรมการผู้ลงนามแทน)
export const copyPerson = (c, key) => (key === 'grantor' ? (c.kind === 'mortgage' ? lenderSigner(c) : c.buyer) : c.poa.attorney)
export const copyFileName = (key) => `สำเนาบัตรและทะเบียนบ้าน ${COPY_PEOPLE[key]}.pdf`

// ---------- ข้อความ ----------

export function certifyText(c, key) {
  const person = copyPerson(c, key)
  const date = parseIsoDate(c.contract.signDate)
  const two = (n) => String(n).padStart(2, '0')
  const office = cleanText(c.contract.landOffice, 160)
  return {
    // ชุดจำนองใช้ถ้อยคำตามสำเนาของงานจำนองที่เจ้าของทำจริง
    purpose: c.kind === 'mortgage'
      ? 'สำเนาเอกสารฉบับนี้ใช้เป็นเอกสารประกอบดำเนินการจำนองโฉนดที่ดินเลขที่'
      : 'สำเนาเอกสารฉบับนี้ใช้เป็นเอกสารประกอบดำเนินการรับขายฝากโฉนดที่ดินเลขที่',
    deeds: [...new Set(filledDeeds(c).map((deed) => cleanText(deed.deedNo, 40)).filter(Boolean))],
    office: `โดยดำเนินการ ณ ${office.includes('ที่ดิน') ? '' : 'สำนักงานที่ดิน'}${office}เท่านั้น`,
    // ในข้อความรับรองเว้นวรรคหลังคำนำหน้า ต่างจากตัวสัญญา (personName) ตามแบบของเจ้าของ
    name: `(${[person.prefix, person.firstName, person.lastName].map((part) => cleanText(part, 80)).filter(Boolean).join(' ')})`,
    date: date ? `วันที่ ${two(date.d)}/${two(date.m)}/${date.y + 543}` : '',
  }
}

// ---------- การจัดวาง (หน่วย pt บนหน้า A4 · แกนนอนคือแนวตัวหนังสือที่เอียงแล้ว) ----------

export const STAMP = Object.freeze({
  size: 14,
  line: 56 / 3, // ระยะบรรทัดของ AngsanaUPC 14 pt ใน Acrobat
  rule: 351, // ความยาวเส้นหัวท้าย = ขีดล่าง 76 ตัว
  max: 490, // บรรทัดที่ยาวที่สุด: เอียงแล้วปลายเส้นยังห่างขอบกระดาษ
  below: 8, // ที่ว่างใต้บรรทัดสุดท้าย กันสระล่างถูกตัด
  angle: 30,
  opacity: 0.45,
  lower: 14.4, // 0.2 นิ้ว
})

// ข้อความ → แถว { row, text } และเส้น { row, rule: true } · measure(ข้อความ) = ความกว้างเป็น pt
// เลขโฉนดต่อท้ายบรรทัดแรก ถ้ายาวเกินหน้าย้ายไปอยู่บรรทัดของตัวเอง (งานที่มีหลายแปลงของเจ้าของทำแบบนี้) และไม่ตัดกลางเลข
export function certifyRows(text, measure) {
  const first = `${text.purpose}  ${text.deeds.join(' , ')}`
  const head = [first]
  if (measure(first) > STAMP.max) {
    head[0] = text.purpose
    let current = ''
    text.deeds.forEach((no, i) => {
      const piece = i < text.deeds.length - 1 ? `${no} ,` : no
      const joined = current ? `${current} ${piece}` : piece
      if (current && measure(joined) > STAMP.max) { head.push(current); current = piece } else current = joined
    })
    if (current) head.push(current)
  }
  const rows = [
    { rule: true }, '', ...head, text.office,
    '', '', 'รับรองสำเนาถูกต้อง',
    '', '', `ลงชื่อ${'.'.repeat(46)}`, text.name, text.date,
    '', { rule: true },
  ]
  const placed = rows.map((item, row) => (item.rule ? { row, rule: true } : { row, text: item })).filter((item) => item.rule || item.text)
  const longest = Math.max(...placed.map((item) => (item.rule ? 0 : measure(item.text))))
  return {
    items: placed,
    rows: rows.length,
    rule: Math.min(STAMP.max, Math.max(STAMP.rule, longest + 12)),
    shrink: Math.min(1, STAMP.max / longest), // ชื่อสำนักงานหรือชื่อคนที่ยาวผิดปกติ: ย่อทั้งก้อนให้อยู่ในหน้า
  }
}

// ขนาดและตำแหน่งของก้อนข้อความบนหน้า: กลางก้อน (ไม่นับที่ว่างใต้บรรทัดสุดท้าย) อยู่ต่ำกว่ากลางหน้า 0.2 นิ้วในแนวดิ่ง
export function certifyBox({ rows, rule, shrink }) {
  const width = (Math.max(rule, STAMP.rule) + 16) * shrink
  const height = (rows * STAMP.line + STAMP.below) * shrink
  const angle = (STAMP.angle * Math.PI) / 180
  return {
    width, height, angle: STAMP.angle, opacity: STAMP.opacity,
    center: [-STAMP.lower * Math.sin(angle), -STAMP.lower * Math.cos(angle) - (STAMP.below * shrink) / 2],
  }
}

// ---------- วาดด้วยเบราว์เซอร์ (จัดสระและวรรณยุกต์ถูกตำแหน่ง ซึ่งตัวหนังสือใน PDF ทำเองไม่ได้) ----------

const PIXELS = 400 / 72 // จุดภาพต่อ pt (400 dpi)
const PROBE = 'ผู้ขายฝาก กขคง 0123456789 mmmlli'

// document.fonts.check ตอบ true แม้เครื่องไม่มีฟอนต์ จึงวัดความกว้างเทียบกับฟอนต์พื้นฐานสองตัว
function installedFont(ctx) {
  const widthOf = (family) => { ctx.font = `40px ${family}`; return ctx.measureText(PROBE).width }
  return ['AngsanaUPC', 'Angsana New'].find((name) => ['monospace', 'serif'].some((base) => widthOf(`"${name}", ${base}`) !== widthOf(base))) || ''
}

// คืนภาพข้อความรับรองสำหรับ buildStampedPdf · angsana = false เมื่อเครื่องไม่มีฟอนต์ตามแบบ (ใช้ Sarabun แทน)
export async function drawCertify(text) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const family = installedFont(ctx)
  // Sarabun ตัวใหญ่กว่า Angsana ที่ขนาดเดียวกัน จึงย่อให้บรรทัดยาวใกล้เคียงกัน
  const font = family ? `italic 700 ${STAMP.size * PIXELS}px "${family}"` : `italic 600 ${STAMP.size * 0.68 * PIXELS}px Sarabun, "Leelawadee UI", Tahoma, sans-serif`
  // ฟอนต์จากเว็บแบ่งไฟล์ตามชุดอักษร ต้องส่งข้อความทั้งหมดไป ไม่งั้นตัวเลขไปใช้ฟอนต์อื่น
  if (!family) await document.fonts.load(font, `${Object.values(text).flat().join('')}.`).catch(() => {})
  // ตัวเลขวาดแยกจากตัวหนังสือ: Angsana สลับเป็นเลขตัวเล็กเมื่ออยู่ติดอักษรไทย (เรื่องเดียวกับ wordDigits ใน landDocsPrint.js)
  const runs = (value) => value.split(/(\d+)/).filter(Boolean)
  const measure = (value) => { ctx.font = font; return runs(value).reduce((sum, run) => sum + ctx.measureText(run).width, 0) / PIXELS }
  const layout = certifyRows(text, measure)
  const box = certifyBox(layout)
  canvas.width = Math.round(box.width * PIXELS)
  canvas.height = Math.round(box.height * PIXELS)
  ctx.scale(layout.shrink, layout.shrink)
  ctx.font = font
  ctx.fillStyle = '#000'
  const middle = canvas.width / 2 / layout.shrink
  for (const item of layout.items) {
    const y = (item.row + 1) * STAMP.line * PIXELS
    if (item.rule) { ctx.fillRect(middle - (layout.rule * PIXELS) / 2, y + 1.5 * PIXELS, layout.rule * PIXELS, 0.6 * PIXELS); continue }
    let x = middle - (measure(item.text) * PIXELS) / 2
    for (const run of runs(item.text)) { ctx.fillText(run, x, y); x += ctx.measureText(run).width }
  }
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  const alpha = new Uint8Array(canvas.width * canvas.height)
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = pixels[i * 4 + 3]
  return { ...box, alpha, pixelWidth: canvas.width, pixelHeight: canvas.height, angsana: Boolean(family) }
}

// ---------- ไฟล์ที่ผู้ใช้เลือก ----------

const LONG_SIDE = 3300 // ภาพถ่ายใหญ่กว่านี้ย่อลง (ราว 280 dpi บน A4)

async function readImage(file) {
  let picture
  try {
    picture = await createImageBitmap(file, { imageOrientation: 'from-image' }) // รูปจากมือถือที่ถ่ายตะแคงถูกหมุนให้ตรง
  } catch {
    throw new PdfError('unsupported', 'เปิดไฟล์นี้ไม่ได้ ใช้ไฟล์ PDF, JPG หรือ PNG (รูป HEIC จาก iPhone ให้แปลงเป็น JPG ก่อน)')
  }
  const scale = Math.min(1, LONG_SIDE / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.92) })
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height }
}

// → { name, pages, marked, part } · marked = จำนวนหน้าที่ถอดข้อความรับรองของงานเก่าออก · part ส่งต่อให้ buildCopies
export async function readCopyFile(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  if (new TextDecoder('windows-1252').decode(head).includes('%PDF-')) {
    const source = await openPdf(new Uint8Array(await file.arrayBuffer()))
    return { name: file.name, pages: source.pages.length, marked: source.marked, part: { source } }
  }
  return { name: file.name, pages: 1, marked: 0, part: { image: await readImage(file) } }
}

// picked: { grantor: [ผลของ readCopyFile], attorney: [...] } · keys = คนที่ต้องการในไฟล์นี้ ตามลำดับหน้า
export async function buildCopies(c, picked, keys = Object.keys(COPY_PEOPLE)) {
  const parts = []
  let angsana = true
  for (const key of keys) {
    if (!picked[key]?.length) continue
    const stamp = await drawCertify(certifyText(c, key))
    angsana = angsana && stamp.angsana
    for (const { part } of picked[key]) parts.push({ ...part, stamp })
  }
  const title = keys.length === 1 ? copyFileName(keys[0]).replace(/\.pdf$/, '') : 'สำเนาบัตรและทะเบียนบ้าน แนบ ท.ด.21'
  return { bytes: await buildStampedPdf(parts, { title }), angsana }
}
