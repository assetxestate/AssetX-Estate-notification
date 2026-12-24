// ตัวช่วยข้อความภาษาไทยสำหรับเอกสารนิติกรรม (สัญญา · ท.ด.21 · ใบสรุปยอด) — ตรรกะล้วน ไม่มี DOM
// ใช้ร่วมกันทั้งหน้าเว็บ ตัวพิมพ์เอกสาร และเซิร์ฟเวอร์ · เทสต์ src/lib/thaiDocText.test.mjs
// วันที่รับเข้าเป็นสตริง ISO ค.ศ. "YYYY-MM-DD" (ค่าจากช่อง <input type="date">) แล้วแสดงเป็น พ.ศ.

export const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
export const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']

const DIGIT_WORDS = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า']
const PLACE_WORDS = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน']
const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'

const pad2 = (n) => String(n).padStart(2, '0')

// เลขไทยที่พิมพ์มา (๐–๙) → เลขอารบิก
export function toArabicDigits(value) {
  return String(value ?? '').replace(/[๐-๙]/g, (ch) => String(THAI_DIGITS.indexOf(ch)))
}

// ตัดช่องว่างซ้ำ ตัดหัวท้าย จำกัดความยาว — ใช้กับทุกช่องข้อความก่อนเก็บและก่อนพิมพ์
export function cleanText(value, max = 300) {
  return toArabicDigits(value).replace(/\s+/g, ' ').trim().slice(0, max)
}

// ข้อความหลายบรรทัด (หมายเหตุ ข้อเพิ่มเติม): คงการขึ้นบรรทัดใหม่ ตัดช่องว่างซ้ำในบรรทัด
export function cleanMultiline(value, max = 3000) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)
}

// ตัวเลขจากช่องกรอก: รับ "2,000,000" "2000000.50" "๒๐๐๐" · ว่างหรืออ่านไม่ได้ = null (ไม่ใช่ 0)
export function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const text = toArabicDigits(value).replace(/[,\s]/g, '').replace(/บาท$/, '')
  if (!text || !/^-?\d*\.?\d+$/.test(text)) return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

export function parseWholeNumber(value) {
  const n = parseNumber(value)
  return n !== null && Number.isInteger(n) ? n : null
}

// เงินเป็นสตางค์ (จำนวนเต็ม) ปัดครึ่งขึ้น — กันเศษทศนิยมของเลขทศนิยมฐานสอง เช่น 0.285 × 100
export function toSatang(amount) {
  const n = parseNumber(amount)
  if (n === null) return null
  return Math.round(Number((n * 100).toFixed(6)))
}

// อ่านเลข 1–999,999 · หลักหน่วยเป็น 1 อ่าน "เอ็ด" เมื่อมีหลักที่สูงกว่าไม่เป็นศูนย์ (ในกลุ่มนี้หรือกลุ่มล้านข้างหน้า)
function readUnderMillion(value, hasHigher) {
  const text = String(value)
  let out = ''
  for (let i = 0; i < text.length; i += 1) {
    const digit = Number(text[i])
    const place = text.length - i - 1
    if (digit === 0) continue
    if (place === 1 && digit === 1) out += 'สิบ'
    else if (place === 1 && digit === 2) out += 'ยี่สิบ'
    else if (place === 0 && digit === 1 && (hasHigher || text.length > 1)) out += 'เอ็ด'
    else out += DIGIT_WORDS[digit] + PLACE_WORDS[place]
  }
  return out
}

function readInteger(value) {
  if (value < 1_000_000) return value === 0 ? DIGIT_WORDS[0] : readUnderMillion(value, false)
  const higher = Math.floor(value / 1_000_000)
  const rest = value % 1_000_000
  return `${readInteger(higher)}ล้าน${rest ? readUnderMillion(rest, true) : ''}`
}

// จำนวนเงินเป็นตัวหนังสือ: 2250000 → "สองล้านสองแสนห้าหมื่นบาทถ้วน" · 1000001 → "หนึ่งล้านเอ็ดบาทถ้วน" · 0.5 → "ห้าสิบสตางค์"
export function bahtText(amount) {
  const satang = toSatang(amount)
  if (satang === null || satang < 0) return ''
  const baht = Math.floor(satang / 100)
  const rest = satang % 100
  if (baht === 0 && rest === 0) return 'ศูนย์บาทถ้วน'
  const bahtPart = baht > 0 ? `${readInteger(baht)}บาท` : ''
  return bahtPart + (rest === 0 ? 'ถ้วน' : `${readUnderMillion(rest, false)}สตางค์`)
}

