import React, { useState, useEffect } from "react";
import axios from "axios";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ChartBarIcon,
  DocumentTextIcon,
  PencilSquareIcon,
  PlayIcon,
  PrinterIcon,
  Squares2X2Icon,
  TableCellsIcon,
  TrashIcon,
  TrophyIcon,
} from "@heroicons/react/24/outline";
import { Constants } from "../../../../common/Constants";
import { useAppDispatch, useAppSelector } from "../../../../config/redux/store";
import { fetchConfigSystem } from "../../../../config/redux/controller/configSystemSlice";
import useConfirmModal from "../../../../hooks/useConfirmModal";
import ConfirmModal from "../../../../components/ConfirmModal";
import { Btn, Card, cx, EmptyState, Kbd, PageHeader, Pagination, Pill, RowActions as KitRowActions, Tabs, ui } from "../../../../components/ui";

import TeamCard, { TYPE_LABEL_KEYS } from "./components/TeamCard";
import DeleteConfirm from "./components/DeleteConfirm";
import DataFormOther from "./components/DataFormOther";
import VonResultForm from "./components/VonResultForm";
import ResultForm from "./components/ResultForm";
import RefereeAllocationSection from "./components/RefereeAllocationSection";
import QuyenReportForm from "./components/QuyenReportForm";
import VonReportForm from "./components/VonReportForm";
import ModalShell from "../CompetitionDataDetail/components/shared/ModalShell";
import RowActions from "../CompetitionDataDetail/components/shared/RowActions";
import {
  MatchFilterBar,
  StatusPill,
  useRememberedTab,
  ViewToggle,
} from "../CompetitionDataDetail/components/shared/MatchListParts";

const DATA_FORM_ID = "other-match-data-form";
// Thứ tự hiển thị hành động (giữ như danh sách hành động cũ)
const ACTION_ORDER = [
  Constants.ACTION_MATCH_START,
  Constants.ACTION_MATCH_RESULT,
  Constants.ACTION_MATCH_REPORT,
  Constants.ACTION_UPDATE,
  Constants.ACTION_DELETE,
];

/** Xếp hạng: tổng điểm giảm dần, hoà thì so điểm GĐ cao nhất, rồi điểm GĐ thấp nhất */
const rankRows = (rows) =>
  [...rows]
    .filter((row) => row.match_status === "FIN" && row.scores?.total > 0)
    .sort((a, b) => {
      const bTotal = b.scores?.total || 0;
      const aTotal = a.scores?.total || 0;
      if (bTotal !== aTotal) return bTotal - aTotal;

      const getJudgeScores = (scores) => {
        if (!scores) return [];
        return Object.keys(scores)
          .filter((key) => key.startsWith("judge"))
          .map((key) => Number(scores[key]))
          .filter((val) => !isNaN(val));
      };
      const aJudgeScores = getJudgeScores(a.scores);
      const bJudgeScores = getJudgeScores(b.scores);
      if (aJudgeScores.length > 0 && bJudgeScores.length > 0) {
        const aMax = Math.max(...aJudgeScores);
        const bMax = Math.max(...bJudgeScores);
        if (bMax !== aMax) return bMax - aMax;
        const aMin = Math.min(...aJudgeScores);
        const bMin = Math.min(...bJudgeScores);
        if (bMin !== aMin) return bMin - aMin;
      }
      return 0;
    });

