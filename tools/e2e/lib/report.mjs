// Sinh trang checklist HTML tự chứa (không cần mạng): kết quả tự động + case thủ công có đánh dấu/ghi chú (lưu localStorage).
const AREAS = [
  ['00-env', 'Môi trường kiểm thử'],
  ['10-license', 'Bản quyền & kích hoạt'],
  ['20-setup', 'Chuẩn bị giải'],
  ['30-connect', 'Kết nối điện thoại giám định'],
  ['40-dk', 'Thi đấu Đối kháng'],
  ['41-quyen', 'Thi đấu Quyền'],
  ['42-vonhac', 'Thi đấu Võ nhạc'],
  ['50-after', 'Sau giải: kết quả, báo cáo, xuất'],
  ['60-backup', 'Sao lưu & khôi phục'],
  ['70-sync', 'Đồng bộ LAN'],
  ['80-admin', 'Quản trị khách hàng & lệnh từ xa'],
  ['85-portal', 'Cổng khách hàng'],
  ['86-registration', 'Đăng ký giải trực tuyến & kết quả công khai'],
  ['90-security', 'Bảo mật & phân quyền'],
  ['95-deploy', 'Triển khai production'],
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderChecklist(report) {
  const data = JSON.stringify({ ...report, areas: AREAS }).replace(/</g, '\\u003c');
  const runId = esc(report.startedAt);
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Checklist kiểm thử</title>
<style>
:root{--bg:#f6f7f9;--panel:#fff;--ink:#16181d;--muted:#5d6472;--line:#e3e6eb;--chip:#eef0f4;
--pass:#1f8a4c;--pass-bg:#e6f4ec;--fail:#c7372f;--fail-bg:#fbe9e7;--skip:#8a6d1f;--skip-bg:#fbf3dc;--todo:#5d6472;--todo-bg:#eef0f4;--accent:#2457c5;--accent-bg:#e8eefb;--shadow:0 1px 2px rgba(16,24,40,.06)}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0f1115;--panel:#171a21;--ink:#e7e9ee;--muted:#9aa1ad;--line:#2a2f3a;--chip:#232833;
--pass:#4cc38a;--pass-bg:#15291f;--fail:#ff7b72;--fail-bg:#33191a;--skip:#e3b341;--skip-bg:#2e2615;--todo:#9aa1ad;--todo-bg:#232833;--accent:#7aa2ff;--accent-bg:#1b2440;--shadow:none}}
:root[data-theme="dark"]{--bg:#0f1115;--panel:#171a21;--ink:#e7e9ee;--muted:#9aa1ad;--line:#2a2f3a;--chip:#232833;
--pass:#4cc38a;--pass-bg:#15291f;--fail:#ff7b72;--fail-bg:#33191a;--skip:#e3b341;--skip-bg:#2e2615;--todo:#9aa1ad;--todo-bg:#232833;--accent:#7aa2ff;--accent-bg:#1b2440;--shadow:none}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{position:sticky;top:0;z-index:5;background:var(--panel);border-bottom:1px solid var(--line);box-shadow:var(--shadow)}
.wrap{max-width:1180px;margin:0 auto;padding:0 16px}
.top{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 0 8px}
h1{font-size:18px;margin:0;font-weight:650}
.meta{color:var(--muted);font-size:12px}
.spacer{flex:1}
button,select,input[type=search]{font:inherit;color:inherit;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:6px 10px}
button{cursor:pointer}button:hover{border-color:var(--accent)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;padding:4px 0 10px}
.stat{border:1px solid var(--line);border-radius:10px;padding:8px 10px}
.stat b{display:block;font-size:20px;font-variant-numeric:tabular-nums}
.stat span{color:var(--muted);font-size:12px}
.bar{height:6px;border-radius:4px;background:var(--chip);overflow:hidden;display:flex;margin-top:6px}
.bar i{display:block;height:100%}
.filters{display:flex;gap:8px;flex-wrap:wrap;padding-bottom:10px}
.filters input[type=search]{flex:1;min-width:180px}
main{padding:16px 0 60px}
details.area{background:var(--panel);border:1px solid var(--line);border-radius:12px;margin-bottom:12px;box-shadow:var(--shadow)}
details.area>summary{list-style:none;cursor:pointer;padding:12px 14px;display:flex;align-items:center;gap:10px;font-weight:600}
details.area>summary::-webkit-details-marker{display:none}
.caret{transition:transform .15s;color:var(--muted)}details[open]>summary .caret{transform:rotate(90deg)}
.counts{margin-left:auto;display:flex;gap:6px;font-weight:500}
.pill{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 8px;font-size:12px;white-space:nowrap}
.p-pass{background:var(--pass-bg);color:var(--pass)}.p-fail{background:var(--fail-bg);color:var(--fail)}.p-skip{background:var(--skip-bg);color:var(--skip)}.p-todo{background:var(--todo-bg);color:var(--todo)}
.p-auto{background:var(--accent-bg);color:var(--accent)}.p-manual{background:var(--chip);color:var(--muted)}
.p-err{background:var(--fail-bg);color:var(--fail)}.p-happy{background:var(--pass-bg);color:var(--pass)}
table{width:100%;border-collapse:collapse}
td{border-top:1px solid var(--line);padding:9px 12px;vertical-align:top}
td.id{width:96px;font:12px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--muted);white-space:nowrap}
td.st{width:200px}
.title{font-weight:550}
.tags{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}
.more{margin-top:6px;color:var(--muted);font-size:13px}
.more ol{margin:4px 0 4px 18px;padding:0}
.detail{margin-top:6px;font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--fail);overflow-wrap:anywhere}
.detail.ok{color:var(--muted)}
textarea{width:100%;min-height:32px;height:32px;margin-top:6px;font:inherit;font-size:13px;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:6px 8px;resize:vertical}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.seg button{border:0;border-radius:0;padding:4px 8px;font-size:12px;background:transparent;white-space:nowrap}
.seg button+button{border-left:1px solid var(--line)}
.seg button.on.v-pass{background:var(--pass-bg);color:var(--pass)}.seg button.on.v-fail{background:var(--fail-bg);color:var(--fail)}.seg button.on.v-skip{background:var(--skip-bg);color:var(--skip)}
.auto-st{display:flex;flex-direction:column;gap:6px;align-items:flex-start}
.hide{display:none!important}
.empty{color:var(--muted);padding:14px}
@media (max-width:720px){header{position:static}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}td.id{display:none}td.st{width:auto}table,tbody,tr,td{display:block;width:100%;min-width:0}td{border-top:0;padding:8px 12px}tr{border-top:1px solid var(--line)}.counts{display:none}.more,.title{overflow-wrap:anywhere}.filters select,.filters button{flex:1 1 45%}}
@media print{header{position:static}.filters,button{display:none}details.area{break-inside:avoid}}
</style>
</head>
<body>
<header><div class="wrap">
  <div class="top">
    <h1>Checklist kiểm thử toàn luồng</h1>
    <span class="meta" id="meta"></span>
    <span class="spacer"></span>
    <button id="exp">Xuất kết quả (CSV)</button>
    <button id="theme" title="Đổi giao diện sáng/tối">◐</button>
  </div>
  <div class="stats" id="stats"></div>
  <div class="filters">
    <input type="search" id="q" placeholder="Tìm theo mã, tiêu đề, bước…">
    <select id="fType"><option value="">Tự động + thủ công</option><option value="auto">Chỉ tự động</option><option value="manual">Chỉ thủ công</option></select>
    <select id="fKind"><option value="">Happy + lỗi</option><option value="happy">Happy case</option><option value="error">Case lỗi</option></select>
    <select id="fSt"><option value="">Mọi trạng thái</option><option value="fail">Lỗi</option><option value="todo">Chưa kiểm</option><option value="pass">Đạt</option><option value="skip">Bỏ qua</option></select>
    <select id="fPri"><option value="">Mọi mức ưu tiên</option><option>P0</option><option>P1</option><option>P2</option></select>
    <button id="openAll">Mở/đóng tất cả</button>
  </div>
</div></header>
<main class="wrap" id="list"></main>
<script>
const R = ${data};
const KEY = 'e2e-checklist:' + ${JSON.stringify(runId)};
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) {} };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ST = { pass: 'Đạt', fail: 'Lỗi', skip: 'Bỏ qua', todo: 'Chưa kiểm' };
const cases = [
  ...R.results.map((r) => ({ ...r, type: 'auto' })),
  ...R.manual.map((m) => ({ kind: 'happy', priority: 'P1', ...m, type: 'manual' })),
];
const statusOf = (c) => c.type === 'auto' ? c.status : (saved[c.id]?.status || 'todo');
const areaName = Object.fromEntries(R.areas);
const order = R.areas.map((a) => a[0]);
const areas = [...new Set(cases.map((c) => c.area || '00-env'))].sort((a, b) => (order.indexOf(a) + 99 * (order.indexOf(a) < 0)) - (order.indexOf(b) + 99 * (order.indexOf(b) < 0)));

