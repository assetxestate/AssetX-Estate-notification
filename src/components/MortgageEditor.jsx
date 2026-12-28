// ฟอร์มแฟ้มจำนองของหน้า /land-docs (เจ้าของขอ 28 ธ.ค. 2569) — รูปแบบข้อมูลใน src/lib/landDocsMortgage.js
// ช่องกรอก ทะเบียนบุคคล ที่ตั้ง โฉนด และพยาน ใช้ตัวเดียวกับฟอร์มขายฝาก (LandDocsEditor.jsx) · ไฟล์นี้ไม่เรียก API เอง
// ข้อความด่านตรวจมาจาก validateMortgage (ตรรกะเดียวกับตัวพิมพ์) แสดงในหมวดของมัน และรวมไว้ในกล่อง "ตรวจและพิมพ์"
import React from 'react'
import { MAX_EXTRA_CLAUSES, POA_SPLIT, normalizePerson } from '../lib/landDocs.js'
import {
  INTEREST_PERIODS, LENDER_TYPES, MORTGAGE_PAYMENT_METHODS, MORTGAGE_PROPERTY_KINDS, mortgageGroupAmounts,
} from '../lib/landDocsMortgage.js'
import { idDigits, isValidThaiId, moneyText, numberText, personName, termText, thaiDateShort, toSatang } from '../lib/thaiDocText.js'
import { messagesBySection, setIn } from '../lib/landDocsDraft.js'
import {
  Check, DateField, DeedList, Field, Options, PREFIXES, PersonFields, PlacePicker, RegistryBar, Section, TextInput, WitnessInputs, idHint,
} from './LandDocsEditor.jsx'

// ---------- ผู้ให้กู้เป็นบริษัท ----------

// เลขทะเบียนนิติบุคคล 13 หลัก ใช้หลักตรวจสอบแบบเดียวกับเลขบัตรประชาชน
function regNoHint(value) {
  const digits = idDigits(value)
  if (!digits.length) return ['เลข 13 หลักตามหนังสือรับรองบริษัท (พิมพ์ในช่องเลขประจำตัวของ ท.ด.21)', '']
  if (digits.length !== 13) return [`ได้ ${digits.length} หลัก ต้องมี 13 หลัก`, 'bad']
  if (!isValidThaiId(digits)) return ['หลักสุดท้ายไม่ตรงกับเลขที่เหลือ — ดูจากหนังสือรับรองบริษัทอีกครั้ง', 'bad']
  return [`ถูกต้อง · ${digits}`, 'good']
}

