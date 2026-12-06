import React, { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ArrowPathIcon, PencilSquareIcon, PlusIcon, TrashIcon, UserGroupIcon } from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, RowActions, SearchField, cx, ui } from "../../../../../components/ui";

const SEATS = [1, 2, 3, 4, 5, 6, 7];

/** Nút bật/tắt nhỏ trong cột "Có thể làm" */
const RoleToggle = ({ active, onClick, title, children, className = "" }) => (
  <button
    type="button"
    aria-pressed={!!active}
    title={title}
    onClick={onClick}
    className={cx(
      "inline-flex h-6 items-center justify-center rounded border px-1.5 text-xs font-medium leading-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary",
      active
        ? "border-ws-primary bg-ws-primary text-ws-on-primary"
        : "border-ws-line bg-ws-surface text-ws-muted hover:border-ws-control hover:text-ws-text",
      className
    )}
  >
    {children}
  </button>
);

export default function RefereeManagementPanel(props) {
  const searchTimer = useRef(null);
  useEffect(() => () => clearTimeout(searchTimer.current), []);
  const { t } = useTranslation();
  const {
    referees,
    loadingReferees,
    refSearch,
    setRefSearch,
    fetchReferees,
    handleOpenRefModal,
    handleDeleteReferee,
    handleDeleteAllReferees,
    handleToggleField,
    onOpenImport,
  } = props;

  const clickToChange = t("competition_management.click_to_change", "Click để thay đổi");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-ws-muted">
          {t("ui.referee.hint", "Vai trò lưu ngay khi bấm. Vị trí giám định dùng cho Phân bổ giám định trong từng nội dung")}
        </p>
        <SearchField
          id="cm-ref-search"
          value={refSearch}
          label={t("competition.search_referee")}
          placeholder={t("competition.search_referee")}
          onChange={(v) => {
            setRefSearch(v);
            // Figma M3b: chờ 300 ms sau khi ngừng gõ mới tìm (bản cũ gọi API mỗi phím)
            clearTimeout(searchTimer.current);
            searchTimer.current = setTimeout(() => fetchReferees(v), 300);
          }}
        />
      </div>

      {loadingReferees && referees.length === 0 ? (
        <Card>
          <div className={cx("flex items-center justify-center gap-2 py-10 text-sm", ui.muted)}>
            <ArrowPathIcon className="h-5 w-5 animate-spin" aria-hidden="true" />
            {t("competition_management.loading_referees")}
          </div>
        </Card>
      ) : referees.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={UserGroupIcon}
            title={t("competition_management.no_referees")}
            description={t("competition_management.no_referees_desc")}
            action={
              <Btn variant="primary" icon={PlusIcon} onClick={() => handleOpenRefModal("add")}>
                {t("competition_management.add_referee")}
              </Btn>
            }
          />
        </Card>
      ) : (
        <div className={ui.tableWrap}>
          <table className={cx(ui.table, "min-w-[820px]")}>
            <thead>
              <tr>
                <th scope="col" className={cx(ui.th, "w-[52px] text-center")}>{t("ui.common.row_index", "STT")}</th>
                <th scope="col" className={ui.th}>{t("competition_management.referee_name")}</th>
                <th scope="col" className={ui.th}>{t("competition_management.unit")}</th>
                <th scope="col" className={ui.th}>{t("competition_management.country")}</th>
                <th scope="col" className={ui.th}>{t("ui.competition.can_do", "Có thể làm")}</th>
                <th scope="col" className={cx(ui.th, "w-[1%] text-right")}>{t("competition_management.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {referees.map((ref, idx) => (
                <tr key={ref.id} className={cx(ui.tr, "hover:bg-ws-subtle")}>
                  <td className={cx(ui.td, "text-center text-ws-muted tabular-nums")}>{idx + 1}</td>
                  <td className={cx(ui.td, "font-medium")}>{ref.full_name}</td>
                  <td className={ui.td}>{ref.unit || <span className={ui.muted}>—</span>}</td>
                  <td className={ui.td}>{ref.country || <span className={ui.muted}>—</span>}</td>
                  <td className={ui.td}>
                    <div className="flex flex-wrap items-center gap-1">
                      <div className="inline-flex items-center gap-1" role="group" aria-label={t("competition_management.referee_group")}>
                        {SEATS.map((n) => (
                          <RoleToggle
                            key={n}
                            active={ref[`r${n}`]}
                            onClick={() => handleToggleField(ref, `r${n}`)}
                            title={`${t("ui.competition.seat_n", "Vị trí giám định {{n}}", { n })} – ${clickToChange}`}
                          >
                            {t("ui.competition.seat_short", "GĐ")}{n}
                          </RoleToggle>
                        ))}
                      </div>
                      <RoleToggle
                        active={ref.is_ref_machine}
                        onClick={() => handleToggleField(ref, "is_ref_machine")}
                        title={t("competition_management.click_assign_ref_machine")}
                      >
                        {t("ui.competition.ref_machine_short", "TT máy")}
                      </RoleToggle>
                      <RoleToggle
                        active={ref.is_ref_court}
                        onClick={() => handleToggleField(ref, "is_ref_court")}
                        title={t("competition_management.click_assign_ref_court")}
                      >
                        {t("ui.competition.ref_court_short", "TT sân")}
                      </RoleToggle>
                    </div>
                  </td>
                  <td className={cx(ui.td, "whitespace-nowrap text-right")}>
                    {/* Chuẩn ERP: nhãn chữ + icon; Xoá màu đỏ, xác nhận ở handleDeleteReferee */}
                    <RowActions
                      actions={[
                        { key: "edit", label: t("ui.competition.edit", "Sửa"), icon: PencilSquareIcon, onClick: () => handleOpenRefModal("edit", ref) },
                        {
                          key: "delete",
                          label: t("ui.common.delete", "Xoá"),
                          icon: TrashIcon,
                          danger: true,
                          onClick: () => handleDeleteReferee(ref.id),
                          props: { "aria-label": `${t("competition_management.delete")} ${ref.full_name || ""}`.trim() },
                        },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
