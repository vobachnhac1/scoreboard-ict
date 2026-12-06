import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { MagnifyingGlassIcon, XMarkIcon, PlayIcon, EyeIcon } from "@heroicons/react/24/outline";
import { getFlagImage } from "../../utils/flagManager";
import { formatMatchName } from "../../utils/nameFormatter";
import { Btn, FilterChips, Pill, EmptyState, cx, ui } from "../ui";
import { withBodyPortal } from "../scoreboard";

/**
 * Modal hiển thị danh sách trận đấu
 * @param {boolean} isOpen - Trạng thái mở/đóng modal
 * @param {function} onClose - Callback khi đóng modal
 * @param {array} matches - Danh sách trận đấu
 * @param {function} onSelectMatch - Callback khi chọn trận
 * @param {function} onStartMatch - Callback khi bắt đầu trận
 * @param {number} currentMatchId - ID trận đang thi đấu
 * @param {boolean} isTeamMatch - True nếu là team match (SOL/TUV/DAL/DOL), false nếu là individual match (DK)
 * @param {function} roundOf - (match_no) => { name, division, stage, medal } | null – vòng đấu (app/utils/matchRound.js)
 */
const STATUS_GROUP = {
  PENDING: "pending",
  WAI: "pending",
  ONGOING: "ongoing",
  IN: "ongoing",
  FINISHED: "finished",
  FIN: "finished",
};
const GROUP_TONE = { pending: "amber", ongoing: "green", finished: "slate" };

