// เทสต์หน้าสรุปสั้นสำหรับผู้จัดการ (ปุ่ม พิมพ์ / PDF ของ /finance) — ข้อมูลสมมติทั้งหมด ไม่ใช้ชื่อ/ยอดของลูกค้าจริง
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PREFS, buildFinanceSummary, describeFormula } from './financeSummary.js'
import { COMPANY_NAME, buildManagerReport, formatBaht, formatGeneratedAt, plainWording, renderManagerReportHtml } from './financeReport.js'

// ข้อความที่คนอ่านเห็นในรายงาน (ไม่รวมสไตล์และคอมเมนต์) — ใช้ตรวจว่ารายงานไม่อ้างชื่อโปรแกรมบัญชีนอกบรรทัดที่มา (เจ้าของสั่ง 17 ธ.ค. 2569)
const visibleText = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')
const programMentions = (html) => {
  const text = visibleText(html)
  const source = text.split('ที่มา: ข้อมูล FlowAccount').length - 1
  return { source, others: text.split('FlowAccount').length - 1 - source }
}

const customers = [
  { id: 'A', name: 'สมหญิง ใจดี', fullLabel: 'ขายฝาก A', type: 'ขายฝาก', principal: 6000000, amount: 75000, freq: 'รายเดือน', incomeType: 'commission', payments: [{ dateStr: '2026-03-06' }], disbursement: {} },
  { id: 'B', name: 'สมชาย ทุนบริษัท', fullLabel: 'จำนอง B', type: 'จำนอง', principal: 3500000, amount: 280000, freq: 'ปีละครั้ง', incomeType: 'company', payments: [{ dateStr: '2026-11-20' }], disbursement: { advanceTreatment: 'before_schedule', advanceTotal: 70000, advanceMonths: 3, advanceDeductedAt: '2025-11-20' } },
  { id: 'V', name: 'ยกเลิก จริง', fullLabel: '', type: 'ขายฝาก', principal: 2000000, amount: 25000, freq: 'รายเดือน', incomeType: 'commission', isCancelled: true, payments: [], disbursement: {} },
  { id: 'X', name: 'ชื่อ <b>แปลก</b>', fullLabel: '', type: 'ขายฝาก', principal: 1000000, amount: 12500, freq: 'รายเดือน', incomeType: 'commission', payments: [{ dateStr: '2026-07-01' }], disbursement: {} },
]
const statuses = { V: { status: 'ยกเลิก' } }
const paymentRecords = { A: { p1: { amountPaid: 75000, paidAt: '2026-04-06' } } }
const snapshot = {
  version: 1,
  fetched_at: '2026-12-12T10:00:00+07:00',
  receipts: [
    { serial: 'RE1', date: '2026-02-20', contact: 'นางสาว สมหญิง ใจดี', total: 300000, status: 'paid' },
    { serial: 'RE3', date: '2025-11-20', contact: 'นาย สมชาย ทุนบริษัท', total: 70000, status: 'paid' },   // สัญญาเงินทุนบริษัท ไม่นับ · ใบเสร็จค่าดอกเบี้ยที่หักล่วงหน้า
    { serial: 'RE5', date: '2026-05-07', contact: 'ยกเลิก จริง', total: 1000, status: 'paid' },           // สัญญายกเลิกที่ยังมีใบเสร็จ ไม่นับ
    { serial: 'RE8', date: '2026-07-01', contact: 'ชื่อ <b>แปลก</b>', total: 50000, status: 'paid' },
    { serial: 'RE9', date: '2026-06-01', contact: 'ไม่มีในระบบ', total: 5000, status: 'paid' },          // ไม่ตรงใคร นับเป็นค่าเริ่มต้น
  ],
  expenses: [
    { serial: 'EXP1', date: '2026-01-08', contact: 'ค่าเช่า', total: 30000, status: 'paid', items: [{ desc: 'ค่าเช่าอาคาร มกราคม', qty: 1, unit: 'เดือน', total: 30000, category: 'ค่าเช่า', account: '53032' }] },
    { serial: 'EXP2', date: '2026-01-30', contact: 'ค่าโทรศัพท์', total: 1603.93, status: 'paid', items: [{ desc: 'ค่าบริการ มกราคม', qty: 1, unit: '', total: 1499, category: 'ทั่วไป', account: '59910' }], vat: 104.93 },
    { serial: 'EXP3', date: '2026-02-03', contact: 'ค่าเช่า', total: 30000, status: 'void' },
    { serial: 'EXP4', date: '2026-03-01', contact: 'ค่าเช่า', total: 30000, status: 'paid' },
  ],
  pnl: [
    { period: '2026', totalRevenue: 600000, totalExpenses: 65000, netProfit: 535000, revenue: [], expenses: [{ code: '53030', name: 'ค่าสาธารณูปโภคและค่าใช้จ่ายสำนักงาน', value: 60000 }, { code: '59900', name: 'ค่าใช้จ่ายอื่น', value: 5000 }] },
    { period: '2026-01', totalRevenue: 300000, totalExpenses: 30000, netProfit: 270000, revenue: [], expenses: [{ code: '53030', name: 'ค่าสาธารณูปโภคและค่าใช้จ่ายสำนักงาน', value: 30000 }] },
    { period: '2026-02', totalRevenue: 300000, totalExpenses: 35000, netProfit: 265000, revenue: [], expenses: [{ code: '53030', name: 'ค่าสาธารณูปโภคและค่าใช้จ่ายสำนักงาน', value: 35000 }] },
  ],
}
const input = { customers, statuses, paymentRecords, paymentAdditions: [], topups: [], snapshot }
const now = new Date(2026, 11, 12, 14, 5)

