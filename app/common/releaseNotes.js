/**
 * Ghi chú phát hành đa ngôn ngữ (thiết kế: docs/release-notes.md).
 *
 * Nguồn, theo thứ tự ưu tiên:
 *  1. `notes: { vi: [...], en: [...] }` trong latest*.yml (từ bản 2.0.3, sinh bởi scripts/release-notes.js)
 *  2. `releaseNotes` dạng chuỗi/HTML/mảng (bản cũ). Bản 2.0.2 ghi cả hai thứ tiếng trong một chuỗi,
 *     ngăn bằng dòng "English" → tách theo dòng đó.
 * Thiếu ngôn ngữ đang chọn thì lùi về tiếng Việt, rồi tiếng Anh.
 */

const LEGACY_EN_MARKER = /^english$/i;

/** Chuỗi HTML/markdown, mảng chuỗi hoặc mảng {version, note} → danh sách dòng */
export const notesToLines = (notes) => {
  if (!notes) return [];
  if (Array.isArray(notes)) return notes.map((n) => (typeof n === 'string' ? n : n?.note || '')).map((l) => String(l).trim()).filter(Boolean);
  return String(notes)
    .replace(/<\/(li|p|h\d)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((l) => l.replace(/^[\s*\-•·]+/, '').trim())
    .filter(Boolean);
};

/** Mã ngôn ngữ giao diện ('VI' | 'EN' | 'vi-VN'...) → 'vi' | 'en' */
export const normLang = (language) => (String(language || 'vi').toLowerCase().startsWith('en') ? 'en' : 'vi');

/**
 * Chọn ghi chú theo ngôn ngữ giao diện.
 * @param {{ notes?: Record<string, any>, releaseNotes?: any }} upd trạng thái cập nhật
 * @param {string} language ngôn ngữ giao diện hiện tại
 * @returns {string[]}
 */
export const pickReleaseNotes = (upd, language) => {
  const lang = normLang(language);
  const byLang = upd?.notes;
  if (byLang && typeof byLang === 'object' && !Array.isArray(byLang)) {
    for (const code of [lang, 'vi', 'en']) {
      const lines = notesToLines(byLang[code]);
      if (lines.length) return lines;
    }
  }
  const lines = notesToLines(upd?.releaseNotes);
  const cut = lines.findIndex((l) => LEGACY_EN_MARKER.test(l));
  if (cut > 0) return lang === 'en' ? lines.slice(cut + 1) : lines.slice(0, cut);
  return lines;
};
