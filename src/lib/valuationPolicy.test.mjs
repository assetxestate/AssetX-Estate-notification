import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_POLICY_NUMBERS, BAND_META, POLICY_FIELDS, POLICY_GROUPS, CODE_POLICY, NOTE_MIN, PUBLISH_BODY_MAX_CHARS, EDITED_BY_MAX,
  normalizePolicyNumbers, isPolicyNumbers, assertPolicyNumbers, policyDiff, samePolicyNumbers, cloneDefaultNumbers,
  toDisplayValue, fromDisplayValue, formatPolicyValue, fieldByPath,
  policyFromRow, resolvePolicyLoad, policyAlert, policySourceText, policyVersionLabel, policyRecord, numbersForRow,
  validatePublishBody, historyEntry, getPolicyValue, setPolicyValue, policyPathKeys,
} from './valuationPolicy.js'

// ตัวเลขทุกตัวสมมติ ไม่ใช่นโยบายจริงของบริษัท
const getPath = getPolicyValue

test('เส้นทางของช่อง: ชื่อประเภทย่อยที่มีจุด (น.ส.3 · ส.ค.1) ถือเป็นคีย์เดียว · เส้นทางอื่นแยกตามจุดปกติ · เขียนแล้วอ่านกลับได้', () => {
  assert.deepEqual(policyPathKeys('baseFsvRate.ที่ดินเปล่า (น.ส.3)'), ['baseFsvRate', 'ที่ดินเปล่า (น.ส.3)'])
  assert.deepEqual(policyPathKeys('bands.2.ltvMax'), ['bands', '2', 'ltvMax'])
  assert.deepEqual(policyPathKeys('safeFsvShare'), ['safeFsvShare'])
  assert.equal(getPolicyValue(DEFAULT_POLICY_NUMBERS, 'baseFsvRate.ที่ดินเปล่า (น.ส.3)'), 0.65)
  assert.equal(getPolicyValue(DEFAULT_POLICY_NUMBERS, 'baseFsvRate.ที่ดินเปล่า (ส.ค.1)'), 0.6)
  assert.equal(getPolicyValue(DEFAULT_POLICY_NUMBERS, 'bands.4.ltvMax'), 45)
  const n = cloneDefaultNumbers()
  setPolicyValue(n, 'baseFsvRate.ที่ดินเปล่า (น.ส.3)', 0.5)
  assert.equal(n.baseFsvRate['ที่ดินเปล่า (น.ส.3)'], 0.5)
  assert.equal('ที่ดินเปล่า (น' in n.baseFsvRate, false)
  // ทำความสะอาดแล้วค่าที่แก้ยังอยู่ ไม่ถูกมองว่าขาด
  const r = normalizePolicyNumbers(n)
  assert.deepEqual(r.missing, [])
  assert.equal(r.numbers.baseFsvRate['ที่ดินเปล่า (น.ส.3)'], 0.5)
  assert.deepEqual(policyDiff(DEFAULT_POLICY_NUMBERS, r.numbers).map((d) => d.path), ['baseFsvRate.ที่ดินเปล่า (น.ส.3)'])
})
const FIRST_SUBTYPE = Object.keys(DEFAULT_POLICY_NUMBERS.baseFsvRate)[0]
const row = (over = {}) => ({ id: 1, version: 3, numbers: cloneDefaultNumbers(), note: 'ปรับตามที่นายทุนแจ้ง', edited_by: 'ทีมงาน', created_at: '2026-12-07T03:00:00Z', ...over })

