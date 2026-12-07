-- ============================================================
-- AssetX — ถอนสิทธิ์ลบของ service_role จากตารางที่ไฟล์ตั้งต้นสัญญาว่า "ไม่มี DELETE" (4 ธ.ค. 2569 · เพิ่มตารางของหน้าประเมินชุด 2 เมื่อ 7 ธ.ค. 2569)
--
-- ทำไม: Supabase ให้สิทธิ์ทุกอย่าง (รวม DELETE · TRUNCATE) แก่ service_role กับตารางใหม่มาเองตั้งแต่สร้าง
--   ไฟล์ตั้งต้นเดิมแค่ "ไม่ GRANT DELETE" จึงไม่ได้ล็อกจริง
--   ตรวจ 4 ธ.ค. 2569 ด้วยตัวกรองที่ตรงแถวไม่ได้ (ไม่มีแถวถูกลบ): คีย์ service role ลบได้ครบ 16 ตาราง
--   และแก้บันทึกการอนุมัติ (marketing_content_reviews) ได้ · คีย์เบราว์เซอร์ถูกปฏิเสธถูกต้องอยู่แล้ว
-- หลังรัน: คีย์ service role (บน Vercel และใน .env.local) ลบแถวจากตารางเหล่านี้ไม่ได้ (ข้อผิดพลาด 42501)
--   โค้ดของระบบไม่ได้ลบจากตารางเหล่านี้ (ตรวจแล้ว) ยกเว้นตารางเชื่อม marketing_claim_sources ซึ่งยังถอดลิงก์ทีละแถวได้
--   ถ้าวันหนึ่งต้องลบจริง ทำได้จาก Supabase Dashboard (Table Editor / SQL Editor ใช้สิทธิ์เจ้าของฐานข้อมูล ไม่ใช่ service role)
-- รันครั้งเดียวใน Supabase Dashboard → SQL Editor ด้วยบทบาท postgres (รันซ้ำได้ ไม่แตะข้อมูล)
--   ผลท้ายไฟล์ควรขึ้น "ล็อกครบ 19 ตาราง · รันด้วย postgres"
--   (ตารางที่ยังไม่ได้สร้างถูกบอกแยกว่า "ยังไม่มีตาราง: …" ไม่นับว่าล้ม — สร้างแล้วรันไฟล์นี้ซ้ำได้)
-- ไฟล์ตั้งต้นของแต่ละตารางมีบรรทัดเดียวกันแล้ว (ใช้ตอนสร้างฐานข้อมูลใหม่)
-- ไม่รวม: payment_additions (ถอนไว้แล้ว) · land_doc_cases / land_doc_people (อยู่ใน supabase_land_docs.sql)
--
-- 7 ธ.ค. 2569 (หน้าประเมินชุด 2):
--   valuations — เบราว์เซอร์คุยกับตารางนี้ตรงด้วยคีย์ anon และหน้าประวัติเคยสั่ง DELETE จริง (ปุ่ม "ลบถาวร" เอาออกแล้ว ซ่อนด้วย deleted_at แทน)
--     จึงถอน DELETE/TRUNCATE จากทุกบทบาท (PUBLIC · anon · authenticated · service_role) · UPDATE ยังอยู่เพราะการซ่อน/เรียกคืนใช้ UPDATE
--   valuation_policy_versions — บันทึกรุ่นตัวเลขนโยบาย เพิ่มอย่างเดียว: ถอน UPDATE/DELETE/TRUNCATE จาก service_role (คีย์เบราว์เซอร์ไม่มีสิทธิ์ใด ๆ อยู่แล้ว)
--   สองตารางนี้รันแบบ DO … IF to_regclass(…) จึงรันได้แม้ยังไม่ได้รัน supabase_valuation_soft_delete.sql / supabase_valuation_policy.sql
-- ============================================================

-- supabase_brokers.sql
REVOKE DELETE, TRUNCATE ON public.brokers FROM service_role;
-- supabase_diary.sql
REVOKE DELETE, TRUNCATE ON public.diary_days FROM service_role;
REVOKE DELETE, TRUNCATE ON public.diary_commands FROM service_role;
-- supabase_market_survey_jobs.sql
REVOKE DELETE, TRUNCATE ON public.market_survey_jobs FROM service_role;
-- supabase_marketing_content_jobs.sql
REVOKE DELETE, TRUNCATE ON public.marketing_content_jobs FROM service_role;
-- supabase_marketing_image_jobs.sql
REVOKE DELETE, TRUNCATE ON public.marketing_image_jobs, public.marketing_image_worker FROM service_role;
-- supabase_marketing_ideas.sql
REVOKE DELETE, TRUNCATE ON public.marketing_ideas, public.marketing_content, public.leads FROM service_role;
-- supabase_marketing_brief_jobs.sql
REVOKE DELETE, TRUNCATE ON public.marketing_brief_jobs FROM service_role;
-- supabase_poster_refs.sql
REVOKE DELETE, TRUNCATE ON public.poster_refs FROM service_role;
-- supabase_marketing_proof.sql
REVOKE DELETE, TRUNCATE ON public.marketing_content_briefs, public.marketing_evidence_sources, public.marketing_proof_claims FROM service_role;
REVOKE TRUNCATE ON public.marketing_claim_sources FROM service_role;                    -- ตารางเชื่อม: ถอดลิงก์ทีละแถวได้ ล้างทั้งตารางไม่ได้
REVOKE UPDATE, DELETE, TRUNCATE ON public.marketing_content_reviews FROM service_role;  -- บันทึกการอนุมัติ: เพิ่มอย่างเดียว ไม่แก้ ไม่ลบ

