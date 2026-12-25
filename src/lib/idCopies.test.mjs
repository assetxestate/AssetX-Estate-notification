import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyKhaifakCase } from './landDocs.js'
import { STAMP, certifyBox, certifyRows, certifyText, copyFileName } from './idCopies.js'

// ข้อมูลสมมติทั้งหมด
function sampleCase(deeds = ['99901'], over = {}) {
  const c = emptyKhaifakCase()
  c.contract = { ...c.contract, signDate: '2027-02-05', landOffice: 'สำนักงานที่ดินจังหวัดนนทบุรี สาขาตัวอย่าง', ...over }
  c.buyer = { ...c.buyer, prefix: 'นางสาว', firstName: 'ผู้ซื้อ', lastName: 'สมมติ' }
  c.poa = { ...c.poa, enabled: true, attorney: { ...c.poa.attorney, prefix: 'นาย', firstName: 'ผู้รับ', lastName: 'มอบอำนาจ' } }
  c.property.deeds = deeds.map((deedNo) => ({ ...c.property.deeds[0], deedNo }))
  return c
}
// ความกว้างโดยประมาณของ AngsanaUPC หนาเอียง 14 pt: สระบนล่างและวรรณยุกต์ไม่กินที่
const measure = (text) => text.replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/g, '').length * 4.9
const deedsOf = (count) => Array.from({ length: count }, (_, i) => String(990001 + i))
const textRows = (layout) => layout.items.filter((item) => !item.rule).map((item) => item.text)

test('ข้อความรับรอง: เลขโฉนด สำนักงาน ชื่อ และวันที่มาจากแฟ้ม ตามแบบของเจ้าของ', () => {
  const layout = certifyRows(certifyText(sampleCase(['99901', '99902']), 'grantor'), () => 100)
  assert.deepEqual(textRows(layout), [
    'สำเนาเอกสารฉบับนี้ใช้เป็นเอกสารประกอบดำเนินการรับขายฝากโฉนดที่ดินเลขที่  99901 , 99902',
    'โดยดำเนินการ ณ สำนักงานที่ดินจังหวัดนนทบุรี สาขาตัวอย่างเท่านั้น',
    'รับรองสำเนาถูกต้อง',
    `ลงชื่อ${'.'.repeat(46)}`,
    '(นางสาว ผู้ซื้อ สมมติ)',
    'วันที่ 05/02/2570',
  ])
  assert.deepEqual(layout.items.map((item) => item.row), [0, 2, 3, 6, 9, 10, 11, 13])
  assert.equal(certifyText(sampleCase(), 'attorney').name, '(นาย ผู้รับ มอบอำนาจ)')
})

test('ข้อความรับรอง: เลขโฉนดซ้ำนับครั้งเดียว และเติมคำว่าสำนักงานที่ดินเฉพาะเมื่อไม่ได้พิมพ์มา', () => {
  const text = certifyText(sampleCase(['99901', '99901', ''], { landOffice: 'จังหวัดนนทบุรี' }), 'grantor')
  assert.deepEqual(text.deeds, ['99901'])
  assert.equal(text.office, 'โดยดำเนินการ ณ สำนักงานที่ดินจังหวัดนนทบุรีเท่านั้น')
  assert.equal(certifyText(sampleCase(['1'], { landOffice: 'สนง.ที่ดินนนทบุรี' }), 'grantor').office, 'โดยดำเนินการ ณ สนง.ที่ดินนนทบุรีเท่านั้น')
})

test('หลายแปลง: เลขโฉนดย้ายไปบรรทัดของตัวเองเมื่อยาวเกินหน้า ครบทุกเลข ไม่ตัดกลางเลข', () => {
  for (const count of [1, 2, 3, 11, 20]) {
    const deeds = deedsOf(count)
    const layout = certifyRows(certifyText(sampleCase(deeds), 'grantor'), measure)
    const rows = textRows(layout)
    const upToOffice = rows.slice(0, rows.findIndex((line) => line.startsWith('โดยดำเนินการ')))
    assert.deepEqual(upToOffice.join(' ').match(/\d+/g), deeds, `${count} แปลง`)
    assert.equal(upToOffice.join(' ').replace(/\s+/g, ' ').split('เลขที่ ')[1], deeds.join(' , '))
    assert.ok(rows.every((line) => measure(line) * layout.shrink <= STAMP.max), `${count} แปลงยาวเกินหน้า`)
    assert.equal(layout.shrink, 1)
    assert.ok(layout.rule >= STAMP.rule && layout.rule <= STAMP.max)
  }
  assert.equal(textRows(certifyRows(certifyText(sampleCase(deedsOf(1)), 'grantor'), measure)).length, 6)
  assert.ok(textRows(certifyRows(certifyText(sampleCase(deedsOf(11)), 'grantor'), measure)).length > 6)
})

test('ชื่อสำนักงานยาวผิดปกติ: ย่อทั้งก้อนให้อยู่ในหน้า', () => {
  const layout = certifyRows(certifyText(sampleCase(['1'], { landOffice: `สำนักงานที่ดิน${'ยาว'.repeat(40)}` }), 'grantor'), measure)
  assert.ok(layout.shrink < 1)
  assert.ok(Math.max(...textRows(layout).map(measure)) * layout.shrink <= STAMP.max + 0.01)
  assert.ok(certifyBox(layout).width <= STAMP.max + 16)
})

test('ตำแหน่ง: ทุกบรรทัดตรงกับสำเนาที่เจ้าของทำใน Acrobat (วัดจากไฟล์ คลาดไม่เกินครึ่ง pt)', () => {
  const layout = certifyRows(certifyText(sampleCase(), 'grantor'), measure)
  const box = certifyBox(layout)
  assert.equal(layout.rows, 14)
  const heightOf = ({ row }) => box.center[1] + box.height / 2 - (row + 1) * STAMP.line
  const measured = [99.3, 62.0, 43.3, -12.7, -68.7, -87.4, -106.1, -143.4]
  layout.items.forEach((item, i) => assert.ok(Math.abs(heightOf(item) - measured[i]) < 0.5, `แถว ${item.row}: ${heightOf(item)} ≠ ${measured[i]}`))
  assert.ok(Math.abs(box.center[0] + 7.2) < 0.01)
  assert.deepEqual([box.angle, box.opacity], [30, 0.45])
})

test('ชื่อไฟล์ตอนบันทึกตรงกับที่เจ้าของใช้ในโฟลเดอร์งาน', () => {
  assert.equal(copyFileName('grantor'), 'สำเนาบัตรและทะเบียนบ้าน ผู้มอบอำนาจ.pdf')
  assert.equal(copyFileName('attorney'), 'สำเนาบัตรและทะเบียนบ้าน ผู้รับมอบอำนาจ.pdf')
})
