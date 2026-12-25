import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync, inflateSync } from 'node:zlib'
import { A4, buildStampedPdf, openPdf, stampMatrix, stripWatermarks } from './pdfStamp.js'

// ไฟล์ PDF ในเทสต์ประกอบขึ้นเองทั้งหมด ไม่มีเอกสารจริง
const bytesOf = (text) => Uint8Array.from(Buffer.from(text, 'latin1'))
const textOf = (bytes) => Buffer.from(bytes).toString('latin1')
const stream = (dict, body) => `<<${dict} /Length ${body.length}>>\nstream\n${body}\nendstream`
const packed = (dict, body) => stream(`${dict} /Filter /FlateDecode`, deflateSync(Buffer.from(body, 'latin1')).toString('latin1'))
const pdf = (objects, trailer = '/Root 1 0 R') => bytesOf(`%PDF-1.7\n${objects.map(([num, body]) => `${num} 0 obj\n${body}\nendobj\n`).join('')}trailer\n<<${trailer}>>\n%%EOF`)

const OLD_MARK = '/Artifact <</Subtype /Watermark /Type /Pagination >>BDC \nq\n0.866 0.5 -0.5 0.866 82 426 cm\n/GS0 gs\n/Fm0 Do\nQ\nEMC \n'
const SCAN = 'q\n595 0 0 842 0 0 cm\n/Im0 Do\nQ\n'
const PICTURE = '\xff\xd8SCAN-BYTES\xff\xd9'
const stamp = (over = {}) => ({ alpha: new Uint8Array(200).fill(255), pixelWidth: 20, pixelHeight: 10, width: 350, height: 260, angle: 30, center: [-7.2, -16.5], opacity: 0.45, ...over })

// หน้าสแกนแบบที่ Acrobat บันทึก: ภาพสแกน + ลายน้ำเป็นชั้นแยกพร้อมข้อมูลของงานเก่า
const scanned = (content = SCAN + OLD_MARK, page = '') => pdf([
  [1, '<</Type /Catalog /Pages 2 0 R /Metadata 9 0 R>>'],
  [2, '<</Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 595 842]>>'],
  [3, `<</Type /Page /Parent 2 0 R /Contents 4 0 R /Resources <</XObject <</Im0 5 0 R /Fm0 6 0 R>> /ExtGState <</GS0 7 0 R>>>> /PieceInfo <</X 8 0 R>>${page}>>`],
  [4, packed('', content)],
  [5, stream('/Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', PICTURE)],
  [6, stream('/Subtype /Form /BBox [0 0 9 9] /PieceInfo <</Y 8 0 R>>', 'BT (OLD-DEAL-TEXT) Tj ET')],
  [7, '<</ca 0.45>>'],
  [8, '(OLD-DEAL-SETTINGS)'],
  [9, stream('/Type /Metadata', 'OLD-METADATA')],
])

test('ถอดลายน้ำ: ตัดเฉพาะช่วงที่ติดป้าย Watermark ส่วนอื่นของหน้าอยู่ครบ', () => {
  const footer = '/Artifact <</Subtype /Footer /Type /Pagination>>BDC\nBT (page EMC 1) Tj ET\nEMC\n'
  const result = stripWatermarks(bytesOf(SCAN + OLD_MARK + footer))
  const out = textOf(result.content)
  assert.equal(result.removed, 1)
  assert.deepEqual([...result.dropped], ['Fm0'])
  assert.ok(out.includes('/Im0 Do') && out.includes('(page EMC 1) Tj'))
  assert.ok(!out.includes('Watermark') && !out.includes('/Fm0'))
  assert.equal(stripWatermarks(bytesOf(SCAN)).removed, 0)
})

