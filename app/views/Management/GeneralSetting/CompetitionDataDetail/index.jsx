import React, { useState, useEffect } from "react";
import axios from "axios";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ClockIcon,
  DocumentTextIcon,
  ListBulletIcon,
  PencilSquareIcon,
  PlayIcon,
  PrinterIcon,
  Squares2X2Icon,
  TableCellsIcon,
  PencilIcon,
  TrashIcon,
  ArrowDownTrayIcon,
} from "@heroicons/react/24/outline";
import { Constants } from "../../../../common/Constants";
import { useAppDispatch, useAppSelector } from "../../../../config/redux/store";
import { fetchConfigSystem } from "../../../../config/redux/controller/configSystemSlice";
import useConfirmModal from "../../../../hooks/useConfirmModal";
import ConfirmModal from "../../../../components/ConfirmModal";
import { Btn, Card, cx, EmptyState, Kbd, PageHeader, Pagination, RowActions as KitRowActions, Tabs, ui } from "../../../../components/ui";

// Local Sub-components
import MatchCard from "./components/MatchCard";
import DataForm from "./components/DataForm";
import DeleteConfirm from "./components/DeleteConfirm";
import ActionConfirm from "./components/ActionConfirm";
import MatchReportView from "./components/MatchReportView";
import MatchLogsReportView from "./components/MatchLogsReportView";
import HistoryView from "./components/HistoryView";
import RefereeAllocationSection from "./components/RefereeAllocationSection";
import ModalShell from "./components/shared/ModalShell";
import RowActions from "./components/shared/RowActions";
import { MatchFilterBar, StatusPill, useRememberedTab, ViewToggle } from "./components/shared/MatchListParts";
import {
  CourtLabelDialog,
  isTakeable,
  isTransferable,
  peerName,
  SelectionBar,
  TakeOverDialog,
  TransferBadge,
  TransferDialog,
  useCourtSelf,
} from "./components/CourtTransfer";
import { ConflictDialog, ManualWinnerDialog, SyncBanner, useSyncStatus } from "./components/CourtSync";
import { useCourtResultsDialogs } from "../../CourtGroup/CourtResults";

// Helpers
import { formatMatchName } from "../../../../utils/nameFormatter";

const DATA_FORM_ID = "dk-match-data-form";
// Thứ tự hiển thị hành động (giữ như danh sách hành động cũ)
const ACTION_ORDER = [
  Constants.ACTION_MATCH_START,
  Constants.ACTION_MATCH_HISTORY,
  Constants.ACTION_UPDATE,
  Constants.ACTION_DELETE,
  Constants.ACTION_MATCH_REPORT,
  Constants.ACTION_MATCH_LOGS,
];

