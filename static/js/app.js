/* ================= Konspekt-manager — frontend ================= */
"use strict";
const $ = (s, p = document) => p.querySelector(s);
const $$ = (s, p = document) => [...p.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function api(url, opts = {}) {
  if (opts.json) {
    opts.method = opts.method || "POST";
    opts.headers = { "Content-Type": "application/json" };
    opts.body = JSON.stringify(opts.json);
  }
  const r = await fetch(url, opts);
  if (!r.ok) {
    let msg = "Ошибка сервера";
    try { msg = (await r.json()).error || msg; } catch (e) {}
    throw new Error(msg);
  }
  return r.json();
}
const fmtDate = s => s ? s.slice(0, 16) : "—";
const plural = (n, f) => { const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? f[2] : b > 1 && b < 5 ? f[1] : b === 1 ? f[0] : f[2]; };

/* ---------------- состояние ---------------- */
const state = {
  view: "tree", sort: "date",
  notebook: null, tree: null, page: null,
  mode: "scroll", bookPages: [], bookIdx: 0,
};
const PASTEL = ["#fff3a0", "#d6f5c2", "#ffd6e7", "#cfe9ff", "#e6d9ff", "#ffe3c2"];
const BRIGHT = ["#ffd400", "#7CFC00", "#ff69b4", "#00cfff", "#b388ff", "#ff5252"];
const CELL = ["transparent", "#fff3a0", "#d6f5c2", "#cfe9ff", "#ffd6e7", "#e0e0e0"];
const ICONS = ["📘","📕","📗","📙","📓","📔","📒","🧮","📐","⚗️","🧪","🧬","🌍","🏛️","💻","🎨","🎵","🧠","✏️","🔭"];
const COLORS = ["#e5484d","#f76b15","#ffb703","#2f9e6e","#00a3c4","#3d6bff","#8b5cf6","#ec4899"];

/* ---------------- тосты ---------------- */
function toast(msg, { type = "info", action = null, timeout = 4200 } = {}) {
  const t = document.createElement("div");
  t.className = "toast " + type;
  t.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement("button");
    b.textContent = action.label;
    b.onclick = () => { kill(); action.fn(); };
    t.appendChild(b);
  }
  const bar = document.createElement("i");
  bar.className = "bar"; bar.style.animationDuration = timeout + "ms";
  t.appendChild(bar);
  $("#toasts").appendChild(t);
  const kill = () => { t.style.opacity = "0"; t.style.transform = "translateX(30px)";
    setTimeout(() => t.remove(), 220); };
  setTimeout(kill, timeout);
}

/* ---------------- модалки ---------------- */
let activeModal = null, modalResolve = null;
function openModal(el) { activeModal = el; el.classList.add("open"); }
function closeModal(val = null) {
  if (!activeModal) return;
  activeModal.classList.remove("open"); activeModal = null;
  const r = modalResolve; modalResolve = null;
  if (r) r(val);
}
document.addEventListener("click", e => {
  if (e.target.classList && e.target.classList.contains("modal")) closeModal();
  if (e.target.closest && e.target.closest("[data-close]")) closeModal();
});
function askText(title, value = "", ph = "") {
  $("#mi-title").textContent = title;
  const f = $("#mi-field"); f.value = value; f.placeholder = ph;
  openModal($("#modal-input"));
  setTimeout(() => { f.focus(); f.select(); }, 40);
  return new Promise(r => modalResolve = r);
}
$("#mi-ok").onclick = () => closeModal($("#mi-field").value.trim() || null);
$("#mi-field").addEventListener("keydown", e => { if (e.key === "Enter") $("#mi-ok").click(); });
function askConfirm(text) {
  $("#mc-text").textContent = text;
  openModal($("#modal-confirm"));
  return new Promise(r => modalResolve = r);
}
$("#mc-ok").onclick = () => closeModal(true);
let tblRows = 3, tblCols = 3;
function askTable() {
  tblRows = 3; tblCols = 3;
  $("#mt-rows").textContent = tblRows; $("#mt-cols").textContent = tblCols;
  openModal($("#modal-table"));
  return new Promise(r => modalResolve = r);
}
$$(".st-btn").forEach(b => b.onclick = () => {
  const d = +b.dataset.d;
  if (b.dataset.k === "rows") tblRows = Math.min(12, Math.max(1, tblRows + d));
  else tblCols = Math.min(8, Math.max(1, tblCols + d));
  $("#mt-rows").textContent = tblRows; $("#mt-cols").textContent = tblCols;
});
$("#mt-ok").onclick = () => closeModal({ rows: tblRows, cols: tblCols });
async function askMove(title, sections, { allowRoot = false, exclude = new Set() } = {}) {
  $("#mm-title").textContent = title;
  const sel = $("#mm-select"); sel.innerHTML = "";
  if (allowRoot) sel.appendChild(new Option("📓 В корень блокнота", ""));
  const groups = {};
  for (const s of sections) {
    if (exclude.has(s.id)) continue;
    const g = groups[s.notebook_id] ||= (() => {
      const og = document.createElement("optgroup");
      og.label = `${s.nb_icon} ${s.nb_name}`; sel.appendChild(og); return og;
    })();
    g.appendChild(new Option("📁 " + s.name, s.id));
  }
  openModal($("#modal-move"));
  const v = await new Promise(r => modalResolve = r);
  return v === null ? null : (v === "" ? null : parseInt(v, 10));
}
$("#mm-ok").onclick = () => closeModal($("#mm-select").value);

