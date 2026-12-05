import React from "react";
import { Btn, Card, cx, ui } from "../ui";

const fmtTime = (d) => d.toLocaleTimeString("vi-VN", { hour12: false });

/** Tên thành phần gần nhất gây lỗi, lấy từ componentStack ("at CompetitionManagement (…)") */
const componentName = (info) => {
  const m = /(?:at|in)\s+([A-Z][\w$]*)/.exec(info?.componentStack || "");
  return m ? m[1] : null;
};

/**
 * Figma M16 – Trang lỗi phần quản lý: một màn gặp lỗi không lường trước thì chỉ phần nội dung báo lỗi,
 * thanh bên vẫn còn để đi tiếp sang màn khác. Đổi màn (resetKey đổi) là tự thử lại.
 */
export default class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null, at: null, copied: false };
  }

  static getDerivedStateFromError(error) {
    return { error, at: new Date() };
  }

  componentDidCatch(error, info) {
    this.setState({ info });
    console.error("PageErrorBoundary:", error, info);
  }

  componentDidUpdate(prev) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.reset();
  }

  reset = () => this.setState({ error: null, info: null, at: null, copied: false });

  goHome = () => {
    this.reset();
    window.location.hash = "#/";
  };

  copy = async () => {
    const { error, info, at } = this.state;
    const text = [
      `Màn: ${this.props.pageName || ""} (${this.props.resetKey || window.location.hash})`,
      `Thời điểm: ${(at || new Date()).toLocaleString("vi-VN")}`,
      `Phiên bản: ${window.electron?.appVersion || "-"}`,
      `Lỗi: ${error?.stack || String(error)}`,
      info?.componentStack ? `Thành phần:${info.componentStack}` : "",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      this.setState({ copied: true });
    } catch {
      this.setState({ copied: false });
    }
  };

  render() {
    const { error, info, at, copied } = this.state;
    if (!error) return this.props.children;
    const { pageName } = this.props;
    const meta = [componentName(info), at && fmtTime(at), window.electron?.appVersion && `bản ${window.electron.appVersion}`].filter(Boolean).join(" · ");
    return (
      <div className="flex flex-1 items-center justify-center py-10" role="alert" data-testid="page-error">
        <Card padded={false} className="w-full max-w-[640px] px-8 pb-7 pt-8">
          <h1 className={cx("text-2xl font-semibold", ui.text)}>{pageName ? `Màn ${pageName} gặp lỗi` : "Màn này gặp lỗi"}</h1>
          <p className={cx("mt-3 text-sm", ui.muted)}>
            Dữ liệu giải vẫn an toàn: mọi thao tác đã được lưu ngay khi làm. Bạn có thể tải lại màn này hoặc mở màn khác ở thanh bên.
          </p>
          <div className="mt-3 rounded-lg bg-ws-subtle px-3 py-2.5 font-mono">
            <div className={cx("max-h-32 overflow-auto whitespace-pre-wrap break-all text-sm", ui.text)}>{String(error?.message || error)}</div>
            {meta && <div className={cx("mt-1 text-xs", ui.muted)}>{meta}</div>}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Btn variant="primary" onClick={this.reset}>
              Tải lại màn
            </Btn>
            <Btn onClick={this.copy}>{copied ? "Đã sao chép" : "Sao chép thông tin lỗi"}</Btn>
            <Btn variant="ghost" onClick={this.goHome}>
              Về Tổng quan
            </Btn>
          </div>
        </Card>
      </div>
    );
  }
}
