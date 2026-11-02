import React from "react";
import { useTranslation } from "react-i18next";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { cx, ui } from "../../../../../components/ui";

/** Nội dung xác nhận xoá (nút hành động nằm ở chân modal). */
export default function DeleteConfirm() {
  const { t } = useTranslation();
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-400">
        <ExclamationTriangleIcon className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-1">
        <p className={cx("text-sm", ui.text)}>{t("competition_detail.confirm.delete_message")}</p>
        <p className="text-sm font-medium text-red-600 dark:text-red-400">{t("competition_detail.confirm.delete_warning")}</p>
      </div>
    </div>
  );
}
