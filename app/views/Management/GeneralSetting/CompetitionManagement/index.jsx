import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { ArrowUpTrayIcon, RectangleGroupIcon, UserGroupIcon } from "@heroicons/react/24/outline";
import useConfirmModal from "../../../../hooks/useConfirmModal";
import ConfirmModal from "../../../../components/ConfirmModal";
import { Btn, PageHeader } from "../../../../components/ui";
import BracketMergeTab from "./components/BracketMergeTab";
import { generateKnockoutMatches } from "../../../../utils/bracketGenerator";

import DataManagementPanel from "./components/DataManagementPanel";
import RefereeManagementPanel from "./components/RefereeManagementPanel";
import RefereeFormModal from "./components/RefereeFormModal";
import ExcelImportPanel from "./components/ExcelImportPanel";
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

  // Khu đang xem: "list" | "referees" | "bracket" | "import"
  const [view, setView] = useState("list");

  // State quản lý dữ liệu
  const [savedData, setSavedData] = useState([]);
  const [loadingData, setLoadingData] = useState(false);
  const [viewMode, setViewMode] = useState("list"); // "grid" hoặc "list"
  const [dataTypeFilter, setDataTypeFilter] = useState("all"); // "all", "excel", "auto"

  // State for Referee Management
  const [referees, setReferees] = useState([]);
  const [loadingReferees, setLoadingReferees] = useState(false);
  const [refSearch, setRefSearch] = useState("");

  // Referee Modal State
  const [isRefModalOpen, setIsRefModalOpen] = useState(false);
  const [refModalMode, setRefModalMode] = useState("add"); // "add" or "edit"
  const [currentRef, setCurrentRef] = useState(EMPTY_REF);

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

        // Bước 2: Tạo match_id cho từng row (bỏ qua header - row đầu tiên)
        const dataRows = rows.slice(1); // Bỏ header
        console.log("dataRows: ", dataRows);

        // Tạo danh sách matches để insert
        const matchesToCreate = dataRows.map((row, index) => ({
          competition_dk_id: competitionDkId,
          row_index: index,
          match_no: row[0] || `Match ${index + 1}`, // Cột đầu tiên là số trận
          red_name: row[3] || "", // Tên Giáp Đỏ
          red_team: row[4] || "",
          blue_name: row[6] || "", // Tên Giáp Xanh
          blue_team: row[7] || "",
          match_status: "WAI", // Mặc định là chờ
          config_system: {}, // Config mặc định
        }));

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

  // Lưu dữ liệu DOL (Đối luyện) vào database
  // Format Excel: [DOL, Mã số, Họ tên, Đơn vị, Nội dung thi]
  // 1 row = 1 VĐV = 1 match
  const handleSaveDOLToDatabase = async (sheetName, rows, fileName = "") => {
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
        const dataRows = rows.slice(1); // Bỏ header
        console.log("📋 Parsing SOL/TUV/DAL/DOL data...");

        // Format Excel: [DOL, Mã số, Họ tên, Đơn vị, Nội dung thi]
        // Mapping: row[0]=DOL, row[1]=Mã số, row[2]=Họ tên, row[3]=Đơn vị, row[4]=Nội dung thi
        const teamsToCreate = dataRows.map((row, index) => ({
          competition_dk_id: competitionDkId,
          row_index: index,
          match_no: row[0] || `${index + 1}`,
          match_name: row[4] || "",
          team_name: row[3] || "",
          match_type: row[1] || "DOL",
          match_status: "WAI",
          config_system: {},
          athletes: [{ name: row[2] || "", unit: row[3] || "" }],
        }));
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
      console.error("Error saving DOL to database:", error);
      throw error;
    }
  };

  // Lưu dữ liệu SOL (Song luyện) vào database
  // Format Excel: [SOL, Mã số, Họ tên, Đơn vị, Nội dung thi]
  // 2 rows liên tục = 1 team
  const handleSaveSOLToDatabase = async (sheetName, rows, fileName = "") => {
    console.log("rows: ", rows);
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
        const dataRows = rows.slice(1); // Bỏ header

        const teamsToCreate = [];
        console.log("📋 Parsing SOL/TUV/DAL/DOL data...");

        // Group 2 rows liên tục
        for (let i = 0; i < dataRows.length; i += 2) {
          const row1 = dataRows[i];
          const row2 = dataRows[i + 1];

          if (!row1) continue;

          const athletes = [{ name: row1[2] || "", unit: row1[3] || "" }];

          if (row2) {
            athletes.push({ name: row2[2] || "", unit: row2[3] || "" });
          }
          teamsToCreate.push({
            competition_dk_id: competitionDkId,
            row_index: i,
            match_no: row1[0] || `${teamsToCreate.length + 1}`,
            match_name: row1[4] ?? "",
            team_name: row1[3] || "",
            match_type: row1[1] || "SOL",
            match_status: "WAI",
            config_system: {},
            athletes: athletes,
          });
        }

        console.log(" Total teams:", teamsToCreate.length);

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
      console.error("Error saving to database:", error);
      throw error;
    }
  };

  // Lưu dữ liệu TUV (Tự vệ) vào database
  // Format Excel: [TUV, Mã số, Họ tên, Đơn vị, Nội dung thi]
  // 2 rows liên tục = 1 team (giống SOL)
  const handleSaveTUVToDatabase = async (sheetName, rows, fileName = "") => {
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
        const dataRows = rows.slice(1); // Bỏ header

        const teamsToCreate = [];
        // Group 2 rows liên tục
        for (let i = 0; i < dataRows.length; i += 2) {
          const row1 = dataRows[i];
          const row2 = dataRows[i + 1];

          if (!row1) continue;

          const athletes = [{ name: row1[2] || "", unit: row1[3] || "" }];

          if (row2) {
            athletes.push({ name: row2[2] || "", unit: row2[3] || "" });
          }
          teamsToCreate.push({
            competition_dk_id: competitionDkId,
            row_index: i,
            match_no: row1[0] || `${teamsToCreate.length + 1}`,
            match_name: row1[4] ?? "",
            team_name: row1[3] || "",
            match_type: row1[1] || "TUV",
            match_status: "WAI",
            config_system: {},
            athletes: athletes,
          });
        }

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
      console.error("Error saving TUV to database:", error);
      throw error;
    }
  };

  // Lưu dữ liệu DAL (Đa luyện) vào database
  // Format Excel: [DAL, Mã số, Họ tên, Đơn vị, Nội dung thi]
  // 4 rows liên tục = 1 team
  const handleSaveDALToDatabase = async (sheetName, rows, fileName = "") => {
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
        const dataRows = rows.slice(1); // Bỏ header

        const teamsToCreate = [];

        // Group 4 rows liên tục
        for (let i = 0; i < dataRows.length; i += 4) {
          const row1 = dataRows[i];
          const row2 = dataRows[i + 1];
          const row3 = dataRows[i + 2];
          const row4 = dataRows[i + 3];

          if (!row1) continue;

          const athletes = [{ name: row1[2] || "", unit: row1[3] || "" }];

          if (row2) athletes.push({ name: row2[2] || "", unit: row2[3] || "" });
          if (row3) athletes.push({ name: row3[2] || "", unit: row3[3] || "" });
          if (row4) athletes.push({ name: row4[2] || "", unit: row4[3] || "" });

          const athleteNames = athletes
            .map((a) => a.name)
            .filter((n) => n)
            .join(", ");

          teamsToCreate.push({
            competition_dk_id: competitionDkId,
            row_index: i,
            match_no: row1[0] || `${teamsToCreate.length + 1}`,
            match_name: row1[4] ?? "",
            team_name: row1[3] || "",
            match_type: row1[1] || "DAL",
            match_status: "WAI",
            config_system: {},
            athletes: athletes,
          });
        }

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
      console.error("Error saving DAL to database:", error);
      throw error;
    }
  };

  // Lưu dữ liệu VON(Võ Nhạc) vào database
  // Format Excel: [VON, Mã, Đơn vị,	Nội dung thi, Số Lượng]
  const handleSaveVONToDatabase = async (sheetName, rows, fileName = "") => {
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
        const dataRows = rows.slice(1); // Bỏ header
        const teamsToCreate = [];
        // 1. Lấy dòng 1 kiểm tra cột số lượng cột số 5
        let count = 1;
        for (let i = 0; i < dataRows.length; i += count) {
          const rowMain = dataRows[i];
          const athletes = [];
          if (rowMain.length > 0) {
            if (rowMain[5] != undefined && rowMain[5] != null) {
              count = rowMain[5] > 1 ? rowMain[5] : 1;
              console.log("count: ", count);
              for (let row = 0; row < count; row++) {
                // push vào mảng
                const item = dataRows[i + row] ?? {};
                console.log("item: ", item);
                athletes.push({ name: item[3] || "", unit: rowMain[2] || "" });
              }
            }
            console.log("athletes: ", athletes);

            // thực hiện push vào danh sách
            teamsToCreate.push({
              competition_dk_id: competitionDkId,
              row_index: i,
              match_no: rowMain[0] || `${teamsToCreate.length + 1}`,
              match_name: rowMain[4] ?? "",
              team_name: rowMain[2] || "",
              match_type: rowMain[1] || "DAL",
              match_status: "WAI",
              config_system: {},
              athletes: athletes,
            });
          }
        }

        // 2. cập nhật lại thông tin.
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
      console.error("Error saving VON to database:", error);
      throw error;
    }
  };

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
  const fetchSavedData = async () => {
    setLoadingData(true);
    try {
      const response = await axios.get(
        "http://localhost:6789/api/competition-dk",
      );
      if (response.data.success) {
        setSavedData(response.data.data);
      }
    } catch (error) {
      console.error("Error fetching saved data:", error);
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
      label: t("ui.competition.auto_bracket", "Tạo sơ đồ tự động"),
      subtitle: t("bracket_merge.step_1_desc"),
    },
    import: {
      label: t("ui.competition.import_title", "Nhập danh sách từ Excel"),
      subtitle: t("ui.competition.import_subtitle", "Kiểm tra dữ liệu trước khi ghi – chỉ ghi khi bạn xác nhận."),
    },
  };
  const current = subViews[view];

  return (
    <div>
      {view === "list" ? (
        <PageHeader
          title={pageTitle}
          subtitle={t("ui.competition.subtitle", "Các nội dung thi đã nhập hoặc tạo tự động, trọng tài của giải.")}
          actions={
            <>
              <Btn icon={UserGroupIcon} onClick={() => setView("referees")}>
                {t("ui.competition.referees", "Trọng tài")}
              </Btn>
              <Btn icon={RectangleGroupIcon} onClick={() => setView("bracket")}>
                {t("ui.competition.auto_bracket", "Tạo sơ đồ tự động")}
              </Btn>
              <Btn variant="primary" icon={ArrowUpTrayIcon} onClick={() => setView("import")}>
                {t("ui.competition.import_excel", "Nhập từ Excel")}
              </Btn>
            </>
          }
        />
      ) : (
        <PageHeader
          breadcrumb={[{ label: pageTitle, onClick: () => setView("list") }, { label: current.label }]}
          title={current.label}
          subtitle={current.subtitle}
          actions={
            <Btn variant="ghost" onClick={() => setView("list")}>
              ‹ {t("ui.competition.back_to_list", "Về danh sách nội dung")}
            </Btn>
          }
        />
      )}

      {view === "list" && (
        <DataManagementPanel
          {...{ viewMode, setViewMode, dataTypeFilter, setDataTypeFilter, savedData, loadingData, fetchSavedData, handleDelete, handleViewDetail }}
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
