/* ==================== Konspekt-manager — frontend ==================== */
"use strict";

const $  = (s, p=document) => p.querySelector(s);
const $$ = (s, p=document) => [...p.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

async function api(url, opts={}) {
  if (opts.json) {
    opts.method = opts.method || "POST";
    opts.headers = {"Content-Type": "application/json"};
    opts.body = JSON.stringify(opts.json);
  }
  const r = await fetch(url, opts);
  if (!r.ok) {
    let msg = "Ошибка сервера";
    try { msg = (await r.json()).error || msg; } catch(e){}
    throw new Error(msg);
  }
  return r.json();
}

/* ---------------- Глобальное состояние ---------------- */
const state = {
  notebook: null,          // текущий блокнот
  tree: null,              // {sections, pages}
  page: null,              // текущая страница (полный объект)
  mode: "scroll",          // scroll | book
  bookPages: [],           // [{title, html}] для режима книги
  bookIdx: 0,
  showFavorites: false,
};

const PASTEL = ["#fff3a0","#d6f5c2","#ffd6e7","#cfe9ff","#e6d9ff","#ffe3c2"];
const BRIGHT = ["#ffd400","#7CFC00","#ff69b4","#00cfff","#b388ff","#ff5252"];
const CELL   = ["transparent","#fff3a0","#d6f5c2","#cfe9ff","#ffd6e7","#e0e0e0"];

/* =================================================================
   ТЕМА ПРИЛОЖЕНИЯ
================================================================= */
$("#btn-theme").onclick = () => {
  const dark = document.body.classList.toggle("theme-dark");
  document.body.classList.toggle("theme-light", !dark);
  $("#btn-theme").textContent = dark ? "☀️" : "🌙";
  localStorage.setItem("km_theme", dark ? "dark" : "light");
};
if (localStorage.getItem("km_theme") === "dark") $("#btn-theme").click();

/* =================================================================
   БОКОВАЯ ПАНЕЛЬ: ДЕРЕВО БЛОКНОТОВ
================================================================= */
async function loadNotebooks() {
  const nbs = await api("/api/notebooks");
  const list = $("#notebook-list");
  list.innerHTML = "";
  if (!nbs.length) list.innerHTML = `<div class="empty-hint">Пока пусто. Создайте блокнот кнопкой ＋</div>`;
  for (const nb of nbs) list.appendChild(renderNotebook(nb));
}

function renderNotebook(nb) {
  const item = document.createElement("div");
  item.className = "nb-item"; item.dataset.nb = nb.id;
  item.innerHTML = `
    <div class="nb-head" style="--nbc:${esc(nb.color)}">
      <span class="caret">▶</span>
      <span>${esc(nb.icon)}</span>
      <span class="name">${esc(nb.name)}</span>
      ${nb.is_favorite ? "<span>⭐</span>" : ""}
      <span class="row-actions">
        <button data-a="addsec" title="Новый раздел">＋</button>
        <button data-a="rename" title="Переименовать">✎</button>
        <button data-a="del" title="Удалить">🗑</button>
      </span>
    </div>
    <div class="nb-body"></div>`;
  $(".nb-head", item).addEventListener("click", async e => {
    const a = e.target.dataset?.a;
    if (a === "addsec") { e.stopPropagation(); await addSectionUI(nb.id, null); return; }
    if (a === "rename") { e.stopPropagation(); await renameNotebookUI(nb); return; }
    if (a === "del")    { e.stopPropagation(); await deleteNotebookUI(nb); return; }
    const open = item.classList.toggle("open");
    if (open && !item._loaded) { await openNotebook(nb, item); item._loaded = true; }
  });
  return item;
}

async function openNotebook(nb, item) {
  state.notebook = nb;
  const data = await api(`/api/notebooks/${nb.id}/tree`);
  state.tree = data;
  applyNotebookStyle(nb);
  const body = $(".nb-body", item);
  body.innerHTML = "";
  const roots = data.sections.filter(s => !s.parent_id);
  const byParent = {};
  data.sections.forEach(s => (byParent[s.parent_id] ||= []).push(s));
  for (const s of roots) body.appendChild(renderSection(s, byParent, data.pages));
  if (!data.sections.length) body.innerHTML = `<div class="empty-hint">Нет разделов — нажмите ＋</div>`;
}

function renderSection(sec, byParent, pagesBySec) {
  const item = document.createElement("div");
  item.className = "sec-item"; item.dataset.sec = sec.id;
  const kids = byParent[sec.id] || [];
  item.innerHTML = `
    <div class="sec-row">
      <span class="caret">${kids.length ? "▶" : "·"}</span>
      <span>📁</span><span class="name">${esc(sec.name)}</span>
      <span class="row-actions">
        <button data-a="addsub" title="Вложенный раздел">＋</button>
        <button data-a="addpg" title="Новый конспект">📝</button>
        <button data-a="rename" title="Переименовать">✎</button>
        <button data-a="move" title="Переместить">⇄</button>
        <button data-a="del" title="Удалить">🗑</button>
      </span>
    </div>
    <div class="sec-children"></div>`;
  const children = $(".sec-children", item);
  for (const k of kids) children.appendChild(renderSection(k, byParent, pagesBySec));
  for (const pg of (pagesBySec[sec.id] || [])) children.appendChild(renderPage(pg));
  if (!(pagesBySec[sec.id]||[]).length && !kids.length)
    children.innerHTML = `<div class="empty-hint">пусто</div>`;

  $(".sec-row", item).addEventListener("click", async e => {
    const a = e.target.dataset?.a;
    if (a === "addsub") { e.stopPropagation(); await addSectionUI(state.notebook.id, sec.id); item.classList.add("open"); return; }
    if (a === "addpg")  { e.stopPropagation(); await addPageUI(sec.id); return; }
    if (a === "rename") { e.stopPropagation(); await renameSectionUI(sec); return; }
    if (a === "move")   { e.stopPropagation(); await moveSectionUI(sec); return; }
    if (a === "del")    { e.stopPropagation(); await deleteSectionUI(sec); return; }
    item.classList.toggle("open");
  });
  return item;
}

function renderPage(pg) {
  const row = document.createElement("div");
  row.className = "pg-row"; row.dataset.page = pg.id;
  row.innerHTML = `<span>${pg.is_favorite ? "⭐" : "📄"}</span>
    <span class="name" style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(pg.title)}</span>
    <span class="row-actions">
      <button data-a="rename" title="Переименовать">✎</button>
      <button data-a="move" title="Переместить">⇄</button>
      <button data-a="del" title="Удалить">🗑</button>
    </span>`;
  row.addEventListener("click", async e => {
    const a = e.target.dataset?.a;
    if (a === "rename") { e.stopPropagation(); await renamePageUI(pg); return; }
    if (a === "move")   { e.stopPropagation(); await movePageUI(pg); return; }
    if (a === "del")    { e.stopPropagation(); await deletePageUI(pg); return; }
    await openPage(pg.id);
  });
  return row;
}

/* ---------- CRUD через prompt/confirm (простой MVP-интерфейс) ---------- */
async function addSectionUI(nbId, parentId) {
  const name = prompt("Название раздела:", "Новый раздел");
  if (!name) return;
  await api("/api/sections", {json:{notebook_id: nbId, name, parent_id: parentId}});
  await refreshTreeKeepOpen();
}
async function renameNotebookUI(nb) {
  const name = prompt("Новое название блокнота:", nb.name);
  if (!name) return;
  await api(`/api/notebooks/${nb.id}`, {method:"PATCH", json:{name}});
  await loadNotebooks();
}
async function deleteNotebookUI(nb) {
  if (!confirm(`Удалить блокнот «${nb.name}» со всеми разделами и конспектами?`)) return;
  await api(`/api/notebooks/${nb.id}`, {method:"DELETE"});
  if (state.notebook?.id === nb.id) closeEditor();
  await loadNotebooks();
}
async function renameSectionUI(sec) {
  const name = prompt("Новое название раздела:", sec.name);
  if (!name) return;
  await api(`/api/sections/${sec.id}`, {method:"PATCH", json:{name}});
  await refreshTreeKeepOpen();
}
async function moveSectionUI(sec) {
  const others = state.tree.sections.filter(s => s.id !== sec.id && s.parent_id !== sec.id);
  const list = ["0 — в корень блокнота", ...others.map(s => `${s.id} — ${s.name}`)].join("\n");
  const ans = prompt("Переместить раздел «" + sec.name + "» внутрь раздела (id):\n" + list, "0");
  if (ans === null) return;
  const pid = parseInt(ans, 10);
  try {
    await api(`/api/sections/${sec.id}`, {method:"PATCH", json:{parent_id: isNaN(pid)||pid===0 ? null : pid}});
    await refreshTreeKeepOpen();
  } catch(e) { alert(e.message); }
}
async function deleteSectionUI(sec) {
  if (!confirm(`Удалить раздел «${sec.name}» и все его конспекты?`)) return;
  await api(`/api/sections/${sec.id}`, {method:"DELETE"});
  await refreshTreeKeepOpen();
}
async function addPageUI(sectionId) {
  const title = prompt("Название конспекта:", "Без названия");
  if (title === null) return;
  const r = await api("/api/pages", {json:{section_id: sectionId, title}});
  await refreshTreeKeepOpen();
  await openPage(r.id);
}
async function renamePageUI(pg) {
  const title = prompt("Новое название:", pg.title);
  if (!title) return;
  await api(`/api/pages/${pg.id}`, {method:"PATCH", json:{title}});
  if (state.page?.id === pg.id) $("#page-title").value = title;
  await refreshTreeKeepOpen();
}
async function movePageUI(pg) {
  const list = state.tree.sections.map(s => `${s.id} — ${s.name}`).join("\n");
  const ans = prompt("Переместить конспект в раздел (id):\n" + list);
  if (ans === null) return;
  const sid = parseInt(ans, 10);
  if (!sid) return;
  await api(`/api/pages/${pg.id}/move`, {json:{section_id: sid}});
  await refreshTreeKeepOpen();
}
async function deletePageUI(pg) {
  if (!confirm(`Удалить конспект «${pg.title}»?`)) return;
  await api(`/api/pages/${pg.id}`, {method:"DELETE"});
  if (state.page?.id === pg.id) closeEditor();
  await refreshTreeKeepOpen();
}

async function refreshTreeKeepOpen() {
  const openIds = $$(".nb-item.open").map(el => el.dataset.nb);
  const secOpen = $$(".sec-item.open").map(el => el.dataset.sec);
  await loadNotebooks();
  for (const id of openIds) {
    const item = $(`.nb-item[data-nb="${id}"]`);
    if (!item) continue;
    const nb = (await api("/api/notebooks")).find(n => String(n.id) === id);
    if (nb) { await openNotebook(nb, item); item.classList.add("open"); item._loaded = true; }
  }
  secOpen.forEach(sid => $(`.sec-item[data-sec="${sid}"]`)?.classList.add("open"));
}

/* ---------- Создание блокнота (модалка) ---------- */
$("#btn-add-notebook").onclick = () => { $("#m-name").value=""; $("#modal").classList.remove("hidden"); $("#m-name").focus(); };
$("#m-cancel").onclick = () => $("#modal").classList.add("hidden");
$("#m-ok").onclick = async () => {
  const name = $("#m-name").value.trim();
  if (!name) return alert("Введите название");
  await api("/api/notebooks", {json:{name, color:$("#m-color").value, icon:$("#m-icon").value}});
  $("#modal").classList.add("hidden");
  await loadNotebooks();
};

/* =================================================================
   СТИЛИ ЛИСТА И РЕЖИМЫ ПРОСМОТРА
================================================================= */
function applyNotebookStyle(nb) {
  setSheetStyle(nb.sheet_style || "blank");
  setViewMode(nb.view_mode || "scroll");
}
function setSheetStyle(style) {
  ["blank","dark","lined","grid","paper"].forEach(s => {
    $("#sheet").classList.remove("style-"+s);
    $("#book-sheet").classList.remove("style-"+s);
  });
  $("#sheet").classList.add("style-"+style);
  $("#book-sheet").classList.add("style-"+style);
  $$("#sheet-styles button").forEach(b => b.classList.toggle("on", b.dataset.style === style));
  if (state.notebook) {
    state.notebook.sheet_style = style;
    api(`/api/notebooks/${state.notebook.id}`, {method:"PATCH", json:{sheet_style: style}});
  }
  if (state.mode === "book") renderBook();
}
$$("#sheet-styles button").forEach(b => b.onclick = () => setSheetStyle(b.dataset.style));

function setViewMode(mode) {
  state.mode = mode;
  $$("#view-modes button").forEach(b => b.classList.toggle("on", b.dataset.mode === mode));
  const isBook = mode === "book";
  $("#sheet-wrap").classList.toggle("hidden", isBook);
  $("#book-wrap").classList.toggle("hidden", !isBook);
  if (isBook) buildBookFromSection(); else syncEditorFromBook();
  if (state.notebook)
    api(`/api/notebooks/${state.notebook.id}`, {method:"PATCH", json:{view_mode: mode}});
}
$$("#view-modes button").forEach(b => b.onclick = () => setViewMode(b.dataset.mode));

/* -------- Режим книги: страницы раздела листаются как книжка -------- */
function buildBookFromSection() {
  const secId = state.page?.section_id;
  const pages = (state.tree?.pages?.[secId]) || (state.page ? [state.page] : []);
  state.bookPages = pages.map(p => ({id:p.id, title:p.title, html:null}));
  state.bookIdx = Math.max(0, state.bookPages.findIndex(p => p.id === state.page?.id));
  renderBook();
}
async function renderBook(dir) {
  const bp = state.bookPages[state.bookIdx];
  if (!bp) { $("#book-content").innerHTML = "<p>Нет конспектов в этом разделе.</p>"; $("#book-pagenum").textContent=""; return; }
  if (bp.html === null) {
    const full = await api(`/api/pages/${bp.id}`);
    bp.html = full.page.content || "<p><i>Пустой конспект</i></p>";
  }
  $("#book-content").innerHTML = `<h1 style="font-family:'Caveat',cursive">${esc(bp.title)}</h1>` + bp.html;
  $("#book-pagenum").textContent = `${state.bookIdx+1} / ${state.bookPages.length} · ${bp.title}`;
  $("#book-hint").textContent = state.bookPages.length > 1
    ? "Листайте стрелками ← → или кнопками по бокам" : "";
  if (dir) {
    const sheet = $("#book-sheet");
    sheet.classList.remove("flip-next","flip-prev"); void sheet.offsetWidth;
    sheet.classList.add(dir === "next" ? "flip-next" : "flip-prev");
  }
}
function turn(delta) {
  if (!state.bookPages.length) return;
  const ni = state.bookIdx + delta;
  if (ni < 0 || ni >= state.bookPages.length) return;
  state.bookIdx = ni;
  renderBook(delta > 0 ? "next" : "prev");
}
$("#turn-next").onclick = () => turn(1);
$("#turn-prev").onclick = () => turn(-1);
document.addEventListener("keydown", e => {
  if (state.mode === "book" && !e.target.closest("input,#editor")) {
    if (e.key === "ArrowRight") turn(1);
    if (e.key === "ArrowLeft")  turn(-1);
  }
});
function syncEditorFromBook() { /* возврат из книги: редактор уже актуален */ }

/* =================================================================
   ОТКРЫТИЕ КОНСПЕКТА / РЕДАКТОР
================================================================= */
async function openPage(pid) {
  const data = await api(`/api/pages/${pid}`);
  state.page = data.page;
  state.notebook = data.notebook || state.notebook;
  applyNotebookStyle(state.notebook);

  $("#welcome").classList.add("hidden");
  ["#style-bar","#page-header","#toolbar","#sheet-wrap"].forEach(s => $(s).classList.remove("hidden"));
  $("#book-wrap").classList.toggle("hidden", state.mode !== "book");

  $("#page-title").value = state.page.title;
  $("#editor").innerHTML = state.page.content || "";
  renderTags(state.page.tags || []);
  renderFav(state.page.is_favorite);
  $("#page-dates").textContent =
    `Создан: ${fmtDate(state.page.created_at)}   ·   Изменён: ${fmtDate(state.page.updated_at)}`;
  $$(".pg-row").forEach(r => r.classList.toggle("active", r.dataset.page == pid));
  setStatus("");
  if (state.mode === "book") buildBookFromSection();
}
function fmtDate(s) { return s ? s.slice(0,16) : "—"; }
function closeEditor() {
  state.page = null;
  ["#style-bar","#page-header","#toolbar","#sheet-wrap","#book-wrap"].forEach(s => $(s).classList.add("hidden"));
  $("#welcome").classList.remove("hidden");
}

/* ---------- теги ---------- */
function renderTags(tags) {
  $("#tag-list").innerHTML = tags.map((t,i) =>
    `<span class="tag" data-i="${i}" title="Клик — удалить">#${esc(t)}</span>`).join("");
}
$("#tag-list").addEventListener("click", e => {
  const t = e.target.closest(".tag"); if (!t) return;
  const tags = state.page.tags.filter((_,i) => i != t.dataset.i);
  state.page.tags = tags; renderTags(tags); markDirty(true);
});
$("#tag-input").addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.value.trim()) {
    e.preventDefault();
    state.page.tags.push(e.target.value.trim());
    e.target.value = ""; renderTags(state.page.tags); markDirty(true);
  }
});