test('ค่าตั้งต้น: ผ่านตัวทำความสะอาดครบทุกช่อง ไม่มี defaultLtv · ทุกช่องบนหน้าจอมีกลุ่ม · ก้อนถูกแช่แข็ง', () => {
  const r = normalizePolicyNumbers(DEFAULT_POLICY_NUMBERS)
  assert.deepEqual(r.problems, [])
  assert.deepEqual(r.missing, [])
  assert.deepEqual(r.unknown, [])
  assert.deepEqual(r.numbers, DEFAULT_POLICY_NUMBERS)
  assert.equal(DEFAULT_POLICY_NUMBERS.bands.length, BAND_META.length)
  assert.equal('defaultLtv' in DEFAULT_POLICY_NUMBERS, false)
  assert.ok(Object.isFrozen(DEFAULT_POLICY_NUMBERS) && Object.isFrozen(DEFAULT_POLICY_NUMBERS.bands[0]) && Object.isFrozen(DEFAULT_POLICY_NUMBERS.recovery))
  assert.throws(() => { DEFAULT_POLICY_NUMBERS.recovery.brokerPct = 9 }, TypeError)
  const groups = POLICY_GROUPS.map((g) => g.key)
  for (const f of POLICY_FIELDS) {
    assert.ok(groups.includes(f.group), f.path)
    assert.ok(fieldByPath(f.path) === f)
    assert.notEqual(getPath(DEFAULT_POLICY_NUMBERS, f.path), undefined, f.path)
  }
  // ขอบล่างต้องไม่ทำให้อัตราบังคับขายต่ำกว่าพื้นของ clampFsvRate (0.30): 0.40 × 0.75 = 0.30
  assert.equal(fieldByPath(`baseFsvRate.${FIRST_SUBTYPE}`).min, 0.4)
  assert.equal(fieldByPath('bands.4.fsvAdj').min, 0.75)
})

test('ตัวทำความสะอาด: bands ไม่ครบ/ขอบคะแนนไม่ตรง/กลุ่มเสี่ยงกว่าได้มากกว่า/นอกช่วง/อ่านไม่ได้/ตัวเลือกไม่มี = problems', () => {
  const three = normalizePolicyNumbers({ ...cloneDefaultNumbers(), bands: DEFAULT_POLICY_NUMBERS.bands.slice(0, 3) })
  assert.ok(three.problems.some((p) => p.path === 'bands'))
  const wrongScore = cloneDefaultNumbers(); wrongScore.bands[1].maxScore = 31
  assert.ok(normalizePolicyNumbers(wrongScore).problems.some((p) => p.path === 'bands.1.maxScore'))
  const inverted = cloneDefaultNumbers(); inverted.bands[2].ltvMax = 80
  assert.ok(normalizePolicyNumbers(inverted).problems.some((p) => p.path === 'bands.2.ltvMax' && /เสี่ยงน้อยกว่า/.test(p.message)))
  const low = cloneDefaultNumbers(); low.baseFsvRate[FIRST_SUBTYPE] = 0.2
  assert.ok(normalizePolicyNumbers(low).problems.some((p) => p.path === `baseFsvRate.${FIRST_SUBTYPE}` && /นอกช่วง/.test(p.message)))
  const text = cloneDefaultNumbers(); text.recovery.brokerPct = 'abc'
  assert.ok(normalizePolicyNumbers(text).problems.some((p) => p.path === 'recovery.brokerPct'))
  const badChoice = cloneDefaultNumbers(); badChoice.recovery.sellerType = 'alien'
  assert.ok(normalizePolicyNumbers(badChoice).problems.some((p) => p.path === 'recovery.sellerType'))
  // ช่องที่เสียถูกแทนด้วยค่าตั้งต้นในผล แต่ผู้เรียกต้องดู problems ก่อน
  assert.equal(normalizePolicyNumbers(text).numbers.recovery.brokerPct, DEFAULT_POLICY_NUMBERS.recovery.brokerPct)
  // ปัดทศนิยม: สัดส่วน 4 ตำแหน่ง · % 2 ตำแหน่ง · ปีเป็นจำนวนเต็ม
  const rounded = normalizePolicyNumbers({ ...cloneDefaultNumbers(), safeFsvShare: 0.123456, recovery: { ...DEFAULT_POLICY_NUMBERS.recovery, brokerPct: 2.555, holdingYears: 3.4 } }).numbers
  assert.equal(rounded.safeFsvShare, 0.1235)
  assert.equal(rounded.recovery.brokerPct, 2.56)
  assert.equal(rounded.recovery.holdingYears, 3)
  // รับตัวเลขที่มาเป็นสตริง (jsonb/ช่องกรอก)
  assert.equal(normalizePolicyNumbers({ ...cloneDefaultNumbers(), maxMarketShare: '0.6' }).numbers.maxMarketShare, 0.6)
})

