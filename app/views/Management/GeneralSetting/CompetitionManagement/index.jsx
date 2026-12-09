import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import axios from "axios";
import { useNavigate, useSearchParams } from "react-router-dom";
import useConfirmModal from "../../../../hooks/useConfirmModal";
import ConfirmModal from "../../../../components/ConfirmModal";
import { Btn, PageHeader } from "../../../../components/ui";
import BracketMergeTab from "./components/BracketMergeTab";
import { generateKnockoutMatches } from "../../../../utils/bracketGenerator";
import { dkMatchesFromRows, teamsFromRows } from "../../../../utils/importSheets";

import DataManagementPanel from "./components/DataManagementPanel";
import RefereeManagementPanel from "./components/RefereeManagementPanel";
import RefereeFormModal from "./components/RefereeFormModal";
import ExcelImportPanel from "./components/ExcelImportPanel";
import OnlineEventsPanel from "./components/OnlineEventsPanel";
import { detectImportCode, getEventDetailPath } from "./components/eventKind";

const EMPTY_REF = {
  full_name: "",
  unit: "",
  country: "",
  r1: false,
  r2: false,
  r3: false,
  r4: false,
  r5: false,
  r6: false,
  r7: false,
  is_ref_machine: false,
  is_ref_court: false,
};

/**
 * Giải & nội dung: danh sách nội dung (mặc định) + 3 khu con mở trong cùng trang
 * (Trọng tài · Tạo sơ đồ tự động · Nhập từ Excel) – không thêm route mới.
 */