/* ---------- избранное страницы ---------- */
function renderFav(on) {
  $("#btn-fav-page").textContent = on ? "★" : "☆";
  $("#btn-fav-page").classList.toggle("on", on);
}
$("#btn-fav-page").onclick = async () => {
  state.page.is_favorite = !state.page.is_favorite;
  renderFav(state.page.is_favorite);
  await api(`/api/pages/${state.page.id}`, {method:"PATCH", json:{is_favorite: state.page.is_favorite}});
  refreshTreeKeepOpen();
};

/* ---------- автосохранение ---------- */
let saveTimer = null, dirty = false;
function setStatus(cls, txt) {
  const el = $("#save-status"); el.className = "save-status " + (cls||""); el.textContent = txt||"";
}
function markDirty(instant=false) {
  if (!state.page) return;
  dirty = true; setStatus("saving", "● Не сохранено…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, instant ? 150 : 1200);
}
async function saveNow() {
  if (!state.page || !dirty) return;
  dirty = false;
  const content = ($("#editor").innerHTML).replace(/class="img-selected"/g,"").trim();
  await api(`/api/pages/${state.page.id}`, {method:"PUT",
    json:{title: $("#page-title").value || "Без названия", content, tags: state.page.tags}});
  setStatus("saved", "✓ Сохранено");
  setTimeout(() => setStatus("", ""), 2500);
}
$("#editor").addEventListener("input", () => markDirty());
$("#editor").addEventListener("change", () => markDirty());
$("#page-title").addEventListener("input", () => markDirty());
window.addEventListener("beforeunload", e => { if (dirty) { saveNow(); } });

/* =================================================================
   TOOLBAR: ФОРМАТИРОВАНИЕ
================================================================= */
function exec(cmd, val=null) { $("#editor").focus(); document.execCommand(cmd, false, val); markDirty(); }
$$("#toolbar [data-cmd]").forEach(b => b.onmousedown = e => { e.preventDefault(); exec(b.dataset.cmd); });

$("#sel-block").onchange = e => {
  const v = e.target.value;
  if (v === "pre") exec("formatBlock", "pre");
  else exec("formatBlock", v);
  e.target.selectedIndex = 0;
};
$("#sel-font").onchange = e => {
  if (e.target.value) exec("fontName", e.target.value.replace(/'.*?'/, m=>m)); // сохраняем кавычки
  e.target.selectedIndex = 0;
};
$("#sel-size").onchange = e => { if (e.target.value) exec("fontSize", e.target.value); e.target.selectedIndex = 0; };
$("#ink-color").oninput = e => exec("foreColor", e.target.value);

/* ---------- маркеры ---------- */
function fillSwatches(container, colors, cb) {
  container.innerHTML = "";
  colors.forEach(c => {
    const s = document.createElement("span");
    s.className = "swatch"; s.style.background = c; s.title = c;
    s.onclick = () => { cb(c); hideMenus(); };
    container.appendChild(s);
  });
}
fillSwatches($("#swatch-pastel"), PASTEL, highlight);
fillSwatches($("#swatch-bright"), BRIGHT, highlight);
fillSwatches($("#swatch-cell"), CELL, cellFill);

function highlight(color) {
  $("#editor").focus();
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return alert("Выделите текст для маркера");
  document.execCommand("styleWithCSS", false, true);
  document.execCommand("hiliteColor", false, color);
  markDirty();
}
$("#marker-clear").onclick = () => highlight("transparent");

/* ---------- выпадающие меню ---------- */
function hideMenus(){ $$(".drop-menu").forEach(m => m.classList.add("hidden")); }
$("#btn-marker").onclick = e => { e.stopPropagation(); const m=$("#marker-menu"); const h=m.classList.contains("hidden"); hideMenus(); m.classList.toggle("hidden", !h); };
$("#btn-tblmenu").onclick = e => { e.stopPropagation(); const m=$("#tbl-menu"); const h=m.classList.contains("hidden"); hideMenus(); m.classList.toggle("hidden", !h); };
document.addEventListener("click", hideMenus);
$$(".drop-menu").forEach(m => m.addEventListener("click", e => e.stopPropagation()));

/* ---------- чек-лист ---------- */
$("#btn-checklist").onclick = () => {
  const html = `<ul class="checklist">
    <li><input type="checkbox"><span>Задание 1</span></li>
    <li><input type="checkbox"><span>Задание 2</span></li></ul><p><br></p>`;
  exec("insertHTML", html);
};
$("#editor").addEventListener("click", e => {
  if (e.target.matches('ul.checklist input[type=checkbox]')) markDirty(true);
  if (e.target.tagName === "IMG") selectImage(e.target);
});

/* ---------- таблицы ---------- */
$("#btn-table").onclick = () => {
  const rows = parseInt(prompt("Строк:", "3"), 10) || 3;
  const cols = parseInt(prompt("Столбцов:", "3"), 10) || 3;
  let html = "<table><tbody>";
  for (let r=0;r<rows;r++){ html+="<tr>"; for(let c=0;c<cols;c++)
    html += `<td>${r===0?"<b>Заголовок</b>":"&nbsp;"}</td>`; html+="</tr>"; }
  html += "</tbody></table><p><br></p>";
  exec("insertHTML", html);
};
function currentCell() {
  const sel = window.getSelection();
  if (!sel.rangeCount) return null;
  let n = sel.anchorNode; if (n && n.nodeType === 3) n = n.parentNode;
  return n?.closest?.("#editor td");
}
$$("#tbl-menu .mi").forEach(b => b.onclick = () => {
  const cell = currentCell();
  const tbl = cell?.closest("table");
  if (!tbl) return alert("Поставьте курсор в ячейку таблицы");
  const t = b.dataset.t;
  if (t === "row+") {
    const tr = cell.parentElement.cloneNode(false);
    [...cell.parentElement.children].forEach(()=> tr.appendChild(document.createElement("td")).innerHTML="&nbsp;");
    cell.parentElement.after(tr);
  } else if (t === "row-") {
    if (tbl.rows.length > 1) cell.parentElement.remove();
  } else if (t === "col+") {
    [...tbl.rows].forEach(r => { const c=r.cells[cell.cellIndex].cloneNode(false); c.innerHTML="&nbsp;";
      r.cells[cell.cellIndex].after(c); });
  } else if (t === "col-") {
    if (tbl.rows[0].cells.length > 1) [...tbl.rows].forEach(r => r.cells[cell.cellIndex]?.remove());
  }
  markDirty(); hideMenus();
});
function cellFill(color) {
  const cell = currentCell();
  if (!cell) return alert("Поставьте курсор в ячейку таблицы");
  cell.style.background = color === "transparent" ? "" : color;
  markDirty(); hideMenus();
}

/* ---------- врезки ---------- */
$("#btn-callout").onclick = () =>
  exec("insertHTML", `<div class="callout">Здесь важное правило или определение…</div><p><br></p>`);

/* =================================================================
   ИЗОБРАЖЕНИЯ: загрузка, drag&drop, буфер, ресайз
================================================================= */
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
  const fd = new FormData(); fd.append("file", fileOrBlob, fileOrBlob.name || "paste.png");
  const r = await api("/api/upload", {method:"POST", body: fd});
  const img = document.createElement("img");
  img.src = r.url; img.style.width = "420px";
  insertAtPoint(img, x, y);
  markDirty(true);
}
function insertAtPoint(img, x, y) {
  const ed = $("#editor");
  if (x != null && y != null) {
    let range = null;
    if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(x, y);
    else if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x,y);
      range = document.createRange(); range.setStart(p.offsetNode,p.offset); range.collapse(true);
    }
    if (range && ed.contains(range.startContainer)) {
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
      sel.getRangeAt(0).insertNode(img); selectImage(img); return;
    }
  }
  ed.appendChild(img); ed.scrollTop = ed.scrollHeight; selectImage(img);
}

