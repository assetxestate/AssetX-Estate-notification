-- ============================================================
-- AssetX — เลิกลบรายการประเมินถาวร: ซ่อนแทน (ชุด 2 · 7 ธ.ค. 2569)
--
-- ทำไม: หน้าประวัติการประเมินเคยมีปุ่ม "ลบถาวร" ที่สั่ง DELETE แถวใน valuations จริง ขัดกติกาของโปรเจกต์
--   (ห้ามลบข้อมูลลูกค้าออกจากฐานข้อมูลโดยตรง — ใช้ soft delete แทน) ตอนนี้ปุ่มเปลี่ยนเป็น "ซ่อนรายการ":
--   เขียน deleted_at + เหตุผล แถวยังอยู่ หน้าเว็บทุกหน้าไม่แสดง และเรียกคืนได้จากหน้าประวัติ (แสดงรายการที่ซ่อนไว้ → เรียกคืน)
--   ยังไม่รันไฟล์นี้ = ปุ่มซ่อนจะบอกให้รันก่อน (โค้ดไม่ถอยไปลบจริง)
--
-- สิทธิ์: ถอนคำสั่ง DELETE และ TRUNCATE ของทุกคีย์ (anon · authenticated · service_role) จากตาราง valuations
--   โค้ดของระบบไม่ลบจากตารางนี้แล้ว (ตรวจ 7 ธ.ค. 2569: scripts/migrate.js · server/*.js อ่านอย่างเดียว)
--   ถ้าวันหนึ่งต้องลบจริง ทำได้จาก Supabase Dashboard ด้วยสิทธิ์เจ้าของฐานข้อมูล ไม่ใช่จากแอป
--
-- ข้อจำกัดที่ต้องรู้ (ไม่ใช่คำรับรองว่าข้อมูลหายไม่ได้): เบราว์เซอร์คุยกับ valuations ด้วยคีย์ anon และ RLS ของตารางยังเป็น allow_all
--   คีย์เบราว์เซอร์จึงยังแก้ไขทุกคอลัมน์ได้ (รวมตั้ง deleted_at หรือล้าง form_snapshot) จนกว่าจะทำ RLS hardening ของตารางเดิม (งานถัดไป)
--   ไฟล์นี้กันเฉพาะ "คำสั่งลบแถว" ซึ่งเป็นช่องทางที่โค้ดเดิมใช้ลบข้อมูลลูกค้า
-- รันไฟล์นี้ครั้งเดียวใน Supabase Dashboard → SQL Editor ด้วยบทบาท postgres (รันซ้ำได้ ไม่ทับข้อมูล)
-- ============================================================

ALTER TABLE public.valuations ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;        -- เวลาที่ซ่อน · NULL = รายการปกติ
ALTER TABLE public.valuations ADD COLUMN IF NOT EXISTS deleted_note TEXT NOT NULL DEFAULT '';  -- เหตุผลที่ซ่อน (ไม่บังคับ · ห้ามข้อมูลส่วนบุคคล)
CREATE INDEX IF NOT EXISTS valuations_deleted_at_idx ON public.valuations (deleted_at) WHERE deleted_at IS NOT NULL;

REVOKE DELETE, TRUNCATE ON public.valuations FROM PUBLIC, anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ตรวจผลทันที (อ่านอย่างเดียว): run_as ต้องเป็น postgres · ทุกคอลัมน์ที่เหลือต้องเป็น false
--   REVOKE ที่รันด้วยบทบาทซึ่งไม่ใช่เจ้าของตารางจะแค่เตือนแล้วไม่ถอนอะไรเลย — ถ้าค่าใดเป็น true ให้ตั้งบทบาทของ SQL Editor เป็น postgres แล้วรันทั้งไฟล์ใหม่
--   หลังรัน ตรวจจากภายนอกได้อีกชั้น: ส่ง DELETE ด้วยตัวกรองที่ไม่ตรงแถวใด (เช่น id=eq.0) ผ่าน REST ต้องได้ 42501
SELECT current_user AS run_as,
       has_table_privilege('anon', 'public.valuations', 'DELETE') AS anon_delete,
       has_table_privilege('authenticated', 'public.valuations', 'DELETE') AS authenticated_delete,
       has_table_privilege('service_role', 'public.valuations', 'DELETE') AS service_role_delete,
       has_table_privilege('service_role', 'public.valuations', 'TRUNCATE') AS service_role_truncate;
