// ปฏิทินแผนโพสต์ของ /marketing (โพสต์ → ปฏิทิน) — เจ้าของขอ 1 ธ.ค. 2569: ดูได้ทั้งเดือนว่าวันไหนโพสต์คอนเทนต์อะไร หัวข้ออะไร
// แสดงสามอย่างในตารางเดียว: หัวข้อในแผนที่ยังไม่ได้ทำ · ร่างที่รอตรวจ · โพสต์ที่ตั้งเวลาหรือโพสต์แล้ว (ตามวันจริง)
// กดรายการ = ดูภาพ (กดที่ภาพเพื่อขยาย) และแคปชั่นของชิ้นนั้นในปฏิทินเลย เพื่อไล่ตรวจทั้งเดือนได้โดยไม่ต้องสลับแท็บ
// อ่านอย่างเดียว: หน้านี้ไม่แก้เวิร์กสเปซและไม่ตั้งเวลาให้ — การอนุมัติและตั้งเวลายังทำที่แท็บ ร่าง และ โพสต์ → รายการ
// ร่างที่อยู่ในแผน เมื่ออนุมัติจะได้วันและเวลาตามแผนเอง (หน้าแม่) แล้วขึ้นที่นี่เป็น "พร้อมโพสต์" จนกว่าจะส่งขึ้น Facebook
// แผนรายวันมาจาก research/content_plan.json · ตรรกะล้วนอยู่ใน src/lib/contentCalendar.js
import React, { useMemo, useState } from 'react'
import { buildCalendar, thaiDayLabel, STATE_LABELS, STATE_ORDER, WEEKDAY_LABELS } from '../lib/contentCalendar.js'

// แคปชั่นยาวกว่านี้ = ย่อไว้ก่อน มีปุ่มให้กางอ่านทั้งหมด
const CAPTION_PREVIEW_CHARS = 260
const CAPTION_PREVIEW_LINES = 6
const NO_MEDIA = []

