import React, { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ArrowPathIcon, ArrowUpTrayIcon, MagnifyingGlassIcon, PlusIcon, TrashIcon, UserGroupIcon } from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, SectionTitle, cx, ui } from "../../../../../components/ui";

const SEATS = [1, 2, 3, 4, 5, 6, 7];

/** Nút bật/tắt nhỏ trong cột "Có thể làm" */
const RoleToggle = ({ active, onClick, title, children, className = "" }) => (
  <button
    type="button"
    aria-pressed={!!active}
    title={title}
    onClick={onClick}
    className={cx(
      "inline-flex h-7 items-center justify-center rounded-md border text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50",
      active
        ? "border-blue-600 bg-blue-600 text-white"
        : "border-slate-300 bg-white text-slate-500 hover:border-blue-400 hover:text-blue-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-400 dark:hover:text-blue-300",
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
      <SectionTitle
        title={
          <>
            {t("competition_management.referee_list")}{" "}
            <span className={cx("font-medium", ui.muted)}>({referees.length})</span>
          </>
        }
        description={t("competition_management.referee_list_desc")}
        actions={
          <>
            <div className="relative w-64 max-w-full">
              <label htmlFor="cm-ref-search" className="sr-only">
                {t("competition.search_referee")}
              </label>
              <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                id="cm-ref-search"
                type="search"
                placeholder={t("competition.search_referee") + "…"}
                className={cx(ui.input, "pl-9")}
                value={refSearch}
                onChange={(e) => {
                  const v = e.target.value;
                  setRefSearch(v);
                  // Figma M3b: chờ 300 ms sau khi ngừng gõ mới tìm (bản cũ gọi API mỗi phím)
                  clearTimeout(searchTimer.current);
                  searchTimer.current = setTimeout(() => fetchReferees(v), 300);
                }}
              />
            </div>
            {referees.length > 0 && (
              <Btn variant="danger-outline" icon={TrashIcon} onClick={handleDeleteAllReferees}>
                {t("competition_management.delete_all")}
              </Btn>
            )}
            {onOpenImport && (
              <Btn icon={ArrowUpTrayIcon} onClick={onOpenImport}>
                {t("ui.competition.import_excel", "Nhập từ Excel")}
              </Btn>
            )}
            <Btn variant="primary" icon={PlusIcon} onClick={() => handleOpenRefModal("add")}>
              {t("competition_management.add_referee")}
            </Btn>
          </>
        }
      />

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
                <th scope="col" className={ui.th}>{t("competition_management.referee_name")}</th>
                <th scope="col" className={ui.th}>{t("competition_management.unit")}</th>
                <th scope="col" className={ui.th}>{t("competition_management.country")}</th>
                <th scope="col" className={ui.th}>{t("ui.competition.can_do", "Có thể làm")}</th>
                <th scope="col" className={cx(ui.th, "text-right")}>{t("competition_management.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {referees.map((ref) => (
                <tr key={ref.id} className={cx(ui.tr, "hover:bg-slate-50 dark:hover:bg-slate-700/40")}>
                  <td className={ui.td}>
                    <div className={cx("font-semibold", ui.text)}>{ref.full_name}</div>
                    <div className={cx("text-xs", ui.muted)}>#{ref.id}</div>
                  </td>
                  <td className={ui.td}>{ref.unit || <span className={ui.muted}>—</span>}</td>
                  <td className={ui.td}>{ref.country || <span className={ui.muted}>—</span>}</td>
                  <td className={ui.td}>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-1" role="group" aria-label={t("competition_management.referee_group")}>
                        <span className={cx("mr-0.5 text-xs font-semibold", ui.muted)}>{t("ui.competition.seat_short", "GĐ")}</span>
                        {SEATS.map((n) => (
                          <RoleToggle
                            key={n}
                            active={ref[`r${n}`]}
                            onClick={() => handleToggleField(ref, `r${n}`)}
                            title={`${t("ui.competition.seat_n", "Vị trí giám định {{n}}", { n })} – ${clickToChange}`}
                            className="w-7"
                          >
                            {n}
                          </RoleToggle>
                        ))}
                      </div>
                      <RoleToggle
                        active={ref.is_ref_machine}
                        onClick={() => handleToggleField(ref, "is_ref_machine")}
                        title={t("competition_management.click_assign_ref_machine")}
                        className="px-2"
                      >
                        {t("ui.competition.ref_machine_short", "TT máy")}
                      </RoleToggle>
                      <RoleToggle
                        active={ref.is_ref_court}
                        onClick={() => handleToggleField(ref, "is_ref_court")}
                        title={t("competition_management.click_assign_ref_court")}
                        className="px-2"
                      >
                        {t("ui.competition.ref_court_short", "TT sân")}
                      </RoleToggle>
                    </div>
                  </td>
                  <td className={cx(ui.td, "whitespace-nowrap text-right")}>
                    <div className="inline-flex items-center gap-1">
                      <Btn size="sm" onClick={() => handleOpenRefModal("edit", ref)}>
                        {t("ui.competition.edit", "Sửa")}
                      </Btn>
                      <Btn
                        size="sm"
                        variant="danger-outline"
                        aria-label={`${t("competition_management.delete")} ${ref.full_name || ""}`.trim()}
                        onClick={() => handleDeleteReferee(ref.id)}
                      >
                        {t("competition_management.delete")}
                      </Btn>
                    </div>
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
