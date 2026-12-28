// ชุดขายฝากต้องออกมาเหมือนเดิมทุกตัวอักษรหลังเพิ่มชุดจำนอง (เจ้าของสั่ง 28 ธ.ค. 2569)
// เก็บลายนิ้วมือ (sha256) ของหน้าพิมพ์ ตัวคำนวณ ด่านตรวจ ข้อความรับรองสำเนา และร่างในเครื่อง ของแฟ้มตัวอย่าง 8 แบบ ที่จับไว้ก่อนแก้โค้ด
// ตั้งใจเปลี่ยนเอกสารขายฝากเมื่อไร: LAND_DOCS_SNAPSHOT=print node --test src/lib/landDocsKhaifakSnapshot.test.mjs แล้ววางค่าที่พิมพ์ออกมาแทน EXPECTED
// ใส่ LAND_DOCS_SNAPSHOT_DIR=<โฟลเดอร์นอกรีโป> ด้วยถ้าต้องการไฟล์เต็มไว้เทียบว่าเปลี่ยนตรงไหน · ข้อมูลสมมติทั้งหมด ไม่ใช่ของจริง
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  TENANT_NOTE_TEMPLATE, buildKhaifakContract, buildKhaifakSummary, caseLabel, computeKhaifak, emptyKhaifakCase,
  khaifakChecklist, normalizeKhaifakCase, poaGroupAmounts, poaKeepPhrases, td21Values, validateKhaifak,
} from './landDocs.js'
import { KHAIFAK_DOCS, printableDocs, renderKhaifakPrintHtml } from './landDocsPrint.js'
import { caseSnapshot, prefillFromLast } from './landDocsDraft.js'
import { certifyText } from './idCopies.js'

const TODAY = '2026-03-01'
const ORIGIN = 'https://example.test/'

function makeId(first12) {
  let sum = 0
  for (let i = 0; i < 12; i += 1) sum += Number(first12[i]) * (13 - i)
  return `${first12}${(11 - (sum % 11)) % 10}`
}

