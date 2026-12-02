// ฐานข้อมูลจำลองในหน่วยความจำสำหรับ server/land-docs.js — ใช้ในเทสต์ (server/land-docs.test.mjs) และตรวจหน้าจอด้วยเบราว์เซอร์ (.local/land-docs-e2e)
// รองรับเฉพาะรูปแบบคำสั่งที่ตัวจัดการใช้ · missing = จำลองตารางยังไม่ถูกสร้าง (สลับได้ด้วย setMissing) · failWith = จำลองข้อผิดพลาดของฐานข้อมูล
// clock = ฟังก์ชันคืน Date สำหรับ created_at/updated_at (ไม่ใส่ = นับวินาทีจาก 2 ธ.ค. 2026 ทีละ 1)
export function fakeDb({ missing = false, failWith = null, clock = null } = {}) {
  const tables = { land_doc_cases: [], land_doc_people: [] }
  const nextId = { land_doc_cases: 1, land_doc_people: 1 }
  let tick = 0
  let tableMissing = missing
  const stamp = () => (clock ? clock() : new Date(Date.UTC(2026, 11, 2, 0, 0, tick++))).toISOString()
  const from = (name) => {
    const q = { op: 'select', patch: null, filters: [], columns: '*', orderKey: null, asc: true, limitN: null, single: false }
    const project = (row) => (q.columns === '*' ? { ...row } : Object.fromEntries(q.columns.split(',').map((k) => [k, row[k]])))
    const run = () => {
      if (tableMissing) return { data: null, error: { code: '42P01', message: `relation "${name}" does not exist` } }
      if (failWith) return { data: null, error: failWith }
      if (q.op === 'insert') {
        const at = stamp()
        const row = { id: nextId[name]++, archived_at: null, created_at: at, updated_at: at, ...q.patch }
        tables[name].push(row)
        return { data: q.single ? project(row) : [project(row)], error: null }
      }
      let rows = tables[name].filter((r) => q.filters.every((f) => f(r)))
      if (q.op === 'update') {
        rows.forEach((r) => Object.assign(r, q.patch, { updated_at: stamp() }))
        return { data: q.single ? (rows[0] ? project(rows[0]) : null) : rows.map(project), error: null }
      }
      if (q.orderKey) rows = [...rows].sort((a, b) => (a[q.orderKey] < b[q.orderKey] ? -1 : a[q.orderKey] > b[q.orderKey] ? 1 : 0) * (q.asc ? 1 : -1))
      if (q.limitN) rows = rows.slice(0, q.limitN)
      return { data: q.single ? (rows[0] ? project(rows[0]) : null) : rows.map(project), error: null }
    }
    const api = {
      select: (columns = '*') => { q.columns = columns; return api },
      insert: (row) => { q.op = 'insert'; q.patch = row; return api },
      update: (patch) => { q.op = 'update'; q.patch = patch; return api },
      eq: (k, v) => { q.filters.push((r) => r[k] === v); return api },
      is: (k, v) => { q.filters.push((r) => (r[k] ?? null) === v); return api },
      not: (k, op, v) => {
        if (op !== 'is') throw new Error(`fakeDb: not(..., '${op}') ไม่รองรับ`)
        q.filters.push((r) => (r[k] ?? null) !== v)
        return api
      },
      order: (k, o) => { q.orderKey = k; q.asc = o?.ascending !== false; return api },
      limit: (n) => { q.limitN = n; return api },
      maybeSingle: () => { q.single = true; return Promise.resolve(run()) },
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    }
    return api
  }
  return { from, tables, setMissing: (value) => { tableMissing = Boolean(value) } }
}