// media = ภาพของโพสต์ในเวิร์กสเปซ (มีรูปก็ต่อเมื่อโหลดเนื้อรูปมาแล้ว) · ตัวอย่างในหน้านี้ดูอย่างเดียว แก้ที่การ์ดของคอนเทนต์
function ItemDetail({ item, media = null, onOpenPost }) {
  const [zoomed, setZoomed] = useState(false)
  const [fullCaption, setFullCaption] = useState(false)
  if (!item) return <p className="cal-empty">กดที่รายการในปฏิทินเพื่อดูภาพ แคปชั่น กลุ่มลูกค้า และสถานะ</p>
  const isVideo = item.kind === 'video'
  const image = media && media.type !== 'video' && media.dataUrl ? media.dataUrl : ''
  const longCaption = item.caption.length > CAPTION_PREVIEW_CHARS || item.caption.split('\n').length > CAPTION_PREVIEW_LINES
  return (
    <div className={`cal-detail-body ${image ? 'has-thumb' : ''} ${image && zoomed ? 'zoomed' : ''}`}>
      {image && (
        <button type="button" className={`cal-thumb ${zoomed ? 'zoomed' : ''}`} onClick={() => setZoomed((value) => !value)}>
          <img src={image} alt={`ภาพของคอนเทนต์ #${item.contentNo} ${item.title}`} />
          <span>{zoomed ? 'กดที่ภาพเพื่อย่อ' : 'กดที่ภาพเพื่อขยาย'}</span>
        </button>
      )}
      <div className="cal-detail-text">
        <div className="cal-detail-meta">
          <span>{thaiDayLabel(item.key)}{item.time ? ` · ${item.time} น.` : ''}</span>
          <span className={`cal-kind k-${item.kind}`}>{item.kindLabel}</span>
          <span className={`cal-state-chip st-${item.state}`}>{item.stateLabel}</span>
        </div>
        <h2>{item.contentNo ? `#${item.contentNo} · ` : ''}{item.title}</h2>
        {item.caption
          ? (
            <div className="cal-caption-block">
              <span>แคปชั่น</span>
              <p className={`cal-caption ${fullCaption || !longCaption ? 'full' : ''}`}>{item.caption}</p>
              {longCaption && (
                <button type="button" className="mx-mini-button" aria-expanded={fullCaption} onClick={() => setFullCaption((value) => !value)}>
                  {fullCaption ? 'ย่อแคปชั่น' : 'อ่านแคปชั่นทั้งหมด'}
                </button>
              )}
            </div>
          )
          : item.hook && <p className="cal-hook"><span>ประโยคเปิด</span>{item.hook}</p>}
        {item.audience && <p className="cal-line"><span>พูดกับ</span>{item.audience}</p>}
        {item.contentNo && item.state !== 'posted' && (
          <p className="cal-line"><span>{isVideo ? 'คลิป' : 'ภาพ'}</span>{isVideo
            ? (item.hasClip ? 'แนบแล้ว (ดูคลิปได้ที่หน้าทำวิดีโอของคอนเทนต์นี้)' : 'ยังไม่แนบ')
            : (item.hasImage ? (image ? 'มีแล้ว' : 'มีแล้ว กำลังโหลดภาพ') : 'ยังไม่มี')}</p>
        )}
        {item.platformScheduled && <p className="cal-line"><span>การส่ง</span>ตั้งเวลาบน Facebook แล้ว ระบบของ Facebook จะโพสต์เอง</p>}
        {item.state === 'ready' && <p className="cal-line"><span>การส่ง</span>ยังไม่ได้ส่งขึ้นเพจ ไปที่แท็บ โพสต์ แล้วกด ตั้งเวลา Facebook ของชิ้นนี้</p>}
        {item.ideaId && <p className="cal-line"><span>ต้นเรื่อง</span>ไอเดีย {item.ideaId}</p>}
        {item.notes.length > 0 && <ul className="cal-notes">{item.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
        {item.postId !== null && item.contentNo
          ? <button type="button" className="mx-primary" onClick={() => onOpenPost?.(item.postId)}>เปิดคอนเทนต์ #{item.contentNo} เพื่อแก้หรืออนุมัติ</button>
          : <p className="cal-plan-only">{item.planned ? 'อยู่ในแผน ยังไม่ได้ทำเป็นโพสต์' : ''}</p>}
      </div>
    </div>
  )
}

export default function ContentCalendar({ posts = [], plan = null, mediaAssets = NO_MEDIA, onOpenPost, onQueue }) {
  const [monthOffset, setMonthOffset] = useState(0)
  const [picked, setPicked] = useState(null)
  const today = new Date()
  const base = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1)
  const cal = useMemo(
    () => buildCalendar({ plan, posts, mediaAssets, year: base.getFullYear(), month: base.getMonth(), today }),
    // วันนี้เปลี่ยนได้แค่วันละครั้ง — คิดใหม่เมื่อโพสต์ ภาพ แผน หรือเดือนที่เปิดดูเปลี่ยน
    [plan, posts, mediaAssets, base.getFullYear(), base.getMonth(), today.toDateString()], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const mediaOf = (item) => (item?.mediaId ? mediaAssets.find((asset) => asset && String(asset.id) === item.mediaId) || null : null)
  const allItems = cal.days.flatMap((day) => day.items)
  // ยังไม่ได้เลือก = เปิดชิ้นถัดไปของเดือนนี้ไว้ให้ (ถ้ามี)
  const selected = allItems.find((item) => item.id === picked) || (picked === null ? allItems.find((item) => item.id === cal.next?.id) : null) || null
  // จอกว้าง (ตาราง 7 คอลัมน์): รายละเอียดกางเต็มแถวใต้สัปดาห์ของรายการที่เลือก · จอแคบ (รายการเรียงลง): กางใต้รายการนั้นเอง (.cal-inline)
  const selectedDay = selected ? cal.days.find((day) => day.items.some((item) => item.id === selected.id)) : null
  const weekEndDay = selectedDay ? Math.min(cal.days.length, (Math.floor((cal.leading + selectedDay.day - 1) / 7) + 1) * 7 - cal.leading) : 0
  const monthLabel = new Intl.DateTimeFormat('th-TH', { month: 'long', year: 'numeric' }).format(base)
  const move = (step) => { setMonthOffset((value) => (step === 0 ? 0 : value + step)); setPicked(null) }
  const s = cal.summary

  return (
    <section className="mx-content">
      <div className="mx-page-head">
        <div>
          <div className="mx-kicker">โพสต์ · ปฏิทิน</div>
          <h1>{monthLabel}</h1>
          <p>{cal.hasPlan
            ? `แผนเดือนนี้ ${s.total} ชิ้น${cal.time ? ` · โพสต์เวลา ${cal.time} น.` : ''} · หน้านี้ดูอย่างเดียว การอนุมัติและตั้งเวลาทำที่แท็บ ร่าง และ โพสต์`
            : 'เดือนนี้ยังไม่มีแผนรายวัน แสดงเฉพาะโพสต์ที่ตั้งเวลาหรือโพสต์แล้ว'}</p>
        </div>
        <div className="mx-row-actions">
          <button type="button" className="mx-secondary" onClick={() => move(-1)}>เดือนก่อน</button>
          <button type="button" className="mx-secondary" onClick={() => move(0)}>เดือนนี้</button>
          <button type="button" className="mx-secondary" onClick={() => move(1)}>เดือนถัดไป</button>
        </div>
      </div>

      {cal.hasPlan && (
        <div className="cal-summary" role="group" aria-label="สรุปสถานะของแผนเดือนนี้">
          {STATE_ORDER.map((state) => (
            <span key={state} className={`cal-state-chip st-${state}`}><strong>{s[state]}</strong>{STATE_LABELS[state]}</span>
          ))}
          {s.unplanned > 0 && <span className="cal-state-chip st-extra"><strong>{s.unplanned}</strong>นอกแผน</span>}
        </div>
      )}
      {s.approved > 0 && (
        <div className="mx-calendar-unscheduled">อนุมัติแล้วแต่ยังไม่ตั้งเวลา {s.approved} ชิ้น <button type="button" className="mx-secondary" onClick={onQueue}>ไปตั้งเวลาในรายการ</button></div>
      )}
      {s.ready > 0 && (
        <div className="mx-calendar-unscheduled">พร้อมโพสต์ {s.ready} ชิ้น แต่ยังไม่ได้ส่งขึ้นเพจ · Facebook จะโพสต์ให้เมื่อกด ตั้งเวลา Facebook ของชิ้นนั้นแล้วเท่านั้น <button type="button" className="mx-secondary" onClick={onQueue}>ไปที่รายการโพสต์</button></div>
      )}
      {cal.offPlanDrafts > 0 && <div className="mx-calendar-unscheduled">มีร่างรอตรวจที่ไม่อยู่ในแผน {cal.offPlanDrafts} ชิ้น (ไม่มีวัน จึงไม่ขึ้นในปฏิทิน)</div>}
      {!cal.hasPlan && allItems.length === 0 && <div className="mx-calendar-unscheduled">ไม่มีโพสต์ที่ตั้งเวลาหรือโพสต์แล้วในเดือนนี้</div>}

      <div className="mx-calendar cal-grid">
        {WEEKDAY_LABELS.map((day) => <div className="mx-weekday" key={day}>{day}</div>)}
        {Array.from({ length: cal.leading }, (_, index) => <div className="mx-day-empty" key={`blank-${index}`} />)}
        {cal.days.map((day) => (
          <React.Fragment key={day.key}>
            <div
              className={`mx-day ${day.items.length ? 'has' : ''} ${day.isToday ? 'today' : ''}`}
              aria-current={day.isToday ? 'date' : undefined}
            >
              <strong><span className="cal-wd">{WEEKDAY_LABELS[day.weekday]} </span>{day.day}{day.isToday ? ' · วันนี้' : ''}</strong>
              {day.items.map((item) => {
                const open = selected?.id === item.id
                return (
                  <div className="cal-item-wrap" key={item.id}>
                    <button
                      type="button"
                      className={`cal-item st-${item.state} ${open ? 'open' : ''} ${item.notes.length ? 'warn' : ''}`}
                      aria-expanded={open}
                      onClick={() => setPicked(open ? '' : item.id)}
                    >
                      <span className="cal-item-top">
                        <span className={`cal-kind k-${item.kind}`}>{item.kindLabel}</span>
                        {item.contentNo ? <span className="cal-no">#{item.contentNo}</span> : null}
                        {item.time && item.time !== cal.time ? <span className="cal-time">{item.time}</span> : null}
                      </span>
                      <strong>{item.title}</strong>
                      <span className="cal-status">{item.stateLabel}{item.notes.length ? ` · ${item.notes[0]}` : ''}</span>
                    </button>
                    {open && <div className="cal-inline"><ItemDetail key={item.id} item={item} media={mediaOf(item)} onOpenPost={onOpenPost} /></div>}
                  </div>
                )
              })}
              {day.movedTo.map((moved) => (
                <div className="cal-moved" key={moved.id}>{moved.contentNo ? `#${moved.contentNo} ` : ''}ย้ายไป {thaiDayLabel(moved.to)}</div>
              ))}
            </div>
            {selected && day.day === weekEndDay && (
              <aside className="cal-detail cal-week-detail" aria-live="polite" aria-label="รายละเอียดของรายการที่เลือก">
                <ItemDetail key={selected.id} item={selected} media={mediaOf(selected)} onOpenPost={onOpenPost} />
              </aside>
            )}
          </React.Fragment>
        ))}
      </div>
    </section>
  )
}