/* ---------------- тема / панель ---------------- */
$("#btn-theme").onclick = () => {
  const dark = document.body.classList.toggle("theme-dark");
  document.body.classList.toggle("theme-light", !dark);
  $("#btn-theme").textContent = dark ? "☀️" : "🌙";
  localStorage.setItem("km_theme", dark ? "dark" : "light");
};
if (localStorage.getItem("km_theme") === "dark") $("#btn-theme").click();
const setSidebar = closed => {
  document.body.classList.toggle("sb-closed", closed);
  localStorage.setItem("km_sb", closed ? "1" : "0");
};
$("#btn-collapse").onclick = () => setSidebar(true);
$("#btn-expand").onclick = () => setSidebar(false);
$("#sb-backdrop").onclick = () => setSidebar(true);
if (localStorage.getItem("km_sb") === "1" || innerWidth <= 900) setSidebar(true);

/* ---------------- дерево ---------------- */
async function loadNotebooks() {
  const nbs = await api("/api/notebooks");
  const list = $("#notebook-list");
  list.innerHTML = "";
  if (!nbs.length) list.innerHTML = `<div class="empty-hint">Пока пусто. Создай блокнот кнопкой ＋</div>`;
  nbs.forEach((nb, i) => {
    const el = renderNotebook(nb);
    el.style.animationDelay = (i * 45) + "ms";
    list.appendChild(el);
  });
  return nbs;
}
function renderNotebook(nb) {
  const item = document.createElement("div");
  item.className = "nb-item"; item.dataset.nb = nb.id;
  item.innerHTML = `
    <div class="nb-head" style="--nbc:${esc(nb.color)}">
      <span class="caret">▶</span><span>${esc(nb.icon)}</span>
      <span class="name">${esc(nb.name)}</span>
      <span class="row-actions">
        <button data-a="addsec" title="Новый раздел">＋</button>
        <button data-a="edit" title="Изменить блокнот">✎</button>
        <button data-a="del" title="Удалить">🗑</button>
      </span>
    </div><div class="nb-body"></div>`;
  $(".nb-head", item).addEventListener("click", async e => {
    const a = e.target.dataset?.a;
    if (a === "addsec") { e.stopPropagation(); await addSectionUI(nb.id, null); return; }
    if (a === "edit") { e.stopPropagation(); openNotebookModal(nb); return; }
    if (a === "del") { e.stopPropagation(); await deleteNotebookUI(nb); return; }
    const open = item.classList.toggle("open");
    if (open && !item._loaded) { await openNotebook(nb, item); item._loaded = true; }
  });
  return item;
}
async function openNotebook(nb, item) {
  state.notebook = nb;
  const data = await api(`/api/notebooks/${nb.id}/tree`);
  state.tree = data;
  const body = $(".nb-body", item);
  body.innerHTML = "";
  const byParent = {};
  data.sections.forEach(s => (byParent[s.parent_id] ||= []).push(s));
  const roots = data.sections.filter(s => !s.parent_id);
  for (const s of roots) body.appendChild(renderSection(s, byParent, data.pages));
  if (!data.sections.length) body.innerHTML = `<div class="empty-hint">Нет разделов — нажми ＋</div>`;
  markActivePage();
}
function renderSection(sec, byParent, pagesBySec) {
  const item = document.createElement("div");
  item.className = "sec-item"; item.dataset.sec = sec.id;
  const kids = byParent[sec.id] || [];
  item.innerHTML = `
    <div class="sec-row">
      <span class="caret">${kids.length ? "▶" : "·"}</span><span>📁</span>
      <span class="name" style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(sec.name)}</span>
      <span class="row-actions">
        <button data-a="addsub" title="Вложенный раздел">＋</button>
        <button data-a="addpg" title="Новый конспект">📝</button>
        <button data-a="rename" title="Переименовать">✎</button>
        <button data-a="move" title="Переместить">⇄</button>
        <button data-a="del" title="Удалить">🗑</button>
      </span>
    </div><div class="sec-children"></div>`;
  const children = $(".sec-children", item);
  for (const k of kids) children.appendChild(renderSection(k, byParent, pagesBySec));
  for (const pg of (pagesBySec[sec.id] || [])) children.appendChild(renderPage(pg, { draggable: true, secId: sec.id }));
  if (!(pagesBySec[sec.id] || []).length && !kids.length)
    children.innerHTML = `<div class="empty-hint">пусто</div>`;
  const row = $(".sec-row", item);
  row.addEventListener("click", async e => {
    const a = e.target.dataset?.a;
    if (a === "addsub") { e.stopPropagation(); await addSectionUI(state.notebook.id, sec.id); item.classList.add("open"); return; }
    if (a === "addpg") { e.stopPropagation(); await addPageUI(sec.id); return; }
    if (a === "rename") { e.stopPropagation(); await renameSectionUI(sec); return; }
    if (a === "move") { e.stopPropagation(); await moveSectionUI(sec); return; }
    if (a === "del") { e.stopPropagation(); await deleteSectionUI(sec); return; }
    item.classList.toggle("open");
  });
  row.addEventListener("dragover", e => {
    if (dragPid == null) return;
    e.preventDefault(); row.classList.add("drop-target");
  });
  row.addEventListener("dragleave", () => row.classList.remove("drop-target"));
  row.addEventListener("drop", async e => {
    if (dragPid == null) return;
    e.preventDefault(); row.classList.remove("drop-target");
    await api(`/api/pages/${dragPid}/reorder`, { json: { section_id: sec.id, before_id: null } });
    await refreshTreeKeepOpen();
    toast("Конспект перемещён в «" + sec.name + "»", { type: "success", timeout: 2200 });
  });
  return item;
}
function renderPage(pg, { draggable = false, secId = null, badge = null } = {}) {
  const row = document.createElement("div");
  row.className = "pg-row"; row.dataset.page = pg.id;
  row.draggable = draggable;
  row.innerHTML = `<span>${pg.is_favorite ? "⭐" : "📄"}</span>
    <span class="name" style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(pg.title)}</span>
    ${badge ? `<span class="list-badge">${esc(badge)}</span>` : ""}
    <span class="row-actions">
      <button data-a="rename" title="Переименовать">✎</button>
      <button data-a="move" title="Переместить">⇄</button>
      <button data-a="del" title="Удалить">🗑</button>
    </span>`;
  row.addEventListener("click", async e => {
    const a = e.target.dataset?.a;
    if (a === "rename") { e.stopPropagation(); await renamePageUI(pg); return; }
    if (a === "move") { e.stopPropagation(); await movePageUI(pg); return; }
    if (a === "del") { e.stopPropagation(); await deletePageUI(pg); return; }
    await openPage(pg.id);
    if (innerWidth <= 900) setSidebar(true);
  });
  if (draggable) {
    row.addEventListener("dragstart", e => {
      dragPid = pg.id; dragSec = secId;
      row.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", String(pg.id));
    });
    row.addEventListener("dragend", () => {
      dragPid = null; row.classList.remove("dragging");
      $$(".drop-above,.drop-below").forEach(x => x.classList.remove("drop-above", "drop-below"));
    });
    row.addEventListener("dragover", e => {
      if (dragPid == null || dragPid === pg.id) return;
      e.preventDefault(); e.stopPropagation();
      const above = e.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2;
      row.classList.toggle("drop-above", above);
      row.classList.toggle("drop-below", !above);
    });
    row.addEventListener("dragleave", () => row.classList.remove("drop-above", "drop-below"));
    row.addEventListener("drop", async e => {
      if (dragPid == null || dragPid === pg.id) return;
      e.preventDefault(); e.stopPropagation();
      const above = row.classList.contains("drop-above");
      row.classList.remove("drop-above", "drop-below");
      const list = state.tree?.pages?.[secId] || [];
      const idx = list.findIndex(p => p.id === pg.id);
      const before = above ? pg.id : (list[idx + 1]?.id ?? null);
      await api(`/api/pages/${dragPid}/reorder`, { json: { section_id: secId, before_id: before } });
      await refreshTreeKeepOpen();
    });
  }
  return row;
}
let dragPid = null, dragSec = null;
function markActivePage() {
  $$(".pg-row").forEach(r => r.classList.toggle("active", state.page && r.dataset.page == state.page.id));
}
async function refreshTreeKeepOpen() {
  if (state.view !== "tree") { await renderListView(); return; }
  const openIds = $$(".nb-item.open").map(el => el.dataset.nb);
  const secOpen = $$(".sec-item.open").map(el => el.dataset.sec);
  const nbs = await loadNotebooks();
  for (const id of openIds) {
    const item = $(`.nb-item[data-nb="${id}"]`);
    const nb = nbs.find(n => String(n.id) === id);
    if (item && nb) { await openNotebook(nb, item); item.classList.add("open"); item._loaded = true; }
  }
  secOpen.forEach(sid => $(`.sec-item[data-sec="${sid}"]`)?.classList.add("open"));
  markActivePage();
}

