// อ่านและเขียน PDF เท่าที่งานสำเนาบัตรต้องใช้: เอาหน้าสแกนเดิมมาทั้งหน้า ถอดลายน้ำเก่าที่ Acrobat ติดป้ายไว้ แล้ววางลายน้ำใหม่ทับ (ใช้โดย src/lib/idCopies.js)
// ไม่ใช้ไลบรารีภายนอก: ไฟล์เป็นบัตรประชาชนและทะเบียนบ้าน ทุกขั้นทำในเบราว์เซอร์ของเครื่องที่เปิดหน้า ไม่ส่งไฟล์ออกไปไหน
//
// อ่าน: ไล่หา "<เลข> <รุ่น> obj" ทั้งไฟล์ ตัวที่อยู่หลังสุดคือฉบับล่าสุด (ไม่พึ่งตาราง xref จึงเปิดไฟล์ที่ตารางเสียได้ด้วย) แล้วคลาย object stream
// เขียน: สร้างไฟล์ใหม่จากสิ่งที่หน้าที่เลือกอ้างถึงเท่านั้น — ข้อความของลายน้ำเก่าและข้อมูลประกอบของไฟล์เดิมจึงไม่ติดไปด้วย
// ภาพสแกนถูกคัดไบต์ต่อไบต์ ไม่บีบซ้ำ ความคมเท่าเดิม

export class PdfError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'PdfError'
    this.code = code
  }
}
const damaged = () => new PdfError('damaged', 'อ่านไฟล์ PDF นี้ไม่ได้ ลองเปิดใน Acrobat แล้วบันทึกเป็นไฟล์ใหม่ หรือใช้ไฟล์รูป')

// ---------- ค่าใน PDF ----------
// ตัวเลข true/false null ใช้ค่าของ JS · รายการ = Array · พจนานุกรม = Map (คีย์เป็นข้อความ)

class Name { constructor(text) { this.text = text } }
class Str { constructor(bytes) { this.bytes = bytes } }
class Ref { constructor(num) { this.num = num } }
class Stream { constructor(dict, raw) { this.dict = dict; this.raw = raw } }
class Word { constructor(text) { this.text = text } } // คำสั่งหรือคำสงวน เช่น obj, R, Do
const END = new Word('')

const isSpace = (b) => b === 32 || b === 10 || b === 13 || b === 9 || b === 12 || b === 0
const isDelimiter = (b) => b === 40 || b === 41 || b === 60 || b === 62 || b === 91 || b === 93 || b === 123 || b === 125 || b === 47 || b === 37
const ascii = (text) => Uint8Array.from(text, (ch) => ch.charCodeAt(0) & 255)
const latin = (bytes) => new TextDecoder('windows-1252').decode(bytes) // หนึ่งไบต์ = หนึ่งตัวอักษรเสมอ ตำแหน่งจึงตรงกัน
const nameText = (value) => (value instanceof Name ? value.text : '')
const hexValue = (b) => (b >= 48 && b <= 57 ? b - 48 : b >= 65 && b <= 70 ? b - 55 : b >= 97 && b <= 102 ? b - 87 : -1)