// ไม่ติ๊กส่วน "ดอกเบี้ยจากสัญญาเงินทุนบริษัท" = กติกาก่อน 22 ธ.ค. 2569 (ไม่นับสัญญาเงินทุนบริษัท) ยังต้องได้ผลเดิม
const NO_COMPANY = { ...DEFAULT_PREFS, parts: { ...DEFAULT_PREFS.parts, company: false } }

test('ค่าเริ่มต้น: รายงานแสดงเฉพาะส่วนที่ติ๊กนับ สัญญาที่นับ และสรุปค่าใช้จ่าย — ตัวเลขตรงกับ summary', () => {
  const summary = buildFinanceSummary(input, NO_COMPANY)
  const m = buildManagerReport(summary, { now })
  assert.equal(m.companyName, COMPANY_NAME)
  assert.equal(m.periodLabel, 'ทั้งหมดตั้งแต่เริ่มบันทึก')
  assert.equal(m.generatedAt, '12 ธ.ค. 69 14:05')
  assert.equal(m.snapshotAt, '12 ธ.ค. 69')
  assert.ok(m.notes.some((n) => n.startsWith('รายได้ที่นับจากใบเสร็จรับเงินที่บริษัทออกให้กับลูกค้า รวมสัญญา ')))
  assert.ok(!m.notes.some((n) => n.includes('ออกใน FlowAccount')))
  assert.ok(m.notes.some((n) => n.startsWith('วิธีหักค่าใช้จ่าย เอกสารค่าใช้จ่าย EXP ทุกฉบับ: เงินที่จ่ายออกจริงตามเอกสารที่ไม่ถูกยกเลิก')))
  assert.deepEqual(m.incomeParts.map((p) => p.key), ['fee', 'unmatched'])
  assert.equal(m.incomeParts[0].amount, summary.totals.fee)
  assert.equal(m.incomeParts[1].amount, 5000)
  assert.deepEqual(m.notCounted, ['ดอกเบี้ย/ค่าตอบแทนที่หักล่วงหน้าวันทำสัญญา', 'ดอกเบี้ยรายงวดตามสลิป (รวมชำระเพิ่มและวงเงินเพิ่ม)'])
  assert.deepEqual(m.columns.map((c) => c.key), ['contract', 'principal', 'fee', 'counted'])
  assert.equal(m.columns[2].label, 'ค่านายหน้า+Adv2%')   // เจ้าของสั่ง 15 ธ.ค. 2569 แทน "ใบเสร็จ FlowAccount"
  assert.deepEqual(m.included.map((r) => r.name), ['สมหญิง ใจดี', 'ชื่อ <b>แปลก</b>'])
  assert.deepEqual(m.included[0].receipts, [{ serial: 'RE1', date: '2026-02-20', total: 300000 }])
  assert.equal(m.included[0].counted, 300000)
  // แยกค่านายหน้า / Advance 2% ต่อสัญญา ตรงกับ summary (2% ของวงเงิน 6,000,000 = 120,000 · ที่เหลือ 180,000)
  assert.equal(m.included[0].advance, summary.rows.find((r) => r.id === 'A').advanceEstimate)
  assert.equal(m.included[0].advance, 120000)
  assert.equal(m.included[0].service, 180000)
  assert.equal(m.included[0].service + m.included[0].advance, m.included[0].fee)
  assert.deepEqual(m.unmatchedRows.map((r) => r.serial), ['RE9'])
  assert.deepEqual(m.excluded.map((e) => e.name).sort(), ['ยกเลิก จริง', 'สมชาย ทุนบริษัท'])
  assert.ok(m.excluded.every((e) => e.reason))
  const companyRow = summary.rows.find((r) => r.id === 'B')
  const companyEx = m.excluded.find((e) => e.name === 'สมชาย ทุนบริษัท')
  assert.equal(companyEx.principal, companyRow.principalWithTopups)
  assert.equal(companyEx.fee, companyRow.fee)
  assert.equal(companyEx.fee, 0, 'สัญญาเงินทุนบริษัทไม่มีค่านายหน้า')
  assert.equal(companyEx.interestReceipts, true)
  assert.ok(m.included.every((r) => r.interestReceipts === false))
  assert.deepEqual(companyEx.receipts.map((d) => d.serial), companyRow.feeDocs.map((d) => d.serial))
  assert.ok(m.excluded.every((e) => e.counted === 0), 'สัญญาที่ไม่นับ นับเป็นรายได้ 0 เสมอ')
  assert.equal(m.excludedByReason.reduce((s, x) => s + x.count, 0), 2)
  assert.equal(m.totals.income, summary.totals.income)
  assert.equal(m.totals.income, 355000)
  assert.equal(m.totals.expenses, 61603.93)
  assert.equal(m.totals.net, 293396.07)
  assert.equal(m.expenseBasis, 'docs')
  assert.deepEqual(m.months, [{ month: '2026-01', total: 31603.93, count: 2 }, { month: '2026-03', total: 30000, count: 1 }])
  assert.deepEqual(m.topVendors, [{ vendor: 'ค่าเช่า', total: 60000, count: 2, share: 97.4 }, { vendor: 'ค่าโทรศัพท์', total: 1603.93, count: 1, share: 2.6 }])
  assert.deepEqual(m.pnlGroups, [])
  assert.ok(m.notes.some((n) => /ไม่รวม: ดอกเบี้ย\/ค่าตอบแทนที่หักล่วงหน้า/.test(n)))
  assert.ok(m.notes.some((n) => /ไม่นับสัญญา 2 ฉบับ/.test(n)))
  assert.ok(m.notes.some((n) => /เทียบงบกำไรขาดทุนของบริษัท ปี 2569: ค่าใช้จ่ายตามงบ 65,000/.test(n)))
  assert.ok(m.notes.some((n) => /ข้อมูล FlowAccount ณ วันที่ 12 ธ.ค. 69/.test(n)))
  assert.equal(m.formula, 'รายได้สุทธิ = ค่าบริการตามใบเสร็จรับเงิน − ค่าใช้จ่ายตามเอกสาร EXP')
  assert.equal(describeFormula(summary), 'รายได้สุทธิ = ค่าบริการตามใบเสร็จ FlowAccount − ค่าใช้จ่ายตามเอกสาร EXP ใน FlowAccount', 'หน้า /finance ใช้ถ้อยคำเต็มเหมือนเดิม')
})

