import React from "react";
import { useTranslation } from "react-i18next";
import CouncilAllocation from "../../CompetitionDataDetail/components/shared/CouncilAllocation";

/** Phân bổ giám định cho Quyền / Võ nhạc (Võ nhạc cố định 7 GĐ theo nhóm tiêu chí). */
export default function RefereeAllocationSection({
  availableReferees,
  initialReferrers,
  onSave,
  configSystem,
  formatType,
  itemCount,
}) {
  const { t } = useTranslation();
  const isVon = formatType === "VON";
  const maxReferees = isVon ? 7 : parseInt(configSystem?.data?.so_giam_dinh || 5);

  const vonHint = (idx) => {
    if (idx === 0 || idx === 1) return t("competition_data_other.von_expertise");
    if (idx === 2 || idx === 3) return t("competition_data_other.von_artistry");
    if (idx === 4 || idx === 5) return t("competition_data_other.von_execution");
    if (idx === 6) return t("competition_data_other.chief_referee_full");
    return null;
  };

  return (
    <CouncilAllocation
      availableReferees={availableReferees}
      initialReferrers={initialReferrers}
      onSave={onSave}
      maxReferees={maxReferees}
      scopeText={itemCount ? t("ui.matches.alloc.scope_turn", { count: itemCount, defaultValue: "Áp dụng cho {{count}} lượt của nội dung này" }) : null}
      subtitle={t("ui.matches.alloc.count_cfg", "{{count}} giám định theo Cấu hình thi đấu", { count: maxReferees })}
      seatHint={isVon ? vonHint : null}
      refereeFilter={(ref, role) => !!ref[role] || isVon}
    />
  );
}