test('ตัวทำความสะอาด: คีย์ที่ไม่รู้จัก (รวม __proto__) ถูกรายงาน ไม่ถูกคัดลอก และไม่ทำให้ Object.prototype เปลี่ยน · ช่องที่ขาดใช้ค่าตั้งต้นและบอกไว้', () => {
  const poison = JSON.parse('{"__proto__": {"polluted": true}, "extra": 1, "baseFsvRate": {"ไม่มีจริง": 0.5}, "recovery": {"x": 1}, "bands": [{"maxScore": 15, "fsvAdj": 1, "ltvMax": 75, "bonus": 1}, {"maxScore": 30, "fsvAdj": 0.98, "ltvMax": 70}, {"maxScore": 50, "fsvAdj": 0.95, "ltvMax": 65}, {"maxScore": 70, "fsvAdj": 0.88, "ltvMax": 55}, {"maxScore": 100, "fsvAdj": 0.78, "ltvMax": 45}]}')
  const r = normalizePolicyNumbers(poison)
  assert.ok(r.unknown.includes('__proto__'))
  assert.ok(r.unknown.includes('extra'))
  assert.ok(r.unknown.includes('baseFsvRate.ไม่มีจริง'))
  assert.ok(r.unknown.includes('recovery.x'))
  assert.ok(r.unknown.includes('bands.0.bonus'))
  assert.equal(({}).polluted, undefined)
  assert.equal('ไม่มีจริง' in r.numbers.baseFsvRate, false)
  assert.equal('polluted' in r.numbers, false)
  assert.deepEqual(r.problems, [])
  assert.ok(r.missing.includes('baseFsvFallback') && r.missing.includes('recovery.brokerPct'))
  assert.equal(r.numbers.baseFsvFallback, DEFAULT_POLICY_NUMBERS.baseFsvFallback)
  // ไม่ใช่ object เลย = ทุกช่องขาด ไม่พัง
  assert.equal(normalizePolicyNumbers(null).missing.length, POLICY_FIELDS.length)
  assert.equal(normalizePolicyNumbers('x').problems.length, 0)
})

test('สเกลแสดงผล: สัดส่วนเป็นร้อยละ ไป-กลับทุกช่องของค่าตั้งต้นไม่เพี้ยน · อ่านไม่ได้ = NaN · ว่าง = ว่าง', () => {
  const ratio = fieldByPath('safeFsvShare')
  assert.equal(toDisplayValue(ratio, 0.35), '35')
  assert.equal(fromDisplayValue(ratio, '35'), 0.35)
  assert.equal(fromDisplayValue(ratio, '36.5'), 0.365)
  assert.equal(fromDisplayValue(ratio, ' 40 % '), 0.4)
  assert.equal(formatPolicyValue(ratio, 0.35), '35%')
  assert.ok(Number.isNaN(fromDisplayValue(ratio, 'abc')))
  assert.equal(fromDisplayValue(ratio, ''), '')
  assert.equal(toDisplayValue(ratio, null), '')
  assert.equal(formatPolicyValue(ratio, undefined), '—')
  const pct = fieldByPath('bands.0.ltvMax')
  assert.equal(toDisplayValue(pct, 75), '75')
  assert.equal(fromDisplayValue(pct, '70'), 70)
  assert.equal(formatPolicyValue(pct, 75), '75%')
  const choice = fieldByPath('recovery.sellerType')
  assert.equal(formatPolicyValue(choice, 'company'), 'นิติบุคคล')
  assert.equal(fromDisplayValue(choice, 'company'), 'company')
  const years = fieldByPath('recovery.holdingYears')
  assert.equal(formatPolicyValue(years, 2), '2')
  for (const field of POLICY_FIELDS) {
    const v = getPath(DEFAULT_POLICY_NUMBERS, field.path)
    assert.equal(fromDisplayValue(field, toDisplayValue(field, v)), v, field.path)
  }
})

