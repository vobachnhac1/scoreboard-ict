import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import BracketTree, { bracketGeometry, bracketLegend } from "./BracketTree";
import { bracketTree, byeLabel, disciplineLabel, fmtDateTime, knockoutAthletes, shortUnit } from "./drawUtils";

/**
 * Bản in (Figma D6 · Sơ đồ thi đấu A4 ngang): một nội dung một trang – đầu trang ban tổ chức, tên giải,
 * dòng thông tin lần bốc, sơ đồ thu nhỏ vừa trang, chú giải, mã xác thực + QR, chỗ ký Thư ký / Tổng trọng tài.
 * Quyền / Võ nhạc in danh sách thứ tự lượt (A4 dọc).
 *
 * Dùng: <PrintSheets job={{ contents, tournament }} onDone={…} /> – gắn vào body, in xong tự gỡ.
 */

const A4_LANDSCAPE = { w: 1123, h: 794 };
const A4_PORTRAIT = { w: 794, h: 1123 };

const verifyCode = (c) => {
  const short = String(c.name || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase()
    .slice(0, 6);
  return `${c.kind === "DK" ? "SD" : "TT"}-${short || c.id}-${String(c.draw?.code || "").slice(0, 4)}`;
};

const tournamentDates = (tn) => {
  const f = (v) => {
    if (!v) return "";
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("vi-VN");
  };
  const a = f(tn?.starts_at);
  const b = f(tn?.ends_at);
  return a && b && a !== b ? `${a} – ${b}` : a || b;
};

function useQr(text) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(text, { margin: 0, width: 160 })
      .then((u) => alive && setSrc(u))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [text]);
  return src;
}

const Header = ({ t, tournament }) => (
  <div className="flex items-start gap-4">
    <div>
      <div className="text-[11px] text-slate-500">{t("ui.draw.print_org", "Ban tổ chức")}</div>
      <div className="text-[15px] font-semibold text-slate-900">{tournament?.name || t("ui.draw.print_no_name", "Giải đấu")}</div>
      {tournamentDates(tournament) && <div className="text-[11px] text-slate-500">{tournamentDates(tournament)}</div>}
    </div>
  </div>
);

const Footer = ({ t, c, qr, signers }) => (
  <div className="mt-auto flex items-end gap-6 border-t border-slate-300 pt-3">
    <div className="flex items-center gap-3">
      {qr && <img src={qr} alt="" className="h-14 w-14" />}
      <div>
        <div className="font-mono text-[11px] text-slate-900">
          {t("ui.draw.print_verify", { code: verifyCode(c), defaultValue: "Mã xác thực {{code}}" })}
        </div>
        <div className="text-[10px] text-slate-500">{t("ui.draw.print_from", "In từ DigiSports · quét mã để đối chiếu")}</div>
      </div>
    </div>
    <div className="ml-auto grid grid-cols-2 gap-16 text-center">
      {signers.map((s) => (
        <div key={s} className="w-44">
          <div className="text-[12px] font-semibold text-slate-900">{s}</div>
          <div className="text-[10px] text-slate-500">{t("ui.draw.print_sign", "(Ký, ghi rõ họ tên)")}</div>
          <div className="h-12" />
        </div>
      ))}
    </div>
  </div>
);

function BracketPage({ t, c, tournament }) {
  const athletes = knockoutAthletes(c.entries, c.draw);
  const tree = bracketTree(athletes, c.draw.byePosition || "bottom");
  const qr = useQr(`DigiSports|${verifyCode(c)}|${c.name}|${c.draw.code}|${c.draw.at}`);
  const legend = bracketLegend(t, c, tree);
  const geo = bracketGeometry(tree, legend.length);
  // Vùng sơ đồ trên trang A4 ngang: trừ lề 2×40px, đầu trang ~120px, chân trang ~110px
  const AREA = { w: A4_LANDSCAPE.w - 80, h: A4_LANDSCAPE.h - 64 - 120 - 110 };
  const scale = Math.min(1, AREA.w / geo.width, AREA.h / geo.height);
  const meta = [
    t("ui.draw.n_athletes", { n: c.entries.length, defaultValue: "{{n}} VĐV" }),
    t("ui.draw.n_matches", { n: tree.matches, defaultValue: "{{n}} trận" }),
    t("ui.draw.print_drawn_at", { at: fmtDateTime(c.draw.at).replace(" · ", " ngày "), defaultValue: "bốc thăm {{at}}" }),
    t("ui.draw.print_code", { code: c.draw.code, defaultValue: "mã lần bốc {{code}}" }),
    byeLabel(t, c.draw.byePosition),
  ].join(" · ");
  return (
    <section className="ds-print-page ds-print-landscape flex flex-col bg-white px-10 py-8" style={{ width: A4_LANDSCAPE.w, height: A4_LANDSCAPE.h }}>
      <Header t={t} tournament={tournament} />
      <h1 className="mt-2 text-center text-[22px] font-semibold text-slate-900">
        {t("ui.draw.print_title", { kind: disciplineLabel(t, c), name: c.name, defaultValue: "Sơ đồ thi đấu · {{kind}} {{name}}" })}
      </h1>
      <p className="mb-3 text-center text-[11px] text-slate-500">{meta}</p>
      <div className="relative mx-auto overflow-hidden" style={{ width: geo.width * scale, height: geo.height * scale }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: geo.width }}>
          <BracketTree t={t} tree={tree} lots={c.draw.lots} legend={legend} />
        </div>
      </div>
      <Footer t={t} c={c} qr={qr} signers={[t("ui.draw.print_secretary", "Thư ký"), t("ui.draw.print_referee", "Tổng trọng tài")]} />
    </section>
  );
}

