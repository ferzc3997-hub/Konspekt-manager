"""database.py — SQLite-слой Konspekt-manager.
notebooks → sections (вложенные) → pages; trash — корзина с восстановлением."""

import os
import re
import json
import sqlite3
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "konspekt.db")


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


SCHEMA = """
CREATE TABLE IF NOT EXISTS notebooks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    color TEXT DEFAULT '#4f8cff',
    icon TEXT DEFAULT '📘',
    sheet_style TEXT DEFAULT 'blank',
    view_mode TEXT DEFAULT 'scroll',
    is_favorite INTEGER DEFAULT 0,
    created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    notebook_id INTEGER NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES sections(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'Без названия',
    content TEXT DEFAULT '',
    tags TEXT DEFAULT '[]',
    is_favorite INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS trash (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT, title TEXT, payload TEXT, deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sections_nb ON sections(notebook_id);
CREATE INDEX IF NOT EXISTS idx_pages_sec ON pages(section_id);
"""


def init_db():
    conn = get_db()
    conn.executescript(SCHEMA)
    conn.execute("DELETE FROM trash WHERE deleted_at < datetime('now','-7 days')")
    conn.commit()
    if conn.execute("SELECT COUNT(*) c FROM notebooks").fetchone()["c"] == 0:
        _seed(conn)
    conn.close()


def _seed(conn):
    now = _now()
    cur = conn.cursor()
    cur.execute("INSERT INTO notebooks(name,color,icon,sheet_style,view_mode,created_at,updated_at)"
                " VALUES('Русский язык','#e5484d','📕','lined','scroll',?,?)", (now, now))
    nb1 = cur.lastrowid
    cur.execute("INSERT INTO notebooks(name,color,icon,sheet_style,view_mode,created_at,updated_at)"
                " VALUES('История','#2f9e6e','📗','grid','scroll',?,?)", (now, now))
    nb2 = cur.lastrowid
    cur.execute("INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at)"
                " VALUES(?,NULL,'Фонетика',?,?)", (nb1, now, now))
    s1 = cur.lastrowid
    cur.execute("INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at)"
                " VALUES(?,NULL,'Синтаксис',?,?)", (nb1, now, now))
    cur.execute("INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at)"
                " VALUES(?,?,'Орфоэпия',?,?)", (nb1, s1, now, now))
    cur.execute("INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at)"
                " VALUES(?,NULL,'Древняя Русь',?,?)", (nb2, now, now))
    s3 = cur.lastrowid
    demo = ("<h2>Правило</h2><div class='callout'>Ударение в русском языке свободное "
            "(подвижное) и не фиксированное.</div><p>Примеры: <b>тОрты</b>, "
            "<span style='background:#fff3a0'>звони́т</span>.</p>"
            "<ul class='checklist'><li><input type='checkbox' checked><span>Выучить правило</span></li>"
            "<li><input type='checkbox'><span>Решить упражнения 12–15</span></li></ul>")
    cur.execute("INSERT INTO pages(section_id,title,content,tags,is_favorite,created_at,updated_at)"
                " VALUES(?,?,?,?,?,?,?)",
                (s1, "Ударения", demo, json.dumps(["правило", "орфоэпия"], ensure_ascii=False), 1, now, now))
    cur.execute("INSERT INTO pages(section_id,title,content,tags,created_at,updated_at)"
                " VALUES(?,?,?,?,?,?)",
                (s3, "Киевская Русь",
                 "<h1>Киевская Русь</h1><p>Образование государства — <b>882 год</b>.</p>"
                 "<table><tbody><tr><td><b>Князь</b></td><td><b>Годы</b></td></tr>"
                 "<tr><td>Олег</td><td>879–912</td></tr><tr><td>Игорь</td><td>912–945</td></tr></tbody></table>",
                 json.dumps(["882", "Рюриковичи"], ensure_ascii=False), now, now))
    conn.commit()


def row_to_dict(r):
    d = dict(r)
    if "tags" in d and isinstance(d["tags"], str):
        try:
            d["tags"] = json.loads(d["tags"])
        except Exception:
            d["tags"] = []
    if "is_favorite" in d:
        d["is_favorite"] = bool(d["is_favorite"])
    return d


# ---------- Notebooks ----------
def list_notebooks():
    conn = get_db()
    rows = conn.execute("SELECT * FROM notebooks ORDER BY name").fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]


