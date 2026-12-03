import React from "react";
import { ExclamationTriangleIcon, ArrowPathIcon, ClipboardDocumentIcon } from "@heroicons/react/24/outline";
import { Btn, Card, cx, ui } from "../ui";
import { SUPPORT_PHONE } from "../../common/contact";

/**
 * Figma M16 – Trang lỗi phần quản lý: một màn gặp lỗi không lường trước thì chỉ phần nội dung báo lỗi,
 * thanh bên vẫn còn để đi tiếp sang màn khác. Đổi màn (resetKey đổi) là tự thử lại.
 */
export default class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null, copied: false };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    this.setState({ info });
    console.error("PageErrorBoundary:", error, info);
  }

  componentDidUpdate(prev) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.reset();
  }

  reset = () => this.setState({ error: null, info: null, copied: false });

  copy = async () => {
    const { error, info } = this.state;
    const text = [
      `Màn: ${this.props.resetKey || window.location.hash}`,
      `Thời điểm: ${new Date().toLocaleString("vi-VN")}`,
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
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="mx-auto max-w-2xl py-10" role="alert" data-testid="page-error">
        <Card padded={false} className="p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300">
              <ExclamationTriangleIcon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className={cx("text-lg font-semibold", ui.text)}>Màn này gặp lỗi</h1>
              <p className={cx("mt-1 text-sm", ui.muted)}>
                Dữ liệu giải không bị ảnh hưởng vì được lưu theo từng thao tác. Bạn có thể tải lại màn này hoặc sang màn khác ở thanh bên.
              </p>
              <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-50 p-3 font-mono text-xs text-slate-600 dark:bg-slate-900/50 dark:text-slate-300">
                {String(error?.message || error)}
              </pre>
              <div className="mt-4 flex flex-wrap gap-2">
                <Btn variant="primary" icon={ArrowPathIcon} onClick={this.reset}>
                  Tải lại màn
                </Btn>
                <Btn icon={ClipboardDocumentIcon} onClick={this.copy}>
                  {copied ? "Đã sao chép" : "Sao chép thông tin lỗi"}
                </Btn>
              </div>
              <p className={cx("mt-3 text-xs", ui.muted)}>Lỗi lặp lại: gửi thông tin vừa sao chép cho bộ phận hỗ trợ {SUPPORT_PHONE}.</p>
            </div>
          </div>
        </Card>
      </div>
    );
  }
}
