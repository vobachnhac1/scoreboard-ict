import React, { useEffect, useState } from "react";
import { cx } from "../../../components/ui";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import BracketTree, { bracketGeometry, bracketLegend } from "./BracketTree";
import {
  bracketTree,
  byText,
  byeLabel,
  disciplineLabel,
  fmtDateTime,
  knockoutAthletes,
  methodLabel,
  positionsOf,
  rulesText,
  shortUnit,
} from "./drawUtils";

/**
 * Bản in (Figma D6 · Sơ đồ thi đấu A4 ngang): một nội dung một trang – đầu trang ban tổ chức, tên giải,
 * dòng thông tin lần bốc, sơ đồ thu nhỏ vừa trang, chú giải, mã xác thực + QR, chỗ ký Thư ký / Tổng trọng tài.
 * Quyền / Võ nhạc in danh sách thứ tự lượt (A4 dọc).
 *
 * Biên bản bốc thăm (Figma D7, A4 dọc): thông tin lần bốc, bảng số thăm – vị trí trên sơ đồ – chỗ đại diện ký,
 * ghi chú hạt giống, chữ ký Thư ký / Tổng trọng tài / Giám sát kèm họ tên.
 *
 * Dùng: <PrintSheets job={{ contents, tournament, logos, mode: 'sheets' | 'record' }} onDone={…} /> – gắn vào body, in xong tự gỡ.
 */

const A4_LANDSCAPE = { w: 1123, h: 794 };
const A4_PORTRAIT = { w: 794, h: 1123 };

const verifyCode = (c, prefix) => {
  const short = String(c.name || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase()
    .slice(0, 6);
  return `${prefix || (c.kind === "DK" ? "SD" : "TT")}-${short || c.id}-${String(c.draw?.code || "").slice(0, 4)}`;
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

const Header = ({ t, tournament, logos = [] }) => (
  <div className="flex items-center gap-3">
    {logos.map((src, i) => (
      <img key={i} src={src} alt="" className="h-[52px] w-[52px] shrink-0 object-contain" data-testid="draw-print-logo" />
    ))}
    <div className="min-w-0">
      <div className="text-[10px] leading-[15px] text-slate-600">{t("ui.draw.print_org", "Ban tổ chức")}</div>
      <div className="text-[13px] font-semibold leading-[19px] text-slate-900">{tournament?.name || t("ui.draw.print_no_name", "Giải đấu")}</div>
      {(tournament?.venue || tournamentDates(tournament)) && (
        <div className="text-[10px] leading-[15px] text-slate-600">{[tournament?.venue, tournamentDates(tournament)].filter(Boolean).join(" · ")}</div>
      )}
    </div>
  </div>
);

const Footer = ({ t, c, qr, signers, prefix }) => (
  <div className="mt-auto flex items-end gap-6 border-t border-slate-300 pt-3">
    <div className="flex shrink-0 items-center gap-3">
      {qr && <img src={qr} alt="" className="h-[52px] w-[52px]" />}
      <div>
        <div className="font-mono text-[9.5px] leading-[14px] text-slate-900">
          {t("ui.draw.print_verify", { code: verifyCode(c, prefix), defaultValue: "Mã xác thực {{code}}" })}
        </div>
        <div className="text-[9px] leading-[13px] text-slate-600">{t("ui.draw.print_from", "In từ DigiSports · quét mã để đối chiếu")}</div>
      </div>
    </div>
    <div className="flex flex-1 justify-end gap-6 text-center">
      {signers.map((s) => (
        <div key={s.role} className="flex max-w-[200px] flex-1 flex-col items-center gap-0.5">
          <div className="text-[11px] font-semibold leading-4 text-slate-900">{s.role}</div>
          <div className="text-[9px] leading-[13px] text-slate-600">{t("ui.draw.print_sign", "(Ký, ghi rõ họ tên)")}</div>
          <div className="h-10" />
          <div className="min-h-4 text-[11px] font-medium leading-4 text-slate-900">{s.name || ""}</div>
        </div>
      ))}
    </div>
  </div>
);

const signersOf = (t, c, withSupervisor) => {
  const m = c.settings?.meta || {};
  const list = [
    { role: t("ui.draw.print_secretary", "Thư ký"), name: m.secretary },
    { role: t("ui.draw.print_referee", "Tổng trọng tài"), name: m.referee },
  ];
  if (withSupervisor) list.push({ role: t("ui.draw.print_supervisor", "Giám sát"), name: m.supervisor });
  return list;
};

function BracketPage({ t, c, tournament, logos }) {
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
      <Header t={t} tournament={tournament} logos={logos} />
      <h1 className="mt-2 text-center text-[22px] font-semibold text-slate-900">
        {t("ui.draw.print_title", { kind: disciplineLabel(t, c), name: c.name, defaultValue: "Sơ đồ thi đấu · {{kind}} {{name}}" })}
      </h1>
      <p className="mb-3 text-center text-[11px] text-slate-500">{meta}</p>
      <div className="relative mx-auto overflow-hidden" style={{ width: geo.width * scale, height: geo.height * scale }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: geo.width }}>
          <BracketTree t={t} tree={tree} lots={c.draw.lots} legend={legend} />
        </div>
      </div>
      <Footer t={t} c={c} qr={qr} signers={signersOf(t, c, false)} />
    </section>
  );
}