test('ค่าเริ่มต้น (22 ธ.ค. 2569): สัญญาเงินทุนบริษัทนับดอกเบี้ยในคอลัมน์ของตัวเอง ไม่ปนกับดอกเบี้ยของนายทุน', () => {
  const summary = buildFinanceSummary(input, DEFAULT_PREFS)
  const m = buildManagerReport(summary, { now })
  const b = summary.rows.find((r) => r.id === 'B')
  assert.ok(b.companyInterest > 0)
  assert.deepEqual(m.incomeParts.map((p) => p.key), ['fee', 'company', 'unmatched'])
  assert.equal(m.incomeParts[1].amount, b.companyInterest)
  assert.equal(m.totals.income, 355000 + b.companyInterest)
  assert.deepEqual(m.columns.map((c) => c.key), ['contract', 'principal', 'fee', 'company', 'counted'])
  const row = m.included.find((r) => r.name === 'สมชาย ทุนบริษัท')
  assert.equal(row.company, b.companyInterest)
  assert.equal(row.counted, b.companyInterest)
  assert.equal(row.fee, 0)
  assert.equal(m.included.find((r) => r.name === 'สมหญิง ใจดี').company, null, 'สัญญาอื่นเป็น — ไม่ใช่ศูนย์')
  assert.deepEqual(m.excluded.map((e) => e.name), ['ยกเลิก จริง'])
  assert.ok(m.notes.some((n) => n.startsWith('ส่วนที่ 2 ดอกเบี้ยจากสัญญาที่ใช้เงินทุนของบริษัท: สัญญา 1 ฉบับ')))
  assert.ok(m.notes.some((n) => n.startsWith('ส่วนที่ 1 ค่าบริการนายหน้าและประสานงาน: สัญญา 2 ฉบับ')), 'ส่วนค่านายหน้าไม่นับสัญญาเงินทุนบริษัท')
  // ยอดรวมในหมายเหตุ = การ์ด รายได้ที่นับ = ผลบวกของทุกส่วน ทั้งจำนวนฉบับและเงิน (เจ้าของสั่ง 22 ธ.ค. 2569)
  const pick = (t, re) => Number((t.match(re) || [0, '0'])[1].replace(/,/g, ''))
  const read = (t) => [pick(t, /สัญญา (\d+) ฉบับ/), pick(t, /(?:ใบเสร็จรับเงิน|ในระบบ:) (\d+) ฉบับ/), pick(t, /· ([\d,.]+) บาท/)]
  const [head] = m.notes, secs = m.notes.filter((n) => /^ส่วนที่ \d/.test(n)).map(read)
  assert.match(head, /แยกเป็น 3 ส่วน$/)
  assert.deepEqual(read(head), [m.counts.included, m.counts.receipts, m.totals.income])
  assert.deepEqual(read(head), [0, 1, 2].map((i) => secs.reduce((s, x) => s + x[i], 0)))
  assert.ok(m.notes.some((n) => n.startsWith('ไม่รวม:') && !n.includes('ดอกเบี้ยจากสัญญาเงินทุนบริษัท')))
  const html = renderManagerReportHtml(m)
  assert.ok(html.includes('ดอกเบี้ย (เงินทุนบริษัท)'))
  // ไม่ติ๊กส่วนนี้: ไม่มีคอลัมน์ และไม่ถูกบอกว่าเป็นเงินของนายทุน
  const off = buildManagerReport(buildFinanceSummary(input, NO_COMPANY), { now })
  assert.ok(!off.columns.some((c) => c.key === 'company'))
  assert.ok(off.notes.every((n) => !(n.startsWith('ไม่รวม:') && n.includes('ดอกเบี้ยจากสัญญาเงินทุนบริษัท'))))
  // ติ๊กดอกเบี้ยของนายทุนด้วย: ยอดของสัญญาเงินทุนบริษัทไม่โผล่ซ้ำในสองคอลัมน์นั้น
  const all = buildManagerReport(buildFinanceSummary(input, { ...DEFAULT_PREFS, parts: { fee: true, company: true, upfront: true, interest: true } }), { now })
  const allRow = all.included.find((r) => r.name === 'สมชาย ทุนบริษัท')
  assert.deepEqual([allRow.company, allRow.upfront, allRow.interest, allRow.counted], [b.companyInterest, null, null, b.companyInterest])
})

