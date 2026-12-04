// ตัวช่วยของช่องเลือก จังหวัด → อำเภอ/เขต → ตำบล/แขวง → รหัสไปรษณีย์ ในหน้า /land-docs
// (เจ้าของขอ 4 ธ.ค. 2569: เลือกจากรายการตามลำดับ และให้ระบบเติมรหัสไปรษณีย์ เพื่อกันพิมพ์ผิด)
// ข้อมูลมาจาก src/lib/thaiGeo.json + src/lib/thaiPostcodes.json ที่สร้างคู่กันด้วย scripts/build-thai-geo.mjs
//   ไฟล์นี้ไม่ import ข้อมูลเอง: หน้าเว็บโหลดไฟล์ทีหลัง (ไม่อยู่ในก้อนหลัก) แล้วส่งเข้ามา เทสต์จึงใช้ข้อมูลตัวอย่างเล็ก ๆ ได้
// ค่าที่เก็บในแฟ้มยังเป็นข้อความชื่อเหมือนเดิม (ตัวพิมพ์เอกสารใช้ cleanPlace/localityText ตามเดิม)
import { cleanPlace, isBangkok } from './thaiDocText.js'

export const BANGKOK_NAME = 'กรุงเทพมหานคร'

const sortTh = (a, b) => a.localeCompare(b, 'th')
const text = (value) => String(value ?? '').trim()
const squash = (value) => text(value).replace(/\s+/g, '')
// อ่านเฉพาะคีย์ของวัตถุเอง (ชื่อที่คนพิมพ์มา เช่น "constructor" ต้องไม่ไปเจอของใน prototype)
const own = (obj, key) => (obj && typeof obj === 'object' && key && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined)

export function provinceOptions(geo) {
  return Object.keys(geo && typeof geo === 'object' ? geo : {}).sort(sortTh)
}

export function amphoeOptions(geo, province) {
  const districts = own(geo, province)
  return districts && typeof districts === 'object' ? Object.keys(districts) : []
}

export function tambonOptions(geo, province, amphoe) {
  const list = own(own(geo, province), amphoe)
  return Array.isArray(list) ? [...list] : []
}

// จับค่าที่เก็บไว้กับรายการ: ตรงตัว · ตรงหลังตัดคำนำหน้า (ต. อ. จ. แขวง เขต) และช่องว่าง · กรุงเทพฯ/กทม. = กรุงเทพมหานคร
// คืน '' เมื่อไม่ตรง (ชื่อเก่าที่พิมพ์เอง หรือชื่อที่ไม่มีในรายการ) — หน้าเว็บแสดงค่านั้นพร้อมคำเตือน ไม่ลบทิ้ง
export function matchOption(value, options, { province = false } = {}) {
  const raw = text(value)
  if (!raw) return ''
  if (options.includes(raw)) return raw
  const clean = squash(cleanPlace(raw))
  if (!clean) return ''
  const found = options.find((option) => squash(option) === clean)
  if (found) return found
  if (province && isBangkok(clean) && options.includes(BANGKOK_NAME)) return BANGKOK_NAME
  return ''
}

// ชื่อในรายการที่ตรงกับค่าที่เก็บไว้ทีละชั้น (ชั้นบนไม่ตรง = ชั้นล่างเทียบไม่ได้) และชั้นที่มีค่าแต่ไม่อยู่ในรายการ
export function resolvePlace(geo, place = {}) {
  const province = matchOption(place.province, provinceOptions(geo), { province: true })
  const amphoe = province ? matchOption(place.amphoe, amphoeOptions(geo, province)) : ''
  const tambon = amphoe ? matchOption(place.tambon, tambonOptions(geo, province, amphoe)) : ''
  return {
    province,
    amphoe,
    tambon,
    offList: {
      province: Boolean(text(place.province)) && !province,
      amphoe: Boolean(text(place.amphoe)) && !amphoe,
      tambon: Boolean(text(place.tambon)) && !tambon,
    },
  }
}

// รหัสไปรษณีย์ของตำบล · อำเภอที่ทุกตำบลใช้รหัสเดียวกันเก็บเป็นรหัสเดียว จึงรู้รหัสได้ตั้งแต่เลือกอำเภอ
export function postcodeFor(zips, province, amphoe, tambon = '') {
  const entry = own(own(zips, province), amphoe)
  if (typeof entry === 'string') return entry
  const code = own(entry, tambon)
  return typeof code === 'string' ? code : ''
}

// ค่าที่ต้องเขียนเมื่อเลือกในช่องหนึ่ง (resolved = ผลของ resolvePlace ก่อนเลือก)
//   เปลี่ยนจังหวัด = ล้างอำเภอ ตำบล รหัส · เปลี่ยนอำเภอ = ล้างตำบล ใส่รหัสเมื่อทั้งอำเภอใช้รหัสเดียว · เลือกตำบล = ใส่รหัสของตำบล
//   ชั้นบนเขียนเป็นชื่อตามรายการด้วย (ค่าเก่าแบบ "จ.นนทบุรี" กลายเป็น "นนทบุรี" เมื่อคนเลือกเอง ไม่แก้เงียบ ๆ ตอนเปิดแฟ้ม)
//   withPostcode = false (ที่ตั้งโฉนด) ไม่แตะช่องรหัส
export function placeChange(zips, resolved, level, value, { withPostcode = true } = {}) {
  const picked = text(value)
  let next
  if (level === 'province') next = { province: picked, amphoe: '', tambon: '' }
  else if (level === 'amphoe') next = { province: resolved.province, amphoe: picked, tambon: '' }
  else if (level === 'tambon') next = { province: resolved.province, amphoe: resolved.amphoe, tambon: picked }
  else return {}
  if (withPostcode) next.postcode = next.amphoe ? postcodeFor(zips, next.province, next.amphoe, next.tambon) : ''
  return next
}

// ช่องรหัสไปรษณีย์แก้เองได้ (บางที่อยู่ใช้รหัสต่างจากรหัสหลักของตำบล) แต่เทียบกับรหัสของตำบลที่เลือกให้เห็นเสมอ
//   empty = ยังไม่มีทั้งรหัสและตำบล · missing = รู้รหัสแล้วแต่ช่องว่าง · format = ไม่ใช่ตัวเลข 5 หลัก
//   unknown = ไม่มีรหัสให้เทียบ (พิมพ์ชื่อเอง/ชื่อไม่อยู่ในรายการ) · match · differs
export function postcodeStatus(expected, postcode) {
  const code = text(postcode)
  if (!code) return expected ? 'missing' : 'empty'
  if (!/^\d{5}$/.test(code)) return 'format'
  if (!expected) return 'unknown'
  return code === expected ? 'match' : 'differs'
}