function OrderPage({ t, c, tournament }) {
  const qr = useQr(`DigiSports|${verifyCode(c)}|${c.name}|${c.draw.code}|${c.draw.at}`);
  return (
    <section className="ds-print-page flex flex-col bg-white px-12 py-10" style={{ width: A4_PORTRAIT.w, minHeight: A4_PORTRAIT.h }}>
      <Header t={t} tournament={tournament} />
      <h1 className="mt-3 text-center text-[20px] font-semibold text-slate-900">
        {t("ui.draw.print_order_title", { kind: disciplineLabel(t, c), name: c.name, defaultValue: "Thứ tự thi · {{kind}} · {{name}}" })}
      </h1>
      <p className="mb-4 text-center text-[11px] text-slate-500">
        {[
          t("ui.draw.n_turns", { n: c.entries.length, defaultValue: "{{n}} lượt" }),
          t("ui.draw.print_drawn_at", { at: fmtDateTime(c.draw.at).replace(" · ", " ngày "), defaultValue: "bốc thăm {{at}}" }),
          t("ui.draw.print_code", { code: c.draw.code, defaultValue: "mã lần bốc {{code}}" }),
        ].join(" · ")}
      </p>
      <table className="w-full border-collapse text-[12px] text-slate-900">
        <thead>
          <tr className="border-b border-slate-400 text-left text-[11px] text-slate-500">
            <th className="py-1.5 pr-2">{t("ui.draw.col_turn", "Lượt")}</th>
            <th className="py-1.5 pr-2">{t("ui.draw.col_athlete", "Vận động viên")}</th>
            <th className="py-1.5 pr-2">{t("ui.draw.col_unit", "Đơn vị")}</th>
            <th className="py-1.5 pr-2 text-right">{t("ui.draw.col_lot", "Số thăm")}</th>
          </tr>
        </thead>
        <tbody>
          {c.draw.order.map((idx, turn) => {
            const e = c.entries[idx];
            return (
              <tr key={idx} className="border-b border-slate-200">
                <td className="py-1.5 pr-2 font-mono">{String(turn + 1).padStart(2, "0")}</td>
                <td className="py-1.5 pr-2">{e.name}</td>
                <td className="py-1.5 pr-2">{shortUnit(e.unit)}</td>
                <td className="py-1.5 pr-2 text-right font-mono">{c.draw.lots?.[idx] ?? ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="h-10" />
      <Footer t={t} c={c} qr={qr} signers={[t("ui.draw.print_secretary", "Thư ký"), t("ui.draw.print_referee", "Tổng trọng tài")]} />
    </section>
  );
}

export default function PrintSheets({ t, job, onDone }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Chờ QR và tỉ lệ thu nhỏ tính xong rồi mới mở hộp in
    const id = setTimeout(() => setReady(true), 400);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const done = () => onDone && onDone();
    window.addEventListener("afterprint", done, { once: true });
    window.print();
    return () => window.removeEventListener("afterprint", done);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!job) return null;
  return createPortal(
    <div className="ds-print-root" data-testid="draw-print">
      <style>{`@media print { @page { size: A4 portrait; margin: 0; } @page ds-landscape { size: A4 landscape; margin: 0; } .ds-print-landscape { page: ds-landscape; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      {job.contents.map((c) =>
        c.kind === "DK" ? <BracketPage key={c.id} t={t} c={c} tournament={job.tournament} /> : <OrderPage key={c.id} t={t} c={c} tournament={job.tournament} />
      )}
    </div>,
    document.body
  );
}