test('HTML: มีตัวเลขหลัก ชื่อสัญญาที่นับ และหนีอักขระ · สัญญาที่ไม่นับเป็นแถวสีเทาใต้แถวรวม · ไม่มีส่วนที่ไม่ติ๊ก ตารางรายใบ หรือช่องติ๊ก', () => {
  const summary = buildFinanceSummary(input, NO_COMPANY)
  const html = renderManagerReportHtml(buildManagerReport(summary, { now }))
  assert.ok(html.startsWith('<!doctype html>'))
  assert.ok(html.includes(COMPANY_NAME))
  assert.ok(html.includes('สรุปรายได้สุทธิของบริษัท'))
  assert.ok(html.includes('฿355,000'))
  assert.ok(html.includes('฿61,603.93'))
  assert.ok(html.includes('฿293,396.07'))
  assert.ok(html.includes('สมหญิง ใจดี'))
  assert.ok(html.includes('RE1 · 20 ก.พ. 69'))
  // หัวคอลัมน์และบรรทัดแยกค่านายหน้า / Advance 2% ต่อสัญญา (เจ้าของสั่ง 15 ธ.ค. 2569) — รวมของคอลัมน์ 355,000 = ค่านายหน้า 215,000 + Advance 140,000 (120,000 ของ A + 20,000 ของ X)
  assert.ok(html.includes('<th class="num">ค่านายหน้า+Adv2%</th>'))
  assert.ok(!html.includes('<th class="num">ใบเสร็จ FlowAccount</th>'))
  assert.ok(html.includes('ค่านายหน้า 180,000 + Advance 2% 120,000'), 'สัญญา A แยกค่านายหน้า/Advance')
  assert.ok(html.includes('ค่านายหน้า 30,000 + Advance 2% 20,000'), 'สัญญา X แยกค่านายหน้า/Advance')
  assert.ok(html.includes('ค่านายหน้า 215,000 + Advance 2% 140,000'), 'แถวรวมแยกเช่นกัน')
  assert.ok(html.includes('ชื่อ &lt;b&gt;แปลก&lt;/b&gt;'), 'ชื่อที่มีแท็กต้องถูกหนีอักขระ')
  assert.ok(!html.includes('<b>แปลก</b>'))
  // สัญญาที่ไม่นับ (เจ้าของสั่ง 16 ธ.ค. 2569): แถวสีเทาอ่อนใต้แถวรวม พร้อมวงเงิน ใบเสร็จ และเหตุผล · ช่องนับเป็นรายได้เขียน "ไม่นับ" · ยอดรวมไม่เปลี่ยน
  const exclStart = html.indexOf('<tbody class="excl">')
  assert.ok(exclStart > 0, 'มีส่วนแถวสีเทาของสัญญาที่ไม่นับ')
  assert.ok(html.indexOf('<tr class="total">') < exclStart, 'แถวสีเทาอยู่ใต้แถวรวม')
  const exclBlock = html.slice(exclStart, html.indexOf('</tbody>', exclStart))
  assert.ok(exclBlock.includes('ไม่นับสัญญา 2 ฉบับ'), 'หัวส่วนบอกจำนวนสัญญาที่ไม่นับ')
  assert.ok(exclBlock.includes('ไม่รวมในยอดข้างบน'))
  assert.ok(html.includes('tbody.excl { break-inside: avoid; }') && html.includes('tr.excl-head { break-after: avoid; }'), 'หัวส่วนกับแถวสีเทาไม่แยกหน้า')
  assert.ok(exclBlock.includes('สมชาย ทุนบริษัท') && exclBlock.includes('จำนอง · เงินทุนของบริษัท'), 'ชื่อ ประเภท และเหตุผล')
  assert.ok(exclBlock.includes('3,500,000'), 'วงเงินของสัญญาที่ไม่นับ')
  assert.ok(exclBlock.includes('RE3 · 20 พ.ย. 68'), 'ใบเสร็จของสัญญาที่ไม่นับแสดงในแถวสีเทา')
  // สัญญาเงินทุนบริษัท (เจ้าของแจ้ง 17 ธ.ค. 2569): ใบเสร็จเป็นค่าดอกเบี้ย คอลัมน์ค่านายหน้าเป็น — ไม่มียอด
  assert.ok(exclBlock.includes('<td class="num"><div>—</div><div class="muted">RE3 · 20 พ.ย. 68</div><div class="muted">ใบเสร็จค่าดอกเบี้ย · ไม่มีค่านายหน้า</div></td>'))
  assert.ok(!exclBlock.includes('70,000'), 'ติ๊กแค่ใบเสร็จ ยอดดอกเบี้ยไม่โผล่ในคอลัมน์ค่านายหน้า')
  assert.equal((exclBlock.match(/<td class="num">ไม่นับ<\/td>/g) || []).length, 2, 'ช่องนับเป็นรายได้ของทุกแถวสีเทาเขียน ไม่นับ')
  assert.ok(!html.slice(0, exclStart).includes('70,000'), 'ยอดของสัญญาที่ไม่นับไม่อยู่ในส่วนที่นับ')
  assert.ok(!html.includes('<div class="excluded">'), 'มีแถวสีเทาแล้วไม่ต้องมีรายชื่อซ้ำใต้ตาราง')
  assert.ok(/tbody\.excl td \{ color: #9a9a9a; \}/.test(html), 'แถวสีเทาอ่อน')
  // ส่วนที่ไม่ติ๊ก (ดอกเบี้ยตามสลิป 75,000 ของ A) ไม่โชว์ตัวเลข มีแต่บรรทัด "ไม่รวม"
  assert.ok(!html.includes('75,000'))
  assert.ok(html.includes('ไม่รวม: ดอกเบี้ย/ค่าตอบแทนที่หักล่วงหน้าวันทำสัญญา'))
  // ไม่มีรายละเอียดระดับใบหรือรายการในใบ ไม่มีช่องกรอก
  assert.ok(!html.includes('EXP1'))
  assert.ok(!html.includes('ค่าเช่าอาคาร มกราคม'))
  assert.ok(!/<input/.test(html))
  // ค่าใช้จ่าย: รายเดือนและผู้รับเงินรายใหญ่
  assert.ok(html.includes('ม.ค. 69'))
  assert.ok(html.includes('มี.ค. 69'))
  assert.ok(html.includes('ผู้รับเงินที่จ่ายมากสุด 2 ราย'))
  assert.ok(html.includes('97.4%'))
  // สั่งพิมพ์เองเมื่อโหลดเสร็จ และมีปุ่มพิมพ์ที่ไม่ขึ้นกระดาษ
  assert.ok(html.includes('window.print()'))
  assert.ok(html.includes('class="toolbar no-print"'))
  assert.ok(html.includes('&display=swap" rel="stylesheet" media="print" onload="this.media=\'all\'"'), 'ลิงก์ฟอนต์ต้องไม่บล็อกหน้า')
  // เจ้าของสั่ง 15 ธ.ค. 2569 ให้เอาเวลาจัดทำ/วันสำเนาออกจากหัวรายงาน และไม่ให้เบราว์เซอร์พิมพ์วันที่ about:blank เลขหน้าในขอบ (= @page margin 0 + ขอบจากตารางห่อหน้า)
  const headBlock = html.slice(html.indexOf('<div class="head">'), html.indexOf('</h1>') + 400)   // ถ้อยคำ 16 ธ.ค. 2569: วันที่ของข้อมูลอยู่ในหมายเหตุ ที่มา ท้ายรายงาน ไม่อยู่ในหัว
  assert.ok(!headBlock.includes('ข้อมูล FlowAccount ณ') && !headBlock.includes('ดึงเมื่อ') && !html.includes('class="meta"'), 'หัวรายงานไม่มีบรรทัดจัดทำ/วันที่ของข้อมูล FlowAccount')
  assert.ok(/@page\s*\{[^}]*margin:\s*0/.test(html), 'ขอบกระดาษ 0 กันเบราว์เซอร์พิมพ์หัว/ท้ายกระดาษ')
  assert.ok(html.includes('<table class="sheet"><thead><tr><td class="edge"></td></tr></thead>') && html.includes('<tfoot><tr><td class="edge"></td></tr></tfoot></table>'), 'ตารางห่อหน้าให้ทุกหน้าพิมพ์มีขอบบน/ล่าง')
  assert.ok(!html.includes('จัดทำจากระบบ AssetX') && !html.includes('12 ธ.ค. 69 14:05'), 'เวลาจัดทำไม่อยู่ในรายงานเลย (เจ้าของสั่งเอาบรรทัดท้ายออกด้วย) — ยังอยู่ในก้อน generatedAt สำหรับแถบของหน้าลิงก์')
  // ไม่มีบรรทัดท้ายรายงาน (เจ้าของสั่ง 17 ธ.ค. 2569): เคยล้นไปเป็นหน้าสุดท้ายที่มีแค่บรรทัดนี้ · ชื่อบริษัท ชื่อรายงาน ช่วงเวลาอยู่ที่หัวแล้ว
  assert.ok(!html.includes('class="foot"'), 'ไม่มีบรรทัดท้ายรายงาน')
  assert.ok(/<ul class="notes">[\s\S]*?<\/ul>\s*<!--[^>]*-->\s*<\/div>\s*<\/td><\/tr><\/tbody><tfoot>/.test(html), 'หมายเหตุเป็นเนื้อหาสุดท้ายของรายงาน')
  assert.ok(html.includes(`<h1>${'สรุปรายได้สุทธิของบริษัท'}</h1>`) && html.includes(COMPANY_NAME), 'ชื่อบริษัทและชื่อรายงานยังอยู่ที่หัว')
})

test('ติ๊กดอกเบี้ยรายงวดค้างจากรุ่นเก่า: ไม่เข้ารายงาน ไม่มีคอลัมน์ ยอดไม่เพิ่ม', () => {
  const summary = buildFinanceSummary(input, { ...NO_COMPANY, parts: { fee: true, company: false, upfront: false, interest: true } })
  const m = buildManagerReport(summary, { now })
  assert.deepEqual(m.incomeParts.map((p) => p.key), ['fee', 'unmatched'])
  assert.deepEqual(m.columns.map((c) => c.key), ['contract', 'principal', 'fee', 'counted'])
  assert.equal(m.totals.income, 355000)
  const html = renderManagerReportHtml(m)
  assert.ok(!html.includes('75,000'))
  assert.ok(m.notes.some((n) => n.startsWith('ไม่รวม:') && n.includes('เป็นเงินของนายทุน ไม่ใช่รายได้ของบริษัท')))
  // ลิงก์ที่สร้างก่อนหน้านี้แช่แข็งคอลัมน์ดอกเบี้ยไว้ ยังเปิดได้ตามเดิม
  const old = { ...m, columns: [...m.columns.slice(0, 3), { key: 'interest', label: 'ดอกเบี้ยตามสลิป', num: true }, m.columns[3]] }
  assert.ok(renderManagerReportHtml(old).includes('75,000'))
})

test('หักตามงบที่ไม่ครบ: ค่าใช้จ่ายและสุทธิเป็น — พร้อมเหตุผล ไม่ใช่ 0 · รายเดือนมาจากงบ', () => {
  const summary = buildFinanceSummary(input, { ...NO_COMPANY, preset: 'custom', from: '2026-01', to: '2026-03', expenseBasis: 'pnl' })
  const m = buildManagerReport(summary, { now })
  assert.equal(m.periodLabel, 'ม.ค. 69 – มี.ค. 69')
  assert.equal(m.totals.expenses, null)
  assert.equal(m.totals.net, null)
  assert.equal(m.expenseBasis, 'pnl')
  assert.ok(m.expenseReason)
  assert.deepEqual(m.months, [{ month: '2026-01', total: 30000, count: null }, { month: '2026-02', total: 35000, count: null }])
  assert.deepEqual(m.topVendors, [])
  const html = renderManagerReportHtml(m)
  assert.ok(html.includes('<div class="value">—</div>'))
  assert.ok(html.includes('คิดค่าใช้จ่ายตามงบในช่วงนี้ไม่ได้'))
  assert.ok(!html.includes('฿0<'), 'ห้ามแสดงค่าใช้จ่ายที่คิดไม่ได้เป็นศูนย์')
  assert.ok(html.includes('ค่าใช้จ่ายบริษัท · ตามงบกำไรขาดทุน'))
})

test('หักตามงบรายปี: กลุ่มบัญชีจากงบแทนผู้รับเงิน และป้ายงบรายปี', () => {
  const summary = buildFinanceSummary(input, { ...NO_COMPANY, preset: 'year', year: 2026, expenseBasis: 'pnl' })
  const m = buildManagerReport(summary, { now })
  assert.equal(m.totals.expenses, 65000)
  assert.equal(m.pnlEntriesLabel, 'งบรายปี ปี 2569')
  assert.deepEqual(m.pnlGroups.map((g) => g.code), ['53030', '59900'])
  const html = renderManagerReportHtml(m)
  assert.ok(html.includes('ตามงบ แยกกลุ่มบัญชี'))
  assert.ok(html.includes('งบรายปี ปี 2569'))
  assert.ok(!html.includes('ผู้รับเงินที่จ่ายมากสุด'))
  const basisNote = m.notes.find((n) => n.startsWith('วิธีหักค่าใช้จ่าย'))
  assert.equal(basisNote, 'วิธีหักค่าใช้จ่าย ตามงบกำไรขาดทุน: ค่าใช้จ่ายรวมในงบกำไรขาดทุนของบริษัท · งบรายปี ปี 2569')
  assert.ok(!/ค่าเสื่อม|รายการปรับปรุง/.test(html), 'รายงานไม่อธิบายส่วนที่ไม่มีตัวเลข')
})

test('สุทธิติดลบพิมพ์ −฿ และบรรทัดย่อยของสัญญาไม่พิมพ์ประเภทซ้ำ', () => {
  const summary = buildFinanceSummary(input, { ...NO_COMPANY, preset: 'custom', from: '2026-01', to: '2026-01' })
  const m = buildManagerReport(summary, { now })
  assert.equal(m.totals.income, 0)
  assert.equal(m.totals.net, -31603.93)
  const html = renderManagerReportHtml(m)
  assert.ok(html.includes('−฿31,603.93'))
  assert.ok(html.includes('ติดลบ: ค่าใช้จ่ายมากกว่ารายได้ที่นับ'))
  const all = buildManagerReport(buildFinanceSummary(input, NO_COMPANY), { now })
  // ช่องสัญญา = ชื่อ + ประเภทเท่านั้น (เจ้าของสั่ง 15 ธ.ค. 2569: ไม่ใส่ชื่อเต็ม/ทำเล/ประเภทรายได้ "แค่ให้รู้ว่าเป็นขายฝากหรือจำนองก็พอ")
  assert.equal(all.included[0].sub, 'ขายฝาก')   // มีชื่อเต็ม "ขายฝาก A" ก็ไม่ใช้
  assert.equal(all.included[1].sub, 'ขายฝาก')   // ไม่มีชื่อเต็ม
  const allHtml = renderManagerReportHtml(all)
  assert.ok(!allHtml.includes('(มี Advance 2%)'), 'ป้ายประเภทรายได้ต้องไม่อยู่ในรายงาน')
  assert.ok(!allHtml.includes('ขายฝาก A'), 'ชื่อเต็มของสัญญาต้องไม่อยู่ในรายงาน')
  const company = all.excluded.find((e) => e.name === 'สมชาย ทุนบริษัท')
  assert.equal(company.sub, 'จำนอง')                                                  // สัญญาที่ไม่นับก็ประเภทอย่างเดียว (เหตุผลบอกแล้ว)
  assert.match(company.reason, /เงินทุนของบริษัท/)
})

test('ลิงก์ผู้จัดการรุ่นก่อน 16 ธ.ค. 2569 (สัญญาที่ไม่นับมีแค่ชื่อ): ยังแสดงเป็นรายชื่อใต้ตาราง ไม่มีแถวสีเทา', () => {
  const m = buildManagerReport(buildFinanceSummary(input, NO_COMPANY), { now })
  const old = { ...m, excluded: m.excluded.map((e) => ({ name: e.name, sub: e.sub, reason: e.reason })) }
  const html = renderManagerReportHtml(old)
  assert.ok(!html.includes('<tbody class="excl">'))
  assert.ok(html.includes('<div class="excluded"><b>ไม่นับสัญญา 2 ฉบับ</b>'))
  assert.ok(html.includes('<li>สมชาย ทุนบริษัท'))
  assert.ok(html.includes('฿355,000'))
})

test('ไม่มีสำเนาข้อมูลบัญชี: เตือนชัดในรายงาน', () => {
  const summary = buildFinanceSummary({ ...input, snapshot: null }, NO_COMPANY)
  const m = buildManagerReport(summary, { now })
  assert.equal(m.hasSnapshot, false)
  assert.ok(m.notes[0].startsWith('ยังไม่มีสำเนาข้อมูลบัญชีในระบบ'))
  const html = renderManagerReportHtml(m)
  assert.ok(html.includes('ยังไม่มีสำเนาข้อมูลบัญชีในระบบ — ตัวเลขค่าบริการ'))
  assert.ok(html.includes('ไม่ควรส่งผู้จัดการจนกว่าจะซิงก์'))
  assert.deepEqual(programMentions(html), { source: 1, others: 0 })
})

test('ตัวช่วย: formatBaht และเวลาจัดทำ', () => {
  assert.equal(formatBaht(null), '—')
  assert.equal(formatBaht(undefined), '—')
  assert.equal(formatBaht(1234.5), '1,234.50', 'มีสตางค์ = 2 หลักเสมอ (เจ้าของ 16 ธ.ค. 2569)')
  assert.equal(formatBaht(1380000), '1,380,000', 'เต็มบาทไม่มีทศนิยม')
  assert.equal(formatBaht(2358634.52), '2,358,634.52')
  assert.equal(formatBaht(-552244.7), '-552,244.70')
  assert.equal(formatBaht(0), '0')
  assert.equal(formatGeneratedAt(new Date(2026, 0, 5, 9, 7)), '5 ม.ค. 69 09:07')
  assert.equal(formatGeneratedAt('ไม่ใช่วัน'), '')
  assert.throws(() => buildManagerReport(null), /ยังไม่มีข้อมูลสรุป/)
})

test('ถ้อยคำกลาง (17 ธ.ค. 2569): รายงานไม่อ้างชื่อโปรแกรมบัญชี ยกเว้นบรรทัดที่มาท้ายหมายเหตุ · หน้า /finance คงถ้อยคำเดิม', () => {
  const cases = [
    ['ค่าเริ่มต้น (เอกสาร EXP · ใบเสร็จไม่ตรงสัญญา)', DEFAULT_PREFS],
    ['หักตามงบรายปี + ติ๊กหักล่วงหน้าและดอกเบี้ย', { ...DEFAULT_PREFS, preset: 'year', year: 2026, expenseBasis: 'pnl', parts: { fee: true, upfront: true, interest: true } }],
    ['หักตามงบที่ไม่ครบ (มีเหตุผลที่คิดไม่ได้)', { ...DEFAULT_PREFS, preset: 'custom', from: '2026-01', to: '2026-03', expenseBasis: 'pnl' }],
    ['ไม่นับค่าเช่า', { ...DEFAULT_PREFS, preset: 'year', year: 2026, excludeRent: true }],
  ]
  for (const [label, prefs] of cases) {
    const summary = buildFinanceSummary(input, prefs)
    const m = buildManagerReport(summary, { now })
    const html = renderManagerReportHtml(m)
    assert.deepEqual(programMentions(html), { source: 1, others: 0 }, label)
    assert.ok(m.notes[m.notes.length - 1].startsWith('ที่มา: ข้อมูล FlowAccount ณ วันที่ 12 ธ.ค. 69'), `${label}: บรรทัดที่มายังบอกแหล่งข้อมูล`)
    assert.ok(/FlowAccount/.test(describeFormula(summary)), `${label}: สูตรของหน้า /finance ไม่เปลี่ยน`)
  }
  const def = buildManagerReport(buildFinanceSummary(input, DEFAULT_PREFS), { now })
  assert.equal(def.incomeParts[0].label, 'ค่าบริการตามใบเสร็จรับเงิน')
  assert.ok(def.incomeParts.some((p) => p.label.startsWith('ใบเสร็จรับเงินที่ไม่ตรงกับสัญญาในระบบ (')))
  assert.ok(renderManagerReportHtml(def).includes('<td>รวมค่าใช้จ่ายตามเอกสาร</td>'))
  const pnl = buildManagerReport(buildFinanceSummary(input, cases[1][1]), { now })
  assert.equal(pnl.formula, 'รายได้สุทธิ = ค่าบริการตามใบเสร็จรับเงิน + ดอกเบี้ยจากสัญญาเงินทุนบริษัท − ค่าใช้จ่ายตามงบกำไรขาดทุนของบริษัท')
  assert.ok(renderManagerReportHtml(pnl).includes('<td>รวมค่าใช้จ่ายตามงบกำไรขาดทุน (งบรายปี ปี 2569)</td>'))
  const short = buildManagerReport(buildFinanceSummary(input, cases[2][1]), { now })
  assert.ok(short.expenseReason && !short.expenseReason.includes('FlowAccount'))
  // ลิงก์ที่สร้างไว้แล้วเก็บป้ายเดิม: แถวรวม ป้ายค่าใช้จ่าย และคำกำกับเดือนมาจากตัวแสดงผล จึงเป็นคำกลางด้วย ส่วนสูตรและหมายเหตุที่แช่แข็งไว้คงเดิม
  assert.equal(plainWording('งบในสำเนายังไม่มีเงินเดือนเดือนนี้ ใช้ยอดจากไฟล์แทน (ซิงก์ FlowAccount ใหม่)'), 'งบในสำเนายังไม่มีเงินเดือนเดือนนี้ ใช้ยอดจากไฟล์แทน (ซิงก์ข้อมูลบัญชีใหม่)')
  assert.equal(plainWording('FlowAccount ลงเงินเดือนไว้ด้วย หักออกจากงบแล้ว'), 'ลงเงินเดือนไว้ในงบด้วย หักออกจากงบแล้ว')
  assert.equal(plainWording(null), '')
})