function CompanyFields({ value, onChange }) {
  const co = value || {}
  const address = co.address || {}
  const director = co.director || {}
  const bank = co.bank || {}
  const set = (key) => (next) => onChange({ ...co, [key]: next })
  const setAddress = (key) => (next) => onChange({ ...co, address: { ...address, [key]: next } })
  const patchAddress = (patch) => onChange({ ...co, address: { ...address, ...patch } })
  const setDirector = (key) => (next) => onChange({ ...co, director: { ...director, [key]: next } })
  const setBank = (key) => (next) => onChange({ ...co, bank: { ...bank, [key]: next } })
  const [regHint, regKind] = regNoHint(co.regNo)
  const [dirHint, dirKind] = idDigits(director.idNo).length ? idHint(director.idNo) : ['ไม่บังคับ · ใส่แล้วระบบตรวจเลขให้', '']
  const laneHint = 'พิมพ์ในสัญญา แต่ไม่พิมพ์ใน ท.ด.21'
  return (
    <>
      <div className="ld-grid">
        <Field label="ชื่อบริษัทตามหนังสือรับรอง" wide><TextInput value={co.name} onChange={set('name')} placeholder="บริษัท … จำกัด" /></Field>
        <Field label="เลขทะเบียนนิติบุคคล" hint={regHint} hintKind={regKind}>
          <TextInput value={co.regNo} onChange={set('regNo')} inputMode="numeric" maxLength={17} />
        </Field>
        <Field label="เบอร์โทร (ไม่บังคับ)" hint="พิมพ์ในช่องโทรศัพท์ของ ท.ด.21"><TextInput value={co.phone} onChange={set('phone')} inputMode="tel" /></Field>
      </div>
      <h3>ที่ตั้งสำนักงานตามหนังสือรับรอง</h3>
      <div className="ld-grid">
        <Field label="เลขที่"><TextInput value={address.houseNo} onChange={setAddress('houseNo')} /></Field>
        <Field label="หมู่ที่"><TextInput value={address.moo} onChange={setAddress('moo')} inputMode="numeric" /></Field>
        <Field label="หมู่บ้าน / อาคาร" hint={laneHint}><TextInput value={address.village} onChange={setAddress('village')} /></Field>
        <Field label="ตรอก / ซอย" hint={laneHint}><TextInput value={address.soi} onChange={setAddress('soi')} /></Field>
        <Field label="ถนน"><TextInput value={address.road} onChange={setAddress('road')} /></Field>
        <PlacePicker value={address} onChange={patchAddress} withPostcode source="หนังสือรับรองบริษัท" />
      </div>
      <h3>กรรมการผู้มีอำนาจลงนามแทนบริษัท</h3>
      <p className="ld-hint">ชื่อนี้พิมพ์ในสัญญา (“… โดย …”) และช่องลงชื่อผู้มอบอำนาจของ ท.ด.21 · สำเนาบัตรที่แนบ ท.ด.21 ใช้ชื่อนี้ · ตรวจกับหนังสือรับรองบริษัทว่าลงนามคนเดียวได้</p>
      <div className="ld-grid">
        <Field label="คำนำหน้า"><TextInput value={director.prefix} onChange={setDirector('prefix')} list="ld-prefixes" placeholder="นาย / นาง / นางสาว" /></Field>
        <Field label="ชื่อ"><TextInput value={director.firstName} onChange={setDirector('firstName')} /></Field>
        <Field label="นามสกุล"><TextInput value={director.lastName} onChange={setDirector('lastName')} /></Field>
        <Field label="เลขบัตรประชาชนของกรรมการ" hint={dirHint} hintKind={dirKind}>
          <TextInput value={director.idNo} onChange={setDirector('idNo')} inputMode="numeric" maxLength={17} />
        </Field>
      </div>
      <h3>บัญชีรับชำระดอกเบี้ย (พิมพ์ในใบสรุปยอด)</h3>
      <div className="ld-grid">
        <Field label="ธนาคาร"><TextInput value={bank.name} onChange={setBank('name')} /></Field>
        <Field label="ชื่อบัญชี" wide><TextInput value={bank.accountName} onChange={setBank('accountName')} /></Field>
        <Field label="เลขที่บัญชี"><TextInput value={bank.accountNo} onChange={setBank('accountNo')} inputMode="numeric" /></Field>
      </div>
    </>
  )
}

// ---------- เงิน ----------

function CalcBox({ k, terms }) {
  if (!k?.ready) {
    return <div className="ld-calc"><div className="ld-calc-empty">ใส่เงินกู้ อัตราดอกเบี้ย ระยะเวลา และเดือนที่ชำระล่วงหน้าให้ครบ เพื่อดูยอดที่ระบบคำนวณ</div></div>
  }
  const first = k.schedule[0]
  const last = k.schedule[k.schedule.length - 1]
  const yearly = k.period === 12
  const rows = [
    yearly ? ['ดอกเบี้ยต่อปี (ปีเต็ม)', `${moneyText(k.yearly)} บาท`] : ['ดอกเบี้ยต่อเดือน', `${moneyText(k.monthly)} บาท`],
    [`ดอกเบี้ยทั้งสัญญา (${termText(k.term)})`, `${moneyText(k.interestTotal)} บาท`, true],
    k.prepaid > 0 ? [`ชำระดอกเบี้ยล่วงหน้า ${k.prepaid} เดือน (หักวันทำสัญญา)`, `${moneyText(k.prepaidAmount)} บาท`] : null,
    k.brokerFee > 0 ? ['ค่านายหน้า', `${moneyText(k.brokerFee)} บาท`] : null,
    k.lenderFee > 0 ? ['ค่าธรรมเนียมที่ผู้ให้กู้ได้รับ', `${moneyText(k.lenderFee)} บาท`] : null,
    k.netBeforeLandOffice !== null ? ['ผู้กู้ได้รับก่อนหักค่าดำเนินการที่ดิน', `${moneyText(k.netBeforeLandOffice)} บาท`] : null,
    k.netToBorrower !== null ? ['ผู้กู้ได้รับสุทธิ', `${moneyText(k.netToBorrower)} บาท`, true] : null,
    ['งวดดอกเบี้ยหลังวันทำสัญญา', `${k.installments} งวด${first ? ` · ${thaiDateShort(first.date)} ถึง ${thaiDateShort(last.date)}` : ''}`],
    k.endDate ? ['ครบกำหนดชำระเงินต้น', thaiDateShort(k.endDate)] : null,
    k.feeCounted > 0 && k.effectiveAnnualRate !== null ? ['อัตรารวมค่าธรรมเนียมที่ผู้ให้กู้ได้', `ร้อยละ ${numberText(k.effectiveAnnualRate)} ต่อปี`] : null,
    k.fees ? ['ค่าใช้จ่ายที่สำนักงานที่ดินน่าจะเรียกเก็บ (ประมาณ)', `${moneyText(k.fees.total)} บาท`] : null,
  ].filter(Boolean)
  return (
    <div className="ld-calc" aria-label="ยอดที่ระบบคำนวณ">
      {rows.map(([label, value, total]) => (
        <div key={label} className={total ? 'total' : ''}><span>{label}</span><b>{value}</b></div>
      ))}
      {terms.landOfficeCost === '' && k.fees ? <div className="ld-calc-empty">ตัวเลขประมาณมาจากอัตราของกรมที่ดินและกรมสรรพากร — ยอดจริงตามที่สำนักงานที่ดินเรียกเก็บ ใส่เองในช่องค่าดำเนินการ</div> : null}
    </div>
  )
}

