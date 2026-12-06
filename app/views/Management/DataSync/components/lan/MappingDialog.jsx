import React, { useEffect, useMemo, useState } from "react";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { Btn, Kbd, WsDialog, cx, ui } from "../../../../../components/ui";
import { contentKind, describe, diffRowCount, entryCount, kindLabel } from "./lanUtils";

/**
 * Figma S1g · "Cách xử lý · {nội dung}": Thêm mới / Cập nhật vào nội dung có sẵn (chọn đích) / Bỏ qua,
 * kèm danh sách trường sẽ thay đổi. Chỉ ghi vào lựa chọn khi bấm "Lưu cách xử lý".
 */
export default function MappingDialog({ t, staging, mapping, localList, onSave, onClose }) {
  const open = !!staging;
  const [action, setAction] = useState("insert");
  const [targetId, setTargetId] = useState(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    if (!staging) return;
    setAction(mapping?.action || "insert");
    setTargetId(mapping?.mapping_to_id ?? null);
    setQ("");
  }, [staging?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const table = staging?.table_name;
  const inc = staging?.record_data || {};
  const isDk = table === "competition_dk";
  const isTeam = table === "competition_match_team";
  const partial = staging?.meta?.type === "partial_rows";
  const incKind = isDk ? contentKind(inc) : null;
  const info = staging ? describe(t, table, inc) : { name: "" };

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (localList || [])
      .filter((r) => !needle || JSON.stringify([r.sheet_name, r.file_name, r.team_name, r.match_name, r.id]).toLowerCase().includes(needle))
      .sort((a, b) => {
        // cùng loại nội dung & cùng tên lên đầu
        const sa = (isDk && contentKind(a) === incKind ? 2 : 0) + (a.sheet_name === inc.sheet_name ? 1 : 0);
        const sb = (isDk && contentKind(b) === incKind ? 2 : 0) + (b.sheet_name === inc.sheet_name ? 1 : 0);
        return sb - sa;
      })
      .slice(0, 50);
  }, [localList, q, isDk, incKind, inc.sheet_name]);

  const target = (localList || []).find((r) => r.id === targetId) || null;
  const clash = isDk && action === "update" && target && contentKind(target) && incKind && contentKind(target) !== incKind;

  const changes = [];
  if (isDk && target && action === "update") {
    const a = entryCount(target);
    const b = entryCount(inc);
    if (a !== b) changes.push({ k: incKind === "DK" ? t("ui.lan.f_matches", "Số trận") : t("ui.lan.f_turns", "Số lượt"), from: a ?? "—", to: b ?? "—" });
    if ((target.sheet_name || "") !== (inc.sheet_name || "")) changes.push({ k: t("ui.lan.f_sheet", "Sheet Excel"), from: target.sheet_name || "—", to: inc.sheet_name || "—" });
    if ((target.file_name || "") !== (inc.file_name || "")) changes.push({ k: t("ui.lan.f_file", "Tệp Excel"), from: target.file_name || "—", to: inc.file_name || "—" });
    const d = diffRowCount(inc, target);
    if (d) changes.push({ k: t("ui.lan.f_rows", "Dòng dữ liệu"), from: t("ui.lan.rows_differ", { n: d, defaultValue: "{{n}} dòng khác" }), to: t("ui.lan.from_sender", "theo máy gửi") });
  }

  const needTarget = isDk && action === "update" && !partial && !target;
  const canSave = !needTarget && !clash;

  const options = [
    !partial &&
      !isTeam && {
        v: "insert",
        label: t("ui.lan.opt_insert", "Thêm mới"),
        desc: t("ui.lan.opt_insert_desc", { name: info.name, defaultValue: "Tạo nội dung \"{{name}}\" mới trên máy này" }),
      },
    {
      v: "update",
      label: isTeam ? t("ui.lan.opt_update_team", "Cập nhật kết quả") : t("ui.lan.opt_update", "Cập nhật vào nội dung có sẵn"),
      desc: isTeam
        ? t("ui.lan.opt_update_team_desc", "Ghi kết quả vào đội/lượt cùng số trên máy này")
        : t("ui.lan.opt_update_desc", "Ghi đè các trường khác biệt vào nội dung đích"),
    },
    { v: "skip", label: t("ui.lan.opt_skip", "Bỏ qua"), desc: t("ui.lan.opt_skip_desc", "Không đưa mục này vào máy") },
  ].filter(Boolean);

  const save = () => {
    if (!canSave) return;
    onSave(action, action === "insert" ? null : targetId);
  };

  return (
    <WsDialog
      open={open}
      onClose={onClose}
      width={600}
      title={t("ui.lan.map_title", { name: info.name, defaultValue: "Cách xử lý · {{name}}" })}
      description={
        isDk && staging
          ? t("ui.lan.map_desc", {
              kind: kindLabel(t, incKind) || "—",
              defaultValue: "Máy gửi là nội dung {{kind}}. Chọn thêm mới, cập nhật vào một nội dung có sẵn trên máy này, hoặc bỏ qua.",
            })
          : undefined
      }
      footer={
        <>
          <Btn onClick={onClose}>
            {t("ui.lan.cancel", "Huỷ")}
            <span aria-hidden="true">
              <Kbd className="ml-2">Esc</Kbd>
            </span>
          </Btn>
          <Btn variant="primary" onClick={save} disabled={!canSave} data-testid="lan-map-save">
            {t("ui.lan.map_save", "Lưu cách xử lý")}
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
          save();
        }}
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">{t("ui.lan.col_action", "Cách xử lý")}</legend>
          {options.map((o) => (
            <label
              key={o.v}
              className={cx(
                "flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3",
                action === o.v ? "border-ws-primary ring-1 ring-ws-primary" : "border-ws-line hover:bg-ws-subtle"
              )}
            >
              <input
                type="radio"
                name="lan-map-action"
                value={o.v}
                checked={action === o.v}
                onChange={() => setAction(o.v)}
                className="mt-0.5 h-4 w-4 border-ws-control text-ws-primary focus:ring-ws-primary"
              />
              <span>
                <span className={cx("block text-sm font-medium", ui.text)}>{o.label}</span>
                <span className={cx("block text-xs", ui.muted)}>{o.desc}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {action === "update" && !partial && (isDk || (localList || []).length > 0) && (
          <div className="flex flex-col gap-2">
            <div className="relative">
              <label htmlFor="pcm-search" className="sr-only">{t("ui.lan.search", "Tìm kiếm")}</label>
              <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ws-muted" aria-hidden="true" />
              <input
                id="pcm-search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t("ui.lan.search", "Tìm kiếm")}
                className="h-10 w-full rounded-lg border border-ws-control bg-ws-surface pl-9 pr-3 text-sm text-ws-text focus:border-ws-primary focus:outline-none focus:ring-1 focus:ring-ws-primary"
              />
            </div>
            <ul className="flex max-h-52 flex-col overflow-y-auto" role="listbox" aria-label={t("ui.lan.target_list", "Nội dung đích")}>
              {list.map((r) => {
                const d = describe(t, table, r);
                const on = r.id === targetId;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={on}
                      onClick={() => setTargetId(r.id)}
                      className={cx("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left", on ? "bg-ws-subtle" : "hover:bg-ws-subtle")}
                    >
                      <span className="min-w-0 flex-1">
                        <span className={cx("block break-words text-sm font-medium", ui.text)}>{d.name}</span>
                        <span className={cx("block break-words text-xs", ui.muted)}>
                          {[d.line, `ID ${r.id}`].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      {on && (
                        <span className="inline-flex items-center gap-1.5 text-sm text-ws-text">
                          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-ws-primary" />
                          {t("ui.lan.target_badge", "Đích")}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
              {list.length === 0 && <li className={cx("px-3 py-3 text-sm", ui.muted)}>{t("data_sync.no_matching_records")}</li>}
            </ul>
          </div>
        )}

        {clash && (
          <p role="alert" className="text-sm text-status-danger">
            {t("ui.lan.clash_note", {
              a: kindLabel(t, incKind),
              b: kindLabel(t, contentKind(target)),
              defaultValue: "Không cập nhật được: nội dung {{a}} không ghi vào nội dung {{b}}. Chọn đích cùng loại hoặc Thêm mới.",
            })}
          </p>
        )}

        {isDk && action === "update" && target && !clash && (
          <div className="flex flex-col gap-2">
            <h3 className={cx("text-sm font-medium", ui.text)}>
              {t("ui.lan.will_change", { count: changes.length, defaultValue: "Sẽ thay đổi {{count}} trường" })}
            </h3>
            {changes.length > 0 && (
              <dl className="flex flex-col gap-1">
                {changes.map((c) => (
                  <div key={c.k} className="flex gap-4 text-sm">
                    <dt className={cx("w-28 shrink-0", ui.muted)}>{c.k}</dt>
                    <dd className="font-mono text-ws-text">
                      {String(c.from)} <span className={ui.muted}>→</span> {String(c.to)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="text-xs text-amber-700 dark:text-amber-300">
              {t("ui.sync.update_overwrite_warning", {
                id: target.id,
                defaultValue:
                  "Bản ghi ID {{id}} trên máy này sẽ bị THAY bằng dữ liệu nhận (kể cả danh sách trận/đội). Thay đổi chưa gửi đi của máy này sẽ mất.",
              })}
            </p>
          </div>
        )}
      </form>
    </WsDialog>
  );
}
