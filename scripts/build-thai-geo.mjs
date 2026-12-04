// สร้าง src/lib/thaiGeo.json (จังหวัด → อำเภอ/เขต → ตำบล/แขวง) สำหรับช่องเลือกที่ตั้งทรัพย์ (/assess และ /land-docs)
// และ src/lib/thaiPostcodes.json (รหัสไปรษณีย์ของตำบลชุดเดียวกัน · เจ้าของขอ 4 ธ.ค. 2569 ให้หน้า /land-docs เติมรหัสเอง)
//   รูปแบบ { จังหวัด: { อำเภอ: "รหัส" (ทุกตำบลในอำเภอใช้รหัสเดียวกัน) | { ตำบล: "รหัส" } } }
// แหล่งข้อมูล: github.com/kongvut/thai-province-data (MIT) ไฟล์ api/latest/province_with_district_and_sub_district.json
// ใช้: node scripts/build-thai-geo.mjs <ไฟล์ที่ดาวน์โหลดมา> — เขียนทั้งสองไฟล์จากไฟล์เดียวกันเสมอ เพื่อให้ชื่อตำบลตรงกัน
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PROVINCES } from '../src/lib/valuationOptions.js'

const src = process.argv[2]
if (!src) throw new Error('ระบุไฟล์ข้อมูลต้นทาง')
const data = JSON.parse(fs.readFileSync(src, 'utf8'))
const live = (x) => !x.deleted_at
// ชื่อในไฟล์ต้นทางเป็น { th, en } (รุ่นเก่าเป็น name_th)
const nameOf = (x) => String(x.name_th ?? x.name?.th ?? (typeof x.name === 'string' ? x.name : '') ?? '').trim()
const zipOf = (x) => String(x.zip_code ?? x.zipcode ?? x.postcode ?? '').trim()
const sortTh = (a, b) => a.localeCompare(b, 'th')

const out = {}
const zips = {}
let districts = 0
let subs = 0
let withZip = 0
const odd = []
const zipProblems = []
for (const p of data.filter(live)) {
  const byDistrict = {}
  const zipByDistrict = {}
  for (const a of (p.districts || p.amphure || []).filter(live)) {
    const liveSubs = (a.sub_districts || a.tambon || []).filter(live)
    const list = [...new Set(liveSubs.map(nameOf).filter(Boolean))].sort(sortTh)
    const name = nameOf(a)
    if (!name || !list.length || /[*()A-Za-z0-9]/.test(name)) { odd.push(`${nameOf(p)}/${name}:${list.length}`); continue }
    for (const t of list) if (/[*()A-Za-z0-9]/.test(t)) odd.push(`${nameOf(p)}/${name}/${t}`)
    byDistrict[name] = list
    districts += 1
    subs += list.length

    // ตำบลชื่อซ้ำในอำเภอเดียวกันแต่รหัสต่างกัน = ไม่รู้ว่ารหัสไหนถูก จึงไม่ใส่รหัสให้ตำบลนั้น (หน้าเว็บให้พิมพ์เอง)
    const codes = {}
    const conflict = new Set()
    for (const s of liveSubs) {
      const t = nameOf(s)
      const z = zipOf(s)
      if (!t) continue
      if (!/^\d{5}$/.test(z)) { zipProblems.push(`ไม่มีรหัส ${nameOf(p)}/${name}/${t}`); continue }
      if (codes[t] && codes[t] !== z) conflict.add(t)
      codes[t] = z
    }
    for (const t of conflict) { delete codes[t]; zipProblems.push(`รหัสไม่ตรงกัน ${nameOf(p)}/${name}/${t}`) }
    const known = list.filter((t) => codes[t])
    withZip += known.length
    const distinct = new Set(known.map((t) => codes[t]))
    if (known.length === list.length && distinct.size === 1) zipByDistrict[name] = [...distinct][0]
    else if (known.length) zipByDistrict[name] = Object.fromEntries(known.map((t) => [t, codes[t]]))
  }
  out[nameOf(p)] = Object.fromEntries(Object.entries(byDistrict).sort(([a], [b]) => sortTh(a, b)))
  zips[nameOf(p)] = Object.fromEntries(Object.entries(zipByDistrict).sort(([a], [b]) => sortTh(a, b)))
}

console.log(`จังหวัด ${Object.keys(out).length} · อำเภอ/เขต ${districts} · ตำบล/แขวง ${subs}`)
console.log('จังหวัดในแอปที่ไม่มีในข้อมูล:', PROVINCES.filter((p) => !out[p]))
console.log('จังหวัดในข้อมูลที่ไม่มีในแอป:', Object.keys(out).filter((p) => !PROVINCES.includes(p)))
console.log('รายการแปลก:', odd.length, odd.slice(0, 40))
const bkk = Object.keys(out).find((p) => p.startsWith('กรุงเทพ'))
console.log('ตัวอย่าง:', bkk, Object.keys(out[bkk] || {}).length, 'เขต ·', Object.keys(out[bkk] || {}).slice(0, 5))

const singleZip = Object.values(zips).reduce((n, ds) => n + Object.values(ds).filter((v) => typeof v === 'string').length, 0)
console.log(`รหัสไปรษณีย์: ตำบลที่มีรหัส ${withZip}/${subs} · อำเภอที่ใช้รหัสเดียว ${singleZip}/${districts}`)
console.log('ปัญหารหัสไปรษณีย์:', zipProblems.length, zipProblems.slice(0, 40))

const libDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/lib')
for (const [name, value] of [['thaiGeo.json', out], ['thaiPostcodes.json', zips]]) {
  const file = path.join(libDir, name)
  fs.writeFileSync(file, JSON.stringify(value))
  console.log(`เขียน ${file} ${fs.statSync(file).size} ไบต์`)
}