function join(chunks) {
  const parts = chunks.map((chunk) => (typeof chunk === 'string' ? ascii(chunk) : chunk))
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

class Reader {
  constructor(bytes, pos = 0) {
    this.bytes = bytes
    this.pos = pos
    this.start = pos // จุดเริ่มของค่าที่เพิ่งอ่าน
  }

  skipSpace() {
    const { bytes } = this
    while (this.pos < bytes.length) {
      if (bytes[this.pos] === 37) while (this.pos < bytes.length && bytes[this.pos] !== 10 && bytes[this.pos] !== 13) this.pos += 1
      else if (isSpace(bytes[this.pos])) this.pos += 1
      else return
    }
  }

  read() {
    this.skipSpace()
    const start = this.pos
    const value = this.value()
    this.start = start
    return value
  }

  value() {
    const { bytes } = this
    if (this.pos >= bytes.length) return END
    const b = bytes[this.pos]
    const twin = bytes[this.pos + 1] === b
    if (b === 47) return this.name()
    if (b === 40) return this.literal()
    if (b === 60) {
      if (!twin) return this.hex()
      this.pos += 2
      return this.dict()
    }
    if (b === 91) { this.pos += 1; return this.list(']') }
    if (b === 62 && twin) { this.pos += 2; return new Word('>>') }
    if (isDelimiter(b)) { this.pos += 1; return new Word(String.fromCharCode(b)) }
    return this.regular()
  }

  regular() {
    const from = this.pos
    while (this.pos < this.bytes.length && !isSpace(this.bytes[this.pos]) && !isDelimiter(this.bytes[this.pos])) this.pos += 1
    const text = latin(this.bytes.subarray(from, this.pos))
    if (/^[+-]?(\d|\.\d)/.test(text)) return parseFloat(text)
    if (text === 'true' || text === 'false') return text === 'true'
    return text === 'null' ? null : new Word(text)
  }

  name() {
    this.pos += 1
    const from = this.pos
    while (this.pos < this.bytes.length && !isSpace(this.bytes[this.pos]) && !isDelimiter(this.bytes[this.pos])) this.pos += 1
    return new Name(latin(this.bytes.subarray(from, this.pos)).replace(/#([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))))
  }

  literal() {
    const { bytes } = this
    const out = []
    let depth = 0
    for (;;) {
      if (this.pos >= bytes.length) throw damaged()
      const b = bytes[this.pos]
      this.pos += 1
      if (b === 92) {
        const next = bytes[this.pos]
        this.pos += 1
        if (next >= 48 && next <= 55) {
          let code = next - 48
          for (let i = 0; i < 2 && bytes[this.pos] >= 48 && bytes[this.pos] <= 55; i += 1) { code = code * 8 + bytes[this.pos] - 48; this.pos += 1 }
          out.push(code & 255)
        } else if (next === 13) { if (bytes[this.pos] === 10) this.pos += 1 } // ทับขวาท้ายบรรทัด = ต่อบรรทัด
        else if (next !== 10) out.push({ 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 }[next] ?? next)
        continue
      }
      if (b === 40) depth += 1
      else if (b === 41) depth -= 1
      if (!depth) return new Str(Uint8Array.from(out.slice(1)))
      out.push(b)
    }
  }

  hex() {
    this.pos += 1
    const digits = []
    while (this.pos < this.bytes.length && this.bytes[this.pos] !== 62) {
      const digit = hexValue(this.bytes[this.pos])
      if (digit >= 0) digits.push(digit)
      this.pos += 1
    }
    this.pos += 1
    if (digits.length % 2) digits.push(0)
    return new Str(Uint8Array.from({ length: digits.length / 2 }, (_, i) => digits[i * 2] * 16 + digits[i * 2 + 1]))
  }

  // อ่านจนเจอคำปิด · "5 0 R" รวมเป็นการอ้างอิงตัวเดียว
  list(close) {
    const items = []
    for (;;) {
      const value = this.read()
      if (value === END) throw damaged()
      if (!(value instanceof Word)) items.push(value)
      else if (value.text === close) return items
      else if (value.text === 'R' && items.length > 1) { items.pop(); items.push(new Ref(items.pop())) }
      else throw damaged()
    }
  }

  dict() {
    const items = this.list('>>')
    const out = new Map()
    for (let i = 0; i + 1 < items.length; i += 2) if (items[i] instanceof Name) out.set(items[i].text, items[i + 1])
    return out
  }

  // ภาพฝังกลางคำสั่ง (BI … ID <ข้อมูลดิบ> EI): ข้ามข้อมูลดิบ ไม่งั้นไบต์ในภาพถูกอ่านเป็นคำสั่ง
  skipInlineImage() {
    const { bytes } = this
    for (;;) {
      const value = this.read()
      if (value === END) return
      if (value instanceof Word && value.text === 'ID') break
    }
    for (this.pos += 1; this.pos < bytes.length; this.pos += 1) {
      const p = this.pos
      if (!isSpace(bytes[p]) || bytes[p + 1] !== 69 || bytes[p + 2] !== 73 || !(p + 3 >= bytes.length || isSpace(bytes[p + 3]))) continue
      if (bytes.subarray(p + 3, p + 13).every((b) => (b >= 32 && b < 127) || isSpace(b))) { this.pos = p + 3; return }
    }
  }
}

// ---------- บีบและคลาย (ตัวที่มากับเบราว์เซอร์และ Node) ----------

const pipe = async (bytes, transform) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer())
const deflate = (bytes) => pipe(bytes, new CompressionStream('deflate'))

// ข้อมูลใน PDF มักมีตัวขึ้นบรรทัดต่อท้าย ตัวคลายของเบราว์เซอร์ไม่รับไบต์เกิน จึงลองตัดท้ายทีละตัว
async function inflate(bytes) {
  for (let cut = 0; cut < 3; cut += 1) {
    if (cut && !isSpace(bytes[bytes.length - cut])) break
    try {
      return await pipe(bytes.subarray(0, bytes.length - cut), new DecompressionStream('deflate'))
    } catch { /* ลองตัดท้ายเพิ่ม */ }
  }
  throw damaged()
}

// ---------- อ่านเอกสาร ----------

const INHERITED = ['Resources', 'MediaBox', 'CropBox', 'Rotate']

class Source {
  constructor(bytes) {
    this.bytes = bytes
    this.objects = new Map() // เลข → { value, at } · at = ตำแหน่งในไฟล์ ใช้ตัดสินว่าตัวไหนใหม่กว่า
    this.heads = [] // trailer ทุกรุ่น
  }

  keep(num, value, at) {
    const old = this.objects.get(num)
    if (!old || old.at <= at) this.objects.set(num, { value, at })
  }

  resolve(value) {
    let current = value
    for (let i = 0; current instanceof Ref; i += 1) {
      if (i > 20) return null
      current = this.objects.get(current.num)?.value ?? null
    }
    return current
  }

  scan() {
    const text = latin(this.bytes)
    const pattern = /(?<!\d)(\d{1,8})[\0\t\n\f\r ]+\d{1,5}[\0\t\n\f\r ]+obj(?![A-Za-z0-9])|trailer(?=[\0\t\n\f\r ]*<<)/g
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      const reader = new Reader(this.bytes, pattern.lastIndex)
      try {
        const value = reader.read()
        if (!match[1]) { this.heads.push(value); continue }
        const stream = value instanceof Map ? this.streamAfter(reader, value, text) : null
        this.keep(Number(match[1]), stream || value, match.index)
        if (nameText(stream?.dict.get('Type')) === 'XRef') this.heads.push(stream.dict)
        pattern.lastIndex = Math.max(pattern.lastIndex, reader.pos) // ข้ามเนื้อสตรีม ไม่หา obj ในข้อมูลภาพ
      } catch (error) {
        if (!(error instanceof PdfError)) throw error // ชิ้นที่อ่านไม่ออกข้ามไป ถ้าเป็นชิ้นที่หน้าใช้จริงจะรู้ตอนประกอบ
      }
    }
  }

  // เนื้อสตรีมหลังพจนานุกรม: ใช้ Length ถ้าลงท้ายด้วย endstream พอดี ไม่งั้นหา endstream เอง (Length ผิดหรืออ้างถึงตัวที่อยู่ข้างหลัง)
  streamAfter(reader, dict, text) {
    reader.skipSpace()
    if (!text.startsWith('stream', reader.pos)) return null
    let from = reader.pos + 6
    if (this.bytes[from] === 13) from += 1
    if (this.bytes[from] === 10) from += 1
    const length = this.resolve(dict.get('Length'))
    let end = from + length
    if (!Number.isInteger(length) || !/^\s*endstream/.test(text.slice(end, end + 13))) {
      end = text.indexOf('endstream', from)
      if (end < 0) throw damaged()
      reader.pos = end + 9
      if (this.bytes[end - 1] === 10) end -= 1
      if (this.bytes[end - 1] === 13) end -= 1
    } else reader.pos = text.indexOf('endstream', end) + 9
    return new Stream(dict, this.bytes.subarray(from, Math.max(from, end)))
  }

  // null = ใช้วิธีบีบที่ไม่รองรับ
  async decode(stream) {
    const listOf = (value) => { const v = this.resolve(value); return Array.isArray(v) ? v.map((item) => this.resolve(item)) : v ? [v] : [] }
    const settings = listOf(stream.dict.get('DecodeParms'))
    let data = stream.raw
    for (const [i, filter] of listOf(stream.dict.get('Filter')).entries()) {
      const predictor = settings[i] instanceof Map ? this.resolve(settings[i].get('Predictor')) : 1
      if (!['FlateDecode', 'Fl'].includes(nameText(filter)) || predictor > 1) return null
      data = await inflate(data)
    }
    return data
  }

  async expandObjectStreams() {
    const holders = [...this.objects.values()].filter(({ value }) => value instanceof Stream && nameText(value.dict.get('Type')) === 'ObjStm')
    for (const { value, at } of holders) {
      const data = await this.decode(value)
      const first = this.resolve(value.dict.get('First'))
      const count = this.resolve(value.dict.get('N'))
      if (!data || !Number.isInteger(first) || !Number.isInteger(count)) throw damaged()
      const index = new Reader(data)
      for (let i = 0; i < count; i += 1) {
        const num = index.read()
        const offset = index.read()
        if (typeof num !== 'number' || typeof offset !== 'number') throw damaged()
        this.keep(num, new Reader(data, first + offset).read(), at)
      }
    }
  }

  async open() {
    if (!latin(this.bytes.subarray(0, 1024)).includes('%PDF-')) throw new PdfError('not-pdf', 'ไฟล์นี้ไม่ใช่ PDF')
    this.scan()
    if (this.heads.some((head) => head instanceof Map && head.has('Encrypt'))) {
      throw new PdfError('locked', 'ไฟล์ PDF นี้ล็อกรหัสไว้ ปลดล็อกใน Acrobat แล้วบันทึกเป็นไฟล์ใหม่ก่อน')
    }
    await this.expandObjectStreams()
    this.pages = this.listPages()
    if (!this.pages.length) throw damaged()
    for (const page of this.pages) Object.assign(page, await this.cleanPage(page))
    return this
  }

  listPages() {
    const roots = this.heads.map((head) => head instanceof Map && this.resolve(head.get('Root')))
    const catalogs = [...this.objects.values()].sort((a, b) => a.at - b.at).map(({ value }) => value).filter((v) => v instanceof Map && nameText(v.get('Type')) === 'Catalog')
    const catalog = [...catalogs, ...roots].filter((v) => v instanceof Map && v.has('Pages')).pop()
    const out = []
    const seen = new Set()
    const walk = (node, inherited) => {
      const dict = this.resolve(node)
      if (!(dict instanceof Map) || seen.has(dict)) return
      seen.add(dict)
      const own = { ...inherited }
      for (const key of INHERITED) if (dict.has(key)) own[key] = this.resolve(dict.get(key))
      const kids = this.resolve(dict.get('Kids'))
      if (Array.isArray(kids)) kids.forEach((kid) => walk(kid, own))
      else out.push({ dict, ...own, num: node instanceof Ref ? node.num : null })
    }
    if (catalog) walk(catalog.get('Pages'), {})
    return out
  }

  // เนื้อของหน้าหลังถอดลายน้ำเก่า · content = null เมื่อเนื้อถูกบีบด้วยวิธีที่อ่านไม่ได้ (คงของเดิมไว้ทั้งก้อน)
  async cleanPage(page) {
    const resources = page.Resources instanceof Map ? page.Resources : new Map()
    const contents = this.resolve(page.dict.get('Contents'))
    const streams = (Array.isArray(contents) ? contents : [contents]).map((item) => this.resolve(item)).filter((item) => item instanceof Stream)
    const decoded = []
    for (const stream of streams) decoded.push(await this.decode(stream))
    if (decoded.includes(null)) return { resources, content: null, streams, removed: 0 }
    const properties = this.resolve(resources.get('Properties'))
    const clean = stripWatermarks(join(decoded.flatMap((part) => [part, '\n'])), (key) => (properties instanceof Map ? this.resolve(properties.get(key)) : null))
    const pictures = this.resolve(resources.get('XObject'))
    const kept = new Map(resources)
    if (clean.dropped.size && pictures instanceof Map) kept.set('XObject', new Map([...pictures].filter(([key]) => !clean.dropped.has(key))))
    return { resources: kept, content: clean.content, streams, removed: clean.removed }
  }
}

// ถอดช่วงที่ติดป้าย "/Artifact <</Subtype /Watermark …>> BDC … EMC" ออกจากคำสั่งวาดของหน้า (ป้ายที่ Acrobat ใส่ให้ลายน้ำทุกอัน)
// คืนเนื้อที่ห่อ q … Q แล้ว ลายน้ำใหม่ที่วาดต่อท้ายจึงเริ่มจากแกนของหน้าเสมอ · dropped = ชื่อภาพที่ไม่มีใครใช้แล้ว
export function stripWatermarks(content, property = () => null) {
  const reader = new Reader(content)
  const cuts = []
  const marks = []
  const usedOutside = new Set()
  const usedInside = new Set()
  let block = null // ช่วงลายน้ำที่กำลังอยู่ข้างใน
  let depth = 0 // จำนวน q ที่ยังไม่ปิด นอกช่วงที่ตัด
  let lowest = 0
  let operands = []
  let from = 0
  for (let value = reader.read(); value !== END; value = reader.read()) {
    if (!operands.length) from = reader.start
    if (!(value instanceof Word)) { operands.push(value); continue }
    const op = value.text
    if (op === 'BDC' || op === 'BMC') {
      const detail = operands[1] instanceof Name ? property(operands[1].text) : operands[1]
      const isMark = !block && nameText(operands[0]) === 'Artifact' && detail instanceof Map && nameText(detail.get('Subtype')) === 'Watermark'
      marks.push(isMark)
      if (isMark) block = { from, names: [], depth: 0, lowest: 0 }
    } else if (op === 'EMC') {
      if (marks.pop() && block) {
        // ช่วงที่เปิดปิด q/Q ไม่ครบในตัวเอง ตัดแล้วส่วนที่เหลือจะเพี้ยน จึงไม่ตัด
        const whole = block.depth === 0 && block.lowest === 0
        if (whole) cuts.push([block.from, reader.pos])
        else { depth += block.depth; lowest = Math.min(lowest, depth) }
        for (const name of block.names) (whole ? usedInside : usedOutside).add(name)
        block = null
      }
    } else if (op === 'q' || op === 'Q') {
      const step = op === 'q' ? 1 : -1
      if (block) { block.depth += step; block.lowest = Math.min(block.lowest, block.depth) }
      else { depth += step; lowest = Math.min(lowest, depth) }
    } else if (op === 'Do') {
      if (block) block.names.push(nameText(operands[0]))
      else usedOutside.add(nameText(operands[0]))
    } else if (op === 'BI') reader.skipInlineImage()
    operands = []
  }
  if (block) for (const name of block.names) usedOutside.add(name) // เปิดป้ายแล้วไม่ปิด: ไม่ตัด
  const open = 1 - lowest
  const chunks = ['q '.repeat(open), '\n']
  let at = 0
  for (const [start, end] of cuts) { chunks.push(content.subarray(at, start), '\n'); at = end }
  chunks.push(content.subarray(at), '\n', 'Q '.repeat(open + depth + (block ? block.depth : 0)), '\n')
  return { content: join(chunks), removed: cuts.length, dropped: new Set([...usedInside].filter((name) => !usedOutside.has(name))) }
}

// เปิดไฟล์: { pages: [...], marked } · marked = จำนวนหน้าที่ถอดลายน้ำเก่าออกแล้ว
export async function openPdf(bytes) {
  const source = await new Source(bytes).open()
  return Object.assign(source, { marked: source.pages.filter((page) => page.removed).length })
}

// ---------- เขียนเอกสารใหม่ ----------

const numberText = (n) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(6))))
const nameOut = (text) => `/${text.replace(/[^!-~]|[#()<>[\]{}/%]/g, (ch) => `#${(ch.charCodeAt(0) & 255).toString(16).padStart(2, '0')}`)}`
const hexOut = (bytes) => `<${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}>`

