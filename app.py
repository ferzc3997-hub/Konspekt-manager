"""app.py — Flask-сервер Konspekt-manager.

Запуск:  python app.py            (браузер, http://127.0.0.1:5000)
         python app.py --desktop   (отдельное окно через pywebview)
"""

import os
import uuid
from flask import Flask, request, jsonify, render_template, send_from_directory, abort


def _detect_image(data: bytes):
    """Определяет тип изображения по сигнатуре (без imghdr, удалён в 3.13)."""
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:2] == b"BM":
        return "bmp"
    return None

import database as db

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_DIR = os.path.join(BASE_DIR, "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024  # 32 МБ на изображения

db.init_db()


# ---------- HTML ----------

@app.route("/")
def index():
    return render_template("index.html")


# ---------- Notebooks ----------

@app.route("/api/notebooks")
def api_notebooks():
    return jsonify(db.list_notebooks())


@app.route("/api/notebooks", methods=["POST"])
def api_create_notebook():
    d = request.get_json(force=True)
    nid = db.create_notebook(d.get("name", "Новый блокнот"),
                             d.get("color", "#4f8cff"), d.get("icon", "📘"))
    return jsonify({"id": nid})


@app.route("/api/notebooks/<int:nid>", methods=["PATCH", "DELETE"])
def api_notebook(nid):
    if request.method == "DELETE":
        db.delete_notebook(nid)
        return jsonify({"ok": True})
    d = request.get_json(force=True)
    db.update_notebook(nid, **d)
    return jsonify(db.get_notebook(nid))


@app.route("/api/notebooks/<int:nid>/tree")
def api_tree(nid):
    sections = db.list_sections(nid)
    pages_by_sec = {s["id"]: db.list_pages(s["id"]) for s in sections}
    return jsonify({"notebook": db.get_notebook(nid),
                    "sections": sections, "pages": pages_by_sec})


# ---------- Sections ----------

@app.route("/api/sections", methods=["POST"])
def api_create_section():
    d = request.get_json(force=True)
    sid = db.create_section(d["notebook_id"], d.get("name", "Новый раздел"),
                            d.get("parent_id"))
    return jsonify({"id": sid})


@app.route("/api/sections/<int:sid>", methods=["PATCH", "DELETE"])
def api_section(sid):
    if request.method == "DELETE":
        db.delete_section(sid)
        return jsonify({"ok": True})
    d = request.get_json(force=True)
    if "name" in d:
        db.rename_section(sid, d["name"])
    if "parent_id" in d:
        ok = db.move_section(sid, d["parent_id"])
        if not ok:
            return jsonify({"error": "Нельзя переместить раздел внутрь самого себя"}), 400
    return jsonify({"ok": True})


# ---------- Pages ----------

@app.route("/api/pages", methods=["POST"])
def api_create_page():
    d = request.get_json(force=True)
    pid = db.create_page(d["section_id"], d.get("title", "Без названия"))
    return jsonify({"id": pid})


@app.route("/api/pages/<int:pid>")
def api_page(pid):
    p = db.get_page(pid)
    if not p:
        abort(404)
    nb = db.get_notebook(p["section_id"] and _nb_of_section(p["section_id"]))
    return jsonify({"page": p, "notebook": nb})


def _nb_of_section(sid):
    conn = db.get_db()
    r = conn.execute("SELECT n.id FROM sections s JOIN notebooks n ON n.id=s.notebook_id"
                     " WHERE s.id=?", (sid,)).fetchone()
    conn.close()
    return r["id"] if r else None


@app.route("/api/pages/<int:pid>", methods=["PUT", "PATCH", "DELETE"])
def api_page_mutate(pid):
    if request.method == "DELETE":
        db.delete_page(pid)
        return jsonify({"ok": True})
    d = request.get_json(force=True)
    db.save_page(pid,
                 title=d.get("title"),
                 content=d.get("content"),
                 tags=d.get("tags"),
                 is_favorite=d.get("is_favorite"))
    return jsonify({"ok": True, "saved_at": db._now()})


@app.route("/api/pages/<int:pid>/move", methods=["POST"])
def api_move_page(pid):
    d = request.get_json(force=True)
    db.move_page(pid, d["section_id"])
    return jsonify({"ok": True})


# ---------- Search & favorites ----------

@app.route("/api/search")
def api_search():
    q = request.args.get("q", "").strip()
    if not q:
        return jsonify([])
    return jsonify(db.search_all(q))


@app.route("/api/favorites")
def api_favorites():
    return jsonify(db.favorite_pages())


# ---------- Uploads (изображения) ----------

ALLOWED_IMG = {"png", "jpeg", "gif", "webp", "bmp"}


@app.route("/api/upload", methods=["POST"])
def api_upload():
    f = request.files.get("file")
    if not f or not f.filename:
        return jsonify({"error": "Файл не передан"}), 400
    data = f.read()
    ext = _detect_image(data)
    if ext not in ALLOWED_IMG:
        return jsonify({"error": "Можно загружать только изображения (png/jpg/gif/webp/bmp)"}), 400
    name = f"{uuid.uuid4().hex}.{ext if ext != 'jpeg' else 'jpg'}"
    with open(os.path.join(UPLOAD_DIR, name), "wb") as out:
        out.write(data)
    return jsonify({"url": f"/uploads/{name}"})


@app.route("/uploads/<path:fname>")
def serve_upload(fname):
    return send_from_directory(UPLOAD_DIR, fname)


# ---------- Desktop mode ----------

def run_desktop(port=5000):
    try:
        import webview
    except ImportError:
        print("pywebview не установлен (pip install pywebview). Открываю в браузере.")
        import webbrowser, threading
        threading.Timer(1.0, lambda: webbrowser.open(f"http://127.0.0.1:{port}")).start()
        app.run(port=port, debug=False)
        return
    import threading
    t = threading.Thread(target=lambda: app.run(port=port, debug=False), daemon=True)
    t.start()
    webview.create_window("Konspekt-manager", f"http://127.0.0.1:{port}",
                          width=1280, height=820)
    webview.start()


if __name__ == "__main__":
    import sys
    if "--desktop" in sys.argv:
        run_desktop()
    else:
        print("Konspekt-manager: http://127.0.0.1:5000  (добавьте --desktop для окна приложения)")
        app.run(port=5000, debug=True)
