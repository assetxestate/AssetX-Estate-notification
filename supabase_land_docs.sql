-- ============================================================
-- AssetX — แฟ้มเอกสารนิติกรรมที่ดิน (เจ้าของขอ 2 ธ.ค. 2569)
--
-- ทำไม: เดิมเจ้าของเตรียมเอกสารไปสำนักงานที่ดินเองทั้งหมด กินเวลาและข้อมูลผิดบ่อย
--   หน้า /land-docs ให้กรอกข้อมูลดีลครั้งเดียว แล้วออกสัญญา ท.ด.21 ใบสรุปยอด รายการเอกสาร จากชุดข้อมูลเดียวกัน
--   - land_doc_cases  = แฟ้มดีลละหนึ่งแถว ข้อมูลทั้งชุดอยู่ใน data (รูปแบบตาม src/lib/landDocs.js · เซิร์ฟเวอร์ทำความสะอาดก่อนบันทึก)
--   - land_doc_people = ทะเบียนคนที่ใช้ซ้ำ (ผู้ซื้อฝาก/นายทุน · ผู้รับมอบอำนาจ · พยาน) ไม่ต้องพิมพ์เลขบัตรและเลขบัญชีใหม่ทุกดีล
--     แฟ้มเก็บสำเนาข้อมูลบุคคลของตัวเอง: แก้ทะเบียนทีหลัง แฟ้มเก่าไม่เปลี่ยน (ตรงกับเอกสารที่พิมพ์ไปแล้ว)
--   - version เพิ่มทุกครั้งที่บันทึก: สองหน้าต่างแก้แฟ้มเดียวกัน หน้าต่างที่บันทึกทีหลังถูกปฏิเสธ ไม่เขียนทับกันเงียบ ๆ
--   - แฟ้ม status = registered (จดทะเบียนแล้ว) แก้ข้อมูลไม่ได้จนกว่าจะเปลี่ยนสถานะกลับเป็น draft
--
-- ข้อมูลส่วนบุคคล (เลขบัตร ที่อยู่ เบอร์ เลขบัญชี): เบราว์เซอร์ไม่แตะตารางตรง — ผ่าน /api/land-docs ที่ตรวจ session ของแอป (service role) เท่านั้น
-- ไม่มี DELETE โดยตั้งใจ: เลิกใช้ = archived_at (ซ่อนจากรายการ เรียกคืนได้)
-- รันไฟล์นี้ครั้งเดียวใน Supabase Dashboard → SQL Editor (รันซ้ำได้ ไม่ทับข้อมูล)
-- ============================================================

CREATE TABLE IF NOT EXISTS public.land_doc_cases (
  id            BIGSERIAL PRIMARY KEY,
  kind          TEXT NOT NULL DEFAULT 'khaifak' CHECK (kind IN ('khaifak', 'mortgage')),  -- mortgage = ชุดจำนองที่จะทำภายหลัง
  label         TEXT NOT NULL DEFAULT '',          -- ป้ายในรายการ: ประเภท · ผู้ขายฝาก · อำเภอ จังหวัด · วันทำสัญญา
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'registered', 'cancelled')),
  sign_date     DATE,                              -- วันทำสัญญา (สำเนาจาก data ไว้แสดงในรายการ)
  valuation_id  BIGINT,                            -- รายการในหน้าประเมินที่เป็นที่มาของดีล (ถ้ามี)
  data          JSONB NOT NULL DEFAULT '{}'::jsonb,
  version       INTEGER NOT NULL DEFAULT 1,
  archived_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS land_doc_cases_updated_idx ON public.land_doc_cases (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.land_doc_people (
  id            BIGSERIAL PRIMARY KEY,
  role          TEXT NOT NULL CHECK (role IN ('investor', 'attorney', 'witness')),
  label         TEXT NOT NULL DEFAULT '',          -- ชื่อเต็มไว้แสดงในตัวเลือก
  data          JSONB NOT NULL DEFAULT '{}'::jsonb,
  version       INTEGER NOT NULL DEFAULT 1,
  archived_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.trg_land_docs_updated_at() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS land_doc_cases_updated_at ON public.land_doc_cases;
CREATE TRIGGER land_doc_cases_updated_at BEFORE UPDATE ON public.land_doc_cases
  FOR EACH ROW EXECUTE FUNCTION public.trg_land_docs_updated_at();
DROP TRIGGER IF EXISTS land_doc_people_updated_at ON public.land_doc_people;
CREATE TRIGGER land_doc_people_updated_at BEFORE UPDATE ON public.land_doc_people
  FOR EACH ROW EXECUTE FUNCTION public.trg_land_docs_updated_at();

-- ล็อกไม่ให้ anon/authenticated (คีย์ที่ฝังในเบราว์เซอร์) อ่านหรือเขียน — ให้เฉพาะ service_role
ALTER TABLE public.land_doc_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.land_doc_people ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.land_doc_cases FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.land_doc_people FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.land_doc_cases TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.land_doc_people TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.land_doc_cases_id_seq TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.land_doc_people_id_seq TO service_role;
-- ไม่ให้ลบแม้แต่ service role (ดูหัวไฟล์): ตารางใหม่ใน Supabase ให้สิทธิ์ลบแก่ service_role มาเองตั้งแต่สร้าง
-- การไม่ GRANT DELETE จึงไม่พอ ต้องถอนออก (ตรวจจริง 3 ธ.ค. 2569: ก่อนมีสองบรรทัดนี้ คำสั่งลบผ่าน service role ไม่ถูกปฏิเสธ)
REVOKE DELETE, TRUNCATE ON public.land_doc_cases FROM service_role;
REVOKE DELETE, TRUNCATE ON public.land_doc_people FROM service_role;

NOTIFY pgrst, 'reload schema';

-- ตรวจผลในช่องผลลัพธ์ของ SQL Editor ทันที (ต้องเป็นคำสั่งสุดท้ายของไฟล์ เพราะ SQL Editor แสดงผลของคำสั่งสุดท้าย):
--   run_as ต้องเป็น postgres · cases_can_delete และ people_can_delete ต้องเป็น false
--   (4 ธ.ค. 2569 หลังเจ้าของรันสองบรรทัด REVOKE ครั้งแรก ตรวจจากภายนอกแล้วสิทธิ์ลบยังอยู่ — บรรทัดนี้ให้เห็นผลทันทีโดยไม่ต้องรอตรวจ)
SELECT current_user AS run_as,
       has_table_privilege('service_role', 'public.land_doc_cases', 'DELETE') AS cases_can_delete,
       has_table_privilege('service_role', 'public.land_doc_people', 'DELETE') AS people_can_delete;