document.getElementById('meta').textContent = 'Chạy lúc ' + new Date(R.startedAt).toLocaleString('vi-VN') + ' · ' + R.env.BE_URL;

function row(c) {
  const st = statusOf(c);
  const steps = (c.steps || []).length ? '<ol>' + c.steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' : '';
  const exp = c.expected ? '<div><b>Mong đợi:</b> ' + esc(c.expected) + '</div>' : '';
  const tool = c.tool ? '<span class="pill p-manual">' + esc(c.tool) + '</span>' : '';
  const more = (steps || exp) ? '<div class="more">' + steps + exp + '</div>' : '';
  const detail = c.type === 'auto' && c.detail ? '<div class="detail ' + (st === 'fail' ? '' : 'ok') + '">' + esc(c.detail) + '</div>' : '';
  const note = saved[c.id]?.note || '';
  const stCell = c.type === 'auto'
    ? '<div class="auto-st"><span class="pill p-' + st + '">' + ST[st] + '</span>' + (c.durationMs != null ? '<span class="meta">' + (c.durationMs / 1000).toFixed(1) + ' giây</span>' : '') +
      '<div class="seg" data-id="' + esc(c.id) + '" title="Xác nhận lại bằng tay (tuỳ chọn)">' + ['pass', 'fail'].map((v) => '<button class="v-' + v + (saved[c.id]?.status === v ? ' on' : '') + '" data-v="' + v + '">' + (v === 'pass' ? '✓' : '✗') + '</button>').join('') + '</div></div>'
    : '<div class="seg" data-id="' + esc(c.id) + '">' + ['pass', 'fail', 'skip'].map((v) => '<button class="v-' + v + (st === v ? ' on' : '') + '" data-v="' + v + '">' + ST[v] + '</button>').join('') + '</div>';
  return '<tr data-id="' + esc(c.id) + '"><td class="id">' + esc(c.id) + '</td><td><div class="title">' + esc(c.title) + '</div><div class="tags">' +
    '<span class="pill ' + (c.type === 'auto' ? 'p-auto">Tự động' : 'p-manual">Thủ công') + '</span>' +
    '<span class="pill ' + (c.kind === 'error' ? 'p-err">Case lỗi' : 'p-happy">Happy case') + '</span>' +
    '<span class="pill p-manual">' + esc(c.priority || 'P1') + '</span>' + tool + '</div>' + more + detail +
    '<textarea placeholder="Ghi chú / bằng chứng…" data-note="' + esc(c.id) + '">' + esc(note) + '</textarea></td><td class="st">' + stCell + '</td></tr>';
}