/* ---------------- виды: избранное / недавние ---------------- */
$$(".sb-views button").forEach(b => b.onclick = async () => {
  state.view = b.dataset.view;
  $$(".sb-views button").forEach(x => x.classList.toggle("on", x === b));
  $("#list-sort").classList.toggle("hidden", state.view === "tree");
  $("#btn-add-notebook").classList.toggle("hidden", state.view !== "tree");
  if (state.view === "tree") await refreshTreeKeepOpen();
  else await renderListView();
});
$("#list-sort").onchange = e => { state.sort = e.target.value; renderListView(); };
async function renderListView() {
  const list = $("#notebook-list");
  const data = await api(state.view === "fav" ? "/api/favorites" : "/api/recent");
  data.sort(state.sort === "name"
    ? (a, b) => a.title.localeCompare(b.title, "ru")
    : (a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
  list.innerHTML = "";
  if (!data.length) {
    list.innerHTML = `<div class="empty-hint">${state.view === "fav"
      ? "Избранного пока нет — отмечай конспекты звёздочкой ☆"
      : "Пока нет конспектов"}</div>`;
    return;
  }
  data.forEach((p, i) => {
    const row = renderPage(p, { badge: `${p.nb_icon} ${p.sec_name}` });
    row.style.animationDelay = (i * 30) + "ms";
    row.classList.add("nb-item");
    list.appendChild(row);
  });
  markActivePage();
}

/* ---------------- CRUD ---------------- */
async function addSectionUI(nbId, parentId) {
  const name = await askText("Новый раздел", "", "Например, Фонетика");
  if (!name) return;
  await api("/api/sections", { json: { notebook_id: nbId, name, parent_id: parentId } });
  await refreshTreeKeepOpen();
  toast("Раздел создан", { type: "success", timeout: 2200 });
}
async function renameSectionUI(sec) {
  const name = await askText("Переименовать раздел", sec.name);
  if (!name) return;
  await api(`/api/sections/${sec.id}`, { method: "PATCH", json: { name } });
  await refreshTreeKeepOpen();
}
async function moveSectionUI(sec) {
  const all = await api("/api/sections");
  const same = all.filter(s => s.notebook_id === state.notebook.id);
  const excl = new Set([sec.id]);
  let grew = true;
  while (grew) { grew = false;
    for (const s of same) if (s.parent_id && excl.has(s.parent_id) && !excl.has(s.id)) { excl.add(s.id); grew = true; } }
  const pid = await askMove("Переместить раздел «" + sec.name + "»", same, { allowRoot: true, exclude: excl });
  if (pid === undefined) return;
  try {
    await api(`/api/sections/${sec.id}`, { method: "PATCH", json: { parent_id: pid } });
    await refreshTreeKeepOpen();
  } catch (e) { toast(e.message, { type: "error" }); }
}
async function addPageUI(sectionId) {
  const title = await askText("Новый конспект", "", "Например, Ударения");
  if (title === null) return;
  const r = await api("/api/pages", { json: { section_id: sectionId, title: title || "Без названия" } });
  await refreshTreeKeepOpen();
  await openPage(r.id);
}
async function renamePageUI(pg) {
  const title = await askText("Переименовать конспект", pg.title);
  if (!title) return;
  await api(`/api/pages/${pg.id}`, { method: "PATCH", json: { title } });
  if (state.page?.id === pg.id) $("#page-title").value = title;
  await refreshTreeKeepOpen();
}
async function movePageUI(pg) {
  const all = await api("/api/sections");
  const sid = await askMove("Переместить конспект «" + pg.title + "»", all);
  if (!sid) return;
  await api(`/api/pages/${pg.id}/move`, { json: { section_id: sid } });
  await refreshTreeKeepOpen();
  toast("Конспект перемещён", { type: "success", timeout: 2200 });
}
async function deleteNotebookUI(nb) {
  if (!await askConfirm(`Блокнот «${nb.name}» со всеми разделами и конспектами попадёт в корзину.`)) return;
  clearTimeout(saveTimer); dirty = false;
  const r = await api(`/api/notebooks/${nb.id}`, { method: "DELETE" });
  if (state.notebook?.id === nb.id) closeEditor();
  await refreshTreeKeepOpen(); refreshTrashCount();
  if (!state.page) await openLastOrFirst();
  toast(`Блокнот «${nb.name}» удалён`, { type: "info", timeout: 8000,
    action: { label: "Вернуть", fn: () => restoreFrom(r.trash_id) } });
}
async function deleteSectionUI(sec) {
  if (!await askConfirm(`Раздел «${sec.name}» со всем содержимым попадёт в корзину.`)) return;
  clearTimeout(saveTimer); dirty = false;
  const r = await api(`/api/sections/${sec.id}`, { method: "DELETE" });
  if (state.page) {
    const alive = await fetch(`/api/pages/${state.page.id}`);
    if (!alive.ok) closeEditor();
  }
  await refreshTreeKeepOpen(); refreshTrashCount();
  if (!state.page) await openLastOrFirst();
  toast(`Раздел «${sec.name}» удалён`, { type: "info", timeout: 8000,
    action: { label: "Вернуть", fn: () => restoreFrom(r.trash_id) } });
}
async function deletePageUI(pg) {
  if (!await askConfirm(`Конспект «${pg.title}» попадёт в корзину.`)) return;
  clearTimeout(saveTimer); dirty = false;
  const r = await api(`/api/pages/${pg.id}`, { method: "DELETE" });
  if (state.page?.id === pg.id) closeEditor();
  await refreshTreeKeepOpen(); refreshTrashCount();
  if (!state.page) await openLastOrFirst();
  toast(`Конспект «${pg.title}» удалён`, { type: "info", timeout: 8000,
    action: { label: "Вернуть", fn: () => restoreFrom(r.trash_id) } });
}

/* ---------------- корзина ---------------- */
async function refreshTrashCount() {
  const t = await api("/api/trash");
  const b = $("#trash-count");
  b.textContent = t.length;
  b.classList.toggle("hidden", !t.length);
}
async function openTrash() {
  $("#trash-drawer").classList.add("open");
  $("#trash-backdrop").classList.add("open");
  const items = await api("/api/trash");
  const box = $("#trash-list");
  box.innerHTML = items.length ? "" : `<div class="empty-hint" style="color:var(--muted)">Корзина пуста 🎉</div>`;
  const icons = { notebook: "📚", section: "📁", page: "📄" };
  const names = { notebook: "Блокнот", section: "Раздел", page: "Конспект" };
  for (const it of items) {
    const d = document.createElement("div");
    d.className = "trash-item";
    d.innerHTML = `<b>${icons[it.kind]} ${esc(it.title)}</b>
      <small>${names[it.kind]} · удалён ${fmtDate(it.deleted_at)}</small>
      <div class="ti-actions"><button class="ti-restore">↩ Вернуть</button>
      <button class="ti-purge">✕ Навсегда</button></div>`;
    $(".ti-restore", d).onclick = () => restoreFrom(it.id);
    $(".ti-purge", d).onclick = async () => {
      await api(`/api/trash/${it.id}`, { method: "DELETE" });
      openTrash(); refreshTrashCount();
    };
    box.appendChild(d);
  }
}
function closeTrash() {
  $("#trash-drawer").classList.remove("open");
  $("#trash-backdrop").classList.remove("open");
}
$("#btn-trash").onclick = openTrash;
$("#btn-trash-close").onclick = closeTrash;
$("#trash-backdrop").onclick = closeTrash;
async function restoreFrom(tid) {
  if (tid == null) return;
  try {
    const r = await api(`/api/restore/${tid}`, { method: "POST" });
    await refreshTreeKeepOpen(); refreshTrashCount();
    if ($("#trash-drawer").classList.contains("open")) openTrash();
    if (r.page_id && !state.page) await openPage(r.page_id);
    toast("Восстановлено ✓", { type: "success" });
  } catch (e) { toast(e.message, { type: "error" }); }
}

/* ---------------- модалка блокнота ---------------- */
let editingNb = null, selIcon = ICONS[0], selColor = COLORS[5];
function buildNbPickers() {
  const ig = $("#nb-icons"); ig.innerHTML = "";
  ICONS.forEach(i => {
    const b = document.createElement("button");
    b.className = "icon-btn"; b.textContent = i;
    b.onclick = () => { selIcon = i; paintNbPickers(); };
    b.dataset.icon = i; ig.appendChild(b);
  });
  const cg = $("#nb-colors"); cg.innerHTML = "";
  COLORS.forEach(c => {
    const b = document.createElement("button");
    b.className = "color-btn"; b.style.background = c; b.dataset.color = c;
    b.onclick = () => { selColor = c; paintNbPickers(); };
    cg.appendChild(b);
  });
}
function paintNbPickers() {
  $$("#nb-icons .icon-btn").forEach(b => b.classList.toggle("sel", b.dataset.icon === selIcon));
  $$("#nb-colors .color-btn").forEach(b => b.classList.toggle("sel", b.dataset.color === selColor));
}
function openNotebookModal(nb) {
  editingNb = nb;
  $("#mn-title").textContent = nb ? "Изменить блокнот" : "Новый блокнот";
  $("#mn-ok").textContent = nb ? "Сохранить" : "Создать";
  $("#m-name").value = nb ? nb.name : "";
  selIcon = nb ? nb.icon : ICONS[0];
  selColor = nb && COLORS.includes(nb.color) ? nb.color : (nb ? nb.color : COLORS[5]);
  paintNbPickers();
  openModal($("#modal-notebook"));
  setTimeout(() => $("#m-name").focus(), 40);
}
$("#btn-add-notebook").onclick = () => openNotebookModal(null);
$("#btn-empty-create").onclick = () => openNotebookModal(null);
$("#m-name").addEventListener("keydown", e => { if (e.key === "Enter") $("#mn-ok").click(); });
$("#mn-ok").onclick = async () => {
  const name = $("#m-name").value.trim();
  if (!name) { $("#m-name").focus(); return; }
  const data = { name, color: selColor, icon: selIcon };
  if (editingNb) {
    await api(`/api/notebooks/${editingNb.id}`, { method: "PATCH", json: data });
    if (state.notebook?.id === editingNb.id) { Object.assign(state.notebook, data); renderCrumb(); }
  } else {
    await api("/api/notebooks", { json: data });
  }
  closeModal();
  await refreshTreeKeepOpen();
  toast(editingNb ? "Блокнот обновлён ✓" : "Блокнот создан ✓", { type: "success", timeout: 2400 });
};

/* ---------------- открытие / закрытие конспекта ---------------- */
function renderCrumb() {
  if (!state.page || !state.notebook) { $("#crumb").innerHTML = ""; return; }
  const sec = state.tree?.sections?.find(s => s.id === state.page.section_id);
  $("#crumb").innerHTML = `${esc(state.notebook.icon)} <b>${esc(state.notebook.name)}</b>` +
    (sec ? ` › ${esc(sec.name)}` : "");
}
async function openPage(pid) {
  clearTimeout(saveTimer);
  if (dirty) saveNow();
  const data = await api(`/api/pages/${pid}`);
  state.page = data.page;
  state.notebook = data.notebook || state.notebook;
  localStorage.setItem("km_last_page", pid);
  state.tree = await api(`/api/notebooks/${state.notebook.id}/tree`);
  applyNotebookStyle(state.notebook);
  $("#empty").classList.add("hidden");
  ["#topbar", "#page-header", "#toolbar"].forEach(s => $(s).classList.remove("hidden"));
  $("#sheet-wrap").classList.toggle("hidden", state.mode !== "scroll");
  $("#book-wrap").classList.toggle("hidden", state.mode !== "book");
  $("#page-title").value = state.page.title;
  $("#editor").innerHTML = state.page.content || "";
  renderTags(state.page.tags || []);
  renderFav(state.page.is_favorite);
  $("#page-dates").textContent = `создан ${fmtDate(state.page.created_at)} · изменён ${fmtDate(state.page.updated_at)}`;
  updateWordCount();
  renderCrumb();
  markActivePage();
  setStatus("");
  if (state.mode === "book") buildBookFromSection();
}
function closeEditor() {
  clearTimeout(saveTimer); saveTimer = null; dirty = false;
  state.page = null; state.notebook = null; state.tree = null;
  state.bookPages = []; state.bookIdx = 0; selectedImg = null;
  ["#topbar", "#page-header", "#toolbar", "#sheet-wrap", "#book-wrap"].forEach(s => $(s).classList.add("hidden"));
  $("#editor").innerHTML = ""; $("#page-title").value = "";
  $("#btn-del-img").classList.add("hidden");
  setStatus("");
}
async function openLastOrFirst() {
  const last = parseInt(localStorage.getItem("km_last_page"), 10);
  if (last) { try { await openPage(last); return; } catch (e) {} }
  const nbs = await api("/api/notebooks");
  for (const nb of nbs) {
    const tree = await api(`/api/notebooks/${nb.id}/tree`);
    for (const s of tree.sections) {
      const pgs = tree.pages[s.id] || [];
      if (pgs.length) { await openPage(pgs[0].id); return; }
    }
  }
  $("#empty").classList.remove("hidden");
}

/* ---------------- теги / избранное ---------------- */
function renderTags(tags) {
  $("#tag-list").innerHTML = tags.map((t, i) =>
    `<span class="tag" data-i="${i}" title="Клик — удалить">#${esc(t)}</span>`).join("");
}
$("#tag-list").addEventListener("click", e => {
  const t = e.target.closest(".tag");
  if (!t || !state.page) return;
  state.page.tags = state.page.tags.filter((_, i) => i != t.dataset.i);
  renderTags(state.page.tags); markDirty(true);
});
$("#tag-input").addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.value.trim() && state.page) {
    e.preventDefault();
    state.page.tags.push(e.target.value.trim());
    e.target.value = ""; renderTags(state.page.tags); markDirty(true);
  }
});
function renderFav(on) {
  $("#btn-fav-page").textContent = on ? "★" : "☆";
  $("#btn-fav-page").classList.toggle("on", on);
}
$("#btn-fav-page").onclick = async () => {
  if (!state.page) return;
  state.page.is_favorite = !state.page.is_favorite;
  renderFav(state.page.is_favorite);
  await api(`/api/pages/${state.page.id}`, { method: "PATCH", json: { is_favorite: state.page.is_favorite } });
  refreshTreeKeepOpen();
};

