import React from "react";
import { cx } from "../../../components/ui";
import { useQr } from "./ResultPrintPages";

/**
 * Khổ A5 dọc (148 × 210 mm) cho các mẫu biên bản (R8 · R11 · R12 · D7). Trang dựng ĐÚNG khổ A5, không thu nhỏ từ A4.
 * 1 px CSS = 1/96 in → 148 × 210 mm ≈ 559 × 794 px. Lề 30 px ngang (≈ 8 mm), 26 / 22 px trên / dưới.
 * Thể thức văn bản hành chính (NĐ 30/2020): Quốc hiệu – Tiêu ngữ, số, địa danh ngày tháng, tên loại văn bản in hoa,
 * chữ Times New Roman, mực đen, kẻ bảng đen mảnh, không nền màu; cỡ chữ là px logic, phóng ZOOM khi hiển thị/in.
 *
 * Nội dung dài (nhiều giám định, hiệp phụ, đội Võ nhạc 30 người, danh sách thăm) được chia trang bằng flow():
 * mỗi khối khai báo chiều cao ước lượng (đo chữ bằng canvas, có hệ số an toàn); bảng tách theo dòng, lặp lại đầu bảng;
 * trang sau lặp lại đầu trang với tiêu đề "(tiếp theo)". Không có khối nào bị cắt.
 */
export const A5 = { w: 559, h: 794 };
export const A5_PAD = { x: 30, top: 24, bottom: 22 };
/**
 * Thể thức văn bản (Nghị định 30/2020/NĐ-CP): chữ Times New Roman. Ở cùng cỡ px, Times nhìn nhỏ hơn chữ giao diện nên
 * vùng nội dung được phóng ZOOM lần (CSS zoom – Chromium/Electron in đúng tỉ lệ). Mọi số đo bên dưới là px "logic"
 * trước khi phóng: thân 12 px → in ≈ 9.3 pt, tiêu đề 15 px → ≈ 11.6 pt.
 */
export const ZOOM = 1.03;
export const A5_W = Math.floor((A5.w - 2 * A5_PAD.x) / ZOOM); // bề rộng vùng nội dung (logic)
const A5_H = Math.floor((A5.h - A5_PAD.top - A5_PAD.bottom) / ZOOM);

/* ------------------------------------------------------------------ */
/* Đo chữ                                                              */
/* ------------------------------------------------------------------ */

let ctx2d = null;
export const FONT = '"Times New Roman", Times, "Liberation Serif", serif';
function textW(s, px, weight, italic) {
  if (ctx2d === null) {
    try {
      ctx2d = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : false;
    } catch {
      ctx2d = false;
    }
  }
  // canvas đo đúng như trình duyệt dàn chữ; +1% dự phòng làm tròn. Không có canvas thì ước 0.6 em / ký tự
  if (!ctx2d) return String(s).length * px * 0.6;
  ctx2d.font = `${italic ? "italic " : ""}${weight || 400} ${px}px ${FONT}`;
  return ctx2d.measureText(String(s)).width * 1.01;
}

