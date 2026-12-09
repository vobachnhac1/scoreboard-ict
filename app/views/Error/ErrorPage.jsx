import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowPathIcon, HomeIcon } from "@heroicons/react/24/outline";
import { Btn } from "../../components/ui";
import { SUPPORT_PHONE } from "../../common/contact";
import ErrorShell from "./ErrorShell";

export default function ErrorPage({ error }) {
  const navigate = useNavigate();
  const { t } = useTranslation();

  return (
    <ErrorShell
      code={t("ui.error.code_error", "Lỗi")}
      title={t("ui.error.error_title", "Đã xảy ra lỗi")}
      description={t("ui.error.error_desc", "Rất tiếc, hệ thống đã gặp sự cố không mong muốn.")}
      actions={
        <>
          <Btn variant="primary" icon={HomeIcon} onClick={() => navigate("/")}>
            {t("ui.error.go_home", "Về Tổng quan")}
          </Btn>
          <Btn icon={ArrowPathIcon} onClick={() => window.location.reload()}>
            {t("ui.error.reload", "Tải lại trang")}
          </Btn>
        </>
      }
    >
      {error && (
        <pre className="mt-4 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-red-200 bg-red-50 p-3 font-mono text-xs text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error.toString()}
        </pre>
      )}
      <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
        {t("ui.error.persist_hint", "Nếu lỗi vẫn tiếp tục, vui lòng liên hệ hỗ trợ: {{phone}}", { phone: SUPPORT_PHONE })}
      </p>
    </ErrorShell>
  );
}