test('ถอดลายน้ำ: ป้ายซ้อน ป้ายที่อ้างจากรายการคุณสมบัติ ข้อมูลภาพในคำสั่ง และภาพที่ใช้ซ้ำนอกลายน้ำ', async () => {
  const inside = 'BDC\n/Span BMC\nq /Fm0 Do Q\nEMC\nEMC\n/Span BMC\nEMC\n/Im0 Do\n'
  const nested = stripWatermarks(bytesOf(`/Artifact <</Subtype /Watermark>>${inside}`))
  assert.equal(nested.removed, 1)
  assert.match(textOf(nested.content), /^q \n\s*\/Span BMC\nEMC\n\/Im0 Do\n\nQ \n$/)
  const named = (kind) => bytesOf(textOf(scanned(`/Artifact /MC0 ${inside}`)).replace('/ExtGState', `/Properties <</MC0 <</Subtype /${kind}>>>> /ExtGState`))
  assert.equal((await openPdf(named('Watermark'))).marked, 1)
  assert.equal((await openPdf(named('Header'))).marked, 0)
  const opened = stripWatermarks(bytesOf(`BI /W 2 /H 2 /BPC 8 /CS /G ID \x01 EMC \xff\x02 EI\n${OLD_MARK}/Fm0 Do\n`))
  assert.equal(opened.removed, 1)
  assert.equal(opened.dropped.size, 0) // Fm0 ยังถูกใช้นอกลายน้ำ
  assert.ok(textOf(opened.content).includes('ID \x01 EMC \xff\x02 EI'))
})

test('ถอดลายน้ำ: ช่วงที่ q กับ Q ไม่ครบคู่ไม่ถูกตัด และเนื้อหน้าที่คืนมาปิดครบเสมอ', () => {
  const loose = stripWatermarks(bytesOf('/Artifact <</Subtype /Watermark>>BDC\nq\n/Fm0 Do\nEMC\nQ\n'))
  assert.equal(loose.removed, 0)
  assert.equal(loose.dropped.size, 0)
  for (const body of ['q\nq\n1 0 0 1 5 5 cm\n', 'Q\nQ\nq\n', `q\n${OLD_MARK}`, SCAN]) {
    const words = textOf(stripWatermarks(bytesOf(body)).content).split(/\s+/)
    let depth = 0
    let lowest = 1
    words.forEach((word, i) => { if (word === 'q') depth += 1; if (word === 'Q') depth -= 1; if (i) lowest = Math.min(lowest, depth) })
    assert.equal(depth, 0, body)
    assert.ok(lowest >= 0, body)
  }
})

test('ใส่ลายน้ำใหม่: ภาพสแกนเดิมไบต์ต่อไบต์ ข้อมูลของงานเก่าไม่ติดไปด้วย และใช้ไฟล์ผลซ้ำได้', async () => {
  const source = await openPdf(scanned())
  assert.equal(source.pages.length, 1)
  assert.equal(source.marked, 1)
  const out = await buildStampedPdf([{ source, stamp: stamp() }], { title: 'สำเนา' })
  const text = textOf(out)
  assert.ok(text.includes(PICTURE))
  assert.doesNotMatch(text, /OLD-|PieceInfo|Metadata/)
  assert.match(text, /\/ca 0\.45/)
  const again = await openPdf(out)
  assert.equal(again.marked, 1)
  const twice = await openPdf(await buildStampedPdf([{ source: again, stamp: stamp() }]))
  assert.deepEqual(twice.pages.map((page) => page.removed), [1])
  assert.equal([...twice.pages[0].resources.get('XObject').keys()].join(), 'Im0') // ลายน้ำรอบก่อนไม่ค้างในรายการภาพ
})

