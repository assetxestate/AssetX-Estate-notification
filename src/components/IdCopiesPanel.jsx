// สำเนาบัตรและทะเบียนบ้านแนบ ท.ด.21 ในกล่อง "ตรวจและพิมพ์" ของหน้า /land-docs
// เลือกไฟล์สแกนของแต่ละคน → ถอดข้อความรับรองของงานเก่า → ใส่ข้อความของแฟ้มนี้ → เปิดพิมพ์หรือบันทึกเป็น PDF (ตรรกะทั้งหมดใน src/lib/idCopies.js)
// ไฟล์อยู่ในหน่วยความจำของหน้านี้เท่านั้น ปิดหรือโหลดหน้าใหม่แล้วหายไป
import React, { useState } from 'react'
import { COPY_PEOPLE, buildCopies, certifyText, copyFileName, copyPerson, readCopyFile } from '../lib/idCopies.js'
import { idDigits } from '../lib/thaiDocText.js'

const messageOf = (error) => (error?.name === 'PdfError' ? error.message : 'ทำไฟล์ไม่สำเร็จ ลองอีกครั้ง หรือเปิดไฟล์ใน Acrobat แล้วบันทึกเป็นไฟล์ใหม่ก่อน')

// ข้อความเก่าที่ติดอยู่ในภาพสแกน (พิมพ์แล้วสแกนกลับมา) ระบบมองไม่เห็น จึงบอกให้ผู้ใช้ดูเอง
const markedText = ({ marked, pages }) => (marked
  ? `ถอดข้อความรับรองเดิมออก ${marked === pages ? '' : `${marked} จาก `}${pages} หน้า`
  : 'ไม่พบข้อความรับรองเดิม (ถ้ายังเห็นของเก่าซ้อนอยู่ ให้ใช้ไฟล์สแกนที่ยังไม่มีข้อความ)')