def get_notebook(nid):
    conn = get_db()
    r = conn.execute("SELECT * FROM notebooks WHERE id=?", (nid,)).fetchone()
    conn.close()
    return row_to_dict(r) if r else None


def create_notebook(name, color="#4f8cff", icon="📘"):
    conn = get_db()
    now = _now()
    cur = conn.execute("INSERT INTO notebooks(name,color,icon,created_at,updated_at) VALUES(?,?,?,?,?)",
                       (name, color, icon, now, now))
    conn.commit()
    nid = cur.lastrowid
    conn.close()
    return nid


def update_notebook(nid, **fields):
    allowed = {"name", "color", "icon", "sheet_style", "view_mode", "is_favorite"}
    conn = get_db()
    sets, vals = [], []
    for k, v in fields.items():
        if k in allowed:
            if k == "is_favorite":
                v = int(bool(v))
            sets.append(f"{k}=?")
            vals.append(v)
    if sets:
        vals += [_now(), nid]
        conn.execute(f"UPDATE notebooks SET {','.join(sets)}, updated_at=? WHERE id=?", vals)
        conn.commit()
    conn.close()


# ---------- Sections ----------
def list_sections(nb_id):
    conn = get_db()
    rows = conn.execute("SELECT * FROM sections WHERE notebook_id=? ORDER BY sort_order, name",
                        (nb_id,)).fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]


def all_sections():
    conn = get_db()
    rows = conn.execute("SELECT s.*, n.name nb_name, n.icon nb_icon FROM sections s "
                        "JOIN notebooks n ON n.id=s.notebook_id ORDER BY n.name, s.name").fetchall()
    conn.close()
    return [dict(r) for r in rows]


def create_section(nb_id, name, parent_id=None):
    conn = get_db()
    now = _now()
    cur = conn.execute("INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at)"
                       " VALUES(?,?,?,?,?)", (nb_id, parent_id, name, now, now))
    conn.commit()
    sid = cur.lastrowid
    conn.close()
    return sid


def rename_section(sid, name):
    conn = get_db()
    conn.execute("UPDATE sections SET name=?, updated_at=? WHERE id=?", (name, _now(), sid))
    conn.commit()
    conn.close()


def move_section(sid, new_parent_id):
    conn = get_db()
    cur_id = new_parent_id          # новый родитель не должен быть потомком sid
    while cur_id:
        if cur_id == sid:
            conn.close()
            return False
        r = conn.execute("SELECT parent_id FROM sections WHERE id=?", (cur_id,)).fetchone()
        cur_id = r["parent_id"] if r else None
    conn.execute("UPDATE sections SET parent_id=?, updated_at=? WHERE id=?",
                 (new_parent_id, _now(), sid))
    conn.commit()
    conn.close()
    return True


# ---------- Pages ----------
def list_pages(section_id):
    conn = get_db()
    rows = conn.execute("SELECT id,title,is_favorite,updated_at,created_at,section_id FROM pages"
                        " WHERE section_id=? ORDER BY sort_order, updated_at DESC",
                        (section_id,)).fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]


def get_page(pid):
    conn = get_db()
    r = conn.execute("SELECT * FROM pages WHERE id=?", (pid,)).fetchone()
    conn.close()
    return row_to_dict(r) if r else None


def create_page(section_id, title="Без названия"):
    conn = get_db()
    now = _now()
    order = conn.execute("SELECT COALESCE(MAX(sort_order),-1)+1 m FROM pages WHERE section_id=?",
                         (section_id,)).fetchone()["m"]
    cur = conn.execute("INSERT INTO pages(section_id,title,content,tags,sort_order,created_at,updated_at)"
                       " VALUES(?,?,?,'[]',?,?,?)", (section_id, title, "", order, now, now))
    conn.commit()
    pid = cur.lastrowid
    conn.close()
    return pid


def save_page(pid, title=None, content=None, tags=None, is_favorite=None):
    conn = get_db()
    now = _now()
    if title is not None:
        conn.execute("UPDATE pages SET title=?, updated_at=? WHERE id=?", (title, now, pid))
    if content is not None:
        conn.execute("UPDATE pages SET content=?, updated_at=? WHERE id=?", (content, now, pid))
    if tags is not None:
        conn.execute("UPDATE pages SET tags=?, updated_at=? WHERE id=?",
                     (json.dumps(tags, ensure_ascii=False), now, pid))
    if is_favorite is not None:
        conn.execute("UPDATE pages SET is_favorite=?, updated_at=? WHERE id=?",
                     (int(bool(is_favorite)), now, pid))
    conn.commit()
    conn.close()


