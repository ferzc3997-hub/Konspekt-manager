"""app.py — Flask-сервер Konspekt-manager.
Запуск: python app.py  |  python app.py --desktop"""

import os
import sys
import uuid
import threading

from flask import Flask, request, jsonify, render_template, send_from_directory, abort

import database as db

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_DIR = os.path.join(BASE_DIR, "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

app = Flask(__name__, static_folder="static", template_folder="templates")
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024
db.init_db()


def _detect_image(data: bytes):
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
        tid = db.delete_notebook(nid)
        return jsonify({"ok": True, "trash_id": tid})
    db.update_notebook(nid, **request.get_json(force=True))
    return jsonify(db.get_notebook(nid))


@app.route("/api/notebooks/<int:nid>/tree")
def api_tree(nid):
    sections = db.list_sections(nid)
    pages = {s["id"]: db.list_pages(s["id"]) for s in sections}
    return jsonify({"notebook": db.get_notebook(nid), "sections": sections, "pages": pages})


# ---------- Sections ----------
@app.route("/api/sections")
def api_all_sections():
    return jsonify(db.all_sections())


@app.route("/api/sections", methods=["POST"])
def api_create_section():
    d = request.get_json(force=True)
    sid = db.create_section(d["notebook_id"], d.get("name", "Новый раздел"), d.get("parent_id"))
    return jsonify({"id": sid})


@app.route("/api/sections/<int:sid>", methods=["PATCH", "DELETE"])
def api_section(sid):
    if request.method == "DELETE":
        tid = db.delete_section(sid)
        return jsonify({"ok": True, "trash_id": tid})
    d = request.get_json(force=True)
    if "name" in d:
        db.rename_section(sid, d["name"])
    if "parent_id" in d:
        if not db.move_section(sid, d["parent_id"]):
            return jsonify({"error": "Нельзя переместить раздел внутрь самого себя"}), 400
    return jsonify({"ok": True})


# ---------- Pages ----------
@app.route("/api/pages", methods=["POST"])
def api_create_page():
    d = request.get_json(force=True)
    return jsonify({"id": db.create_page(d["section_id"], d.get("title", "Без названия"))})


def _nb_of_section(sid):
    conn = db.get_db()
    r = conn.execute("SELECT n.id FROM sections s JOIN notebooks n ON n.id=s.notebook_id"
                     " WHERE s.id=?", (sid,)).fetchone()
    conn.close()
    return r["id"] if r else None


@app.route("/api/pages/<int:pid>")
def api_page(pid):
    p = db.get_page(pid)
    if not p:
        abort(404)
    return jsonify({"page": p, "notebook": db.get_notebook(_nb_of_section(p["section_id"]))})


@app.route("/api/pages/<int:pid>", methods=["PUT", "PATCH", "DELETE"])
def api_page_mutate(pid):
    if request.method == "DELETE":
        tid = db.delete_page(pid)
        return jsonify({"ok": True, "trash_id": tid})
    d = request.get_json(force=True)
    db.save_page(pid, title=d.get("title"), content=d.get("content"),
                 tags=d.get("tags"), is_favorite=d.get("is_favorite"))
    return jsonify({"ok": True, "saved_at": db._now()})


@app.route("/api/pages/<int:pid>/move", methods=["POST"])
def api_move_page(pid):
    db.move_page(pid, request.get_json(force=True)["section_id"])
    return jsonify({"ok": True})


@app.route("/api/pages/<int:pid>/reorder", methods=["POST"])
def api_reorder_page(pid):
    d = request.get_json(force=True)
    db.reorder_page(pid, d["section_id"], d.get("before_id"))
    return jsonify({"ok": True})


# ---------- Поиск / избранное / недавнее ----------
@app.route("/api/search")
def api_search():
    q = request.args.get("q", "").strip()
    return jsonify(db.search_all(q) if q else [])


@app.route("/api/favorites")
def api_favorites():
    return jsonify(db.favorite_pages())


@app.route("/api/recent")
def api_recent():
    return jsonify(db.recent_pages())


# ---------- Корзина ----------
@app.route("/api/trash")
def api_trash():
    return jsonify(db.list_trash())


@app.route("/api/trash/<int:tid>", methods=["DELETE"])
def api_purge(tid):
    db.purge_trash(tid)
    return jsonify({"ok": True})


@app.route("/api/restore/<int:tid>", methods=["POST"])
def api_restore(tid):
    res = db.restore(tid)
    return jsonify(res), (409 if "error" in res else 200)


# ---------- Изображения ----------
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
    name = f"{uuid.uuid4().hex}.{'jpg' if ext == 'jpeg' else ext}"
    with open(os.path.join(UPLOAD_DIR, name), "wb") as out:
        out.write(data)
    return jsonify({"url": f"/uploads/{name}"})


@app.route("/uploads/<path:fname>")
def serve_upload(fname):
    return send_from_directory(UPLOAD_DIR, fname)


# ---------- Desktop ----------
def run_desktop(port=5000):
    try:
        import webview
    except ImportError:
        print("pywebview не установлен — открываю в браузере.")
        import webbrowser
        threading.Timer(1.0, lambda: webbrowser.open(f"http://127.0.0.1:{port}")).start()
        app.run(port=port, debug=False)
        return
    threading.Thread(target=lambda: app.run(port=port, debug=False), daemon=True).start()
    webview.create_window("Konspekt-manager", f"http://127.0.0.1:{port}", width=1280, height=820)
    webview.start()


if __name__ == "__main__":
    if "--desktop" in sys.argv:
        run_desktop()
    else:
        print("Konspekt-manager: http://127.0.0.1:5000  (--desktop для окна приложения)")
        app.run(port=5000, debug=True)