test('ไฟล์ที่เขียน: ตารางตำแหน่งตรงกับของจริงทุกตัว และเลขอ้างอิงมีปลายทางครบ', async () => {
  const text = textOf(await buildStampedPdf([{ source: await openPdf(scanned()), stamp: stamp() }, { image: { bytes: bytesOf(PICTURE), width: 860, height: 540 }, stamp: stamp() }]))
  const table = text.slice(Number(text.match(/startxref\n(\d+)/)[1]))
  const offsets = [...table.matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]))
  assert.ok(offsets.length > 8)
  offsets.forEach((offset, i) => assert.ok(text.startsWith(`${i + 1} 0 obj\n`, offset), `วัตถุ ${i + 1}`))
  const refs = [...text.matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]))
  assert.ok(refs.every((num) => num >= 1 && num <= offsets.length))
  assert.match(table, new RegExp(`/Size ${offsets.length + 1} `))
  assert.match(text, /\/Count 2/)
})

test('เปิดไฟล์: object stream, เนื้อหลายท่อน, Length ที่อยู่ข้างหลัง และฉบับแก้ล่าสุดชนะ', async () => {
  const inner = ['<</Type /Catalog /Pages 2 0 R>>', '<</Type /Pages /Kids [3 0 R] /Count 1 /Rotate 90 /MediaBox [0 0 595 842] /Resources <</XObject <</Im0 5 0 R>>>>>>']
  const index = `1 0 2 ${inner[0].length + 1} `
  const body = `${index}${inner.join(' ')}`
  const file = bytesOf([
    '%PDF-1.5',
    '3 0 obj\n<</Type /Page /Parent 2 0 R /Contents [6 0 R 7 0 R]>>\nendobj',
    `5 0 obj\n${stream('/Subtype /Image', 'PIXELS')}\nendobj`,
    '6 0 obj\n<</Length 9 0 R>>\nstream\nq 1 0 0 1 0 0 c\nendstream\nendobj',
    `7 0 obj\n${stream('', 'm OLD Q')}\nendobj`,
    `7 0 obj\n${stream('', '/Im0 Do Q')}\nendobj`,
    '9 0 obj\n15\nendobj',
    `8 0 obj\n${packed(`/Type /ObjStm /N 2 /First ${index.length}`, body)}\nendobj`,
    `10 0 obj\n${stream('/Type /XRef /Root 1 0 R /W [1 2 1] /Size 11', 'x')}\nendobj`,
    'startxref\n0\n%%EOF',
  ].join('\n'))
  const source = await openPdf(file)
  assert.equal(source.pages.length, 1)
  assert.equal(source.pages[0].Rotate, 90)
  assert.deepEqual([...source.pages[0].resources.get('XObject').keys()], ['Im0'])
  const content = textOf(source.pages[0].content)
  assert.ok(content.includes('/Im0 Do') && !content.includes('OLD'))
  const out = textOf(await buildStampedPdf([{ source, stamp: stamp() }]))
  assert.match(out, /\/Rotate 90/)
  assert.ok(out.includes('PIXELS'))
})

test('เปิดไฟล์: ล็อกรหัส ไม่ใช่ PDF และไฟล์เสีย บอกเหตุผลเป็นภาษาไทย', async () => {
  await assert.rejects(openPdf(pdf([[1, '<</Type /Catalog>>']], '/Root 1 0 R /Encrypt 5 0 R')), { name: 'PdfError', code: 'locked', message: /ล็อกรหัส/ })
  await assert.rejects(openPdf(bytesOf('hello')), { name: 'PdfError', code: 'not-pdf' })
  await assert.rejects(openPdf(bytesOf('%PDF-1.7\nอะไรก็ไม่รู้')), { name: 'PdfError', code: 'damaged' })
  await assert.rejects(buildStampedPdf([]), { name: 'PdfError', code: 'empty' })
})

test('เนื้อหน้าที่บีบด้วยวิธีที่อ่านไม่ได้: คงของเดิมทั้งก้อน แล้ววางลายน้ำทับ', async () => {
  const file = textOf(scanned()).replace(/4 0 obj\n[\s\S]*?endobj/, `4 0 obj\n${stream('/Filter /LZWDecode', 'LZW-BODY')}\nendobj`)
  const source = await openPdf(bytesOf(file))
  assert.equal(source.marked, 0)
  const out = textOf(await buildStampedPdf([{ source, stamp: stamp() }]))
  assert.ok(out.includes('LZW-BODY') && out.includes('/Filter /LZWDecode'))
})

