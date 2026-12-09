/**
 * Ô "Thao tác" của 1 dòng trận: hành động chính cố định 1 vị trí
 * (Vào trận / Biên bản) + menu "Thêm" cho các hành động còn lại.
 * Chuẩn ERP: mọi nút có nhãn chữ + icon (dạng liên kết), menu "Thêm" có nhãn – tên truy cập giữ "Thao tác khác".
 *
 * actions: [{ key, label, icon, onClick, danger }] – đã lọc theo trạng thái.
 * primaryKey: key của hành động chính (nếu có trong actions).
 */
import React from "react";
import { Dropdown } from "antd";
import { useTranslation } from "react-i18next";
import { MoreButton, cx } from "../../../../../../components/ui";

// primaryVariant: giữ để tương thích (nút chính nay luôn dạng liên kết có nhãn)
export default function RowActions({ actions, primaryKey, className = "" }) {
  const { t } = useTranslation();
  const primary = actions.find((a) => a.key === primaryKey);
  const rest = actions.filter((a) => a !== primary);

  return (
    <div
      className={cx("flex items-center justify-end gap-0.5", className)}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {primary ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            primary.onClick();
          }}
          className="inline-flex h-7 min-w-[96px] items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[13px] font-medium text-ws-primary transition-colors hover:bg-ws-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary"
        >
          {primary.icon ? <primary.icon className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
          {primary.label}
        </button>
      ) : (
        <span className="inline-block min-w-[96px]" aria-hidden="true" />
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
          <MoreButton
            ariaLabel={t("ui.matches.more_actions", "Thao tác khác")}
            label={t("ui.common.more", "Thêm")}
            onClick={(e) => e.stopPropagation()}
          />
        </Dropdown>
      ) : (
        <span className="inline-block h-7 w-[60px]" aria-hidden="true" />
      )}
    </div>
  );
}