-- supabase_valuation_soft_delete.sql · supabase_valuation_policy.sql (7 ธ.ค. 2569) — ข้ามเงียบ ๆ ถ้ายังไม่มีตาราง
DO $$
BEGIN
  IF to_regclass('public.valuations') IS NOT NULL THEN
    EXECUTE 'REVOKE DELETE, TRUNCATE ON public.valuations FROM PUBLIC, anon, authenticated, service_role';
  END IF;
  IF to_regclass('public.valuation_policy_versions') IS NOT NULL THEN
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON public.valuation_policy_versions FROM service_role';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

-- ตรวจผลทันที (อ่านอย่างเดียว): ควรได้แถวเดียว "ล็อกครบ 19 ตาราง · รันด้วย postgres"
-- ถ้าขึ้น "ยังไม่ล็อก": REVOKE ที่รันด้วยบทบาทซึ่งไม่ใช่เจ้าของตารางจะแค่เตือนแล้วไม่ถอนอะไรเลย
--   ให้ตั้งบทบาท (Role) ของ SQL Editor เป็น postgres แล้วรันทั้งไฟล์ใหม่
-- ถ้าขึ้น "ยังไม่มีตาราง: valuation_policy_versions": ยังไม่ได้รัน supabase_valuation_policy.sql (ไม่ใช่ความผิดพลาดของไฟล์นี้)
WITH want AS (
  SELECT unnest(ARRAY[
    'brokers', 'diary_days', 'diary_commands', 'market_survey_jobs', 'marketing_content_jobs',
    'marketing_image_jobs', 'marketing_image_worker', 'marketing_ideas', 'marketing_content', 'leads',
    'marketing_brief_jobs', 'poster_refs', 'marketing_content_briefs', 'marketing_evidence_sources',
    'marketing_proof_claims', 'marketing_claim_sources', 'marketing_content_reviews',
    'valuations', 'valuation_policy_versions'
  ]) AS t
), chk AS (
  SELECT w.t,
         c.oid IS NULL AS absent,
         CASE WHEN c.oid IS NULL THEN NULL ELSE pg_get_userbyid(c.relowner) END AS owner,
         CASE
           WHEN c.oid IS NULL THEN false
           -- valuations: ทุกคีย์ต้องลบไม่ได้ (has_table_privilege นับสิทธิ์ที่ให้ PUBLIC ด้วย)
           WHEN w.t = 'valuations' THEN (
                has_table_privilege('anon', c.oid, 'DELETE') OR has_table_privilege('anon', c.oid, 'TRUNCATE')
             OR has_table_privilege('authenticated', c.oid, 'DELETE') OR has_table_privilege('authenticated', c.oid, 'TRUNCATE')
             OR has_table_privilege('service_role', c.oid, 'DELETE') OR has_table_privilege('service_role', c.oid, 'TRUNCATE'))
           ELSE (has_table_privilege('service_role', c.oid, 'TRUNCATE')
             OR (has_table_privilege('service_role', c.oid, 'DELETE') <> (w.t = 'marketing_claim_sources'))
             OR (w.t IN ('marketing_content_reviews', 'valuation_policy_versions') AND has_table_privilege('service_role', c.oid, 'UPDATE')))
         END AS still_open
  FROM want w
  LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || w.t)
)
SELECT CASE WHEN bool_or(still_open)
            THEN 'ยังไม่ล็อก: ' || string_agg(t || ' (เจ้าของ ' || owner || ')', ', ') FILTER (WHERE still_open)
            ELSE 'ล็อกครบ ' || count(*) FILTER (WHERE NOT absent) || ' ตาราง' END
       || COALESCE(' · ยังไม่มีตาราง: ' || string_agg(t, ', ') FILTER (WHERE absent), '')
       || ' · รันด้วย ' || current_user AS "ผลตรวจ"
FROM chk;