export default function CompetitionDataOther() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { id } = useParams();

  const [loading, setLoading] = useState(true);
  const [sheetData, setSheetData] = useState(null);
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  // State cho modal actions
  const [openActions, setOpenActions] = useState(null);

  // State cho filter và view
  const [filterStatus, setFilterStatus] = useState("ALL"); // ALL, WAI, IN, FIN, CAN
  const [filterType, setFilterType] = useState("ALL"); // ALL, DOL, SOL, TUV, DAL, VON

  const { modalProps, showAlert, showError, showSuccess } = useConfirmModal();
  const [viewMode, setViewMode] = useState("table"); // table, grid, rank
  const [itemsPerPage, setItemsPerPage] = useState(20);
  const [activeTab, setActiveTab] = useRememberedTab("other", id, "matches");
  const [availableReferees, setAvailableReferees] = useState([]);

  const configSystem = useAppSelector((state) => state.configSystem);
  // Phím tắt trang (Figma M6): Enter = Vào lượt tiếp theo, Ctrl/⌘+P = In
  const hotkeyRef = React.useRef({});
  useEffect(() => {
    const onKey = (e) => {
      const el = document.activeElement;
      const typing = el && (["input", "textarea", "select", "button", "a"].includes(el.tagName.toLowerCase()) || el.isContentEditable);
      if (document.querySelector('[role="dialog"], .ant-modal-wrap')) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        hotkeyRef.current.print?.();
      } else if (e.key === "Enter" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (hotkeyRef.current.enter) { e.preventDefault(); hotkeyRef.current.enter(); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    dispatch(fetchConfigSystem());
    fetchData();
    fetchAvailableReferees();
  }, [id]);

  // Reset page khi filter thay đổi
  useEffect(() => {
    setPage(1);
  }, [filterStatus, filterType, search]);

  const fetchAvailableReferees = async () => {
    try {
      const response = await axios.get("http://localhost:6789/api/referees");
      if (response.data.success) {
        setAvailableReferees(response.data.data);
      }
    } catch (error) {
      console.error("Error fetching referees:", error);
    }
  };

  const handleSaveReferrers = async (newReferrers) => {
    try {
      await axios.put(`http://localhost:6789/api/competition-dk/${id}`, {
        ...sheetData,
        referrers: newReferrers,
      });
      setSheetData({ ...sheetData, referrers: newReferrers });
      showSuccess(t("competition_data_other.save_referees_success"));
    } catch (error) {
      console.error("Error saving referrers:", error);
      showError(t("competition_data_other.save_referees_error") + ": " + error.message);
    }
  };

  const fetchData = async () => {
    try {
      setLoading(true);
      const response = await axios.get(`http://localhost:6789/api/competition-dk/${id}`);
      if (response?.data?.success && response?.data?.data) {
        const data = response.data.data;
        setSheetData(data);
        if (data.data && data.data.length > 0) {
          // Lấy danh sách matches/teams từ database
          const matchesResponse = await axios.get(`http://localhost:6789/api/competition-match-team/by-dk/${id}`);
          const matches = matchesResponse.data.success ? matchesResponse.data.data : [];
          setRows(
            matches?.map((m) => ({
              ...m,
              match_id: m.id,
              referrers: m.referrers || [],
            }))
          );
        }
      }
    } catch (error) {
      console.error("Error fetching data:", error);
      showError(t("competition_data_other.load_data_error") + ": " + (error.response?.data?.message || error.message));
    } finally {
      setLoading(false);
    }
  };

  // File này chỉ xử lý format DOL/SOL/TUV/DAL/VON – phát hiện format từ ô đầu tiên
  const formatType = sheetData?.data?.[0]?.[0] || "DOL";

  const closeModal = () => setOpenActions({ ...openActions, isOpen: false });
  const openAction = (key, row) => setOpenActions({ isOpen: true, key, row });

  const ACTION_DEFS = {
    [Constants.ACTION_MATCH_START]: { label: t("ui.matches.enter_turn", "Vào lượt"), icon: PlayIcon, run: (row) => handleMatchStart(row) },
    [Constants.ACTION_MATCH_RESULT]: { label: t("competition_data_other.action_result"), icon: ChartBarIcon },
    [Constants.ACTION_MATCH_REPORT]: { label: t("competition_data_other.action_report"), icon: DocumentTextIcon },
    [Constants.ACTION_UPDATE]: { label: t("competition_data_other.action_update"), icon: PencilSquareIcon },
    [Constants.ACTION_DELETE]: { label: t("competition_data_other.action_delete"), icon: TrashIcon, danger: true },
  };

  // Lấy actions theo status cho format DOL/SOL/TUV/DAL
  const getActionsByStatus = (status) => {
    switch (status) {
      case "FIN": // Kết thúc
        return [Constants.ACTION_MATCH_RESULT, Constants.ACTION_MATCH_REPORT];
      case "IN": // Đang diễn ra
        return [Constants.ACTION_MATCH_START];
      case "WAI": // Chờ
        return [Constants.ACTION_MATCH_START, Constants.ACTION_UPDATE, Constants.ACTION_DELETE];
      default:
        return [Constants.ACTION_UPDATE, Constants.ACTION_DELETE];
    }
  };

  /** Hành động của 1 dòng + hành động chính (Vào trận khi Chờ/Đang đấu, Biên bản khi Kết thúc) */
  const rowActionProps = (row) => {
    const status = row.match_status || "WAI";
    const allowed = getActionsByStatus(status);
    const actions = ACTION_ORDER.filter((k) => allowed.includes(k)).map((key) => {
      const def = ACTION_DEFS[key];
      return {
        key,
        label: def.label,
        icon: def.icon,
        danger: def.danger,
        onClick: () => (def.run ? def.run(row) : openAction(key, row)),
      };
    });
    const primaryKey = allowed.includes(Constants.ACTION_MATCH_START)
      ? Constants.ACTION_MATCH_START
      : allowed.includes(Constants.ACTION_MATCH_REPORT)
        ? Constants.ACTION_MATCH_REPORT
        : null;
    // Figma M6: lượt đang thi = nút Chính "Vào lại"; còn lại nút Phụ
    const resume = primaryKey === Constants.ACTION_MATCH_START && status === "IN";
    if (resume) {
      const i = actions.findIndex((a) => a.key === primaryKey);
      actions[i] = { ...actions[i], label: t("ui.matches.resume", "Vào lại") };
    }
    return { actions, primaryKey, primaryVariant: resume ? "primary" : "secondary" };
  };

  const tableData = rows.map((row, index) => ({ key: index, id: index, ...row }));

  // Xử lý cập nhật - Format DOL/SOL/TUV/DAL
  const handleUpdate = async (formData) => {
    try {
      const row = openActions.row;
      const athletes = formData.athletes || [];
      const matchType = formData.match_type || row.match_type;

      // 1. Tạo các rows cho Excel (mỗi VĐV là 1 row)
      const excelRows = athletes.map((athlete) => [
        formatType,
        formData.match_no || row.match_no,
        athlete.athlete_name || "",
        athlete.athlete_unit || "",
        matchType,
      ]);

      // 2. Cập nhật các dòng của đội trong sheet + danh sách VĐV (số VĐV đổi → máy chủ dồn dòng các đội sau)
      if (row.match_id) {
        await axios.put(`http://localhost:6789/api/competition-match-team/${row.match_id}/with-rows`, {
          rows: excelRows,
          athletes: athletes.map((a) => ({ name: a.athlete_name || "", unit: a.athlete_unit || "" })),
          ...(typeof formData.team_name === "string" ? { team_name: formData.team_name } : {}),
        });
      } else {
        // Chưa có bản ghi đội: chỉ sửa được đúng các dòng hiện có
        const oldNumRows = row.raw_data?.length || row.athletes?.length || 1;
        if (excelRows.length !== oldNumRows) {
          throw new Error(t("competition_data_other.update_error"));
        }
        for (let i = 0; i < excelRows.length; i++) {
          await axios.put(`http://localhost:6789/api/competition-dk/${id}/row/${row.row_index + i}`, { data: excelRows[i] });
        }
      }

      // 3. Nếu có match_id, cập nhật match_status và thông tin điểm số vào database
      if (row.match_id) {
        await axios.put(`http://localhost:6789/api/competition-match-team/${row.match_id}/status`, {
          status: formData.match_status,
        });
        await axios.put(`http://localhost:6789/api/competition-match-team/${row.match_id}/scores`, {
          scores: formData.scores,
        });
      }

      // 4. Reload data để đồng bộ
      await fetchData();

      setOpenActions({ ...openActions, isOpen: false });
      showSuccess(t("competition_data_other.update_success"));
    } catch (error) {
      console.error("Error updating:", error);
      showError(t("competition_data_other.update_error") + ": " + (error.response?.data?.message || error.message));
    }
  };

  // Xử lý xóa 1 đội/VĐV (mọi định dạng DOL/SOL/TUV/DAL/VON): server xoá đội + các dòng của đội trong sheet
  // và dồn row_index các đội phía sau trong 1 giao dịch (trước đây lọc sheet theo row_index cũ → xoá lần 2 lệch dòng).
  const handleDelete = async () => {
    try {
      const teamToDelete = openActions.row;
      await axios.delete(`http://localhost:6789/api/competition-match-team/${teamToDelete.match_id}/with-rows`);
      await fetchData();
      setOpenActions({ ...openActions, isOpen: false });
      showSuccess(t("competition_data_other.delete_success"));
    } catch (error) {
      console.error("Error deleting:", error);
      showError(t("competition_data_other.delete_error") + ": " + (error.response?.data?.message || error.message));
    }
  };

  // Xử lý vào trận - Quyền / Võ nhạc
  const handleMatchStart = async (row) => {
    const _match_type = row?.match_type ?? null;
    let isBlocked = false;
    if (_match_type == "VON") {
      isBlocked = !configSystem.data.ap_dung_vonhac;
    }
    if (_match_type != "VON") {
      isBlocked = !configSystem.data.ap_dung_quyen;
    }
    if (isBlocked) {
      await showError(
        _match_type == "VON"
          ? t("ui.matches.vonhac_disabled", "Bảng điểm Võ nhạc đang tắt. Bật “Dùng bảng điểm Võ nhạc” trong Cấu hình thi đấu › Chế độ áp dụng.")
          : t("ui.matches.quyen_disabled", "Bảng điểm Quyền đang tắt. Bật “Dùng bảng điểm Quyền” trong Cấu hình thi đấu › Chế độ áp dụng.")
      );
      return;
    }

    try {
      // Nếu chưa có match_id, tạo team mới
      if (!row.match_id) {
        const createPayload = {
          competition_dk_id: id,
          match_no: row?.match_no,
          match_name: row?.match_name,
          match_type: row?.match_type,
          team_name: row?.team_name,
          athletes:
            row?.athletes?.map((a) => ({
              name: a.athlete_name,
              unit: a.athlete_unit,
            })) || [],
          config_system: configSystem?.data || {},
          referrers: sheetData?.referrers || [],
          row_index: row?.row_index,
        };
        const createResponse = await axios.post("http://localhost:6789/api/competition-match-team", createPayload);
        row.match_id = createResponse.data.data.id;
      }

      // Cập nhật status thành 'IN'
      await axios.put(`http://localhost:6789/api/competition-match-team/${row.match_id}/status`, {
        status: "IN",
      });

      const matchData = {
        match_id: row?.match_id,
        match_no: row?.match_no,
        match_name: row?.match_name,
        team_name: row?.team_name,
        match_type: row?.match_type,
        athletes: row?.athletes || [],
        match_status: "IN",
        ten_giai_dau: configSystem?.data?.ten_giai_dau || "",
        ten_mon_thi: configSystem?.data?.bo_mon || "",
        config_system: configSystem?.data || {},
        competition_dk_id: id,
        row_index: row?.row_index,
        scores: row?.scores || {},
        referrers: sheetData?.referrers || [],
      };

      if (_match_type == "VON") {
        navigate("/bang-diem/vo-nhac", {
          state: { matchData, returnUrl: `/management/competition-data-other/${id}` },
        });
      } else {
        navigate("/bang-diem/quyen", {
          state: { matchData, returnUrl: `/management/competition-data-other/${id}` },
        });
      }
    } catch (error) {
      console.error("Error starting match:", error);
      showError(t("competition_data_other.start_match_error") + ": " + (error.response?.data?.message || error.message));
    }
  };

  /* ---------------------------------------------------------------- */
  /* Modal                                                              */
  /* ---------------------------------------------------------------- */
  const renderModal = () => {
    if (!openActions?.isOpen) return null;
    const row = openActions.row;
    const isVon = row?.match_type === "VON";
    const label = `${t("ui.matches.code", "Mã")} ${row?.match_no ?? ""}`;
    const closeBtn = <Btn onClick={closeModal}>{t("ui.matches.close", "Đóng")}</Btn>;

    switch (openActions.key) {
      case Constants.ACTION_MATCH_RESULT:
        return (
          <ModalShell
            size={isVon ? "2xl" : "lg"}
            title={`${t("competition_data_other.modal_detailed_score_table")} · ${label}`}
            subtitle={isVon ? `${t("competition_data_other.type_vo_nhac")} · 7 ${t("competition_data_other.form_judge")}` : row?.match_name}
            onClose={closeModal}
            footer={closeBtn}
          >
            {isVon ? (
              <VonResultForm row={row} referrers={row?.referrers || []} />
            ) : (
              <ResultForm row={row} soGiamDinh={configSystem?.data?.so_giam_dinh || 5} referrers={row?.referrers || []} />
            )}
          </ModalShell>
        );
      case Constants.ACTION_UPDATE:
        return (
          <ModalShell
            size="xl"
            // Chuẩn ERP: tiêu đề gọi tên đối tượng, chân = Huỷ + MỘT nút chính gọi tên hành động
            title={t("ui.matches.edit_turn_title", "Sửa lượt thi – {{label}}", { label: [label, (row?.athletes || []).map((a) => a.athlete_name).filter(Boolean).join(", ") || row?.team_name].filter(Boolean).join(" · ") })}
            onClose={closeModal}
            closeOnBackdrop={false}
            footer={<>
              <Btn onClick={closeModal}>{t("ui.common.cancel", "Huỷ")}</Btn>
              <Btn variant="primary" type="submit" form={DATA_FORM_ID}>{t("ui.common.save_changes", "Lưu thay đổi")}</Btn>
            </>}
          >
            <DataFormOther
              formId={DATA_FORM_ID}
              row={row}
              onSubmit={handleUpdate}
              showAlert={showAlert}
              soGiamDinh={configSystem?.data?.so_giam_dinh || 5}
              referrers={row?.referrers || []}
            />
          </ModalShell>
        );
      case Constants.ACTION_MATCH_REPORT:
        return (
          <ModalShell
            size="xl"
            title={`${t("competition_data_other.modal_match_report")} · ${label}`}
            onClose={closeModal}
            bodyClassName="bg-slate-100 dark:bg-slate-900"
            footer={<>
              {closeBtn}
              <Btn variant="primary" icon={PrinterIcon} onClick={() => window.print()}>{t("competition_detail.modals.print_report")}</Btn>
            </>}
          >
            {isVon ? (
              <VonReportForm row={row} onCancel={closeModal} referrers={row?.referrers || []} soGiamDinh={7} />
            ) : (
              <QuyenReportForm row={row} onCancel={closeModal} referrers={row?.referrers || []} soGiamDinh={configSystem?.data?.so_giam_dinh || 5} />
            )}
          </ModalShell>
        );
      case Constants.ACTION_DELETE:
        return (
          <ModalShell
            size="sm"
            title={t("competition_data_other.action_confirm_delete")}
            onClose={closeModal}
            footer={<>
              <Btn onClick={closeModal}>{t("competition_data_other.keep_record")}</Btn>
              <Btn variant="danger" icon={TrashIcon} onClick={handleDelete}>{t("competition_data_other.confirm_delete")}</Btn>
            </>}
          >
            <DeleteConfirm />
          </ModalShell>
        );
      default:
        return null;
    }
  };

  /* ---------------------------------------------------------------- */
  /* Lọc & phân trang                                                   */
  /* ---------------------------------------------------------------- */
  const filteredData = tableData.filter((row) => {
    if (filterStatus !== "ALL" && (row.match_status || "WAI") !== filterStatus) return false;
    if (filterType !== "ALL" && row.match_type !== filterType) return false;
    if (search) {
      const searchLower = search.toLowerCase();
      const matchNo = String(row.match_no || "").toLowerCase();
      const matchName = String(row.match_name || "").toLowerCase();
      const teamName = String(row.team_name || "").toLowerCase();
      const athleteNames = (row.athletes || []).map((a) => String(a.athlete_name || "").toLowerCase()).join(" ");
      return (
        matchNo.includes(searchLower) ||
        matchName.includes(searchLower) ||
        teamName.includes(searchLower) ||
        athleteNames.includes(searchLower)
      );
    }
    return true;
  });

  const sortedData = [...filteredData].sort((a, b) => Number(a.match_no) - Number(b.match_no));
  const paginatedData = sortedData.slice((page - 1) * itemsPerPage, page * itemsPerPage);

  const typeLabel = formatType === "VON" ? t("ui.matches.type_von", "Võ nhạc") : t("ui.matches.type_quyen", "Quyền");
  const breadcrumb = [
    { label: t("ui.nav.competition", "Giải & nội dung"), to: "/management/general-setting/competition-management" },
    { label: typeLabel },
    ...(sheetData?.sheet_name ? [{ label: sheetData.sheet_name }] : []),
  ];

  if (loading) {
    return (
      <>
        <PageHeader breadcrumb={breadcrumb} title={t("competition_data_other.loading")} />
        <Card className={cx("text-center text-sm", ui.muted)}>{t("competition_data_other.loading")}</Card>
        <ConfirmModal {...modalProps} />
      </>
    );
  }

  if (!sheetData) {
    return (
      <>
        <PageHeader breadcrumb={breadcrumb} />
        <Card padded={false}><EmptyState icon={TableCellsIcon} title={t("competition_data_other.no_data_found")} /></Card>
        <ConfirmModal {...modalProps} />
      </>
    );
  }

  const finishedRows = tableData.filter((r) => r.match_status === "FIN");
  const liveRows = tableData.filter((r) => r.match_status === "IN");
  const byNo = (a, b) => Number(a.match_no || 0) - Number(b.match_no || 0);
  const nextRow = [...liveRows].sort(byNo)[0] || tableData.filter((r) => (r.match_status || "WAI") === "WAI").sort(byNo)[0] || null;
  const goNext = () => nextRow && handleMatchStart(nextRow);
  hotkeyRef.current = { enter: activeTab === "matches" && nextRow ? goNext : null, print: () => window.print() };
  const judgeCount = formatType === "VON" ? 7 : parseInt(configSystem?.data?.so_giam_dinh || 5);
  const hasCancelled = tableData.some((r) => r.match_status === "CAN");
  const pad2 = (v) => (v == null || v === "" ? "—" : /^\d$/.test(String(v)) ? `0${v}` : String(v));
  const showScore = (row) =>
    row.scores?.total != null && row.scores?.total !== "" ? (
      <span className={cx("tabular-nums font-semibold", ui.text)}>{row.scores.total}</span>
    ) : (
      <span className={ui.muted}>—</span>
    );

  /** Figma M6: tên VĐV (đậm vừa) + đơn vị (chú thích) */
  const unitAndAthletes = (row) => (
    <div className="min-w-0">
      <div className={cx("truncate font-medium", ui.text)}>
        {(row.athletes || []).map((a) => a.athlete_name).filter(Boolean).join(", ") || t("competition_data_other.no_athletes")}
      </div>
      <div className={cx("truncate text-xs", ui.muted)}>{row.team_name || "—"}</div>
    </div>
  );

  const renderRank = () => {
    const ranked = rankRows(filteredData);
    if (ranked.length === 0) {
      return (
        <Card padded={false}>
          <EmptyState
            icon={TrophyIcon}
            title={t("competition_data_other.no_ranking_results")}
            description={t("competition_data_other.only_completed_ranked")}
          />
        </Card>
      );
    }
    return (
      <div className={ui.tableWrap}>
        <table className={cx(ui.table, "min-w-[760px]")}>
          <thead>
            <tr>
              <th scope="col" className={cx(ui.th, "w-20 text-center")}>{t("competition_data_other.rank")}</th>
              <th scope="col" className={cx(ui.th, "w-20")}>{t("ui.matches.code", "Mã")}</th>
              <th scope="col" className={ui.th}>{t("competition_data_other.unit_team")}</th>
              <th scope="col" className={ui.th}>{t("competition_data_other.column_content")}</th>
              <th scope="col" className={cx(ui.th, "text-right")}>{t("competition_data_other.score")}</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((row, index) => (
              <tr key={row.match_id ? `rank-${row.match_id}` : `rank-row-${index}`} className={ui.tr}>
                <td className={cx(ui.td, "text-center")}>
                  {index < 3 ? <Pill tone={index === 0 ? "amber" : index === 1 ? "slate" : "purple"}>{index + 1}</Pill> : <span className="font-semibold">{index + 1}</span>}
                </td>
                <td className={cx(ui.td, "font-bold tabular-nums")}>{row.match_no}</td>
                <td className={cx(ui.td, "max-w-[280px]")}>{unitAndAthletes(row)}</td>
                <td className={ui.td}>{row.match_name}</td>
                <td className={cx(ui.td, "text-right")}>
                  <div className="text-lg font-bold tabular-nums text-blue-700 dark:text-blue-300">{row.scores?.total || 0}</div>
                  {row.scores && (
                    <div className={cx("text-xs tabular-nums", ui.muted)}>
                      {Object.keys(row.scores)
                        .filter((key) => key.startsWith("judge"))
                        .sort()
                        .map((key) => `${t("ui.matches.alloc.judge_short", "GĐ")}${key.replace("judge", "")}: ${row.scores[key]}`)
                        .join(" · ")}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div>
      <PageHeader
        breadcrumb={breadcrumb}
        title={sheetData.sheet_name}
        subtitle={
          <span data-testid="other-summary">
            {[
              t("ui.matches.count_turns", "{{count}} lượt", { count: tableData.length }),
              t("ui.matches.count_done", "{{count}} đã xong", { count: finishedRows.length }),
              t("ui.matches.count_live_turn", "{{count}} đang thi", { count: liveRows.length }),
              t("ui.matches.alloc.count", "{{count}} giám định", { count: judgeCount }),
            ].join(" · ")}
          </span>
        }
        actions={
          <>
            <Btn aria-pressed={viewMode === "rank"} onClick={() => { setActiveTab("matches"); setViewMode(viewMode === "rank" ? "table" : "rank"); }}>
              {t("ui.matches.view_rank", "Xếp hạng")}
            </Btn>
            <Btn onClick={() => window.print()}>
              {t("ui.matches.print", "In")} <Kbd>Ctrl P</Kbd>
            </Btn>
            <Btn variant="primary" onClick={goNext} disabled={!nextRow}>
              {t("ui.matches.next_turn", "Vào lượt tiếp theo")}
              <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
            </Btn>
          </>
        }
        tabs={
          <Tabs
            value={activeTab}
            onChange={setActiveTab}
            items={[
              { key: "matches", label: t("ui.matches.tab_list_other", "Danh sách lượt") },
              { key: "referrers", label: t("ui.matches.tab_alloc", "Phân bổ giám định") },
              { key: "results", label: t("ui.matches.tab_results", "Kết quả & biên bản"), count: finishedRows.length },
            ]}
          />
        }
      />

      {activeTab === "matches" && (
        <>
          <MatchFilterBar
            rows={tableData}
            status={filterStatus}
            onStatus={setFilterStatus}
            search={search}
            onSearch={setSearch}
            searchPlaceholder={t("ui.matches.search_turn_ph", "Tìm mã lượt, VĐV, đơn vị")}
            kind="turn"
            statuses={hasCancelled ? ["WAI", "IN", "FIN", "CAN"] : ["WAI", "IN", "FIN"]}
            extra={
              <>
                <label htmlFor="matches-type-filter" className="sr-only">
                  {t("ui.matches.type_filter", "Loại nội dung")}
                </label>
                <select
                  id="matches-type-filter"
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className={cx(ui.select, "!w-auto min-w-[160px]")}
                >
                  <option value="ALL">{t("competition_data_other.filter_all_content")}</option>
                  {Object.keys(TYPE_LABEL_KEYS).map((k) => (
                    <option key={k} value={k}>{t(TYPE_LABEL_KEYS[k])}</option>
                  ))}
                </select>
                <ViewToggle
                  label={t("ui.matches.view_mode", "Chế độ xem")}
                  value={viewMode}
                  onChange={setViewMode}
                  items={[
                    { key: "table", label: t("ui.matches.view_table", "Bảng"), icon: TableCellsIcon },
                    { key: "grid", label: t("ui.matches.view_grid", "Lưới"), icon: Squares2X2Icon },
                  ]}
                />
              </>
            }
          />

          {viewMode === "rank" ? (
            renderRank()
          ) : sortedData.length === 0 ? (
            <Card padded={false}>
              <EmptyState
                icon={TableCellsIcon}
                title={t("competition_data_other.no_data_found")}
                description={t("competition_data_other.try_filters")}
              />
            </Card>
          ) : (
            <>
              {viewMode === "grid" ? (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {paginatedData.map((row, index) => (
                    <TeamCard
                      key={row.match_id ? `match-id-${row.match_id}` : `row-index-${index}`}
                      row={row}
                      {...rowActionProps(row)}
                      onDoubleClick={(r) => openAction(Constants.ACTION_UPDATE, r)}
                    />
                  ))}
                </div>
              ) : (
                <div className={ui.tableWrap}>
                  <table className={cx(ui.table, "min-w-[860px]")}>
                    <thead>
                      <tr>
                        <th scope="col" className={cx(ui.th, "w-20")}>{t("ui.matches.code", "Mã")}</th>
                        <th scope="col" className={ui.th}>{t("ui.matches.col_athlete", "Vận động viên")}</th>
                        <th scope="col" className={ui.th}>{t("ui.matches.col_form", "Bài")}</th>
                        <th scope="col" className={cx(ui.th, "w-48")}>{t("ui.matches.col_status", "Trạng thái")}</th>
                        <th scope="col" className={cx(ui.th, "w-28 text-right")}>{t("ui.matches.col_total", "Tổng")}</th>
                        <th scope="col" className={cx(ui.th, "w-[1%] text-right")}>
                          {t("ui.matches.col_actions", "Thao tác")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedData.map((row, index) => {
                        const live = row.match_status === "IN";
                        return (
                        <tr
                          key={row.match_id ? `match-id-${row.match_id}` : `row-index-${index}`}
                          className={cx(ui.tr, live ? "bg-ws-subtle" : "hover:bg-ws-subtle")}
                          onDoubleClick={() => openAction(Constants.ACTION_UPDATE, row)}
                        >
                          <td className={cx(ui.td, "tabular-nums", ui.text, live && "shadow-[inset_4px_0_0_var(--ws-primary)]")}>{pad2(row.match_no)}</td>
                          <td className={cx(ui.td, "max-w-[340px]")}>{unitAndAthletes(row)}</td>
                          <td className={cx(ui.td, "max-w-[260px]")}>
                            <div className={cx("truncate", ui.text)}>{row.match_name || "—"}</div>
                            <div className={cx("truncate text-xs", ui.muted)}>{TYPE_LABEL_KEYS[row.match_type] ? t(TYPE_LABEL_KEYS[row.match_type]) : row.match_type || ""}</div>
                          </td>
                          <td className={ui.td}><StatusPill status={row.match_status || "WAI"} kind="turn" /></td>
                          <td className={cx(ui.td, "text-right")}>{row.match_status === "FIN" ? showScore(row) : <span className={ui.muted}>—</span>}</td>
                          <td className={cx(ui.td, "whitespace-nowrap")}><RowActions {...rowActionProps(row)} /></td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <Pagination
                page={page}
                pageSize={itemsPerPage}
                total={sortedData.length}
                onPage={setPage}
                onPageSize={(n) => { setItemsPerPage(n); setPage(1); }}
                labels={{
                  showing: (from, to, total) => t("ui.matches.showing", "Hiển thị {{from}}–{{to}} / {{total}}", { from, to, total }),
                  perPage: t("ui.matches.per_page", "Mỗi trang"),
                  prev: t("ui.matches.prev", "Trước"),
                  next: t("ui.matches.next", "Sau"),
                }}
              />
            </>
          )}
        </>
      )}

      {activeTab === "referrers" && (
        <RefereeAllocationSection
          availableReferees={availableReferees}
          initialReferrers={sheetData?.referrers || []}
          onSave={handleSaveReferrers}
          configSystem={configSystem}
          formatType={formatType}
          itemCount={rows.length}
        />
      )}

      {activeTab === "results" && (
        finishedRows.length === 0 ? (
          <Card padded={false}>
            <EmptyState
              icon={DocumentTextIcon}
              title={t("ui.matches.results_empty_other", "Chưa có lượt thi nào kết thúc")}
              description={t("ui.matches.results_empty_desc_other", "Biên bản sẽ có ở đây khi lượt thi kết thúc.")}
            />
          </Card>
        ) : (
          <div className={ui.tableWrap}>
            <table className={cx(ui.table, "min-w-[760px]")}>
              <thead>
                <tr>
                  <th scope="col" className={cx(ui.th, "w-20")}>{t("ui.matches.code", "Mã")}</th>
                  <th scope="col" className={ui.th}>{t("ui.matches.col_content", "Nội dung")}</th>
                  <th scope="col" className={ui.th}>{t("ui.matches.col_unit_athletes", "Đơn vị · VĐV")}</th>
                  <th scope="col" className={cx(ui.th, "text-right")}>{t("ui.matches.col_score", "Điểm")}</th>
                  <th scope="col" className={cx(ui.th, "text-right")}>{t("ui.matches.col_actions", "Thao tác")}</th>
                </tr>
              </thead>
              <tbody>
                {finishedRows.map((row) => (
                  <tr key={row.match_id ?? row.key} className={ui.tr}>
                    <td className={cx(ui.td, "font-bold tabular-nums")}>{row.match_no}</td>
                    <td className={ui.td}>{row.match_content || row.match_name}</td>
                    <td className={cx(ui.td, "max-w-[300px]")}>{unitAndAthletes(row)}</td>
                    <td className={cx(ui.td, "text-right")}>{showScore(row)}</td>
                    <td className={cx(ui.td, "whitespace-nowrap text-right")}>
                      {/* Chuẩn ERP: thao tác trên dòng dạng liên kết có nhãn + icon */}
                      <KitRowActions actions={[{ key: "report", label: t("competition_data_other.action_report"), icon: DocumentTextIcon, onClick: () => openAction(Constants.ACTION_MATCH_REPORT, row) }]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {renderModal()}
      <ConfirmModal {...modalProps} />
    </div>
  );
}