test('ลิงก์ไปหน้าอื่นไม่ลากหน้านั้นมาซ้ำ', async () => {
  const file = textOf(scanned(SCAN, ' /Annots [<</Subtype /Link /P 3 0 R /Dest [12 0 R /Fit]>>]')).replace('trailer', '12 0 obj\n<</Type /Page /Secret (OTHER-PAGE)>>\nendobj\ntrailer')
  const out = textOf(await buildStampedPdf([{ source: await openPdf(bytesOf(file)), stamp: stamp() }]))
  assert.doesNotMatch(out, /OTHER-PAGE/)
  assert.equal(out.match(/\/Type \/Page(?!s)/g).length, 1)
})

test('ตำแหน่ง: กลางก้อนข้อความอยู่กลางหน้าต่ำลงตามที่กำหนด ทุกทิศที่หน้าถูกหมุน', () => {
  const mark = stamp({ center: [0, 0] })
  const middle = ([a, b, c, d, e, f]) => [a * 0.5 + c * 0.5 + e, b * 0.5 + d * 0.5 + f]
  const near = (got, want) => got.forEach((value, i) => assert.ok(Math.abs(value - want[i]) < 0.01, `${got} ≠ ${want}`))
  near(middle(stampMatrix([0, 0, ...A4], 0, mark)), [A4[0] / 2, A4[1] / 2])
  near(middle(stampMatrix([0, 0, A4[1], A4[0]], 90, mark)), [A4[1] / 2, A4[0] / 2])
  near(middle(stampMatrix([10, 20, 10 + A4[0], 20 + A4[1]], 180, mark)), [10 + A4[0] / 2, 20 + A4[1] / 2])
  near(middle(stampMatrix([0, 0, A4[1], A4[0]], -90, mark)), [A4[1] / 2, A4[0] / 2])
  // แนวตัวหนังสือที่ตาเห็น = มุมในหน้า + มุมที่หน้าถูกหมุนตามเข็ม
  for (const [turn, onPage] of [[0, 30], [90, 120], [180, 210], [270, 300]]) {
    const [a, b] = stampMatrix([0, 0, ...A4], turn, mark)
    near([(Math.atan2(b, a) * 180 / Math.PI + 360) % 360], [onPage])
  }
  const [a, b] = stampMatrix([0, 0, A4[0] * 2, A4[1] * 2], 0, mark)
  near([Math.hypot(a, b)], [mark.width * 2]) // หน้าใหญ่สองเท่า ลายน้ำใหญ่ตาม
})

test('รูปถ่ายวางบน A4: สัดส่วนใกล้กระดาษเต็มหน้า รูปอื่นเว้นขอบและไม่เสียสัดส่วน', async () => {
  const placed = async (width, height) => {
    const out = await buildStampedPdf([{ image: { bytes: bytesOf(PICTURE), width, height }, stamp: stamp() }])
    const bodies = [...textOf(out).matchAll(/<<\/Filter \/FlateDecode \/Length (\d+)>>\nstream\n/g)].map((m) => inflateSync(Buffer.from(out.subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1])))).toString('latin1'))
    return bodies.join('').match(/q\n([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm\n\/Im0 Do/).slice(1).map(Number)
  }
  const [w, h, x, y] = await placed(2480, 3508)
  assert.ok(Math.abs(w - A4[0]) < 1 && Math.abs(h - A4[1]) < 1 && x < 1 && y < 1)
  const card = await placed(860, 540)
  assert.ok(Math.abs(card[0] / card[1] - 860 / 540) < 0.001)
  assert.ok(card[2] >= 55.9 && Math.abs(card[0] + card[2] * 2 - A4[0]) < 0.01)
})