/** Số dòng khi xuống dòng theo từ trong bề rộng w (px) */
export function lines(text, w, px, weight, italic) {
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const sp = textW(" ", px, weight, italic);
  let n = 1;
  let cur = 0;
  for (const word of words) {
    const ww = textW(word, px, weight, italic);
    if (ww > w) {
      // từ dài hơn cả cột (mã, chuỗi không dấu cách) → bẻ ký tự
      n += cur ? 1 : 0;
      n += Math.ceil(ww / w) - 1;
      cur = ww % w;
      continue;
    }
    if (cur && cur + sp + ww > w) {
      n++;
      cur = ww;
    } else cur += (cur ? sp : 0) + ww;
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* Chia trang                                                          */
/* ------------------------------------------------------------------ */

/**
 * items: { h, node } – khối không tách; hoặc { headH, rows: [{ h, node }], render(rows, part), gap, minFirst, keepTail } – bảng tách theo dòng.
 * keepTail: nếu khối ngay sau bảng (kết quả, chữ ký) phải sang trang mới thì kéo keepTail dòng cuối của bảng sang cùng,
 * để trang chữ ký không đứng một mình.
 * cap(i): chiều cao còn lại cho nội dung ở trang i. Trả về mảng trang, mỗi trang là mảng node.
 */
export function flow(items, cap) {
  items = items.filter(Boolean);
  const pages = [[]];
  let left = cap(0);
  const cur = () => pages[pages.length - 1];
  const newPage = () => {
    pages.push([]);
    left = cap(pages.length - 1);
  };
  items.forEach((it, idx) => {
    if (it.rows) {
      let i = 0;
      let part = 0;
      const gap = it.gap || 0;
      while (i < it.rows.length) {
        // cần ít nhất đầu bảng + minFirst dòng ở trang này, nếu không sang trang mới
        const k = Math.min(it.minFirst || 2, it.rows.length - i);
        const need = gap + it.headH + it.rows.slice(i, i + k).reduce((a, r) => a + r.h, 0);
        if (need > left && cur().length) newPage();
        const start = i;
        let used = gap + it.headH;
        while (i < it.rows.length && used + it.rows[i].h <= left) used += it.rows[i++].h;
        if (i === start) used += it.rows[i++].h; // một dòng cao hơn cả trang: vẫn đặt (không xảy ra với dữ liệu thật)
        const next = items[idx + 1];
        if (i === it.rows.length && it.keepTail && next && !next.rows && next.h > left - used && i - start > it.keepTail + (part ? 0 : 1)) {
          for (let k = 0; k < it.keepTail; k++) used -= it.rows[--i].h;
        }
        cur().push(it.render(it.rows.slice(start, i), part++));
        left -= used;
        if (i < it.rows.length) newPage();
      }
    } else {
      if (it.h > left && cur().length) newPage();
      cur().push(it.node);
      left -= it.h;
    }
  });
  return pages;
}

/* ------------------------------------------------------------------ */
/* Khung trang                                                         */
/* ------------------------------------------------------------------ */

export function A5Watermark({ text }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden" data-testid="results-print-draft">
      <div className="-rotate-[35deg] whitespace-nowrap text-[44px] font-bold uppercase tracking-wider text-black/[0.07]" style={{ fontFamily: FONT }}>
        {text}
      </div>
    </div>
  );
}

/** Trang A5: lề thật ở ngoài, vùng nội dung phóng ZOOM, chữ Times New Roman, mực đen */
export const A5Page = ({ children, draft, testid, style }) => (
  <section
    className="ds-print-page ds-print-a5 relative overflow-hidden bg-white text-black"
    style={{ width: A5.w, height: A5.h, padding: `${A5_PAD.top}px ${A5_PAD.x}px ${A5_PAD.bottom}px`, ...style }}
    data-testid={testid}
    data-paper-page="A5"
  >
    {draft && <A5Watermark text={draft} />}
    <div className="relative flex flex-col" style={{ zoom: ZOOM, width: A5_W, height: A5_H, fontFamily: FONT }}>
      {children}
    </div>
  </section>
);

const LOGO = 30;
const fmtD = (v) => {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("vi-VN");
};
const dates = (tn) => {
  const a = fmtD(tn?.starts_at);
  const b = fmtD(tn?.ends_at);
  return a && b && a !== b ? `${a} – ${b}` : a || b;
};
/** Địa danh ở dòng ngày tháng: phần cuối của địa điểm ("Nhà thi đấu Phú Thọ, TP. Hồ Chí Minh" → "TP. Hồ Chí Minh") */
const placeOf = (venue) => {
  const parts = String(venue || "").split(",").map((x) => x.trim()).filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 1] : "";
};
/** "TP. Hồ Chí Minh, ngày 06 tháng 12 năm 2026" */
export function placeDate(venue, at) {
  let d = at ? new Date(at) : new Date();
  if (Number.isNaN(d.getTime())) d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const place = placeOf(venue);
  return `${place ? place + ", " : ""}ngày ${p(d.getDate())} tháng ${p(d.getMonth() + 1)} năm ${d.getFullYear()}`;
}
const displayTitle = (title) => String(title || "").replace(/\s*·\s*/g, " ");

const QH = "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM";
const TN = "Độc lập - Tự do - Hạnh phúc";
const LEFT_W = Math.round(A5_W * 0.46);
const RIGHT_W = A5_W - LEFT_W - 10;

const leftNameW = (logos) => LEFT_W - (logos.length ? LOGO + 6 : 0);
/** Chiều cao đầu trang A5 (khớp với A5Header) */
export function a5HeaderH({ tournament, logos = [], title, cont, sub, date }) {
  const lg = logos.slice(0, 1);
  const nameL = lines(String(tournament?.name || "Giải đấu").toUpperCase(), leftNameW(lg), 10);
  const left = Math.max(lg.length ? LOGO : 0, nameL * 13) + 16 + 6 + 15;
  const right = 14 + 17 + 5 + lines(placeDate(tournament?.venue, date), RIGHT_W, 11, 400, true) * 15;
  const tl = lines(displayTitle(title).toUpperCase() + (cont ? " (tiếp theo)" : ""), A5_W, 15, 700) * 20;
  const sl = sub ? lines(sub, A5_W, 12.5) * 17 + 2 : 0;
  return Math.max(left, right) + 8 + tl + sl;
}