function TermsFields({ terms, onChange, k }) {
  const set = (key) => (next) => onChange({ ...terms, [key]: next })
  const clauses = terms.extraClauses || []
  let rateHint = 'เพดานไม่เกินร้อยละ 15 ต่อปี'
  if (k.annualRate) {
    rateHint = k.monthlyRate !== null
      ? `= ร้อยละ ${numberText(k.monthlyRate)} ต่อเดือน (เพดาน 15 ต่อปี)`
      : 'เพดาน 15 ต่อปี · ต่อเดือนหารไม่ลงตัว สัญญาจึงไม่พิมพ์อัตราต่อเดือน'
  }
  const prepaidClause = 'มีแล้วสัญญามีข้อ 4 (ดอกเบี้ยล่วงหน้า)'
  return (
    <>
      <div className="ld-grid">
        <Field label="เงินกู้ = วงเงินจำนอง (บาท)"><TextInput value={terms.principal} onChange={set('principal')} inputMode="decimal" placeholder="เช่น 2,000,000" /></Field>
        <Field label="ดอกเบี้ยร้อยละต่อปี" hint={rateHint}>
          <TextInput value={terms.ratePerYear} onChange={set('ratePerYear')} inputMode="decimal" placeholder="เช่น 14.4" />
        </Field>
        <Field label="ชำระดอกเบี้ย">
          <select value={terms.interestPeriod} onChange={(event) => set('interestPeriod')(event.target.value)}><Options table={INTEREST_PERIODS} /></select>
        </Field>
        <Field label="ระยะเวลา (เดือน)" hint={termText(terms.termMonths)}><TextInput value={terms.termMonths} onChange={set('termMonths')} inputMode="numeric" /></Field>
        <Field label="ชำระดอกเบี้ยล่วงหน้า (เดือน)" hint={`ไม่มีให้ใส่ 0 · ${prepaidClause}`}><TextInput value={terms.prepaidMonths} onChange={set('prepaidMonths')} inputMode="numeric" /></Field>
        <Field label="วิธีจ่ายเงินกู้ (ข้อ 1.1)">
          <select value={terms.paymentMethod} onChange={(event) => set('paymentMethod')(event.target.value)}><Options table={MORTGAGE_PAYMENT_METHODS} /></select>
        </Field>
        <Field label="ค่านายหน้าคิดเป็น">
          <select value={terms.brokerFeeMode} onChange={(event) => set('brokerFeeMode')(event.target.value)}>
            <option value="percent">ร้อยละของเงินกู้</option>
            <option value="amount">จำนวนเงิน (บาท)</option>
          </select>
        </Field>
        <Field label={terms.brokerFeeMode === 'amount' ? 'ค่านายหน้า (บาท)' : 'ค่านายหน้า (ร้อยละ)'} hint="ไม่มีให้เว้นว่าง">
          <TextInput value={terms.brokerFeeValue} onChange={set('brokerFeeValue')} inputMode="decimal" />
        </Field>
        <Field label="ค่าธรรมเนียมอื่นที่ผู้ให้กู้ได้รับ (บาท)" hint="เช่น ค่าดำเนินการที่ผู้ให้กู้เก็บเอง · นับรวมกับดอกเบี้ยในเพดาน 15% · ไม่มีให้เว้นว่าง">
          <TextInput value={terms.lenderFee} onChange={set('lenderFee')} inputMode="decimal" />
        </Field>
        <Field label="ค่าดำเนินการ ณ กรมที่ดิน (บาท)" hint={k.fees ? `ระบบประมาณ ${moneyText(k.fees.total)} บาท · ยังไม่ทราบยอดจริงให้เว้นว่าง` : 'ยังไม่ทราบให้เว้นว่าง ใบสรุปยอดเว้นช่องไว้'}>
          <TextInput value={terms.landOfficeCost} onChange={set('landOfficeCost')} inputMode="decimal" />
        </Field>
        <Field label="เบี้ยปรับเมื่อผิดนัด (ร้อยละต่อปี)" hint="ไม่มีให้ใส่ 0 (สัญญาไม่มีข้อเบี้ยปรับ)">
          <TextInput value={terms.penaltyRatePerYear} onChange={set('penaltyRatePerYear')} inputMode="decimal" />
        </Field>
      </div>
      <div className="ld-checks">
        <Check checked={terms.feeToLender} onChange={set('feeToLender')} label="ผู้ให้กู้ได้รับค่านายหน้านี้เองหรือได้ส่วนแบ่ง (นับรวมในเพดานร้อยละ 15)" />
      </div>
      <h3>ข้อเพิ่มเติมท้ายสัญญา</h3>
      {clauses.map((text, i) => (
        <div className="ld-clause" key={i}>
          <Field label={`ข้อเพิ่มเติม ${i + 1}`}>
            <textarea value={text} onChange={(event) => onChange({ ...terms, extraClauses: clauses.map((x, j) => (j === i ? event.target.value : x)) })} />
          </Field>
          <button type="button" className="ld-btn small danger" onClick={() => onChange({ ...terms, extraClauses: clauses.filter((_, j) => j !== i) })}>ลบ</button>
        </div>
      ))}
      <button type="button" className="ld-btn small" disabled={clauses.length >= MAX_EXTRA_CLAUSES} onClick={() => onChange({ ...terms, extraClauses: [...clauses, ''] })}>+ เพิ่มข้อ</button>
      <CalcBox k={k} terms={terms} />
    </>
  )
}

