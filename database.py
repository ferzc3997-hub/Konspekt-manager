"""database.py — слой работы с SQLite для Konspekt-manager.

Схема:
  notebooks   — блокноты (предметы): цвет обложки, иконка, избранное
  sections    — разделы (темы), поддержка вложенности через parent_id
  pages       — конспекты (страницы) внутри раздела
  tags        — теги страниц
"""

import os
import sqlite3
import json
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
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    color       TEXT DEFAULT '#4f8cff',
    icon        TEXT DEFAULT '📘',
    sheet_style TEXT DEFAULT 'blank',   -- blank | dark | lined | grid | paper
    view_mode   TEXT DEFAULT 'scroll',  -- scroll | book
    is_favorite INTEGER DEFAULT 0,
    created_at  TEXT,
    updated_at  TEXT
);

CREATE TABLE IF NOT EXISTS sections (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    notebook_id INTEGER NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    parent_id  INTEGER REFERENCES sections(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
);

CREATE TABLE IF NOT EXISTS pages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
    title      TEXT NOT NULL DEFAULT 'Без названия',
    content    TEXT DEFAULT '',
    tags       TEXT DEFAULT '[]',       -- JSON-массив тегов
    is_favorite INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_sections_nb ON sections(notebook_id);
CREATE INDEX IF NOT EXISTS idx_pages_sec ON pages(section_id);
"""


def init_db():
    conn = get_db()
    conn.executescript(SCHEMA)
    conn.commit()
    # Демо-данные при первом запуске
    if conn.execute("SELECT COUNT(*) c FROM notebooks").fetchone()["c"] == 0:
        _seed(conn)
    conn.close()


def _seed(conn):
    now = _now()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO notebooks(name,color,icon,sheet_style,view_mode,created_at,updated_at)"
        " VALUES('Русский язык','#e74c3c','📕','lined','scroll',?,?)", (now, now))
    nb1 = cur.lastrowid
    cur.execute(
        "INSERT INTO notebooks(name,color,icon,sheet_style,view_mode,created_at,updated_at)"
        " VALUES('История','#27ae60','📗','grid','scroll',?,?)", (now, now))
    nb2 = cur.lastrowid

    cur.execute("INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at)"
                " VALUES(?,NULL,'Фонетика',?,?)", (nb1, now, now))
    s1 = cur.lastrowid
    cur.execute("INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at)"
                " VALUES(?,NULL,'Синтаксис',?,?)", (nb1, now, now))
    s2 = cur.lastrowid
    cur.execute("INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at)"
                " VALUES(?,?, 'Орфоэпия',?,?)", (nb1, s1, now, now))
    cur.execute("INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at)"
                " VALUES(?,NULL,'Древняя Русь',?,?)", (nb2, now, now))
    s3 = cur.lastrowid

    demo = ("<h2>Правило</h2><div class='callout'>Ударение в русском языке свободное"
            " (подвижное) и не фиксированное.</div><p>Примеры: <b>тОрты</b>, "
            "<span style='background:#fff3a0'>звони́т</span>.</p>"
            "<ul><li>Гласные звуки</li><li>Согласные звуки</li></ul>")
    cur.execute("INSERT INTO pages(section_id,title,content,tags,is_favorite,created_at,updated_at)"
                " VALUES(?,?,?,?,?,?,?)",
                (s1, "Ударения", demo, json.dumps(["правило", "орфоэпия"]), 1, now, now))
    cur.execute("INSERT INTO pages(section_id,title,content,tags,created_at,updated_at)"
                " VALUES(?,?,?,?,?,?)",
                (s3, "Киевская Руса", "<h1>Киевская Русь</h1><p>Образование государства — 882 год.</p>",
                 json.dumps(["882", "Рюриковичи"]), now, now))
    conn.commit()


# ---------- helpers ----------

def row_to_dict(r):
    d = dict(r)
    if "tags" in d and isinstance(d["tags"], str):
        try:
            d["tags"] = json.loads(d["tags"])
        except Exception:
            d["tags"] = []
    for k in ("is_favorite",):
        if k in d:
            d[k] = bool(d[k])
    return d


# ---------- Notebook CRUD ----------

def list_notebooks():
    conn = get_db()
    rows = conn.execute("SELECT * FROM notebooks ORDER BY name").fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]


def get_notebook(nb_id):
    conn = get_db()
    r = conn.execute("SELECT * FROM notebooks WHERE id=?", (nb_id,)).fetchone()
    conn.close()
    return row_to_dict(r) if r else None


def create_notebook(name, color="#4f8cff", icon="📘"):
    conn = get_db()
    now = _now()
    cur = conn.execute(
        "INSERT INTO notebooks(name,color,icon,created_at,updated_at) VALUES(?,?,?,?,?)",
        (name, color, icon, now, now))
    conn.commit()
    nid = cur.lastrowid
    conn.close()
    return nid


def update_notebook(nb_id, **fields):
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
        vals += [_now(), nb_id]
        conn.execute(f"UPDATE notebooks SET {','.join(sets)}, updated_at=? WHERE id=?", vals)
        conn.commit()
    conn.close()


def delete_notebook(nb_id):
    conn = get_db()
    conn.execute("DELETE FROM notebooks WHERE id=?", (nb_id,))
    conn.commit()
    conn.close()


# ---------- Section CRUD ----------

def list_sections(nb_id):
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM sections WHERE notebook_id=? ORDER BY sort_order, name", (nb_id,)
    ).fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]


def create_section(nb_id, name, parent_id=None):
    conn = get_db()
    now = _now()
    cur = conn.execute(
        "INSERT INTO sections(notebook_id,parent_id,name,created_at,updated_at) VALUES(?,?,?,?,?)",
        (nb_id, parent_id, name, now, now))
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
    # защита от циклов
    conn = get_db()
    chain, cur_id = set(), sid
    while cur_id:
        r = conn.execute("SELECT parent_id FROM sections WHERE id=?", (cur_id,)).fetchone()
        if not r:
            break
        cur_id = r["parent_id"]
        if cur_id in chain:
            break
        chain.add(cur_id)
    if new_parent_id in chain or new_parent_id == sid:
        conn.close()
        return False
    conn.execute("UPDATE sections SET parent_id=?, updated_at=? WHERE id=?",
                 (new_parent_id, _now(), sid))
    conn.commit()
    conn.close()
    return True


def delete_section(sid):
    conn = get_db()
    conn.execute("DELETE FROM sections WHERE id=?", (sid,))
    conn.commit()
    conn.close()


# ---------- Page CRUD ----------

def list_pages(section_id):
    conn = get_db()
    rows = conn.execute(
        "SELECT id,title,is_favorite,updated_at,created_at FROM pages WHERE section_id=?"
        " ORDER BY sort_order, updated_at DESC", (section_id,)).fetchall()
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
    cur = conn.execute(
        "INSERT INTO pages(section_id,title,content,tags,created_at,updated_at) VALUES(?,?,?,'[]',?,?)",
        (section_id, title, "", now, now))
    conn.commit()
    pid = cur.lastrowid
    conn.close()
    return pid


def save_page(pid, title=None, content=None, tags=None, is_favorite=None):
    conn = get_db()
    if title is not None:
        conn.execute("UPDATE pages SET title=?, updated_at=? WHERE id=?", (title, _now(), pid))
    if content is not None:
        conn.execute("UPDATE pages SET content=?, updated_at=? WHERE id=?", (content, _now(), pid))
    if tags is not None:
        conn.execute("UPDATE pages SET tags=?, updated_at=? WHERE id=?",
                     (json.dumps(tags, ensure_ascii=False), _now(), pid))
    if is_favorite is not None:
        conn.execute("UPDATE pages SET is_favorite=?, updated_at=? WHERE id=?",
                     (int(bool(is_favorite)), _now(), pid))
    conn.commit()
    conn.close()


def move_page(pid, new_section_id):
    conn = get_db()
    conn.execute("UPDATE pages SET section_id=?, updated_at=? WHERE id=?",
                 (new_section_id, _now(), pid))
    conn.commit()
    conn.close()


def delete_page(pid):
    conn = get_db()
    conn.execute("DELETE FROM pages WHERE id=?", (pid,))
    conn.commit()
    conn.close()


def favorite_pages():
    conn = get_db()
    rows = conn.execute(
        "SELECT p.*, n.name nb_name, n.color nb_color FROM pages p "
        "JOIN sections s ON s.id=p.section_id JOIN notebooks n ON n.id=s.notebook_id "
        "WHERE p.is_favorite=1 ORDER BY p.updated_at DESC").fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]


def search_all(q):
    conn = get_db()
    like = f"%{q}%"
    rows = conn.execute(
        "SELECT p.id,p.title,p.updated_at,n.name nb_name,n.color nb_color,"
        " substr(REPLACE(REPLACE(REPLACE(p.content,'<',' <'),'>','> '),'\n',' '),1,160) snippet "
        "FROM pages p JOIN sections s ON s.id=p.section_id JOIN notebooks n ON n.id=s.notebook_id "
        "WHERE p.title LIKE ? OR p.content LIKE ? ORDER BY p.updated_at DESC LIMIT 50",
        (like, like)).fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]