export default function CompetitionDataDetail() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { id } = useParams();

  const [loading, setLoading] = useState(true);
  const [sheetData, setSheetData] = useState(null);
  const [headers, setHeaders] = useState([]);
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  const [openActions, setOpenActions] = useState(null);
  const [filterStatus, setFilterStatus] = useState("ALL");
  // Chuyển trận giữa các máy (Figma N6 · N9)
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [courtDialog, setCourtDialog] = useState(null); // 'transfer' | 'take' | 'label'
  // Nhóm sân giai đoạn 3: N5 trạng thái đồng bộ · N7 nhập tay · N8 đối chiếu
  const [manualFor, setManualFor] = useState(null);
  const [conflictOpen, setConflictOpen] = useState(null);
  const [conflicts, setConflicts] = useState([]);
  const syncSt = useSyncStatus(() => fetchData(true));
  const usbDialogs = useCourtResultsDialogs({ notify: (type, m) => (type === "error" ? showError(m) : showSuccess(m)), onChanged: () => fetchData(true) });
  useEffect(() => {
    if (!syncSt?.in_group) { setConflicts([]); return; }
    axios.get("http://localhost:6789/api/court/sync/conflicts")
      .then((r) => setConflicts((r.data?.data?.conflicts || []).filter((c) => String(c.competition_dk_id) === String(id))))
      .catch(() => {});
  }, [syncSt?.conflicts, syncSt?.applied_seq, id]);
  const [courtSelf, reloadCourtSelf] = useCourtSelf();
  // N4: lọc theo sân (mặc định sân của máy này khi giải đã chia sân)
  const [courtTab, setCourtTab] = useState(null);
  const [viewMode, setViewMode] = useState("table");
  const [itemsPerPage, setItemsPerPage] = useState(20);
  const [activeTab, setActiveTab] = useRememberedTab("dk", id, "matches");
  const [availableReferees, setAvailableReferees] = useState([]);

  const { modalProps, showAlert, showError, showSuccess } = useConfirmModal();
  const exportToExcelRef = React.useRef(null);
  // Phím tắt trang (Figma M5): Enter = Vào trận tiếp theo, Ctrl/⌘+P = In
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
  const configSystem = useAppSelector((state) => state.configSystem);

  useEffect(() => {
    dispatch(fetchConfigSystem());
    fetchData();
    fetchAvailableReferees();
  }, [id]);

  useEffect(() => {
    setPage(1);
  }, [filterStatus, search]);

  const fetchAvailableReferees = async () => {
    try {
      const response = await axios.get("http://localhost:6789/api/referees");
      if (response.data.success) setAvailableReferees(response.data.data);
    } catch (error) {
      console.error("Error fetching referees:", error);
    }
  };

  const fetchData = async (silent = false) => {
    try {
      if (silent !== true) setLoading(true);
      const response = await axios.get(`http://localhost:6789/api/competition-dk/${id}`);
      if (response?.data?.success && response?.data?.data) {
        const data = response.data.data;
        setSheetData(data);

        if (data.data && data.data.length > 0) {
          data.data[0][0] = t("competition_detail.table.match_no");
          const headersWithWinner = [...data.data[0], t("competition_detail.match_card.winner")];
          setHeaders(headersWithWinner);

          const matchesResponse = await axios.get(`http://localhost:6789/api/competition-match/by-dk/${id}`);
          const matches = matchesResponse.data.success ? matchesResponse.data.data : [];

          const rowsData = data.data.slice(1).map((row, index) => {
            const match = matches.find((m) => m.row_index === index);
            let winnerText = "";
            if (match?.winner) {
              if (match.winner?.toUpperCase() === "RED") winnerText = `${row[3] || ""} - ${row[4] || ""}`;
              else if (match.winner?.toUpperCase() === "BLUE") winnerText = `${row[6] || ""} - ${row[7] || ""}`;
            }

            return {
              data: row,
              match_id: match?.id,
              match_status: match?.match_status || "WAI",
              config_system: match?.config_system || {},
              winner: match?.winner || null,
              winner_text: winnerText,
              transfer_state: match?.transfer_state || null,
              transfer_peer: match?.transfer_peer || null,
              court: match?.court || null,
              result_source: match?.result_source || null,
            };
          });
          setRows(rowsData);
        }
      }
    } catch (error) {
      console.error("Error fetching data:", error);
      showError(t("competition_detail.messages.load_error") + ": " + (error.response?.data?.message || error.message));
    } finally {
      setLoading(false);
    }
  };

  const openAction = (key, row) => setOpenActions({ isOpen: true, key, row });
  const closeModal = () => setOpenActions(null);

  const ACTION_DEFS = {
    [Constants.ACTION_MATCH_START]: { label: t("ui.matches.enter", "Vào trận"), icon: PlayIcon },
    [Constants.ACTION_MATCH_HISTORY]: { label: t("competition_detail.actions.history"), icon: ClockIcon },
    [Constants.ACTION_UPDATE]: { label: t("competition_detail.actions.update"), icon: PencilSquareIcon },
    [Constants.ACTION_DELETE]: { label: t("competition_detail.actions.delete"), icon: TrashIcon, danger: true },
    [Constants.ACTION_MATCH_REPORT]: { label: t("competition_detail.actions.report"), icon: DocumentTextIcon },
    [Constants.ACTION_MATCH_LOGS]: { label: t("competition_detail.actions.logs"), icon: ListBulletIcon },
  };

  const getActionsByStatus = (status) => {
    switch (status) {
      // Figma M5: Nhật ký nằm trong menu ⋯ của trận đã xong
      case "FIN": return [Constants.ACTION_UPDATE, Constants.ACTION_MATCH_HISTORY, Constants.ACTION_MATCH_LOGS, Constants.ACTION_MATCH_REPORT];
      case "IN": return [Constants.ACTION_MATCH_START, Constants.ACTION_MATCH_HISTORY];
      case "WAI": return [Constants.ACTION_MATCH_START, Constants.ACTION_UPDATE, Constants.ACTION_DELETE];
      default: return [Constants.ACTION_UPDATE, Constants.ACTION_DELETE];
    }
  };

  /** Hành động của 1 dòng + hành động chính (Vào trận khi Chờ/Đang đấu, Biên bản khi Kết thúc) */
  const rowActionProps = (row) => {
    // N6: trận đã chuyển sang máy khác – máy này chỉ xem, có thể lấy lại
    if (row.transfer_state === "OUT") {
      return {
        actions: [{ key: "COURT_RECLAIM", label: t("ui.court.reclaim", "Lấy lại về máy này"), icon: PlayIcon, onClick: () => reclaimMatch(row) }],
        primaryKey: null,
        primaryVariant: "secondary",
      };
    }
    // N4: trận của sân khác – chỉ xem (biên bản khi đã xong)
    if (otherCourtOf(row)) {
      const finished = row.match_status === "FIN";
      return {
        actions: finished ? [{ key: Constants.ACTION_MATCH_REPORT, ...ACTION_DEFS[Constants.ACTION_MATCH_REPORT], onClick: () => openAction(Constants.ACTION_MATCH_REPORT, row) }] : [],
        primaryKey: finished ? Constants.ACTION_MATCH_REPORT : null,
        primaryVariant: "secondary",
      };
    }
    const allowed = getActionsByStatus(row.match_status);
    const actions = ACTION_ORDER.filter((k) => allowed.includes(k)).map((key) => ({
      key,
      ...ACTION_DEFS[key],
      onClick: () => openAction(key, row),
    }));
    const primaryKey = allowed.includes(Constants.ACTION_MATCH_START)
      ? Constants.ACTION_MATCH_START
      : allowed.includes(Constants.ACTION_MATCH_REPORT)
        ? Constants.ACTION_MATCH_REPORT
        : null;
    // Figma M5: trận đang đấu = nút Chính "Vào lại"; còn lại nút Phụ
    const resume = primaryKey === Constants.ACTION_MATCH_START && row.match_status === "IN";
    if (resume) {
      const i = actions.findIndex((a) => a.key === primaryKey);
      actions[i] = { ...actions[i], label: t("ui.matches.resume", "Vào lại") };
    }
    return { actions, primaryKey, primaryVariant: resume ? "primary" : "secondary" };
  };

  const tableData = rows.map((row, index) => {
    const rowData = Array.isArray(row) ? row : row.data || row;
    return {
      key: index, id: index, rowIndex: index,
      data: [...rowData, row.winner_text || ""],
      match_status: row.match_status || "WAI",
      match_id: row.match_id || null,
      config_system: row.config_system || {},
      winner: row.winner || null,
      winner_text: row.winner_text || "",
      transfer_state: row.transfer_state || null,
      transfer_peer: row.transfer_peer || null,
      court: row.court || null,
      result_source: row.result_source || null,
    };
  });

  const myCourt = courtSelf?.label || "Sân A";
  const courtNames = [...new Set(tableData.map((r) => r.court).filter(Boolean))].sort((a, b) => (a === myCourt ? -1 : b === myCourt ? 1 : a.localeCompare(b)));
  const hasCourts = courtNames.length > 0;
  const activeCourt = hasCourts ? (courtTab ?? (courtNames.includes(myCourt) ? myCourt : "ALL")) : "ALL";
  /** Trận của sân khác (N4) hoặc đã chuyển đi (N6): máy này chỉ xem */
  const otherCourtOf = (row) => (row.transfer_state === "OUT" ? peerName(row.transfer_peer) : row.court && row.court !== myCourt ? row.court : null);
  /** N7: trận chờ người thắng của trận ở sân khác (ô "win.N") – trả về trận nguồn chưa có kết quả */
  const waitingSourceOf = (row) => {
    if (row.match_status === "FIN") return null;
    for (const v of [row.data[3], row.data[6]]) {
      const m = /^win\.(\d+)$/i.exec(String(v || "").trim());
      if (!m) continue;
      const src = tableData.find((r) => parseInt(r.data[0], 10) === Number(m[1]));
      if (src && src.match_status !== "FIN" && otherCourtOf(src)) return src;
    }
    return null;
  };
  const pendingNos = new Set((syncSt?.pending_refs || []).filter((r) => r.startsWith(`${id}:`)).map((r) => Number(r.split(":")[1])));

  const filteredData = tableData.filter((row) => {
    if (activeCourt !== "ALL" && row.court !== activeCourt) return false;
    if (filterStatus !== "ALL" && row.match_status !== filterStatus) return false;
    if (search) {
      const s = search.toLowerCase();
      return [0, 3, 6, 4, 7].some(i => String(row.data[i] || "").toLowerCase().includes(s));
    }
    return true;
  });

  const sortedData = [...filteredData].sort((a, b) => Number(a.data[0] || 0) - Number(b.data[0] || 0));
  const paginatedData = sortedData.slice((page - 1) * itemsPerPage, page * itemsPerPage);

  const saveDataToServer = async (newData) => {
    await axios.put(`http://localhost:6789/api/competition-dk/${id}`, {
      sheet_name: sheetData.sheet_name,
      file_name: sheetData.file_name,
      data: newData,
    });
  };

  const handleUpdate = async (formData) => {
    try {
      const row = openActions.row;
      const headersWithoutWinner = headers.slice(0, -1);
      const rowData = headersWithoutWinner.map((_, i) => formData[`col_${i}`] || "");
      let winnerText = row.data[row.data.length - 1] || "";
      if (formData.winner === "red") winnerText = formData.col_3 + (formData.col_4 ? ` - ${formData.col_4}` : "");
      else if (formData.winner === "blue") winnerText = formData.col_6 + (formData.col_7 ? ` - ${formData.col_7}` : "");
      else if (formData.winner === "") winnerText = "";
      rowData.push(winnerText);

      await axios.put(`http://localhost:6789/api/competition-dk/${id}/row/${row.rowIndex}`, { data: rowData });
      if (row.match_id) {
        await axios.put(`http://localhost:6789/api/competition-match/${row.match_id}/status`, { status: formData.match_status });
        if (formData.winner !== undefined) {
          await axios.put(`http://localhost:6789/api/competition-match/${row.match_id}/winner`, { winner: formData.winner });
          if (formData.winner) await updateWinnerToNextMatches(row, formData.winner);
        }
      }
      await fetchData();
      setOpenActions(null);
      showSuccess(t("competition_detail.messages.update_success"));
    } catch (e) { showError(t("competition_detail.messages.update_error") + ": " + (e.response?.data?.message || e.message)); }
  };

  const handleDelete = async () => {
    try {
      const newRows = rows.filter((_, i) => i !== openActions.row.rowIndex);
      const updatedRows = newRows.map((r, i) => ({ ...r, data: r.data.map((c, ci) => ci === 0 ? i + 1 : c) }));
      const newData = [headers.slice(0, -1), ...updatedRows.map(r => r.data)];
      await saveDataToServer(newData);
      setRows(updatedRows);
      setOpenActions(null);
      showSuccess(t("competition_detail.messages.delete_success"));
    } catch (e) { showError(t("competition_detail.messages.delete_error") + ": " + (e.response?.data?.message || e.message)); }
  };

  const updateWinnerToNextMatches = async (currentRow, winner) => {
    try {
      const matchNum = parseFloat(currentRow.data[0]);
      let wName = winner.toUpperCase() === "RED" ? currentRow.data[3] : currentRow.data[6];
      let wUnit = winner.toUpperCase() === "RED" ? currentRow.data[4] : currentRow.data[7];
      if (!wName) return 0;
      const pattern = `win.${matchNum}`.toLowerCase();
      const updates = [];
      for (let i = 0; i < rows.length; i++) {
        let updated = [...rows[i].data];
        let needed = false;
        for (let j = 0; j < updated.length; j++) {
          if (String(updated[j] || "").toLowerCase().trim() === pattern) {
            updated[j] = wName;
            if (j + 1 < updated.length) updated[j + 1] = wUnit;
            needed = true;
          }
        }
        if (needed) updates.push(axios.put(`http://localhost:6789/api/competition-dk/${id}/row/${i}`, { data: updated }));
      }
      if (updates.length > 0) await Promise.all(updates);
      return updates.length;
    } catch (e) { console.error(e); throw e; }
  };

  const reclaimMatch = async (row) => {
    try {
      await axios.post("http://localhost:6789/api/court/reset", { items: [{ competition_dk_id: Number(id), match_no: row.data[0] }] });
      showSuccess(t("ui.court.reclaimed", "Đã lấy trận {{no}} về máy này. Báo {{peer}} để máy đó không chấm trận này", { no: row.data[0], peer: peerName(row.transfer_peer) }));
      fetchData();
    } catch (e) { showError(e?.response?.data?.message || e.message); }
  };

  const toggleSelect = (row) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      return next;
    });
  };

  const handleMatchStart = async () => {
    try {
      const row = openActions.row;
      if (!row.transfer_state && otherCourtOf(row)) {
        showError(t("ui.court.other_court", "Trận {{no}} thuộc {{court}}. Chấm ở máy {{court}} hoặc chuyển trận về máy này", { no: row.data[0], court: otherCourtOf(row) }));
        setOpenActions(null);
        return;
      }
      if (row.transfer_state === "OUT") {
        showError(t("ui.court.locked", "Trận {{no}} đã chuyển sang {{peer}}. Chấm ở máy đó hoặc lấy lại về máy này", { no: row.data[0], peer: peerName(row.transfer_peer) }));
        setOpenActions(null);
        return;
      }
      if (!configSystem.data.ap_dung_doikhang) { showError(t("competition_detail.messages.feature_locked")); return; }
      if (!row.match_id) {
        const res = await axios.post("http://localhost:6789/api/competition-match", {
          competition_dk_id: id, match_no: row.data[0], row_index: row.rowIndex,
          red_name: row.data[3], blue_name: row.data[6], config_system: configSystem.data,
          referrers: sheetData.referrers || []
        });
        row.match_id = res.data.data.id;
      }
      await axios.put(`http://localhost:6789/api/competition-match/${row.match_id}/status`, { status: "IN" });
      setOpenActions(null);
      const matchData = {
        match_id: row.match_id, match_no: row.data[0], match_weight: row.data[1], match_type: row.data[2],
        match_level: row.data[9], red: { name: row.data[3], unit: row.data[4], country: row.data[5] },
        blue: { name: row.data[6], unit: row.data[7], country: row.data[8] }, match_status: "IN",
        ten_giai_dau: configSystem.data.ten_giai_dau, ten_mon_thi: configSystem.data.bo_mon,
        config_system: configSystem.data, competition_dk_id: id, referrers: sheetData?.referrers || []
      };
      navigate("/bang-diem/doi-khang", { state: { matchData, returnUrl: `/management/competition-data/${id}` } });
    } catch (e) { showError(t("competition_detail.messages.start_match_error") + ": " + (e.response?.data?.message || e.message)); }
  };

  const handleSaveReferrers = async (refs) => {
    try {
      await axios.put(`http://localhost:6789/api/competition-dk/${id}`, { ...sheetData, referrers: refs });
      setSheetData({ ...sheetData, referrers: refs });
      showSuccess(t("competition_detail.messages.save_referees_success"));
    } catch (e) { showError(t("competition_detail.messages.save_referees_error", { error: e.message })); }
  };

  /* ---------------------------------------------------------------- */
  /* Modal                                                              */
  /* ---------------------------------------------------------------- */
  const renderModal = () => {
    if (!openActions?.isOpen) return null;
    const { key, row } = openActions;
    const matchLabel = `${t("ui.matches.match", "Trận")} ${row.data[0]}`;
    const cancelBtn = (
      <Btn onClick={closeModal}>{t("competition_detail.buttons.cancel")}</Btn>
    );
    const closeBtn = <Btn onClick={closeModal}>{t("ui.matches.close", "Đóng")}</Btn>;

    switch (key) {
      case Constants.ACTION_MATCH_START:
        return (
          <ModalShell
            size="sm"
            title={t("ui.matches.enter", "Vào trận")}
            onClose={closeModal}
            footer={<>{cancelBtn}<Btn variant="primary" icon={PlayIcon} onClick={handleMatchStart}>{t("ui.matches.enter", "Vào trận")}</Btn></>}
          >
            <ActionConfirm message={t("competition_detail.messages.start_match_confirm", { match: row.data[0] })} />
          </ModalShell>
        );
      case Constants.ACTION_UPDATE:
        return (
          <ModalShell
            size="md"
            // Chuẩn ERP: tiêu đề gọi tên đối tượng, nút chính gọi tên hành động
            title={t("ui.matches.edit_match_title", "Sửa trận đấu – {{match}}", { match: matchLabel })}
            onClose={closeModal}
            closeOnBackdrop={false}
            footer={<>{cancelBtn}<Btn variant="primary" type="submit" form={DATA_FORM_ID}>{t("ui.common.save_changes", "Lưu thay đổi")}</Btn></>}
          >
            <DataForm formId={DATA_FORM_ID} headers={headers} data={row.data} row={row} onSubmit={handleUpdate} showAlert={showAlert} />
          </ModalShell>
        );
      case Constants.ACTION_DELETE:
        return (
          <ModalShell
            size="sm"
            title={`${t("competition_detail.confirm.delete_title")} · ${matchLabel}`}
            onClose={closeModal}
            footer={<>{cancelBtn}<Btn variant="danger" icon={TrashIcon} onClick={handleDelete}>{t("competition_detail.actions.delete")}</Btn></>}
          >
            <DeleteConfirm />
          </ModalShell>
        );
      case Constants.ACTION_MATCH_HISTORY:
        return (
          <ModalShell
            size="full"
            title={`${t("competition_detail.actions.history")} · ${matchLabel}`}
            onClose={closeModal}
            footer={<>
              <Btn icon={ArrowDownTrayIcon} onClick={() => exportToExcelRef.current?.()}>{t("ui.matches.export_excel", "Xuất Excel")}</Btn>
              {closeBtn}
            </>}
          >
            <HistoryView row={row} exportToExcelRef={exportToExcelRef} showError={showError} />
          </ModalShell>
        );
      case Constants.ACTION_MATCH_REPORT:
        return (
          <ModalShell
            size="xl"
            title={`${t("competition_detail.modals.result_report")} · ${matchLabel}`}
            onClose={closeModal}
            bodyClassName="bg-slate-100 dark:bg-slate-900"
            footer={<>{closeBtn}<Btn variant="primary" icon={PrinterIcon} onClick={() => window.print()}>{t("competition_detail.modals.print_report")}</Btn></>}
          >
            <MatchReportView row={row} onClose={closeModal} />
          </ModalShell>
        );
      case Constants.ACTION_MATCH_LOGS:
        return (
          <ModalShell
            size="xl"
            title={`${t("competition_detail.modals.match_log")} · ${matchLabel}`}
            onClose={closeModal}
            bodyClassName="bg-slate-100 dark:bg-slate-900"
            footer={<>{closeBtn}<Btn variant="primary" icon={PrinterIcon} onClick={() => window.print()}>{t("competition_detail.modals.print_log")}</Btn></>}
          >
            <MatchLogsReportView row={row} onClose={closeModal} />
          </ModalShell>
        );
      default:
        return null;
    }
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                             */
  /* ---------------------------------------------------------------- */
  const breadcrumb = [
    { label: t("ui.nav.competition", "Giải & nội dung"), to: "/management/general-setting/competition-management" },
    { label: t("ui.matches.type_dk", "Đối kháng") },
    ...(sheetData?.sheet_name ? [{ label: sheetData.sheet_name }] : []),
  ];

  if (loading) {
    return (
      <>
        <PageHeader breadcrumb={breadcrumb} title={t("competition_detail.messages.loading_data")} />
        <Card className={cx("text-center text-sm", ui.muted)}>{t("competition_detail.messages.loading_data")}</Card>
        <ConfirmModal {...modalProps} />
      </>
    );
  }
  if (!sheetData) {
    return (
      <>
        <PageHeader breadcrumb={breadcrumb} />
        <Card padded={false}><EmptyState icon={TableCellsIcon} title={t("competition_detail.messages.no_data_found")} /></Card>
        <ConfirmModal {...modalProps} />
      </>
    );
  }

  const finishedRows = tableData.filter((r) => r.match_status === "FIN");
  const liveRows = tableData.filter((r) => r.match_status === "IN");
  /** Trận tiếp theo của máy này: trận đang đấu dở, nếu không thì trận chờ có số nhỏ nhất */
  const playable = (r) => !r.transfer_state && !otherCourtOf(r);
  const byNo = (a, b) => Number(a.data[0] || 0) - Number(b.data[0] || 0);
  const nextRow = liveRows.filter(playable).sort(byNo)[0] || tableData.filter((r) => r.match_status === "WAI" && playable(r)).sort(byNo)[0] || null;
  const goNext = () => nextRow && openAction(Constants.ACTION_MATCH_START, nextRow);
  // Nội dung tạo từ màn Bốc thăm (Figma D3) → mở đúng sơ đồ; còn lại → màn tạo sơ đồ gộp từ Excel như cũ
  const openBracket = async () => {
    try {
      const r = await fetch(`http://localhost:6789/api/draw/by-dk/${id}`).then((x) => x.json());
      if (r?.data?.id) return navigate(`/management/draw/${r.data.id}`);
    } catch (e) {
      /* bỏ qua – dùng màn cũ */
    }
    navigate("/management/general-setting/competition-management?view=bracket");
  };
  hotkeyRef.current = { enter: activeTab === "matches" && nextRow ? goNext : null, print: () => window.print() };
  const drawnAt = (() => {
    const v = sheetData.created_at;
    if (!v) return null;
    const d = new Date(String(v).includes("T") || String(v).endsWith("Z") ? v : String(v).replace(" ", "T") + "Z");
    if (Number.isNaN(d.getTime())) return null;
    const p2 = (n) => String(n).padStart(2, "0");
    return `${p2(d.getHours())}:${p2(d.getMinutes())} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}`;
  })();

  const renderWinner = (row) => {
    const w = (row.winner || "").toUpperCase();
    if (w === "RED") return <span className={cx("font-medium", ui.text)}>{t("ui.matches.red_wins", "Đỏ thắng")}</span>;
    if (w === "BLUE") return <span className={cx("font-medium", ui.text)}>{t("ui.matches.blue_wins", "Xanh thắng")}</span>;
    return <span className={ui.muted}>—</span>;
  };

  /** N5 "chờ gửi" · N7 "Chờ kết quả Sân B" + Nhập tay · nhãn kết quả nhập tay · N8 cần đối chiếu */
  const renderSyncMarks = (row) => {
    const no = parseInt(row.data[0], 10);
    const src = waitingSourceOf(row);
    const conflict = conflicts.find((c) => Number(c.match_no) === no);
    return (
      <>
        {pendingNos.has(no) ? <div className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">{t("ui.sync.pending_mark", "Chờ gửi")}</div> : null}
        {row.result_source === "MANUAL" ? <div className="mt-1 text-xs font-medium text-violet-700 dark:text-violet-400">{t("ui.sync.manual_mark", "Nhập tay")}</div> : null}
        {conflict ? (
          <button type="button" className="mt-1 block text-xs font-semibold text-red-700 underline dark:text-red-400" onClick={() => setConflictOpen(conflict)}>
            {t("ui.sync.conflict_mark", "Hai kết quả khác nhau")}
          </button>
        ) : null}
        {src ? (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-amber-700 dark:text-amber-400">{t("ui.sync.waiting_for", "Chờ kết quả {{court}}", { court: otherCourtOf(src) })}</span>
            <Btn size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setManualFor(src)}>{t("ui.sync.manual_btn", "Nhập tay")}</Btn>
          </div>
        ) : null}
      </>
    );
  };

  /** Figma M5: vạch màu giáp 4×28 + tên + đơn vị */
  const renderSide = (name, unit, side) => (
    <div className="flex min-w-0 items-center gap-3">
      <span aria-hidden="true" className={cx("h-7 w-1 shrink-0 rounded-full", side === "red" ? "bg-side-red" : "bg-side-blue")} />
      {/* Chuẩn ERP: tên VĐV luôn hiện đủ; chỉ dòng đơn vị (có thể rất dài) giới hạn bề rộng, rê chuột xem đủ */}
      <div className="min-w-0">
        <div className={cx("whitespace-nowrap font-medium", ui.text)}>{formatMatchName(name, t) || "—"}</div>
        <div className={cx("max-w-[180px] truncate text-xs 2xl:max-w-[260px]", ui.muted)} title={unit || undefined}>{unit || "—"}</div>
      </div>
    </div>
  );

  return (
    <div>
      <PageHeader
        breadcrumb={breadcrumb}
        title={sheetData.sheet_name}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-x-1.5" data-testid="dk-summary">
            <span>
              {[
                t("ui.matches.count_dk", "{{count}} trận", { count: tableData.length }),
                t("ui.matches.count_done", "{{count}} đã xong", { count: finishedRows.length }),
                t("ui.matches.count_live", "{{count}} đang đấu", { count: liveRows.length }),
              ].join(" · ")}
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setCourtDialog("label")}
              title={t("ui.court.label_title", "Tên sân của máy này")}
              className="inline-flex items-center gap-1 rounded hover:text-ws-text focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary"
            >
              {t("ui.court.this_machine", "Máy này: {{label}}", { label: myCourt })}
              <PencilIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => navigate("/management/court-split")}
              className="rounded hover:text-ws-text focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary"
            >
              {t("ui.split.title_short", "Chia sân")}
            </button>
            {drawnAt ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{t("ui.matches.drawn_at", "bốc thăm {{time}}", { time: drawnAt })}</span>
              </>
            ) : null}
          </span>
        }
        actions={
          <>
            <Btn onClick={openBracket}>
              {t("ui.matches.view_bracket", "Xem sơ đồ")}
            </Btn>
            <Btn onClick={() => window.print()}>
              {t("ui.matches.print", "In")} <Kbd>Ctrl P</Kbd>
            </Btn>
            <Btn variant="primary" onClick={goNext} disabled={!nextRow}>
              {t("ui.matches.next_match", "Vào trận tiếp theo")}
              <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
            </Btn>
          </>
        }
        tabs={
          <Tabs
            value={activeTab}
            onChange={setActiveTab}
            items={[
              { key: "matches", label: t("ui.matches.tab_list_dk", "Danh sách trận") },
              { key: "referrers", label: t("ui.matches.tab_alloc", "Phân bổ giám định") },
              { key: "results", label: t("ui.matches.tab_results", "Kết quả & biên bản"), count: finishedRows.length },
            ]}
          />
        }
      />

      {activeTab === "matches" && (
        <>
          <SyncBanner st={syncSt} conflictsHere={conflicts} onOpenConflict={setConflictOpen} onExport={() => usbDialogs.open("export")} />
          {usbDialogs.node}
          {hasCourts ? (
            <div className="mb-3 flex flex-wrap items-center gap-1" role="tablist" aria-label={t("ui.court.filter", "Lọc theo sân")}>
              {[...courtNames, "ALL"].map((c) => {
                const n = c === "ALL" ? tableData.length : tableData.filter((r) => r.court === c).length;
                const on = activeCourt === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => { setCourtTab(c); setPage(1); }}
                    className={cx("rounded-lg px-3 py-1.5 text-sm font-medium", on ? "bg-white shadow-sm dark:bg-slate-700 " + ui.text : ui.muted)}
                  >
                    {c === "ALL" ? t("ui.court.all", "Tất cả") : c === myCourt ? t("ui.court.mine", "{{court}} · máy này", { court: c }) : c}
                    <span className="ml-1.5 tabular-nums opacity-70">{n}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
          <MatchFilterBar
            rows={tableData}
            status={filterStatus}
            onStatus={setFilterStatus}
            search={search}
            onSearch={setSearch}
            searchPlaceholder={t("ui.matches.search_dk_ph", "Tìm trận, VĐV, đơn vị")}
            extra={
              <ViewToggle
                label={t("ui.matches.view_mode", "Chế độ xem")}
                value={viewMode}
                onChange={setViewMode}
                items={[
                  { key: "table", label: t("ui.matches.view_table", "Bảng"), icon: TableCellsIcon },
                  { key: "grid", label: t("ui.matches.view_grid", "Lưới"), icon: Squares2X2Icon },
                ]}
              />
            }
          />

          {sortedData.length === 0 ? (
            <Card padded={false}>
              <EmptyState icon={TableCellsIcon} title={t("ui.matches.empty_title", "Không có trận phù hợp")} description={t("ui.matches.empty_desc", "Thử đổi bộ lọc trạng thái hoặc từ khoá tìm kiếm.")} />
            </Card>
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {paginatedData.map((row) => (
                <MatchCard key={row.key} row={row} {...rowActionProps(row)} onDoubleClick={(r) => openAction(Constants.ACTION_UPDATE, r)} />
              ))}
            </div>
          ) : (
            <div className={ui.tableWrap}>
              <table className={cx(ui.table, "min-w-[860px]")}>
                <thead>
                  <tr>
                    <th scope="col" className={cx(ui.th, "w-24")}>
                      <span className="inline-flex items-center gap-3">
                        <input
                          type="checkbox"
                          aria-label={t("ui.court.select_all", "Chọn tất cả trận chưa đấu trên trang")}
                          checked={paginatedData.some(isTakeable) && paginatedData.filter(isTakeable).every((r) => selectedKeys.has(r.key))}
                          onChange={(e) => {
                            const pageRows = paginatedData.filter(isTakeable);
                            setSelectedKeys((prev) => {
                              const next = new Set(prev);
                              pageRows.forEach((r) => (e.target.checked ? next.add(r.key) : next.delete(r.key)));
                              return next;
                            });
                          }}
                        />
                        {t("ui.matches.col_match", "Trận")}
                      </span>
                    </th>
                    <th scope="col" className={cx(ui.th, "w-40")}>{t("ui.matches.col_round", "Vòng")}</th>
                    <th scope="col" className={ui.th}>{t("ui.matches.col_red", "Giáp đỏ")}</th>
                    <th scope="col" className={ui.th}>{t("ui.matches.col_blue", "Giáp xanh")}</th>
                    {hasCourts ? <th scope="col" className={ui.th}>{t("ui.court.col", "Sân")}</th> : null}
                    <th scope="col" className={cx(ui.th, "w-48")}>{t("ui.matches.col_status", "Trạng thái")}</th>
                    <th scope="col" className={cx(ui.th, "w-36")}>{t("ui.matches.col_result", "Kết quả")}</th>
                    <th scope="col" className={cx(ui.th, "w-[1%] text-right")}>
                      {t("ui.matches.col_actions", "Thao tác")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedData.map((row) => {
                    const live = row.match_status === "IN";
                    return (
                    <tr
                      key={row.key}
                      className={cx(ui.tr, "cursor-default", live ? "bg-ws-subtle" : "hover:bg-ws-subtle")}
                      onDoubleClick={() => openAction(Constants.ACTION_UPDATE, row)}
                    >
                      <td className={cx(ui.td, live && "shadow-[inset_4px_0_0_var(--ws-primary)]")}>
                        <div className="flex items-center gap-3">
                          {/* Chọn trận để chuyển sang máy khác / nhận về (N6 · N9) */}
                          <input
                            type="checkbox"
                            aria-label={t("ui.court.select_match", "Chọn trận {{no}}", { no: row.data[0] })}
                            disabled={!isTakeable(row)}
                            checked={selectedKeys.has(row.key)}
                            onChange={() => toggleSelect(row)}
                            onDoubleClick={(e) => e.stopPropagation()}
                          />
                          <span className={cx("tabular-nums", ui.text)} data-testid="match-no">{row.data[0]}</span>
                        </div>
                      </td>
                      {/* Chuẩn ERP: hiện đủ chữ khi còn chỗ; chỉ cắt "…" khi quá 320px (rê chuột xem đủ) */}
                      <td className={cx(ui.td, "max-w-[140px] truncate whitespace-nowrap 2xl:max-w-[320px]", ui.muted)} title={[row.data[1], row.data[2]].filter(Boolean).join(" · ")}>
                        {[row.data[1], row.data[2]].filter(Boolean).join(" · ") || "—"}
                      </td>
                      <td className={ui.td}>{renderSide(row.data[3], row.data[4], "red")}</td>
                      <td className={ui.td}>{renderSide(row.data[6], row.data[7], "blue")}</td>
                      {hasCourts ? <td className={cx(ui.td, "whitespace-nowrap", ui.text)}>{row.court || "—"}</td> : null}
                      <td className={ui.td}>
                        <StatusPill status={row.match_status} />
                        <div><TransferBadge row={row} /></div>
                        {!row.transfer_state && otherCourtOf(row) && row.match_status !== "FIN" ? (
                          <div className={cx("mt-1 text-xs", ui.muted)}>{t("ui.court.scored_at", "Chấm ở {{court}}", { court: otherCourtOf(row) })}</div>
                        ) : null}
                        {renderSyncMarks(row)}
                      </td>
                      <td className={ui.td}>{renderWinner(row)}</td>
                      <td className={cx(ui.td, "whitespace-nowrap")}><RowActions {...rowActionProps(row)} /></td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {manualFor ? (
            <ManualWinnerDialog
              source={manualFor}
              court={otherCourtOf(manualFor)}
              dkId={id}
              onClose={() => setManualFor(null)}
              onDone={async (winner) => {
                const src = manualFor;
                setManualFor(null);
                try { await updateWinnerToNextMatches(src, winner); } catch (e) { /* đã ghi kết quả nhập tay; ghép trận sau lỗi thì báo */ showError(e?.message); }
                showSuccess(t("ui.sync.manual_ok", "Đã ghi người thắng trận {{no}} (nhập tay). Khi kết quả từ {{court}} về, máy tự so.", { no: src.data[0], court: otherCourtOf(src) }));
                fetchData(true);
              }}
            />
          ) : null}
          {conflictOpen ? (
            <ConflictDialog
              conflict={conflictOpen}
              selfLabel={myCourt}
              onClose={() => setConflictOpen(null)}
              onResolved={() => {
                setConflictOpen(null);
                setConflicts((list) => list.filter((c) => c.id !== conflictOpen.id));
                showSuccess(t("ui.sync.resolved_ok", "Đã chọn kết quả trận {{no}} và gửi cho các máy trong nhóm", { no: conflictOpen.match_no }));
                fetchData(true);
              }}
            />
          ) : null}
          <SelectionBar
            count={selectedKeys.size}
            canTransfer={tableData.filter((r) => selectedKeys.has(r.key)).every((r) => isTransferable(r) && !otherCourtOf(r))}
            onTransfer={() => setCourtDialog("transfer")}
            onTake={() => setCourtDialog("take")}
            onClear={() => setSelectedKeys(new Set())}
          />
          {courtDialog === "transfer" ? (
            <TransferDialog
              rows={tableData.filter((r) => selectedKeys.has(r.key))}
              allRows={tableData}
              dkId={id}
              self={courtSelf}
              onClose={() => setCourtDialog(null)}
              onDone={(res) => {
                setCourtDialog(null);
                setSelectedKeys(new Set());
                showSuccess(t("ui.court.moved_ok", "Đã chuyển {{count}} trận sang {{peer}}", { count: res?.moved || 0, peer: res?.peer_label || "máy nhận" }));
                fetchData();
              }}
            />
          ) : null}
          {courtDialog === "take" ? (
            <TakeOverDialog
              rows={tableData.filter((r) => selectedKeys.has(r.key))}
              dkId={id}
              onClose={() => setCourtDialog(null)}
              onDone={(res) => {
                setCourtDialog(null);
                setSelectedKeys(new Set());
                showSuccess(t("ui.court.taken_ok", "Đã nhận {{count}} trận về máy này", { count: res?.taken || 0 }));
                fetchData();
              }}
            />
          ) : null}
          {sortedData.length > 0 && (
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
          )}
        </>
      )}

      {courtDialog === "label" ? (
        <CourtLabelDialog self={courtSelf} onClose={() => setCourtDialog(null)} onDone={() => { setCourtDialog(null); reloadCourtSelf(); }} />
      ) : null}

      {activeTab === "referrers" && (
        <RefereeAllocationSection itemCount={rows.length} availableReferees={availableReferees} initialReferrers={sheetData?.referrers || []} onSave={handleSaveReferrers} configSystem={configSystem} />
      )}

      {activeTab === "results" && (
        finishedRows.length === 0 ? (
          <Card padded={false}>
            <EmptyState icon={DocumentTextIcon} title={t("ui.matches.results_empty", "Chưa có trận nào kết thúc")} description={t("ui.matches.results_empty_desc", "Biên bản và nhật ký sẽ có ở đây khi trận đấu kết thúc.")} />
          </Card>
        ) : (
          <div className={ui.tableWrap}>
            <table className={cx(ui.table, "min-w-[760px]")}>
              <thead>
                <tr>
                  <th scope="col" className={cx(ui.th, "w-24")}>{t("ui.matches.col_match", "Trận")}</th>
                  <th scope="col" className={ui.th}>{t("ui.matches.col_content", "Nội dung")}</th>
                  <th scope="col" className={ui.th}>{t("ui.matches.col_versus", "Đối đầu")}</th>
                  <th scope="col" className={ui.th}>{t("ui.matches.col_result", "Kết quả")}</th>
                  <th scope="col" className={cx(ui.th, "text-right")}>{t("ui.matches.col_actions", "Thao tác")}</th>
                </tr>
              </thead>
              <tbody>
                {finishedRows.map((row) => (
                  <tr key={row.key} className={ui.tr}>
                    <td className={cx(ui.td, "font-bold tabular-nums")}>{row.data[0]}</td>
                    <td className={ui.td}>{row.data[2] || "—"}</td>
                    <td className={ui.td}>
                      <span className="font-semibold text-red-700 dark:text-red-400">{formatMatchName(row.data[3], t) || "—"}</span>
                      <span className={cx("mx-2", ui.muted)}>–</span>
                      <span className="font-semibold text-blue-700 dark:text-blue-400">{formatMatchName(row.data[6], t) || "—"}</span>
                    </td>
                    <td className={ui.td}>{renderWinner(row)}</td>
                    <td className={cx(ui.td, "whitespace-nowrap text-right")}>
                      {/* Chuẩn ERP: thao tác trên dòng dạng liên kết có nhãn + icon */}
                      <KitRowActions
                        actions={[
                          { key: "logs", label: t("competition_detail.actions.logs"), icon: ListBulletIcon, onClick: () => openAction(Constants.ACTION_MATCH_LOGS, row) },
                          { key: "report", label: t("competition_detail.actions.report"), icon: DocumentTextIcon, onClick: () => openAction(Constants.ACTION_MATCH_REPORT, row) },
                        ]}
                      />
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
