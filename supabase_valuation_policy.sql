-- ============================================================
-- AssetX — ตัวเลขนโยบายของหน้าประเมินแบบมีรุ่น (ชุด 2 · 7 ธ.ค. 2569)
--
-- ทำไม: อัตราบังคับขายตั้งต้นตามประเภทย่อย · ตัวคูณและเพดาน LTV ตามกลุ่มความเสี่ยง · กรอบวงเงินปลอดภัย/สูงสุด
--   · สมมติฐานค่าใช้จ่ายขายตั้งต้น เดิมเขียนตายในโค้ด (src/lib/valuationOptions.js · underwritingPolicy.js · collateralSummary.js)
--   เจ้าของแก้บนหน้าจอได้แล้ว (หน้าประเมิน → ⚙️ ตัวเลขนโยบาย) ทุกครั้งที่บันทึก = แถวใหม่ "รุ่น N" (เพิ่มอย่างเดียว ไม่แก้ ไม่ลบ)
--   แอปใช้รุ่นที่เลขมากสุด และจดรุ่น + ตัวเลขจริงที่ใช้ไว้กับทุกรายการประเมินใน valuations.form_snapshot.policy
--   ค่าตั้งต้นในโค้ด (src/lib/valuationPolicy.js) = ตัวเลขเดิมทุกตัว: ยังไม่รันไฟล์นี้หรือยังไม่มีแถว แอปทำงานเหมือนเดิม
--   ค่าภาษี/กฎหมาย (ภาษีธุรกิจเฉพาะ อากร หัก ณ ที่จ่าย ค่าโอน) ไม่อยู่ในตารางนี้ — เป็นข้อเท็จจริงทางกฎหมาย อยู่ในโค้ด
--
-- การเข้าถึง: เบราว์เซอร์ไม่แตะตารางตรง — ผ่าน /api/valuation-policy ที่ตรวจ session ของแอป (service role) เท่านั้น
-- เพิ่มอย่างเดียว: service_role ได้แค่ SELECT + INSERT · ไม่มี UPDATE/DELETE/TRUNCATE แม้แต่ service role
--   (Supabase ให้สิทธิ์ทุกอย่างแก่ service_role กับตารางใหม่มาเอง การไม่ GRANT จึงไม่พอ ต้อง REVOKE — เจอจริง 4 ธ.ค. 2569)
-- หน้า /assess สาธารณะไม่มี session จึงยังคำนวณด้วยค่าในโค้ด (บอกไว้ในคู่มือ)
-- รันไฟล์นี้ครั้งเดียวใน Supabase Dashboard → SQL Editor ด้วยบทบาท postgres (รันซ้ำได้ ไม่ทับข้อมูล)
-- ============================================================

CREATE TABLE IF NOT EXISTS public.valuation_policy_versions (
  id          BIGSERIAL PRIMARY KEY,
  version     INTEGER NOT NULL UNIQUE CHECK (version > 0),   -- รุ่นถัดไป = รุ่นมากสุด + 1 (เซิร์ฟเวอร์เทียบ base_version กันสองคนประกาศพร้อมกัน)
  numbers     JSONB NOT NULL,                                 -- รูปแบบตาม DEFAULT_POLICY_NUMBERS ใน src/lib/valuationPolicy.js (เซิร์ฟเวอร์ทำความสะอาดก่อนเก็บ)
  note        TEXT NOT NULL DEFAULT '',                       -- เปลี่ยนอะไร ทำไม (บังคับ ≥ 5 ตัวอักษร · ห้ามชื่อลูกค้า/เลขเคส เพราะส่งกลับทุกเบราว์เซอร์ที่ล็อกอิน)
  edited_by   TEXT NOT NULL DEFAULT '',                       -- ชื่อคนแก้ตามที่พิมพ์ (แอปไม่มีระบบผู้ใช้)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.valuation_policy_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.valuation_policy_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.valuation_policy_versions TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.valuation_policy_versions_id_seq TO service_role;
REVOKE UPDATE, DELETE, TRUNCATE ON public.valuation_policy_versions FROM service_role;

NOTIFY pgrst, 'reload schema';

-- ตรวจผลทันที (อ่านอย่างเดียว): run_as ต้องเป็น postgres · ทุกคอลัมน์ที่เหลือต้องเป็น false
--   REVOKE ที่รันด้วยบทบาทซึ่งไม่ใช่เจ้าของตารางจะแค่เตือนแล้วไม่ถอนอะไรเลย — ถ้าค่าใดเป็น true ให้ตั้งบทบาทของ SQL Editor เป็น postgres แล้วรันทั้งไฟล์ใหม่
SELECT current_user AS run_as,
       has_table_privilege('anon', 'public.valuation_policy_versions', 'SELECT') AS anon_select,
       has_table_privilege('authenticated', 'public.valuation_policy_versions', 'SELECT') AS authenticated_select,
       has_table_privilege('service_role', 'public.valuation_policy_versions', 'UPDATE') AS service_role_update,
       has_table_privilege('service_role', 'public.valuation_policy_versions', 'DELETE') AS service_role_delete,
       has_table_privilege('service_role', 'public.valuation_policy_versions', 'TRUNCATE') AS service_role_truncate;