/* ---------------- автосохранение ---------------- */
let saveTimer = null, dirty = false;
function setStatus(cls, txt) {
  const el = $("#save-status");
  el.className = "save-status " + (cls || "");
  el.textContent = txt || "";
}
function markDirty(instant = false) {
  if (!state.page) return;
  dirty = true; setStatus("saving", "● печатаешь…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, instant ? 150 : 1000);
  updateWordCount();
}
async function saveNow() {
  if (!state.page || !dirty) return;
  dirty = false;
  const pid = state.page.id;
  const content = $("#editor").innerHTML.replace(/class="img-selected"/g, "").trim();
  try {
    await api(`/api/pages/${pid}`, { method: "PUT",
      json: { title: $("#page-title").value || "Без названия", content, tags: state.page.tags } });
  } catch (e) { return; }
  if (state.page?.id !== pid) return;
  setStatus("saved", "✓ сохранено " + new Date().toTimeString().slice(0, 5));
}
function updateWordCount() {
  const text = $("#editor").innerText || "";
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  $("#word-count").textContent = `${words} ${plural(words, ["слово", "слова", "слов"])} · ~${Math.max(1, Math.ceil(words / 200))} мин чтения`;
}
$("#editor").addEventListener("input", () => markDirty());
$("#page-title").addEventListener("input", () => markDirty());
window.addEventListener("beforeunload", () => { if (dirty) saveNow(); });

/* ---------------- форматирование ---------------- */
let savedRange = null;
document.addEventListener("selectionchange", () => {
  const s = getSelection();
  if (s.rangeCount && $("#editor").contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
});
function exec(cmd, val = null) {
  const ed = $("#editor"); ed.focus();
  if (savedRange && ed.contains(savedRange.startContainer)) {
    const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange);
  }
  document.execCommand(cmd, false, val);
  markDirty();
}
$("#toolbar").addEventListener("mousedown", e => {
  if (e.target.closest("button,.swatch")) e.preventDefault();
});
$$("#toolbar [data-cmd]").forEach(b => b.onclick = () => exec(b.dataset.cmd));
$("#sel-block").onchange = e => { exec("formatBlock", e.target.value); e.target.selectedIndex = 0; };
$("#sel-font").onchange = e => { if (e.target.value) exec("fontName", e.target.value); e.target.selectedIndex = 0; };
$("#sel-size").onchange = e => { if (e.target.value) exec("fontSize", e.target.value); e.target.selectedIndex = 0; };
$("#ink-color").oninput = e => exec("foreColor", e.target.value);

function fillSwatches(container, colors, cb) {
  container.innerHTML = "";
  colors.forEach(c => {
    const s = document.createElement("span");
    s.className = "swatch"; s.style.background = c === "transparent" ? "repeating-conic-gradient(#ccc 0 25%,#fff 0 50%) 0 0/8px 8px" : c;
    s.title = c; s.onclick = () => { cb(c); hideMenus(); };
    container.appendChild(s);
  });
}
function highlight(color) {
  $("#editor").focus();
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) { toast("Выдели текст для маркера", { type: "info", timeout: 2500 }); return; }
  document.execCommand("styleWithCSS", false, true);
  document.execCommand("hiliteColor", false, color);
  markDirty();
}
fillSwatches($("#swatch-pastel"), PASTEL, highlight);
fillSwatches($("#swatch-bright"), BRIGHT, highlight);
fillSwatches($("#swatch-cell"), CELL, cellFill);
$("#marker-clear").onclick = () => { highlight("transparent"); hideMenus(); };
function hideMenus() { $$(".drop-menu").forEach(m => m.classList.add("hidden")); }
$("#btn-marker").onclick = e => { e.stopPropagation(); const m = $("#marker-menu");
  const h = m.classList.contains("hidden"); hideMenus(); m.classList.toggle("hidden", !h); };
