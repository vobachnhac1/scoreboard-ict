import React, { useEffect, useMemo, useState } from "react";
import { Btn, Checkbox, Kbd, WsDialog, cx, ui } from "../../../../../components/ui";
import { SEND_GROUPS } from "./lanUtils";

/**
 * Figma S1b · "Gửi dữ liệu sang {máy}": chọn nhóm dữ liệu, ước tính số bản ghi rồi gửi.
 * Máy nhận thấy gói ở mục "Dữ liệu nhận" và phải duyệt trước khi áp dụng.
 */
export default function SendDialog({ t, open, onClose, target, availableTables, metadata, onSend, onOpenLocal }) {
  const groups = useMemo(() => {
    const names = new Set(availableTables.map((tb) => tb.name));
    const out = SEND_GROUPS.map((g) => ({ ...g, present: g.tables.filter((n) => names.has(n)) })).filter((g) => g.present.length);
    const known = new Set(SEND_GROUPS.flatMap((g) => g.tables));
    const rest = availableTables.map((tb) => tb.name).filter((n) => !known.has(n));
    if (rest.length) out.push({ key: "other", label: t("ui.lan.g_other", "Dữ liệu khác"), unit: "bản ghi", present: rest });
    return out.map((g) => ({ ...g, count: g.present.reduce((a, n) => a + (Number(metadata[n]?.count) || 0), 0) }));
  }, [availableTables, metadata, t]);

  const [picked, setPicked] = useState({});
  useEffect(() => {
    if (open) setPicked(Object.fromEntries(groups.map((g) => [g.key, true])));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = groups.filter((g) => picked[g.key]);
  const total = chosen.reduce((a, g) => a + g.count, 0);
  // ~100 bản ghi / lô, mỗi lô vài trăm ms qua LAN
  const estMin = Math.max(1, Math.round((Math.ceil(total / 100) * 0.6) / 60));

  const submit = () => {
    if (!chosen.length) return;
    onSend(chosen.flatMap((g) => g.present));
  };

  return (
    <WsDialog
      open={open}
      onClose={onClose}
      width={600}
      title={t("ui.lan.send_title", { name: target, defaultValue: "Gửi dữ liệu sang {{name}}" })}
      description={t("ui.lan.send_desc", {
        name: target,
        defaultValue: "{{name}} sẽ thấy gói này ở mục Dữ liệu nhận và phải duyệt trước khi áp dụng.",
      })}
      footer={
        <>
          <Btn onClick={onClose}>
            {t("ui.lan.cancel", "Huỷ")}
            <span aria-hidden="true">
              <Kbd className="ml-2">Esc</Kbd>
            </span>
          </Btn>
          <Btn variant="primary" onClick={submit} disabled={!chosen.length} data-testid="lan-send-confirm">
            {t("ui.lan.send_n", { count: total.toLocaleString("vi-VN"), defaultValue: "Gửi {{count}} bản ghi" })}
            <span aria-hidden="true">
              <Kbd className="ml-2 border-ws-on-primary text-ws-on-primary">Enter</Kbd>
            </span>
          </Btn>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <ul className="flex flex-col">
          {groups.map((g) => (
            <li key={g.key} className="flex items-center justify-between gap-3 border-t border-ws-line py-3 last:border-b">
              <Checkbox
                id={`lan-send-${g.key}`}
                checked={!!picked[g.key]}
                onChange={(v) => setPicked((p) => ({ ...p, [g.key]: v }))}
                label={<span className="font-medium">{t(`ui.lan.g_${g.key}`, g.label)}</span>}
              />
              <span className={cx("shrink-0 text-sm tabular-nums", ui.muted)}>
                {g.count.toLocaleString("vi-VN")} {t(`ui.lan.u_${g.key}`, g.unit)}
              </span>
            </li>
          ))}
        </ul>
        <p className={cx("rounded-lg bg-ws-subtle px-4 py-3 text-sm", ui.muted)}>
          {t("ui.lan.send_hint", "Muốn gửi một vài nội dung? Mở \"Dữ liệu trên máy này\", chọn từng nội dung rồi bấm Gửi đã chọn.")}{" "}
          {onOpenLocal && (
            <button type="button" className="font-medium text-ws-primary hover:underline" onClick={onOpenLocal}>
              {t("ui.lan.open_local", "Mở")}
            </button>
          )}
        </p>
        <p className={cx("text-xs", ui.muted)}>
          {t("ui.lan.estimate", {
            count: total.toLocaleString("vi-VN"),
            min: estMin,
            defaultValue: "Ước tính: {{count}} bản ghi · khoảng {{min}} phút qua mạng LAN",
          })}
        </p>
      </form>
    </WsDialog>
  );
}
