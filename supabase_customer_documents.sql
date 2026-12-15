-- ============================================================
-- AssetX — เอกสารของสัญญา (เจ้าของขอ 10 ธ.ค. 2569: "ตอนนี้ระบบเราไม่มีที่เก็บเอกสาร")
--
-- ทำไม: เอกสารสแกนของแต่ละสัญญา (สัญญาฉบับสำนักงานที่ดิน · สัญญาฉบับบริษัท · สำเนาโฉนด · ใบเสร็จค่าธรรมเนียม ฯลฯ)
--   เดิมอยู่บน Google Drive และเครื่องเจ้าของ ระบบไม่มีที่เก็บ จึงส่งรายละเอียดให้นายทุนได้แค่ข้อความ
--   - ไฟล์จริงอยู่ใน bucket ปิด `contract-files` (โค้ดสร้างเองครั้งแรก) ที่ตำแหน่ง customers/<รหัสลูกค้า>/<หมวด>/<เวลา>-<สุ่ม>.<นามสกุล>
--   - ตารางนี้เป็นสารบัญของไฟล์: หนึ่งแถว = หนึ่งไฟล์ ผูกกับ customers.id (รหัสลูกค้าของสัญญา)
--   - ไม่มี DELETE แถวโดยตั้งใจ: เลิกใช้ = hidden_at (ซ่อนจากรายการ เรียกคืนได้ · เหตุผลต่อท้ายใน hidden_note ไม่ล้างของเดิม)
--   - ลบไฟล์ถาวรได้ (เจ้าของสั่ง 15 ธ.ค. 2569: เอกสารส่วนบุคคลที่อัปโหลดเกินไม่ควรค้างในระบบ): ไฟล์ถูกลบจาก bucket
--     แต่แถวยังอยู่ จดเวลาใน purged_at (คอลัมน์จาก supabase_customer_documents_purge.sql ต้องรันต่อจากไฟล์นี้)
--   - version เพิ่มทุกครั้งที่แก้แถว: สองหน้าต่างแก้รายการเดียวกัน หน้าต่างที่บันทึกทีหลังถูกปฏิเสธ (409) ไม่เขียนทับกันเงียบ ๆ
--
-- เอกสารมีข้อมูลส่วนบุคคล (ชื่อ เลขบัตร ที่อยู่ ลายมือชื่อ): เบราว์เซอร์ไม่แตะตารางและ bucket ตรง —
--   ผ่าน /api/contract-files ที่ตรวจ session ของแอป (service role) เท่านั้น · เปิดไฟล์ด้วยลิงก์ชั่วคราว ไม่มีลิงก์ถาวร
-- รันไฟล์นี้ครั้งเดียวใน Supabase Dashboard → SQL Editor ด้วยบทบาท postgres (รันซ้ำได้ ไม่ทับข้อมูล)
-- ============================================================

CREATE TABLE IF NOT EXISTS public.customer_documents (
  id            BIGSERIAL PRIMARY KEY,
  customer_id   TEXT NOT NULL REFERENCES public.customers(id),   -- ไม่ CASCADE: มีเอกสารค้างอยู่ = ลบลูกค้าไม่ได้ (กติกาเดิม ห้ามลบข้อมูลลูกค้า)
  category      TEXT NOT NULL CHECK (category IN (
                  'contract-registered',   -- สัญญาฉบับสำนักงานที่ดิน (ขายฝาก/จำนอง ที่จดทะเบียนแล้ว)
                  'contract-company',      -- สัญญา/ข้อตกลงฉบับบริษัท
                  'deed',                  -- โฉนด/เอกสารสิทธิ์ (สำเนา)
                  'fee-receipt',           -- ใบเสร็จค่าธรรมเนียม สำนักงานที่ดิน
                  'td21',                  -- คำขอจดทะเบียน (ท.ด.21) และคำขออื่น
                  'identity',              -- บัตรประชาชน / ทะเบียนบ้าน
                  'power-of-attorney',     -- หนังสือมอบอำนาจ
                  'notice',                -- หนังสือแจ้งกำหนดไถ่ (ม.17) และหลักฐานการส่ง
                  'transfer',              -- หลักฐานการโอนเงิน (เงินต้น / สินไถ่)
                  'redemption',            -- ไถ่ถอน / ปิดสัญญา / ปลดจำนอง
                  'other')),
  title         TEXT NOT NULL,                                     -- ชื่อที่แสดง (ตั้งต้นจากชื่อไฟล์)
  file_name     TEXT NOT NULL,                                     -- ชื่อไฟล์ต้นทาง
  storage_path  TEXT NOT NULL UNIQUE,                              -- ตำแหน่งใน bucket contract-files
  mime_type     TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes    BIGINT NOT NULL CHECK (size_bytes > 0),
  doc_date      DATE,                                              -- วันที่ของเอกสาร (เช่น วันจดทะเบียน) ไม่ใช่วันอัปโหลด
  note          TEXT NOT NULL DEFAULT '',
  version       INTEGER NOT NULL DEFAULT 1,
  hidden_at     TIMESTAMPTZ,
  hidden_note   TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_documents_customer_idx ON public.customer_documents (customer_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.trg_customer_documents_updated_at() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS customer_documents_updated_at ON public.customer_documents;
CREATE TRIGGER customer_documents_updated_at BEFORE UPDATE ON public.customer_documents
  FOR EACH ROW EXECUTE FUNCTION public.trg_customer_documents_updated_at();

-- ล็อกไม่ให้ anon/authenticated (คีย์ที่ฝังในเบราว์เซอร์) อ่านหรือเขียน — ให้เฉพาะ service_role
ALTER TABLE public.customer_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.customer_documents TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.customer_documents_id_seq TO service_role;
-- ไม่ให้ลบแม้แต่ service role: ตารางใหม่ใน Supabase ให้สิทธิ์ลบแก่ service_role มาเองตั้งแต่สร้าง การไม่ GRANT DELETE จึงไม่พอ ต้องถอนออก
REVOKE DELETE, TRUNCATE ON public.customer_documents FROM service_role;

NOTIFY pgrst, 'reload schema';

-- ตรวจผลในช่องผลลัพธ์ของ SQL Editor ทันที (ต้องเป็นคำสั่งสุดท้ายของไฟล์): run_as ต้องเป็น postgres · can_delete ต้องเป็น false
SELECT current_user AS run_as,
       has_table_privilege('service_role', 'public.customer_documents', 'DELETE') AS can_delete;