/**
 * Đầu trang theo thể thức văn bản hành chính:
 *  trái  – TÊN GIẢI (cơ quan chủ quản) · BAN TỔ CHỨC (đậm) · gạch ngắn · Số: …
 *  phải  – Quốc hiệu (đậm) · Tiêu ngữ (đậm, gạch chân) · "địa danh, ngày … tháng … năm …" (nghiêng)
 *  giữa  – TÊN LOẠI VĂN BẢN in hoa đậm, dòng trích yếu bên dưới.
 */
export function A5Header({ t, tournament, logos = [], no, title, cont, sub, date, logoTestid = "results-print-logo" }) {
  const tn = tournament;
  const lg = logos.slice(0, 1);
  return (
    <div className="shrink-0">
      <div className="flex items-start justify-between" style={{ gap: 10 }}>
        <div className="flex flex-col items-center text-center" style={{ width: LEFT_W }}>
          <div className="flex w-full items-start justify-center gap-1.5">
            {lg.map((src, i) => (
              <img key={i} src={src} alt="" className="shrink-0 object-contain" style={{ width: LOGO, height: LOGO }} data-testid={logoTestid} />
            ))}
            <div className="min-w-0 text-[10px] uppercase leading-[13px]" style={{ width: leftNameW(lg) }}>
              {tn?.name || t("ui.results.pr_no_name", "Giải đấu")}
            </div>
          </div>
          <div className="text-[11.5px] font-bold uppercase leading-[16px]">{t("ui.results.office_org", "Ban tổ chức")}</div>
          <div className="mx-auto mb-[5px] mt-0 h-px w-14 bg-black" />
          <div className="text-[11px] leading-[15px]">
            {t("ui.results.office_no", "Số")}: {no || "......"}
          </div>
        </div>
        <div className="flex flex-col items-center text-center" style={{ width: RIGHT_W }}>
          <div className="whitespace-nowrap text-[10.5px] font-bold leading-[14px]">{QH}</div>
          <div className="whitespace-nowrap border-b border-black text-[11.5px] font-bold leading-[16px]">{TN}</div>
          <div className="mt-[5px] text-[11px] italic leading-[15px]">{placeDate(tn?.venue, date)}</div>
        </div>
      </div>
      <h1 className="mt-[8px] text-center text-[15px] font-bold uppercase leading-[20px]">
        {displayTitle(title)}
        {cont && <span className="font-normal normal-case"> ({t("ui.results.a5_cont", "tiếp theo")})</span>}
      </h1>
      {sub && <div className="mt-[2px] text-center text-[12.5px] leading-[17px]">{sub}</div>}
    </div>
  );
}

export const A5_FOOTER_H = 40;
/** Chân trang A5: QR + mã xác thực · trang a/b (chữ nhỏ, xám, tách khỏi thân văn bản bằng một đường kẻ mảnh) */
export function A5Footer({ t, opts, code, codeText, qrText, page, pages, printedAt, from }) {
  const qr = useQr(qrText);
  return (
    <div className="mt-auto flex shrink-0 items-end gap-2.5 border-t border-black/40 pt-1.5" style={{ height: A5_FOOTER_H }}>
      {opts.qr !== false && (
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {qr && <img src={qr} alt="" className="h-[34px] w-[34px] shrink-0" />}
          <div className="min-w-0">
            <div className="truncate text-[10.5px] leading-[14px]" data-testid="results-print-code">
              {codeText || t("ui.results.pr_verify", { code, defaultValue: "Mã xác thực {{code}}" })}
            </div>
            <div className="line-clamp-2 text-[9.5px] italic leading-[12px] text-black/70">
              {from || t("ui.results.a5_from", { at: printedAt, defaultValue: "In lúc {{at}} · quét mã để đối chiếu với máy chấm điểm" })}
            </div>
          </div>
        </div>
      )}
      <div className="ml-auto shrink-0 text-[10.5px] leading-[14px]">{t("ui.results.pr_page", { a: page, b: pages, defaultValue: "Trang {{a}}/{{b}}" })}</div>
    </div>
  );
}

