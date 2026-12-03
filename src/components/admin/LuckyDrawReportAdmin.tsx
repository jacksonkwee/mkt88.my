"use client";

import { useEffect, useState } from "react";

type Entry = {
  id: string;
  phone: string;
  browsingMinutes: number;
  lang: string;
  submittedAt: string;
};

function previousMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  const date = new Date(Date.UTC(value("year"), value("month") - 2, 1));
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
}

export default function LuckyDrawReportAdmin() {
  const [month, setMonth] = useState(previousMonth);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch("/api/admin/lucky-draw-report?month=" + encodeURIComponent(month), { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          window.location.href = "/admin/login";
          return null;
        }
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then((data) => {
        if (!cancelled && data) setEntries(Array.isArray(data.entries) ? data.entries : []);
      })
      .catch((reason) => {
        if (!cancelled) setError(String(reason?.message || reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  const exportUrl = "/api/admin/lucky-draw-report?format=csv&month=" + encodeURIComponent(month);
  const hours = (minutes: number) => (minutes / 60).toFixed(minutes % 60 === 0 ? 0 : 1);

  return (
    <section style={{ margin: "22px 0", padding: 16, border: "1px solid #cc0000", borderRadius: 12, background: "#fff8f8" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>🎁 每月幸运抽奖候选人报告</h2>
          <p style={{ margin: "5px 0 0", color: "#666", fontSize: 13 }}>
            只显示符合 30 小时且已填写 DuitNow 手机号的用户。中奖者由管理员自行决定，App 不公布名单。
          </p>
        </div>
        <a
          href={exportUrl}
          style={{ padding: "8px 12px", borderRadius: 8, background: "#cc0000", color: "#fff", textDecoration: "none", fontWeight: 700 }}
        >
          下载 CSV
        </a>
      </div>

      <label style={{ display: "inline-flex", alignItems: "center", gap: 8, marginTop: 14, fontSize: 13, fontWeight: 700 }}>
        报告月份
        <input
          type="month"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
          style={{ padding: 7, border: "1px solid #ccc", borderRadius: 7, background: "#fff" }}
        />
      </label>

      {loading ? <p style={{ fontSize: 13 }}>载入报告中…</p> : null}
      {error ? <p style={{ color: "#cc0000", fontSize: 13 }}>报告载入失败：{error}</p> : null}
      {!loading && !error ? (
        <>
          <p style={{ margin: "14px 0 8px", fontSize: 14 }}>
            合格候选人：<strong>{entries.length}</strong>
          </p>
          {entries.length ? (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, background: "#fff" }}>
                <thead>
                  <tr>
                    {["DuitNow 手机号", "浏览时间", "语言", "提交时间"].map((heading) => (
                      <th key={heading} style={{ padding: 8, border: "1px solid #ddd", textAlign: "left" }}>{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id}>
                      <td style={{ padding: 8, border: "1px solid #ddd", fontWeight: 700 }}>{entry.phone}</td>
                      <td style={{ padding: 8, border: "1px solid #ddd" }}>{hours(entry.browsingMinutes)} 小时</td>
                      <td style={{ padding: 8, border: "1px solid #ddd" }}>{entry.lang.toUpperCase()}</td>
                      <td style={{ padding: 8, border: "1px solid #ddd" }}>
                        {entry.submittedAt ? new Date(entry.submittedAt).toLocaleString("zh-MY", { timeZone: "Asia/Kuala_Lumpur" }) : "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p style={{ fontSize: 13, color: "#777" }}>这个月份还没有合格候选人提交。</p>
          )}
        </>
      ) : null}
    </section>
  );
}