function OrderPage({ t, c, tournament, logos }) {
  const qr = useQr(`DigiSports|${verifyCode(c)}|${c.name}|${c.draw.code}|${c.draw.at}`);
  return (
    <section className="ds-print-page flex flex-col bg-white px-12 py-10" style={{ width: A4_PORTRAIT.w, minHeight: A4_PORTRAIT.h }}>
      <Header t={t} tournament={tournament} logos={logos} />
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
      <Footer t={t} c={c} qr={qr} signers={signersOf(t, c, false)} />
    </section>
  );
}


/** Figma D7 · Biên bản bốc thăm */
function RecordPage({ t, c, tournament, logos }) {
  const isDk = c.kind === "DK";
  const m = c.settings?.meta || {};
  const qr = useQr(`DigiSports|${verifyCode(c, "BT")}|${c.name}|${c.draw.code}|${c.draw.at}`);
  const tree = isDk ? bracketTree(knockoutAthletes(c.entries, c.draw), c.draw.byePosition || "bottom") : null;
  const pos = isDk ? positionsOf(tree) : {};
  const seeds = c.draw.seeds || [];
  const turnOf = new Map((c.draw.order || []).map((idx, k) => [idx, k + 1]));
  const rows = isDk
    ? [
        ...seeds.map((idx, r) => ({ idx, lot: `HG${r + 1}` })),
        ...Object.entries(c.draw.lots || {})
          .map(([idx, lot]) => ({ idx: Number(idx), lot: Number(lot) }))
          .sort((a, b) => a.lot - b.lot),
      ]
    : (c.draw.order || []).map((idx) => ({ idx, lot: c.draw.lots?.[idx] ?? "" }));
  const where = (idx) => {
    if (!isDk) return t("ui.draw.rec_turn", { n: String(turnOf.get(idx)).padStart(2, "0"), defaultValue: "Lượt {{n}}" });
    const p = pos[idx];
    if (!p) return "";
    const color = p.color === "red" ? t("ui.draw.red", "Đỏ") : t("ui.draw.blue", "Xanh");
    return p.bye
      ? t("ui.draw.rec_bye", { n: p.match, color, defaultValue: "Miễn đấu → Trận {{n}} · {{color}}" })
      : t("ui.draw.rec_match", { n: p.match, color, defaultValue: "Trận {{n}} · {{color}}" });
  };
  const kindLine = [
    `${disciplineLabel(t, c)} ${c.name}`,
    isDk ? t("ui.draw.n_athletes", { n: c.entries.length, defaultValue: "{{n}} VĐV" }) : t("ui.draw.n_turns", { n: c.entries.length, defaultValue: "{{n}} lượt" }),
  ].join(" · ");
  const left = [
    [t("ui.draw.rec_content", "Nội dung"), kindLine],
    [t("ui.draw.k_time", "Thời điểm"), fmtDateTime(c.draw.at).replace(" · ", " ngày ")],
    [t("ui.draw.rec_place", "Địa điểm"), m.place || tournament?.venue || ""],
  ];
  const right = [
    [t("ui.draw.k_method", "Cách bốc"), methodLabel(t, c.draw.method)],
    [t("ui.draw.k_code", "Mã lần bốc"), c.draw.code],
    [t("ui.draw.k_rule", "Quy tắc"), rulesText(t, c)],
  ];
  if (byText(t, c.draw)) left.push([t("ui.draw.k_by", "Người bốc"), byText(t, c.draw)]);
  const Meta = ({ list }) => (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      {list.map(([k, v]) => (
        <div key={k} className="flex gap-1.5">
          <span className="w-[78px] shrink-0 text-slate-600">{k}</span>
          <span className="min-w-0 flex-1 font-medium text-slate-900">{v || "—"}</span>
        </div>
      ))}
    </div>
  );
  const th = "whitespace-nowrap border-l border-slate-300 px-1.5 text-left font-semibold first:border-l-0";
  const td = "border-l border-slate-300 px-1.5 first:border-l-0";
  return (
    <section
      className="ds-print-page flex flex-col gap-3.5 bg-white px-11 pb-7 pt-9"
      style={{ width: A4_PORTRAIT.w, minHeight: A4_PORTRAIT.h }}
      data-testid="draw-record"
    >
      <Header t={t} tournament={tournament} logos={logos} />
      <h1 className="text-center text-[20px] font-semibold leading-7 text-slate-900">{t("ui.draw.rec_title", "Biên bản bốc thăm")}</h1>
      <div className="flex gap-6 text-[11px] leading-4">
        <Meta list={left} />
        <Meta list={right} />
      </div>
      <table className="w-full border-collapse border border-slate-900 text-[10.5px] leading-[15px] text-slate-900">
        <thead>
          <tr className="h-[30px] bg-slate-100 text-[9.5px]">
            <th className={cx(th, "w-[52px] px-1 text-center")}>{t("ui.draw.col_lot", "Số thăm")}</th>
            <th className={th}>{t("ui.draw.rec_name", "Họ và tên")}</th>
            <th className={cx(th, "w-[110px]")}>{t("ui.draw.col_unit", "Đơn vị")}</th>
            <th className={cx(th, "w-[170px]")}>{t("ui.draw.rec_where", "Vị trí trên sơ đồ")}</th>
            <th className={cx(th, "w-[110px]")}>{t("ui.draw.rec_sign", "Đại diện ký")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ idx, lot }) => {
            const e = c.entries[idx];
            return (
              <tr key={idx} className="h-[34px] border-t border-slate-300">
                <td className={cx(td, "text-center font-mono font-medium")}>{lot}</td>
                <td className={td}>{e.name}</td>
                <td className={td}>{e.unit}</td>
                <td className={td}>{where(idx)}</td>
                <td className={td} />
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-[10px] leading-[15px] text-slate-900">
        {[m.seedNote, t("ui.draw.rec_verify_note", "Kết quả có thể kiểm tra lại bằng mã lần bốc trên máy chấm điểm.")].filter(Boolean).join(" ")}
      </p>
      <Footer t={t} c={c} qr={qr} prefix="BT" signers={signersOf(t, c, true)} />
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
      {job.contents.map((c) => {
        const p = { t, c, tournament: job.tournament, logos: job.logos || [] };
        if (job.mode === "record") return <RecordPage key={c.id} {...p} />;
        return c.kind === "DK" ? <BracketPage key={c.id} {...p} /> : <OrderPage key={c.id} {...p} />;
      })}
    </div>,
    document.body
  );
}