function textOut(value) {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'number') return numberText(value)
  if (typeof value === 'boolean') return String(value)
  if (value instanceof Name) return nameOut(value.text)
  if (value instanceof Str) return hexOut(value.bytes)
  if (value instanceof Ref) return `${value.num} 0 R`
  if (Array.isArray(value)) return `[${value.map(textOut).join(' ')}]`
  if (value instanceof Map) return `<<${[...value].map(([key, item]) => `${nameOut(key)} ${textOut(item)}`).join(' ')}>>`
  throw new TypeError('ค่าที่เขียนลง PDF ไม่ได้')
}

const dictOf = (entries) => new Map(Object.entries(entries))
const unicode = (text) => new Str(Uint8Array.from(`\ufeff${text}`.split('').flatMap((ch) => [ch.charCodeAt(0) >> 8, ch.charCodeAt(0) & 255])))

class Writer {
  constructor() { this.objects = [] }

  reserve() { this.objects.push(null); return new Ref(this.objects.length) }

  put(ref, value) { this.objects[ref.num - 1] = value; return ref }

  add(value) { return this.put(this.reserve(), value) }

  async addPacked(entries, bytes) {
    return this.add(new Stream(dictOf({ ...entries, Filter: new Name('FlateDecode') }), await deflate(bytes)))
  }

