-- ============================================================
-- AssetX — เอกสารของสัญญา: ช่องบันทึกการลบไฟล์ถาวร (เจ้าของสั่ง 15 ธ.ค. 2569)
--
-- ทำไม: เอกสารบางไฟล์เป็นเอกสารส่วนบุคคลที่ละเอียดอ่อน (บัตรประชาชน ทะเบียนบ้าน สัญญาที่มีลายมือชื่อ)
--   เจ้าของต้องการลบไฟล์ที่อัปโหลดเกินออกจากที่เก็บจริง ไม่ใช่แค่ซ่อน เพื่อลดความเสียหายหากมีคนเจาะเข้าระบบ
--   - ปุ่ม "ลบไฟล์ถาวร" ในแผงเอกสารของสัญญา → /api/contract-files { action: "purge" } ลบไฟล์ออกจาก bucket contract-files
--   - แถวในตารางนี้ไม่ถูกลบ (ยังไม่มี DELETE): จดเวลาที่ลบไฟล์ไว้ใน purged_at และเหตุผลต่อท้าย hidden_note เป็นประวัติ
--   - เซิร์ฟเวอร์ตรวจว่ามีคอลัมน์นี้ก่อนลบไฟล์ทุกครั้ง: ยังไม่รันไฟล์นี้ = ปุ่มลบไฟล์ถาวรบอกให้รัน และไม่มีไฟล์ใดถูกลบ
-- รันไฟล์นี้ครั้งเดียวใน Supabase Dashboard → SQL Editor ด้วยบทบาท postgres (รันซ้ำได้ ไม่ทับข้อมูล)
-- ต้องรันหลัง supabase_customer_documents.sql
-- ============================================================

ALTER TABLE public.customer_documents ADD COLUMN IF NOT EXISTS purged_at TIMESTAMPTZ;
COMMENT ON COLUMN public.customer_documents.purged_at IS 'เวลาที่ลบไฟล์ออกจาก bucket ถาวร (แถวเก็บไว้เป็นประวัติ · เหตุผลอยู่ท้าย hidden_note)';

NOTIFY pgrst, 'reload schema';

-- ตรวจผลในช่องผลลัพธ์ของ SQL Editor ทันที (ต้องเป็นคำสั่งสุดท้ายของไฟล์):
--   run_as ต้องเป็น postgres · has_purged_at ต้องเป็น true · can_delete (ลบแถว) ยังต้องเป็น false
SELECT current_user AS run_as,
       EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'customer_documents' AND column_name = 'purged_at') AS has_purged_at,
       has_table_privilege('service_role', 'public.customer_documents', 'DELETE') AS can_delete;
