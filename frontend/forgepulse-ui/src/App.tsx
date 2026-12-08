import React, { useCallback, useEffect, useState } from "react";
import * as signalR from "@microsoft/signalr";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Factory,
  FileSpreadsheet,
  Gauge,
  PackageSearch,
  RefreshCw,
  Send,
  ShieldCheck,
  Wifi,
  WifiOff,
} from "lucide-react";

interface LiveOeeDto {
  machineCode: string;
  totalCycles: number;
  goodParts: number;
  scrapParts: number;
  availabilityPct: number;
  performancePct: number;
  qualityPct: number;
  oeePct: number;
  updatedAtUtc: string;
}

interface OdooOrderDto {
  id: number;
  name: string;
  productCode: string;
  productQty: number;
  state: string;
}

interface EdiCallOffItem {
  ediId: number;
  ediReferenceNo: string;
  customerCode: string;
  productCode: string;
  requestedQuantity: number;
  odooAvailableStock: number;
  varianceQuantity: number;
  deliveryDate: string;
  status: string;
  createdAt: string;
}

const API_BASE = "http://localhost:7001/api/forgepulse";
const HUB_URL = "http://localhost:7001/hubs/oee";

const DOWNTIME_REASONS = [
  { code: "MOLD_CHANGE", label: "Kalıp Değişimi", hint: "Enjeksiyon / kalıp değişim süresi" },
  { code: "MATERIAL_WAIT", label: "Hammadde Bekleme", hint: "Granül veya lot besleme gecikmesi" },
  { code: "MECHANICAL_FAULT", label: "Mekanik Arıza", hint: "Hidrolik, ısıtıcı veya mekanik duruş" },
];

const cardStyle: React.CSSProperties = {
  backgroundColor: "#111827",
  border: "1px solid #1f2937",
  borderRadius: "16px",
  padding: "20px",
  boxSizing: "border-box",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  backgroundColor: "#030712",
  border: "1px solid #374151",
  borderRadius: "10px",
  padding: "10px 12px",
  color: "#f9fafb",
  fontSize: "14px",
  boxSizing: "border-box",
};

