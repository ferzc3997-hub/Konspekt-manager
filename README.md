# Konspekt-manager
Локальные конспекты по предметам: Flask + SQLite + ванильный JS.
Блокноты → вложенные разделы → страницы; тетрадные листы, режим книги,
rich-редактор, поиск, избранное, недавние, корзина с восстановлением, экспорт HTML/PDF.

## Запуск
    pip install -r requirements.txt
    python app.py            # http://127.0.0.1:5000
    python app.py --desktop  # отдельное окно

## Горячие клавиши
Ctrl+K — поиск · Ctrl+S — сохранить · ←/→ — листать книгу · Esc — закрыть окно

## Бэкап / перенос
Скопируй konspekt.db и папку uploads/ — там все конспекты и картинки.
Удалённое хранится в корзине 7 дней (до 30 записей), можно вернуть.

## Структура
app.py — сервер и API · database.py — SQLite · templates/index.html — каркас
static/css/style.css — темы и листы · static/js/app.js — логика · uploads/ — картинки
