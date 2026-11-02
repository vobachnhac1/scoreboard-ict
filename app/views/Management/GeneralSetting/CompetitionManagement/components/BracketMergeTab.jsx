import React, { useState } from "react";
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd";
import { Bracket } from "react-brackets";
import { useTranslation } from "react-i18next";
import { generateKnockoutMatches } from "../../../../../utils/bracketGenerator";
import { readSheetNames } from "read-excel-file";
import readXlsxFile from "read-excel-file";
import axios from "axios";
import { formatMatchName } from "../../../../../utils/nameFormatter"; // Added this import
import useConfirmModal from "../../../../../hooks/useConfirmModal";
import * as XLSX from "xlsx";
import {
    ArrowDownTrayIcon,
    ArrowUpTrayIcon,
    Bars3Icon,
    CheckIcon,
    ChevronDownIcon,
    DocumentArrowUpIcon,
    ExclamationTriangleIcon,
    XMarkIcon,
} from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, Field, IconBtn, Pill, cx, ui } from "../../../../../components/ui";

export default function BracketMergeTab({ onMergeComplete }) {
    const { t } = useTranslation();
    const { showSuccess, showError } = useConfirmModal();
    const [step, setStep] = useState(1);

    // States for Wizard
    const [file, setFile] = useState(null);
    const [sheetNames, setSheetNames] = useState([]);
    const [hcSheets, setHcSheets] = useState([]);
    const [selectedSheets, setSelectedSheets] = useState([]);

    // States for Generated Data
    const [generatedData, setGeneratedData] = useState({});
    const [mergedMatches, setMergedMatches] = useState([]);
    const [byePosition, setByePosition] = useState("top");
    const [customSheetSuffix, setCustomSheetSuffix] = useState("");
    const [saving, setSaving] = useState(false);

    // States for Tree display
    const [treeModalOpen, setTreeModalOpen] = useState(false);
    const [selectedTreeSheet, setSelectedTreeSheet] = useState(null);
    const [expandedSheets, setExpandedSheets] = useState({});

    const toggleSheetExpand = (sheetName) => {
        setExpandedSheets((prev) => ({
            ...prev,
            [sheetName]: !prev[sheetName],
        }));
    };

    const getBracketData = (sheetName) => {
        if (!sheetName || !generatedData[sheetName]) return [];
        const matches = generatedData[sheetName].matches || [];
        const roundsMap = {};
        matches.forEach((m) => {
            if (!roundsMap[m.roundIndex]) {
                roundsMap[m.roundIndex] = {
                    title: m.roundName,
                    seeds: [],
                };
            }
            roundsMap[m.roundIndex].seeds.push({
                id: m.matchNo,
                date: m.isVirtual ? "" : `${t("bracket_merge.match")} ${m.matchNo} `,
                teams: [{ name: formatMatchName(m.red_name, t) || "TBD" }, { name: formatMatchName(m.blue_name, t) || "TBD" }],
            });
        });
        return Object.values(roundsMap);
    };

    // --- STEP 1: Upload File ---
    const handleFileUpload = async (event) => {
        const uploadedFile = event.target.files[0];
        if (!uploadedFile) return;
        setFile(uploadedFile);
        try {
            const names = await readSheetNames(uploadedFile);
            setSheetNames(names);
            const hcs = names.filter((n) => n.startsWith("HC"));
            setHcSheets(hcs);
            setSelectedSheets(hcs); // Mặc định tự chọn tất cả các sheet HC
            setStep(2);
        } catch (err) {
            showError(t("competition_management.error_read_excel"));
        }
    };

    // --- STEP 2: Chọn Sheet ---
    const handleToggleSheet = (sheetName) => {
        setSelectedSheets((prev) => {
            if (prev.includes(sheetName)) return prev.filter((s) => s !== sheetName);
            return [...prev, sheetName];
        });
    };

    const handleConfirmSheets = async () => {
        if (selectedSheets.length === 0)
            return showError(t("bracket_merge.require_select_sheet"));

        let tempGen = {};
        for (let sheetName of selectedSheets) {
            const sheetIndex = sheetNames.indexOf(sheetName) + 1;
            const rows = await readXlsxFile(file, { sheet: sheetIndex });
            const dataRows = rows.slice(1);
            const athletes = dataRows.map((row) => ({
                name: row[3] || "",
                weight: row[1] || sheetName.replace("HC", "").trim(),
                unit: row[4] || "",
                country: "Việt Nam",
                seed: row[6] ? parseInt(row[6]) : null,
            }));
            const matches = generateKnockoutMatches(athletes, byePosition);
            tempGen[sheetName] = {
                athletes,
                matches,
                weight: athletes[0]?.weight || sheetName.replace("HC", "").trim(),
            };
        }
        setGeneratedData(tempGen);
        setStep(3);
    };

    // --- STEP 3: Combine logic & Navigate to Merge ---
    const reindexComplexMatches = (matchesArr) => {
        const cloned = JSON.parse(JSON.stringify(matchesArr));
        const mapping = {};

        // Khởi tạo map ID gốc -> STT hiển thị mới
        cloned.forEach((m, index) => {
            const newIndex = index + 1;
            mapping[m.original_win_id] = `win.${newIndex}`;
            m.matchNo = newIndex;
        });

        // Xoay vòng cập nhật lại dependency bằng original_name map sang index hiển thị
        cloned.forEach((m) => {
            if (m.original_red_name && mapping[m.original_red_name]) {
                m.red_name = mapping[m.original_red_name];
            } else {
                m.red_name = m.original_red_name;
            }

            if (m.original_blue_name && mapping[m.original_blue_name]) {
                m.blue_name = mapping[m.original_blue_name];
            } else {
                m.blue_name = m.original_blue_name;
            }
        });

        return cloned;
    };

    const prepareMerge = () => {
        let combined = [];

        for (const sheetName of selectedSheets) {
            const { matches, weight } = generatedData[sheetName];
            const realMatches = matches.filter((m) => !m.isVirtual);

            let mapped = realMatches.map((m) => {
                const red_name =
                    m.red_name && m.red_name.startsWith("win.")
                        ? m.red_name.replace("win.", `win.${sheetName}_`)
                        : m.red_name;
                const blue_name =
                    m.blue_name && m.blue_name.startsWith("win.")
                        ? m.blue_name.replace("win.", `win.${sheetName}_`)
                        : m.blue_name;

                return {
                    ...m,
                    db_id: `temp_${sheetName}_${m.matchNo}`,
                    original_win_id: `win.${sheetName}_${m.matchNo}`,
                    original_red_name: red_name,
                    original_blue_name: blue_name,
                    weight: weight,
                    red_name: red_name,
                    blue_name: blue_name,
                };
            });

            combined = [...combined, ...mapped];
        }

        // Auto sort by roundWeight (Dồn Vòng loại về trước, sau đó TK -> BK -> CK)
        combined.sort((a, b) => {
            if (a.roundWeight !== b.roundWeight) return a.roundWeight - b.roundWeight;
            if (a.weight !== b.weight) return a.weight.localeCompare(b.weight);
            return 0; // retain mapped original order within same round/weight
        });

        setMergedMatches(reindexComplexMatches(combined));
        setStep(4);
    };

    // --- STEP 4: Drag & Drop ---
    const handleDragEnd = (result) => {
        if (!result.destination) return;
        const items = Array.from(mergedMatches);
        const [reorderedItem] = items.splice(result.source.index, 1);
        items.splice(result.destination.index, 0, reorderedItem);
        // Tự động map sửa lại win.X dependencies do index bị xô lệch
        const reindexedItems = reindexComplexMatches(items);
        setMergedMatches(reindexedItems);
    };

    // --- STEP 5: Save Final ---
    const handleFinalSave = async () => {
        if (saving) return;
        setSaving(true);
        try {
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
            mergedMatches.forEach((m) => {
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

            const finalSheetSuffix =
                customSheetSuffix.trim() !== ""
                    ? customSheetSuffix.trim()
                    : new Date().getTime();

            // Lưu gốc
            const response = await axios.post(
                "http://localhost:6789/api/competition-dk",
                {
                    sheet_name: `HC_AUTO_${finalSheetSuffix} `, // Nhãn HC_AUTO_ để dễ parse sau này
                    file_name: file.name,
                    data: tableData,
                },
            );

            if (response.data.success) {
                const competitionDkId = response.data.data.id;

                const matchesToCreate = mergedMatches.map((match, index) => ({
                    competition_dk_id: competitionDkId,
                    row_index: index,
                    match_no: match.matchNo.toString(),
                    match_type: "DK",
                    red_name: match.red_name,
                    red_team: match.red_unit,
                    blue_name: match.blue_name,
                    blue_team: match.blue_unit,
                    match_status: "WAI",
                    config_system: {},
                }));

                await axios.post("http://localhost:6789/api/competition-match/bulk", {
                    matches: matchesToCreate,
                });

                showSuccess(t("bracket_merge.save_success"));
                setStep(1);
                setFile(null);
                if (onMergeComplete) onMergeComplete();
            }
        } catch (error) {
            console.error(error);
            showError(t("bracket_merge.save_failed"));
        } finally {
            setSaving(false);
        }
    };

    const handleExportExcel = () => {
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
        mergedMatches.forEach((m) => {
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
        const ws = XLSX.utils.aoa_to_sheet(tableData);
        // Tự động scale độ rộng cột
        const colWidths = tableData[0].map((_, colIndex) => {
            const maxLen = Math.max(...tableData.map(row => (row[colIndex] ? row[colIndex].toString().length : 0)));
            return { wch: maxLen + 2 };
        });
        ws["!cols"] = colWidths;

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "DanhSachGop");
        const finalSheetSuffix = customSheetSuffix.trim() !== "" ? customSheetSuffix.trim() : new Date().getTime();
        XLSX.writeFile(wb, `HC_AUTO_${finalSheetSuffix}.xlsx`);
    };

    const STEPS = [
        { n: 1, label: t("ui.competition.bm_step1", "Chọn file") },
        { n: 2, label: t("ui.competition.bm_step2", "Chọn hạng cân") },
        { n: 3, label: t("ui.competition.bm_step3", "Xem từng sơ đồ") },
        { n: 4, label: t("ui.competition.bm_step4", "Sắp xếp thứ tự") },
        { n: 5, label: t("ui.competition.bm_step5", "Đặt tên & lưu") },
    ];

    const StepTitle = ({ title, desc }) => (
        <div className="mb-4">
            <h3 className={cx("text-base font-semibold", ui.text)}>{title}</h3>
            {desc && <p className={cx("mt-0.5 text-sm", ui.muted)}>{desc}</p>}
        </div>
    );

    const Footer = ({ children }) => (
        <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">{children}</div>
    );

    const sideCls = {
        red: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
        blue: "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300",
    };

    return (
        <div className="flex flex-col gap-4">
            {/* Thanh tiến trình 5 bước */}
            <ol aria-label={t("ui.competition.steps", "Các bước")} className="flex flex-wrap items-center gap-2">
                {STEPS.map((s, i) => {
                    const done = step > s.n;
                    const current = step === s.n;
                    return (
                        <React.Fragment key={s.n}>
                            <li
                                aria-current={current ? "step" : undefined}
                                className={cx(
                                    "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-semibold",
                                    done
                                        ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                        : current
                                            ? "bg-blue-600 text-white"
                                            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                                )}
                            >
                                {done && <CheckIcon className="h-4 w-4" aria-hidden="true" />}
                                {s.n}. {s.label}
                            </li>
                            {i < STEPS.length - 1 && (
                                <span aria-hidden="true" className={cx("hidden h-px w-6 sm:block", done ? "bg-emerald-400" : "bg-slate-300 dark:bg-slate-600")} />
                            )}
                        </React.Fragment>
                    );
                })}
            </ol>

            <Card className="p-5">
                {/* BƯỚC 1: CHỌN FILE */}
                {step === 1 && (
                    <div className="flex flex-col items-center py-8 text-center">
                        <DocumentArrowUpIcon className="mb-2 h-10 w-10 text-slate-400" aria-hidden="true" />
                        <h3 className={cx("text-base font-semibold", ui.text)}>
                            {t("ui.competition.bm_step1_title", "Chọn file có các sheet hạng cân")}
                        </h3>
                        <p className={cx("mx-auto mb-5 mt-1 max-w-md text-sm", ui.muted)}>{t("bracket_merge.step_1_desc")}</p>
                        <label
                            htmlFor="bm-file"
                            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-3.5 text-sm font-semibold text-white hover:bg-blue-700 focus-within:ring-2 focus-within:ring-blue-500/50"
                        >
                            <ArrowUpTrayIcon className="h-4 w-4" aria-hidden="true" />
                            {t("bracket_merge.select_excel_file")}
                            <input id="bm-file" type="file" className="sr-only" accept=".xlsx, .xls" onChange={handleFileUpload} />
                        </label>
                    </div>
                )}

                {/* BƯỚC 2: CHỌN SHEET */}
                {step === 2 && (
                    <div>
                        <StepTitle title={t("ui.competition.bm_step2_title", "Chọn hạng cân (sheet HC)")} desc={file?.name} />
                        <fieldset className="mb-5 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                            <legend className="px-1 text-sm font-semibold text-slate-700 dark:text-slate-300">
                                {t("bracket_merge.bye_position_config")}
                            </legend>
                            <div className="flex flex-wrap gap-5">
                                <label className={cx("flex cursor-pointer items-center gap-2 text-sm", ui.text)}>
                                    <input
                                        type="radio"
                                        name="byePos"
                                        checked={byePosition === "top"}
                                        onChange={() => setByePosition("top")}
                                        className="h-4 w-4 text-blue-600"
                                    />
                                    {t("bracket_merge.bye_position_top")}
                                </label>
                                <label className={cx("flex cursor-pointer items-center gap-2 text-sm", ui.text)}>
                                    <input
                                        type="radio"
                                        name="byePos"
                                        checked={byePosition === "bottom"}
                                        onChange={() => setByePosition("bottom")}
                                        className="h-4 w-4 text-blue-600"
                                    />
                                    {t("bracket_merge.bye_position_bottom")}
                                </label>
                            </div>
                        </fieldset>

                        {hcSheets.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                                {hcSheets.map((sheet) => {
                                    const isSelected = selectedSheets.includes(sheet);
                                    return (
                                        <button
                                            key={sheet}
                                            type="button"
                                            aria-pressed={isSelected}
                                            onClick={() => handleToggleSheet(sheet)}
                                            className={cx(
                                                "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold transition-colors",
                                                isSelected
                                                    ? "border-blue-600 bg-blue-600 text-white"
                                                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                            )}
                                        >
                                            {isSelected && <CheckIcon className="h-4 w-4" aria-hidden="true" />}
                                            {sheet}
                                        </button>
                                    );
                                })}
                            </div>
                        ) : (
                            <EmptyState icon={ExclamationTriangleIcon} title={t("bracket_merge.error_no_hc_sheet")} className="py-8" />
                        )}
                        <Footer>
                            <Btn onClick={() => setStep(1)}>{t("ui.competition.back", "Quay lại")}</Btn>
                            <Btn variant="primary" onClick={handleConfirmSheets} disabled={selectedSheets.length === 0}>
                                {t("bracket_merge.confirm_preview")}
                            </Btn>
                        </Footer>
                    </div>
                )}

                {/* BƯỚC 3: XEM TỪNG SHEET */}
                {step === 3 && (
                    <div>
                        <StepTitle title={t("ui.competition.bm_step3_title", "Xem sơ đồ từng hạng cân")} desc={t("bracket_merge.step_3_desc")} />
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            {selectedSheets.map((sheetName) => {
                                const realMatches = (generatedData[sheetName]?.matches || []).filter((m) => !m.isVirtual);
                                const expanded = !!expandedSheets[sheetName];
                                return (
                                    <div key={sheetName} className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/40">
                                        <div className="flex items-center justify-between gap-2">
                                            <button
                                                type="button"
                                                aria-expanded={expanded}
                                                onClick={() => toggleSheetExpand(sheetName)}
                                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                            >
                                                <ChevronDownIcon
                                                    className={cx("h-4 w-4 shrink-0 text-slate-400 transition-transform", expanded && "rotate-180")}
                                                    aria-hidden="true"
                                                />
                                                <span className="min-w-0">
                                                    <span className={cx("block truncate font-semibold", ui.text)}>{sheetName}</span>
                                                    <span className={cx("block text-xs", ui.muted)}>
                                                        {t("bracket_merge.athletes_count")}: {generatedData[sheetName]?.athletes?.length || 0} ·{" "}
                                                        {t("bracket_merge.matches_count")}: {realMatches.length}
                                                    </span>
                                                </span>
                                            </button>
                                            <Btn
                                                size="xs"
                                                variant="soft"
                                                onClick={() => {
                                                    setSelectedTreeSheet(sheetName);
                                                    setTreeModalOpen(true);
                                                }}
                                            >
                                                {t("bracket_merge.view_bracket")}
                                            </Btn>
                                        </div>

                                        {expanded && (
                                            <ul className="mt-3 flex max-h-96 flex-col gap-1.5 overflow-y-auto pr-1">
                                                {realMatches.map((m) => (
                                                    <li
                                                        key={m.matchNo}
                                                        className="rounded-md border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-800"
                                                    >
                                                        <div className={cx("mb-1 flex items-center justify-between text-xs", ui.muted)}>
                                                            <span className="font-semibold">
                                                                {t("bracket_merge.match")} {m.matchNo}
                                                            </span>
                                                            <Pill tone="blue">{m.roundName}</Pill>
                                                        </div>
                                                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 text-xs">
                                                            <div className={cx("min-w-0 rounded px-2 py-1 text-right", sideCls.red)}>
                                                                <div className="truncate font-semibold" title={formatMatchName(m.red_name, t)}>
                                                                    {formatMatchName(m.red_name, t)}
                                                                </div>
                                                                <div className="truncate opacity-75">{m.red_unit || t("bracket_merge.empty")}</div>
                                                            </div>
                                                            <span className={cx("font-semibold", ui.muted)}>vs</span>
                                                            <div className={cx("min-w-0 rounded px-2 py-1", sideCls.blue)}>
                                                                <div className="truncate font-semibold" title={formatMatchName(m.blue_name, t)}>
                                                                    {formatMatchName(m.blue_name, t)}
                                                                </div>
                                                                <div className="truncate opacity-75">{m.blue_unit || t("bracket_merge.empty")}</div>
                                                            </div>
                                                        </div>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        <Footer>
                            <Btn onClick={() => setStep(2)}>{t("ui.competition.back", "Quay lại")}</Btn>
                            <Btn variant="primary" onClick={prepareMerge}>
                                {t("bracket_merge.continue_merge")}
                            </Btn>
                        </Footer>
                    </div>
                )}

                {/* BƯỚC 4: KÉO THẢ GỘP */}
                {step === 4 && (
                    <div>
                        <StepTitle title={t("ui.competition.bm_step4_title", "Sắp xếp thứ tự thi đấu")} desc={t("bracket_merge.step_4_desc")} />
                        <DragDropContext onDragEnd={handleDragEnd}>
                            <Droppable droppableId="matches-list-board">
                                {(provided) => (
                                    <div
                                        {...provided.droppableProps}
                                        ref={provided.innerRef}
                                        className="flex min-h-[400px] flex-col gap-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-2 dark:border-slate-600 dark:bg-slate-900/40"
                                    >
                                        {mergedMatches.map((match, index) => (
                                            <Draggable key={match.db_id} draggableId={match.db_id} index={index}>
                                                {(provided, snapshot) => (
                                                    <div
                                                        ref={provided.innerRef}
                                                        {...provided.draggableProps}
                                                        {...provided.dragHandleProps}
                                                        className={cx(
                                                            "flex items-center gap-3 rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-800",
                                                            snapshot.isDragging
                                                                ? "border-blue-500 ring-2 ring-blue-500/30"
                                                                : "border-slate-200 hover:border-blue-300 dark:border-slate-700"
                                                        )}
                                                    >
                                                        <Bars3Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                                                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold tabular-nums text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                                                            {match.matchNo}
                                                        </span>
                                                        <span className="w-24 shrink-0">
                                                            <Pill tone="slate">{match.weight}</Pill>
                                                        </span>
                                                        <span className="w-20 shrink-0 text-xs font-semibold text-blue-700 dark:text-blue-300">{match.roundName}</span>
                                                        <span className="flex min-w-0 flex-1 items-center gap-3">
                                                            <span className="min-w-0 flex-1 truncate text-right font-semibold text-red-700 dark:text-red-300" title={formatMatchName(match.red_name, t)}>
                                                                {formatMatchName(match.red_name, t)}
                                                            </span>
                                                            <span className={cx("text-xs font-semibold", ui.muted)}>vs</span>
                                                            <span className="min-w-0 flex-1 truncate font-semibold text-blue-700 dark:text-blue-300" title={formatMatchName(match.blue_name, t)}>
                                                                {formatMatchName(match.blue_name, t)}
                                                            </span>
                                                        </span>
                                                    </div>
                                                )}
                                            </Draggable>
                                        ))}
                                        {provided.placeholder}
                                    </div>
                                )}
                            </Droppable>
                        </DragDropContext>
                        <Footer>
                            <Btn onClick={() => setStep(3)}>{t("ui.competition.back", "Quay lại")}</Btn>
                            <Btn variant="primary" onClick={() => setStep(5)}>
                                {t("ui.competition.continue", "Tiếp tục")}
                            </Btn>
                        </Footer>
                    </div>
                )}

                {/* BƯỚC 5: ĐẶT TÊN, XUẤT EXCEL & LƯU */}
                {step === 5 && (
                    <div>
                        <StepTitle
                            title={t("ui.competition.bm_step5_title", "Đặt tên danh sách và lưu")}
                            desc={t("ui.competition.bm_step5_desc", "{{n}} trận sẽ được lưu thành một nội dung đối kháng mới. Bạn có thể xuất Excel để kiểm tra trước.", {
                                n: mergedMatches.length,
                            })}
                        />
                        <Field label={t("bracket_merge.custom_sheet_name")} htmlFor="bm-suffix" className="max-w-md">
                            <div className="flex overflow-hidden rounded-lg border border-slate-300 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/30 dark:border-slate-600">
                                <span className="flex select-none items-center border-r border-slate-300 bg-slate-100 px-3 text-sm font-semibold text-slate-500 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                    HC_AUTO_
                                </span>
                                <input
                                    id="bm-suffix"
                                    type="text"
                                    value={customSheetSuffix}
                                    onChange={(e) => setCustomSheetSuffix(e.target.value)}
                                    placeholder={t("bracket_merge.custom_sheet_name_placeholder")}
                                    className="h-9 flex-1 border-0 bg-white px-3 text-sm text-slate-900 outline-none focus:ring-0 dark:bg-slate-900 dark:text-slate-100"
                                />
                            </div>
                        </Field>
                        <Footer>
                            <Btn onClick={() => setStep(4)} disabled={saving}>
                                {t("ui.competition.back", "Quay lại")}
                            </Btn>
                            <Btn icon={ArrowDownTrayIcon} onClick={handleExportExcel} disabled={saving}>
                                {t("bracket_merge.export_excel")}
                            </Btn>
                            <Btn variant="primary" loading={saving} onClick={handleFinalSave}>
                                {saving ? t("ui.competition.saving", "Đang lưu…") : t("bracket_merge.save_progress")}
                            </Btn>
                        </Footer>
                    </div>
                )}
            </Card>

            {/* Modal xem sơ đồ */}
            {treeModalOpen && selectedTreeSheet && (
                <div
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="bm-tree-title"
                    onClick={(e) => e.target === e.currentTarget && setTreeModalOpen(false)}
                >
                    <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
                            <h3 id="bm-tree-title" className={cx("text-base font-semibold", ui.text)}>
                                {t("ui.competition.bracket_of", "Sơ đồ thi đấu: {{name}}", { name: selectedTreeSheet })}
                            </h3>
                            <IconBtn icon={XMarkIcon} label={t("bracket_merge.close")} variant="ghost" size="sm" onClick={() => setTreeModalOpen(false)} />
                        </div>
                        <div className="flex-1 overflow-auto bg-slate-50 p-4 dark:bg-slate-900">
                            <div className="min-w-max pb-4">
                                <Bracket rounds={getBracketData(selectedTreeSheet)} />
                            </div>
                        </div>
                        <div className="flex justify-end border-t border-slate-200 px-4 py-3 dark:border-slate-700">
                            <Btn onClick={() => setTreeModalOpen(false)}>{t("bracket_merge.close")}</Btn>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
