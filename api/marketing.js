import imageHandler from '../server/marketing-image.js'
import videoHandler from '../server/marketing-video.js'
import referencesHandler from '../server/marketing-references.js'
import radarHandler from '../server/marketing-radar.js'
import knowledgeSaveHandler from '../server/marketing-knowledge-save.js'
import facebookHandler from '../server/marketing-facebook.js'
import ideasHandler from '../server/marketing-ideas.js'
import noticesHandler from '../server/notices.js'
import diaryHandler from '../server/diary.js'
import paymentAdditionsHandler from '../server/paymentAdditions.js'
import imageJobsHandler from '../server/marketing-image-jobs.js'
import contentJobsHandler from '../server/marketing-content-jobs.js'
import leadFilesHandler from '../server/leadFiles.js'
import marketSurveyHandler from '../server/market-survey-jobs.js'
import brokersHandler from '../server/brokers.js'
import proofHandler from '../server/marketing-proof.js'
import mediaHandler from '../server/marketing-media.js'
import clipHandler from '../server/marketing-clip.js'
import landDocsHandler from '../server/land-docs.js'
import valuationPolicyHandler from '../server/valuation-policy.js'
import contractFilesHandler from '../server/contract-files.js'
import financeHandler from '../server/finance.js'
import financeShareHandler from '../server/finance-share.js'

const handlers = {
  notices: noticesHandler,
  // ไดอารี่งานอยู่ในฟังก์ชันนี้ด้วยเหตุผลเดียวกับ notices: จำกัดจำนวน serverless function บน Vercel
  diary: diaryHandler,
  // ชำระเพิ่ม/ยกเว้นส่วนที่ขาดของงวดดอกเบี้ย (ตาราง payment_additions) — อยู่ที่นี่ด้วยเหตุผลเดียวกัน
  'payment-additions': paymentAdditionsHandler,
  image: imageHandler,
  // คิวสร้างภาพผ่าน ChatGPT บนคอมสำนักงาน (scripts/image-worker.mjs) — ตาราง marketing_image_jobs
  'image-jobs': imageJobsHandler,
  // คิว "คิดคอนเทนต์ใหม่ด้วย AI" บนคอมสำนักงาน (ตัวรับงานเดียวกับภาพ) — ตาราง marketing_content_jobs
  'content-jobs': contentJobsHandler,
  video: videoHandler,
  references: referencesHandler,
  radar: radarHandler,
  'knowledge-save': knowledgeSaveHandler,
  facebook: facebookHandler,
  // คิวไอเดียจากระบบรีเสิร์ช (research/ + scripts/research-ideas.mjs) — ตาราง marketing_ideas
  ideas: ideasHandler,
  // รูปแนบของ lead จากหน้า /assess (bucket ปิด lead-files) — เปิดดูได้เฉพาะผู้ล็อกอิน
  'lead-files': leadFilesHandler,
  // คิวสำรวจราคาตลาดจากประกาศขาย (หน้าประเมิน ขั้นที่ 2 · ตัวรับงานเดียวกับภาพ) — ตาราง market_survey_jobs
  'market-survey': marketSurveyHandler,
  // ทะเบียนนายหน้า (ตาราง brokers) — ระบุตัวตนด้วยเบอร์โทร ดูได้เฉพาะผู้ล็อกอิน
  brokers: brokersHandler,
  // Content Brief + Proof Card + บันทึกการอนุมัติของ /marketing (ธง MARKETING_PROOF_CARDS · ตารางจาก supabase_marketing_proof.sql)
  proof: proofHandler,
  // รูปของ /marketing เก็บเป็นไฟล์แยกใน bucket ปิด marketing-media (ย้ายออกจากก้อนเวิร์กสเปซ 23 พ.ย. 2569)
  media: mediaHandler,
  // คลิปวิดีโอของคอนเทนต์: ที่เก็บไฟล์ (bucket ปิด marketing-clips) + ส่งขึ้นเพจเป็น Reel (24 พ.ย. 2569)
  clip: clipHandler,
  // แฟ้มเอกสารนิติกรรมที่ดิน + ทะเบียนบุคคลที่ใช้ซ้ำ (ตารางจาก supabase_land_docs.sql · 2 ธ.ค. 2569) — ข้อมูลส่วนบุคคล ดูได้เฉพาะผู้ล็อกอิน
  'land-docs': landDocsHandler,
  // ตัวเลขนโยบายของหน้าประเมินแบบมีรุ่น (ตาราง valuation_policy_versions จาก supabase_valuation_policy.sql · 7 ธ.ค. 2569) — เพิ่มอย่างเดียว ดูได้เฉพาะผู้ล็อกอิน
  'valuation-policy': valuationPolicyHandler,
  // เอกสารของสัญญา: สารบัญในตาราง customer_documents (supabase_customer_documents.sql) + ไฟล์ใน bucket ปิด contract-files (10 ธ.ค. 2569) — ข้อมูลส่วนบุคคล ดูได้เฉพาะผู้ล็อกอิน
  'contract-files': contractFilesHandler,
  // สรุปรายได้สุทธิ (หน้า /finance): อ่านสำเนาข้อมูล FlowAccount จาก bucket ปิด finance-snapshots ที่ Claude ซิงก์ไว้ (12 ธ.ค. 2569) — อ่านอย่างเดียว ดูได้เฉพาะผู้ล็อกอิน
  finance: financeHandler,
  // ลิงก์ชั่วคราวให้ผู้จัดการดูหน้าสรุปรายได้สุทธิโดยไม่ล็อกอิน (โฟลเดอร์ shares/ ใน bucket finance-snapshots · 14 ธ.ค. 2569) — สร้าง/ยกเลิก/รายการต้องล็อกอิน · เปิดด้วย PIN เป็นสาธารณะ
  'finance-share': financeShareHandler,
}

