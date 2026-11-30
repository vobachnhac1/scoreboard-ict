import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeftIcon, HomeIcon } from "@heroicons/react/24/outline";
import { Btn } from "../../components/ui";
import ErrorShell from "./ErrorShell";

export default function NotFound() {
  const navigate = useNavigate();
  const { t } = useTranslation();

  return (
    <ErrorShell
      code={t("ui.error.code_404", "Lỗi 404")}
      title={t("ui.error.not_found_title", "Không tìm thấy trang này")}
      description={t("ui.error.not_found_desc", "Đường dẫn có thể đã đổi, hoặc tính năng chưa có trong gói hiện tại.")}
      actions={
        <>
          <Btn variant="primary" icon={HomeIcon} onClick={() => navigate("/")}>
            {t("ui.error.go_home", "Về Tổng quan")}
          </Btn>
          <Btn icon={ArrowLeftIcon} onClick={() => navigate(-1)}>
            {t("ui.error.go_back", "Quay lại trang trước")}
          </Btn>
        </>
      }
    />
  );
}