test('isPolicyNumbers/assertPolicyNumbers: รับเฉพาะชุดตัวเลข ส่ง policy ทั้งก้อนหรือของอื่นต้องพังพร้อมบอกที่', () => {
  assert.equal(isPolicyNumbers(DEFAULT_POLICY_NUMBERS), true)
  assert.equal(isPolicyNumbers(cloneDefaultNumbers()), true)
  assert.equal(isPolicyNumbers(CODE_POLICY), false)
  assert.equal(isPolicyNumbers(null), false)
  assert.equal(isPolicyNumbers({ ...cloneDefaultNumbers(), bands: [] }), false)
  assert.equal(assertPolicyNumbers(DEFAULT_POLICY_NUMBERS), DEFAULT_POLICY_NUMBERS)
  assert.throws(() => assertPolicyNumbers(CODE_POLICY, 'computeValuation'), /computeValuation.*policy ทั้งก้อน/)
  assert.throws(() => assertPolicyNumbers(undefined), /undefined/)
})

test('policyDiff/samePolicyNumbers: บอกช่องที่ต่างพร้อมข้อความ · ลำดับคีย์ของ jsonb ไม่ทำให้ต่าง', () => {
  const changed = cloneDefaultNumbers()
  changed.recovery.brokerPct = 5
  changed.bands[4].ltvMax = 40
  const diffs = policyDiff(DEFAULT_POLICY_NUMBERS, changed)
  assert.deepEqual(diffs.map((d) => d.path), ['bands.4.ltvMax', 'recovery.brokerPct'])
  assert.equal(diffs[0].fromText, '45%')
  assert.equal(diffs[0].toText, '40%')
  assert.equal(diffs[1].group, 'recovery')
  assert.deepEqual(policyDiff(DEFAULT_POLICY_NUMBERS, cloneDefaultNumbers()), [])
  assert.equal(samePolicyNumbers(DEFAULT_POLICY_NUMBERS, cloneDefaultNumbers()), true)
  const reordered = Object.fromEntries(Object.entries(cloneDefaultNumbers()).reverse())
  assert.equal(samePolicyNumbers(DEFAULT_POLICY_NUMBERS, reordered), true)
  assert.equal(samePolicyNumbers(DEFAULT_POLICY_NUMBERS, changed), false)
})