$("#btn-tblmenu").onclick = e => { e.stopPropagation(); const m = $("#tbl-menu");
  const h = m.classList.contains("hidden"); hideMenus(); m.classList.toggle("hidden", !h); };
document.addEventListener("click", e => {
  if (!e.target.closest(".dropdown")) hideMenus();
  if (!e.target.closest(".sb-search")) $("#search-results").classList.add("hidden");
});
$$(".drop-menu").forEach(m => m.addEventListener("click", e => e.stopPropagation()));

$("#btn-checklist").onclick = () => exec("insertHTML",
  `<ul class="checklist"><li><input type="checkbox"><span>Задание 1</span></li>` +
  `<li><input type="checkbox"><span>Задание 2</span></li></ul><p><br></p>`);
$("#editor").addEventListener("change", e => {
  if (e.target.matches("ul.checklist input[type=checkbox]")) {
    e.target.toggleAttribute("checked", e.target.checked);
    markDirty(true);
  }
});
$("#editor").addEventListener("click", e => {
  if (e.target.tagName === "IMG") selectImage(e.target);
  else if (selectedImg) { selectedImg.classList.remove("img-selected"); selectedImg = null;
    $("#btn-del-img").classList.add("hidden"); }
});

$("#btn-table").onclick = async () => {
  const t = await askTable();
  if (!t) return;
  let html = "<table><tbody>";
  for (let r = 0; r < t.rows; r++) {
    html += "<tr>";
    for (let c = 0; c < t.cols; c++) html += `<td>${r === 0 ? "<b>Заголовок</b>" : "&nbsp;"}</td>`;
    html += "</tr>";
  }
  exec("insertHTML", html + "</tbody></table><p><br></p>");
};
function currentCell() {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  let n = sel.anchorNode;
  if (n && n.nodeType === 3) n = n.parentNode;
  return n?.closest?.("#editor td");
}
$$("#tbl-menu .mi").forEach(b => b.onclick = () => {
  const cell = currentCell(), tbl = cell?.closest("table");
  if (!tbl) { toast("Поставь курсор в ячейку таблицы", { type: "info", timeout: 2500 }); return; }
  const t = b.dataset.t;
  if (t === "row+") {
    const tr = document.createElement("tr");
    [...cell.parentElement.children].forEach(() => { const td = document.createElement("td"); td.innerHTML = "&nbsp;"; tr.appendChild(td); });
    cell.parentElement.after(tr);
  } else if (t === "row-") { if (tbl.rows.length > 1) cell.parentElement.remove(); }
  else if (t === "col+") { [...tbl.rows].forEach(r => { const c = document.createElement("td"); c.innerHTML = "&nbsp;"; r.cells[cell.cellIndex].after(c); }); }
  else if (t === "col-") { if (tbl.rows[0].cells.length > 1) [...tbl.rows].forEach(r => r.cells[cell.cellIndex]?.remove()); }
  else if (t === "del") tbl.remove();
  markDirty(); hideMenus();
});
function cellFill(color) {
  const cell = currentCell();
  if (!cell) { toast("Поставь курсор в ячейку таблицы", { type: "info", timeout: 2500 }); return; }
  cell.style.background = color === "transparent" ? "" : color;
  markDirty();
}
$("#btn-callout").onclick = () => exec("insertHTML",
  `<div class="callout">Здесь важное правило или определение…</div><p><br></p>`);