def move_page(pid, new_section_id):
    conn = get_db()
    order = conn.execute("SELECT COALESCE(MAX(sort_order),-1)+1 m FROM pages WHERE section_id=?",
                         (new_section_id,)).fetchone()["m"]
    conn.execute("UPDATE pages SET section_id=?, sort_order=?, updated_at=? WHERE id=?",
                 (new_section_id, order, _now(), pid))
    conn.commit()
    conn.close()


def reorder_page(pid, section_id, before_id=None):
    conn = get_db()
    rows = conn.execute("SELECT id FROM pages WHERE section_id=? ORDER BY sort_order, updated_at DESC",
                        (section_id,)).fetchall()
    ids = [r["id"] for r in rows if r["id"] != pid]
    if before_id in ids:
        ids.insert(ids.index(before_id), pid)
    else:
        ids.append(pid)
    for i, x in enumerate(ids):
        conn.execute("UPDATE pages SET sort_order=?, section_id=? WHERE id=?", (i, section_id, x))
    conn.commit()
    conn.close()


def favorite_pages():
    conn = get_db()
    rows = conn.execute(
        "SELECT p.id,p.title,p.section_id,p.is_favorite,p.updated_at,n.name nb_name,"
        " n.color nb_color,n.icon nb_icon,s.name sec_name FROM pages p "
        "JOIN sections s ON s.id=p.section_id JOIN notebooks n ON n.id=s.notebook_id "
        "WHERE p.is_favorite=1 ORDER BY p.updated_at DESC").fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]


def recent_pages():
    conn = get_db()
    rows = conn.execute(
        "SELECT p.id,p.title,p.section_id,p.is_favorite,p.updated_at,n.name nb_name,"
        " n.color nb_color,n.icon nb_icon,s.name sec_name FROM pages p "
        "JOIN sections s ON s.id=p.section_id JOIN notebooks n ON n.id=s.notebook_id "
        "ORDER BY p.updated_at DESC LIMIT 60").fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]


def search_all(q):
    conn = get_db()
    like = f"%{q}%"
    rows = conn.execute(
        "SELECT p.id,p.title,p.content,p.updated_at,n.name nb_name,n.icon nb_icon "
        "FROM pages p JOIN sections s ON s.id=p.section_id JOIN notebooks n ON n.id=s.notebook_id "
        "WHERE p.title LIKE ? OR p.content LIKE ? ORDER BY p.updated_at DESC LIMIT 50",
        (like, like)).fetchall()
    conn.close()
    out = []
    for r in rows:
        d = dict(r)
        text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", d.pop("content") or "")).strip()
        d["snippet"] = text[:160]
        out.append(d)
    return out


# ---------- Корзина ----------
def _snapshot(conn, kind, oid):
    if kind == "notebook":
        r = conn.execute("SELECT * FROM notebooks WHERE id=?", (oid,)).fetchone()
        if not r:
            return None
        nb = dict(r)
        secs = [dict(x) for x in conn.execute("SELECT * FROM sections WHERE notebook_id=?", (oid,))]
        pgs = []
        for s in secs:
            pgs += [dict(x) for x in conn.execute("SELECT * FROM pages WHERE section_id=?", (s["id"],))]
        return nb["name"], {"notebook": nb, "sections": secs, "pages": pgs}
    if kind == "section":
        secs, stack = [], [oid]
        while stack:
            cur = stack.pop()
            r = conn.execute("SELECT * FROM sections WHERE id=?", (cur,)).fetchone()
            if not r:
                continue
            secs.append(dict(r))
            stack += [x["id"] for x in conn.execute("SELECT id FROM sections WHERE parent_id=?", (cur,))]
        if not secs:
            return None
        pgs = []
        for s in secs:
            pgs += [dict(x) for x in conn.execute("SELECT * FROM pages WHERE section_id=?", (s["id"],))]
        return secs[0]["name"], {"sections": secs, "pages": pgs}
    r = conn.execute("SELECT * FROM pages WHERE id=?", (oid,)).fetchone()
    if not r:
        return None
    p = dict(r)
    return p["title"], {"pages": [p]}