function inferFeature(req) {
  const url = new URL(req.url || '/', 'http://assetx.local')
  const feature = url.searchParams.get('feature')
  if (feature) return feature

  const path = url.pathname.replace(/\/+$/, '')
  if (path.endsWith('/notices')) return 'notices'
  if (path.endsWith('/diary')) return 'diary'
  if (path.endsWith('/payment-additions')) return 'payment-additions'
  if (path.endsWith('/marketing-image')) return 'image'
  if (path.endsWith('/marketing-image-jobs')) return 'image-jobs'
  if (path.endsWith('/marketing-content-jobs')) return 'content-jobs'
  if (path.endsWith('/marketing-video')) return 'video'
  if (path.endsWith('/marketing-references')) return 'references'
  if (path.endsWith('/marketing-radar')) return 'radar'
  if (path.endsWith('/marketing-knowledge-save')) return 'knowledge-save'
  if (path.endsWith('/marketing-facebook')) return 'facebook'
  if (path.endsWith('/marketing-ideas')) return 'ideas'
  if (path.endsWith('/lead-files')) return 'lead-files'
  if (path.endsWith('/market-survey')) return 'market-survey'
  if (path.endsWith('/brokers')) return 'brokers'
  if (path.endsWith('/marketing-proof')) return 'proof'
  if (path.endsWith('/marketing-media')) return 'media'
  if (path.endsWith('/marketing-clip')) return 'clip'
  if (path.endsWith('/land-docs')) return 'land-docs'
  if (path.endsWith('/valuation-policy')) return 'valuation-policy'
  if (path.endsWith('/contract-files')) return 'contract-files'
  if (path.endsWith('/finance-share')) return 'finance-share'
  return ''
}

export default async function handler(req, res) {
  const feature = inferFeature(req)
  // เฉพาะชื่อที่ประกาศไว้จริง (?feature=constructor / toString จะไปเจอเมธอดของ Object แล้วค้างไม่ตอบ)
  const routeHandler = Object.hasOwn(handlers, feature || '') ? handlers[feature] : null
  if (!routeHandler) {
    return res.status(404).json({ error: 'Unknown marketing endpoint' })
  }
  return routeHandler(req, res)
}