$("#btn-image").onclick = () => $("#file-image").click();
$("#file-image").onchange = e => { if (e.target.files[0]) uploadAndInsert(e.target.files[0]); e.target.value=""; };

/* drag & drop */
const ed = $("#editor");
ed.addEventListener("dragover", e => { e.preventDefault(); });
ed.addEventListener("drop", e => {
  const f = [...e.dataTransfer.files].find(f => f.type.startsWith("image/"));
  if (f) { e.preventDefault(); uploadAndInsert(f, e.clientX, e.clientY); }
});
/* вставка из буфера (Ctrl+V) */
ed.addEventListener("paste", e => {
  const item = [...(e.clipboardData?.items||[])].find(i => i.type.startsWith("image/"));
  if (item) { e.preventDefault(); uploadAndInsert(item.getAsFile()); }
});
/* ресайз перетаскиванием за угол */
ed.addEventListener("mousedown", e => {
  const img = e.target.closest("img"); if (!img) return;
  const rect = img.getBoundingClientRect();
  if (rect.right - e.clientX > 18 || rect.bottom - e.clientY > 18) return; // не за угла
  e.preventDefault();
  const startX = e.clientX, startW = img.getBoundingClientRect().width;
  const move = ev => { img.style.width = Math.max(60, startW + (ev.clientX - startX)) + "px"; };
  const up = () => { document.removeEventListener("mousemove", move);
                     document.removeEventListener("mouseup", up); markDirty(true); };
  document.addEventListener("mousemove", move);
  document.addEventListener("mouseup", up);
});
/* удаление выделенной картинки клавишей Delete на пустом редакторе не трогаем —
   пользователь может выделить картинку и нажать Backspace нативно */

