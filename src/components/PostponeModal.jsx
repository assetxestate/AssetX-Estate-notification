import React from "react";
import { showToast } from "../lib/toast.js";
import { BRAND } from "../lib/config.js";
import { formatThai } from "../lib/utils.js";
import { postponePayment as apiPostponePayment, postponeTopupPayment as apiPostponeTopupPayment } from "../lib/api.js";

// ── Modal เลื่อนนัดชำระ ──────────────────────────────────────────
// ส่ง topup มาด้วยเมื่อเป็นงวดของวงเงินเพิ่ม (ตารางชำระอยู่ใน contract_topups.payments ไม่ใช่ตาราง payments)
// approval = { text, notMoved } ข้อความแจ้งอนุมัติการเลื่อน (null = งวดนี้ยังไม่ได้เลื่อน หรือชำระแล้ว) · saved = เพิ่งบันทึกการเลื่อนจากหน้าต่างนี้
// ระบบไม่ส่งข้อความให้ลูกค้าเอง คนตรวจแล้วคัดลอกไปส่ง
export function PostponeModal({ customer, payment, topup = null, approval = null, saved = false, onCopy, onSave, onClose }) {
  const [showApproval, setShowApproval] = React.useState(false);
  const [newDate, setNewDate] = React.useState(payment.dateStr || "");
  const [note, setNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const inp = { width: "100%", background: "var(--ax-c-r255-255-255-a60)", border: `1px solid ${BRAND.border}`, borderRadius: 8, color: BRAND.textPri, fontSize: 13, padding: "8px 10px", outline: "none", boxSizing: "border-box" };
  const lbl = { fontSize: 11, color: BRAND.textSec, display: "block", marginBottom: 4, marginTop: 10 };

  const handleSave = async () => {
    if (!newDate) return;
    setSaving(true);
    try {
      if (topup) await apiPostponeTopupPayment(topup.id, payment.installment, newDate, note);
      else await apiPostponePayment(customer.id, payment.installment, newDate, note);
      onSave({ newDate, note });
    } catch (e) {
      showToast("เกิดข้อผิดพลาด: " + e.message);
    } finally {
      setSaving(false);
    }
  };

  if (saved || (showApproval && approval)) {
    return (
      <div style={{ position: "fixed", inset: 0, background: "var(--ax-c-r0-0-0-a700)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div role="dialog" aria-label="ข้อความแจ้งอนุมัติการเลื่อน" style={{ background: BRAND.bgCard, border: `1px solid ${BRAND.border}`, borderRadius: 16, padding: 24, maxWidth: 480, width: "100%", maxHeight: "92vh", overflowY: "auto", boxSizing: "border-box" }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: BRAND.textPri }}>{saved ? "✅ บันทึกการเลื่อนแล้ว" : "ข้อความแจ้งอนุมัติการเลื่อน"}</div>
          <div style={{ fontSize: 12, color: BRAND.textSec, marginTop: 6 }}>
            งวดที่ {payment.installment} · กำหนดใหม่ {formatThai(payment.dateStr)}
          </div>
          {approval && (
            <>
              {approval.notMoved.length > 0 && (
                <div style={{ fontSize: 12, color: BRAND.textPri, background: "rgba(245,158,11,.08)", border: "1px solid rgba(245,158,11,.25)", borderRadius: 8, padding: "8px 12px", marginTop: 12 }}>
                  ยังไม่ได้เลื่อน: {approval.notMoved.join(", ")} (ครบกำหนดเดิม {formatThai(payment.postponedFrom)}) · ถ้าเลื่อนพร้อมกัน ให้กดเลื่อนรายการนั้นด้วย แล้วข้อความจะรวมให้
                </div>
              )}
              <textarea
                readOnly
                aria-label="ข้อความถึงลูกค้า"
                value={approval.text}
                rows={16}
                style={{ ...inp, resize: "vertical", fontFamily: "inherit", lineHeight: 1.6, marginTop: 12 }}
              />
              <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 6 }}>ระบบยังไม่ได้ส่งให้ลูกค้า ตรวจแล้วคัดลอกไปส่งเองหลังได้รับอนุมัติ</div>
            </>
          )}
          <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
            <button onClick={onClose} style={{ flex: 1, padding: "10px", borderRadius: 10, border: `1px solid ${BRAND.border}`, background: "transparent", color: BRAND.textSec, fontSize: 13, cursor: "pointer" }}>ปิด</button>
            {approval && (
              <button onClick={() => onCopy(approval.text)} style={{ flex: 2, padding: "10px", borderRadius: 10, border: "none", background: BRAND.gold, color: "var(--ax-c-000)", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>📋 คัดลอกข้อความ</button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ position: "fixed", inset: 0, background: "var(--ax-c-r0-0-0-a700)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: BRAND.bgCard, border: `1px solid ${BRAND.border}`, borderRadius: 16, padding: 24, maxWidth: 380, width: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: BRAND.textPri }}>{topup ? "📅 เลื่อนนัดชำระวงเงินเพิ่ม" : "📅 เลื่อนนัดชำระ"}</div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: BRAND.textSec, fontSize: 18, cursor: "pointer" }}>✕</button>
        </div>

        <div style={{ background: "rgba(245,158,11,.08)", border: "1px solid rgba(245,158,11,.25)", borderRadius: 10, padding: "10px 14px", marginBottom: 16 }}>
          <div style={{ fontSize: 13, color: BRAND.textPri, fontWeight: 600 }}>{customer.name}</div>
          {topup && (
            <div style={{ fontSize: 12, color: BRAND.gold, marginTop: 2 }}>
              💵 วงเงินเพิ่ม +{Number(topup.topupAmount || 0).toLocaleString("th-TH")} ฿ · ดอกเบี้ย {Number(topup.interestAmount || 0).toLocaleString("th-TH")} ฿/{topup.freq || "งวด"}
            </div>
          )}
          <div style={{ fontSize: 12, color: BRAND.textSec, marginTop: 2 }}>
            งวดที่ {payment.installment} · กำหนดเดิม: <span style={{ color: BRAND.gold }}>{formatThai(payment.dateStr)}</span>
            {payment.balance?.state === "partial" && (
              <div style={{ marginTop: 4, color: "var(--ax-c-fde68a)" }}>
                ชำระแล้ว {Number(payment.balance.paid).toLocaleString("th-TH")} บาท{payment.balance.waived > 0 ? ` · ยกเว้น ${Number(payment.balance.waived).toLocaleString("th-TH")} บาท` : ""} · นัดวันชำระส่วนที่ขาด {Number(payment.balance.outstanding).toLocaleString("th-TH")} บาท
              </div>
            )}
          </div>
          {payment.postponedFrom && (
            <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 2 }}>
              (เลื่อนจากต้น: {formatThai(payment.postponedFrom)})
            </div>
          )}
        </div>

        {approval && (
          <button onClick={() => setShowApproval(true)} style={{ width: "100%", padding: "9px", borderRadius: 10, border: `1px solid ${BRAND.border}`, background: "transparent", color: BRAND.textPri, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            📋 ดูข้อความแจ้งอนุมัติการเลื่อน
          </button>
        )}

        <label style={lbl}>วันนัดใหม่ *</label>
        <input type="date" value={newDate} onChange={e => setNewDate(e.target.value)} style={inp} />

        <label style={lbl}>เหตุผล / บันทึก</label>
        <textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          placeholder="เช่น ลูกค้าขอเลื่อน 7 วัน, ติดธุระ..."
          rows={3}
          style={{ ...inp, resize: "vertical", fontFamily: "inherit" }}
        />

        <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
          <button onClick={onClose} style={{ flex: 1, padding: "10px", borderRadius: 10, border: `1px solid ${BRAND.border}`, background: "transparent", color: BRAND.textSec, fontSize: 13, cursor: "pointer" }}>
            ยกเลิก
          </button>
          <button
            onClick={handleSave}
            disabled={!newDate || saving}
            style={{ flex: 2, padding: "10px", borderRadius: 10, border: "none", background: newDate ? BRAND.gold : "rgba(245,158,11,.3)", color: "var(--ax-c-000)", fontSize: 13, fontWeight: 700, cursor: newDate ? "pointer" : "not-allowed" }}
          >
            {saving ? "⏳ กำลังบันทึก..." : "📅 บันทึกการเลื่อน"}
          </button>
        </div>
      </div>
    </div>
  );
}

