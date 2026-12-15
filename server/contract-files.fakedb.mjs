// ฐานข้อมูลและที่เก็บไฟล์จำลองในหน่วยความจำสำหรับ server/contract-files.js — ใช้ในเทสต์ (server/contract-files.test.mjs) และตรวจหน้าจอ
// รองรับเฉพาะรูปแบบคำสั่งที่ตัวจัดการใช้ · missing = จำลองตารางยังไม่ถูกสร้าง · customers = รหัสลูกค้าที่มีจริง (สมมติทั้งหมด)
// purgeColumn = ตารางมีคอลัมน์ purged_at แล้ว (รัน supabase_customer_documents_purge.sql) · false = แถวไม่มีคีย์นี้ และ update ที่ส่งคีย์นี้ถูกปฏิเสธเหมือน PostgREST
export function fakeDb({ missing = false, purgeColumn = true, customers = ['CID1000000000001', 'CID1000000000002'], clock = null } = {}) {
  const tables = { customers: customers.map((id) => ({ id })), customer_documents: [] }
  let nextId = 1
  let tick = 0
  let tableMissing = missing
  let hasPurgeColumn = purgeColumn
  let removeError = ''
  const stamp = () => (clock ? clock() : new Date(Date.UTC(2026, 11, 10, 3, 0, tick++))).toISOString()
  // คอลัมน์ purged_at: มี = ทุกแถวมีคีย์ (null เมื่อยังไม่ลบ เหมือน ALTER TABLE ADD COLUMN) · ไม่มี = ตัดคีย์ทิ้ง
  const shape = (row) => {
    if (hasPurgeColumn) return { purged_at: null, ...row }
    const { purged_at, ...rest } = row
    return rest
  }
  const from = (name) => {
    const q = { op: 'select', patch: null, filters: [], columns: '*', orderKey: null, asc: true, limitN: null, single: false }
    const project = (row) => { const r = shape(row); return q.columns === '*' ? { ...r } : Object.fromEntries(q.columns.split(',').map((k) => [k, r[k]])) }
    const run = () => {
      if (name === 'customer_documents' && tableMissing) return { data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${name}' in the schema cache` } }
      if (!tables[name]) return { data: null, error: { code: '42P01', message: `relation "${name}" does not exist` } }
      if (name === 'customer_documents' && !hasPurgeColumn && q.patch && 'purged_at' in q.patch) return { data: null, error: { code: 'PGRST204', message: `Could not find the 'purged_at' column of '${name}' in the schema cache` } }
      if (q.op === 'insert') {
        if (tables[name].some((r) => r.storage_path === q.patch.storage_path)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } }
        const at = stamp()
        const row = { id: nextId++, hidden_at: null, hidden_note: '', note: '', doc_date: null, version: 1, created_at: at, updated_at: at, ...q.patch }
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

  // ที่เก็บไฟล์จำลอง: path → ขนาด (ไบต์)
  const files = new Map()
  const calls = []
  const storage = {
    createBucket: async (bucket, options) => { calls.push(['createBucket', bucket, options]); return { data: { name: bucket }, error: null } },
    from: (bucket) => ({
      list: async (folder, options = {}) => {
        calls.push(['list', bucket, folder, options.search])
        const data = [...files.entries()].filter(([p]) => p.startsWith(`${folder}/`) && (!options.search || p.endsWith(`/${options.search}`))).map(([p, size]) => ({ name: p.slice(folder.length + 1), id: `obj-${p}`, metadata: { size } }))
        return { data, error: null }
      },
      createSignedUrl: async (path, seconds) => { calls.push(['sign', bucket, path, seconds]); return files.has(path) ? { data: { signedUrl: `https://files.test/${bucket}/${path}?sig=1` }, error: null } : { data: null, error: { message: 'Object not found' } } },
      createSignedUploadUrl: async (path) => { calls.push(['upload-url', bucket, path]); return { data: { token: `tok-${path}`, path }, error: null } },
      // ลบไฟล์ถาวร: เหมือน Supabase ไฟล์ที่ไม่มีอยู่ไม่ถือเป็น error · removeError = จำลองที่เก็บล่ม
      remove: async (paths) => {
        calls.push(['remove', bucket, paths])
        if (removeError) return { data: null, error: { message: removeError } }
        const data = []
        for (const p of paths) if (files.delete(p)) data.push({ name: p })
        return { data, error: null }
      },
    }),
  }
  return {
    from, storage, tables, files, calls,
    putFile: (path, size) => files.set(path, size),
    setMissing: (value) => { tableMissing = Boolean(value) },
    setPurgeColumn: (value) => { hasPurgeColumn = Boolean(value) },
    setRemoveError: (message) => { removeError = String(message || '') },
  }
}
