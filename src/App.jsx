import React, { useState, useEffect, useMemo, useCallback } from "react";
import { showToast } from "./lib/toast.js";
import {
  getCustomers as apiGetCustomers,
  getContractStatuses as apiGetContractStatuses,
  closeContract as apiCloseContract,
  reopenContract as apiReopenContract,
  getPaymentRecords as apiGetPaymentRecords,
  savePaymentRecord as apiSavePaymentRecord,
  deletePaymentRecord as apiDeletePaymentRecord,
  getDestinations as apiGetDestinations,
  updateCustomer as apiUpdateCustomer,
  updateCustomerDeed as apiUpdateCustomerDeed,
  postponePayment as apiPostponePayment,
  voidContract as apiVoidContract,
  getTopups as apiGetTopups,
  getAllTopups as apiGetAllTopups,
  createTopup as apiCreateTopup,
  deleteTopup as apiDeleteTopup,
  saveTopupPaymentRecord as apiSaveTopupPaymentRecord,
  deleteTopupPaymentRecord as apiDeleteTopupPaymentRecord,
  renewContract as apiRenewContract,
  getPaymentAdditions as apiGetPaymentAdditions,
  addPaymentAddition as apiAddPaymentAddition,
  voidPaymentAddition as apiVoidPaymentAddition,
} from "./lib/api.js";
import {
  parseDate, formatThai, formatThaiLong, formatMoney, pad, fmtCal,
  getDiff, payStatus, contractStatus, parseDeeds,
  P_STATUS, C_STATUS, styles,
} from "./lib/utils.js";
import {
  IMGBB_KEY, IMGBB_ALBUMS, gcalPayment, gcalTopupPayment,
  msgPayment, msgPaymentGroup, msgPostponeApprovalFor, msgContract,
} from "./lib/messages.js";
import { printNotice } from "./lib/notice.js";
import { getUpfrontDeductionEntries } from "./lib/advanceDeduction.js";
import { amountDue, sameDayGroup, groupTotal, messageTypeFor } from "./lib/combinedPayment.js";
import { indexAdditions, additionsFor, installmentBalance, bangkokToday, installmentKey } from "./lib/installmentBalance.js";
import { postponeTopupInstallment, nearestDue } from "./lib/topupSchedule.js";
import { customerAssessment } from "./lib/deedAssessment.js";
import { sumTopupPrincipal, sumTopupMonthlyInterest, groupTopupsByCustomer } from "./lib/topupTotals.js";
import { interestRateOf, topupInterestRate, rateText } from "./lib/interestRate.js";
import { APPS_SCRIPT_URL, LOGO_CONFIG, BRAND } from "./lib/config.js";
import { MOCK_DATA } from "./lib/mockData.js";
import { useLineNotification } from "./hooks/useLineNotification.js";
import { Logo, Skeleton, LineButton, TypeBadge } from "./components/SharedComponents.jsx";
import { SlipModal } from "./components/SlipModal.jsx";
import { InstallmentBalance } from "./components/InstallmentBalance.jsx";
import { CustomerExtraInfoSection } from "./components/CustomerExtraInfoSection.jsx";
import { CustomerSheetEditModal } from "./components/CustomerSheetEditModal.jsx";
import { CustomerLineIdSection } from "./components/CustomerLineIdSection.jsx";
import { ContractDocsPanel } from "./components/ContractDocsPanel.jsx";
import { DeedAssessmentEditor } from "./components/DeedAssessmentEditor.jsx";
import { PostponeModal } from "./components/PostponeModal.jsx";
import { DisbursementModal } from "./components/DisbursementModal.jsx";
import { TopupModal } from "./components/TopupModal.jsx";
import { CollectedSummary } from "./components/CollectedSummary.jsx";
import { AdvancePaymentModal } from "./components/AdvancePaymentModal.jsx";
import { RenewContractModal } from "./components/RenewContractModal.jsx";
import { withAlpha } from './lib/theme.js'
import { ThemeToggle } from './components/ThemeToggle.jsx'


// ── Code splitting: โหลดแต่ละหน้าเมื่อเปิดใช้จริง ลด bundle แรกเข้า ──
const lazyPage = (loader) => {
  const C = React.lazy(loader);
  return function LazyPage(props) {
    return (
      <React.Suspense fallback={<div style={{ padding: 60, textAlign: "center", color: "var(--ax-c-64748b)" }}>กำลังโหลด...</div>}>
        <C {...props} />
      </React.Suspense>
    );
  };
};
const ValuationPage = lazyPage(() => import("./ValuationPage.jsx"));
const MapView = lazyPage(() => import("./MapView.jsx"));
const InvestorPage = lazyPage(() => import("./InvestorPage.jsx"));
const DashboardPage = lazyPage(() => import("./DashboardPage.jsx"));
const MarketingPage = lazyPage(() => import("./MarketingPage.jsx"));
const LandDocsPage = lazyPage(() => import("./LandDocsPage.jsx"));
const FinancePage = lazyPage(() => import("./FinancePage.jsx"));
const TaxPage = lazyPage(() => import("./TaxPage.jsx"));
const LegalPage = lazyPage(() => import("./LegalPage.jsx"));
const ReservationPage = lazyPage(() => import("./ReservationPage.jsx"));
const SystemStatusPage = lazyPage(() => import("./components/SystemStatusPage.jsx").then((m) => ({ default: m.SystemStatusPage })));
// งวดของวงเงินเพิ่มพร้อมยอด/สถานะ — "ครบ" ดูจากยอดที่จ่ายจริง (บันทึกแรก + ชำระเพิ่ม) ไม่ใช่แค่มีบันทึก
// additionsKnown = false (ยังโหลดรายการชำระเพิ่มไม่ได้) → งวดที่ดูเหมือนขาดถือว่าจบไว้ก่อน ไม่ทวง (ดู installmentBalance)
function topupPaymentsWithStatus(topup, customerId, today, additionIndex, additionsKnown = true) {
  return (topup.payments || []).map((tp) => {
    const diff = getDiff(tp.dateStr, today);
    const record = topup.records?.[tp.installment] || null;
    const additions = additionsFor(additionIndex, customerId, topup.id, tp.installment);
    const balance = installmentBalance({ due: topup.interestAmount, record, additions, additionsKnown });
    const status = balance.state === "paid" ? "paid" : payStatus(diff);
    return { ...tp, diff, record, additions, balance, status };
  });
}

// คำเตือนในหน้าต่างแก้บันทึกครั้งแรก เมื่องวดนั้นจ่ายไม่ครบหรือมีรายการชำระเพิ่มแล้ว
// กันการแก้ยอดครั้งแรกแทนการกด "ชำระเพิ่ม" (บันทึกนี้มีงวดละรายการเดียว แก้แล้วยอดเดิมหาย)
function firstRecordNotice(balance) {
  if (!balance || balance.state === "unpaid") return "";
  if (balance.unverified) return "ยังตรวจรายการชำระเพิ่มของงวดนี้ไม่ได้ (โหลดไม่สำเร็จ) — อย่าแก้ยอดครั้งแรกจนกว่าจะโหลดสำเร็จ";
  if (balance.state === "partial") return `งวดนี้ยังขาด ${formatMoney(balance.outstanding)} บาท — เงินที่ลูกค้ามาจ่ายเพิ่ม ให้ปิดหน้าต่างนี้แล้วกด "＋ ชำระเพิ่ม" ใต้งวด อย่าแก้ยอดตรงนี้ (ยอดครั้งแรกจะถูกเขียนทับ)`;
  if (balance.paymentCount > 1 || balance.waived > 0) return "งวดนี้มีรายการชำระเพิ่มหรือยกเว้นแล้ว — หน้าต่างนี้แก้เฉพาะบันทึกครั้งแรก";
  return "";
}