/* =================================================================
   ПОИСК И ИЗБРАННОЕ
================================================================= */
let searchTimer;
$("#search-input").addEventListener("input", e => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  const box = $("#search-results");
  if (!q) { box.classList.add("hidden"); return; }
  searchTimer = setTimeout(async () => {
    const res = await api("/api/search?q=" + encodeURIComponent(q));
    box.classList.remove("hidden");
    box.innerHTML = res.length ? res.map(r => `
      <div class="sr" data-id="${r.id}">
        <b>${esc(r.title)}</b>
        <small>${esc((r.snippet||"").replace(/\s+/g," ").slice(0,110))}…</small>
        <span class="nb">${esc(r.nb_name)} · ${fmtDate(r.updated_at)}</span>
      </div>`).join("")
      : `<div class="sr"><small>Ничего не найдено</small></div>`;
    $$(".sr", box).forEach(el => el.onclick = async () => {
      box.classList.add("hidden"); $("#search-input").value="";
      await openPage(parseInt(el.dataset.id,10));
    });
  }, 250);
});
document.addEventListener("click", e => {
  if (!e.target.closest(".sb-search")) $("#search-results").classList.add("hidden");
});

$("#btn-favorites").onclick = async () => {
  const btn = $("#btn-favorites");
  btn.classList.toggle("active");
  const list = $("#notebook-list");
  if (!btn.classList.contains("active")) { await loadNotebooks(); return; }
  const favs = await api("/api/favorites");
  list.innerHTML = `<div class="fav-list">${favs.length ? "" :
    '<div class="empty-hint">Избранного пока нет — отмечайте конспекты звёздочкой ☆ над редактором</div>'}</div>`;
  const wrap = $(".fav-list", list);
  favs.forEach(p => {
    const row = renderPage(p);
    $("span:first-child", row).textContent = "⭐";
    $("small,.nb", row)?.remove?.();
    wrap.appendChild(row);
  });
};