/* ---------------- изображения ---------------- */
let selectedImg = null;
function selectImage(img) {
  selectedImg?.classList.remove("img-selected");
  selectedImg = img; img.classList.add("img-selected");
  $("#btn-del-img").classList.remove("hidden");
}
$("#btn-del-img").onclick = () => {
  if (selectedImg) { selectedImg.remove(); selectedImg = null; markDirty(true); }
  $("#btn-del-img").classList.add("hidden");
};
async function uploadAndInsert(fileOrBlob, x, y) {
  const fd = new FormData();
  fd.append("file", fileOrBlob, fileOrBlob.name || "paste.png");
  try {
    const r = await api("/api/upload", { method: "POST", body: fd });
    const img = document.createElement("img");
    img.src = r.url; img.style.width = "420px"; img.draggable = false;
    insertAtPoint(img, x, y);
    markDirty(true);
    toast("Картинка добавлена 🖼", { type: "success", timeout: 2000 });
  } catch (e) { toast(e.message, { type: "error" }); }
}
function insertAtPoint(img, x, y) {
  const ed = $("#editor");
  let range = null;
  if (x != null && y != null) {
    if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(x, y);
    else if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      range = document.createRange(); range.setStart(p.offsetNode, p.offset); range.collapse(true);
    }
  }
  if (!range && savedRange && ed.contains(savedRange.startContainer)) range = savedRange;
  if (range && ed.contains(range.startContainer)) {
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    range.insertNode(img);
  } else ed.appendChild(img);
  selectImage(img);
}
$("#btn-image").onclick = () => $("#file-image").click();
$("#file-image").onchange = e => { if (e.target.files[0]) uploadAndInsert(e.target.files[0]); e.target.value = ""; };
const ed = $("#editor");
ed.addEventListener("dragover", e => { if (dragPid == null) e.preventDefault(); });
ed.addEventListener("drop", e => {
  const f = [...e.dataTransfer.files].find(f => f.type.startsWith("image/"));
  if (f) { e.preventDefault(); uploadAndInsert(f, e.clientX, e.clientY); }
});
ed.addEventListener("paste", e => {
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith("image/"));
  if (item) { e.preventDefault(); uploadAndInsert(item.getAsFile()); }
});
ed.addEventListener("pointerdown", e => {
  const img = e.target.closest("img");
  if (!img) return;
  const rect = img.getBoundingClientRect();
  if (rect.right - e.clientX > 22 || rect.bottom - e.clientY > 22) return;
  e.preventDefault();
  selectImage(img);
  const startX = e.clientX, startW = rect.width;
  img.setPointerCapture(e.pointerId);
  const move = ev => { img.style.width = Math.max(80, startW + (ev.clientX - startX)) + "px"; };
  const up = () => { img.removeEventListener("pointermove", move);
    img.removeEventListener("pointerup", up); markDirty(true); };
  img.addEventListener("pointermove", move);
  img.addEventListener("pointerup", up);
});