function saveFile(bytes, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

export default function IdCopiesPanel({ c, reason }) {
  // จำว่าไฟล์เป็นของเลขบัตรไหน: เปลี่ยนคนหรือเปิดแฟ้มอื่นแล้วไฟล์ของคนเดิมต้องไม่ถูกใส่ชื่อของอีกคน
  const [files, setFiles] = useState({})
  const [busy, setBusy] = useState(false)
  const [notes, setNotes] = useState([])
  const keys = Object.keys(COPY_PEOPLE)
  const ownerOf = (key) => idDigits(copyPerson(c, key).idNo)
  const filesOf = (key) => (files[key]?.owner === ownerOf(key) ? files[key].list : [])
  const picked = Object.fromEntries(keys.map((key) => [key, filesOf(key)]))
  const missing = keys.filter((key) => !picked[key].length)
  const text = certifyText(c, 'grantor')

  const add = async (key, chosen) => {
    if (!chosen.length) return
    const owner = ownerOf(key)
    setBusy(true)
    const list = []
    const problems = []
    for (const file of chosen) {
      try {
        list.push(await readCopyFile(file))
      } catch (error) {
        problems.push({ kind: 'error', text: `${file.name}: ${messageOf(error)}` })
      }
    }
    setFiles((current) => ({ ...current, [key]: { owner, list: [...(current[key]?.owner === owner ? current[key].list : []), ...list] } }))
    setNotes(problems)
    setBusy(false)
  }
  const remove = (key, index) => setFiles((current) => ({ ...current, [key]: { ...current[key], list: current[key].list.filter((_, i) => i !== index) } }))

  // tab ต้องเปิดตั้งแต่ตอนกด (เบราว์เซอร์บล็อกหน้าต่างที่เปิดหลัง await) แล้วค่อยใส่ไฟล์ที่ทำเสร็จ
  const make = async (wanted, tab) => {
    setBusy(true)
    try {
      const { bytes, angsana } = await buildCopies(c, picked, wanted)
      // ไม่คืนหน่วยความจำของลิงก์นี้: ตัวอ่าน PDF ของเบราว์เซอร์ยังใช้ตอนกดพิมพ์หรือบันทึก
      if (tab) tab.location.replace(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })))
      else saveFile(bytes, wanted.length === 1 ? copyFileName(wanted[0]) : 'สำเนาบัตรและทะเบียนบ้าน แนบ ทด21.pdf')
      setNotes(angsana ? [] : [{ kind: 'warning', text: 'เครื่องนี้ไม่มีฟอนต์ AngsanaUPC ข้อความรับรองจึงใช้ฟอนต์ Sarabun แทน' }])
    } catch (error) {
      tab?.close()
      setNotes([{ kind: 'error', text: messageOf(error) }])
    }
    setBusy(false)
  }

  return (
    <div className="ld-sub ld-copies">
      <h3>สำเนาบัตรและทะเบียนบ้าน แนบ ท.ด.21</h3>
      {reason ? <p className="ld-hint">{reason} — ทำสำเนาได้เมื่อแก้ครบ</p> : (
        <>
          <p className="ld-hint">เลือกไฟล์สแกนของแต่ละคน ใช้ไฟล์ของงานก่อนได้เลย ระบบถอดข้อความรับรองเดิมออกแล้วใส่ของแฟ้มนี้ให้ทุกหน้า · ไฟล์ไม่ถูกส่งขึ้นระบบและไม่ถูกเก็บไว้</p>
          <blockquote className="ld-copies-text">
            {text.purpose} {text.deeds.join(' , ')}<br />{text.office}<br />รับรองสำเนาถูกต้อง · ลงชื่อ (เว้นไว้ให้เซ็นเอง) · {text.date}
          </blockquote>
          <div className="ld-docs">
            {keys.map((key) => (
              <div key={key} className="ld-copy">
                <div className="ld-copy-head">
                  <b>{COPY_PEOPLE[key]} {certifyText(c, key).name}</b>
                  <label className={`ld-btn small${busy ? ' off' : ''}`}>
                    {picked[key].length ? 'เพิ่มไฟล์' : 'เลือกไฟล์'}
                    <input
                      type="file" multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" disabled={busy}
                      aria-label={`เลือกไฟล์สำเนาของ${COPY_PEOPLE[key]}`}
                      onChange={(event) => { const chosen = [...event.target.files]; event.target.value = ''; add(key, chosen) }}
                    />
                  </label>
                  {picked[key].length ? <button type="button" className="ld-btn small" disabled={busy} onClick={() => make([key], null)}>บันทึกเป็น PDF</button> : null}
                </div>
                {picked[key].map((file, i) => (
                  <small key={`${file.name}-${i}`}>
                    {file.name} · {file.pages} หน้า · {markedText(file)}{' '}
                    <button type="button" className="ld-link" disabled={busy} aria-label={`เอาไฟล์ ${file.name} ออก`} onClick={() => remove(key, i)}>เอาออก</button>
                  </small>
                ))}
              </div>
            ))}
          </div>
          {notes.length ? <ul className="ld-msgs" role="status">{notes.map((note) => <li key={note.text} className={note.kind}>{note.text}</li>)}</ul> : null}
          <div className="ld-print-actions">
            <button type="button" className="ld-btn primary" disabled={busy || missing.length === keys.length} onClick={() => make(keys.filter((key) => picked[key].length), window.open('', '_blank'))}>
              {busy ? 'กำลังทำ…' : 'เปิดสำเนาเพื่อพิมพ์'}
            </button>
            <span className="ld-hint">
              {missing.length === 1 ? `ยังไม่ได้เลือกไฟล์ของ${COPY_PEOPLE[missing[0]]} · ` : ''}เปิดเป็น PDF ในแท็บใหม่ พิมพ์ A4 ขนาดจริง แล้วให้เจ้าของบัตรเซ็นเหนือเส้นจุดทุกหน้า
            </span>
          </div>
        </>
      )}
    </div>
  )
}