const person = (over = {}) => ({
  prefix: 'นาย', firstName: 'ทดสอบ', lastName: 'ตัวอย่าง',
  idNo: makeId('110000000001'), idIssueDate: '2025-01-10', idExpiryDate: '2033-01-09', idLifetime: false,
  birthDate: '1975-05-05', age: '', ethnicity: 'ไทย', nationality: 'ไทย', father: 'นายพ่อ ตัวอย่าง', mother: 'นางแม่ ตัวอย่าง',
  address: { houseNo: '10', village: '', moo: '2', soi: '', road: '', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี', postcode: '11000' },
  phone: '', maritalStatus: 'single', bank: { name: '', accountName: '', accountNo: '' },
  ...over,
})

const deed = (over = {}) => ({ deedNo: '99901', landNo: '11', surveyPage: '2222', mapSheet: '', rai: '1', ngan: '2', wa: '30.5', tambon: 'ตัวอย่าง', amphoe: 'เมืองตัวอย่าง', province: 'นนทบุรี', ...over })

function baseCase(mutate = () => {}) {
  const c = emptyKhaifakCase()
  c.contract = { runningNo: '1', signDate: '2026-03-06', landOffice: 'สำนักงานที่ดินจังหวัดนนทบุรี', madeAt: '' }
  c.seller = person({ firstName: 'ผู้ขาย', lastName: 'สมมติ' })
  c.buyer = person({
    prefix: 'นางสาว', firstName: 'ผู้ซื้อ', lastName: 'สมมติ', idNo: makeId('310000000002'), birthDate: '1985-08-08',
    bank: { name: 'ธนาคารตัวอย่าง', accountName: 'นางสาวผู้ซื้อ สมมติ', accountNo: '000-0-00000-0' },
  })
  c.property = { kind: 'vacant', use: 'other', buildingText: '', conditionNote: '', deeds: [deed()] }
  c.terms = { ...c.terms, price: '1,500,000', ratePerMonth: '1.25', termMonths: '12', prepaidMonths: '3', principalAfterMonths: '6', brokerFeeMode: 'percent', brokerFeeValue: '3' }
  c.witnesses = ['นายพยาน หนึ่ง', 'นางพยาน สอง']
  c.poa = {
    ...c.poa,
    attorney: person({ firstName: 'ผู้รับ', lastName: 'มอบอำนาจ', idNo: makeId('120000000003'), idIssueDate: '', idExpiryDate: '' }),
    writtenAt: 'สำนักงานตัวอย่าง',
    witnesses: ['นายพยาน หนึ่ง', 'นางพยาน สอง'],
  }
  mutate(c)
  return c
}

// แฟ้มตัวอย่าง: แต่ละแบบแตะทางแยกของถ้อยคำ ใบสรุปยอด ท.ด.21 และรายการเอกสาร คนละส่วน
const SAMPLES = {
  base: baseCase(),
  tenant: baseCase((c) => {
    c.property = { ...c.property, kind: 'tenant', use: 'residence', conditionNote: TENANT_NOTE_TEMPLATE }
    c.terms = { ...c.terms, ratePerMonth: '1', paymentMethod: 'cheque', brokerFeeMode: 'amount', brokerFeeValue: '20,000', feeToBuyer: true, landOfficeCost: '30,000', extraClauses: ['ผู้ขายฝากตกลงส่งมอบกุญแจในวันจดทะเบียน', 'ข้อตกลงเพิ่ม "ทดสอบ" & <ตัวอย่าง>'] }
  }),
  building: baseCase((c) => {
    c.property = { ...c.property, kind: 'building', use: 'residence', buildingText: 'บ้านพักอาศัย 2 ชั้น เลขที่ 10/2' }
    c.seller.maritalStatus = 'married'
    c.terms = { ...c.terms, prepaidMonths: '0', halfMonthPayments: true, commonFee: true, fireInsurance: true, paymentMethod: 'cash' }
  }),
  multiTambon: baseCase((c) => {
    c.property.deeds = [
      deed(),
      deed({ deedNo: '99902', landNo: '12', surveyPage: '2223', mapSheet: '5036 III 0000-00', rai: '0', ngan: '3', wa: '10', tambon: 'บางสมมติ' }),
      deed({ deedNo: '99903', landNo: '13', surveyPage: '2224', rai: '2', ngan: '0', wa: '0', tambon: 'บางสมมติ' }),
    ]
    c.poa.amounts = {
      'tambon:นนทบุรี|เมืองตัวอย่าง|ตัวอย่าง': { price: '900,000', redemption: '1,001,250' },
      'tambon:นนทบุรี|เมืองตัวอย่าง|บางสมมติ': { price: '600,000', redemption: '667,500' },
    }
    c.poa.date = '2026-03-04'
  }),
  splitByDeed: baseCase((c) => {
    c.property.deeds = [deed(), deed({ deedNo: '99902', landNo: '12', surveyPage: '2223', rai: '0', ngan: '1', wa: '0' })]
    c.poa.split = 'deed'
    c.poa.amounts = { 'deed:99901|นนทบุรี': { price: '1,000,000', redemption: '1,112,500' }, 'deed:99902|นนทบุรี': { price: '500,000', redemption: '556,250' } }
  }),
  noPoa: baseCase((c) => {
    c.poa.enabled = false
    c.witnesses = ['', '']
    c.terms = { ...c.terms, termMonths: '24', ratePerMonth: '1', prepaidMonths: '6', brokerFeeValue: '' }
  }),
  bangkok: baseCase((c) => {
    c.contract = { ...c.contract, runningNo: '25', landOffice: 'สำนักงานที่ดินกรุงเทพมหานคร สาขาตัวอย่าง', madeAt: 'สำนักงานบริษัทตัวอย่าง' }
    const bkk = { houseNo: '99/9', village: 'หมู่บ้านตัวอย่าง', moo: '', soi: 'ตัวอย่าง 5', road: 'สมมติ', tambon: 'บางตัวอย่าง', amphoe: 'บางสมมติ', province: 'กรุงเทพมหานคร', postcode: '10100' }
    c.seller = { ...c.seller, address: bkk, idLifetime: true, idExpiryDate: '', birthDate: '1950-01-01' }
    c.buyer = { ...c.buyer, address: { ...bkk, houseNo: '1/1' } }
    c.property.deeds = [deed({ tambon: 'บางตัวอย่าง', amphoe: 'บางสมมติ', province: 'กรุงเทพมหานคร' })]
  }),
  errors: baseCase((c) => {
    c.seller.idNo = '1234567890122'
    c.terms.ratePerMonth = '1.5'
    c.property.deeds[0].deedNo = ''
  }),
}

const sha = (value) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex').slice(0, 24)

// ทุกอย่างที่ผู้ใช้เห็นหรือพิมพ์ได้จากแฟ้มขายฝาก
function khaifakOutputs(raw) {
  const c = normalizeKhaifakCase(raw)
  const k = computeKhaifak(c)
  const gate = validateKhaifak(c, { today: TODAY })
  const docs = printableDocs(c, gate)
  const enabled = docs.filter((doc) => doc.enabled).map((doc) => doc.key)
  const groups = c.poa.enabled ? poaGroupAmounts(c, k) : []
  const out = {
    normalized: c,
    compute: k,
    gate,
    printable: docs,
    label: caseLabel(c),
    contract: gate.errors.length ? null : buildKhaifakContract(c, k),
    summary: gate.errors.length ? null : buildKhaifakSummary(c, k),
    checklist: khaifakChecklist(c, k),
    td21: groups.map((group) => td21Values(c, k, group)),
    keep: c.poa.enabled ? poaKeepPhrases(c, k) : null,
    certify: [certifyText(c, 'grantor'), certifyText(c, 'attorney')],
    snapshot: caseSnapshot(raw),
    prefill: prefillFromLast(raw),
    html: renderKhaifakPrintHtml(raw, { docs: enabled, today: TODAY, origin: ORIGIN }),
  }
  if (!gate.errors.length) {
    for (const key of Object.keys(KHAIFAK_DOCS)) {
      if (enabled.includes(key)) out[`html:${key}`] = renderKhaifakPrintHtml(raw, { docs: [key], today: TODAY, origin: ORIGIN })
    }
  }
  return out
}

const EXPECTED = {
  base: {
    normalized: 'cbb71bf863d7bf7fc6566bd9',
    compute: '41c3156dba49fc3ce67ef872',
    gate: '0ae38ca2f9f6fa5a27c5d362',
    printable: 'ed502d051cbfcfa522a59a40',
    label: '597f3361180848a431e05f99',
    contract: '859904d4cb5378b76d6a8d22',
    summary: '6219dad069382cd087aabfbb',
    checklist: 'aefca8c07e3ae29ea59d5bdd',
    td21: 'bdea0052cb236e2ff7131289',
    keep: '16d4e8557887754dab05b28d',
    certify: 'd5819c96ff36c4a353bdf428',
    snapshot: '50638b5a95858c30a45f490e',
    prefill: 'b27996c50db05eedf3b114ac',
    html: '13d891236d9695447f005615',
    'html:contract': '5d8d62b916e36d9ae2c60263',
    'html:summary': 'df96a81900cb70ae84400f6e',
    'html:td21': '34d0aa33ef853a93a9df6e29',
    'html:checklist': '86a00024084ca4e118639d1b'
  },
  tenant: {
    normalized: 'f49f15e5a0e3905db8620740',
    compute: '5b9bc45cc20c87f961ece8ea',
    gate: 'ace34076e066e2f807c8085a',
    printable: 'ed502d051cbfcfa522a59a40',
    label: '597f3361180848a431e05f99',
    contract: '5e47ccb170744f1e351db019',
    summary: 'ea40b537373d8cd9f369ecf0',
    checklist: 'fbdc062fa4624b0f95621c5b',
    td21: 'bdea0052cb236e2ff7131289',
    keep: '16d4e8557887754dab05b28d',
    certify: 'd5819c96ff36c4a353bdf428',
    snapshot: '3aa578bb5b44f9c42a01d269',
    prefill: 'b27996c50db05eedf3b114ac',
    html: '058ef6b5678421b14818f3ff',
    'html:contract': '8cabec6b43e87d712b48aa2b',
    'html:summary': '9c02d8e9050fad3a344cd8e7',
    'html:td21': '84072234e8566597b77eb948',
    'html:checklist': '779dbeebe9a4b0d47a7230c8'
  },
  building: {
    normalized: '633ee760a7e863bc2226c2bf',
    compute: '5ae91308706250bd75171bf0',
    gate: '3ab2d6cd1d7b156e564707e3',
    printable: 'ed502d051cbfcfa522a59a40',
    label: '597f3361180848a431e05f99',
    contract: 'ca2db9c1a8492e98450912ba',
    summary: '233becdd19b645fea673b8b9',
    checklist: '6b85663f211d8ad37d49fe11',
    td21: '31503db88ed419967d2cd566',
    keep: '8a1824cc808a82a435930f67',
    certify: 'd5819c96ff36c4a353bdf428',
    snapshot: '59fdfd6e3dab0aecb2cb96ff',
    prefill: 'b27996c50db05eedf3b114ac',
    html: '618b598b72a7cf9283c8784e',
    'html:contract': 'a4e45aa90981bd6deaac24a8',
    'html:summary': '9011450e4102214540b0f53a',
    'html:td21': 'a01a1880e8e357cecdcb5642',
    'html:checklist': '52f4779c1237f0e7d7958543'
  },
  multiTambon: {
    normalized: '136d81cdd7d5a67621e27cd3',
    compute: '41c3156dba49fc3ce67ef872',
    gate: '964c52b56794855d0fbd1136',
    printable: 'ed502d051cbfcfa522a59a40',
    label: '597f3361180848a431e05f99',
    contract: '2a48be9e41e96085b9f28e67',
    summary: '6219dad069382cd087aabfbb',
    checklist: '36aa4783af582390ec8854b9',
    td21: '70a904b72ee97f8efa461976',
    keep: '16d4e8557887754dab05b28d',
    certify: 'ba8b00d6fb564c141e066f51',
    snapshot: 'dc9b784de80c114d183b860e',
    prefill: 'b27996c50db05eedf3b114ac',
    html: 'c299b38115445ac5d8715257',
    'html:contract': '84021b3f0bad7a7cc5264ffa',
    'html:summary': 'df96a81900cb70ae84400f6e',
    'html:td21': '44bfe4e91ceee2ecc1650e5e',
    'html:checklist': '60a9ac07e91c100e36ef46c4'
  },
  splitByDeed: {
    normalized: '08e482566d964258ab04944f',
    compute: '41c3156dba49fc3ce67ef872',
    gate: 'b11d826a07b34316d55ea1fc',
    printable: 'ed502d051cbfcfa522a59a40',
    label: '597f3361180848a431e05f99',
    contract: '27bcf07b91c4d289e175c3ae',
    summary: '6219dad069382cd087aabfbb',
    checklist: '0d1f0e7d3d52659f90580b6e',
    td21: '1ed2f0f510e76445eb51dce9',
    keep: '16d4e8557887754dab05b28d',
    certify: '16dd5a397a28bb8e3823012b',
    snapshot: 'd7d2c65f7b18dafd315a5504',
    prefill: 'b27996c50db05eedf3b114ac',
    html: 'eb0056ba168be0c20aad468a',
    'html:contract': 'c8feac9c15c2b19748677c8c',
    'html:summary': 'df96a81900cb70ae84400f6e',
    'html:td21': 'fe05879cd2cbb54e11d10a02',
    'html:checklist': '822f43d502132cd570416c04'
  },
  noPoa: {
    normalized: 'c4cf7a89691ea50ca27babb1',
    compute: 'dd6f66ed1e96278a5d97b64a',
    gate: '88f74d2d3a1835d1b7aba07c',
    printable: '91d591f8e490f98573811320',
    label: '597f3361180848a431e05f99',
    contract: 'b947b6e53b9d8763ce9aa0e0',
    summary: 'bf6b2eb86da6aab043208acf',
    checklist: 'a25e53bac056a35117895721',
    td21: '4f53cda18c2baa0c0354bb5f',
    keep: '74234e98afe7498fb5daf1f3',
    certify: 'd5819c96ff36c4a353bdf428',
    snapshot: 'b9b2eae2f01336b422b408ae',
    prefill: '1d23d6b09776256161584ae5',
    html: '130fd5393b6e7e6e988260d2',
    'html:contract': '4724c502f54302282a36f205',
    'html:summary': '17cbd7318840c1338d42f350',
    'html:checklist': '27e768f2b604232400b19ccb'
  },
  bangkok: {
    normalized: '1d23b6b5bbdb9db549842757',
    compute: '41c3156dba49fc3ce67ef872',
    gate: '0ae38ca2f9f6fa5a27c5d362',
    printable: 'ed502d051cbfcfa522a59a40',
    label: 'de6c728f6a16c8ce6d46f657',
    contract: 'd1877108e251b3017b91fcad',
    summary: 'c6d93c2134ea3a5fd48e2e62',
    checklist: 'aefca8c07e3ae29ea59d5bdd',
    td21: '2c4ff7e1f02bf01df209bff5',
    keep: '16d4e8557887754dab05b28d',
    certify: '9408e285af65f5e8517dc194',
    snapshot: '4e7a8feed08f5f5d50584901',
    prefill: 'b27996c50db05eedf3b114ac',
    html: '2bd04b0b0e8328bd5b5ea1d3',
    'html:contract': '86e057e5ea91e11a224fb6b7',
    'html:summary': 'cf676320d94109f65608a5d1',
    'html:td21': '7c9ada81c602f66557391e71',
    'html:checklist': '2bf5157019a1f6aa3b5345b5'
  },
  errors: {
    normalized: '49a7d0271b00ae0c8f73fef2',
    compute: 'd2caf37db29d5e0309d80ecd',
    gate: '9997b03df103e7450cc3612f',
    printable: '14105f27e9a91efa1f47c2d6',
    label: '597f3361180848a431e05f99',
    contract: '74234e98afe7498fb5daf1f3',
    summary: '74234e98afe7498fb5daf1f3',
    checklist: 'cb8d0aa42b4da54b55e1c183',
    td21: '8609a91e8376e791bcf53308',
    keep: '16d4e8557887754dab05b28d',
    certify: '534bda79702ec47b67a8df1d',
    snapshot: '16d9a68a076b26e90d0dcc43',
    prefill: 'b27996c50db05eedf3b114ac',
    html: '56d13a03bb789453ac958cc7'
  }
}

test('ชุดขายฝากออกมาเหมือนก่อนเพิ่มชุดจำนองทุกตัวอักษร (หน้าพิมพ์ ตัวคำนวณ ด่านตรวจ ข้อความรับรอง ร่าง)', () => {
  const actual = Object.fromEntries(Object.entries(SAMPLES).map(([name, raw]) => [name, Object.fromEntries(Object.entries(khaifakOutputs(raw)).map(([key, value]) => [key, sha(value)]))]))
  if (process.env.LAND_DOCS_SNAPSHOT === 'print') {
    const dir = process.env.LAND_DOCS_SNAPSHOT_DIR
    if (dir) {
      mkdirSync(dir, { recursive: true })
      for (const [name, raw] of Object.entries(SAMPLES)) {
        for (const [key, value] of Object.entries(khaifakOutputs(raw))) {
          writeFileSync(join(dir, `${name}.${key.replace(':', '-')}.${key.startsWith('html') ? 'html' : 'json'}`), typeof value === 'string' ? value : JSON.stringify(value, null, 2))
        }
      }
    }
    console.log(JSON.stringify(actual, null, 2))
    return
  }
  assert.deepEqual(actual, EXPECTED)
})