// รหัสรายการชำระเพิ่ม สร้างตอนเปิดหน้าต่าง: กดบันทึกซ้ำหรือส่งซ้ำหลังเน็ตหลุดจะชนรหัสเดิม เซิร์ฟเวอร์จึงไม่บันทึกซ้ำ
function newRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const b = globalThis.crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// Main App Component
export default function App({ initialView = "main", onLogout }) {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastFetch, setLastFetch] = useState(null);
  const [filter, setFilter] = useState("all");
  const [mainTab, setMainTab] = useState("dashboard");
  // รายการประเมินที่เปิดจากหน้านายทุนเพื่อประเมินละเอียด (ส่งต่อให้ ValuationPage)
  const [valuationEditId, setValuationEditId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [expandedDeeds, setExpandedDeeds] = useState({});
  const [slipModal, setSlipModal] = React.useState(null); // { customer, payment }
  const [postponeModal, setPostponeModal] = React.useState(null); // { customer, payment, topup? } — มี topup = งวดของวงเงินเพิ่ม
  const [cancelConfirm, setCancelConfirm] = React.useState(null); // customer object
  const [cancelling, setCancelling] = React.useState(false);
  const [detailTabs, setDetailTabs] = React.useState({});
  const [customerTopups, setCustomerTopups] = React.useState({});
  const loadedTopupIdsRef = React.useRef(new Set());
  const [topupModal, setTopupModal] = React.useState(null);
  const [topupSlipModal, setTopupSlipModal] = React.useState(null);
  const [advancePaymentModal, setAdvancePaymentModal] = React.useState(null);
  const [renewModal, setRenewModal] = React.useState(null);
  const [editCustomerModal, setEditCustomerModal] = React.useState(null); // customer object
  const [disbursementModal, setDisbursementModal] = React.useState(null); // { customer, focusAdvance }
  const [toast, setToast] = useState(null);
  const [apiConnected, setApiConnected] = useState(false);
  const [currentView, setCurrentView] = useState(initialView);
  const [triggerActive, setTriggerActive] = useState(
    () => localStorage.getItem("assetx_trigger_active") === "true"
  );
  const openView = (view) => {
    setCurrentView(view);
    const nextPath = view === "marketing" ? "/marketing" : view === "landdocs" ? "/land-docs" : view === "finance" ? "/finance" : "/";
    if (window.location.pathname !== nextPath) window.history.pushState({}, "", nextPath);
  };

  // ── User ID Management + Real-time Sync ────────────────────
  const [targetUserId, setTargetUserId] = useState(
    () => localStorage.getItem("assetx_target_user_id") || ""
  );
  const [savedUserIds, setSavedUserIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem("assetx_saved_user_ids") || "[]"); }
    catch { return []; }
  });
  const [syncStatus, setSyncStatus] = useState("idle"); // idle | syncing | synced | error

  // ── ข้อมูลเพิ่มเติมลูกค้า (สำหรับจดหมาย Notice) ────────────────
  const [customerExtraInfo, setCustomerExtraInfo] = React.useState(() => {
    try { return JSON.parse(localStorage.getItem("assetx_customer_extra_info") || "{}"); }
    catch { return {}; }
  });
  const updateCustomerExtraInfo = React.useCallback((customerId, info) => {
    setCustomerExtraInfo(prev => {
      const updated = { ...prev, [customerId]: { ...prev[customerId], ...info } };
      localStorage.setItem("assetx_customer_extra_info", JSON.stringify(updated));
      return updated;
    });
  }, []);

  // ── สถานะสัญญา (ปิดแล้ว) ────────────────────────────────────────
  const [contractStatuses, setContractStatuses] = React.useState({});

  React.useEffect(() => {
    apiGetContractStatuses()
      .then(data => setContractStatuses(data))
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    if (!expandedId) return;
    if (loadedTopupIdsRef.current.has(expandedId)) return;
    loadedTopupIdsRef.current.add(expandedId);
    apiGetTopups(expandedId)
      .then(data => setCustomerTopups(prev => ({ ...prev, [expandedId]: data })))
      .catch(() => { loadedTopupIdsRef.current.delete(expandedId); });
  }, [expandedId]);

  // shortItems = งวดที่ยังชำระไม่ครบของลูกค้ารายนี้ (จาก partialAlerts) — เตือนก่อนปิด ไม่ให้ยอดค้างหายไปเงียบ ๆ
  // verified = false: ยังโหลดรายการชำระเพิ่มไม่ได้ รายการงวดที่ขาดอาจไม่ครบ
  const closeContract = React.useCallback(async (customer, shortItems = [], verified = true) => {
    const shortTotal = shortItems.reduce((sum, item) => sum + (item.p.balance?.outstanding || 0), 0);
    const shortNote = (shortItems.length
      ? `\n\n⚠️ ยังมีงวดที่ชำระไม่ครบ ${shortItems.length} งวด ขาดรวม ${formatMoney(shortTotal)} บาท\nถ้าตกลงไม่เก็บส่วนนี้แล้ว ให้กด "ยกเว้นส่วนที่ขาด" ที่งวดนั้นก่อน ประวัติจะได้ครบ`
      : "") + (verified ? "" : "\n\n⚠️ ยังตรวจรายการชำระเพิ่มไม่ได้ (โหลดไม่สำเร็จ) — งวดที่ขาดอาจยังไม่ขึ้นในรายการ ตรวจในแท็บการชำระก่อนปิด");
    if (!window.confirm(`ยืนยันปิดสัญญาของ คุณ${customer.name}?\n\nระบบจะหยุดแจ้งเตือนสัญญานี้ทั้งหมด${shortNote}`)) return;
    setContractStatuses(prev => ({ ...prev, [customer.id]: { status: 'ปิดแล้ว', customerName: customer.name } }));
    await apiCloseContract(customer.id, customer.name).catch(() => {});
  }, []);

  const reopenContract = React.useCallback(async (customer) => {
    if (!window.confirm(`ยืนยันเปิดสัญญาคุณ${customer.name} ใหม่?\n\nระบบจะกลับมาแจ้งเตือนตามปกติ`)) return;
    setContractStatuses(prev => { const n = { ...prev }; delete n[customer.id]; return n; });
    await apiReopenContract(customer.id).catch(() => {});
  }, []);

  // ── บันทึกการชำระเงิน (สลิป) ────────────────────────────────────
  const [paymentRecords, setPaymentRecords] = React.useState(() => {
    try { return JSON.parse(localStorage.getItem("assetx_payment_records") || "{}"); }
    catch { return {}; }
  });

  // โหลดข้อมูลจาก Supabase เพื่อ sync ข้ามอุปกรณ์
  React.useEffect(() => {
    apiGetPaymentRecords()
      .then(data => {
        if (Object.keys(data).length > 0) {
          setPaymentRecords(data);
          localStorage.setItem("assetx_payment_records", JSON.stringify(data));
        }
      })
      .catch(() => {});
  }, []);

  // บันทึกครั้งแรกของงวด: รอฐานข้อมูลตอบก่อนค่อยขึ้นว่าชำระแล้ว (เดิมขึ้นก่อนแล้วกลืนข้อผิดพลาด → จอบอกชำระแล้วทั้งที่ไม่ได้บันทึก)
  // คืน true/false ให้หน้าต่างบันทึกรู้ว่าปิดได้ไหม (ไม่สำเร็จ = หน้าต่างยังเปิด ข้อมูลที่กรอกไม่หาย)
  const savePaymentRecord = React.useCallback(async (customerId, installment, record) => {
    try {
      await apiSavePaymentRecord(customerId, installment, record);
    } catch (e) {
      showToast("บันทึกการชำระไม่สำเร็จ กรุณาลองใหม่: " + e.message);
      return false;
    }
    setPaymentRecords(prev => {
      const updated = { ...prev, [customerId]: { ...prev[customerId], [installment]: record } };
      localStorage.setItem("assetx_payment_records", JSON.stringify(updated));
      return updated;
    });
    return true;
  }, []);

  // ── ชำระเพิ่ม / ยกเว้นส่วนที่ขาด (ตาราง payment_additions ผ่าน /api/payment-additions) ──
  // additionsState: loading | ready | missing (ยังไม่ได้รัน supabase_payment_additions.sql = ยังไม่มีรายการแน่นอน)
  //   | unauthorized (เซสชันหมดอายุ) | error (อ่านไม่ได้ — อาจมีรายการอยู่)
  const [paymentAdditions, setPaymentAdditions] = React.useState([]);
  const [additionsState, setAdditionsState] = React.useState("loading");
  const [additionModal, setAdditionModal] = React.useState(null); // { customer, payment, topup?, requestId }
  // คำขอที่ยังไม่รู้ผล (เน็ตหลุด/เซิร์ฟเวอร์ล่ม) ต่องวดและประเภท: เปิดหน้าต่างใหม่ของงวดเดิมใช้รหัสเดิม เซิร์ฟเวอร์จึงไม่บันทึกซ้ำ
  // โหลดรายการแล้วเจอรหัสนั้น = ครั้งนั้นบันทึกถึงฐานข้อมูลแล้ว → เลิกจำ ไม่เอาไปใช้กับการชำระครั้งถัดไปของงวดเดิม
  const pendingAdditionIds = React.useRef(new Map());
  const loadAdditions = React.useCallback(async ({ showLoading = false } = {}) => {
    if (showLoading) setAdditionsState("loading");
    try {
      const list = await apiGetPaymentAdditions();
      const savedIds = new Set(list.map((a) => a.id));
      for (const [key, id] of pendingAdditionIds.current) if (savedIds.has(id)) pendingAdditionIds.current.delete(key);
      setPaymentAdditions(list);
      setAdditionsState("ready");
    } catch (e) {
      setAdditionsState(e.status === 503 && e.code === "table_missing" ? "missing" : e.status === 401 ? "unauthorized" : "error");
    }
  }, []);
  React.useEffect(() => { loadAdditions(); }, [loadAdditions]);
  // รู้ครบว่ามีรายการชำระเพิ่มอะไรบ้าง → คิดยอดงวดได้ · ยังไม่รู้ = งวดที่ดูเหมือนขาดยังสรุปไม่ได้ (ถือว่าจบไว้ก่อน ไม่ทวง ไม่ให้ลบบันทึกแรก)
  const additionsKnown = additionsState === "ready" || additionsState === "missing";
  const additionIndex = React.useMemo(() => indexAdditions(paymentAdditions), [paymentAdditions]);
  // ข้อความทวงรวมส่วนที่ขาดได้เมื่อระบบชำระเพิ่มพร้อมเท่านั้น: ก่อนรัน SQL ลูกค้ามาจ่ายส่วนที่เหลือก็บันทึกไม่ได้ → ไม่ทวง (แบบเดียวกับงานเตือนตอนเช้า)
  const chaseShortfalls = additionsState === "ready";
  const pendingKey = (customerId, topupId, installment, kind) => `${installmentKey(customerId, topupId, installment)}|${kind}`;
  const openAdditionModal = React.useCallback((target) => {
    const key = pendingKey(target.customer.id, target.topup?.id, target.payment.installment, "payment");
    setAdditionModal({ ...target, requestId: pendingAdditionIds.current.get(key) || newRequestId() });
  }, []);

  // คืน true เมื่อรายการอยู่ในฐานข้อมูลแล้ว (รวมการส่งซ้ำที่เซิร์ฟเวอร์ตอบรายการเดิม) · false = ยังไม่ได้บันทึก หน้าต่างยังเปิด
  // ไม่รู้ผล (เน็ตหลุด/5xx) → จำรหัสไว้ใช้ซ้ำ และโหลดรายการใหม่ ให้เห็นถ้าครั้งนั้นบันทึกไปแล้ว · 409 = ข้อมูลในหน้าเก่ากว่าฐานข้อมูล → โหลดใหม่
  const recordAddition = React.useCallback(async (input) => {
    const key = pendingKey(input.customerId, input.topupId, input.installment, input.kind);
    try {
      const saved = await apiAddPaymentAddition(input);
      pendingAdditionIds.current.delete(key);
      setPaymentAdditions((prev) => [...prev.filter((a) => a.id !== saved.id), saved]);
      showToast(input.kind === "waiver" ? "บันทึกการยกเว้นส่วนที่ขาดแล้ว" : "บันทึกชำระเพิ่มแล้ว");
      return true;
    } catch (e) {
      const unknownOutcome = !e.status || (e.status >= 500 && e.status !== 503);
      if (unknownOutcome) pendingAdditionIds.current.set(key, input.id);
      else pendingAdditionIds.current.delete(key);
      if (unknownOutcome || e.status === 409) loadAdditions();
      if (e.code === "duplicate" || e.code === "id_conflict") { showToast(e.message); return true; }
      showToast("บันทึกไม่สำเร็จ: " + e.message);
      return false;
    }
  }, [loadAdditions]);

  const waiveRemainder = React.useCallback((customer, payment, topup = null) => {
    const outstanding = payment.balance?.outstanding || 0;
    if (!(outstanding > 0)) return;
    const reason = window.prompt(`ยกเว้นส่วนที่ขาด ${formatMoney(outstanding)} บาท ของงวดที่ ${payment.installment}${topup ? " (วงเงินเพิ่ม)" : ""}\nระบุเหตุผล เช่น ส่วนลดตามที่ตกลงกับลูกค้า`);
    if (reason === null) return;
    if (reason.trim().length < 3) { showToast("กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร"); return; }
    const id = pendingAdditionIds.current.get(pendingKey(customer.id, topup?.id, payment.installment, "waiver")) || newRequestId();
    recordAddition({ id, customerId: customer.id, topupId: topup?.id || null, installment: payment.installment, kind: "waiver", amount: outstanding, paidAt: bangkokToday(), note: reason.trim() });
  }, [recordAddition]);

  const voidAddition = React.useCallback(async (addition) => {
    const reason = window.prompt(`ยกเลิกรายการ${addition.kind === "waiver" ? "ยกเว้น" : "ชำระเพิ่ม"} ${formatMoney(addition.amount)} บาท\nระบุเหตุผล (รายการยังอยู่ในประวัติ ไม่ถูกลบ)`);
    if (reason === null) return;
    if (reason.trim().length < 3) { showToast("กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร"); return; }
    try {
      const saved = await apiVoidPaymentAddition(addition.id, addition.customerId, reason.trim());
      for (const [key, id] of pendingAdditionIds.current) if (id === saved.id) pendingAdditionIds.current.delete(key);
      setPaymentAdditions((prev) => prev.map((a) => (a.id === saved.id ? saved : a)));
      showToast("ยกเลิกรายการแล้ว (ยังเก็บไว้ในประวัติ)");
    } catch (e) {
      if (e.status === 409) loadAdditions();
      showToast("ยกเลิกไม่สำเร็จ: " + e.message);
    }
  }, [loadAdditions]);

  // ก่อนลบบันทึกครั้งแรก ถามเซิร์ฟเวอร์ใหม่ว่างวดนี้มีรายการชำระเพิ่ม/ยกเว้นที่ยังใช้อยู่ไหม
  // (รายการในหน้าอาจยังโหลดไม่เสร็จ โหลดไม่สำเร็จ หรือเก่ากว่าอีกเครื่อง) · ตรวจไม่ได้ = ไม่ลบ · ยังไม่มีตาราง = ไม่มีรายการแน่นอน
  const canDeleteFirstRecord = React.useCallback(async (customerId, topupId, installment) => {
    try {
      const list = await apiGetPaymentAdditions(customerId);
      const active = list.some((a) => (a.topupId || null) === (topupId || null) && Number(a.installment) === Number(installment) && !a.voidedAt);
      if (!active) return true;
      showToast("ลบไม่ได้: งวดนี้มีรายการชำระเพิ่ม/ยกเว้น — ยกเลิกรายการเหล่านั้นก่อน");
      return false;
    } catch (e) {
      if (e.status === 503 && e.code === "table_missing") return true;
      showToast("ยังลบไม่ได้: ตรวจรายการชำระเพิ่มของงวดนี้ไม่สำเร็จ (" + e.message + ")");
      return false;
    }
  }, []);

  // ลบบันทึกครั้งแรก (ทางเดิมของระบบ) — รอฐานข้อมูลตอบก่อนเอาออกจากหน้าจอ · คืน true/false ให้หน้าต่างรู้ว่าปิดได้ไหม
  const deletePaymentRecord = React.useCallback(async (customerId, installment) => {
    try {
      await apiDeletePaymentRecord(customerId, installment);
    } catch (e) {
      showToast("ลบไม่สำเร็จ: " + e.message);
      return false;
    }
    setPaymentRecords(prev => {
      const cust = { ...prev[customerId] };
      delete cust[installment];
      const updated = { ...prev, [customerId]: cust };
      localStorage.setItem("assetx_payment_records", JSON.stringify(updated));
      return updated;
    });
    return true;
  }, []);

  const reloadTopups = React.useCallback(async (customerId) => {
    loadedTopupIdsRef.current.delete(customerId);
    const data = await apiGetTopups(customerId);
    setCustomerTopups(prev => ({ ...prev, [customerId]: data }));
    loadedTopupIdsRef.current.add(customerId);
  }, []);

  const saveTopupPayment = React.useCallback(async (topupId, customerId, installment, record) => {
    await apiSaveTopupPaymentRecord(topupId, customerId, installment, record);
    setCustomerTopups(prev => ({
      ...prev,
      [customerId]: (prev[customerId] || []).map(t =>
        t.id !== topupId ? t : { ...t, records: { ...t.records, [installment]: record } }
      ),
    }));
  }, []);

  const deleteTopupPayment = React.useCallback(async (topupId, customerId, installment) => {
    await apiDeleteTopupPaymentRecord(topupId, installment);
    setCustomerTopups(prev => ({
      ...prev,
      [customerId]: (prev[customerId] || []).map(t => {
        if (t.id !== topupId) return t;
        const records = { ...t.records };
        delete records[installment];
        return { ...t, records };
      }),
    }));
  }, []);

  const saveAdvancePayment = React.useCallback(async (customerId, installments, record) => {
    const newRecs = {};
    installments.forEach(n => { newRecs[n] = { paidDate: record.paidDate, amountPaid: record.amountPaid, note: record.note, slipId: record.slipId || "" }; });
    setPaymentRecords(prev => {
      const updated = { ...prev, [customerId]: { ...(prev[customerId] || {}), ...newRecs } };
      localStorage.setItem("assetx_payment_records", JSON.stringify(updated));
      return updated;
    });
    await Promise.all(installments.map(n => apiSavePaymentRecord(customerId, n, { paidDate: record.paidDate, amountPaid: record.amountPaid, note: record.note, slipId: record.slipId || "" })));
    setAdvancePaymentModal(null);
  }, []);

  const handleRenewContract = React.useCallback((customer, newEndDate, newPayments) => {
    setCustomers(prev => prev.map(c => {
      if (c.id !== customer.id) return c;
      return {
        ...c,
        contractEndDate: newEndDate,
        payments: [
          ...c.payments,
          ...newPayments.map(p => ({ installment: p.installment, dateStr: p.dateStr })),
        ],
      };
    }));
    setRenewModal(null);
  }, []);

  const handleDeleteTopup = React.useCallback(async (topupId, customerId) => {
    if (!window.confirm("ลบรายการเพิ่มวงเงินนี้?")) return;
    try {
      await apiDeleteTopup(topupId);
    } catch (e) {
      // วงเงินเพิ่มที่มีประวัติชำระเพิ่มลบไม่ได้ (foreign key / trigger ของ payment_additions กันไว้ เพื่อไม่ให้ประวัติการชำระหาย)
      showToast(e?.code === "23503" || /บันทึกการชำระครั้งแรก|ประวัติชำระเพิ่ม/.test(String(e?.message || ""))
        ? "ลบไม่ได้: วงเงินนี้มีประวัติชำระเพิ่ม/ยกเว้นอยู่ (ประวัติการชำระห้ามลบ)"
        : "ลบรายการเพิ่มวงเงินไม่สำเร็จ: " + e.message);
      return;
    }
    setCustomerTopups(prev => ({
      ...prev,
      [customerId]: (prev[customerId] || []).filter(t => t.id !== topupId),
    }));
  }, []);

  // ── ราคาประเมินราชการรายโฉนด (เก็บใน customers.deeds[]) ─────────
  // บันทึกทีละแปลง: API อ่าน deeds ล่าสุดก่อนเขียน แล้วคืนชุดใหม่มาแทนใน state (ไม่ทับแปลงที่เครื่องอื่นเพิ่งบันทึก)
  const updateCustomerDeed = useCallback(async (customerId, index, patch, deedNo) => {
    try {
      const deeds = await apiUpdateCustomerDeed(customerId, index, patch, deedNo);
      setCustomers(prev => prev.map(c => c.id === customerId ? { ...c, deeds } : c));
      showToast("บันทึกราคาประเมินราชการแล้ว");
      return true;
    } catch (error) {
      showToast(`บันทึกราคาประเมินไม่สำเร็จ: ${error.message}`);
      return false;
    }
  }, []);

  // ── LINE User ID รายลูกค้า ──────────────────────────────────
  const [customerLineIds, setCustomerLineIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem("assetx_customer_line_ids") || "{}"); }
    catch { return {}; }
  });
  const updateCustomerLineId = useCallback(async (customerId, lineUserId) => {
    if (!/^U[0-9a-f]{32}$/.test(lineUserId)) {
      showToast('LINE User ID ไม่ถูกต้อง กรุณาตรวจสอบก่อนบันทึก');
      return false;
    }
    try {
      await apiUpdateCustomer(customerId, { lineUserId });
      setCustomers(prev => prev.map(c => c.id === customerId ? { ...c, lineUserId } : c));
      setCustomerLineIds(prev => {
        const updated = { ...prev, [customerId]: lineUserId };
        localStorage.setItem("assetx_customer_line_ids", JSON.stringify(updated));
        return updated;
      });
      return true;
    } catch (error) {
      showToast(`บันทึก LINE UID ไม่สำเร็จ: ${error.message}`);
      return false;
    }
  }, []);

  // sync savedUserIds → Apps Script PropertiesService
  const syncToScript = useCallback(async (ids) => {
    setSyncStatus("syncing");
    try {
      await fetch(APPS_SCRIPT_URL, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "updateDestinations", destinations: ids }),
      });
      setSyncStatus("synced");
      setTimeout(() => setSyncStatus("idle"), 3000);
    } catch (err) {
      setSyncStatus("error");
      setTimeout(() => setSyncStatus("idle"), 4000);
    }
  }, []);

  // โหลด destinations จาก Supabase (merge กับ localStorage)
  useEffect(() => {
    apiGetDestinations()
      .then(rows => {
        if (rows.length > 0) {
          setSavedUserIds(prev => {
            const merged = rows.map(row => {
              const existing = prev.find(u => u.id === row.id);
              return existing || { id: row.id, label: row.label, savedAt: "จาก Supabase" };
            });
            const extra = prev.filter(u => !rows.find(r => r.id === u.id));
            const result = [...merged, ...extra];
            localStorage.setItem("assetx_saved_user_ids", JSON.stringify(result));
            return result;
          });
        }
      })
      .catch(() => {});
  }, []);

  const handleSetTargetUserId = useCallback((id) => {
    const trimmed = id.trim();
    setTargetUserId(trimmed);
    if (trimmed) localStorage.setItem("assetx_target_user_id", trimmed);
    else localStorage.removeItem("assetx_target_user_id");
  }, []);

  const handleSaveNewUserId = useCallback((id, label) => {
    const trimmed = id.trim();
    if (!trimmed) return;
    setSavedUserIds(prev => {
      const exists = prev.find(u => u.id === trimmed);
      let updated;
      if (exists) {
        updated = [{ ...exists, label: label || exists.label, savedAt: new Date().toLocaleString("th-TH") },
          ...prev.filter(u => u.id !== trimmed)];
      } else {
        updated = [{ id: trimmed, label: label || trimmed.substring(0, 12) + "...", savedAt: new Date().toLocaleString("th-TH") },
          ...prev];
      }
      localStorage.setItem("assetx_saved_user_ids", JSON.stringify(updated));
      syncToScript(updated); // ← sync ทันที
      return updated;
    });
    handleSetTargetUserId(trimmed);
  }, [handleSetTargetUserId, syncToScript]);

  const handleDeleteSavedUserId = useCallback((id) => {
    setSavedUserIds(prev => {
      const updated = prev.filter(u => u.id !== id);
      localStorage.setItem("assetx_saved_user_ids", JSON.stringify(updated));
      syncToScript(updated); // ← sync ทันที
      return updated;
    });
    if (targetUserId === id) handleSetTargetUserId("");
  }, [targetUserId, handleSetTargetUserId, syncToScript]);
  // ───────────────────────────────────────────────────────────

  const lineHook = useLineNotification(targetUserId);
  const [lineTokens, setLineTokens] = React.useState({});

  const generateToken = React.useCallback(async (customerId, customerName) => {
    setLineTokens(prev => ({ ...prev, [customerId]: { loading: true } }));
    try {
      const res = await fetch(
        `${APPS_SCRIPT_URL}?action=generateRegistrationToken&customerId=${encodeURIComponent(customerId)}&customerName=${encodeURIComponent(customerName)}`
      ).then(r => r.json());
      if (res.success) {
        setLineTokens(prev => ({ ...prev, [customerId]: { token: res.token, expiresAt: res.expiresAt } }));
      } else {
        setLineTokens(prev => ({ ...prev, [customerId]: { error: res.error } }));
      }
    } catch {
      setLineTokens(prev => ({ ...prev, [customerId]: { error: 'เชื่อมต่อไม่ได้' } }));
    }
  }, []);

  const [today, setToday] = React.useState(() => new Date());
  React.useEffect(() => {
    const now = new Date();
    const msUntilMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now;
    const timer = setTimeout(() => setToday(new Date()), msUntilMidnight);
    return () => clearTimeout(timer);
  }, [today]);
  const thToday = formatThai(
    `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(
      today.getDate()
    )}`
  );

  // นาฬิกา real-time
  const [nowTime, setNowTime] = useState(new Date());
  useEffect(() => {
    const iv = setInterval(() => setNowTime(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGetCustomers();
      if (data.length > 0) {
        const merged = data.map(c => {
          const mock = MOCK_DATA.find(m => m.id === c.id || m.name === c.name) || {};
          return { ...mock, ...c };
        });
        setCustomers(merged);
        lineHook.addLog("success", "✅ โหลดข้อมูลลูกค้าสำเร็จ " + merged.length + " ราย");
      } else {
        setCustomers(MOCK_DATA);
        lineHook.addLog("info", "ℹ️ ยังไม่มีข้อมูลใน Supabase — ใช้ข้อมูล fallback");
      }
      setLastFetch(new Date().toLocaleTimeString("th-TH"));
      // โหลดวงเงินเพิ่มทุกรายการตั้งแต่แรก เพื่อให้ยอดรวมนับวงเงินเพิ่มได้ทันที (ไม่ต้องรอกดขยายการ์ด)
      apiGetAllTopups()
        .then(all => setCustomerTopups(groupTopupsByCustomer(all)))
        .catch(e => lineHook.addLog("error", "❌ โหลดวงเงินเพิ่มไม่สำเร็จ: " + e.message));
      setApiConnected(true);
    } catch (e) {
      setCustomers(MOCK_DATA);
      setError(e.message);
      setApiConnected(false);
      lineHook.addLog("error", "❌ โหลดข้อมูลไม่สำเร็จ: " + e.message);
    } finally {
      setLoading(false);
    }
  }, [lineHook]);

  useEffect(() => {
    fetchData();
  }, []);

  const enriched = useMemo(
    () =>
      customers.map((c) => ({
        ...c,
        deeds: parseDeeds(c.deeds),
        isClosed: contractStatuses[c.id]?.status === 'ปิดแล้ว',
        isVoided: contractStatuses[c.id]?.status === 'ยกเลิก',
        isHiddenDraft: c.isCancelled && !contractStatuses[c.id]?.status,
        topupPrincipal: sumTopupPrincipal(customerTopups[c.id]),
        topupMonthlyInterest: sumTopupMonthlyInterest(customerTopups[c.id]),
        additionsVerified: additionsKnown, // false = ยังโหลดรายการชำระเพิ่มไม่ได้ ยอดรับชำระอาจขาดเงินที่มาจ่ายเพิ่ม
        // รายการวงเงินเพิ่ม ใช้ในรายงานสรุปสัญญา · แนบรายการชำระเพิ่มของแต่ละวงเงิน ให้ตัวคิดยอดปิดรีไฟแนนซ์นับเงินที่รับจริงครบ
        topups: (customerTopups[c.id] || []).map((t) => ({ ...t, additions: paymentAdditions.filter((a) => a.topupId === t.id) })),
        payments: (c.payments || []).map((p) => {
          const diff = getDiff(p.dateStr, today);
          const record = paymentRecords[c.id]?.[p.installment] || null;
          const additions = additionsFor(additionIndex, c.id, null, p.installment);
          // ครบ = ยอดที่จ่ายจริง (บันทึกแรก + ชำระเพิ่ม/ยกเว้น) ถึงยอดของงวด · จ่ายไม่ครบยังเป็นงวดค้างตามวันนัด
          const balance = installmentBalance({ due: c.amount, record, additions, additionsKnown });
          const status = balance.state === "paid" ? "paid" : payStatus(diff);
          return { ...p, diff, status, record, additions, balance };
        }),
        contractDiff: c.contractEndDate
          ? getDiff(c.contractEndDate, today)
          : null,
      })),
    [customers, today, paymentRecords, contractStatuses, customerTopups, additionIndex, paymentAdditions, additionsKnown]
  );
  const enrichedById = useMemo(() => new Map(enriched.map((c) => [c.id, c])), [enriched]);
  // ยอดของงวดวงเงินเพิ่ม (บันทึกแรก + ชำระเพิ่ม) สำหรับรวมรายการที่ครบวันเดียวกัน
  const topupBalanceOf = React.useCallback(
    (customerId) => (t, pay) => installmentBalance({ due: t.interestAmount, record: t.records?.[pay.installment], additions: additionsFor(additionIndex, customerId, t.id, pay.installment), additionsKnown }),
    [additionIndex, additionsKnown]
  );
  // ทุกรายการที่ยังไม่จบของลูกค้าที่ครบวันเดียวกัน → ข้อความ LINE ฉบับเดียว ตรงกับงานเตือนตอนเช้า
  // ใช้แถวงวดของทั้งสัญญาเสมอ (การ์ดที่กรอง "วันนี้/≤7 วัน" มีแค่บางงวด)
  // ก่อนระบบชำระเพิ่มพร้อม (chaseShortfalls = false) ไม่ใส่งวดที่จ่ายไม่ครบในข้อความทวง
  const paymentGroupOf = React.useCallback((c, dateStr, diff) => {
    const group = sameDayGroup((enrichedById.get(c.id) || c).payments, dateStr, diff, customerTopups[c.id], topupBalanceOf(c.id));
    if (chaseShortfalls) return group;
    return { ...group, mains: group.mains.filter((p) => p.balance?.state !== "partial"), extras: group.extras.filter((e) => e.balance?.state !== "partial") };
  }, [enrichedById, customerTopups, topupBalanceOf, chaseShortfalls]);
  // ข้อความแจ้งอนุมัติการเลื่อนของงวดที่เปิดอยู่ + รายการอื่นที่ยังครบกำหนดวันเดิม (สัญญาหลักกับวงเงินเพิ่มต้องกดเลื่อนแยกกัน)
  const postponeApprovalOf = ({ customer: c, payment: p }) => {
    if (!p.postponedFrom) return null;
    const text = msgPostponeApprovalFor(c, paymentGroupOf(c, p.dateStr, 0), p.postponedFrom);
    if (!text) return null;
    const rest = paymentGroupOf(c, p.postponedFrom, 0);
    return {
      text,
      notMoved: [
        ...rest.mains.map((m) => `สัญญาหลัก งวดที่ ${m.installment}`),
        ...rest.extras.map((e) => `วงเงินเพิ่ม งวดที่ ${e.payment.installment}`),
      ],
    };
  };
  const activeCustomers = useMemo(
    () => enriched.filter((c) => !c.isClosed && !c.isVoided && !c.isHiddenDraft),
    [enriched]
  );

  const payAlerts = useMemo(() => {
    const r = [];
    enriched.forEach((c) => {
      if (c.isClosed || c.isVoided || c.isHiddenDraft) return;
      c.payments.forEach((p) => {
        if (p.status === "today" || p.status === "soon") r.push({ c, p });
      });
    });
    return r.sort((a, b) => a.p.diff - b.p.diff);
  }, [enriched]);

  const overdueAlerts = useMemo(() => {
    const r = [];
    enriched.forEach((c) => {
      if (c.isClosed || c.isVoided || c.isHiddenDraft) return;
      c.payments.forEach((p) => {
        if (p.status === "past") r.push({ c, p });
      });
    });
    return r.sort((a, b) => a.p.diff - b.p.diff); // เรียงเกินนานที่สุดก่อน
  }, [enriched]);

  // งวดที่รับเงินมาแล้วบางส่วน ยังขาดอีก (สัญญาหลัก + วงเงินเพิ่ม) ของสัญญาที่ยังเปิดอยู่ — แสดงทุกงวดไม่ว่าวันนัดจะถึงหรือยัง
  // งวดวงเงินเพิ่มไม่อยู่ในรายการแจ้งเตือน/ค้างชำระด้านบน ถ้าไม่มีการ์ดนี้ ยอดที่ขาดจะเห็นแค่ในแท็บวงเงินเพิ่มของลูกค้า
  const partialAlerts = useMemo(() => {
    const r = [];
    enriched.forEach((c) => {
      if (c.isClosed || c.isVoided || c.isHiddenDraft) return;
      c.payments.forEach((p) => {
        if (p.balance?.state === "partial") r.push({ c, p, topup: null });
      });
      (customerTopups[c.id] || []).forEach((topup) => {
        topupPaymentsWithStatus(topup, c.id, today, additionIndex, additionsKnown).forEach((tp) => {
          if (tp.balance.state === "partial") r.push({ c, p: tp, topup });
        });
      });
    });
    return r.sort((a, b) => a.p.diff - b.p.diff);
  }, [enriched, customerTopups, today, additionIndex, additionsKnown]);

  const contractAlerts = useMemo(
    () =>
      enriched
        .filter((c) => !c.isClosed && !c.isVoided && !c.isHiddenDraft && c.contractDiff !== null && c.contractDiff <= 180)
        .sort((a, b) => a.contractDiff - b.contractDiff),
    [enriched]
  );

  const filtered = useMemo(
    () =>
      enriched
        .map((c) => {
          if (filter === "closed") {
            // แท็บนี้แสดงเฉพาะสัญญาที่ปิดแล้ว/ยกเลิกเท่านั้น (ปกติจะถูกซ่อน/ทำให้จาง)
            if (!c.isClosed && !c.isVoided) return null;
            return c;
          }
          if (c.isClosed) return null;
          if (c.isVoided) return null; // ซ่อนลูกค้าที่ถูกยกเลิก (ยกเว้นในแท็บ "ปิด/ยกเลิกสัญญา")
          if (c.isHiddenDraft) return null;
          if (filter === "mortgage" && c.type !== "จำนอง") return null;
          if (filter === "sell" && c.type !== "ขายฝาก") return null;
          let pays = c.payments;
          if (filter === "today")
            pays = pays.filter((p) => p.status === "today");
          else if (filter === "soon")
            pays = pays.filter(
              (p) => p.status === "today" || p.status === "soon"
            );
          if ((filter === "today" || filter === "soon") && pays.length === 0)
            return null;
          return { ...c, payments: pays };
        })
        .filter(Boolean),
    [enriched, filter]
  );

  const totalTopup = activeCustomers.reduce((s, c) => s + (c.topupPrincipal || 0), 0);
  // เงินต้นรวมนับรวมวงเงินเพิ่ม เพื่อให้ตรงกับยอดที่ปล่อยจริง
  const totalPrincipal = activeCustomers.reduce((s, c) => s + (c.principal || 0) + (c.topupPrincipal || 0), 0);

  const copy = (text) => {
    navigator.clipboard.writeText(text).then(() => {
      setToast({ success: true, message: "📋 คัดลอกแล้ว!" });
      setTimeout(() => setToast(null), 2000);
    });
  };

  const handleLineSend = (success, name) => {
    if (success) {
      lineHook.addLog("success", `✅ ส่ง LINE ถึง ${name} สำเร็จ`);
    } else {
      lineHook.addLog("error", `❌ ส่ง LINE ถึง ${name} ล้มเหลว`);
    }
  };

  if (currentView === "marketing") {
    return (
      <>
        <style>{styles}</style>
        <MarketingPage onBack={() => openView("main")} />
      </>
    );
  }

  return (
    <>
      <style>{styles}</style>
      <div
        style={{
          minHeight: "100vh",
          background: "var(--ax-app-bg)",
          paddingBottom: 72,
        }}
      >
        {/* Navbar */}
        <nav
          className="glass"
          style={{
            borderBottom: "1px solid rgba(45,212,191,.12)",
            padding: "0 20px",
            position: "sticky",
            top: 0,
            zIndex: 200,
          }}
        >
          <div
            style={{
              maxWidth: 1040,
              margin: "0 auto",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              height: 60,
              gap: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
              <Logo size={40} />
              <div>
                <div
                  style={{
                    fontFamily: "'Kanit',sans-serif",
                    fontSize: 15,
                    fontWeight: 700,
                    background: "linear-gradient(90deg,var(--ax-c-2dd4bf),var(--ax-c-a78bfa))",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  AssetX Estate
                </div>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, overflowX: "auto", whiteSpace: "nowrap", paddingBottom: 2 }}>

              {/* สลับโหมดมืด/สว่าง — ไว้ต้นแถว มือถือเห็นทันทีโดยไม่ต้องเลื่อนแถบ */}
              <ThemeToggle />

              {/* วันที่ + เวลา real-time */}
              <div style={{
                display: "flex", flexDirection: "column", alignItems: "flex-end",
                padding: "4px 10px",
                background: "rgba(45,212,191,.06)",
                border: "1px solid rgba(45,212,191,.15)",
                borderRadius: 10,
                lineHeight: 1.4,
              }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: BRAND.teal, letterSpacing: 0.3 }}>
                  {formatThaiLong(`${nowTime.getFullYear()}-${pad(nowTime.getMonth()+1)}-${pad(nowTime.getDate())}`)}
                </span>
                <span style={{
                  fontSize: 16, fontWeight: 700, color: BRAND.textPri,
                  fontFamily: "monospace", letterSpacing: 1,
                }}>
                  {pad(nowTime.getHours())}:{pad(nowTime.getMinutes())}:{pad(nowTime.getSeconds())}
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                  fontSize: 11,
                }}
              >
                <span
                  className={`status-dot ${
                    apiConnected ? "success" : "warning"
                  }`}
                ></span>
                <span style={{ color: apiConnected ? "var(--ax-c-4ade80)" : "var(--ax-c-f59e0b)" }}>
                  {apiConnected ? "Online" : "Offline"}
                </span>
              </div>
              <button
                onClick={() => { setValuationEditId(null); openView(currentView === "valuation" ? "main" : "valuation"); }}
                style={{
                  background: currentView === "valuation" ? "rgba(45,212,191,0.15)" : "rgba(245,158,11,0.12)",
                  border: `1px solid ${currentView === "valuation" ? BRAND.teal : BRAND.gold}`,
                  padding: "6px 14px",
                  borderRadius: 8,
                  color: currentView === "valuation" ? BRAND.teal : BRAND.gold,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                🏠 ประเมิน
              </button>
              <button
                onClick={() => openView(currentView === "landdocs" ? "main" : "landdocs")}
                title="เตรียมสัญญาขายฝาก ท.ด.21 ใบสรุปยอด และรายการเอกสารก่อนไปสำนักงานที่ดิน"
                style={{
                  background: currentView === "landdocs" ? withAlpha(BRAND.teal, "26") : withAlpha(BRAND.orange, "1F"),
                  border: `1px solid ${currentView === "landdocs" ? BRAND.teal : BRAND.orange}`,
                  padding: "6px 14px",
                  borderRadius: 8,
                  color: currentView === "landdocs" ? BRAND.teal : "var(--ax-c-fdba74)",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                เอกสารที่ดิน
              </button>
              <button
                onClick={() => openView(currentView === "finance" ? "main" : "finance")}
                title="สรุปรายได้สุทธิ: ค่าบริการตามใบเสร็จ FlowAccount − ค่าใช้จ่ายบริษัท เลือกช่วงเวลาและสัญญาที่นับได้"
                style={{
                  background: currentView === "finance" ? withAlpha(BRAND.teal, "26") : withAlpha(BRAND.gold, "1F"),
                  border: `1px solid ${currentView === "finance" ? BRAND.teal : BRAND.gold}`,
                  padding: "6px 14px",
                  borderRadius: 8,
                  color: currentView === "finance" ? BRAND.teal : BRAND.gold,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                รายได้สุทธิ
              </button>
              <button
                onClick={() => openView(currentView === "marketing" ? "main" : "marketing")}
                style={{
                  background: currentView === "marketing" ? "rgba(45,212,191,0.15)" : "rgba(124,58,237,0.12)",
                  border: `1px solid ${currentView === "marketing" ? BRAND.teal : BRAND.purple}`,
                  padding: "6px 14px",
                  borderRadius: 8,
                  color: currentView === "marketing" ? BRAND.teal : BRAND.purpleLt,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                การตลาด
              </button>
              <button
                onClick={onLogout}
                className="btn"
                title="ออกจากระบบ"
                style={{
                  background: "rgba(239,68,68,0.12)",
                  border: "1px solid rgba(239,68,68,0.35)",
                  padding: "6px 12px",
                  borderRadius: 8,
                  color: "var(--ax-c-fca5a5)",
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                ออกจากระบบ
              </button>
            </div>
          </div>
        </nav>

        {/* Valuation Page */}
        {currentView === "valuation" && (
          <ValuationPage
            onBack={() => { setValuationEditId(null); openView("main"); }}
            appsScriptUrl={APPS_SCRIPT_URL}
            customers={enriched}
            editId={valuationEditId}
            onEditDone={() => setValuationEditId(null)}
          />
        )}

        {currentView === "landdocs" && (
          <LandDocsPage onBack={() => openView("main")} />
        )}

        {currentView === "finance" && (
          <FinancePage onBack={() => openView("main")} />
        )}

        {currentView === "marketing" && (
          <MarketingPage onBack={() => openView("main")} />
        )}

        {/* Content */}
        {currentView === "main" && <div style={{ maxWidth: 1040, margin: "0 auto", padding: "20px 16px" }}>
          {/* Main Tabs */}
          <div
            style={{
              display: "flex",
              gap: 8,
              marginBottom: 20,
              flexWrap: "wrap",
            }}
          >
            <button
              className={`tab ${mainTab === "dashboard" ? "active" : ""}`}
              onClick={() => setMainTab("dashboard")}
              style={mainTab === "dashboard" ? { borderColor: 'var(--ax-c-7c3aed)', background: 'rgba(124,58,237,0.1)', color: 'var(--ax-c-a78bfa)' } : {}}
            >
              📊 Dashboard
            </button>
            <button
              className={`tab ${mainTab === "customers" ? "active" : ""}`}
              onClick={() => setMainTab("customers")}
            >
              👥 ลูกค้า ({activeCustomers.length})
            </button>
            <button
              className={`tab ${mainTab === "payment" ? "active" : ""}`}
              onClick={() => setMainTab("payment")}
            >
              💳 การชำระ ({payAlerts.length > 0 ? `⚠️${payAlerts.length}` : "0"}
              )
            </button>
            <button
              className={`tab ${mainTab === "contract" ? "active" : ""}`}
              onClick={() => setMainTab("contract")}
            >
              📜 สัญญา ({contractAlerts.length})
            </button>
            <button
              className={`tab ${mainTab === "status" ? "active" : ""}`}
              onClick={() => setMainTab("status")}
            >
              ⚙️ สถานะระบบ
            </button>
            <button
              className={`tab ${mainTab === "map" ? "active" : ""}`}
              onClick={() => setMainTab("map")}
              style={mainTab === "map" ? { borderColor: 'var(--ax-c-2dd4bf)', background: 'rgba(45,212,191,0.1)', color: 'var(--ax-c-2dd4bf)' } : {}}
            >
              🗺️ แผนที่ทรัพย์
            </button>
            <button
              className={`tab ${mainTab === "investor" ? "active" : ""}`}
              onClick={() => setMainTab("investor")}
              style={mainTab === "investor" ? { borderColor: 'var(--ax-c-f59e0b)', background: 'rgba(245,158,11,0.1)', color: 'var(--ax-c-f59e0b)' } : {}}
            >
              💼 นายทุน
            </button>
            <button
              className={`tab ${mainTab === "tax" ? "active" : ""}`}
              onClick={() => setMainTab("tax")}
              style={mainTab === "tax" ? { borderColor: 'var(--ax-c-10b981)', background: 'rgba(16,185,129,0.1)', color: 'var(--ax-c-10b981)' } : {}}
            >
              🧮 ภาษี
            </button>
            <button
              className={`tab ${mainTab === "legal" ? "active" : ""}`}
              onClick={() => setMainTab("legal")}
              style={mainTab === "legal" ? { borderColor: 'var(--ax-c-3b82f6)', background: 'rgba(59,130,246,0.1)', color: 'var(--ax-c-3b82f6)' } : {}}
            >
              ⚖️ กฎหมาย
            </button>
            <button
              className={`tab ${mainTab === "reservation" ? "active" : ""}`}
              onClick={() => setMainTab("reservation")}
              style={mainTab === "reservation" ? { borderColor: 'var(--ax-c-f59e0b)', background: 'rgba(245,158,11,0.1)', color: 'var(--ax-c-f59e0b)' } : {}}
            >
              🏷️ ใบจอง
            </button>
          </div>

          {/* Dashboard Tab */}
          {mainTab === "dashboard" && (
            <DashboardPage customers={enriched} paymentRecords={paymentRecords} paymentAdditions={paymentAdditions} additionsState={additionsState} />
          )}

          {/* System Status Tab */}
          {mainTab === "status" && (
            <SystemStatusPage
              lineHook={lineHook}
              apiConnected={apiConnected}
              lastFetch={lastFetch}
              targetUserId={targetUserId}
              onSetTargetUserId={handleSetTargetUserId}
              savedUserIds={savedUserIds}
              onSaveNewUserId={handleSaveNewUserId}
              onDeleteSavedUserId={handleDeleteSavedUserId}
              syncStatus={syncStatus}
              triggerActive={triggerActive}
              onSetTriggerActive={setTriggerActive}
            />
          )}

          {/* Map Tab */}
          {mainTab === "map" && (
            <MapView appsScriptUrl={APPS_SCRIPT_URL} customers={enriched} />
          )}

          {/* Investor Tab */}
          {mainTab === "investor" && (
            <InvestorPage appsScriptUrl={APPS_SCRIPT_URL} onAssess={(id) => { setValuationEditId(id); openView("valuation"); }} />
          )}

          {/* Tax Tab */}
          {mainTab === "tax" && <TaxPage customers={enriched} />}

          {/* Legal Tab */}
          {mainTab === "legal" && <LegalPage />}

          {/* Reservation Tab */}
          {mainTab === "reservation" && <ReservationPage />}

          {/* Payment Tab */}
          {mainTab === "payment" && (
            <>
              {(additionsState === "error" || additionsState === "unauthorized") && (
                <div className="card" style={{ marginBottom: 16, borderColor: "rgba(239,68,68,.45)", background: "rgba(239,68,68,.06)", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ color: "var(--ax-c-fca5a5)", fontSize: 13, fontWeight: 600, flex: 1, minWidth: 220 }}>
                    {additionsState === "unauthorized"
                      ? "⚠️ เซสชันหมดอายุ — ออกจากระบบแล้วเข้าใหม่ ระบบจึงจะตรวจยอดชำระเพิ่มได้"
                      : "⚠️ โหลดรายการชำระเพิ่มไม่สำเร็จ — งวดที่ลูกค้าจ่ายไม่ครบจะยังไม่แสดง และยังไม่ส่งข้อความทวงส่วนที่ขาด"}
                  </span>
                  {additionsState === "error" && (
                    <button
                      onClick={() => loadAdditions({ showLoading: true })}
                      className="btn"
                      style={{ padding: "6px 14px", borderRadius: 8, fontSize: 12, border: "1px solid rgba(239,68,68,.5)", background: "rgba(239,68,68,.1)", color: "var(--ax-c-fca5a5)", cursor: "pointer" }}
                    >
                      ลองใหม่
                    </button>
                  )}
                </div>
              )}
              {/* Stats */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))",
                  gap: 12,
                  marginBottom: 20,
                }}
              >
                <div
                  className="card"
                  style={{ padding: "14px 16px", textAlign: "center" }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      color: BRAND.textSec,
                      marginBottom: 4,
                    }}
                  >
                    📋 ลูกค้าทั้งหมด
                  </div>
                  <div
                    style={{ fontSize: 24, fontWeight: 700, color: BRAND.teal }}
                  >
                    {activeCustomers.length}
                  </div>
                </div>
                <div
                  className="card"
                  style={{ padding: "14px 16px", textAlign: "center" }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      color: BRAND.textSec,
                      marginBottom: 4,
                    }}
                  >
                    💰 เงินต้นรวม{totalTopup > 0 ? " (รวมวงเงินเพิ่ม)" : ""}
                  </div>
                  <div
                    style={{ fontSize: 16, fontWeight: 700, color: BRAND.gold }}
                  >
                    {formatMoney(totalPrincipal)} ฿
                  </div>
                </div>
                <div
                  className="card"
                  style={{
                    padding: "14px 16px",
                    textAlign: "center",
                    background:
                      payAlerts.length > 0 ? "rgba(239,68,68,.08)" : undefined,
                    borderColor: payAlerts.length > 0 ? "var(--ax-c-ef4444)" : undefined,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      color: BRAND.textSec,
                      marginBottom: 4,
                    }}
                  >
                    ⚠️ ต้องแจ้งเตือน
                  </div>
                  <div
                    style={{
                      fontSize: 24,
                      fontWeight: 700,
                      color: payAlerts.length > 0 ? "var(--ax-c-fca5a5)" : "var(--ax-c-4ade80)",
                    }}
                  >
                    {payAlerts.length}
                  </div>
                </div>
              </div>

              {/* Alerts */}
              {payAlerts.length > 0 && (
                <div
                  className="card"
                  style={{
                    padding: 16,
                    marginBottom: 20,
                    borderColor: "var(--ax-c-ef4444)",
                    background: "rgba(239,68,68,.05)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: 12,
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 700,
                        color: "var(--ax-c-fca5a5)",
                        fontSize: 14,
                      }}
                    >
                      🚨 รายการต้องแจ้งเตือนด่วน
                    </div>
                    <span style={{ fontSize: 11, color: BRAND.textSec }}>
                      {thToday}
                    </span>
                  </div>
                  <div
                    style={{ display: "flex", flexDirection: "column", gap: 8 }}
                  >
                    {payAlerts.slice(0, 5).map(({ c, p }, i) => {
                      const st = P_STATUS[p.status];
                      // ข้อความเดียวต่อ "ลูกค้า + วัน": งวดแรกของวันนั้นถือปุ่มส่ง งวดอื่นวันเดียวกันรวมอยู่ในข้อความเดียวกัน
                      const group = paymentGroupOf(c, p.dateStr, p.diff);
                      const inGroup = group.mains.some((m) => m.installment === p.installment); // ไม่อยู่ = ส่วนที่ขาดที่ยังทวงไม่ได้
                      const leader = group.mains[0];
                      const isLeader = inGroup && leader.installment === p.installment;
                      const bundled = group.mains.length + group.extras.length > 1;
                      const msg = isLeader ? msgPaymentGroup(c, group, p.diff <= 0 ? "due" : "early") : "";
                      return (
                        <div
                          key={i}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            padding: "10px 14px",
                            background: "var(--ax-c-r0-0-0-a300)",
                            borderRadius: 10,
                            border: `1px solid ${withAlpha(st.border, '40')}`,
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              flex: 1,
                              minWidth: 200,
                            }}
                          >
                            <span style={{ fontSize: 18 }}>
                              {c.icon || "🏠"}
                            </span>
                            <div>
                              <div
                                style={{
                                  fontWeight: 600,
                                  color: BRAND.textPri,
                                  fontSize: 13,
                                }}
                              >
                                {c.name}
                              </div>
                              <div
                                style={{ fontSize: 11, color: BRAND.textSec }}
                              >
                                งวด {p.installment} • {formatThai(p.dateStr)}
                              </div>
                            </div>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                            }}
                          >
                            <span
                              style={{
                                padding: "3px 10px",
                                borderRadius: 20,
                                background: st.bg,
                                border: `1px solid ${st.border}`,
                                color: st.text,
                                fontSize: 11,
                                fontWeight: 600,
                              }}
                            >
                              {p.diff === 0 ? "วันนี้!" : `อีก ${p.diff} วัน`}
                            </span>
                            <span
                              style={{
                                fontWeight: 700,
                                color: BRAND.gold,
                                fontSize: 13,
                              }}
                            >
                              {formatMoney(isLeader ? groupTotal(c.amount, group) : amountDue(c.amount, p.balance))} ฿
                            </span>
                            {isLeader ? (
                              <LineButton
                                message={msg}
                                type="payment"
                                label={bundled ? "ส่งยอดรวม LINE" : "ส่ง LINE"}
                                compact
                                onSend={(ok) => handleLineSend(ok, c.name)}
                                destinationId={c.lineUserId || customerLineIds[c.id] || ''}
                              />
                            ) : inGroup ? (
                              <span style={{ fontSize: 11, color: BRAND.teal }}>รวมส่งกับงวด {leader.installment}</span>
                            ) : (
                              <span style={{ fontSize: 11, color: "var(--ax-c-fca5a5)" }}>ยังทวงส่วนที่ขาดไม่ได้ (รอรันไฟล์ SQL)</span>
                            )}
                            <button
                              onClick={() => setPostponeModal({ customer: c, payment: p })}
                              className="btn"
                              style={{ padding: "4px 10px", borderRadius: 7, fontSize: 11, border: "1px solid rgba(251,146,60,.4)", background: "rgba(251,146,60,.08)", color: "var(--ax-c-fb923c)", cursor: "pointer" }}
                            >
                              📅 เลื่อน
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── ค้างชำระ (เลยกำหนดยังไม่ชำระ) ── */}
              {overdueAlerts.length > 0 && (
                <div className="card" style={{ borderColor: "rgba(251,146,60,.4)", background: "rgba(251,146,60,.05)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                    <div style={{ fontWeight: 700, color: "var(--ax-c-fb923c)", fontSize: 14 }}>
                      ⏰ ค้างชำระ ({overdueAlerts.length} งวด)
                    </div>
                    <span style={{ fontSize: 11, color: BRAND.textSec }}>เลยกำหนดแล้วยังไม่ได้บันทึก</span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {overdueAlerts.map(({ c, p }, i) => (
                      <div
                        key={i}
                        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px", background: "var(--ax-c-r0-0-0-a300)", borderRadius: 10, border: "1px solid rgba(251,146,60,.3)", flexWrap: "wrap", gap: 8 }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 180 }}>
                          <span style={{ fontSize: 18 }}>{c.icon || "🏠"}</span>
                          <div>
                            <div style={{ fontWeight: 600, color: BRAND.textPri, fontSize: 13 }}>{c.name}</div>
                            <div style={{ fontSize: 11, color: BRAND.textSec }}>
                              งวด {p.installment} • {formatThai(p.dateStr)}
                              {p.postponedFrom && (
                                <span style={{ color: "var(--ax-c-fb923c)", marginLeft: 6 }}>(เลื่อนจาก {formatThai(p.postponedFrom)})</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ padding: "3px 10px", borderRadius: 20, background: "rgba(251,146,60,.15)", border: "1px solid rgba(251,146,60,.5)", color: "var(--ax-c-fb923c)", fontSize: 11, fontWeight: 600 }}>
                            เลย {Math.abs(p.diff)} วัน
                          </span>
                          <span style={{ fontWeight: 700, color: BRAND.gold, fontSize: 13 }}>
                            {p.balance?.state === "partial"
                              ? `ขาด ${formatMoney(p.balance.outstanding)} ฿`
                              : `${formatMoney(c.amount)} ฿`}
                          </span>
                          <button
                            onClick={() => setPostponeModal({ customer: c, payment: p })}
                            className="btn"
                            style={{ padding: "4px 10px", borderRadius: 7, fontSize: 11, border: p.postponedFrom ? "1px solid rgba(251,146,60,.6)" : "1px solid rgba(251,146,60,.4)", background: p.postponedFrom ? "rgba(251,146,60,.18)" : "rgba(251,146,60,.08)", color: "var(--ax-c-fb923c)", cursor: "pointer" }}
                          >
                            {p.postponedFrom ? "🔄 เลื่อนแล้ว" : "📅 เลื่อนนัด"}
                          </button>
                          {p.balance?.state === "partial" ? (
                            // จ่ายมาแล้วบางส่วน: เงินที่มาเพิ่มเป็นรายการใหม่ ไม่เปิดหน้าต่างที่เขียนทับบันทึกครั้งแรก
                            <button
                              onClick={() => openAdditionModal({ customer: c, payment: p })}
                              disabled={additionsState !== "ready"}
                              title={additionsState === "missing" ? "ต้องรันไฟล์ supabase_payment_additions.sql ใน Supabase ก่อน" : additionsState !== "ready" ? "ระบบชำระเพิ่มยังไม่พร้อม" : undefined}
                              className="btn"
                              style={{ padding: "4px 10px", borderRadius: 7, fontSize: 11, border: "1px solid rgba(245,158,11,.5)", background: "rgba(245,158,11,.12)", color: "var(--ax-c-fbbf24)", cursor: additionsState === "ready" ? "pointer" : "not-allowed", opacity: additionsState === "ready" ? 1 : 0.5 }}
                            >
                              ＋ ชำระเพิ่ม
                            </button>
                          ) : (
                            <button
                              onClick={() => setSlipModal({ customer: c, payment: p })}
                              className="btn"
                              style={{ padding: "4px 10px", borderRadius: 7, fontSize: 11, border: "1px solid rgba(45,212,191,.3)", background: "rgba(45,212,191,.08)", color: BRAND.teal, cursor: "pointer" }}
                            >
                              💳 บันทึกชำระ
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── ชำระไม่ครบ (รับเงินมาแล้วบางส่วน ยังขาดอีก) ── */}
              {partialAlerts.length > 0 && (
                <div className="card" style={{ borderColor: "rgba(245,158,11,.45)", background: "rgba(245,158,11,.05)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, flexWrap: "wrap", gap: 6 }}>
                    <div style={{ fontWeight: 700, color: "var(--ax-c-fbbf24)", fontSize: 14 }}>
                      ⚠️ ชำระไม่ครบ ({partialAlerts.length} งวด)
                    </div>
                    <span style={{ fontSize: 11, color: BRAND.textSec }}>
                      {additionsState === "missing"
                        ? "ยังบันทึกชำระเพิ่มไม่ได้ — ต้องรันไฟล์ supabase_payment_additions.sql ใน Supabase ก่อน"
                        : "รับเงินมาแล้วบางส่วน ยังขาดอีก · นัดวันชำระส่วนที่ขาดได้ที่ปุ่มนัดวัน"}
                    </span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {partialAlerts.map(({ c, p, topup }) => (
                      <div
                        key={`${c.id}|${topup?.id || ""}|${p.installment}`}
                        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px", background: "var(--ax-c-r0-0-0-a300)", borderRadius: 10, border: "1px solid rgba(245,158,11,.3)", flexWrap: "wrap", gap: 8 }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 180 }}>
                          <span style={{ fontSize: 18 }}>{c.icon || "🏠"}</span>
                          <div>
                            <div style={{ fontWeight: 600, color: BRAND.textPri, fontSize: 13 }}>{c.name}</div>
                            <div style={{ fontSize: 11, color: BRAND.textSec }}>
                              {topup ? `วงเงินเพิ่ม +${formatMoney(topup.topupAmount)} ฿ · ` : ""}งวด {p.installment} • {formatThai(p.dateStr)}
                              {p.postponedFrom && (
                                <span style={{ color: "var(--ax-c-fb923c)", marginLeft: 6 }}>(เลื่อนจาก {formatThai(p.postponedFrom)})</span>
                              )}
                            </div>
                            <div style={{ fontSize: 11, color: BRAND.textSec }}>
                              ชำระแล้ว {formatMoney(p.balance.paid)}{p.balance.waived > 0 ? ` · ยกเว้น ${formatMoney(p.balance.waived)}` : ""} / {formatMoney(p.balance.due)} ฿
                              {p.postponeNote ? ` · ${String(p.postponeNote).slice(0, 60)}` : ""}
                            </div>
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ padding: "3px 10px", borderRadius: 20, background: p.diff < 0 ? "rgba(251,146,60,.15)" : "rgba(245,158,11,.12)", border: `1px solid ${p.diff < 0 ? "rgba(251,146,60,.5)" : "rgba(245,158,11,.45)"}`, color: p.diff < 0 ? "var(--ax-c-fb923c)" : "var(--ax-c-fbbf24)", fontSize: 11, fontWeight: 600 }}>
                            {p.diff < 0 ? `เลย ${Math.abs(p.diff)} วัน` : p.diff === 0 ? "ครบวันนี้" : `อีก ${p.diff} วัน`}
                          </span>
                          <span style={{ fontWeight: 700, color: "var(--ax-c-fbbf24)", fontSize: 13 }}>
                            ขาด {formatMoney(p.balance.outstanding)} ฿
                          </span>
                          <button
                            onClick={() => setPostponeModal(topup ? { customer: c, payment: p, topup } : { customer: c, payment: p })}
                            className="btn"
                            style={{ padding: "4px 10px", borderRadius: 7, fontSize: 11, border: "1px solid rgba(251,146,60,.4)", background: "rgba(251,146,60,.08)", color: "var(--ax-c-fb923c)", cursor: "pointer" }}
                          >
                            📅 นัดวันชำระ
                          </button>
                          <button
                            onClick={() => openAdditionModal(topup ? { customer: c, payment: p, topup } : { customer: c, payment: p })}
                            disabled={additionsState !== "ready"}
                            className="btn"
                            style={{ padding: "4px 10px", borderRadius: 7, fontSize: 11, border: "1px solid rgba(245,158,11,.5)", background: "rgba(245,158,11,.12)", color: "var(--ax-c-fbbf24)", cursor: additionsState === "ready" ? "pointer" : "not-allowed", opacity: additionsState === "ready" ? 1 : 0.5 }}
                          >
                            ＋ ชำระเพิ่ม
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {payAlerts.length === 0 && (
                <div
                  className="card"
                  style={{ padding: 40, textAlign: "center" }}
                >
                  <div style={{ fontSize: 48, marginBottom: 12 }}>✅</div>
                  <div
                    style={{
                      color: "var(--ax-c-4ade80)",
                      fontWeight: 600,
                      marginBottom: 4,
                    }}
                  >
                    ไม่มีรายการต้องแจ้งเตือน
                  </div>
                  <div style={{ color: BRAND.textSec, fontSize: 13 }}>
                    ทุกรายการยังไม่ถึงกำหนดชำระ
                  </div>
                </div>
              )}
            </>
          )}

          {/* Contract Tab */}
          {mainTab === "contract" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {contractAlerts.length === 0 ? (
                <div
                  className="card"
                  style={{ padding: 40, textAlign: "center" }}
                >
                  <div style={{ fontSize: 48, marginBottom: 12 }}>✅</div>
                  <div style={{ color: "var(--ax-c-4ade80)", fontWeight: 600 }}>
                    ไม่มีสัญญาที่ใกล้ครบกำหนดใน 6 เดือน
                  </div>
                </div>
              ) : (
                contractAlerts.map((c) => {
                  const cSt = contractStatus(c.contractDiff);
                  const st = C_STATUS[cSt];
                  const msg = msgContract(c, c.contractDiff);
                  return (
                    <div
                      key={c.id}
                      className="card"
                      style={{
                        padding: 16,
                        borderColor: st.border,
                        background: st.bg,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          justifyContent: "space-between",
                          gap: 12,
                          flexWrap: "wrap",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 12,
                          }}
                        >
                          <div
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: 12,
                              background: c.color || BRAND.teal,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: 20,
                            }}
                          >
                            {c.icon || "🏠"}
                          </div>
                          <div>
                            <div
                              style={{
                                fontWeight: 700,
                                color: BRAND.textPri,
                                fontSize: 15,
                              }}
                            >
                              {c.name}
                            </div>
                            <div style={{ fontSize: 12, color: BRAND.textSec }}>
                              {c.fullLabel}
                            </div>
                            <TypeBadge type={c.type} />
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div
                            style={{
                              padding: "4px 12px",
                              borderRadius: 20,
                              background: st.bg,
                              border: `1px solid ${st.border}`,
                              color: st.text,
                              fontSize: 11,
                              fontWeight: 600,
                              marginBottom: 6,
                            }}
                          >
                            {st.label} •{" "}
                            {c.contractDiff >= 0
                              ? `อีก ${c.contractDiff} วัน`
                              : "หมดอายุแล้ว"}
                          </div>
                          <div style={{ fontSize: 12, color: BRAND.textSec }}>
                            📆 {formatThaiLong(c.contractEndDate)}
                          </div>
                          <div
                            style={{
                              fontSize: 14,
                              fontWeight: 700,
                              color: BRAND.gold,
                              marginTop: 2,
                            }}
                          >
                            {formatMoney((c.principal || 0) + (c.topupPrincipal || 0))} ฿
                            {c.topupPrincipal > 0 && (
                              <div style={{ fontSize: 10, fontWeight: 600, color: BRAND.gold, marginTop: 1 }}>
                                รวมวงเงินเพิ่ม +{formatMoney(c.topupPrincipal)} ฿
                              </div>
                            )}
                          </div>
                          {/* ยอดดอกเบี้ยที่เก็บแล้ว เห็นได้โดยไม่ต้องกางการ์ด */}
                          <CollectedSummary customer={c} paymentRecords={paymentRecords} paymentAdditions={paymentAdditions} variant="line" />
                          <div style={{ marginTop: 8 }}>
                            <LineButton
                              message={msg}
                              type="contract"
                              label="ส่ง LINE"
                              onSend={(ok) => handleLineSend(ok, c.name)}
                              destinationId={c.lineUserId || customerLineIds[c.id] || ''}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Customers Tab */}
          {mainTab === "customers" && (
            <>
              {loading ? (
                <Skeleton />
              ) : error ? (
                <div
                  className="card"
                  style={{ padding: 32, textAlign: "center", color: "var(--ax-c-fca5a5)" }}
                >
                  <div style={{ fontSize: 32, marginBottom: 12 }}>⚠️</div>
                  <div>{error}</div>
                  <button
                    onClick={fetchData}
                    className="btn"
                    style={{
                      marginTop: 16,
                      padding: "8px 20px",
                      background: BRAND.teal,
                      border: "none",
                      borderRadius: 8,
                      color: "var(--ax-c-000)",
                      fontWeight: 600,
                    }}
                  >
                    ลองใหม่
                  </button>
                </div>
              ) : (
                <>
                  {/* Filters */}
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      marginBottom: 16,
                      flexWrap: "wrap",
                    }}
                  >
                    {[
                      ["all", "ทั้งหมด"],
                      ["today", "วันนี้"],
                      ["soon", "≤7 วัน"],
                      ["mortgage", "จำนอง"],
                      ["sell", "ขายฝาก"],
                      ["closed", "🔒 ปิด/ยกเลิกสัญญา"],
                    ].map(([k, l]) => (
                      <button
                        key={k}
                        className={`tab ${filter === k ? "active" : ""}`}
                        onClick={() => setFilter(k)}
                      >
                        {l}
                      </button>
                    ))}
                  </div>

                  {/* Customer List */}
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 12,
                    }}
                  >
                    {filtered.map((c) => {
                      const isExp = expandedId === c.id;
                      const nextPay =
                        c.payments.find((p) => p.diff >= 0 && p.status !== 'paid')
                        || c.payments.find((p) => p.diff >= 0)
                        || c.payments[0];
                      const upfrontEntries = getUpfrontDeductionEntries(c.disbursement);
                      return (
                        <div
                          key={c.id}
                          className="card"
                          style={{ overflow: "hidden", opacity: (c.isClosed || c.isVoided) ? 0.6 : 1 }}
                        >
                          <div
                            style={{
                              padding: 16,
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 12,
                            }}
                            onClick={() => setExpandedId(isExp ? null : c.id)}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 12,
                              }}
                            >
                              <div
                                style={{
                                  width: 44,
                                  height: 44,
                                  borderRadius: 12,
                                  background: c.isVoided ? '#7C2D12' : (c.isClosed ? 'var(--ax-c-334155)' : (c.color || BRAND.teal)),
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontSize: 20,
                                  flexShrink: 0,
                                }}
                              >
                                {c.isVoided ? "🚫" : (c.isClosed ? "🔒" : (c.icon || "🏠"))}
                              </div>
                              <div>
                                <div
                                  style={{
                                    fontWeight: 700,
                                    color: (c.isClosed || c.isVoided) ? BRAND.textMut : BRAND.textPri,
                                    fontSize: 15,
                                    textDecoration: (c.isClosed || c.isVoided) ? 'line-through' : 'none',
                                  }}
                                >
                                  {c.name}
                                </div>
                                <div
                                  style={{ fontSize: 12, color: BRAND.textSec }}
                                >
                                  {c.fullLabel}
                                </div>
                                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
                                  <TypeBadge type={c.type} />
                                  {c.isClosed && (
                                    <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: 'rgba(100,116,139,0.2)', color: 'var(--ax-c-94a3b8)', border: '1px solid rgba(100,116,139,0.4)' }}>
                                      🔒 ปิดแล้ว
                                    </span>
                                  )}
                                  {c.isVoided && (
                                    <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: 'rgba(180,83,9,0.2)', color: 'var(--ax-c-fb923c)', border: '1px solid rgba(180,83,9,0.4)' }}>
                                      🚫 ยกเลิกสัญญา
                                    </span>
                                  )}
                                  {c.lineUserId ? (
                                    <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: 'rgba(6,199,85,0.15)', color: 'var(--ax-line-green)', border: '1px solid rgba(6,199,85,0.4)' }}>
                                      ✅ LINE
                                    </span>
                                  ) : (
                                    <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: 'rgba(251,191,36,0.15)', color: 'var(--ax-c-fbbf24)', border: '1px solid rgba(251,191,36,0.4)' }}>
                                      ⚠️ ยังไม่มี LINE
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div style={{ textAlign: "right" }}>
                              {nextPay && (
                                <div
                                  style={{
                                    padding: "3px 10px",
                                    borderRadius: 20,
                                    background: P_STATUS[nextPay.status].bg,
                                    border: `1px solid ${
                                      P_STATUS[nextPay.status].border
                                    }`,
                                    color: P_STATUS[nextPay.status].text,
                                    fontSize: 11,
                                    fontWeight: 600,
                                    marginBottom: 4,
                                  }}
                                >
                                  งวด {nextPay.installment} •{" "}
                                  {nextPay.status === 'paid'
                                    ? "ชำระแล้ว"
                                    : nextPay.diff === 0
                                    ? "วันนี้"
                                    : nextPay.diff > 0
                                    ? `อีก ${nextPay.diff} วัน`
                                    : "ชำระแล้ว"}
                                </div>
                              )}
                              <div
                                style={{
                                  fontSize: 14,
                                  fontWeight: 700,
                                  color: BRAND.gold,
                                }}
                              >
                                {formatMoney(c.amount)} ฿/{c.freq}
                              </div>
                              {/* อัตราที่คิดจริง = ดอกเบี้ย/งวด ÷ เงินต้น ตามรอบชำระ (ระบบไม่ได้เก็บ % ไว้) */}
                              {interestRateOf(c.amount, c.freq, c.principal) && (
                                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--ax-c-94a3b8)', marginTop: 2 }}>
                                  ดอกเบี้ย {rateText(interestRateOf(c.amount, c.freq, c.principal))}
                                </div>
                              )}
                              <div
                                style={{
                                  fontSize: 10,
                                  color: BRAND.textMut,
                                  marginTop: 2,
                                }}
                              >
                                เงินต้น: {formatMoney(c.principal)} ฿
                              </div>
                              {(customerTopups[c.id] || []).length > 0 && (() => {
                                const tops = customerTopups[c.id] || [];
                                const extraPrincipal = tops.reduce((s, t) => s + (t.topupAmount || 0), 0);
                                const extraInterest = tops.reduce((s, t) => s + (t.interestAmount || 0), 0);
                                const topupRate = topupInterestRate(tops);
                                return (
                                  <>
                                    <div style={{ fontSize: 10, color: BRAND.gold, marginTop: 2, fontWeight: 600 }}>
                                      💵 +{formatMoney(extraPrincipal)} ฿ · ดอกเบี้ยรวม {formatMoney((c.amount || 0) + extraInterest)} ฿/{c.freq}
                                    </div>
                                    {topupRate && (
                                      <div style={{ fontSize: 10, color: 'var(--ax-c-94a3b8)', marginTop: 2, fontWeight: 600 }}>
                                        วงเงินเพิ่ม{topupRate.mixed ? "เฉลี่ย" : ""} {rateText(topupRate)}
                                      </div>
                                    )}
                                    {/* นับถอยหลังของแต่ละยอดเพิ่มวง แยกจากยอดเดิม กันสับสน/ลืม */}
                                    {tops.map(topup => {
                                      const tPays = topupPaymentsWithStatus(topup, c.id, today, additionIndex, additionsKnown);
                                      // เลือกตามวันที่ใกล้ที่สุด ไม่ใช่ตามลำดับงวด (หลังเลื่อนนัดลำดับวันที่อาจสลับกัน)
                                      // งวดที่เลยกำหนดแล้วยังค้าง (รวมที่จ่ายไม่ครบ) ขึ้นก่อน ไม่งั้นป้ายจะข้ามไปงวดถัดไปและซ่อนยอดค้าง
                                      const nextTopupPay =
                                        nearestDue(tPays.filter((tp) => tp.diff < 0 && tp.status !== "paid"))
                                        || nearestDue(tPays.filter((tp) => tp.diff >= 0 && tp.status !== "paid"))
                                        || nearestDue(tPays.filter((tp) => tp.diff >= 0))
                                        || tPays[0];
                                      if (!nextTopupPay) return null;
                                      const st = P_STATUS[nextTopupPay.status];
                                      return (
                                        <div
                                          key={topup.id}
                                          style={{
                                            display: "inline-block",
                                            padding: "3px 10px",
                                            borderRadius: 20,
                                            marginTop: 4,
                                            background: st.bg,
                                            border: `1px solid ${st.border}`,
                                            color: st.text,
                                            fontSize: 11,
                                            fontWeight: 600,
                                          }}
                                        >
                                          💵 งวดเพิ่มวง {nextTopupPay.installment} •{" "}
                                          {nextTopupPay.balance?.state === "partial" ? `ขาด ${formatMoney(nextTopupPay.balance.outstanding)} ฿ • ` : ""}
                                          {nextTopupPay.status === "paid"
                                            ? "ชำระแล้ว"
                                            : nextTopupPay.diff === 0
                                            ? "วันนี้"
                                            : nextTopupPay.diff > 0
                                            ? `อีก ${nextTopupPay.diff} วัน`
                                            : `เกิน ${Math.abs(nextTopupPay.diff)} วัน`}
                                        </div>
                                      );
                                    })}
                                  </>
                                );
                              })()}
                              <div style={{ display: 'flex', gap: 4, marginTop: 6, justifyContent: 'flex-end' }}>
                                <button
                                  onClick={e => { e.stopPropagation(); setEditCustomerModal(c); }}
                                  style={{
                                    padding: '3px 10px', borderRadius: 6,
                                    background: 'rgba(45,212,191,.1)', border: '1px solid rgba(45,212,191,.3)',
                                    color: BRAND.teal, fontSize: 11, cursor: 'pointer',
                                  }}
                                >✏️ แก้ไข</button>
                                <button
                                  onClick={e => { e.stopPropagation(); setDisbursementModal({ customer: c, focusAdvance: false }); }}
                                  style={{
                                    padding: '3px 10px', borderRadius: 6,
                                    background: c.disbursement?.netDisbursement ? 'rgba(245,158,11,.15)' : 'rgba(245,158,11,.07)',
                                    border: `1px solid ${c.disbursement?.netDisbursement ? 'rgba(245,158,11,.6)' : 'rgba(245,158,11,.25)'}`,
                                    color: BRAND.gold, fontSize: 11, cursor: 'pointer',
                                  }}
                                >💰 เบิกจ่าย</button>
                                {!c.lineUserId && (
                                  <button
                                    onClick={e => { e.stopPropagation(); generateToken(c.id, c.name); }}
                                    style={{
                                      padding: '3px 10px', borderRadius: 6,
                                      background: 'rgba(6,199,85,.1)', border: '1px solid rgba(6,199,85,.3)',
                                      color: BRAND.lineGreen, fontSize: 11, cursor: 'pointer',
                                    }}
                                  >
                                    {lineTokens[c.id]?.loading ? '⏳' : '📲 สร้างรหัส LINE'}
                                  </button>
                                )}
                                <button
                                  onClick={e => { e.stopPropagation(); setCancelConfirm(c); }}
                                  style={{
                                    padding: '3px 10px', borderRadius: 6,
                                    background: 'rgba(239,68,68,.08)', border: '1px solid rgba(239,68,68,.3)',
                                    color: 'var(--ax-c-fca5a5)', fontSize: 11, cursor: 'pointer',
                                  }}
                                >🚫 ยกเลิกสัญญา</button>
                              </div>
                              {(() => {
                                const tk = lineTokens[c.id];
                                if (!tk || tk.loading) return null;
                                if (tk.error) return (
                                  <div style={{ marginTop: 6, fontSize: 11, color: 'var(--ax-c-f87171)', textAlign: 'right' }}>❌ {tk.error}</div>
                                );
                                return (
                                  <div onClick={e => e.stopPropagation()} style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: 'rgba(6,199,85,0.08)', border: '1px solid rgba(6,199,85,0.3)', textAlign: 'right' }}>
                                    <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 4 }}>รหัสลงทะเบียน LINE (หมดอายุ {tk.expiresAt})</div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                                      <span style={{ fontSize: 16, fontWeight: 800, color: BRAND.lineGreen, letterSpacing: 2 }}>{tk.token}</span>
                                      <button
                                        onClick={() => { navigator.clipboard.writeText(tk.token); }}
                                        style={{ padding: '2px 8px', borderRadius: 6, background: 'rgba(6,199,85,.2)', border: '1px solid rgba(6,199,85,.4)', color: 'var(--ax-line-green)', fontSize: 10, cursor: 'pointer' }}
                                      >คัดลอก</button>
                                    </div>
                                    <div style={{ fontSize: 10, color: BRAND.textSec, marginTop: 4 }}>
                                      แจ้งลูกค้าพิมพ์ใน LINE: <strong style={{ color: BRAND.textPri }}>/ลงทะเบียน {tk.token}</strong>
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>
                          </div>

                          {isExp && (
                            <div
                              style={{
                                borderTop: `1px solid ${BRAND.border}`,
                                padding: 16,
                                background: "var(--ax-c-r0-0-0-a200)",
                              }}
                            >
                              {/* ── โฉนดที่ดิน ── */}
                              {c.deeds && c.deeds.length > 0 && (
                                <div style={{ marginBottom: 20 }}>
                                  {/* Header กดได้ */}
                                  <div
                                    onClick={() => setExpandedDeeds(prev => ({ ...prev, [c.id]: !prev[c.id] }))}
                                    style={{
                                      display: "flex", alignItems: "center", justifyContent: "space-between",
                                      padding: "10px 14px",
                                      background: expandedDeeds[c.id] ? "rgba(45,212,191,.1)" : "rgba(45,212,191,.05)",
                                      border: "1px solid rgba(45,212,191,.2)",
                                      borderRadius: expandedDeeds[c.id] ? "10px 10px 0 0" : 10,
                                      cursor: "pointer",
                                      transition: "all .2s",
                                      userSelect: "none",
                                    }}
                                  >
                                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                      <span style={{ fontSize: 15 }}>📜</span>
                                      <span style={{ fontWeight: 600, color: BRAND.textPri, fontSize: 13 }}>
                                        โฉนดที่ดิน
                                      </span>
                                      <span style={{
                                        background: "rgba(45,212,191,.2)", color: BRAND.teal,
                                        fontSize: 10, fontWeight: 700,
                                        padding: "2px 8px", borderRadius: 20,
                                      }}>
                                        {c.deeds.length} แปลง
                                      </span>
                                      {(() => {
                                        const a = customerAssessment(c.deeds);
                                        if (!a.pricedCount) return null;
                                        return (
                                          <span style={{ background: a.complete ? "rgba(45,212,191,.12)" : "rgba(245,158,11,.15)", color: a.complete ? BRAND.teal : "var(--ax-c-fcd34d)", fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 20 }}>
                                            {a.complete ? `ประเมินราชการ ${formatMoney(a.total)} ฿` : `ประเมินราชการ ${a.pricedCount}/${a.count} แปลง`}
                                          </span>
                                        );
                                      })()}
                                      {/* Preview โฉนดแปลงแรก เมื่อยังไม่ขยาย */}
                                      {!expandedDeeds[c.id] && (
                                        <span style={{ fontSize: 11, color: BRAND.textSec }}>
                                          น.ส.4 เลขที่ {c.deeds[0].no} · ต.{c.deeds[0].tambon} {c.deeds[0].amphoe ? `อ.${c.deeds[0].amphoe} ` : ""}จ.{c.deeds[0].province}
                                          {c.deeds.length > 1 ? ` +${c.deeds.length - 1}` : ""}
                                        </span>
                                      )}
                                    </div>
                                    <span style={{
                                      color: BRAND.teal, fontSize: 14, fontWeight: 700,
                                      transform: expandedDeeds[c.id] ? "rotate(180deg)" : "rotate(0deg)",
                                      transition: "transform .25s",
                                      display: "inline-block",
                                    }}>▼</span>
                                  </div>

                                  {/* เนื้อหาโฉนด แสดงเมื่อขยาย */}
                                  {expandedDeeds[c.id] && (
                                    <div style={{
                                      border: "1px solid rgba(45,212,191,.2)",
                                      borderTop: "none",
                                      borderRadius: "0 0 10px 10px",
                                      overflow: "hidden",
                                    }}>
                                      {c.deeds.map((d, idx) => (
                                        <div key={idx} style={{
                                          padding: "12px 14px",
                                          background: idx % 2 === 0 ? "rgba(45,212,191,.03)" : "var(--ax-c-r0-0-0-a150)",
                                          borderTop: idx > 0 ? "1px solid rgba(45,212,191,.1)" : "none",
                                          display: "grid",
                                          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                                          gap: "8px 16px",
                                        }}>
                                          {c.deeds.length > 1 && (
                                            <div style={{ gridColumn: "1 / -1", marginBottom: 4 }}>
                                              <span style={{
                                                fontSize: 10, fontWeight: 700, color: BRAND.teal,
                                                background: "rgba(45,212,191,.15)", padding: "2px 8px", borderRadius: 6,
                                              }}>
                                                แปลงที่ {idx + 1}
                                              </span>
                                            </div>
                                          )}
                                          <div>
                                            <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 2 }}>เลขโฉนด</div>
                                            <div style={{ fontWeight: 700, color: BRAND.teal, fontSize: 14 }}>น.ส.4 เลขที่ {d.no || "-"}</div>
                                          </div>
                                          <div>
                                            <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 2 }}>เนื้อที่</div>
                                            <div style={{ fontWeight: 600, color: BRAND.textPri, fontSize: 13 }}>{d.area || "-"}</div>
                                          </div>
                                          <div>
                                            <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 2 }}>ที่ตั้ง</div>
                                            <div style={{ fontWeight: 600, color: BRAND.textPri, fontSize: 13 }}>
                                              ต.{d.tambon || "-"} อ.{d.amphoe || "-"}
                                              <br />
                                              <span style={{ color: BRAND.textSec, fontSize: 12 }}>จ.{d.province || "-"}</span>
                                            </div>
                                          </div>
                                          <div>
                                            <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 2 }}>หน้าสำรวจ / เลขที่ดิน</div>
                                            <div style={{ fontWeight: 600, color: BRAND.textPri, fontSize: 12 }}>
                                              {d.surveyPage || "-"} / {d.landNo || "-"}
                                            </div>
                                          </div>
                                          <div>
                                            <div style={{ fontSize: 10, color: BRAND.textSec, marginBottom: 2 }}>ระวาง</div>
                                            <div style={{ fontWeight: 600, color: BRAND.textPri, fontSize: 12, fontFamily: "monospace" }}>
                                              {d.mapRef || "-"}
                                            </div>
                                          </div>
                                          <DeedAssessmentEditor customer={c} deed={d} index={idx} onSave={updateCustomerDeed} />
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* ── ข้อมูล Notice (เฉพาะขายฝาก) ── */}
                              {c.type === "ขายฝาก" && (() => {
                                const daysLeft = c.contractDiff;
                                const timing = !Number.isFinite(daysLeft)
                                  ? { color: BRAND.textSec, bg: "rgba(100,116,139,.06)", border: "rgba(100,116,139,.3)", title: "ยังไม่ได้ระบุวันครบกำหนดไถ่", detail: "กรอกวันครบกำหนดสัญญาก่อนสร้างร่างหนังสือ" }
                                  : daysLeft > 180
                                    ? { color: "var(--ax-c-93c5fd)", bg: "rgba(59,130,246,.06)", border: "rgba(59,130,246,.3)", title: `ครบกำหนดไถ่ใน ${daysLeft} วัน`, detail: "ยังไม่ถึงช่วงส่งหนังสือตามกำหนด สามารถร่างเพื่อตรวจสอบล่วงหน้าได้" }
                                    : daysLeft >= 90
                                      ? { color: "var(--ax-c-6ee7b7)", bg: "rgba(16,185,129,.06)", border: "rgba(16,185,129,.3)", title: `อยู่ในช่วงส่งหนังสือ เหลือ ${daysLeft} วัน`, detail: "ช่วงแจ้งล่วงหน้า 3-6 เดือน ตามข้อมูลแม่แบบของระบบ" }
                                      : daysLeft >= 0
                                        ? { color: "var(--ax-c-fca5a5)", bg: "rgba(239,68,68,.06)", border: "rgba(239,68,68,.3)", title: `ใกล้ครบกำหนดไถ่ เหลือ ${daysLeft} วัน`, detail: "เหลือน้อยกว่า 3 เดือน ควรตรวจสอบการส่งหนังสือและข้อกฎหมายทันที" }
                                        : { color: "var(--ax-c-fca5a5)", bg: "rgba(239,68,68,.06)", border: "rgba(239,68,68,.3)", title: `พ้นวันครบกำหนดไถ่ ${Math.abs(daysLeft)} วัน`, detail: "ร่างเอกสารได้ แต่ควรให้ผู้เชี่ยวชาญตรวจสอบสถานะสิทธิและกำหนดเวลา" };
                                return (
                                  <div style={{ marginBottom: 16 }}>
                                    <CustomerExtraInfoSection
                                      customer={c}
                                      extraInfoMap={customerExtraInfo}
                                      onUpdate={updateCustomerExtraInfo}
                                    />
                                    <div style={{
                                      padding: "12px 14px", borderRadius: 8, marginBottom: 8,
                                      background: timing.bg, border: `1px solid ${timing.border}`,
                                    }}>
                                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                                        <div>
                                          <div style={{ fontWeight: 700, color: timing.color, fontSize: 13 }}>
                                            {timing.title}
                                          </div>
                                          <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 2 }}>
                                            {timing.detail}
                                          </div>
                                        </div>
                                        <button
                                          onClick={() => printNotice(c, customerExtraInfo[c.id] || {})}
                                          style={{
                                            padding: "8px 16px", borderRadius: 7, cursor: "pointer",
                                            background: BRAND.teal, border: "none", color: "var(--ax-c-062723)",
                                            fontWeight: 700, fontSize: 12, whiteSpace: "nowrap",
                                          }}
                                        >
                                          ร่างหนังสือแจ้งกำหนดไถ่
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* ── LINE User ID รายลูกค้า ── */}
                              <CustomerLineIdSection
                                customer={c}
                                customerLineIds={customerLineIds}
                                savedUserIds={savedUserIds}
                                onUpdate={updateCustomerLineId}
                              />

                              {/* ── เอกสารของสัญญา (ไฟล์สแกนใน bucket ปิด · 10 ธ.ค. 2569) ── */}
                              <ContractDocsPanel customer={c} />

                              {c.disbursement?.advanceTreatment === 'before_schedule' && c.disbursement.advanceMonths > 0 && !c.disbursement.netDisbursement && (
                                <div style={{ marginBottom: 12, padding: '9px 12px', border: '1px solid rgba(245,158,11,.25)', borderRadius: 7, color: BRAND.gold, fontSize: 11 }}>
                                  หักล่วงหน้าวันทำสัญญา {c.disbursement.advanceMonths} เดือน · {Number(c.disbursement.advanceTotal || 0).toLocaleString('th-TH')} บาท · ไม่รวมใน {c.payments.length} งวดที่ยังต้องชำระ
                                </div>
                              )}
                              {/* ── สรุปการเบิกจ่าย ── */}
                              {c.disbursement?.netDisbursement > 0 && (
                                <div style={{ marginBottom: 16, padding: '12px 14px', background: 'rgba(245,158,11,.06)', border: '1px solid rgba(245,158,11,.25)', borderRadius: 10 }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                    <div style={{ fontSize: 12, fontWeight: 700, color: BRAND.gold }}>💰 สรุปการเบิกจ่าย</div>
                                    <button onClick={e => { e.stopPropagation(); setDisbursementModal({ customer: c, focusAdvance: false }); }} style={{ fontSize: 10, padding: '2px 8px', borderRadius: 5, border: '1px solid rgba(245,158,11,.4)', background: 'transparent', color: BRAND.gold, cursor: 'pointer' }}>แก้ไข</button>
                                  </div>
                                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 16px', fontSize: 12 }}>
                                    {[
                                      ['วงเงินอนุมัติ', c.disbursement.approvedAmount, BRAND.textPri],
                                      c.disbursement.existingDebts?.length > 0 && ['ทุนเก่า', -c.disbursement.existingDebts.reduce((s, d) => s + (d.amount || 0), 0), 'var(--ax-c-fca5a5)'],
                                      c.disbursement.advanceTotal > 0 && ['หักล่วงหน้าวันทำสัญญา', -c.disbursement.advanceTotal, 'var(--ax-c-fca5a5)'],
                                      c.disbursement.externalBrokerAmount > 0 && ['ค่านายหน้าภายนอก', -c.disbursement.externalBrokerAmount, 'var(--ax-c-fca5a5)'],
                                      c.disbursement.companyFeeAmount > 0 && ['ค่านายหน้าบริษัท', c.disbursement.companyFeeAmount, BRAND.gold],
                                    ].filter(Boolean).map(([label, val, color]) => (
                                      <React.Fragment key={label}>
                                        <span style={{ color: BRAND.textSec }}>{label}</span>
                                        <span style={{ color, fontWeight: 600, textAlign: 'right' }}>{(val < 0 ? '−' : '') + Math.abs(val).toLocaleString('th-TH')}</span>
                                      </React.Fragment>
                                    ))}
                                  </div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(245,158,11,.2)', fontSize: 13, fontWeight: 800 }}>
                                    <span style={{ color: BRAND.textPri }}>ยอดสุทธิตามรายการที่กรอก</span>
                                    <span style={{ color: BRAND.teal }}>{c.disbursement.netDisbursement.toLocaleString('th-TH')} ฿</span>
                                  </div>
                                  {c.disbursement.advanceMonths > 0 && (
                                    <div style={{ color: BRAND.textSec, fontSize: 11, marginTop: 7 }}>
                                      หักล่วงหน้า {c.disbursement.advanceMonths} เดือน{c.disbursement.advanceDeductedAt ? ` · วันที่ ${formatThai(c.disbursement.advanceDeductedAt)}` : ''} · {c.disbursement.advanceTreatment === 'before_schedule' ? `ไม่รวมใน ${c.payments.length} งวดที่ยังต้องชำระ` : 'ยังไม่ได้ยืนยันว่าอยู่ในตารางชำระหรือไม่'}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* ── Detail Tabs ── */}
                              <div style={{ display: "flex", gap: 6, marginBottom: 14, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                  <button
                                    onClick={e => { e.stopPropagation(); setDetailTabs(prev => ({ ...prev, [c.id]: 'schedule' })); }}
                                    style={{ padding: "5px 14px", borderRadius: 20, fontSize: 12, fontWeight: 600, cursor: "pointer", background: (detailTabs[c.id] || 'schedule') === 'schedule' ? "rgba(45,212,191,.2)" : "transparent", border: (detailTabs[c.id] || 'schedule') === 'schedule' ? "1px solid rgba(45,212,191,.5)" : `1px solid ${BRAND.border}`, color: (detailTabs[c.id] || 'schedule') === 'schedule' ? BRAND.teal : BRAND.textSec }}
                                  >📅 ตารางชำระ</button>
                                  <button
                                    onClick={e => { e.stopPropagation(); setDetailTabs(prev => ({ ...prev, [c.id]: 'topup' })); }}
                                    style={{ padding: "5px 14px", borderRadius: 20, fontSize: 12, fontWeight: 600, cursor: "pointer", background: (detailTabs[c.id] || 'schedule') === 'topup' ? "rgba(245,158,11,.2)" : "transparent", border: (detailTabs[c.id] || 'schedule') === 'topup' ? "1px solid rgba(245,158,11,.5)" : `1px solid ${BRAND.border}`, color: (detailTabs[c.id] || 'schedule') === 'topup' ? BRAND.gold : BRAND.textSec }}
                                  >💵 วงเงินเพิ่ม{(customerTopups[c.id] || []).length > 0 ? ` (${(customerTopups[c.id] || []).length})` : ""}</button>
                                </div>
                                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                  {(detailTabs[c.id] || 'schedule') === 'schedule' && (
                                    <>
                                      <button onClick={e => { e.stopPropagation(); setDisbursementModal({ customer: c, focusAdvance: true }); }} title="บันทึกจำนวนเดือนและวันที่หักจากยอดเบิกจ่ายก่อนตารางชำระ"
                                        style={{ padding: "5px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700, cursor: "pointer", background: "rgba(22,163,74,.15)", border: "1px solid rgba(74,222,128,.4)", color: "var(--ax-c-86efac)" }}>
                                        หักชำระล่วงหน้า
                                      </button>
                                      <button onClick={e => { e.stopPropagation(); setAdvancePaymentModal(c); }}
                                        style={{ padding: "5px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700, cursor: "pointer", background: "rgba(45,212,191,.15)", border: "1px solid rgba(45,212,191,.4)", color: BRAND.teal }}>
                                        💰 ชำระงวดล่วงหน้า
                                      </button>
                                      <button onClick={e => { e.stopPropagation(); setRenewModal(c); }}
                                        style={{ padding: "5px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700, cursor: "pointer", background: "rgba(245,158,11,.15)", border: "1px solid rgba(245,158,11,.4)", color: BRAND.gold }}>
                                        🔄 ต่ออายุ
                                      </button>
                                    </>
                                  )}
                                  {(detailTabs[c.id] || 'schedule') === 'topup' && (
                                    <button onClick={e => { e.stopPropagation(); setTopupModal(c); }}
                                      style={{ padding: "5px 12px", borderRadius: 20, fontSize: 11, fontWeight: 700, cursor: "pointer", background: "rgba(245,158,11,.15)", border: "1px solid rgba(245,158,11,.4)", color: BRAND.gold }}>
                                      ➕ เพิ่มวงเงิน
                                    </button>
                                  )}
                                </div>
                              </div>
                              {/* รวมยอดดอกเบี้ยที่เก็บแล้วของลูกค้ารายนี้ (เห็นทั้งสองแท็บ) — เจ้าของขอ 17 ธ.ค. 2569 */}
                              <CollectedSummary customer={c} paymentRecords={paymentRecords} paymentAdditions={paymentAdditions} />
                              {(detailTabs[c.id] || 'schedule') === 'schedule' && (
                              <div
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 8,
                                }}
                              >
                                {upfrontEntries.length > 0 && (
                                  <>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 11, color: 'var(--ax-c-86efac)', fontWeight: 700 }}>
                                      <span>ค่าตอบแทนหักล่วงหน้าก่อนตารางชำระ</span>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <span>รวม {formatMoney(c.disbursement.advanceTotal)} ฿</span>
                                        <button onClick={e => { e.stopPropagation(); setDisbursementModal({ customer: c, focusAdvance: true }); }} title="แก้ไขวันที่และจำนวนเดือนที่หักล่วงหน้า" style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid rgba(74,222,128,.45)', background: 'transparent', color: 'var(--ax-c-86efac)', fontSize: 10, cursor: 'pointer' }}>แก้ไข</button>
                                      </div>
                                    </div>
                                    {upfrontEntries.map(entry => (
                                      <div key={`upfront-${entry.index}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '10px 14px', background: 'rgba(22,163,74,.10)', border: '1px solid rgba(74,222,128,.35)', borderRadius: 8 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                                          <span style={{ width: 28, height: 28, borderRadius: '50%', background: 'rgba(74,222,128,.18)', color: 'var(--ax-c-86efac)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 13, fontWeight: 700 }}>✓</span>
                                          <div>
                                            <div style={{ fontSize: 13, fontWeight: 700, color: BRAND.textPri }}>หักชำระล่วงหน้า งวดที่ {entry.index}</div>
                                            <div style={{ fontSize: 11, color: BRAND.textSec }}>{entry.deductedAt ? `วันที่รับ/หัก ${formatThai(entry.deductedAt)}` : 'วันที่รับ/หักยังไม่ระบุ'} · ก่อนตารางชำระปกติ{c.payments.length > 0 ? ` (ไม่รวมในงวดที่ 1–${c.payments.length})` : ''}</div>
                                          </div>
                                        </div>
                                        <div style={{ textAlign: 'right' }}>
                                          <div style={{ fontSize: 10, color: 'var(--ax-c-86efac)' }}>หักจากยอดเบิกจ่ายแล้ว</div>
                                          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ax-c-86efac)' }}>{formatMoney(entry.amount)} ฿</div>
                                        </div>
                                      </div>
                                    ))}
                                  </>
                                )}
                                {c.payments.map((p, pIdx) => {
                                  const isLastPayment = pIdx === c.payments.length - 1;
                                  const pSt = P_STATUS[p.status];
                                  // ข้อความเดียวต่อ "ลูกค้า + วัน" (งวดหลักทุกงวด + วงเงินเพิ่มที่ครบวันนั้น) · งวดแรกของวันถือปุ่มส่ง LINE
                                  const group = p.status === "paid" ? null : paymentGroupOf(c, p.dateStr, p.diff);
                                  const inGroup = !group || group.mains.some((m) => m.installment === p.installment); // ไม่อยู่ = ส่วนที่ขาดที่ยังทวงไม่ได้
                                  const groupLeader = group?.mains[0];
                                  const isGroupLeader = Boolean(group) && inGroup && groupLeader.installment === p.installment;
                                  const bundled = Boolean(group) && group.mains.length + group.extras.length > 1;
                                  // บรรทัดนับถอยหลัง/วันที่ชำระ แบบเดียวกับตารางวงเงินเพิ่ม (ป้ายสถานะบอกแค่ "รอชำระ" ไม่บอกว่าอีกกี่วัน)
                                  const countdown = p.status === "paid"
                                    ? (p.record?.paidDate ? `ชำระเมื่อ ${formatThai(p.record.paidDate)}` : "")
                                    : p.diff === 0 ? "วันนี้!" : p.diff > 0 ? `อีก ${p.diff} วัน` : `เกิน ${Math.abs(p.diff)} วัน`;
                                  const msg = !group
                                    ? msgPayment(c, p, p.status === "today" ? "due" : "early")
                                    : inGroup ? msgPaymentGroup(c, group, messageTypeFor(p.diff)) : "";
                                  return (
                                    <div
                                      key={p.installment}
                                      style={{
                                        display: "flex",
                                        flexDirection: "column",
                                        padding: "10px 14px",
                                        background: pSt.bg,
                                        borderRadius: 10,
                                        border: `1px solid ${withAlpha(pSt.border, '40')}`,
                                        gap: 8,
                                      }}
                                    >
                                      {/* แถวบน: วงกลม + ชื่องวด | ปุ่มต่างๆ */}
                                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                                      <div
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          gap: 10,
                                        }}
                                      >
                                        <span
                                          style={{
                                            width: 28,
                                            height: 28,
                                            borderRadius: "50%",
                                            background: withAlpha(pSt.border, '30'),
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            fontWeight: 700,
                                            fontSize: 12,
                                            color: pSt.text,
                                          }}
                                        >
                                          {p.installment}
                                        </span>
                                        <div>
                                          <div
                                            style={{
                                              fontWeight: 600,
                                              color: BRAND.textPri,
                                              fontSize: 13,
                                            }}
                                          >
                                            งวดที่ {p.installment}
                                          </div>
                                          <div style={{ fontSize: 11, color: BRAND.textSec }}>
                                            {formatThai(p.dateStr)}
                                          </div>
                                          {p.postponedFrom && (
                                            <div style={{ fontSize: 10, color: "var(--ax-c-fb923c)", marginTop: 1 }}>
                                              เลื่อนจาก {formatThai(p.postponedFrom)}
                                            </div>
                                          )}
                                          {countdown && (
                                            <div style={{ fontSize: 10, color: pSt.text, marginTop: 1 }}>{countdown}</div>
                                          )}
                                        </div>
                                      </div>
                                      <div
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          gap: 6,
                                        }}
                                      >
                                        <span
                                          style={{
                                            padding: "3px 10px",
                                            borderRadius: 20,
                                            border: `1px solid ${pSt.border}`,
                                            color: pSt.text,
                                            fontSize: 10,
                                            fontWeight: 600,
                                          }}
                                        >
                                          {pSt.label}
                                        </span>
                                        {/* ปุ่มบันทึกสลิป */}
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSlipModal({ customer: c, payment: p });
                                          }}
                                          className="btn"
                                          style={{
                                            padding: "3px 8px", borderRadius: 7, fontSize: 10,
                                            border: p.record
                                              ? "1px solid rgba(34,197,94,.4)"
                                              : "1px solid rgba(45,212,191,.3)",
                                            background: p.record
                                              ? "rgba(34,197,94,.12)"
                                              : "rgba(45,212,191,.08)",
                                            color: p.record ? "var(--ax-c-86efac)" : BRAND.teal,
                                          }}
                                        >
                                          {p.record ? "🧾 ดูสลิป" : "💳 บันทึก"}
                                        </button>
                                        {/* ปุ่มเลื่อนนัดชำระ (เฉพาะยังไม่ชำระ) */}
                                        {p.status !== "paid" && (
                                          <button
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setPostponeModal({ customer: c, payment: p });
                                            }}
                                            className="btn"
                                            style={{
                                              padding: "3px 8px", borderRadius: 7, fontSize: 10,
                                              border: p.postponedFrom
                                                ? "1px solid rgba(251,146,60,.6)"
                                                : "1px solid rgba(251,146,60,.3)",
                                              background: p.postponedFrom
                                                ? "rgba(251,146,60,.18)"
                                                : "rgba(251,146,60,.07)",
                                              color: "var(--ax-c-fb923c)",
                                            }}
                                          >
                                            {p.postponedFrom ? "🔄 เลื่อนแล้ว" : "📅 เลื่อน"}
                                          </button>
                                        )}
                                        {(p.status === "today" ||
                                          p.status === "soon") && (isGroupLeader ? (
                                          <LineButton
                                            message={msg}
                                            type="payment"
                                            label={bundled ? "ส่งยอดรวม LINE" : "ส่ง LINE"}
                                            compact
                                            onSend={(ok) =>
                                              handleLineSend(ok, c.name)
                                            }
                                            destinationId={c.lineUserId || customerLineIds[c.id] || ''}
                                          />
                                        ) : inGroup ? (
                                          <span style={{ fontSize: 10, color: BRAND.teal }}>รวมส่งกับงวด {groupLeader.installment}</span>
                                        ) : (
                                          <span style={{ fontSize: 10, color: "var(--ax-c-fca5a5)" }}>ยังทวงส่วนที่ขาดไม่ได้</span>
                                        ))}
                                        {msg && <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            copy(msg);
                                          }}
                                          className="btn"
                                          style={{
                                            padding: "3px 8px",
                                            borderRadius: 7,
                                            border: "1px solid rgba(245,158,11,.3)",
                                            background: "rgba(245,158,11,.08)",
                                            color: "var(--ax-c-f59e0b)",
                                            fontSize: 10,
                                          }}
                                        >
                                          📋
                                        </button>}
                                        <a
                                          href={gcalPayment(c, p, false)}
                                          target="_blank"
                                          rel="noreferrer"
                                          style={{
                                            padding: "3px 8px",
                                            borderRadius: 7,
                                            border: "1px solid rgba(56,189,248,.3)",
                                            background: "rgba(56,189,248,.08)",
                                            color: "var(--ax-c-38bdf8)",
                                            fontSize: 10,
                                            textDecoration: "none",
                                          }}
                                          className="btn"
                                        >
                                          📅
                                        </a>
                                      </div>
                                      </div>{/* /แถวบน */}
                                      {/* แสดงข้อมูลสลิปถ้าชำระแล้ว */}
                                      {p.record && (
                                        <div style={{
                                          marginTop: 6, padding: "6px 10px",
                                          background: "rgba(34,197,94,.06)",
                                          border: "1px solid rgba(34,197,94,.2)",
                                          borderRadius: 7, fontSize: 11,
                                          display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap",
                                        }}>
                                          <span style={{ color: p.balance?.state === "partial" ? "var(--ax-c-fde68a)" : "var(--ax-c-86efac)" }}>{p.balance?.state === "partial" ? "ชำระครั้งแรก" : "✓ ชำระ"} {(p.record.amountPaid||0).toLocaleString("th-TH")} บาท</span>
                                          <span style={{ color: BRAND.textSec }}>วันที่ {formatThai(p.record.paidDate)}</span>
                                          {p.record.note && <span style={{ color: BRAND.textSec }}>| {p.record.note}</span>}
                                          {(p.record.slipUrl || p.record.slipImage) && (
                                            <button onClick={() => {
                                              const src = p.record.slipUrl || p.record.slipImage;
                                              if (p.record.slipUrl) {
                                                window.open(src, "_blank");
                                              } else {
                                                const win = window.open('', '_blank', 'width=500,height=700');
                                                win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>สลิป</title><style>body{margin:0;background:#111;display:flex;align-items:center;justify-content:center;min-height:100vh;}img{max-width:100%;max-height:100vh;border-radius:8px;}</style></head><body><img src="${src}" alt="slip"/></body></html>`);
                                                win.document.close();
                                              }
                                            }}
                                              style={{ background: "none", border: "none", color: BRAND.teal, fontSize: 11, cursor: "pointer", padding: 0 }}>
                                              🖼️ ดูสลิป
                                            </button>
                                          )}
                                        </div>
                                      )}
                                      {/* จ่ายไม่ครบ: ยอดที่ยังขาด + ชำระเพิ่ม/ยกเว้น · ประวัติชำระเพิ่มของงวด */}
                                      <InstallmentBalance
                                        balance={p.balance}
                                        additions={p.additions}
                                        availability={additionsState}
                                        onAddPayment={() => openAdditionModal({ customer: c, payment: p })}
                                        onWaive={() => waiveRemainder(c, p)}
                                        onVoid={voidAddition}
                                      />

                                      {/* ปุ่มปิดสัญญา — แสดงใต้งวดสุดท้าย */}
                                      {isLastPayment && (
                                        <div style={{ display: "flex", justifyContent: "flex-end" }}>
                                          {c.isClosed ? (
                                            <button
                                              onClick={(e) => { e.stopPropagation(); reopenContract(c); }}
                                              className="btn"
                                              style={{
                                                padding: '3px 8px', borderRadius: 7, fontSize: 10,
                                                background: 'rgba(45,212,191,0.12)', border: '1px solid rgba(45,212,191,0.4)',
                                                color: 'var(--ax-c-2dd4bf)', fontWeight: 700, cursor: 'pointer',
                                              }}
                                            >
                                              🔓 เปิดสัญญา
                                            </button>
                                          ) : (
                                            <button
                                              onClick={(e) => { e.stopPropagation(); closeContract(c, partialAlerts.filter((a) => a.c.id === c.id), additionsKnown); }}
                                              className="btn"
                                              style={{
                                                padding: '3px 8px', borderRadius: 7, fontSize: 10,
                                                background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.4)',
                                                color: 'var(--ax-c-fca5a5)', fontWeight: 700, cursor: 'pointer',
                                              }}
                                            >
                                              🔒 ปิดสัญญา
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                              )}
                              {/* ── วงเงินเพิ่ม Tab ── */}
                              {(detailTabs[c.id] || 'schedule') === 'topup' && (
                                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                                  {(customerTopups[c.id] || []).length === 0 ? (
                                    <div style={{ textAlign: "center", padding: "28px 0", color: BRAND.textMut, fontSize: 13 }}>
                                      <div style={{ fontSize: 28, marginBottom: 8 }}>💵</div>
                                      ยังไม่มีการเพิ่มวงเงิน
                                      <div style={{ fontSize: 11, marginTop: 4 }}>กดปุ่ม ➕ เพิ่มวงเงิน เพื่อบันทึกสัญญาเพิ่มวงเงิน</div>
                                    </div>
                                  ) : (customerTopups[c.id] || []).map(topup => {
                                    const tPays = topupPaymentsWithStatus(topup, c.id, today, additionIndex, additionsKnown);
                                    const paidCount = tPays.filter(tp => tp.status === 'paid').length;
                                    // งวดค้างที่ใกล้ถึงกำหนดที่สุด (ไม่ใช่งวดแรกตามลำดับ) เพราะการเลื่อนนัดอาจทำให้วันที่ไม่เรียงตามเลขงวด
                                    // งวดที่จ่ายไม่ครบยังนับเป็นค้าง (ยอดในข้อความ = ส่วนที่ยังขาด)
                                    const unpaidTopupPays = tPays.filter(tp => tp.status !== 'paid');
                                    const nextOutstanding = nearestDue(unpaidTopupPays);
                                    // งวดค้างอื่นที่ครบวันเดียวกัน (เช่น เลื่อนงวดก่อนหน้ามาชนงวดถัดไป) → แสดงยอดรวมให้ตรงกับที่ cron LINE ส่ง
                                    const sameDayUnpaid = nextOutstanding ? unpaidTopupPays.filter(tp => tp.dateStr === nextOutstanding.dateStr) : [];
                                    const alertType = !nextOutstanding || nextOutstanding.diff > 7
                                      ? null
                                      : nextOutstanding.diff < 0
                                        ? "overdue"
                                        : nextOutstanding.diff === 0
                                          ? "due"
                                          : "early";
                                    // ข้อความเดียวต่อ "ลูกค้า + วัน" (งวดหลัก + วงเงินเพิ่มทุกวงเงินที่ครบวันนั้น): ส่งจากแถวงวดหลักถ้าแถวนั้นมีปุ่มส่ง (ครบวันนี้/ใกล้ครบ)
                                    // ไม่มีก็ส่งจากวงเงินเพิ่มรายการแรกที่มีงวดค้างวันนั้น · รายการอื่นบอกว่ารวมส่งกับรายการไหน
                                    const dayGroup = alertType ? paymentGroupOf(c, nextOutstanding.dateStr, nextOutstanding.diff) : null;
                                    const ownInGroup = Boolean(dayGroup) && dayGroup.extras.some(e => e.topup.id === topup.id && e.payment.installment === nextOutstanding.installment); // ไม่อยู่ = ส่วนที่ขาดที่ยังทวงไม่ได้
                                    const matchingMain = dayGroup?.mains.find(p => p.status === 'today' || p.status === 'soon') || null;
                                    // ผู้ส่งในกลุ่มวงเงินเพิ่ม = วงเงินเพิ่มรายการแรกที่การ์ดของมันแสดงวันเดียวกันนี้ (การ์ดอื่นอาจแสดงงวดที่ใกล้กว่าซึ่งเป็นคนละวัน)
                                    const showsThisDate = (t) => t.id === topup.id || nearestDue(topupPaymentsWithStatus(t, c.id, today, additionIndex, additionsKnown).filter(tp => tp.status !== 'paid'))?.dateStr === nextOutstanding.dateStr;
                                    const leadTopup = dayGroup && !matchingMain ? dayGroup.extras.map(e => e.topup).find(showsThisDate) || null : null;
                                    const sendsHere = Boolean(dayGroup) && !matchingMain && leadTopup?.id === topup.id;
                                    const dayHasOthers = Boolean(dayGroup) && (dayGroup.mains.length > 0 || dayGroup.extras.some(e => e.topup.id !== topup.id));
                                    const alertMessage = dayGroup && (dayGroup.mains.length || dayGroup.extras.length) ? msgPaymentGroup(c, dayGroup, alertType) : "";
                                    const alertTone = alertType === "overdue" || alertType === "due"
                                      ? { color: "var(--ax-c-fca5a5)", background: "rgba(239,68,68,.08)", border: "rgba(239,68,68,.4)" }
                                      : { color: "var(--ax-c-fde68a)", background: "rgba(245,158,11,.08)", border: "rgba(245,158,11,.4)" };
                                    return (
                                      <div key={topup.id} style={{ border: "1px solid rgba(245,158,11,.25)", borderRadius: 12, overflow: "hidden" }}>
                                        {/* Topup Header */}
                                        <div style={{ padding: "12px 14px", background: "rgba(245,158,11,.06)", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                                          <div style={{ flex: 1, minWidth: 0 }}>
                                            <div style={{ fontWeight: 700, fontSize: 14, color: BRAND.gold }}>
                                              💵 เพิ่มวงเงิน +{formatMoney(topup.topupAmount)} ฿
                                            </div>
                                            <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 2 }}>
                                              วันที่: {formatThai(topup.topupDate)}{topup.approvedBy ? ` • อนุมัติโดย: ${topup.approvedBy}` : ""}
                                            </div>
                                            <div style={{ fontSize: 12, marginTop: 4, display: "flex", gap: 12, flexWrap: "wrap" }}>
                                              <span style={{ color: BRAND.textSec }}>วงเงินรวม: <span style={{ color: BRAND.textPri, fontWeight: 700 }}>{formatMoney(topup.totalPrincipal)} ฿</span></span>
                                              <span style={{ color: BRAND.textSec }}>ดอกเบี้ย/งวด: <span style={{ color: BRAND.gold, fontWeight: 700 }}>{formatMoney(topup.interestAmount)} ฿/{topup.freq}</span></span>
                                              {interestRateOf(topup.interestAmount, topup.freq, topup.topupAmount) && (
                                                <span style={{ color: 'var(--ax-c-94a3b8)' }}>อัตรา: <span style={{ color: BRAND.textPri, fontWeight: 700 }}>{rateText(interestRateOf(topup.interestAmount, topup.freq, topup.topupAmount))}</span></span>
                                              )}
                                            </div>
                                            {topup.reason && <div style={{ fontSize: 11, color: BRAND.textMut, marginTop: 2 }}>เหตุผล: {topup.reason}</div>}
                                            <div style={{ fontSize: 11, color: BRAND.textSec, marginTop: 4 }}>ชำระแล้ว {paidCount}/{tPays.length} งวด</div>
                                          </div>
                                          <button
                                            onClick={e => { e.stopPropagation(); handleDeleteTopup(topup.id, c.id); }}
                                            style={{ padding: "3px 8px", borderRadius: 6, background: "rgba(239,68,68,.08)", border: "1px solid rgba(239,68,68,.3)", color: "var(--ax-c-fca5a5)", fontSize: 10, cursor: "pointer", flexShrink: 0, marginLeft: 8 }}
                                          >🗑️ ลบ</button>
                                        </div>
                                        {alertType && (
                                          <div style={{
                                            margin: "10px 14px 0", padding: "10px 12px", borderRadius: 8,
                                            background: alertTone.background, border: `1px solid ${alertTone.border}`,
                                            display: "flex", alignItems: "center", justifyContent: "space-between",
                                            gap: 10, flexWrap: "wrap",
                                          }}>
                                            <div style={{ minWidth: 0 }}>
                                              <div style={{ color: alertTone.color, fontSize: 12, fontWeight: 700 }}>
                                                {alertType === "overdue"
                                                  ? `เกินกำหนดชำระวงเงินเพิ่มงวดที่ ${nextOutstanding.installment} แล้ว ${Math.abs(nextOutstanding.diff)} วัน`
                                                  : alertType === "due"
                                                    ? `วันนี้ครบกำหนดชำระวงเงินเพิ่มงวดที่ ${nextOutstanding.installment}`
                                                    : `แจ้งเตือนล่วงหน้า: วงเงินเพิ่มงวดที่ ${nextOutstanding.installment} ครบกำหนดในอีก ${nextOutstanding.diff} วัน`}
                                              </div>
                                              <div style={{ color: BRAND.textSec, fontSize: 11, marginTop: 2 }}>
                                                กำหนด {formatThai(nextOutstanding.dateStr)}
                                                {nextOutstanding.postponedFrom && <span style={{ color: "var(--ax-c-fb923c)", marginLeft: 6 }}>(เลื่อนจาก {formatThai(nextOutstanding.postponedFrom)})</span>}
                                                {" · "}ยอดชำระ {formatMoney(sameDayUnpaid.reduce((sum, tp) => sum + amountDue(topup.interestAmount, tp.balance), 0))} บาท
                                                {sameDayUnpaid.some(tp => tp.balance?.state === "partial") && <span style={{ color: "var(--ax-c-fde68a)", marginLeft: 6 }}>(ส่วนที่ยังขาด)</span>}
                                                {sameDayUnpaid.length > 1 && <span style={{ color: BRAND.gold, marginLeft: 6 }}>(งวดที่ {sameDayUnpaid.map(tp => tp.installment).join(", ")} ครบวันเดียวกัน)</span>}
                                                {dayHasOthers && <span style={{ color: BRAND.textSec, marginLeft: 6 }}>· รวมทั้งวัน {formatMoney(groupTotal(c.amount, dayGroup))} บาท</span>}
                                              </div>
                                            </div>
                                            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                                              {sendsHere && <LineButton
                                                message={alertMessage}
                                                type="payment"
                                                compact
                                                onSend={(ok) => handleLineSend(ok, c.name)}
                                                destinationId={c.lineUserId || customerLineIds[c.id] || ''}
                                              />}
                                              {!ownInGroup && <span style={{ fontSize: 11, color: "var(--ax-c-fca5a5)" }}>ยังทวงส่วนที่ขาดไม่ได้ (รอรันไฟล์ SQL)</span>}
                                              {ownInGroup && matchingMain && <span style={{ fontSize: 11, color: BRAND.teal }}>รวมส่งกับงวดหลัก {matchingMain.installment}</span>}
                                              {ownInGroup && !matchingMain && !sendsHere && leadTopup && <span style={{ fontSize: 11, color: BRAND.teal }}>รวมส่งกับวงเงินเพิ่ม +{formatMoney(leadTopup.topupAmount)} ฿</span>}
                                              {alertMessage && <button
                                                type="button"
                                                title="คัดลอกข้อความแจ้งเตือน"
                                                onClick={(event) => { event.stopPropagation(); copy(alertMessage); }}
                                                style={{ padding: "4px 9px", borderRadius: 6, border: "1px solid rgba(245,158,11,.35)", background: "rgba(245,158,11,.08)", color: BRAND.gold, cursor: "pointer" }}
                                              >📋</button>}
                                              <a
                                                href={gcalTopupPayment(c, topup, nextOutstanding, false)}
                                                target="_blank"
                                                rel="noreferrer"
                                                title="เพิ่มวันครบกำหนดลง Google Calendar"
                                                onClick={event => event.stopPropagation()}
                                                style={{ padding: "4px 9px", borderRadius: 6, border: "1px solid rgba(56,189,248,.35)", background: "rgba(56,189,248,.08)", color: "var(--ax-c-38bdf8)", textDecoration: "none" }}
                                              >📅</a>
                                            </div>
                                          </div>
                                        )}
                                        {/* Topup Payment Schedule */}
                                        <div style={{ padding: "10px 14px", display: "flex", flexDirection: "column", gap: 6 }}>
                                          <div style={{ fontSize: 11, fontWeight: 600, color: BRAND.textSec, marginBottom: 2 }}>
                                            📅 ตารางชำระส่วนเพิ่ม ({tPays.length} งวด)
                                          </div>
                                          {tPays.map(tp => {
                                            const pSt = P_STATUS[tp.status];
                                            return (
                                              <div key={tp.installment} style={{ display: "flex", flexDirection: "column", gap: 6, padding: "8px 10px", background: pSt.bg, borderRadius: 8, border: `1px solid ${withAlpha(pSt.border, '40')}` }}>
                                                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                                  <span style={{ width: 24, height: 24, borderRadius: "50%", background: withAlpha(pSt.border, '30'), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700, color: pSt.text, flexShrink: 0 }}>
                                                    {tp.installment}
                                                  </span>
                                                  <div>
                                                    <div style={{ fontSize: 12, fontWeight: 600, color: pSt.text }}>งวดที่ {tp.installment}</div>
                                                    <div style={{ fontSize: 11, color: BRAND.textSec }}>{formatThai(tp.dateStr)}</div>
                                                    {tp.postponedFrom && (
                                                      <div style={{ fontSize: 10, color: "var(--ax-c-fb923c)", marginTop: 1 }}>เลื่อนจาก {formatThai(tp.postponedFrom)}</div>
                                                    )}
                                                    <div style={{ fontSize: 10, color: pSt.text, marginTop: 1 }}>
                                                      {tp.status === "paid"
                                                        ? "ชำระแล้ว ✓"
                                                        : `${tp.balance?.state === "partial" ? "ชำระไม่ครบ · " : ""}${tp.diff === 0
                                                          ? "วันนี้!"
                                                          : tp.diff > 0
                                                          ? `อีก ${tp.diff} วัน`
                                                          : `เกิน ${Math.abs(tp.diff)} วัน`}`}
                                                    </div>
                                                  </div>
                                                </div>
                                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                                  {/* ปุ่มเลื่อนนัดชำระ (เฉพาะยังไม่ครบ รวมงวดที่จ่ายไม่ครบ = นัดวันชำระส่วนที่ขาด) — ทำงานเหมือนตารางชำระหลัก */}
                                                  {tp.status !== "paid" && (
                                                    <button
                                                      onClick={e => { e.stopPropagation(); setPostponeModal({ customer: c, payment: tp, topup }); }}
                                                      style={{ padding: "4px 10px", borderRadius: 7, fontSize: 11, fontWeight: 600, cursor: "pointer", border: tp.postponedFrom ? "1px solid rgba(251,146,60,.6)" : "1px solid rgba(251,146,60,.3)", background: tp.postponedFrom ? "rgba(251,146,60,.18)" : "rgba(251,146,60,.07)", color: "var(--ax-c-fb923c)" }}
                                                    >{tp.postponedFrom ? "🔄 เลื่อนแล้ว" : "📅 เลื่อน"}</button>
                                                  )}
                                                  <button
                                                    onClick={e => { e.stopPropagation(); setTopupSlipModal({ topup, customer: c, payment: tp }); }}
                                                    style={{ padding: "4px 10px", borderRadius: 7, fontSize: 11, fontWeight: 600, cursor: "pointer", background: tp.record ? "rgba(45,212,191,.08)" : "rgba(45,212,191,.15)", border: "1px solid rgba(45,212,191,.3)", color: BRAND.teal }}
                                                  >{tp.record ? "🧾 ดูสลิป" : "💳 บันทึก"}</button>
                                                </div>
                                                </div>
                                                {/* แสดงข้อมูลสลิปถ้าชำระแล้ว — แบบเดียวกับตารางชำระหลัก */}
                                                {tp.record && (
                                                  <div style={{ padding: "6px 10px", background: "rgba(34,197,94,.06)", border: "1px solid rgba(34,197,94,.2)", borderRadius: 7, fontSize: 11, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                                                    <span style={{ color: tp.balance?.state === "partial" ? "var(--ax-c-fde68a)" : "var(--ax-c-86efac)" }}>{tp.balance?.state === "partial" ? "ชำระครั้งแรก" : "✓ ชำระ"} {(tp.record.amountPaid || 0).toLocaleString("th-TH")} บาท</span>
                                                    <span style={{ color: BRAND.textSec }}>วันที่ {formatThai(tp.record.paidDate)}</span>
                                                    {tp.record.note && <span style={{ color: BRAND.textSec }}>| {tp.record.note}</span>}
                                                    {tp.record.slipUrl
                                                      ? <a href={tp.record.slipUrl} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ color: BRAND.teal, fontSize: 11 }}>🖼️ ดูสลิป</a>
                                                      : <span style={{ color: BRAND.textMut }}>ยังไม่แนบสลิป — กด 🧾 ดูสลิป เพื่อแนบรูป</span>}
                                                  </div>
                                                )}
                                                <InstallmentBalance
                                                  balance={tp.balance}
                                                  additions={tp.additions}
                                                  availability={additionsState}
                                                  onAddPayment={() => openAdditionModal({ customer: c, payment: tp, topup })}
                                                  onWaive={() => waiveRemainder(c, tp, topup)}
                                                  onVoid={voidAddition}
                                                />
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {filtered.length === 0 && (
                    <div
                      style={{
                        textAlign: "center",
                        padding: "50px 20px",
                        color: BRAND.textMut,
                        fontSize: 13,
                      }}
                    >
                      ไม่พบรายการที่ตรงกับเงื่อนไขที่เลือก
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>}
      </div>

      {/* Toast */}
      {toast && (
        <div className={`toast ${toast.success ? "" : "error"}`}>
          {toast.success ? "✅" : "❌"} {toast.message}
        </div>
      )}

      {/* Claude AI Chat */}
      {/* <ChatPanel customerData={customers} /> */}

      {/* Edit Customer Modal */}
      {editCustomerModal && (
        <CustomerSheetEditModal
          customer={enrichedById.get(editCustomerModal.id) || editCustomerModal}
          appsScriptUrl={APPS_SCRIPT_URL}
          onClose={() => setEditCustomerModal(null)}
          onSaved={(updated) => {
            setCustomers(prev => prev.map(c => c.id === updated.id ? { ...c, ...updated } : c));
            setEditCustomerModal(null);
          }}
        />
      )}

      {/* Disbursement Modal */}
      {disbursementModal && (
        <DisbursementModal
          customer={disbursementModal.customer}
          focusAdvance={disbursementModal.focusAdvance}
          onClose={() => setDisbursementModal(null)}
          onSaved={(updated) => {
            setCustomers(prev => prev.map(c => c.id === updated.id ? { ...c, ...updated } : c));
            setDisbursementModal(null);
          }}
        />
      )}

      {/* Slip Modal */}
      {slipModal && (
        <SlipModal
          customer={slipModal.customer}
          payment={slipModal.payment}
          existing={paymentRecords[slipModal.customer.id]?.[slipModal.payment.installment]}
          notice={firstRecordNotice(slipModal.payment.balance)}
          onSave={(record) => savePaymentRecord(slipModal.customer.id, slipModal.payment.installment, record)}
          onDelete={async () => {
            if (!(await canDeleteFirstRecord(slipModal.customer.id, null, slipModal.payment.installment))) return false;
            return deletePaymentRecord(slipModal.customer.id, slipModal.payment.installment);
          }}
          onClose={() => setSlipModal(null)}
        />
      )}

      {/* ชำระเพิ่มของงวดที่จ่ายไม่ครบ (สัญญาหลักหรือวงเงินเพิ่ม) — ยอดตั้งต้น = ส่วนที่ยังขาด */}
      {additionModal && (
        <SlipModal
          customer={additionModal.customer}
          payment={additionModal.payment}
          existing={null}
          title="บันทึกชำระเพิ่ม (ส่วนที่ขาด)"
          expectedLabel="ยอดที่ยังขาด"
          expectedAmount={additionModal.payment.balance?.outstanding ?? null}
          subtitle={additionModal.topup ? `วงเงินเพิ่ม +${formatMoney(additionModal.topup.topupAmount)} ฿` : ""}
          onSave={(record) => recordAddition({
            id: additionModal.requestId,
            customerId: additionModal.customer.id,
            topupId: additionModal.topup?.id || null,
            installment: additionModal.payment.installment,
            kind: "payment",
            amount: record.amountPaid,
            paidAt: record.paidDate,
            note: record.note || "",
            slipUrl: record.slipUrl || "",
            slipId: record.slipId || "",
          })}
          onClose={() => setAdditionModal(null)}
        />
      )}

      {/* Advance Payment Modal */}
      {advancePaymentModal && (
        <AdvancePaymentModal
          customer={advancePaymentModal}
          onClose={() => setAdvancePaymentModal(null)}
          onSaved={saveAdvancePayment}
        />
      )}

      {/* Renew Contract Modal */}
      {renewModal && (
        <RenewContractModal
          customer={renewModal}
          onClose={() => setRenewModal(null)}
          onSaved={(newEndDate, newPayments) => handleRenewContract(renewModal, newEndDate, newPayments)}
        />
      )}

      {/* Topup Modal */}
      {topupModal && (
        <TopupModal
          customer={topupModal}
          onClose={() => setTopupModal(null)}
          onSaved={() => {
            const id = topupModal.id;
            setTopupModal(null);
            reloadTopups(id);
          }}
        />
      )}

      {/* Topup Slip Modal */}
      {topupSlipModal && (
        <SlipModal
          customer={topupSlipModal.customer}
          payment={topupSlipModal.payment}
          existing={topupSlipModal.topup.records[topupSlipModal.payment.installment]}
          notice={firstRecordNotice(topupSlipModal.payment.balance)}
          expectedAmount={topupSlipModal.topup.interestAmount}
          subtitle={`วงเงินเพิ่ม +${formatMoney(topupSlipModal.topup.topupAmount)} ฿`}
          onSave={async (record) => {
            try {
              await saveTopupPayment(topupSlipModal.topup.id, topupSlipModal.customer.id, topupSlipModal.payment.installment, record);
              return true;
            } catch (e) {
              showToast("บันทึกการชำระวงเงินเพิ่มไม่สำเร็จ กรุณาลองใหม่: " + e.message);
              return false;
            }
          }}
          onDelete={async () => {
            if (!(await canDeleteFirstRecord(topupSlipModal.customer.id, topupSlipModal.topup.id, topupSlipModal.payment.installment))) return false;
            try {
              await deleteTopupPayment(topupSlipModal.topup.id, topupSlipModal.customer.id, topupSlipModal.payment.installment);
              return true;
            } catch (e) {
              showToast("ลบไม่สำเร็จ: " + e.message);
              return false;
            }
          }}
          onClose={() => setTopupSlipModal(null)}
        />
      )}

      {/* Cancel Contract Confirmation */}
      {cancelConfirm && (
        <div style={{ position: 'fixed', inset: 0, background: 'var(--ax-c-r0-0-0-a700)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: BRAND.bgCard, border: '1px solid rgba(239,68,68,.4)', borderRadius: 16, padding: 24, maxWidth: 360, width: '100%' }}>
            <div style={{ fontSize: 28, textAlign: 'center', marginBottom: 8 }}>🚫</div>
            <div style={{ fontWeight: 700, fontSize: 16, color: BRAND.textPri, textAlign: 'center', marginBottom: 6 }}>ยืนยันยกเลิกสัญญา</div>
            <div style={{ fontSize: 13, color: 'var(--ax-c-fca5a5)', textAlign: 'center', marginBottom: 4 }}>{cancelConfirm.fullLabel || cancelConfirm.name}</div>
            <div style={{ fontSize: 12, color: BRAND.textSec, textAlign: 'center', marginBottom: 20 }}>
              ลูกค้ารายนี้จะถูกซ่อนออกจากระบบทั้งหมด<br/>ข้อมูลยังคงอยู่ในฐานข้อมูล
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => setCancelConfirm(null)}
                style={{ flex: 1, padding: '10px', borderRadius: 10, border: `1px solid ${BRAND.border}`, background: 'transparent', color: BRAND.textSec, fontSize: 13, cursor: 'pointer' }}
              >ไม่ใช่</button>
              <button
                disabled={cancelling}
                onClick={async () => {
                  setCancelling(true);
                  try {
                    await apiVoidContract(cancelConfirm.id, cancelConfirm.name);
                    setContractStatuses(prev => ({ ...prev, [cancelConfirm.id]: { status: 'ยกเลิก', customerName: cancelConfirm.name } }));
                    setCustomers(prev => prev.map(c => c.id === cancelConfirm.id ? { ...c, isCancelled: true } : c));
                    setCancelConfirm(null);
                    setToast({ success: true, message: `ยกเลิกสัญญา ${cancelConfirm.name} แล้ว` });
                    setTimeout(() => setToast(null), 3000);
                  } catch (e) {
                    showToast('เกิดข้อผิดพลาด: ' + e.message);
                  } finally {
                    setCancelling(false);
                  }
                }}
                style={{ flex: 2, padding: '10px', borderRadius: 10, border: 'none', background: 'var(--ax-c-ef4444)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
              >
                {cancelling ? '⏳ กำลังยกเลิก...' : '🚫 ยืนยันยกเลิก'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Postpone Modal */}
      {postponeModal && (
        <PostponeModal
          customer={postponeModal.customer}
          payment={postponeModal.payment}
          topup={postponeModal.topup || null}
          saved={Boolean(postponeModal.saved)}
          approval={postponeApprovalOf(postponeModal)}
          onCopy={copy}
          onSave={({ newDate, note }) => {
            const { customer: c, payment: p, topup } = postponeModal;
            // หน้าต่างอยู่ต่อเพื่อแสดงข้อความแจ้งอนุมัติให้คัดลอก
            const showSaved = () => setPostponeModal({ ...postponeModal, saved: true, payment: { ...p, dateStr: newDate, postponedFrom: p.postponedFrom || p.dateStr, postponeNote: note } });
            if (topup) {
              // งวดของวงเงินเพิ่ม: ฐานข้อมูลบันทึกแล้วใน modal — อัปเดตตาราง JSON ของ top-up นั้นใน state ให้ตรงกัน
              setCustomerTopups(prev => ({
                ...prev,
                [c.id]: (prev[c.id] || []).map(t =>
                  t.id !== topup.id ? t : { ...t, payments: postponeTopupInstallment(t.payments, p.installment, newDate, note) }
                ),
              }));
              showSaved();
              return;
            }
            setCustomers(prev => prev.map(cust =>
              cust.id !== c.id ? cust : {
                ...cust,
                payments: cust.payments.map(pay =>
                  pay.installment !== p.installment ? pay : {
                    ...pay,
                    dateStr: newDate,
                    postponedFrom: pay.postponedFrom || pay.dateStr,
                    postponeNote: note,
                  }
                ),
              }
            ));
            showSaved();
          }}
          onClose={() => setPostponeModal(null)}
        />
      )}
    </>
  );
}