function render() {
  const q = document.getElementById('q').value.trim().toLowerCase();
  const fT = document.getElementById('fType').value, fK = document.getElementById('fKind').value;
  const fS = document.getElementById('fSt').value, fP = document.getElementById('fPri').value;
  const vis = (c) => (!fT || c.type === fT) && (!fK || c.kind === fK) && (!fS || statusOf(c) === fS) && (!fP || (c.priority || 'P1') === fP) &&
    (!q || [c.id, c.title, c.expected, ...(c.steps || []), c.detail, c.tool].join(' ').toLowerCase().includes(q));
  const openNow = new Set([...document.querySelectorAll('details.area[open]')].map((d) => d.dataset.area));
  const first = !document.querySelector('details.area');
  let html = '';
  for (const a of areas) {
    const all = cases.filter((c) => (c.area || '00-env') === a);
    const list = all.filter(vis);
    if (!list.length) continue;
    const n = (s) => all.filter((c) => statusOf(c) === s).length;
    const open = first ? (n('fail') > 0 || all.some((c) => c.type === 'manual')) : openNow.has(a) || !!q;
    html += '<details class="area" data-area="' + a + '"' + (open ? ' open' : '') + '><summary><span class="caret">▸</span>' + esc(areaName[a] || a) +
      '<span class="meta">' + all.length + ' case</span><span class="counts">' +
      (n('pass') ? '<span class="pill p-pass">' + n('pass') + ' đạt</span>' : '') + (n('fail') ? '<span class="pill p-fail">' + n('fail') + ' lỗi</span>' : '') +
      (n('todo') ? '<span class="pill p-todo">' + n('todo') + ' chưa kiểm</span>' : '') + (n('skip') ? '<span class="pill p-skip">' + n('skip') + ' bỏ qua</span>' : '') +
      '</span></summary><table>' + list.map(row).join('') + '</table></details>';
  }
  document.getElementById('list').innerHTML = html || '<div class="empty">Không có case nào khớp bộ lọc.</div>';
  stats();
}