export default function App() {
  const [activeTab, setActiveTab] = useState<"shopfloor" | "erp-edi">("shopfloor");
  const [machineCode] = useState("INJ-LINE-01");
  const [oee, setOee] = useState<LiveOeeDto | null>(null);
  const [connected, setConnected] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Sekme 1: Lot & Parti başlatma
  const [lotNumber, setLotNumber] = useState("LOT-2026-PP01");
  const [batchCode, setBatchCode] = useState("BATCH-001");
  const [productCode, setProductCode] = useState("OEM-BUMPER-CLIP-A1");
  const [targetQty, setTargetQty] = useState(500);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Sekme 2: Odoo & EDI
  const [odooOrders, setOdooOrders] = useState<OdooOrderDto[]>([]);
  const [ediList, setEdiList] = useState<EdiCallOffItem[]>([]);
  const [loadingErp, setLoadingErp] = useState(false);
  const [sendingEdi, setSendingEdi] = useState(false);

  const [ediRef, setEdiRef] = useState("DELFOR-2026-9902");
  const [customerCode, setCustomerCode] = useState("OEM-AUTO-TR");
  const [ediProductCode, setEdiProductCode] = useState("OEM-BUMPER-CLIP-A1");
  const [requestedQty, setRequestedQty] = useState(750);
  const [deliveryDate, setDeliveryDate] = useState("2026-12-15");

  // const loadOdooAndEdi = useCallback(async () => {
  //   setLoadingErp(true);
  //   try {
  //     const [ordersRes, ediRes] = await Promise.all([
  //       fetch(`${API_BASE}/odoo/orders`),
  //       fetch(`${API_BASE}/edi/call-offs`),
  //     ]);

  //     if (ordersRes.ok) {
  //       const ordersData = await ordersRes.json();
  //       setOdooOrders(ordersData);
  //     }

  //     if (ediRes.ok) {
  //       const ediData = await ediRes.json();
  //       setEdiList(ediData);
  //     }
  //   } catch {
  //     setStatusMsg({ ok: false, text: "Odoo veya EDI listesi alınırken bağlantı hatası oluştu." });
  //   } finally {
  //     setLoadingErp(false);
  //   }
  // }, []);

const fetchNextSequences = useCallback(async () => {
    try {
      const [batchRes, ediRes] = await Promise.all([
        fetch(`${API_BASE}/production/next-batch-code`),
        fetch(`${API_BASE}/edi/next-reference`),
      ]);

      if (batchRes.ok) {
        const batchData = await batchRes.json();
        if (batchData.nextBatchCode) {
          setBatchCode(String(batchData.nextBatchCode));
        }
      }

      if (ediRes.ok) {
        const ediData = await ediRes.json();
        if (ediData.nextEdiReference) {
          setEdiRef(String(ediData.nextEdiReference));
        }
      }
    } catch {
      // API henüz hazır değilse varsayılan değerler kalır
    }
  }, []);

useEffect(() => {
    let cancelled = false;

    const loadInitialSequences = async () => {
      try {
        const [batchRes, ediRes] = await Promise.all([
          fetch(`${API_BASE}/production/next-batch-code`),
          fetch(`${API_BASE}/edi/next-reference`),
        ]);

        if (cancelled) return;

        if (batchRes.ok) {
          const batchData = await batchRes.json();
          if (!cancelled && batchData.nextBatchCode) {
            setBatchCode(String(batchData.nextBatchCode));
          }
        }

        if (ediRes.ok) {
          const ediData = await ediRes.json();
          if (!cancelled && ediData.nextEdiReference) {
            setEdiRef(String(ediData.nextEdiReference));
          }
        }
      } catch {
        // API henüz hazır değilse varsayılan değerler kalır
      }
    };

    void loadInitialSequences();

    fetch(`${API_BASE}/oee/${machineCode}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setOee(data);
      })
      .catch(() => {});

    const connection = new signalR.HubConnectionBuilder()
      .withUrl(HUB_URL)
      .withAutomaticReconnect()
      .build();

    connection.on("ReceiveLiveOee", (data: LiveOeeDto) => {
      if (!cancelled && data.machineCode === machineCode) {
        setOee(data);
        setConnected(true);
      }
    });

    connection.onreconnecting(() => {
      if (!cancelled) setConnected(false);
    });
    connection.onreconnected(() => {
      if (!cancelled) setConnected(true);
    });
    connection.onclose(() => {
      if (!cancelled) setConnected(false);
    });

    connection
      .start()
      .then(() => {
        if (!cancelled) setConnected(true);
      })
      .catch(() => {
        if (!cancelled) setConnected(false);
      });

    return () => {
      cancelled = true;
      connection.stop().catch(() => {});
    };
  }, [machineCode]);

  const refreshOdooAndEdi = useCallback(async () => {
    setLoadingErp(true);
    try {
      const [ordersRes, ediRes] = await Promise.all([
        fetch(`${API_BASE}/odoo/orders`),
        fetch(`${API_BASE}/edi/call-offs`),
      ]);

      if (ordersRes.ok) {
        const ordersData = await ordersRes.json();
        setOdooOrders(ordersData);
      }

      if (ediRes.ok) {
        const ediData = await ediRes.json();
        setEdiList(Array.isArray(ediData) ? ediData : []);
      } else {
        setStatusMsg({ ok: false, text: `EDI listesi alınamadı (HTTP ${ediRes.status}).` });
      }
    } catch {
      setStatusMsg({ ok: false, text: "Odoo veya EDI listesi alınırken bağlantı hatası oluştu." });
    } finally {
      setLoadingErp(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== "erp-edi") return;

    let cancelled = false;

    const fetchInitialErpData = async () => {
      try {
        const [ordersRes, ediRes] = await Promise.all([
          fetch(`${API_BASE}/odoo/orders`),
          fetch(`${API_BASE}/edi/call-offs`),
        ]);

        if (cancelled) return;

        if (ordersRes.ok) {
          const ordersData = await ordersRes.json();
          if (!cancelled) setOdooOrders(ordersData);
        }

        if (ediRes.ok) {
          const ediData = await ediRes.json();
          if (!cancelled) setEdiList(Array.isArray(ediData) ? ediData : []);
        } else if (!cancelled) {
          setStatusMsg({ ok: false, text: `EDI listesi alınamadı (HTTP ${ediRes.status}).` });
        }
      } catch {
        if (!cancelled) {
          setStatusMsg({ ok: false, text: "Odoo veya EDI listesi alınırken bağlantı hatası oluştu." });
        }
      }
    };

    void fetchInitialErpData();

    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  const handleStartProduction = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatusMsg(null);

    try {
      const res = await fetch(`${API_BASE}/production/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchCode,
          odooMoId: null,
          machineCode,
          productCode,
          lotNumber,
          targetQuantity: targetQty,
          idealCycleTimeSec: 12.5,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setStatusMsg({ ok: true, text: data.message });
        await fetchNextSequences();
      } else {
        setStatusMsg({ ok: false, text: data.error || "Kalite kapısı engeli!" });
      }
    } catch {
      setStatusMsg({ ok: false, text: "API bağlantısı kurulamadı." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDowntime = async (reasonCode: string, label: string) => {
    setStatusMsg(null);
    try {
      const res = await fetch(`${API_BASE}/downtime`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          machineCode,
          batchId: null,
          reasonCode,
          description: `Saha operatör girişi: ${label}`,
        }),
      });

      if (res.ok) {
        setStatusMsg({ ok: true, text: `Duruş kaydedildi: ${label}` });
      } else {
        setStatusMsg({ ok: false, text: "Duruş kaydı başarısız oldu." });
      }
    } catch {
      setStatusMsg({ ok: false, text: "Duruş kaydı sırasında bağlantı hatası." });
    }
  };

  const handleCreateEdiCallOff = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingEdi(true);
    setStatusMsg(null);

    try {
      const res = await fetch(`${API_BASE}/edi/call-off`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ediReferenceNo: ediRef,
          customerCode,
          productCode: ediProductCode,
          requestedQuantity: requestedQty,
          deliveryDate,
          rawEdiPayload: `UNB+UNOC:3+${customerCode}+FORGEPULSE+261207:2000+${ediRef}'BGM+241+${ediRef}'`,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setStatusMsg({
          ok: data.status !== "SHORTAGE_ALERT",
          text: `EDI ${data.ediReferenceNo} işlendi • Stok: ${data.odooAvailableStock} | Talep: ${data.requestedQuantity} | Fark: ${data.variance} (${data.status})`,
        });
        await Promise.all([fetchNextSequences(), refreshOdooAndEdi()]);
      } else {
        setStatusMsg({ ok: false, text: data.error || "EDI çağrısı işlenemedi." });
      }
    } catch {
      setStatusMsg({ ok: false, text: "EDI isteği sırasında bağlantı hatası." });
    } finally {
      setSendingEdi(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        backgroundColor: "#030712",
        color: "#f3f4f6",
        fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        padding: "24px",
        boxSizing: "border-box",
      }}
    >
      <div style={{ maxWidth: "1160px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "20px" }}>
        {/* Header */}
        <header
          style={{
            ...cardStyle,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "12px",
                backgroundColor: "rgba(34, 211, 238, 0.12)",
                border: "1px solid rgba(34, 211, 238, 0.35)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#22d3ee",
              }}
            >
              <Factory size={22} />
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                <h1 style={{ margin: 0, fontSize: "20px", fontWeight: 700, color: "#ffffff" }}>
                  ForgePulse Control & MES
                </h1>
                <span
                  style={{
                    fontSize: "12px",
                    fontFamily: "monospace",
                    padding: "2px 8px",
                    borderRadius: "6px",
                    backgroundColor: "#1f2937",
                    color: "#67e8f9",
                  }}
                >
                  {machineCode}
                </span>
              </div>
              <p style={{ margin: "4px 0 0 0", fontSize: "13px", color: "#9ca3af" }}>
                Canlı OEE Telemetri • IATF 16949 Kalite Kapısı • Odoo 17 Üretim & EDI Stok Sapması
              </p>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            {oee?.updatedAtUtc && (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "12px",
                  fontFamily: "monospace",
                  color: "#9ca3af",
                  backgroundColor: "#030712",
                  border: "1px solid #1f2937",
                  padding: "6px 12px",
                  borderRadius: "999px",
                }}
              >
                <Clock size={14} />
                {new Date(oee.updatedAtUtc).toLocaleTimeString("tr-TR")}
              </span>
            )}
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                fontWeight: 600,
                padding: "6px 12px",
                borderRadius: "999px",
                backgroundColor: connected ? "rgba(16, 185, 129, 0.14)" : "rgba(107, 114, 128, 0.15)",
                color: connected ? "#6ee7b7" : "#9ca3af",
                border: `1px solid ${connected ? "rgba(16, 185, 129, 0.4)" : "#374151"}`,
              }}
            >
              {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
              {connected ? "SignalR Bağlı" : "Bekleniyor"}
            </span>
          </div>
        </header>

        {/* Sekme Gezinmesi */}
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setActiveTab("shopfloor")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 16px",
              borderRadius: "12px",
              border: activeTab === "shopfloor" ? "1px solid #22d3ee" : "1px solid #1f2937",
              backgroundColor: activeTab === "shopfloor" ? "rgba(6, 182, 212, 0.16)" : "#111827",
              color: activeTab === "shopfloor" ? "#67e8f9" : "#9ca3af",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            <Gauge size={16} />
            1. Saha Operatör & Canlı OEE
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("erp-edi")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 16px",
              borderRadius: "12px",
              border: activeTab === "erp-edi" ? "1px solid #22d3ee" : "1px solid #1f2937",
              backgroundColor: activeTab === "erp-edi" ? "rgba(6, 182, 212, 0.16)" : "#111827",
              color: activeTab === "erp-edi" ? "#67e8f9" : "#9ca3af",
              fontWeight: 600,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            <FileSpreadsheet size={16} />
            2. Odoo Üretim Emirleri & EDI Stok Sapma
          </button>
        </div>

        {/* Bildirim */}
        {statusMsg && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "14px 18px",
              borderRadius: "12px",
              fontSize: "14px",
              fontWeight: 500,
              backgroundColor: statusMsg.ok ? "rgba(16, 185, 129, 0.14)" : "rgba(244, 63, 94, 0.14)",
              color: statusMsg.ok ? "#a7f3d0" : "#fecdd3",
              border: `1px solid ${statusMsg.ok ? "rgba(16, 185, 129, 0.4)" : "rgba(244, 63, 94, 0.4)"}`,
            }}
          >
            {statusMsg.ok ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {activeTab === "shopfloor" ? (
          <>
            {/* OEE Kartları */}
            <section
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "16px",
              }}
            >
              <div style={cardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "#9ca3af", fontSize: "12px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontWeight: 600 }}>
                    <Gauge size={15} color="#22d3ee" /> CANLI OEE
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                    <Activity size={13} color="#22d3ee" /> {oee?.totalCycles ?? 0} çevrim
                  </span>
                </div>
                <div style={{ fontSize: "38px", fontWeight: 800, color: "#22d3ee", margin: "12px 0 6px 0" }}>
                  {oee ? `%${oee.oeePct.toFixed(1)}` : "--"}
                </div>
                <div style={{ fontSize: "12px", color: "#9ca3af", display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#34d399" }}>Sağlam: {oee?.goodParts ?? 0}</span>
                  <span style={{ color: "#fb7185" }}>Hurda: {oee?.scrapParts ?? 0}</span>
                </div>
              </div>

              <div style={cardStyle}>
                <div style={{ fontSize: "12px", color: "#9ca3af", fontWeight: 600 }}>KULLANILABİLİRLİK</div>
                <div style={{ fontSize: "32px", fontWeight: 700, color: "#ffffff", margin: "14px 0" }}>
                  {oee ? `%${oee.availabilityPct.toFixed(1)}` : "--"}
                </div>
                <div style={{ height: "6px", backgroundColor: "#1f2937", borderRadius: "999px", overflow: "hidden" }}>
                  <div
                    style={{
                      height: "100%",
                      width: `${Math.min(100, Math.max(0, oee?.availabilityPct ?? 0))}%`,
                      backgroundColor: "#38bdf8",
                    }}
                  />
                </div>
              </div>

              <div style={cardStyle}>
                <div style={{ fontSize: "12px", color: "#9ca3af", fontWeight: 600 }}>PERFORMANS</div>
                <div style={{ fontSize: "32px", fontWeight: 700, color: "#ffffff", margin: "14px 0" }}>
                  {oee ? `%${oee.performancePct.toFixed(1)}` : "--"}
                </div>
                <div style={{ height: "6px", backgroundColor: "#1f2937", borderRadius: "999px", overflow: "hidden" }}>
                  <div
                    style={{
                      height: "100%",
                      width: `${Math.min(100, Math.max(0, oee?.performancePct ?? 0))}%`,
                      backgroundColor: "#818cf8",
                    }}
                  />
                </div>
              </div>

              <div style={cardStyle}>
                <div style={{ fontSize: "12px", color: "#9ca3af", fontWeight: 600 }}>KALİTE ORANI</div>
                <div style={{ fontSize: "32px", fontWeight: 700, color: "#ffffff", margin: "14px 0" }}>
                  {oee ? `%${oee.qualityPct.toFixed(1)}` : "--"}
                </div>
                <div style={{ height: "6px", backgroundColor: "#1f2937", borderRadius: "999px", overflow: "hidden" }}>
                  <div
                    style={{
                      height: "100%",
                      width: `${Math.min(100, Math.max(0, oee?.qualityPct ?? 0))}%`,
                      backgroundColor: "#34d399",
                    }}
                  />
                </div>
              </div>
            </section>

            {/* Kalite Kapısı + Duruş */}
            <section
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))",
                gap: "20px",
              }}
            >
              <form onSubmit={handleStartProduction} style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "16px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", borderBottom: "1px solid #1f2937", paddingBottom: "12px" }}>
                  <ShieldCheck size={20} color="#34d399" />
                  <div>
                    <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#ffffff" }}>
                      Lot Kalite Kapısı ile Parti Başlat
                    </h2>
                    <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: "#9ca3af" }}>
                      Onaysız lotlar MS SQL prosedürü ile engellenir
                    </p>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>
                      Parti Kodu
                    </label>
                    <input value={batchCode} onChange={(e) => setBatchCode(e.target.value)} style={inputStyle} />
                  </div>

                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                      <label style={{ fontSize: "12px", color: "#9ca3af" }}>Hammadde Lot No</label>
                      <div style={{ display: "flex", gap: "4px" }}>
                        <button
                          type="button"
                          onClick={() => setLotNumber("LOT-2026-PP01")}
                          style={{
                            fontSize: "11px",
                            padding: "2px 6px",
                            borderRadius: "6px",
                            border: "1px solid #065f46",
                            backgroundColor: "#022c22",
                            color: "#6ee7b7",
                            cursor: "pointer",
                          }}
                        >
                          PP01
                        </button>
                        <button
                          type="button"
                          onClick={() => setLotNumber("LOT-2026-PP02")}
                          style={{
                            fontSize: "11px",
                            padding: "2px 6px",
                            borderRadius: "6px",
                            border: "1px solid #92400e",
                            backgroundColor: "#451a03",
                            color: "#fcd34d",
                            cursor: "pointer",
                          }}
                        >
                          PP02
                        </button>
                      </div>
                    </div>
                    <input value={lotNumber} onChange={(e) => setLotNumber(e.target.value)} style={inputStyle} />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>
                      Ürün Kodu
                    </label>
                    <input value={productCode} onChange={(e) => setProductCode(e.target.value)} style={inputStyle} />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>
                      Hedef Adet
                    </label>
                    <input
                      type="number"
                      value={targetQty}
                      onChange={(e) => setTargetQty(Number(e.target.value))}
                      style={inputStyle}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  style={{
                    width: "100%",
                    padding: "12px 16px",
                    borderRadius: "12px",
                    border: "none",
                    backgroundColor: "#06b6d4",
                    color: "#030712",
                    fontWeight: 700,
                    fontSize: "14px",
                    cursor: "pointer",
                    marginTop: "auto",
                  }}
                >
                  {submitting ? "Kontrol Ediliyor..." : "Kalite Onayını Kontrol Et ve Başlat"}
                </button>
              </form>

              <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "14px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", borderBottom: "1px solid #1f2937", paddingBottom: "12px" }}>
                  <AlertTriangle size={20} color="#fbbf24" />
                  <div>
                    <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#ffffff" }}>
                      Hızlı Duruş Nedeni Girişi
                    </h2>
                    <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: "#9ca3af" }}>
                      Sahadaki duruşları tek tıkla kaydedin
                    </p>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {DOWNTIME_REASONS.map((r) => (
                    <button
                      key={r.code}
                      type="button"
                      onClick={() => handleDowntime(r.code, r.label)}
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        textAlign: "left",
                        padding: "12px 14px",
                        borderRadius: "12px",
                        backgroundColor: "#030712",
                        border: "1px solid #1f2937",
                        color: "#f9fafb",
                        cursor: "pointer",
                      }}
                    >
                      <div>
                        <div style={{ fontSize: "14px", fontWeight: 600 }}>{r.label}</div>
                        <div style={{ fontSize: "12px", color: "#9ca3af" }}>{r.hint}</div>
                      </div>
                      <span style={{ fontSize: "11px", fontFamily: "monospace", color: "#6b7280" }}>{r.code}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </>
        ) : (
          /* Sekme 2: Odoo Üretim Emirleri ve EDI Stok Sapma Uyarıları */
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <section
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))",
                gap: "20px",
              }}
            >
              {/* Odoo Açık Üretim Emirleri */}
              <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "14px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid #1f2937", paddingBottom: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <PackageSearch size={20} color="#22d3ee" />
                    <div>
                      <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#ffffff" }}>
                        Odoo 17 Üretim Emirleri (mrp.production)
                      </h2>
                      <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: "#9ca3af" }}>
                        JSON-RPC üzerinden çekilen aktif üretim emirleri
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={refreshOdooAndEdi}
                    disabled={loadingErp}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "8px 12px",
                      borderRadius: "10px",
                      border: "1px solid #374151",
                      backgroundColor: "#030712",
                      color: "#e5e7eb",
                      fontSize: "12px",
                      cursor: "pointer",
                    }}
                  >
                    <RefreshCw size={14} />
                    {loadingErp ? "Yenileniyor..." : "Yenile"}
                  </button>
                </div>

                {odooOrders.length === 0 ? (
                  <div style={{ padding: "24px", textAlign: "center", color: "#9ca3af", fontSize: "13px", backgroundColor: "#030712", borderRadius: "12px", border: "1px solid #1f2937" }}>
                    {loadingErp ? "Odoo üretim emirleri yükleniyor..." : "Açık üretim emri bulunamadı veya Odoo bağlantısı bekleniyor."}
                  </div>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid #1f2937", color: "#9ca3af", textAlign: "left" }}>
                          <th style={{ padding: "10px 8px" }}>Emir No</th>
                          <th style={{ padding: "10px 8px" }}>Ürün</th>
                          <th style={{ padding: "10px 8px" }}>Hedef</th>
                          <th style={{ padding: "10px 8px" }}>Durum</th>
                        </tr>
                      </thead>
                      <tbody>
                        {odooOrders.map((o) => (
                          <tr key={o.id} style={{ borderBottom: "1px solid #111827" }}>
                            <td style={{ padding: "10px 8px", fontFamily: "monospace", color: "#ffffff", fontWeight: 600 }}>{o.name}</td>
                            <td style={{ padding: "10px 8px", color: "#d1d5db" }}>{o.productCode}</td>
                            <td style={{ padding: "10px 8px", fontFamily: "monospace", color: "#67e8f9" }}>{o.productQty}</td>
                            <td style={{ padding: "10px 8px" }}>
                              <span style={{ fontSize: "11px", padding: "3px 8px", borderRadius: "999px", backgroundColor: "rgba(34, 211, 238, 0.12)", color: "#67e8f9" }}>
                                {o.state}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Yeni OEM EDI Call-Off Gönderimi */}
              <form onSubmit={handleCreateEdiCallOff} style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "14px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", borderBottom: "1px solid #1f2937", paddingBottom: "12px" }}>
                  <Send size={20} color="#34d399" />
                  <div>
                    <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#ffffff" }}>
                      OEM EDI Call-Off Stok Kontrolü
                    </h2>
                    <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: "#9ca3af" }}>
                      Müşteri talebini Odoo stok miktarıyla kıyaslar ve sapma üretir
                    </p>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>EDI Referans</label>
                    <input value={ediRef} onChange={(e) => setEdiRef(e.target.value)} style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>Müşteri Kodu</label>
                    <input value={customerCode} onChange={(e) => setCustomerCode(e.target.value)} style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>Ürün Kodu</label>
                    <input value={ediProductCode} onChange={(e) => setEdiProductCode(e.target.value)} style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>Talep Adedi</label>
                    <input
                      type="number"
                      value={requestedQty}
                      onChange={(e) => setRequestedQty(Number(e.target.value))}
                      style={inputStyle}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>Termin Tarihi</label>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    style={inputStyle}
                  />
                </div>

                <button
                  type="submit"
                  disabled={sendingEdi}
                  style={{
                    width: "100%",
                    padding: "12px 16px",
                    borderRadius: "12px",
                    border: "none",
                    backgroundColor: "#10b981",
                    color: "#030712",
                    fontWeight: 700,
                    fontSize: "14px",
                    cursor: "pointer",
                    marginTop: "auto",
                  }}
                >
                  {sendingEdi ? "Odoo Stoğu Kontrol Ediliyor..." : "EDI Çağrısını Gönder ve Stok Sapmasını Hesapla"}
                </button>
              </form>
            </section>

            {/* EDI Stok Sapma Uyarıları Tablosu */}
            <section style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700, color: "#ffffff" }}>
                    EDI Call-Off ve Stok Sapma Kayıtları
                  </h2>
                  <p style={{ margin: "2px 0 0 0", fontSize: "12px", color: "#9ca3af" }}>
                    Negatif sapma (Fark &lt; 0) durumunda SHORTAGE_ALERT uyarısı üretilir
                  </p>
                </div>
              </div>

              {ediList.length === 0 ? (
                <div style={{ padding: "20px", textAlign: "center", color: "#9ca3af", fontSize: "13px", backgroundColor: "#030712", borderRadius: "12px", border: "1px solid #1f2937" }}>
                  Henüz işlenmiş EDI call-off kaydı bulunmuyor.
                </div>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid #1f2937", color: "#9ca3af", textAlign: "left" }}>
                        <th style={{ padding: "10px 8px" }}>Referans</th>
                        <th style={{ padding: "10px 8px" }}>Müşteri</th>
                        <th style={{ padding: "10px 8px" }}>Ürün</th>
                        <th style={{ padding: "10px 8px" }}>Talep</th>
                        <th style={{ padding: "10px 8px" }}>Odoo Stok</th>
                        <th style={{ padding: "10px 8px" }}>Sapma</th>
                        <th style={{ padding: "10px 8px" }}>Durum</th>
                      </tr>
                    </thead>
                    <tbody>
{ediList.map((raw, idx) => {
  const item = raw as EdiCallOffItem & Record<string, unknown>;
  const id = Number(item.ediId ?? item.EdiId ?? idx);
  const refNo = String(item.ediReferenceNo ?? item.EdiReferenceNo ?? "-");
  const cust = String(item.customerCode ?? item.CustomerCode ?? "-");
  const prod = String(item.productCode ?? item.ProductCode ?? "-");
  const reqQty = Number(item.requestedQuantity ?? item.RequestedQuantity ?? 0);
  const stockQty = Number(item.odooAvailableStock ?? item.OdooAvailableStock ?? 0);
  const variance = Number(item.varianceQuantity ?? item.VarianceQuantity ?? stockQty - reqQty);
  const status = String(item.status ?? item.Status ?? "-");
  const isShortage = status === "SHORTAGE_ALERT" || variance < 0;

  return (
    <tr key={id} style={{ borderBottom: "1px solid #111827" }}>
      <td style={{ padding: "10px 8px", fontFamily: "monospace", color: "#ffffff" }}>{refNo}</td>
      <td style={{ padding: "10px 8px", color: "#d1d5db" }}>{cust}</td>
      <td style={{ padding: "10px 8px", fontFamily: "monospace", color: "#d1d5db" }}>{prod}</td>
      <td style={{ padding: "10px 8px", fontFamily: "monospace" }}>{reqQty}</td>
      <td style={{ padding: "10px 8px", fontFamily: "monospace" }}>{stockQty}</td>
      <td
        style={{
          padding: "10px 8px",
          fontFamily: "monospace",
          fontWeight: 700,
          color: isShortage ? "#fb7185" : "#34d399",
        }}
      >
        {variance}
      </td>
      <td style={{ padding: "10px 8px" }}>
        <span
          style={{
            fontSize: "11px",
            fontWeight: 600,
            padding: "3px 8px",
            borderRadius: "999px",
            backgroundColor: isShortage ? "rgba(244, 63, 94, 0.15)" : "rgba(16, 185, 129, 0.15)",
            color: isShortage ? "#fda4af" : "#6ee7b7",
          }}
        >
          {status}
        </span>
      </td>
    </tr>
  );
})}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}