const NF0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const NF2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// 2000000 → "2,000,000" (มีสตางค์จึงแสดงทศนิยม) · decimals: 2 → "2,000,000.00" แบบใบสรุปยอด
export function moneyText(amount, { decimals = 'auto' } = {}) {
  const satang = toSatang(amount)
  if (satang === null) return ''
  const value = satang / 100
  if (decimals === 2 || (decimals === 'auto' && satang % 100 !== 0)) return NF2.format(value)
  return NF0.format(value)
}

// 1.25 → "1.25" · 1.50 → "1.5" · 40.90 → "40.9" (ตัดศูนย์ท้าย ไม่มีจุลภาค)
export function numberText(value) {
  const n = parseNumber(value)
  if (n === null) return ''
  return String(Math.round(n * 10000) / 10000)
}

// ---------- วันที่ ----------

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim())
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null
  return { y, m, d }
}

export function isoDate(y, m, d) {
  return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`
}

export function todayIso(now = new Date()) {
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

// เลื่อนเดือนแบบชนวันสิ้นเดือน: 31 ม.ค. + 1 เดือน = 28/29 ก.พ. · นับจากวันตั้งต้นทุกครั้ง จึงไม่ไหลสะสม (31 ม.ค. + 2 = 31 มี.ค.)
export function addMonths(iso, months) {
  const p = parseIsoDate(iso)
  if (!p || !Number.isInteger(months)) return ''
  const index = p.y * 12 + (p.m - 1) + months
  const y = Math.floor(index / 12)
  const m = index - y * 12 + 1
  return isoDate(y, m, Math.min(p.d, daysInMonth(y, m)))
}

// เลื่อนวัน (ข้ามเดือน/ปีได้) · ผลที่อยู่นอกช่วงที่ parseIsoDate รับ = ''
export function addDays(iso, days) {
  const p = parseIsoDate(iso)
  if (!p || !Number.isInteger(days)) return ''
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + days))
  const next = isoDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
  return parseIsoDate(next) ? next : ''
}

// อายุเต็มปี ณ วันที่กำหนด
export function ageOn(birthIso, onIso) {
  const b = parseIsoDate(birthIso)
  const o = parseIsoDate(onIso)
  if (!b || !o) return null
  let age = o.y - b.y
  if (o.m < b.m || (o.m === b.m && o.d < b.d)) age -= 1
  return age >= 0 ? age : null
}

// "6 มีนาคม พ.ศ. 2569" · era: false → "6 มีนาคม 2569"
export function thaiDateLong(iso, { era = true } = {}) {
  const p = parseIsoDate(iso)
  if (!p) return ''
  return `${p.d} ${THAI_MONTHS[p.m - 1]} ${era ? 'พ.ศ. ' : ''}${p.y + 543}`
}

// "6 มี.ค. 2569"
export function thaiDateShort(iso) {
  const p = parseIsoDate(iso)
  if (!p) return ''
  return `${p.d} ${THAI_MONTHS_SHORT[p.m - 1]} ${p.y + 543}`
}

// "06 / 03 / 2569" (ช่องวันที่ใต้ลายมือชื่อ)
export function thaiDateSlash(iso) {
  const p = parseIsoDate(iso)
  if (!p) return ''
  return `${pad2(p.d)} / ${pad2(p.m)} / ${p.y + 543}`
}

// "06032569" (ส่วนท้ายของเลขที่สัญญา)
export function thaiDateCompact(iso) {
  const p = parseIsoDate(iso)
  if (!p) return ''
  return `${pad2(p.d)}${pad2(p.m)}${p.y + 543}`
}

export function thaiDateParts(iso) {
  const p = parseIsoDate(iso)
  if (!p) return { day: '', month: '', year: '' }
  return { day: String(p.d), month: THAI_MONTHS[p.m - 1], year: String(p.y + 543) }
}

// ---------- ช่องกรอกวันที่แบบ พ.ศ. ----------
// เอกสารราชการใช้ปี พ.ศ. (เจ้าของขอ 4 ธ.ค. 2569) ช่องวันที่ของหน้า /land-docs จึงให้พิมพ์ "วว/ดด/ปปปป" เป็นปี พ.ศ.
// แต่ในแฟ้มยังเก็บเป็น ISO ค.ศ. เหมือนเดิม ตัวพิมพ์เอกสาร ด่านตรวจ และฐานข้อมูลจึงไม่ต้องเปลี่ยน

export const BE_OFFSET = 543

// อ่านข้อความในช่อง: ตัวคั่น / - . หรือเว้นวรรค · วันและเดือนหลักเดียวได้ · ตัวเลขติดกัน 8 หลัก "23092566" ได้ · เลขไทยได้
// ปีต้องครบ 4 หลัก: ไม่เดาปี 2 หลัก (66 เป็นได้ทั้ง 2466 และ 2566) และไม่แปลงปี ค.ศ. ให้เอง แต่บอกให้แก้แทน
// state: empty · ok (มี iso) · format (ยังพิมพ์ไม่ครบหรือไม่ใช่รูปแบบนี้) · ce-year (ปีอยู่ในช่วง ค.ศ.) · no-date (ไม่มีวันนี้ในปฏิทิน)
export function parseBeDateInput(text) {
  const raw = toArabicDigits(text).trim()
  if (!raw) return { state: 'empty', iso: '' }
  let parts = raw.split(/[/.\s-]+/)
  if (parts.length === 1 && /^\d{8}$/.test(raw)) parts = [raw.slice(0, 2), raw.slice(2, 4), raw.slice(4)]
  const shapeOk = parts.length === 3 && parts.every((part) => /^\d+$/.test(part))
    && parts[0].length <= 2 && parts[1].length <= 2 && parts[2].length === 4
  if (!shapeOk) return { state: 'format', iso: '' }
  const [d, m, year] = parts.map(Number)
  if (year >= 1900 && year <= 2200) return { state: 'ce-year', iso: '', year }
  const y = year - BE_OFFSET
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return { state: 'no-date', iso: '' }
  return { state: 'ok', iso: isoDate(y, m, d) }
}

// ISO ค.ศ. → ข้อความในช่อง "23/09/2566" (ค่าที่อ่านไม่ได้ = '')
export function beDateInput(iso) {
  const p = parseIsoDate(iso)
  if (!p) return ''
  return `${pad2(p.d)}/${pad2(p.m)}/${p.y + BE_OFFSET}`
}

// แสดงใต้ช่องวันที่ไว้เทียบกับเอกสารที่ใช้ ค.ศ.: "23 ก.ย. ค.ศ. 2023"
export function ceDateShort(iso) {
  const p = parseIsoDate(iso)
  if (!p) return ''
  return `${p.d} ${THAI_MONTHS_SHORT[p.m - 1]} ค.ศ. ${p.y}`
}

// ---------- ปฏิทินเลือกวันที่ (ชื่อเดือนภาษาไทย ปี พ.ศ.) ----------
// ปฏิทินของเบราว์เซอร์แสดงปี ค.ศ. และชื่อเดือนตามภาษาของเครื่อง ปรับไม่ได้ (เจ้าของทักวันที่ 4 ธ.ค. 2569)
// หน้า /land-docs จึงวาดปฏิทินเอง (src/components/ThaiDatePicker.jsx) จากตารางนี้ · สัปดาห์เริ่มวันอาทิตย์แบบปฏิทินไทยทั่วไป

export const THAI_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์']
export const THAI_WEEKDAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']

// 6 สัปดาห์ × 7 วัน = 42 ช่องเสมอ (ปฏิทินสูงเท่าเดิมทุกเดือน) · ช่องของเดือนก่อนและเดือนถัดไปมี inMonth = false
// ช่องที่อยู่นอกช่วงที่ parseIsoDate รับ (ก่อน ค.ศ. 1900 หรือหลัง 2200) มี iso = ''
export function calendarCells(year, month) {
  const lead = new Date(Date.UTC(year, month - 1, 1)).getUTCDay() // 0 = อาทิตย์
  const cells = []
  for (let i = 0; i < 42; i += 1) {
    const t = new Date(Date.UTC(year, month - 1, 1 - lead + i))
    const y = t.getUTCFullYear()
    const m = t.getUTCMonth() + 1
    const d = t.getUTCDate()
    const iso = isoDate(y, m, d)
    cells.push({ iso: parseIsoDate(iso) ? iso : '', y, m, d, inMonth: y === year && m === month })
  }
  return cells
}

// วันในสัปดาห์ของวันที่ (0 = อาทิตย์) · อ่านไม่ได้ = -1
export function weekdayOf(iso) {
  const p = parseIsoDate(iso)
  return p ? new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() : -1
}

// ---------- เลขประจำตัวประชาชน ----------

export function idDigits(value) {
  return toArabicDigits(value).replace(/\D/g, '')
}

// หลักที่ 13 = (11 − (ผลรวมหลักที่ 1–12 คูณ 13…2) mod 11) mod 10
export function isValidThaiId(value) {
  const d = idDigits(value)
  if (d.length !== 13) return false
  let sum = 0
  for (let i = 0; i < 12; i += 1) sum += Number(d[i]) * (13 - i)
  return (11 - (sum % 11)) % 10 === Number(d[12])
}

// "1-2345-67890-12-3"
export function formatThaiId(value) {
  const d = idDigits(value)
  if (d.length !== 13) return cleanText(value, 40)
  return `${d[0]}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d[12]}`
}

// ---------- ระยะเวลา พื้นที่ ที่อยู่ ชื่อ ----------

// 12 → "1 ปี" · 18 → "1 ปี 6 เดือน" · 6 → "6 เดือน"
export function termText(months) {
  const n = parseWholeNumber(months)
  if (n === null || n <= 0) return ''
  const years = Math.floor(n / 12)
  const rest = n % 12
  return [years ? `${years} ปี` : '', rest ? `${rest} เดือน` : ''].filter(Boolean).join(' ')
}

// เนื้อที่ตามช่องในโฉนด: "2 ไร่ 1 งาน 40.9 ตารางวา"
export function areaText({ rai, ngan, wa } = {}) {
  return `${numberText(rai) || '0'} ไร่ ${numberText(ngan) || '0'} งาน ${numberText(wa) || '0'} ตารางวา`
}

export function areaSqw({ rai, ngan, wa } = {}) {
  return (parseNumber(rai) || 0) * 400 + (parseNumber(ngan) || 0) * 100 + (parseNumber(wa) || 0)
}

const BANGKOK = /^(กรุงเทพ|กรุงเทพฯ|กรุงเทพมหานคร|กทม\.?)$/

// ตัดคำนำหน้าที่คนพิมพ์มาเอง (ต. ตำบล แขวง อ. อำเภอ เขต จ. จังหวัด) ไม่ให้ออกมาเป็น "ตำบลตำบล…"
export function cleanPlace(value) {
  return cleanText(value, 80).replace(/^(ตำบล|ต\.|แขวง|อำเภอ|อ\.|เขต|จังหวัด|จ\.)\s*/, '').trim()
}

export function isBangkok(province) {
  return BANGKOK.test(cleanPlace(province))
}

export function placeLabels(province) {
  return isBangkok(province)
    ? { sub: 'แขวง', district: 'เขต', province: '' }
    : { sub: 'ตำบล', district: 'อำเภอ', province: 'จังหวัด' }
}

export function provinceText(province) {
  const name = cleanPlace(province)
  if (!name) return ''
  return isBangkok(name) ? 'กรุงเทพมหานคร' : `จังหวัด${name}`
}

// แยกเป็นสามส่วน (ตำบล · อำเภอ · จังหวัด พร้อมคำนำหน้า) สำหรับเอกสารที่ขึ้นบรรทัดใหม่ระหว่างส่วน · ส่วนที่ว่างเป็น ''
export function localityParts({ tambon, amphoe, province } = {}) {
  const labels = placeLabels(province)
  const sub = cleanPlace(tambon)
  const district = cleanPlace(amphoe)
  return {
    sub: sub ? `${labels.sub}${sub}` : '',
    district: district ? `${labels.district}${district}` : '',
    province: provinceText(province),
  }
}

// "ตำบลตัวอย่าง อำเภอเมืองนนทบุรี จังหวัดนนทบุรี" · กรุงเทพฯ → "แขวง… เขต… กรุงเทพมหานคร"
export function localityText(place) {
  const { sub, district, province } = localityParts(place)
  return [sub, district, province].filter(Boolean).join(' ')
}

const withPrefix = (value, prefixes, prefix) => {
  const text = cleanText(value, 120)
  if (!text) return ''
  return prefixes.some((p) => text.startsWith(p)) ? text : `${prefix}${text}`
}

export const soiText = (value) => withPrefix(value, ['ซอย', 'ซ.'], 'ซอย')
export const roadText = (value) => withPrefix(value, ['ถนน', 'ถ.'], 'ถนน')
export const mooText = (value) => {
  const text = cleanText(value, 20).replace(/^(หมู่ที่|หมู่|ม\.)\s*/, '')
  return text ? `หมู่ที่ ${text}` : ''
}

// ที่อยู่ต่อจากคำว่า "อยู่บ้านเลขที่": "99 หมู่ที่ 1 ซอยตัวอย่าง ถนนตัวอย่าง ตำบลบางกร่าง อำเภอเมืองนนทบุรี จังหวัดนนทบุรี 11000"
export function addressText(address = {}) {
  return [
    cleanText(address.houseNo, 40),
    cleanText(address.village, 120),
    mooText(address.moo),
    soiText(address.soi),
    roadText(address.road),
    localityText(address),
    cleanText(address.postcode, 10),
  ].filter(Boolean).join(' ')
}

// "นายกิตติ ใจดี" (คำนำหน้าติดชื่อ ตามแบบเอกสารราชการ)
export function personName(person = {}) {
  const prefix = cleanText(person.prefix, 40)
  const first = cleanText(person.firstName, 80)
  const last = cleanText(person.lastName, 80)
  return `${prefix}${first}${last ? ` ${last}` : ''}`.trim()
}