/* =================================================================
   ЭКСПОРТ
================================================================= */
$("#btn-export-html").onclick = () => {
  if (!state.page) return;
  saveNow();
  const css = `body{font-family:Georgia,serif;max-width:820px;margin:40px auto;padding:0 20px;line-height:1.6}
    table{border-collapse:collapse}td,th{border:1px solid #999;padding:6px 10px}
    pre{background:#20242c;color:#d8e0ea;padding:14px;border-radius:10px;white-space:pre-wrap}
    .callout{border-left:5px solid #f5b301;background:#fff8e1;padding:12px 16px;border-radius:0 10px 10px 0}
    ul.checklist{list-style:none}ul.checklist li{display:flex;gap:8px}`;
  const html = `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">
    <title>${esc($("#page-title").value)}</title><style>${css}</style></head>
    <body><h1>${esc($("#page-title").value)}</h1>
    <p><i>Теги: ${(state.page.tags||[]).join(", ")}</i></p><hr>${$("#editor").innerHTML}</body></html>`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([html], {type:"text/html;charset=utf-8"}));
  a.download = ($("#page-title").value || "konspekt") + ".html";
  a.click();
};
$("#btn-export-pdf").onclick = () => {
  if (!state.page) return;
  if (state.mode === "book") {
    // печать всей «книги»: показываем содержимое текущего конспекта полностью
    $("#editor").scrollTop = 0;
  }
  window.print();
};

/* =================================================================
   СТАРТ
================================================================= */
loadNotebooks();