/** Chiều cao còn lại cho nội dung giữa đầu và chân trang */
export const a5Body = (headerH) => A5_H - headerH - A5_FOOTER_H - 6;

/** Câu kết biên bản (thể thức: số bản, giá trị) đặt ngay trên khối chữ ký */
export const CLOSING = "Biên bản được lập thành 02 bản có giá trị như nhau.";
const CLOSING_H = 17 + 8;
/** Khối chữ ký: chức danh in hoa đậm, "(Ký, ghi rõ họ tên)" nghiêng, chỗ ký, họ tên đậm */
export function A5Signers({ t, list, hint, testid = "results-print-signers", closing = true }) {
  const cols = list.length;
  return (
    <div data-testid={testid}>
      {closing && (
        <p className="mb-2 text-[12px] italic leading-[17px]" style={{ textIndent: 20 }}>
          {t("ui.results.office_closing", CLOSING)}
        </p>
      )}
      <div className={cx("grid gap-3 text-center", cols === 2 ? "grid-cols-2" : "grid-cols-3")}>
        {list.map((s) => (
          <div key={s.role} className="flex min-w-0 flex-col items-center">
            <div className="text-[11.5px] font-bold uppercase leading-[15px]">{s.role}</div>
            <div className="text-[10.5px] italic leading-[14px]">{hint || t("ui.results.pr_sign", "(Ký, ghi rõ họ tên)")}</div>
            <div className="h-6" />
            <div className="min-h-[17px] truncate text-[12px] font-bold leading-[17px]">{s.name || ""}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
export const a5SignersH = (list, closing = true) => {
  const w = list.length === 2 ? (A5_W - 12) / 2 : (A5_W - 24) / 3;
  return (closing ? CLOSING_H : 0) + Math.max(...list.map((s) => lines(String(s.role).toUpperCase(), w, 11.5, 700))) * 15 + 14 + 24 + 17;
};

/* ------------------------------------------------------------------ */
/* Lưới thông tin 2 cột                                                */
/* ------------------------------------------------------------------ */

const INFO_LABEL = 70;
const INFO_GAP = 16;
/** rows: [label, value, wide?] – wide chiếm cả hàng. Trả về { node, h } */
export function a5Info(rows, { key = "info", mt = 8 } = {}) {
  const colW = (A5_W - INFO_GAP) / 2 - INFO_LABEL - 6;
  const wideW = A5_W - INFO_LABEL - 6;
  // xếp hàng: wide một mình, còn lại ghép đôi
  const vis = [];
  let pend = null;
  for (const r of rows) {
    if (r[2]) {
      if (pend) vis.push([pend]);
      pend = null;
      vis.push([r]);
    } else if (pend) {
      vis.push([pend, r]);
      pend = null;
    } else pend = r;
  }
  if (pend) vis.push([pend]);
  const lh = (r) => Math.max(lines(r[1] || "—", r[2] ? wideW : colW, 12, 500), lines(r[0], INFO_LABEL, 11.5));
  const h = vis.reduce((a, row) => a + Math.max(...row.map(lh)) * 17 + 2, 0) - 2 + mt;
  // DOM theo đúng thứ tự vis (lưới 2 cột tự xếp) để khớp ước lượng
  const node = (
    <div key={key} className="grid grid-cols-2 gap-x-4 gap-y-[2px]" style={{ marginTop: mt }}>
      {vis.flat().map(([k, v, wide]) => (
        <div key={k} className={cx("flex gap-1.5", wide && "col-span-2")}>
          <span className="shrink-0 text-[11.5px] leading-[17px]" style={{ width: INFO_LABEL }}>
            {k}
          </span>
          <span className="min-w-0 flex-1 break-words text-[12px] font-bold leading-[17px]">{v || "—"}</span>
        </div>
      ))}
    </div>
  );
  return { h, node };
}

/* ------------------------------------------------------------------ */
/* Bảng                                                                */
/* ------------------------------------------------------------------ */

/** Ô bảng A5: 11.5 px, kẻ mảnh, không nền màu */
export const th5 = "border border-black px-1.5 py-1 text-center align-middle text-[11.5px] font-bold leading-[15px]";
export const td5 = "border border-black px-1.5 py-[3px] align-top text-[11.5px] leading-4";
/** chiều cao một dòng bảng có n dòng chữ (16 px / dòng + đệm 6 + kẻ 1) */
export const rowH = (n = 1) => n * 16 + 7;
export const headH = (n = 1) => n * 15 + 9;
