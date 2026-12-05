import React from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import DrawList from "./DrawList";
import DrawDetail from "./DrawDetail";

/** Bốc thăm trong app (Figma "Quy trình – Bốc thăm & Sơ đồ nhánh đấu", D1–D6) */
export default function Draw() {
  const { t } = useTranslation();
  const { id } = useParams();
  return id ? <DrawDetail key={id} t={t} id={id} /> : <DrawList t={t} />;
}
