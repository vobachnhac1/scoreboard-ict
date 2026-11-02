import React from "react";
import { useTranslation } from "react-i18next";
import CouncilAllocation from "./shared/CouncilAllocation";

/** Phân bổ giám định cho nội dung Đối kháng (số GĐ theo cấu hình, mặc định 7). */
export default function RefereeAllocationSection({ availableReferees, initialReferrers, onSave, configSystem }) {
  const { t } = useTranslation();
  const maxReferees = parseInt(configSystem?.data?.so_giam_dinh || 7);

  return (
    <CouncilAllocation
      availableReferees={availableReferees}
      initialReferrers={initialReferrers}
      onSave={onSave}
      maxReferees={maxReferees}
      subtitle={t("ui.matches.alloc.count", "{{count}} giám định", { count: maxReferees })}
      refereeFilter={(ref, role) => ref[role] === 1}
    />
  );
}
