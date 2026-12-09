import React from "react";
import { QuestionMarkCircleIcon } from "@heroicons/react/24/outline";
import { cx, ui } from "../../../../../components/ui";

/** Nội dung xác nhận hành động (nút hành động nằm ở chân modal). */
export default function ActionConfirm({ message }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
        <QuestionMarkCircleIcon className="h-5 w-5" aria-hidden="true" />
      </span>
      <p className={cx("pt-2 text-sm", ui.text)}>{message}</p>
    </div>
  );
}
