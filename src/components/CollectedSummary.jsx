import React from "react";
import { BRAND } from "../lib/config.js";
import { withAlpha } from "../lib/theme.js";
import { formatMoney, formatThai } from "../lib/utils.js";
import { customerCollectedSummary } from "../lib/collectedInterest.js";

// บรรทัดรวมยอด "เก็บดอกเบี้ยแล้วเท่าไหร่" ของลูกค้าหนึ่งราย — เจ้าของขอ 17 ธ.ค. 2569 (การ์ดเดิมมีแต่รายงวด ไม่มียอดรวม)
// ตัวเลขชุดเดียวกับการ์ด "ดอกเบี้ยที่ชำระแล้ว" บน Dashboard: เฉพาะเงินโอนตามสลิป รวมวงเงินเพิ่มและชำระเพิ่ม ไม่รวมหักล่วงหน้า
// variant "line" = บรรทัดสั้นในหัวการ์ด (เห็นได้โดยไม่ต้องกาง) · "strip" = แถบใต้แท็บ ตารางชำระ/วงเงินเพิ่ม พร้อมรายละเอียด
export function CollectedSummary({ customer, paymentRecords, paymentAdditions, variant = "strip" }) {
  const s = customerCollectedSummary(customer, { paymentRecords, paymentAdditions });
  const hasTopups = (customer?.topups || []).length > 0 || s.topup.count > 0;

  if (variant === "line") {
    if (!(s.total > 0)) return null;
    return (
      <div style={{ fontSize: 11, fontWeight: 600, color: BRAND.teal, marginTop: 3 }} title="เงินโอนตามสลิป รวมวงเงินเพิ่มและชำระเพิ่ม ไม่รวมหักล่วงหน้า — ตัวเลขเดียวกับการ์ดดอกเบี้ยที่ชำระแล้วบน Dashboard">
        ✅ เก็บดอกเบี้ยแล้ว {formatMoney(s.total)} ฿ · {s.count} งวด
      </div>
    );
  }

  const chips = [];
  if (hasTopups) {
    chips.push(`สัญญาหลัก ${formatMoney(s.main.total)} ฿ (${s.main.count} งวด)`);
    chips.push(`วงเงินเพิ่ม ${formatMoney(s.topup.total)} ฿ (${s.topup.count} งวด)`);
  }
  if (s.additionsTotal > 0) chips.push(`ในนี้เป็นเงินที่มาจ่ายเพิ่มทีหลัง ${formatMoney(s.additionsTotal)} ฿`);
  if (s.upfront.count > 0) chips.push(`ไม่รวมหักล่วงหน้าวันทำสัญญา ${formatMoney(s.upfront.total)} ฿ (${s.upfront.count} งวด)`);

  return (
    <div
      title="เงินโอนตามสลิป รวมวงเงินเพิ่มและชำระเพิ่ม ไม่รวมหักล่วงหน้า — ตัวเลขเดียวกับการ์ดดอกเบี้ยที่ชำระแล้วบน Dashboard"
      style={{
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap",
        padding: "8px 12px", marginBottom: 12, borderRadius: 10,
        background: withAlpha(BRAND.teal, "14"), border: `1px solid ${withAlpha(BRAND.teal, "55")}`,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, color: BRAND.textSec }}>✅ เก็บดอกเบี้ยแล้ว</span>
        <span style={{ fontSize: 16, fontWeight: 800, color: BRAND.textPri }}>{formatMoney(s.total)} ฿</span>
        <span style={{ fontSize: 11, color: BRAND.textSec }}>
          {s.count > 0 ? `${s.count} งวด` : "ยังไม่มีสลิป"}
          {s.lastPaidAt ? ` · ล่าสุด ${formatThai(s.lastPaidAt)}` : ""}
        </span>
      </div>
      {chips.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {chips.map((text) => (
            <span key={text} style={{ fontSize: 11, color: BRAND.textSec, padding: "2px 8px", borderRadius: 999, border: `1px solid ${BRAND.border}` }}>{text}</span>
          ))}
        </div>
      )}
    </div>
  );
}