/* ---------------- стили листа / режимы ---------------- */
function applyNotebookStyle(nb) {
  setSheetStyle(nb.sheet_style || "blank", false);
  setViewMode(nb.view_mode || "scroll", false);
}
function setSheetStyle(style, persist = true) {
  ["blank", "dark", "lined", "grid", "paper"].forEach(s => {
    $("#sheet").classList.remove("style-" + s);
    $("#book-sheet").classList.remove("style-" + s);
  });
  $("#sheet").classList.add("style-" + style);
  $("#book-sheet").classList.add("style-" + style);
  $$("#sheet-styles button").forEach(b => b.classList.toggle("on", b.dataset.style === style));
  if (state.notebook) {
    state.notebook.sheet_style = style;
    if (persist) api(`/api/notebooks/${state.notebook.id}`, { method: "PATCH", json: { sheet_style: style } });
  }
}
$$("#sheet-styles button").forEach(b => b.onclick = () => setSheetStyle(b.dataset.style));
function setViewMode(mode, persist = true) {
  state.mode = mode;
  $$("#view-modes button").forEach(b => b.classList.toggle("on", b.dataset.mode === mode));
  const isBook = mode === "book";
  $("#sheet-wrap").classList.toggle("hidden", isBook || !state.page);
  $("#book-wrap").classList.toggle("hidden", !isBook || !state.page);
  if (isBook && state.page) buildBookFromSection();
  if (state.notebook && persist)
    api(`/api/notebooks/${state.notebook.id}`, { method: "PATCH", json: { view_mode: mode } });
}
$$("#view-modes button").forEach(b => b.onclick = () => {
  if (b.dataset.mode === "scroll" && state.mode === "book") {
    const cur = state.bookPages[state.bookIdx];
    setViewMode("scroll");
    if (cur && cur.id !== state.page?.id) openPage(cur.id);
  } else setViewMode(b.dataset.mode);
});

