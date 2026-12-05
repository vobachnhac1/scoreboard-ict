import React from "react";
import { useTranslation } from "react-i18next";
import CouncilAllocation from "./shared/CouncilAllocation";

/** Phân bổ giám định cho nội dung Đối kháng (số GĐ theo cấu hình, mặc định 7). */
export default function RefereeAllocationSection({ availableReferees, initialReferrers, onSave, configSystem, itemCount }) {
  const { t } = useTranslation();
  const maxReferees = parseInt(configSystem?.data?.so_giam_dinh || 7);

  return (
    <CouncilAllocation
      availableReferees={availableReferees}
      initialReferrers={initialReferrers}
      onSave={onSave}
      maxReferees={maxReferees}
      scopeText={itemCount ? t("ui.matches.alloc.scope_match", { count: itemCount, defaultValue: "Áp dụng cho {{count}} trận của nội dung này" }) : null}
      subtitle={t("ui.matches.alloc.count_cfg", "{{count}} giám định theo Cấu hình thi đấu", { count: maxReferees })}
      refereeFilter={(ref, role) => ref[role] === 1}
    />
  );
}