// ---------- ท.ด.21 หลายฉบับ ----------

function AmountsFields({ groups, amounts, onChange, k }) {
  const total = groups.reduce((sum, g) => sum + (g.amount > 0 ? toSatang(g.amount) : 0), 0) / 100
  return (
    <>
      <h3>วงเงินจำนองของ ท.ด.21 แต่ละฉบับ</h3>
      <p className="ld-hint">โฉนดอยู่ {groups.length} กลุ่ม ระบบทำ ท.ด.21 {groups.length} ฉบับ — ใส่วงเงินของแต่ละฉบับเอง (ระบบไม่แบ่งเงินให้) · ค่าจดทะเบียนคิดตามวงเงินของแต่ละฉบับ</p>
      {groups.map((g, i) => (
        <div className="ld-deed" key={g.key}>
          <div className="ld-deed-head">
            <span>ฉบับที่ {i + 1}: ต.{g.tambon} อ.{g.amphoe} จ.{g.province} · โฉนด {g.deeds.map((d) => d.deedNo).filter(Boolean).join(', ')}</span>
          </div>
          <div className="ld-grid">
            <Field label="วงเงินจำนอง (บาท)">
              <TextInput value={amounts?.[g.key]?.amount || ''} onChange={(next) => onChange(setIn(amounts || {}, [g.key, 'amount'], next))} inputMode="decimal" />
            </Field>
          </div>
        </div>
      ))}
      {k.ready ? (
        <div className="ld-calc">
          <div><span>วงเงินรวมทุกฉบับ / เงินกู้</span><b>{moneyText(total) || '0'} / {moneyText(k.principal)} บาท</b></div>
        </div>
      ) : null}
    </>
  )
}

// ---------- ฟอร์มทั้งแฟ้ม ----------