/* ---------------- режим книги ---------------- */
function buildBookFromSection() {
  const secId = state.page?.section_id;
  const pages = state.tree?.pages?.[secId] || (state.page ? [state.page] : []);
  state.bookPages = pages.map(p => ({ id: p.id, title: p.title, html: null }));
  state.bookIdx = Math.max(0, state.bookPages.findIndex(p => p.id === state.page?.id));
  renderBook();
}
async function renderBook(dir) {
  const bp = state.bookPages[state.bookIdx];
  if (!bp) { $("#book-content").innerHTML = "<p>Нет конспектов в этом разделе.</p>";
    $("#book-pagenum").textContent = ""; return; }
  if (bp.html === null) {
    const full = await api(`/api/pages/${bp.id}`);
    bp.html = full.page.content || "<p><i>Пустой конспект</i></p>";
  }
  $("#book-content").innerHTML = `<h1>${esc(bp.title)}</h1>` + bp.html;
  $("#book-pagenum").textContent = `${state.bookIdx + 1} / ${state.bookPages.length} · ${bp.title}`;
  $("#book-hint").textContent = state.bookPages.length > 1 ? "Листай стрелками ← → или кнопками по бокам" : "";
  $("#turn-prev").disabled = state.bookIdx === 0;
  $("#turn-next").disabled = state.bookIdx === state.bookPages.length - 1;
  if (dir) {
    const sheet = $("#book-sheet");
    sheet.classList.remove("flip-next", "flip-prev"); void sheet.offsetWidth;
    sheet.classList.add(dir === "next" ? "flip-next" : "flip-prev");
  }
}
function turn(d) {
  const ni = state.bookIdx + d;
  if (ni < 0 || ni >= state.bookPages.length) return;
  state.bookIdx = ni;
  renderBook(d > 0 ? "next" : "prev");
}
$("#turn-next").onclick = () => turn(1);
$("#turn-prev").onclick = () => turn(-1);

/* ---------------- поиск ---------------- */
let searchTimer = null, srIdx = -1;
const markMatch = (text, q) => {
  const safe = esc(text);
  if (!q) return safe;
  const rx = new RegExp("(" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig");
  return safe.replace(rx, "<mark>$1</mark>");
};
$("#search-input").addEventListener("input", e => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  const box = $("#search-results");
  if (!q) { box.classList.add("hidden"); return; }
  searchTimer = setTimeout(async () => {
    const res = await api("/api/search?q=" + encodeURIComponent(q));
    srIdx = -1;
    box.classList.remove("hidden");
    box.innerHTML = res.length ? res.map(r => `
      <div class="sr" data-id="${r.id}">
        <b>${markMatch(r.title, q)}</b>
        <small>${markMatch((r.snippet || "").slice(0, 110), q)}</small>
        <span class="nb">${esc(r.nb_icon || "")} ${esc(r.nb_name)} · ${fmtDate(r.updated_at)}</span>
      </div>`).join("")
      : `<div class="sr"><small>Ничего не найдено</small></div>`;
    $$(".sr[data-id]", box).forEach(el => el.onclick = async () => {
      box.classList.add("hidden"); $("#search-input").value = "";
      await openPage(parseInt(el.dataset.id, 10));
      if (innerWidth <= 900) setSidebar(true);
    });
  }, 220);
});
$("#search-input").addEventListener("keydown", e => {
  const items = $$("#search-results .sr[data-id]");
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!items.length) return;
    srIdx = (srIdx + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items.forEach((el, i) => el.classList.toggle("active", i === srIdx));
    items[srIdx].scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") {
    (items[srIdx] || items[0])?.click();
  } else if (e.key === "Escape") {
    $("#search-results").classList.add("hidden"); e.target.blur();
  }
});

/* ---------------- экспорт ---------------- */
$("#btn-export-html").onclick = () => {
  if (!state.page) return;
  saveNow();
  const title = $("#page-title").value || "konspekt";
  const css = `body{font-family:Georgia,serif;max-width:820px;margin:40px auto;padding:0 20px;line-height:1.6;color:#222}
    h1,h2{font-family:Georgia,serif}table{border-collapse:collapse}td,th{border:1px solid #999;padding:6px 10px}
    pre{background:#20242c;color:#d8e0ea;padding:14px;border-radius:10px;white-space:pre-wrap}
    .callout{border-left:5px solid #f5b301;background:#fff8e1;padding:12px 16px;border-radius:0 10px 10px 0}
    ul.checklist{list-style:none}ul.checklist li{display:flex;gap:8px}img{max-width:100%}`;
  const content = $("#editor").innerHTML.replace(/src="\/uploads/g, `src="${location.origin}/uploads`);
  const html = `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>${esc(title)}</title>
    <style>${css}</style></head><body><h1>${esc(title)}</h1>
    <p><i>Теги: ${(state.page.tags || []).join(", ") || "—"} · ${fmtDate(state.page.updated_at)}</i></p><hr>${content}</body></html>`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  a.download = title + ".html"; a.click();
  toast("HTML сохранён ⬇", { type: "success", timeout: 2400 });
};
$("#btn-export-pdf").onclick = () => { if (!state.page) return; saveNow(); window.print(); };

/* ---------------- горячие клавиши ---------------- */
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault(); clearTimeout(saveTimer); saveNow(); return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault(); setSidebar(false); $("#search-input").focus(); return;
  }
  if (e.key === "Escape") {
    if (activeModal) { closeModal(); return; }
    if ($("#trash-drawer").classList.contains("open")) { closeTrash(); return; }
    hideMenus();
  }
  if (state.mode === "book" && !e.target.closest("input,#editor,select,textarea") && !activeModal) {
    if (e.key === "ArrowRight") turn(1);
    if (e.key === "ArrowLeft") turn(-1);
  }
});

/* ---------------- старт ---------------- */
buildNbPickers();
(async function init() {
  await loadNotebooks();
  refreshTrashCount();
  await openLastOrFirst();
})();