def _to_trash(conn, kind, oid):
    snap = _snapshot(conn, kind, oid)
    if not snap:
        return None
    title, payload = snap
    cur = conn.execute("INSERT INTO trash(kind,title,payload,deleted_at) VALUES(?,?,?,?)",
                       (kind, title, json.dumps(payload, ensure_ascii=False), _now()))
    return cur.lastrowid


def _trim_trash():
    conn = get_db()
    conn.execute("DELETE FROM trash WHERE id NOT IN (SELECT id FROM trash ORDER BY id DESC LIMIT 30)")
    conn.commit()
    conn.close()


def delete_notebook(nid):
    conn = get_db()
    tid = _to_trash(conn, "notebook", nid)
    conn.execute("DELETE FROM notebooks WHERE id=?", (nid,))
    conn.commit()
    conn.close()
    _trim_trash()
    return tid


def delete_section(sid):
    conn = get_db()
    tid = _to_trash(conn, "section", sid)
    conn.execute("DELETE FROM sections WHERE id=?", (sid,))
    conn.commit()
    conn.close()
    _trim_trash()
    return tid


def delete_page(pid):
    conn = get_db()
    tid = _to_trash(conn, "page", pid)
    conn.execute("DELETE FROM pages WHERE id=?", (pid,))
    conn.commit()
    conn.close()
    _trim_trash()
    return tid


def list_trash():
    conn = get_db()
    rows = conn.execute("SELECT id,kind,title,deleted_at FROM trash ORDER BY id DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


def purge_trash(tid):
    conn = get_db()
    conn.execute("DELETE FROM trash WHERE id=?", (tid,))
    conn.commit()
    conn.close()


def restore(tid):
    conn = get_db()
    row = conn.execute("SELECT * FROM trash WHERE id=?", (tid,)).fetchone()
    if not row:
        conn.close()
        return {"error": "Запись уже восстановлена или удалена"}
    data = json.loads(row["payload"])
    nb = data.get("notebook")
    secs = data.get("sections", [])
    pgs = data.get("pages", [])
    if nb and conn.execute("SELECT 1 FROM notebooks WHERE id=?", (nb["id"],)).fetchone():
        conn.close()
        return {"error": "Блокнот уже существует"}
    sec_ids = {s["id"] for s in secs}
    for p in pgs:
        if p["section_id"] not in sec_ids and not conn.execute(
                "SELECT 1 FROM sections WHERE id=?", (p["section_id"],)).fetchone():
            conn.close()
            return {"error": "Раздел конспекта удалён — сначала восстановите раздел"}
    conn.execute("PRAGMA foreign_keys=OFF")
    try:
        if nb:
            conn.execute("INSERT INTO notebooks(id,name,color,icon,sheet_style,view_mode,is_favorite,"
                         "created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                         (nb["id"], nb["name"], nb["color"], nb["icon"], nb["sheet_style"],
                          nb["view_mode"], nb["is_favorite"], nb["created_at"], nb["updated_at"]))
        for s in secs:
            parent = s["parent_id"]
            if parent is not None and parent not in sec_ids and not conn.execute(
                    "SELECT 1 FROM sections WHERE id=?", (parent,)).fetchone():
                parent = None
            conn.execute("INSERT INTO sections(id,notebook_id,parent_id,name,sort_order,created_at,"
                         "updated_at) VALUES(?,?,?,?,?,?,?)",
                         (s["id"], s["notebook_id"], parent, s["name"], s["sort_order"],
                          s["created_at"], s["updated_at"]))
        for p in pgs:
            conn.execute("INSERT INTO pages(id,section_id,title,content,tags,is_favorite,sort_order,"
                         "created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",
                         (p["id"], p["section_id"], p["title"], p["content"], p["tags"],
                          p["is_favorite"], p["sort_order"], p["created_at"], p["updated_at"]))
        conn.execute("DELETE FROM trash WHERE id=?", (tid,))
        conn.commit()
    finally:
        conn.execute("PRAGMA foreign_keys=ON")
        conn.close()
    return {"ok": True, "kind": row["kind"],
            "notebook_id": nb["id"] if nb else (secs[0]["notebook_id"] if secs else None),
            "page_id": pgs[0]["id"] if pgs else None}