export default function CompetitionManagement() {
  const navigate = useNavigate();
  const { t } = useTranslation();

  // Khu đang xem: "list" | "referees" | "bracket" | "import" | "online"
  // ?view=bracket|import|online|referees: mở thẳng màn con (thanh bên "Bốc thăm", nút "Nhập từ Excel" ở Tổng quan)
  const [searchParams, setSearchParams] = useSearchParams();
  const VIEWS = ["referees", "bracket", "import", "online"];
  const viewParam = searchParams.get("view");
  const [view, setViewState] = useState(VIEWS.includes(viewParam) ? viewParam : "list");
  useEffect(() => {
    setViewState(VIEWS.includes(viewParam) ? viewParam : "list");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewParam]);
  const setView = (v) => {
    setViewState(v);
    const next = new URLSearchParams(searchParams);
    if (v === "list") next.delete("view");
    else next.set("view", v);
    setSearchParams(next, { replace: true });
  };

  // State quản lý dữ liệu
  const [savedData, setSavedData] = useState([]);
  const [loadingData, setLoadingData] = useState(false);

  // State for Referee Management
  const [referees, setReferees] = useState([]);
  const [loadingReferees, setLoadingReferees] = useState(false);
  const [refSearch, setRefSearch] = useState("");

  // Referee Modal State
  const [isRefModalOpen, setIsRefModalOpen] = useState(false);
  const [refModalMode, setRefModalMode] = useState("add"); // "add" or "edit"
  const [currentRef, setCurrentRef] = useState(EMPTY_REF);

  // Chỗ gắn nút ở PageHeader cho màn con (createPortal)
  const [headerSlot, setHeaderSlot] = useState(null);

  // Modal hook
  const { modalProps, showConfirm, showError, showSuccess } = useConfirmModal();

  // Lưu dữ liệu Bracket tạo mảng trận đấu tự động từ danh sách HC
  const handleSaveHCToDatabase = async (sheetName, rows, fileName = "") => {
    try {
      const dataRows = rows.slice(1);

      const athletes = dataRows.map((row, index) => ({
        name: row[3] || "",
        weight: row[1] || sheetName.replace("HC", "").trim(),
        unit: row[4] || "",
        country: "Việt Nam",
        seed: row[6] ? parseInt(row[6]) : null,
      }));

      const generatedMatches = generateKnockoutMatches(athletes);
      console.log("Generated Matches", generatedMatches);

      // Format data theo chuẩn để có thể view detail trong trang Match Detail
      const tableData = [
        [
          "STT",
          "Vòng đấu",
          "Hạng Cân",
          "Họ tên đỏ",
          "Đơn vị đỏ",
          "Quốc kỳ",
          "Họ tên xanh",
          "Đơn vị xanh",
          "Quốc kỳ",
        ],
      ];
      generatedMatches.forEach((m) => {
        tableData.push([
          m.matchNo,
          m.roundName,
          m.weight,
          m.red_name,
          m.red_unit,
          "Việt Nam",
          m.blue_name,
          m.blue_unit,
          "Việt Nam",
        ]);
      });

      // Lưu bảng competition_dk trước
      const response = await axios.post(
        "http://localhost:6789/api/competition-dk",
        {
          sheet_name: sheetName,
          file_name: fileName,
          data: tableData, // Chuyển sang format Table giống màn Import để click view Detail không bị lỗi Header mapping
        },
      );

      if (response.data.success) {
        const competitionDkId = response.data.data.id;

        const matchesToCreate = generatedMatches.map((match, index) => ({
          competition_dk_id: competitionDkId,
          row_index: index,
          match_no: match.matchNo.toString(),
          red_name: match.red_name,
          red_team: match.red_unit,
          blue_name: match.blue_name,
          blue_team: match.blue_unit,
          match_status: "WAI",
          config_system: {},
        }));

        if (matchesToCreate.length > 0) {
          await axios.post("http://localhost:6789/api/competition-match/bulk", {
            matches: matchesToCreate,
          });
        }
        return { count: matchesToCreate.length };
      }
    } catch (error) {
      console.error("Error saving HC to database:", error);
      throw error;
    }
  };

  // Lưu dữ liệu vào database (Format DK - Đối kháng)
  const handleSaveToDatabase = async (sheetName, rows, fileName = "") => {
    try {
      // Bước 1: Lưu competition_dk trước
      const response = await axios.post(
        "http://localhost:6789/api/competition-dk",
        {
          sheet_name: sheetName,
          file_name: fileName,
          data: rows,
        },
      );

      if (response.data.success) {
        const competitionDkId = response.data.data.id;

        // Bước 2: Tạo match cho từng row (bỏ header) – logic dùng chung với server (server/shared/import-sheets.js)
        const matchesToCreate = dkMatchesFromRows(rows, competitionDkId);

        // Bước 3: Bulk insert matches
        if (matchesToCreate.length > 0) {
          await axios.post("http://localhost:6789/api/competition-match/bulk", {
            matches: matchesToCreate,
          });
        }
        return { count: matchesToCreate.length };
      }
    } catch (error) {
      console.error("Error saving to database:", error);
      throw error;
    }
  };

  /**
   * Lưu sheet Quyền/Võ nhạc vào database (logic tách đội dùng chung với server – server/shared/import-sheets.js):
   * - DOL (Đơn luyện): [DOL, Mã số, Họ tên, Đơn vị, Nội dung thi] – 1 dòng = 1 VĐV
   * - SOL (Song luyện) / TUV (Tự vệ): 2 dòng liên tục = 1 đội
   * - DAL (Đa luyện): 4 dòng liên tục = 1 đội
   * - VON (Võ nhạc): [VON, Mã, Đơn vị, Họ tên, Nội dung thi, Số lượng] – số dòng theo "Số lượng"
   */
  const makeTeamSheetSaver = (code) => async (sheetName, rows, fileName = "") => {
    try {
      const response = await axios.post(
        "http://localhost:6789/api/competition-dk",
        {
          sheet_name: sheetName,
          file_name: fileName,
          data: rows,
        },
      );

      if (response.data.success) {
        const competitionDkId = response.data.data.id;
        const teamsToCreate = teamsFromRows(code, rows, competitionDkId);
        if (teamsToCreate.length > 0) {
          await axios.post(
            "http://localhost:6789/api/competition-match-team/bulk",
            {
              teams: teamsToCreate,
            },
          );
        }
        return { count: teamsToCreate.length };
      }
    } catch (error) {
      console.error(`Error saving ${code} to database:`, error);
      throw error;
    }
  };
  const handleSaveDOLToDatabase = makeTeamSheetSaver("DOL");
  const handleSaveSOLToDatabase = makeTeamSheetSaver("SOL");
  const handleSaveTUVToDatabase = makeTeamSheetSaver("TUV");
  const handleSaveDALToDatabase = makeTeamSheetSaver("DAL");
  const handleSaveVONToDatabase = makeTeamSheetSaver("VON");

  // Lưu dữ liệu REF (Trọng tài) vào database
  const handleSaveREFToDatabase = async (sheetName, rows, fileName = "") => {
    try {
      const dataRows = rows.slice(1); // Bỏ header
      const refereesToCreate = dataRows.map((row) => {
        return {
          full_name: row[1] || "",
          unit: row[2] || "",
          country: row[3] || "",
          r1: !!row[4],
          r2: !!row[5],
          r3: !!row[6],
          r4: !!row[7],
          r5: !!row[8],
          r6: !!row[9],
          r7: !!row[10],
          is_ref_machine: !!row[11],
          is_ref_court: !!row[12],
        };
      });

      if (refereesToCreate.length > 0) {
        await axios.post("http://localhost:6789/api/referees/bulk", {
          referees: refereesToCreate,
        });
      }
      return { count: refereesToCreate.length };
      // Chúng ta có thể chuyển sang tab trọng tài sau khi import
    } catch (error) {
      console.error("Error saving REF to database:", error);
      throw error;
    }
  };
  /**
   * Ghi 1 sheet vào dữ liệu theo đúng nhánh xử lý cũ (HC theo tên sheet, còn lại theo ô A1).
   * Chỉ được gọi khi người dùng bấm "Nhập N nội dung" ở bước xác nhận.
   */
  const importSheet = async (sheetName, rows, fileName) => {
    const code = detectImportCode(sheetName, rows);
    const handlers = {
      HC: handleSaveHCToDatabase,
      DK: handleSaveToDatabase,
      DOL: handleSaveDOLToDatabase,
      SOL: handleSaveSOLToDatabase,
      TUV: handleSaveTUVToDatabase,
      DAL: handleSaveDALToDatabase,
      VON: handleSaveVONToDatabase,
      REF: handleSaveREFToDatabase,
    };
    const handler = handlers[code];
    if (!handler) {
      throw new Error(
        t("competition_management.unsupported_format_desc", {
          formatType: rows?.[0]?.[0] ?? "",
        }),
      );
    }
    const result = await handler(sheetName, rows, fileName);
    if (!result) throw new Error(t("competition_management.error_save_data"));
    return result;
  };


  // Lấy danh sách dữ liệu đã lưu
  const [loadError, setLoadError] = useState(null);
  const fetchSavedData = async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const response = await axios.get(
        "http://localhost:6789/api/competition-dk",
      );
      if (response.data.success) {
        setSavedData(response.data.data);
      }
    } catch (error) {
      console.error("Error fetching saved data:", error);
      // Figma M2: báo lỗi tải kèm Thử lại (bản cũ: hiện "Chưa có dữ liệu")
      setLoadError(error?.response?.data?.message || error.message || t("common.error", "Lỗi"));
    } finally {
      setLoadingData(false);
    }
  };

  // Xóa dữ liệu
  const handleDelete = async (id) => {
    const confirmDelete = await showConfirm(
      t("competition_management.confirm_delete"),
      {
        title: t("competition_management.confirm_title"),
        confirmText: t("competition_management.confirm_text"),
        cancelText: t("competition_management.cancel_text"),
      },
    );
    if (!confirmDelete) return;

    try {
      const response = await axios.delete(
        `http://localhost:6789/api/competition-dk/${id}`,
      );
      if (response.data.success) {
        await showSuccess(t("competition_management.success_delete_data"));
        fetchSavedData();
      }
    } catch (error) {
      console.error("Error deleting data:", error);
      await showError(
        t("competition_management.error_delete_data") +
        ": " +
        (error.response?.data?.message || error.message),
      );
    }
  };

  // Load dữ liệu khi component mount
  useEffect(() => {
    fetchSavedData();
    fetchReferees();
  }, []);

  // Fetch referees
  const fetchReferees = async (keyword = "") => {
    setLoadingReferees(true);
    try {
      const response = await axios.get(
        `http://localhost:6789/api/referees${keyword ? `?keyword=${keyword}` : ""}`,
      );
      if (response.data.success) {
        setReferees(response.data.data);
      }
    } catch (error) {
      console.error("Error fetching referees:", error);
    } finally {
      setLoadingReferees(false);
    }
  };

  const handleDeleteReferee = async (id) => {
    const confirmDelete = await showConfirm(
      t("competition_management.confirm_delete_referee"),
      {
        title: t("competition_management.confirm_title"),
        confirmText: t("competition_management.confirm_text"),
        cancelText: t("competition_management.cancel_text"),
      },
    );
    if (!confirmDelete) return;

    try {
      const response = await axios.delete(
        `http://localhost:6789/api/referees/${id}`,
      );
      if (response.data.success) {
        showSuccess(t("competition_management.success_delete_referee"));
        fetchReferees(refSearch);
      }
    } catch (error) {
      console.error("Error deleting referee:", error);
      showError(t("competition_management.error_delete_referee"));
    }
  };

  const handleUpdateReferee = async (ref, updatedFields) => {
    try {
      const payload = { ...ref, ...updatedFields };
      delete payload.id;
      delete payload.created_at;
      delete payload.updated_at;

      // Robust bits casting
      const toB = (v) =>
        v === true || v === 1 || v === "true" || v === "1" || v === "X" ? 1 : 0;
      for (let i = 1; i <= 7; i++) payload[`r${i}`] = toB(payload[`r${i}`]);
      payload.is_ref_machine = toB(payload.is_ref_machine);
      payload.is_ref_court = toB(payload.is_ref_court);

      const response = await axios.put(
        `http://localhost:6789/api/referees/${ref.id}`,
        payload,
      );
      if (response.data.success) {
        setReferees((prev) =>
          prev.map((r) => (r.id === ref.id ? { ...r, ...updatedFields } : r)),
        );
        // Figma M3b: phản hồi khi lưu vai trò thành công
        showSuccess(t("ui.competition.role_saved", "Đã lưu vai trò"));
      }
    } catch (error) {
      console.error("Error updating referee:", error);
      showError(t("competition_management.error_update_referee"));
    }
  };

  const handleToggleField = (ref, field) => {
    handleUpdateReferee(ref, { [field]: !ref[field] });
  };

  const handleOpenRefModal = (mode = "add", ref = null) => {
    setRefModalMode(mode);
    if (mode === "edit" && ref) {
      setCurrentRef(ref);
    } else {
      setCurrentRef(EMPTY_REF);
    }
    setIsRefModalOpen(true);
  };

  const handleSaveRefModal = async (e) => {
    e.preventDefault();
    try {
      const payload = { ...currentRef };

      // Robust bits casting
      const toB = (v) =>
        v === true || v === 1 || v === "true" || v === "1" || v === "X" ? 1 : 0;
      for (let i = 1; i <= 7; i++) payload[`r${i}`] = toB(payload[`r${i}`]);
      payload.is_ref_machine = toB(payload.is_ref_machine);
      payload.is_ref_court = toB(payload.is_ref_court);

      if (refModalMode === "add") {
        const response = await axios.post(
          "http://localhost:6789/api/referees",
          payload,
        );
        if (response.data.success) {
          showSuccess(t("competition_management.success_add_referee"));
          fetchReferees(refSearch);
          setIsRefModalOpen(false);
        }
      } else {
        const response = await axios.put(
          `http://localhost:6789/api/referees/${currentRef.id}`,
          payload,
        );
        if (response.data.success) {
          showSuccess(t("competition_management.success_update_referee"));
          fetchReferees(refSearch);
          setIsRefModalOpen(false);
        }
      }
    } catch (error) {
      console.error("Error saving referee:", error);
      showError(t("competition_management.error_save_referee_info"));
    }
  };

  const handleDeleteAllReferees = async () => {
    const confirmDelete = await showConfirm(
      t("competition_management.confirm_delete_all"),
      {
        title: t("competition_management.confirm_delete_all_title"),
        confirmText: t("competition_management.confirm_delete_all_text"),
        cancelText: t("competition_management.cancel_text"),
      },
    );
    if (!confirmDelete) return;

    try {
      const response = await axios.delete(
        `http://localhost:6789/api/referees-all`,
      );
      if (response.data.success) {
        showSuccess(t("competition_management.success_delete_all"));
        fetchReferees();
      }
    } catch (error) {
      console.error("Error deleting all referees:", error);
      showError(t("competition_management.error_delete_all_referees"));
    }
  };

  // Chuyển đến trang chi tiết (DK/HC → đối kháng, còn lại → quyền/võ nhạc)
  const handleViewDetail = (item) => {
    navigate(getEventDetailPath(item));
  };

  // ---------------- Giao diện ----------------
  const pageTitle = t("ui.competition.title", "Giải & nội dung");
  const subViews = {
    referees: {
      label: t("ui.competition.referees", "Trọng tài"),
      subtitle: t("competition_management.referee_list_desc"),
    },
    bracket: {
      label: t("ui.competition.merge_bracket", "Tạo sơ đồ gộp từ Excel"),
      subtitle: t("bracket_merge.step_1_desc"),
    },
    import: {
      label: t("ui.competition.import_excel", "Nhập từ Excel"),
      subtitle: t("ui.competition.import_subtitle", "Kiểm tra dữ liệu trước khi ghi – chỉ ghi khi bạn xác nhận."),
    },
    online: {
      label: t("ui.online.title", "Giải trực tuyến"),
      subtitle: t("ui.online.subtitle", "Nạp danh sách đã đăng ký trên cổng về máy chấm – xem trước thay đổi, không ghi đè trận đã thi."),
    },
  };
  const current = subViews[view];

  return (
    <div>
      {view === "list" ? (
        <PageHeader
          eyebrow={t("ui.nav.group_prepare", "Chuẩn bị giải")}
          title={pageTitle}
          actions={
            <>
              <Btn onClick={() => setView("referees")}>{t("ui.competition.referees", "Trọng tài")}</Btn>
              <Btn onClick={() => setView("online")}>{t("ui.online.title", "Giải trực tuyến")}</Btn>
              <Btn onClick={() => navigate("/management/draw")}>{t("ui.competition.auto_bracket", "Bốc thăm")}</Btn>
              {/* Figma N1: chia trận Đối kháng cho nhiều sân */}
              <Btn onClick={() => navigate("/management/court-split")}>{t("ui.split.title_short", "Chia sân")}</Btn>
              <Btn variant="primary" onClick={() => setView("import")}>
                {t("ui.competition.import_excel", "Nhập từ Excel")}
              </Btn>
            </>
          }
        />
      ) : (
        <PageHeader
          breadcrumb={[{ label: pageTitle, onClick: () => setView("list") }, { label: current.label }]}
          title={view === "referees" ? `${current.label} (${referees.length})` : current.label}
          actions={
            view === "referees" ? (
              <>
                {referees.length > 0 && (
                  <Btn variant="danger-outline" onClick={handleDeleteAllReferees}>
                    {t("competition_management.delete_all")}
                  </Btn>
                )}
                <Btn onClick={() => setView("import")}>{t("ui.competition.import_excel", "Nhập từ Excel")}</Btn>
                <Btn variant="primary" onClick={() => handleOpenRefModal("add")}>
                  {t("competition_management.add_referee")}
                </Btn>
              </>
            ) : view === "import" ? (
              <a
                href="/exports/FILE_DIGISPORTS_TEMPLATE.xlsx"
                download="FILE_DIGISPORTS_TEMPLATE.xlsx"
                className="inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium text-ws-text hover:bg-ws-subtle"
              >
                {t("competition_management.download_template")}
              </a>
            ) : (
              // Màn con tự gắn nút của mình vào đây (Giải trực tuyến: Nhập gói từ file · Tải lại)
              <div ref={setHeaderSlot} className="flex flex-wrap items-center gap-3" />
            )
          }
        />
      )}

      {view === "list" && (
        <DataManagementPanel
          {...{ savedData, loadingData, loadError, fetchSavedData, handleDelete, handleViewDetail }}
          refereeCount={refSearch ? null : referees.length}
          onOpenImport={() => setView("import")}
        />
      )}

      {view === "referees" && (
        <RefereeManagementPanel
          {...{ referees, loadingReferees, refSearch, setRefSearch, fetchReferees, handleOpenRefModal, handleDeleteReferee, handleDeleteAllReferees, handleToggleField }}
          onOpenImport={() => setView("import")}
        />
      )}

      {view === "import" && (
        <ExcelImportPanel
          savedData={savedData}
          importSheet={importSheet}
          onImported={() => {
            fetchSavedData();
            fetchReferees(refSearch);
          }}
          onBackToList={() => setView("list")}
          showError={showError}
          showSuccess={showSuccess}
        />
      )}

      {view === "online" && (
        <OnlineEventsPanel onImported={fetchSavedData} showError={showError} showSuccess={showSuccess} headerSlot={headerSlot} onOpenList={() => setView("list")} />
      )}

      {view === "bracket" && (
        <BracketMergeTab
          onMergeComplete={() => {
            fetchSavedData();
            setView("list");
          }}
        />
      )}

      {/* Confirm Modal */}
      <ConfirmModal {...modalProps} />

      {/* Referee Add/Edit Modal */}
      <RefereeFormModal
        isOpen={isRefModalOpen}
        onClose={() => setIsRefModalOpen(false)}
        mode={refModalMode}
        value={currentRef}
        onChange={setCurrentRef}
        onSubmit={handleSaveRefModal}
      />
    </div>
  );
}