export default function MortgageEditor({ data, onData, c, gate, people, busy, onSavePerson, onSaveWitnesses }) {
  const k = gate.computed
  const bySection = messagesBySection(gate)
  const update = (path, value) => onData((current) => setIn(current, path, value))
  const signDate = c.contract.signDate
  const company = data.lender.type === 'company'
  // เลขข้อของหลักประกันในสัญญา: มีดอกเบี้ยล่วงหน้า = ข้อ 5 · ไม่มี = ข้อ 4 (buildMortgageContract)
  const pledgeNo = k.prepaid > 0 ? 5 : 4

  const pick = (path, idPath, row, currentPerson) => {
    const current = personName(currentPerson)
    if (current && current !== row.label && !window.confirm(`แทนที่ข้อมูลของ ${current} ด้วย ${row.label} จากทะเบียน?`)) return
    onData((d) => setIn(setIn(d, path, normalizePerson(row.data)), idPath, row.id))
  }
  const groups = data.poa.enabled ? mortgageGroupAmounts(c, k) : []

  return (
    <>
      <datalist id="ld-prefixes">{PREFIXES.map((prefix) => <option key={prefix} value={prefix} />)}</datalist>

      <Section id="contract" index={1} title="สัญญา" messages={bySection.contract}>
        <p className="ld-hint">ชุดจำนองพิมพ์สัญญากู้เงินตามแบบของบริษัท · หนังสือสัญญาจำนองที่จดทะเบียน สำนักงานที่ดินออกให้เองในวันจดทะเบียน</p>
        <div className="ld-grid">
          <DateField label="วันทำสัญญา (วันไปจดทะเบียน)" value={data.contract.signDate} onChange={(v) => update(['contract', 'signDate'], v)} />
          <Field label="สำนักงานที่ดินที่จะไปจดทะเบียน" wide>
            <TextInput value={data.contract.landOffice} onChange={(v) => update(['contract', 'landOffice'], v)} placeholder="เช่น สำนักงานที่ดินจังหวัด… สาขา…" />
          </Field>
          <Field label="สัญญาทำที่ (ถ้าไม่ใช่สำนักงานที่ดิน)" wide hint="เว้นว่าง = ใช้ชื่อสำนักงานที่ดิน">
            <TextInput value={data.contract.madeAt} onChange={(v) => update(['contract', 'madeAt'], v)} />
          </Field>
        </div>
      </Section>

      <Section id="borrower" index={2} title="ผู้กู้ (ผู้จำนอง เจ้าของที่ดิน)" messages={bySection.borrower}>
        <PersonFields kind="seller" issueOptional value={data.borrower} onChange={(v) => update(['borrower'], v)} signDate={signDate} />
      </Section>

      <Section id="lender" index={3} title="ผู้ให้กู้ (ผู้รับจำนอง)" messages={bySection.lender}>
        <div className="ld-grid">
          <Field label="ผู้ให้กู้เป็น" wide hint={company ? 'สัญญาและ ท.ด.21 พิมพ์ชื่อบริษัท โดยกรรมการผู้มีอำนาจ' : 'นายทุนบุคคลธรรมดา · เลือกจากทะเบียนได้'}>
            <select value={data.lender.type} onChange={(event) => update(['lender', 'type'], event.target.value)}><Options table={LENDER_TYPES} /></select>
          </Field>
        </div>
        {company ? (
          <CompanyFields value={data.lender.company} onChange={(v) => update(['lender', 'company'], v)} />
        ) : (
          <>
            <RegistryBar
              role="investor" people={people} personId={data.lender.personId} person={data.lender.person} busy={busy}
              onPick={(row) => pick(['lender', 'person'], ['lender', 'personId'], row, data.lender.person)}
              onSave={() => onSavePerson('investor', data.lender.person, data.lender.personId, ['lender', 'personId'])}
            />
            <PersonFields
              kind="buyer" issueOptional bankTitle="บัญชีรับชำระดอกเบี้ย (พิมพ์ในใบสรุปยอด)"
              value={data.lender.person} onChange={(v) => update(['lender', 'person'], v)} signDate={signDate}
            />
          </>
        )}
      </Section>

      <Section id="property" index={4} title="ทรัพย์และโฉนด" messages={bySection.property}>
        <div className="ld-grid">
          <Field label="สภาพทรัพย์" hint="มีสิ่งปลูกสร้าง = ท.ด.21 เขียนจำนองพร้อมสิ่งปลูกสร้างที่มีอยู่แล้วและที่จะมีขึ้นภายหน้า">
            <select value={data.property.kind} onChange={(event) => update(['property', 'kind'], event.target.value)}><Options table={MORTGAGE_PROPERTY_KINDS} /></select>
          </Field>
          {data.property.kind === 'building' ? (
            <Field label="สิ่งปลูกสร้าง" full hint={`เช่น บ้านเดี่ยว 2 ชั้น จำนวน 1 หลัง เลขที่ … · สัญญาข้อ ${pledgeNo} และ ท.ด.21 พิมพ์ตามช่องนี้`}>
              <TextInput value={data.property.buildingText} onChange={(v) => update(['property', 'buildingText'], v)} />
            </Field>
          ) : null}
        </div>
        <h3>โฉนด</h3>
        <DeedList deeds={data.property.deeds} onChange={(deeds) => update(['property', 'deeds'], deeds)} />
      </Section>

      <Section id="terms" index={5} title="เงินและเงื่อนไข" messages={bySection.terms}>
        <TermsFields terms={data.terms} onChange={(v) => update(['terms'], v)} k={k} />
      </Section>

      <Section id="witnesses" index={6} title="พยานในสัญญา" messages={bySection.witnesses}>
        <p className="ld-hint">ชื่อพิมพ์ในวงเล็บใต้ช่องลงชื่อพยาน · เว้นว่างได้ถ้าจะเขียนเองในวันทำสัญญา · สัญญากู้เงินมีช่องพยาน 2 ช่องเสมอ</p>
        <WitnessInputs names={data.witnesses} onChange={(v) => update(['witnesses'], v)} people={people} onSave={onSaveWitnesses} busy={busy} prefix="" />
      </Section>

      <Section id="poa" index={7} title="หนังสือมอบอำนาจ ท.ด.21" messages={bySection.poa}>
        <Check
          checked={data.poa.enabled}
          onChange={(v) => update(['poa', 'enabled'], v)}
          label={company
            ? 'กรรมการไม่ไปเอง — บริษัทมอบอำนาจให้ผู้รับมอบอำนาจไปจดทะเบียนรับจำนองแทน (ทำ ท.ด.21)'
            : 'ผู้ให้กู้ไม่ไปเอง — มอบอำนาจให้ผู้รับมอบอำนาจไปจดทะเบียนรับจำนองแทน (ทำ ท.ด.21)'}
        />
        {data.poa.enabled ? (
          <div className="ld-sub">
            <h3>ผู้รับมอบอำนาจ</h3>
            <RegistryBar
              role="attorney" people={people} personId={data.poa.attorneyPersonId} person={data.poa.attorney} busy={busy}
              onPick={(row) => pick(['poa', 'attorney'], ['poa', 'attorneyPersonId'], row, data.poa.attorney)}
              onSave={() => onSavePerson('attorney', data.poa.attorney, data.poa.attorneyPersonId, ['poa', 'attorneyPersonId'])}
            />
            <PersonFields kind="attorney" value={data.poa.attorney} onChange={(v) => update(['poa', 'attorney'], v)} signDate={signDate} />
            <h3>หนังสือมอบอำนาจ</h3>
            <div className="ld-grid">
              <Field label="เขียนที่" wide><TextInput value={data.poa.writtenAt} onChange={(v) => update(['poa', 'writtenAt'], v)} /></Field>
              <DateField label="วันที่ในหนังสือมอบอำนาจ" value={data.poa.date} onChange={(v) => update(['poa', 'date'], v)} hint="เว้นว่าง = ใช้วันทำสัญญา" />
              <Field label="โฉนดหลายแปลง" wide>
                <select value={data.poa.split} onChange={(event) => update(['poa', 'split'], event.target.value)}><Options table={POA_SPLIT} /></select>
              </Field>
            </div>
            {groups.length > 1 ? <AmountsFields groups={groups} amounts={data.poa.amounts} onChange={(v) => update(['poa', 'amounts'], v)} k={k} /> : null}
            <h3>พยานใน ท.ด.21</h3>
            <WitnessInputs names={data.poa.witnesses} onChange={(v) => update(['poa', 'witnesses'], v)} people={people} onSave={onSaveWitnesses} busy={busy} prefix="ท.ด.21 " />
          </div>
        ) : null}
      </Section>

      <Section id="note" index={8} title="บันทึกภายใน" messages={bySection.note}>
        <Field label="ไม่พิมพ์ลงเอกสาร — จดสิ่งที่ต้องตามหรือข้อตกลงที่ยังไม่ลงตัว" full>
          <textarea value={data.note} onChange={(event) => update(['note'], event.target.value)} />
        </Field>
      </Section>
    </>
  )
}