test('resolvePolicyLoad: ตารางคือความจริง (ok/noVersion/missingTable) · โหลดไม่ได้ใช้รุ่นที่เก็บไว้ (warn) หรือค่าในโค้ดแบบ danger · รุ่นที่ตัวเลขเสียไม่ถูกใช้', () => {
  const ok = resolvePolicyLoad({ status: 'ok', payload: { active: row(), history: [] } })
  assert.equal(ok.source, 'table')
  assert.equal(ok.version, 3)
  assert.equal(ok.note, 'ปรับตามที่นายทุนแจ้ง')
  assert.equal(policyAlert(ok), 'ok')
  assert.match(policySourceText(ok), /^ตัวเลขนโยบาย: รุ่น 3 \(ประกาศ /)

  const none = resolvePolicyLoad({ status: 'ok', payload: { active: null, history: [] } })
  assert.equal(none.source, 'code')
  assert.equal(none.reason, 'noVersion')
  assert.equal(policyAlert(none), 'info')
  assert.equal(none.numbers, DEFAULT_POLICY_NUMBERS)

  const bad = resolvePolicyLoad({ status: 'ok', payload: [] })
  assert.equal(bad.reason, 'badPayload')
  assert.equal(policyAlert(bad), 'danger')
  assert.equal(resolvePolicyLoad({ status: 'ok', payload: { history: [] } }).reason, 'badPayload')

  const missing = resolvePolicyLoad({ status: 'missingTable' })
  assert.equal(missing.reason, 'missingTable')
  assert.equal(policyAlert(missing), 'info')
  assert.match(policySourceText(missing), /ยังไม่ได้รัน supabase_valuation_policy\.sql/)

  const cached = resolvePolicyLoad({ status: 'offline', cached: { row: row({ version: 2 }), at: '2026-12-06T00:00:00Z' } })
  assert.equal(cached.source, 'cache')
  assert.equal(cached.version, 2)
  assert.equal(cached.reason, 'offline')
  assert.equal(cached.cachedAt, '2026-12-06T00:00:00Z')
  assert.equal(policyAlert(cached), 'warn')
  assert.match(policySourceText(cached), /รุ่น 2 ที่เก็บไว้ในเครื่อง.*ติดต่อเซิร์ฟเวอร์ไม่ได้/)

  // ไม่มีสำรอง หรือสำรองเสีย → ค่าในโค้ดแบบไม่รู้ความจริง
  const noCache = resolvePolicyLoad({ status: 'offline' })
  assert.equal(noCache.source, 'code')
  assert.equal(noCache.reason, 'offline')
  assert.equal(policyAlert(noCache), 'danger')
  const badCache = resolvePolicyLoad({ status: 'unauthorized', cached: { row: { version: 'x', numbers: {} } } })
  assert.equal(badCache.source, 'code')
  assert.equal(badCache.reason, 'unauthorized')
  assert.equal(policyAlert(badCache), 'danger')
  assert.equal(resolvePolicyLoad({ status: 'weird' }).reason, 'error')

  // รุ่นในตารางมีตัวเลขเสีย → ไม่ใช้ บอกรุ่นและจำนวนช่อง และเตือนแบบ danger
  const badRow = row()
  badRow.numbers.bands = []
  const invalid = resolvePolicyLoad({ status: 'ok', payload: { active: badRow } })
  assert.equal(invalid.source, 'code')
  assert.equal(invalid.reason, 'invalidVersion')
  assert.equal(invalid.badVersion, 3)
  assert.ok(invalid.badProblems.length >= 1)
  assert.equal(invalid.problems.length, 0) // problems ของนโยบายที่ใช้จริง (ค่าในโค้ด) ว่าง · ของรุ่นเสียอยู่ใน badProblems
  assert.deepEqual(invalid.numbers, DEFAULT_POLICY_NUMBERS)
  assert.equal(policyAlert(invalid), 'danger')
  assert.match(policySourceText(invalid), /รุ่น 3 ในตารางมีตัวเลขที่ใช้ไม่ได้ \(\d+ ช่อง\)/)
  // เลขรุ่นไม่ใช่จำนวนเต็มบวกก็ถือว่าเสีย
  assert.equal(resolvePolicyLoad({ status: 'ok', payload: { active: row({ version: 0 }) } }).reason, 'invalidVersion')
  assert.equal(policyFromRow(null), CODE_POLICY)
})

test('ป้ายรุ่น · สิ่งที่จดกับรายการ · ตัวเลขของแถวเก่า: ไม่มีบันทึก = "ไม่ทราบรุ่น" ไม่ใช่รุ่น 0 · แถวที่จดรุ่นไว้คิดด้วยรุ่นของตัวเองแม้รุ่นปัจจุบันเปลี่ยน', () => {
  assert.equal(policyVersionLabel(null), 'ไม่ทราบรุ่น (บันทึกก่อน 7 ธ.ค. 2569)')
  assert.doesNotMatch(policyVersionLabel(undefined), /รุ่น 0/)
  const tablePolicy = policyFromRow(row())
  const rec = policyRecord(tablePolicy, '2026-12-07T04:00:00Z')
  assert.equal(rec.version, 3)
  assert.equal(rec.source, 'table')
  assert.equal(rec.at, '2026-12-07T04:00:00Z')
  assert.deepEqual(rec.numbers, DEFAULT_POLICY_NUMBERS)
  assert.equal('reason' in rec, false)
  assert.notEqual(rec.numbers, tablePolicy.numbers) // สำเนา ไม่ใช่อ้างอิงเดียวกัน
  assert.equal(policyVersionLabel(rec), 'รุ่น 3')
  assert.equal(policyVersionLabel(policyRecord(CODE_POLICY)), 'ค่าในโค้ด')
  assert.equal(policyVersionLabel(policyRecord({ ...CODE_POLICY, reason: 'noVersion' })), 'ค่าในโค้ด')
  assert.equal(policyVersionLabel(policyRecord({ ...CODE_POLICY, reason: 'offline' })), 'ค่าในโค้ด (ติดต่อเซิร์ฟเวอร์ไม่ได้)')
  assert.equal(policyVersionLabel({ version: 2, source: 'cache' }), 'รุ่น 2 (ค่าที่เก็บไว้ในเครื่อง)')

  const changed = cloneDefaultNumbers()
  changed.recovery.brokerPct = 5
  const current = policyFromRow(row({ version: 4, numbers: changed }))
  const withRecord = numbersForRow({ formSnapshot: { policy: rec } }, current)
  assert.equal(withRecord.fromRow, true)
  assert.equal(withRecord.numbers.recovery.brokerPct, 3)
  assert.match(withRecord.label, /รุ่น 3 ที่ใช้ตอนบันทึก/)
  const without = numbersForRow({ formSnapshot: {} }, current)
  assert.equal(without.fromRow, false)
  assert.equal(without.numbers.recovery.brokerPct, 5)
  assert.match(without.label, /รุ่น 4.*ไม่ได้จดรุ่นไว้/)
  assert.equal(numbersForRow(null, current).fromRow, false)
  assert.equal(numbersForRow({}, CODE_POLICY).numbers, DEFAULT_POLICY_NUMBERS)
  const broken = { ...rec, numbers: { ...rec.numbers, bands: [] } }
  assert.equal(numbersForRow({ formSnapshot: { policy: broken } }, current).fromRow, false)
})

test('validatePublishBody: รุ่นแรกเท่าค่าในโค้ดได้ · เท่ารุ่นเดิม = 409 noChange · base_version ล้าสมัย = 409 conflict · หมายเหตุสั้น/ตัวเลขเสีย/คีย์แปลก = 400 · ใหญ่เกิน = 413', () => {
  const good = { action: 'publish', numbers: cloneDefaultNumbers(), note: 'ปรับตามที่นายทุนแจ้ง', edited_by: 'ทีมงาน', base_version: 0 }
  const first = validatePublishBody(good, { activeVersion: 0, activeNumbers: null })
  assert.equal(first.ok, true)
  assert.equal(first.baseVersion, 0)
  assert.equal(first.note, 'ปรับตามที่นายทุนแจ้ง')
  assert.equal(first.editedBy, 'ทีมงาน')
  assert.deepEqual(first.numbers, DEFAULT_POLICY_NUMBERS)

  const same = validatePublishBody({ ...good, base_version: 1 }, { activeVersion: 1, activeNumbers: cloneDefaultNumbers() })
  assert.equal(same.ok, false)
  assert.equal(same.status, 409)
  assert.equal(same.noChange, true)
  const stale = validatePublishBody({ ...good, base_version: 0 }, { activeVersion: 2, activeNumbers: cloneDefaultNumbers() })
  assert.equal(stale.status, 409)
  assert.equal(stale.conflict, true)
  assert.equal(stale.current, 2)
  const changed = cloneDefaultNumbers()
  changed.recovery.brokerPct = 4
  const next = validatePublishBody({ ...good, numbers: changed, base_version: 1 }, { activeVersion: 1, activeNumbers: cloneDefaultNumbers() })
  assert.equal(next.ok, true)
  assert.equal(next.numbers.recovery.brokerPct, 4)

  assert.equal(validatePublishBody({ ...good, note: 'สั้น' }).status, 400)
  assert.ok('สั้น'.length < NOTE_MIN)
  assert.equal(validatePublishBody({ ...good, note: undefined }).status, 400)
  const badNumbers = cloneDefaultNumbers()
  badNumbers.safeFsvShare = 5
  const bad = validatePublishBody({ ...good, numbers: badNumbers })
  assert.equal(bad.status, 400)
  assert.ok(bad.problems.some((p) => p.path === 'safeFsvShare'))
  const unknown = validatePublishBody({ ...good, numbers: { ...cloneDefaultNumbers(), defaultLtv: 50 } })
  assert.equal(unknown.status, 400)
  assert.ok(unknown.problems.some((p) => p.path === 'defaultLtv' && /ไม่รู้จัก/.test(p.message)))
  assert.equal(validatePublishBody({ ...good, note: 'x'.repeat(PUBLISH_BODY_MAX_CHARS) }).status, 413)
  assert.equal(validatePublishBody({ action: 'publish' }).status, 400)
  assert.equal(validatePublishBody({ ...good, numbers: [] }).status, 400)
  assert.equal(validatePublishBody({ ...good, base_version: -1 }).status, 400)
  assert.equal(validatePublishBody({ ...good, base_version: 1.5 }).status, 400)
  assert.equal(validatePublishBody({ ...good, base_version: undefined }).status, 400)
  assert.equal(validatePublishBody(null).status, 400)
  assert.equal(validatePublishBody({ ...good, edited_by: 'ก'.repeat(100) }).editedBy.length, EDITED_BY_MAX)
  // ประวัติไม่ส่งตัวเลข และตัดหมายเหตุ
  const entry = historyEntry(row({ note: 'ย'.repeat(300) }))
  assert.equal(entry.note.length, 200)
  assert.deepEqual(Object.keys(entry).sort(), ['createdAt', 'editedBy', 'note', 'version'])
})

test('resolvePolicyLoad: รูปแบบแปลก/รุ่นเสียก็ "ไม่รู้ความจริง" → ใช้รุ่นที่เก็บไว้ในเครื่องถ้ายังใช้ได้ (เตือน) ไม่มีก็ค่าในโค้ดแบบ danger · รุ่นเสียบอก badVersion ให้ประกาศรุ่นแก้ได้', () => {
  const cached = { row: row({ version: 2 }), at: '2026-12-06T00:00:00Z' }
  const badPayload = resolvePolicyLoad({ status: 'ok', payload: [], cached })
  assert.equal(badPayload.source, 'cache')
  assert.equal(badPayload.version, 2)
  assert.equal(badPayload.reason, 'badPayload')
  assert.equal(policyAlert(badPayload), 'warn')
  assert.match(policySourceText(badPayload), /รุ่น 2 ที่เก็บไว้ในเครื่อง.*รูปแบบที่ไม่รู้จัก/)

  const badRow = row()
  badRow.numbers.bands = []
  const invalidCached = resolvePolicyLoad({ status: 'ok', payload: { active: badRow }, cached })
  assert.equal(invalidCached.source, 'cache')
  assert.equal(invalidCached.version, 2)
  assert.equal(invalidCached.reason, 'invalidVersion')
  assert.equal(invalidCached.badVersion, 3)
  assert.ok(invalidCached.badProblems.length >= 1)
  assert.equal(invalidCached.problems.length, 0)
  assert.equal(policyAlert(invalidCached), 'warn')

  // สำรองในเครื่องเสียเอง → ค่าในโค้ดแบบ danger พร้อม badVersion
  const noGood = resolvePolicyLoad({ status: 'ok', payload: { active: badRow }, cached: { row: { version: 'x', numbers: {} } } })
  assert.equal(noGood.source, 'code')
  assert.equal(noGood.reason, 'invalidVersion')
  assert.equal(noGood.badVersion, 3)
  assert.equal(policyAlert(noGood), 'danger')
  // ตารางคือความจริงเมื่อโหลดได้: ไม่หยิบสำรองมาใช้แทนรุ่นจริง
  assert.equal(resolvePolicyLoad({ status: 'ok', payload: { active: row(), history: [] }, cached }).source, 'table')
  assert.equal(resolvePolicyLoad({ status: 'ok', payload: { active: null }, cached }).reason, 'noVersion')
  assert.equal(resolvePolicyLoad({ status: 'missingTable', cached }).reason, 'missingTable')
})

test('validatePublishBody: รุ่นปัจจุบันที่ตัวเลขเสียรับรุ่นแก้แม้เท่าค่าในโค้ด · รุ่นปัจจุบันปกติที่เท่ากันทุกช่องยังเป็น 409 noChange', () => {
  const body = { numbers: cloneDefaultNumbers(), note: 'แก้รุ่นที่เสีย', base_version: 3 }
  const broken = cloneDefaultNumbers()
  broken.bands = []
  const fixed = validatePublishBody(body, { activeVersion: 3, activeNumbers: broken })
  assert.equal(fixed.ok, true)
  assert.equal(fixed.baseVersion, 3)
  const same = validatePublishBody(body, { activeVersion: 3, activeNumbers: cloneDefaultNumbers() })
  assert.equal(same.ok, false)
  assert.equal(same.status, 409)
  assert.equal(same.noChange, true)
  // base_version ต้องเป็นรุ่นที่เสียนั้น ไม่ใช่รุ่นสำรองในเครื่อง
  const wrongBase = validatePublishBody({ ...body, base_version: 2 }, { activeVersion: 3, activeNumbers: broken })
  assert.equal(wrongBase.status, 409)
  assert.equal(wrongBase.conflict, true)
})
