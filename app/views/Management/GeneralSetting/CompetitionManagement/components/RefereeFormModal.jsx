import React from "react";
import { useTranslation } from "react-i18next";
import { Btn, Checkbox, Field, Kbd, WsDialog, cx, ui } from "../../../../../components/ui";

const SEATS = [1, 2, 3, 4, 5, 6, 7];

/** Hộp thoại thêm / sửa trọng tài (Figma M3b) – giữ đủ các trường cũ */
export default function RefereeFormModal({ isOpen, onClose, mode, value, onChange, onSubmit }) {
  const { t } = useTranslation();
  const set = (patch) => onChange({ ...value, ...patch });
  const isAdd = mode === "add";

  return (
    <WsDialog
      open={isOpen}
      onClose={onClose}
      // Chuẩn ERP: tiêu đề sửa gọi tên đối tượng
      title={isAdd ? t("ui.referee.add_title", "Thêm trọng tài") : [t("ui.referee.edit_title", "Sửa trọng tài"), value.full_name].filter(Boolean).join(" – ")}
      description={t("ui.referee.form_desc", "Họ tên bắt buộc. Vai trò có thể đổi sau trong danh sách.")}
      footer={
        <>
          <Btn onClick={onClose}>
            {t("ui.common.cancel", "Huỷ")} <Kbd>Esc</Kbd>
          </Btn>
          <Btn type="submit" form="referee-form" variant="primary">
            {isAdd ? t("ui.referee.add_submit", "Thêm trọng tài") : t("competition_management.button_save")}
            <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
          </Btn>
        </>
      }
    >
      <form id="referee-form" onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label={t("ui.referee.full_name", "Họ và tên")} htmlFor="ref-full-name" required>
          <input
            id="ref-full-name"
            type="text"
            required
            autoFocus
            className={ui.input}
            value={value.full_name || ""}
            onChange={(e) => set({ full_name: e.target.value })}
          />
        </Field>
        <div className="grid grid-cols-[1fr_140px] gap-4">
          <Field label={t("competition_management.unit")} htmlFor="ref-unit">
            <input id="ref-unit" type="text" className={ui.input} value={value.unit || ""} onChange={(e) => set({ unit: e.target.value })} />
          </Field>
          <Field label={t("competition_management.country")} htmlFor="ref-country">
            <input
              id="ref-country"
              type="text"
              className={cx(ui.input, "uppercase")}
              value={value.country || ""}
              onChange={(e) => set({ country: e.target.value })}
            />
          </Field>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium text-ws-text">{t("ui.referee.seats", "Vị trí giám định có thể làm")}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {SEATS.map((num) => (
              <Checkbox
                key={num}
                id={`ref-seat-${num}`}
                checked={value[`r${num}`]}
                onChange={(checked) => set({ [`r${num}`]: checked })}
                label={`${t("ui.competition.seat_short", "GĐ")}${num}`}
                aria-label={t("ui.competition.seat_n", "Vị trí giám định {{n}}", { n: num })}
              />
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium text-ws-text">{t("ui.referee.roles", "Vai trò điều hành")}</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Checkbox
              id="ref-machine"
              checked={value.is_ref_machine}
              onChange={(checked) => set({ is_ref_machine: checked })}
              label={t("ui.referee.machine", "Trọng tài máy · điều khiển bảng điểm")}
            />
            <Checkbox
              id="ref-court"
              checked={value.is_ref_court}
              onChange={(checked) => set({ is_ref_court: checked })}
              label={t("ui.referee.court", "Trọng tài sân · điều hành trận")}
            />
          </div>
        </fieldset>
      </form>
    </WsDialog>
  );
}
