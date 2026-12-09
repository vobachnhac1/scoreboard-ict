import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

/**
 * Chặn rời màn khi còn thay đổi chưa lưu (HashRouter không có useBlocker):
 * bắt cú bấm vào liên kết nội bộ (<a href="#/…">: menu trái, breadcrumb, các bước) ở pha capture,
 * giữ lại địa chỉ đích để hộp xác nhận quyết định ở lại hay rời đi.
 */
export default function useLeaveGuard(dirty) {
  const navigate = useNavigate();
  const [pending, setPending] = useState(null);
  useEffect(() => {
    if (!dirty) return undefined;
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target?.closest?.("a[href]");
      if (!a) return;
      const href = a.getAttribute("href") || "";
      if (!href.startsWith("#/") || a.target === "_blank") return;
      const to = href.slice(1);
      if (to === window.location.hash.slice(1)) return;
      e.preventDefault();
      e.stopPropagation();
      setPending(to);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty]);
  return {
    pending,
    stay: () => setPending(null),
    leave: () => {
      const to = pending;
      setPending(null);
      if (to) navigate(to);
    },
  };
}