function stats() {
  const by = (t) => cases.filter((c) => !t || c.type === t);
  const cnt = (arr, s) => arr.filter((c) => statusOf(c) === s).length;
  const auto = by('auto'), man = by('manual'), all = by();
  const bar = (arr) => { const t = arr.length || 1; return '<div class="bar">' + [['pass','var(--pass)'],['fail','var(--fail)'],['skip','var(--skip)']].map(([s, col]) => '<i style="width:' + (100 * cnt(arr, s) / t) + '%;background:' + col + '"></i>').join('') + '</div>'; };
  const card = (label, arr, extra) => '<div class="stat"><b>' + cnt(arr, 'pass') + '/' + arr.length + '</b><span>' + label + (extra || '') + '</span>' + bar(arr) + '</div>';
  document.getElementById('stats').innerHTML =
    card('Tổng đạt', all) +
    card('Tự động đạt', auto, cnt(auto, 'fail') ? ' · <b style="display:inline;font-size:12px;color:var(--fail)">' + cnt(auto, 'fail') + ' lỗi</b>' : '') +
    card('Thủ công đạt', man, ' · ' + cnt(man, 'todo') + ' chưa kiểm') +
    card('Case lỗi (negative) đạt', all.filter((c) => c.kind === 'error')) +
    card('P0 đạt', all.filter((c) => (c.priority || 'P1') === 'P0'));
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('.seg button');
  if (!b) return;
  const id = b.parentElement.dataset.id;
  const cur = saved[id]?.status;
  saved[id] = { ...(saved[id] || {}), status: cur === b.dataset.v ? undefined : b.dataset.v, at: new Date().toISOString() };
  save(); render();
});
document.addEventListener('input', (e) => {
  const id = e.target.dataset?.note;
  if (!id) return;
  saved[id] = { ...(saved[id] || {}), note: e.target.value };
  save();
});
['q', 'fType', 'fKind', 'fSt', 'fPri'].forEach((id) => document.getElementById(id).addEventListener('input', render));
document.getElementById('openAll').onclick = () => {
  const ds = [...document.querySelectorAll('details.area')];
  const anyClosed = ds.some((d) => !d.open);
  ds.forEach((d) => (d.open = anyClosed));
};
document.getElementById('theme').onclick = () => {
  const r = document.documentElement;
  const dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  r.dataset.theme = dark ? 'light' : 'dark';
};
document.getElementById('exp').onclick = () => {
  const rows = [['Mã', 'Nhóm', 'Tiêu đề', 'Loại', 'Kiểu case', 'Ưu tiên', 'Trạng thái', 'Xác nhận tay', 'Chi tiết tự động', 'Ghi chú']];
  for (const c of cases) rows.push([c.id, areaName[c.area] || c.area, c.title, c.type === 'auto' ? 'Tự động' : 'Thủ công', c.kind === 'error' ? 'Lỗi' : 'Happy', c.priority || 'P1',
    ST[statusOf(c)], saved[c.id]?.status ? ST[saved[c.id].status] : '', c.detail || '', saved[c.id]?.note || '']);
  const csv = '\\ufeff' + rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'ket-qua-kiem-thu.csv';
  a.click();
};
render();
</script>
</body>
</html>`;
}