  bytes(root, info) {
    const chunks = [ascii('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')]
    let at = chunks[0].length
    const push = (chunk) => { const part = typeof chunk === 'string' ? ascii(chunk) : chunk; chunks.push(part); at += part.length }
    const offsets = this.objects.map((value, i) => {
      const offset = at
      push(`${i + 1} 0 obj\n`)
      if (value instanceof Stream) {
        push(`${textOut(new Map([...value.dict, ['Length', value.raw.length]]))}\nstream\n`)
        push(value.raw)
        push('\nendstream')
      } else push(textOut(value))
      push('\nendobj\n')
      return offset
    })
    const table = at
    push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`)
    push(`trailer\n${textOut(dictOf({ Size: offsets.length + 1, Root: root, Info: info }))}\nstartxref\n${table}\n%%EOF\n`)
    return join(chunks)
  }
}

// ข้อมูลประกอบที่ไม่ต้องติดไปกับสำเนา (การตั้งค่าลายน้ำเก่า ข้อมูลเครื่องสแกน โครงสำหรับโปรแกรมอ่านหน้าจอ)
const DROPPED_KEYS = new Set(['PieceInfo', 'LastModified', 'Metadata', 'StructParent', 'StructParents'])

// คัดค่าจากไฟล์ต้นทางมาไฟล์ใหม่ พร้อมทุกอย่างที่ค่านั้นอ้างถึง · หน้าอื่นที่ไม่ได้เลือกกลายเป็น null ไม่ถูกลากมาด้วย
function copierFor(source, writer, pageRefs) {
  const done = new Map(pageRefs)
  const queue = []
  const copy = (value) => {
    if (value instanceof Ref) {
      if (!done.has(value.num)) {
        const target = source.objects.get(value.num)?.value
        const isTree = target instanceof Map && ['Page', 'Pages', 'Catalog'].includes(nameText(target.get('Type')))
        if (target === undefined || isTree) return null
        done.set(value.num, writer.reserve())
        queue.push([done.get(value.num), target])
      }
      return done.get(value.num)
    }
    if (Array.isArray(value)) return value.map(copy)
    if (value instanceof Map) return new Map([...value].map(([key, item]) => [key, copy(item)]))
    if (value instanceof Stream) return new Stream(new Map([...value.dict].filter(([key]) => !DROPPED_KEYS.has(key) && key !== 'Length').map(([key, item]) => [key, copy(item)])), value.raw)
    return value
  }
  return (value) => {
    const out = copy(value)
    while (queue.length) { const [ref, item] = queue.pop(); writer.put(ref, copy(item)) }
    return out
  }
}

export const A4 = Object.freeze([595.28, 841.89])

// [a b c d e f] ของ PDF: ทำ m ก่อนแล้วค่อยทำ n
const multiply = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
]

// ตำแหน่งลายน้ำบนหน้า: กลางหน้าตามที่ตาเห็น (หน้าที่ถูกหมุนไว้ก็ยังอ่านตรง) · หน้าที่ไม่ใช่ A4 ย่อขยายตามด้านสั้น
// stamp: width/height (pt บน A4) · angle องศา · center = [ตามแนวตัวหนังสือ, ตั้งฉากกับตัวหนังสือ] ห่างจากกลางหน้า (pt)
export function stampMatrix([x0, y0, x1, y1], rotate, { width, height, angle, center }) {
  const turn = ((Math.round((rotate || 0) / 90) * 90) % 360 + 360) % 360
  const [across, up] = turn % 180 ? [y1 - y0, x1 - x0] : [x1 - x0, y1 - y0]
  const scale = Math.min(across, up) / A4[0]
  const cos = Math.cos((angle * Math.PI) / 180) * scale
  const sin = Math.sin((angle * Math.PI) / 180) * scale
  const [u, v] = [center[0] - width / 2, center[1] - height / 2]
  const seen = [width * cos, width * sin, -height * sin, height * cos, across / 2 + u * cos - v * sin, up / 2 + u * sin + v * cos]
  return multiply(seen, { 0: [1, 0, 0, 1, x0, y0], 90: [0, 1, -1, 0, x1, y0], 180: [-1, 0, 0, -1, x1, y1], 270: [0, -1, 1, 0, x0, y1] }[turn])
}

function pageBox(source, page) {
  const box = (value) => {
    const list = Array.isArray(value) ? value.map((item) => source.resolve(item)) : []
    if (list.length !== 4 || !list.every(Number.isFinite)) return null
    return [Math.min(list[0], list[2]), Math.min(list[1], list[3]), Math.max(list[0], list[2]), Math.max(list[1], list[3])]
  }
  const media = box(page.MediaBox) || [0, 0, ...A4]
  const crop = box(page.CropBox) || media
  const seen = [Math.max(media[0], crop[0]), Math.max(media[1], crop[1]), Math.min(media[2], crop[2]), Math.min(media[3], crop[3])]
  return { media, seen: seen[2] - seen[0] > 1 && seen[3] - seen[1] > 1 ? seen : media }
}

// ลายน้ำเป็นภาพสีดำล้วน ความทึบของแต่ละจุดมาจาก alpha · ความจางรวมคุมด้วย ExtGState
async function addStamp(writer, stamp) {
  const size = { Type: new Name('XObject'), Subtype: new Name('Image'), Width: stamp.pixelWidth, Height: stamp.pixelHeight, ColorSpace: new Name('DeviceGray'), BitsPerComponent: 8 }
  const mask = await writer.addPacked(size, stamp.alpha)
  const image = await writer.addPacked({ ...size, SMask: mask }, new Uint8Array(stamp.pixelWidth * stamp.pixelHeight))
  return { ...stamp, image, state: writer.add(dictOf({ Type: new Name('ExtGState'), ca: stamp.opacity, CA: stamp.opacity })) }
}

function stampOn(resources, box, rotate, stamp) {
  const withEntry = (group, base, ref) => {
    const entries = new Map(resources.get(group) instanceof Map ? resources.get(group) : [])
    let key = base
    while (entries.has(key)) key += 'x'
    resources.set(group, entries.set(key, ref))
    return key
  }
  const image = withEntry('XObject', 'AxStamp', stamp.image)
  const state = withEntry('ExtGState', 'AxStampState', stamp.state)
  // ติดป้ายแบบเดียวกับ Acrobat: ใช้ไฟล์นี้กับดีลหน้าแล้วระบบถอดออกได้เอง
  return `/Artifact <</Subtype /Watermark /Type /Pagination>> BDC\nq\n${stampMatrix(box, rotate, stamp).map(numberText).join(' ')} cm\n/${state} gs\n/${image} Do\nQ\nEMC\n`
}

// parts: [{ source: openPdf(...), stamp }, { image: { bytes (JPEG), width, height }, stamp }] เรียงตามลำดับหน้าที่ต้องการ
// stamp: { alpha, pixelWidth, pixelHeight, width, height, angle, center, opacity }
export async function buildStampedPdf(parts, { title = '' } = {}) {
  const writer = new Writer()
  const tree = writer.reserve()
  const kids = []
  const stamps = new Map()
  for (const part of parts) {
    if (!stamps.has(part.stamp)) stamps.set(part.stamp, await addStamp(writer, part.stamp))
    const stamp = stamps.get(part.stamp)
    if (part.image) {
      // รูปที่สัดส่วนใกล้ A4 = สแกนทั้งแผ่น วางเต็มหน้า · รูปอื่น (ถ่ายเฉพาะบัตร) วางกลางหน้าเว้นขอบ
      const { bytes, width, height } = part.image
      const margin = Math.abs(width / height - A4[0] / A4[1]) < 0.06 ? 0 : 56
      const scale = Math.min((A4[0] - margin * 2) / width, (A4[1] - margin * 2) / height)
      const [w, h] = [width * scale, height * scale]
      const picture = writer.add(new Stream(dictOf({
        Type: new Name('XObject'), Subtype: new Name('Image'), Width: width, Height: height, ColorSpace: new Name('DeviceRGB'), BitsPerComponent: 8, Filter: new Name('DCTDecode'),
      }), bytes))
      const resources = dictOf({ XObject: dictOf({ Im0: picture }) })
      const place = [w, 0, 0, h, (A4[0] - w) / 2, (A4[1] - h) / 2].map(numberText).join(' ')
      const body = `q\n${place} cm\n/Im0 Do\nQ\n${stampOn(resources, [0, 0, ...A4], 0, stamp)}`
      kids.push(writer.add(dictOf({ Type: new Name('Page'), Parent: tree, MediaBox: [0, 0, ...A4], Resources: resources, Contents: await writer.addPacked({}, ascii(body)) })))
      continue
    }
    const { source } = part
    const refs = source.pages.map(() => writer.reserve())
    const copy = copierFor(source, writer, source.pages.flatMap((page, i) => (page.num === null ? [] : [[page.num, refs[i]]])))
    for (const [i, page] of source.pages.entries()) {
      const { media, seen } = pageBox(source, page)
      const resources = new Map([...page.resources].map(([key, value]) => {
        const group = ['XObject', 'ExtGState'].includes(key) ? source.resolve(value) : value // สองหมวดที่จะเติมของลายน้ำต้องเป็นของหน้านี้เอง
        return [key, copy(group)]
      }))
      const marks = stampOn(resources, seen, page.Rotate, stamp)
      const contents = page.content
        ? await writer.addPacked({}, join([page.content, marks]))
        : [writer.add(new Stream(new Map(), ascii('q\n'))), ...page.streams.map((stream) => writer.add(copy(stream))), await writer.addPacked({}, ascii(`\nQ\n${marks}`))]
      const out = dictOf({ Type: new Name('Page'), Parent: tree, MediaBox: media, CropBox: seen, Resources: resources, Contents: contents })
      if (page.Rotate) out.set('Rotate', page.Rotate)
      for (const key of ['Annots', 'Group', 'UserUnit']) if (page.dict.has(key)) out.set(key, copy(page.dict.get(key)))
      kids.push(writer.put(refs[i], out))
    }
  }
  if (!kids.length) throw new PdfError('empty', 'ยังไม่ได้เลือกไฟล์')
  writer.put(tree, dictOf({ Type: new Name('Pages'), Kids: kids, Count: kids.length }))
  const root = writer.add(dictOf({ Type: new Name('Catalog'), Pages: tree, ViewerPreferences: dictOf({ DisplayDocTitle: true }) }))
  return writer.bytes(root, writer.add(dictOf({ Title: unicode(title), Producer: unicode('AssetX Estate') })))
}
