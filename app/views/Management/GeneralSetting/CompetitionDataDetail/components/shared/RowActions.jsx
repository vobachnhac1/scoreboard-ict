/**
 * Ô "Thao tác" của 1 dòng trận: hành động chính cố định 1 vị trí
 * (Vào trận / Biên bản) + menu ⋯ cho các hành động còn lại.
 *
 * actions: [{ key, label, icon, onClick, danger }] – đã lọc theo trạng thái.
 * primaryKey: key của hành động chính (nếu có trong actions).
 */
import React from "react";
import { Dropdown } from "antd";
import { useTranslation } from "react-i18next";
import { EllipsisHorizontalIcon } from "@heroicons/react/24/outline";
import { Btn, cx } from "../../../../../../components/ui";

export default function RowActions({ actions, primaryKey, primaryVariant = "soft", className = "" }) {
  const { t } = useTranslation();
  const primary = actions.find((a) => a.key === primaryKey);
  const rest = actions.filter((a) => a !== primary);

  return (
    <div
      className={cx("flex items-center justify-end gap-1.5", className)}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {primary ? (
        <Btn
          size="sm"
          variant={primaryVariant}
          icon={primary.icon}
          onClick={(e) => {
            e.stopPropagation();
            primary.onClick();
          }}
          className="min-w-[104px]"
        >
          {primary.label}
        </Btn>
      ) : (
        <span className="inline-block min-w-[104px]" aria-hidden="true" />
      )}
      {rest.length > 0 ? (
        <Dropdown
          trigger={["click"]}
          placement="bottomRight"
          menu={{
            items: rest.map((a) => ({
              key: a.key,
              danger: !!a.danger,
              label: a.label,
              icon: a.icon ? <a.icon className="h-4 w-4" /> : null,
            })),
            onClick: ({ key, domEvent }) => {
              domEvent?.stopPropagation?.();
              rest.find((a) => a.key === key)?.onClick();
            },
          }}
        >
          <button
            type="button"
            aria-label={t("ui.matches.more_actions", "Thao tác khác")}
            title={t("ui.matches.more_actions", "Thao tác khác")}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <EllipsisHorizontalIcon className="h-4 w-4" />
          </button>
        </Dropdown>
      ) : (
        <span className="inline-block h-8 w-8" aria-hidden="true" />
      )}
    </div>
  );
}