const MatchListModal = ({
  isOpen,
  onClose,
  matches = [],
  onSelectMatch,
  onStartMatch,
  currentMatchId = null,
  isTeamMatch = false,
  roundOf = null,
}) => {
  const { t } = useTranslation();
  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState("ALL"); // ALL, PENDING, ONGOING, FINISHED
  const [selectedMatch, setSelectedMatch] = useState(null);

  // Filter matches based on search and status
  const filteredMatches = matches.filter((match) => {
    const matchesSearch =
      searchTerm === "" ||
      match.match_no?.toString().includes(searchTerm) ||
      match.red_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      match.blue_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      match.team_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      match.match_name?.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      filterStatus === "ALL" ||
      (filterStatus === "PENDING" &&
        (match.status === "PENDING" || match.status === "WAI")) ||
      (filterStatus === "ONGOING" &&
        (match.status === "ONGOING" || match.status === "IN")) ||
      (filterStatus === "FINISHED" &&
        (match.status === "FINISHED" || match.status === "FIN"));

    return matchesSearch && matchesStatus;
  });

  const statusLabel = (group) =>
    group === "ongoing"
      ? t("scoreboard.match_list.status_ongoing", "Đang thi đấu")
      : group === "finished"
        ? t("scoreboard.match_list.status_finished", "Đã kết thúc")
        : t("scoreboard.match_list.status_pending", "Chờ thi đấu");

  // Get status badge
  const getStatusBadge = (status) => {
    const group = STATUS_GROUP[status] || "pending";
    return (
      <Pill tone={GROUP_TONE[group]} dot>
        {statusLabel(group)}
      </Pill>
    );
  };

  // Handle select match
  const handleSelectMatch = (match) => {
    setSelectedMatch(match);
    if (onSelectMatch) {
      onSelectMatch(match);
    }
  };

  // Handle start match
  const handleStartMatch = (match) => {
    if (onStartMatch) {
      onStartMatch(match);
    }
    onClose();
  };

  if (!isOpen) return null;

  const filters = [
    { key: "ALL", label: t("scoreboard.match_list.filter_all", "Tất cả") },
    { key: "PENDING", label: t("scoreboard.match_list.filter_pending", "Chờ thi đấu") },
    { key: "ONGOING", label: t("scoreboard.match_list.filter_ongoing", "Đang thi đấu") },
    { key: "FINISHED", label: t("scoreboard.match_list.filter_finished", "Đã kết thúc") },
  ];

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/70 p-4 sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="match-list-title"
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white font-sans text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
      >
        {/* Đầu hộp thoại */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <div className="min-w-0">
            <h2 id="match-list-title" className="text-lg font-bold">
              {isTeamMatch ? t("ui.matchlist.title_turns", "Danh sách lượt thi") : t("scoreboard.match_list.title", "Danh sách trận đấu")}
            </h2>
            <p className={cx("mt-0.5 text-sm", ui.muted)}>
              {t("ui.matchlist.total", "{{shown}}/{{total}} mục", { shown: filteredMatches.length, total: matches.length })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("scoreboard.match_list.close", "Đóng")}
            title={t("scoreboard.match_list.close", "Đóng")}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Bộ lọc */}
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-900/40">
          <div className="relative min-w-[220px] flex-1">
            <label htmlFor="match-list-search" className="sr-only">
              {t("ui.matchlist.search", "Tìm kiếm")}
            </label>
            <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              id="match-list-search"
              type="text"
              placeholder={t("scoreboard.match_list.search_placeholder", "Tìm kiếm theo số trận, tên VĐV, đội...")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={cx(ui.input, "pl-9")}
            />
          </div>
          <FilterChips items={filters} value={filterStatus} onChange={setFilterStatus} />
        </div>

        {/* Danh sách */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {filteredMatches.length === 0 ? (
            <EmptyState
              className="py-14"
              title={t("scoreboard.match_list.no_matches", "Không tìm thấy trận đấu")}
              description={t("scoreboard.match_list.try_filter", "Thử thay đổi bộ lọc hoặc tìm kiếm")}
            />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-700/70">
              {filteredMatches.map((match, index) => {
                // Figma 11:2: tiêu đề nhóm vòng (vòng · hạng cân) mỗi khi vòng đổi – thấy vòng trước khi mở trận
                const round = roundOf ? roundOf(match.match_no) : null;
                const key = round?.name ? `${round.name}|${round.division || ""}` : "";
                const prev = index > 0 && roundOf ? roundOf(filteredMatches[index - 1].match_no) : null;
                const prevKey = prev?.name ? `${prev.name}|${prev.division || ""}` : "";
                return (
                  <React.Fragment key={match.id || match.match_no}>
                    {key && key !== prevKey && <RoundGroupHeader round={round} />}
                    <MatchRow
                      match={match}
                      isSelected={selectedMatch?.id === match.id}
                      isCurrent={currentMatchId === match.id}
                      onSelect={() => handleSelectMatch(match)}
                      onStart={() => handleStartMatch(match)}
                      getStatusBadge={getStatusBadge}
                      isTeamMatch={isTeamMatch}
                    />
                  </React.Fragment>
                );
              })}
            </ul>
          )}
        </div>

        {/* Chân hộp thoại */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 dark:border-slate-700">
          <span className={cx("text-sm", selectedMatch ? "font-semibold text-blue-700 dark:text-blue-300" : ui.muted)}>
            {selectedMatch
              ? t("ui.matchlist.selected", "Đang chọn: số {{number}}", { number: selectedMatch.match_no })
              : t("scoreboard.match_list.click_to_view", "Nhấp vào một trận đấu để xem chi tiết")}
          </span>
          <Btn variant="secondary" onClick={onClose}>
            {t("scoreboard.match_list.close", "Đóng")}
          </Btn>
        </div>
      </div>
    </div>
  );
};

/** Tiêu đề nhóm vòng trong danh sách (không nhận focus – ↑↓ bỏ qua) */
const RoundGroupHeader = ({ round }) => (
  <li
    role="presentation"
    data-round-group={round.name}
    className="flex items-center gap-1.5 bg-slate-50 px-5 py-1.5 text-[13px] font-bold text-slate-700 dark:bg-slate-900/50 dark:text-slate-200"
  >
    {round.medal ? <Pill tone="amber">{round.medal}</Pill> : <span>{round.name}</span>}
    {round.division && <span className={cx("font-medium", ui.muted)}>· {round.division}</span>}
  </li>
);

/** Nút hành động chính của 1 dòng (giữ đúng điều kiện hiển thị cũ theo từng loại) */
const RowAction = ({ match, isTeamMatch, onStart }) => {
  const { t } = useTranslation();
  const canStart = isTeamMatch ? match.status === "PENDING" || match.status === "WAI" : match.status === "PENDING";
  const canView = isTeamMatch ? match.status === "ONGOING" || match.status === "IN" : match.status === "ONGOING";
  const stop = (e) => {
    e.stopPropagation();
    onStart();
  };
  if (canStart)
    return (
      <Btn size="sm" variant="success" icon={PlayIcon} onClick={stop}>
        {t("scoreboard.match_list.start", "Bắt đầu")}
      </Btn>
    );
  if (canView)
    return (
      <Btn size="sm" variant="soft" icon={EyeIcon} onClick={stop}>
        {t("scoreboard.match_list.view", "Xem")}
      </Btn>
    );
  return null;
};

// Dòng trận / lượt thi
const MatchRow = ({ match, isSelected, isCurrent, onSelect, onStart, getStatusBadge, isTeamMatch = false }) => {
  const { t } = useTranslation();

  const rowCls = cx(
    "flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500",
    isSelected
      ? "bg-blue-50 dark:bg-blue-950/40"
      : isCurrent
        ? "bg-emerald-50/70 dark:bg-emerald-950/30"
        : "hover:bg-slate-50 dark:hover:bg-slate-700/40"
  );
  // Figma A4/A5: ↑↓ chuyển dòng, Enter chọn
  const onKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onSelect();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      // bỏ qua tiêu đề nhóm vòng (không có tabIndex)
      let sib = e.currentTarget;
      do sib = e.key === "ArrowDown" ? sib.nextElementSibling : sib.previousElementSibling;
      while (sib && sib.tabIndex < 0);
      sib?.focus();
    }
  };

  const head = (
    <div className="flex w-[180px] shrink-0 flex-wrap items-center gap-2">
      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-sm font-bold tabular-nums text-slate-800 dark:bg-slate-700 dark:text-slate-100">
        #{match.match_no}
      </span>
      {getStatusBadge(match.status)}
    </div>
  );

  const currentTag = isCurrent ? (
    <Pill tone="blue">{t("ui.matchlist.current", "Đang mở")}</Pill>
  ) : null;

  // Lượt thi Quyền / Võ nhạc: đơn vị, nội dung, VĐV
  if (isTeamMatch) {
    const athletes = match.athletes || [];
    return (
      <li tabIndex={0} aria-current={isCurrent ? "true" : undefined} onClick={onSelect} onKeyDown={onKeyDown} className={rowCls}>
        {head}
        <div className="min-w-[220px] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{match.team_name || t("scoreboard.match_list.team", "Đội")}</span>
            {currentTag}
          </div>
          <div className={cx("text-[13px]", ui.muted)}>
            {[match.match_name, match.match_type && `${t("scoreboard.match_list.type", "Loại")}: ${match.match_type}`].filter(Boolean).join(" · ")}
          </div>
          {athletes.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-slate-700 dark:text-slate-300">
              {athletes.map((athlete, index) => (
                <span key={index}>
                  <b className="text-slate-500 dark:text-slate-400">{index + 1}.</b> {athlete.name || athlete.athlete_name}
                  {(athlete.unit || athlete.athlete_unit) && <span className={ui.muted}> ({athlete.unit || athlete.athlete_unit})</span>}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="ml-auto shrink-0">
          <RowAction match={match} isTeamMatch onStart={onStart} />
        </div>
      </li>
    );
  }

  // Trận đối kháng: Đỏ – Xanh
  const side = (color) => {
    const isRed = color === "red";
    const name = formatMatchName(isRed ? match.red_name : match.blue_name, t) || "-";
    const unit = (isRed ? match.red_unit : match.blue_unit) || match.team_name || "-";
    const flag = getFlagImage((isRed ? match.red_country : match.blue_country) || "vietnam");
    const winner = String(match.winner || "").toUpperCase() === (isRed ? "RED" : "BLUE");
    // Figma A4: "Đỏ thắng 7–5" – điểm bên thắng trước (chỉ khi có điểm cuối)
    const rs = match.final_red_score, bs = match.final_blue_score;
    const hasScore = rs !== null && rs !== undefined && bs !== null && bs !== undefined;
    const scoreText = hasScore ? ` ${isRed ? rs : bs}–${isRed ? bs : rs}` : "";
    return (
      <div
        className={cx(
          "flex min-w-0 flex-1 items-center gap-2.5 border-l-4 px-3 py-1.5",
          isRed ? "border-red-600 bg-red-50/60 dark:bg-red-950/20" : "border-blue-600 bg-blue-50/60 dark:bg-blue-950/20"
        )}
      >
        <img
          src={flag}
          alt={isRed ? t("scoreboard.match_list.red_flag_alt", "Cờ đỏ") : t("scoreboard.match_list.blue_flag_alt", "Cờ xanh")}
          className="h-4 w-6 shrink-0 rounded-sm object-cover"
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{name}</div>
          <div className={cx("truncate text-xs", ui.muted)}>{unit}</div>
        </div>
        {/* Figma A4: kết quả viết bằng chữ thay biểu tượng cúp */}
        {winner && (
          <span className={cx("shrink-0 text-xs font-bold", isRed ? "text-red-700 dark:text-red-300" : "text-blue-700 dark:text-blue-300")}>
            {isRed ? t("ui.matchlist.red_won", "Đỏ thắng") : t("ui.matchlist.blue_won", "Xanh thắng")}
            <span className="tabular-nums">{scoreText}</span>
          </span>
        )}
      </div>
    );
  };

  return (
    <li tabIndex={0} aria-current={isCurrent ? "true" : undefined} onClick={onSelect} onKeyDown={onKeyDown} className={rowCls}>
      {head}
      <div className="flex min-w-[320px] flex-1 flex-col gap-1">
        <div className="flex items-stretch gap-2">
          {side("red")}
          {side("blue")}
        </div>
        {(match.match_name || isCurrent) && (
          <div className={cx("flex flex-wrap items-center gap-2 text-[13px]", ui.muted)}>
            {currentTag}
            {match.match_name}
          </div>
        )}
      </div>
      <div className="ml-auto shrink-0">
        <RowAction match={match} isTeamMatch={false} onStart={onStart} />
      </div>
    </li>
  );
};

// Render vào <body>: không co theo khung bảng điểm (yêu cầu không tràn layout)
export default withBodyPortal(MatchListModal);
