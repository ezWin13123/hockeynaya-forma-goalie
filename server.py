import base64
import hashlib
import hmac
import html
import http.server
import json
import os
import re
import secrets
import socketserver
import threading
import time
import urllib.parse
import urllib.request
from collections import defaultdict, deque
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "data" / "db.json"
PORT = int(os.environ.get("PORT", 8080))
def normalize_webapp_url(raw_url):
    u = str(raw_url or "").strip().rstrip("/")
    if not u or ".railway.internal" in u:
        return "https://hockeynaya-forma-goalie-production.up.railway.app"
    if u.startswith("http://"):
        u = "https://" + u[len("http://"):]
    elif not u.startswith("https://"):
        u = "https://" + u
    return u


APP_URL = normalize_webapp_url(
    os.environ.get("APP_URL")
    or os.environ.get("RAILWAY_PUBLIC_DOMAIN")
    or os.environ.get("RENDER_EXTERNAL_URL")
    or "https://hockeynaya-forma-goalie-production.up.railway.app"
)

# Permanent admin Telegram IDs — cannot be removed via settings
PERMANENT_ADMIN_IDS = ["1788563985", "368918854"]
DEFAULT_BOT_TOKEN = "9182989685:AAHINy77peWG5Zytr169QaJXEAj7RAf86Rs"

# Server secret for signing admin session tokens (derived deterministically or env-provided)
SESSION_SECRET = (
    os.environ.get("SESSION_SECRET")
    or hashlib.sha256(f"{DEFAULT_BOT_TOKEN}:hfg-shield-v1".encode("utf-8")).hexdigest()
).encode("utf-8")
SESSION_TTL_SECONDS = 86400  # 24 hours

# Strict upload & body size limits
MAX_JSON_BODY_BYTES = 256 * 1024        # 256 KB for regular API requests
MAX_UPLOAD_BODY_BYTES = 7 * 1024 * 1024 # 7 MB base64 (~5 MB raw image)
MAX_CONCURRENT_REQUESTS = 64
REQUEST_SOCKET_TIMEOUT = 15

# Blocked static files / directories (prevent reading db.json, server.py, secrets)
BLOCKED_PATH_PREFIXES = ("/data/", "/data", "/.git", "/__pycache__")
BLOCKED_EXACT_FILES = {
    "/server.py", "/render.yaml", "/requirements.txt", "/.gitignore",
    "/readme.md", "/.env", "/db.json",
}

DB_LOCK = threading.Lock()
CONN_SEMAPHORE = threading.BoundedSemaphore(MAX_CONCURRENT_REQUESTS)


class SecurityGuard:
    """In-memory multi-tier DDoS / rate-limit / brute-force protection with auto-ban & memory caps."""

    def __init__(self):
        self._lock = threading.Lock()
        self._hits = defaultdict(deque)          # (bucket, ip) -> deque of timestamps
        self._violations = defaultdict(deque)    # ip -> deque of violation timestamps
        self._banned_until = {}                  # ip -> unix timestamp
        self._last_order_sig = {}                # (ip, sig) -> unix timestamp
        self._blocked_total = 0
        self._last_gc = time.time()

    def _gc_locked(self, now):
        if now - self._last_gc < 120:
            return
        self._last_gc = now
        expired_bans = [ip for ip, until in self._banned_until.items() if until <= now]
        for ip in expired_bans:
            del self._banned_until[ip]
        # Cap memory usage under heavy distributed DDoS
        if len(self._hits) > 5000:
            self._hits.clear()
        if len(self._violations) > 5000:
            self._violations.clear()
        if len(self._last_order_sig) > 2000:
            self._last_order_sig.clear()

    def is_banned(self, ip):
        now = time.time()
        with self._lock:
            self._gc_locked(now)
            until = self._banned_until.get(ip, 0)
            if until > now:
                self._blocked_total += 1
                return int(until - now) + 1
            if ip in self._banned_until:
                del self._banned_until[ip]
            return 0

    def check_rate(self, ip, bucket, limit, window_sec, auto_ban_sec=900):
        """Return (allowed: bool, retry_after: int)."""
        now = time.time()
        key = (bucket, ip)
        with self._lock:
            self._gc_locked(now)
            dq = self._hits[key]
            cutoff = now - window_sec
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= limit:
                self._blocked_total += 1
                vq = self._violations[ip]
                v_cut = now - 300
                while vq and vq[0] < v_cut:
                    vq.popleft()
                vq.append(now)
                if len(vq) >= 3:
                    self._banned_until[ip] = now + auto_ban_sec
                    return False, auto_ban_sec
                retry = max(1, int(window_sec - (now - dq[0])))
                return False, retry
            dq.append(now)
            return True, 0

    def record_auth_failure(self, ip):
        """Brute-force protection: 8 failed logins in 10 min -> 5 min cooldown on auth only."""
        allowed, retry = self.check_rate(ip, "auth_fail", limit=8, window_sec=600, auto_ban_sec=300)
        return retry

    def clear_ip(self, ip):
        """Clear bans/violations for an IP after a successful verified admin login."""
        with self._lock:
            self._banned_until.pop(ip, None)
            self._violations.pop(ip, None)
            for key in [k for k in self._hits if k[1] == ip]:
                self._hits.pop(key, None)

    def is_duplicate_order(self, ip, signature, cooldown_sec=45):
        now = time.time()
        key = (ip, signature)
        with self._lock:
            prev = self._last_order_sig.get(key, 0)
            if now - prev < cooldown_sec:
                self._blocked_total += 1
                return True
            self._last_order_sig[key] = now
            return False

    def stats(self):
        now = time.time()
        with self._lock:
            active_bans = sum(1 for until in self._banned_until.values() if until > now)
            return {
                "activeBans": active_bans,
                "blockedTotal": self._blocked_total,
                "maxConcurrent": MAX_CONCURRENT_REQUESTS,
            }


GUARD = SecurityGuard()


def issue_admin_token(subject="admin"):
    exp = int(time.time()) + SESSION_TTL_SECONDS
    nonce = secrets.token_hex(8)
    payload = f"{subject}|{exp}|{nonce}"
    sig = hmac.new(SESSION_SECRET, payload.encode("utf-8"), hashlib.sha256).hexdigest()
    raw = f"{payload}|{sig}".encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii")


def verify_admin_token(token):
    if not token or len(token) > 512:
        return False
    try:
        decoded = base64.urlsafe_b64decode(token.encode("ascii")).decode("utf-8")
        parts = decoded.split("|")
        if len(parts) != 4:
            return False
        subject, exp_str, nonce, sig = parts
        if int(exp_str) < int(time.time()):
            return False
        payload = f"{subject}|{exp_str}|{nonce}"
        expected_sig = hmac.new(SESSION_SECRET, payload.encode("utf-8"), hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected_sig, sig)
    except Exception:
        return False


def is_valid_image_bytes(raw_bytes):
    """Verify real image magic bytes (JPEG, PNG, WEBP) to block disguised scripts/XSS."""
    if len(raw_bytes) < 12 or len(raw_bytes) > 5 * 1024 * 1024:
        return False, None
    if raw_bytes[:3] == b"\xff\xd8\xff":
        return True, ".jpg"
    if raw_bytes[:8] == b"\x89PNG\r\n\x1a\n":
        return True, ".png"
    if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
        return True, ".webp"
    return False, None


def clean_str(val, max_len=300):
    s = str(val or "").strip()
    s = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", s)
    return s[:max_len]


def read_db():
    with DB_LOCK:
        with open(DB_PATH, "r", encoding="utf-8-sig") as f:
            return json.load(f)


def write_db(data):
    with DB_LOCK:
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = DB_PATH.with_suffix(".tmp")
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, DB_PATH)


VISITS_LOCK = threading.Lock()
MAX_TRACKED_VISITORS = 5000


def record_visit(visitor_key):
    key = clean_str(visitor_key, 80)
    if not key:
        return
    now = int(time.time())
    with VISITS_LOCK:
        db = read_db()
        visits = db.get("visits")
        if not isinstance(visits, dict):
            visits = {"totalVisitors": 0, "seen": {}}
        seen = visits.get("seen")
        if not isinstance(seen, dict):
            seen = {}

        prev_ts = int(seen.get(key, 0) or 0)
        is_new = prev_ts == 0
        # Throttle writes: only save if brand new visitor or last seen > 5 min ago
        if not is_new and (now - prev_ts) < 300:
            return

        if is_new:
            visits["totalVisitors"] = int(visits.get("totalVisitors", 0) or 0) + 1
        seen[key] = now

        if len(seen) > MAX_TRACKED_VISITORS:
            # Keep the most recent MAX_TRACKED_VISITORS entries (totalVisitors preserves all-time count)
            sorted_items = sorted(seen.items(), key=lambda kv: kv[1], reverse=True)[:MAX_TRACKED_VISITORS]
            seen = dict(sorted_items)

        visits["seen"] = seen
        visits["totalVisitors"] = max(int(visits.get("totalVisitors", 0) or 0), len(seen))
        db["visits"] = visits
        write_db(db)


def compute_visit_stats(db):
    now = int(time.time())
    day_cutoff = now - 86400
    week_cutoff = now - 7 * 86400
    visits = (db or {}).get("visits")
    if not isinstance(visits, dict):
        return {"day": 0, "week": 0, "total": 0}
    seen = visits.get("seen")
    if not isinstance(seen, dict):
        seen = {}
    day_count = 0
    week_count = 0
    for ts in seen.values():
        try:
            t = int(ts or 0)
        except (TypeError, ValueError):
            continue
        if t >= week_cutoff:
            week_count += 1
            if t >= day_cutoff:
                day_count += 1
    total_count = max(int(visits.get("totalVisitors", 0) or 0), len(seen))
    return {"day": day_count, "week": week_count, "total": total_count}


def get_bot_token(settings):
    return (
        os.environ.get("TELEGRAM_BOT_TOKEN")
        or (settings or {}).get("telegramBotToken")
        or DEFAULT_BOT_TOKEN
    ).strip()


def parse_admin_chat_ids(settings):
    raw = str((settings or {}).get("telegramChatId") or "")
    parts = [p.strip() for p in re.split(r"[,;\s]+", raw) if p.strip()]
    seen = []
    for p in PERMANENT_ADMIN_IDS + parts:
        p_str = str(p).strip()
        if p_str and p_str not in seen:
            seen.append(p_str)
    return seen


def verify_telegram_init_data(init_data_raw, bot_token, max_age_sec=86400):
    """Verify Telegram WebApp initData HMAC signature + auth_date freshness."""
    if not init_data_raw or not bot_token:
        return None
    try:
        parsed = dict(urllib.parse.parse_qsl(init_data_raw, keep_blank_values=True))
        received_hash = parsed.pop("hash", None)
        if not received_hash:
            return None
        auth_date = int(parsed.get("auth_date", "0"))
        if auth_date and (time.time() - auth_date) > max_age_sec:
            return None
        data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
        secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
        calculated_hash = hmac.new(secret_key, data_check_string.encode("utf-8"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(calculated_hash, received_hash):
            return None
        user_json = parsed.get("user")
        return json.loads(user_json) if user_json else None
    except Exception:
        return None


def tg_api_call(token, method, payload=None, timeout=10):
    url = f"https://api.telegram.org/bot{token}/{method}"
    data = json.dumps(payload or {}, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def tg_send_document(token, chat_id, filename, file_bytes, caption="", timeout=15):
    """Send a file (e.g. db.json backup) to Telegram using multipart/form-data (stdlib only)."""
    boundary = f"----HFGBoundary{secrets.token_hex(12)}"
    lines = []
    for field, val in (("chat_id", str(chat_id)), ("caption", caption), ("parse_mode", "HTML")):
        lines.append(f"--{boundary}\r\n".encode("utf-8"))
        lines.append(f'Content-Disposition: form-data; name="{field}"\r\n\r\n'.encode("utf-8"))
        lines.append(f"{val}\r\n".encode("utf-8"))
    lines.append(f"--{boundary}\r\n".encode("utf-8"))
    lines.append(f'Content-Disposition: form-data; name="document"; filename="{filename}"\r\n'.encode("utf-8"))
    lines.append(b"Content-Type: application/json\r\n\r\n")
    lines.append(file_bytes)
    lines.append(f"\r\n--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(lines)
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendDocument",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def notify_client_order_status(settings, order, new_status):
    """Send polite status update to customer in Telegram AT MOST ONCE per status."""
    notified = order.setdefault("notifiedStatuses", [])
    if new_status in notified:
        return False
    tg_user = order.get("tgUser") or {}
    client_tg_id = tg_user.get("id")
    if not client_tg_id:
        return False
    token = get_bot_token(settings)
    if not token:
        return False
    oid = html.escape(str(order.get("id", "")))
    pname = html.escape(str(order.get("productName") or "экипировка"))
    if new_status == "in_progress":
        msg = (
            f"⏳ <b>Ваша заявка {oid} взята в работу!</b>\n\n"
            f"Товар: {pname}\n"
            f"Менеджер Роман скоро свяжется с вами с живыми фото и точной информацией.\n"
            f"Связь напрямую: @Roman_hockeynaya_forma"
        )
    elif new_status == "done":
        msg = (
            f"✅ <b>Заявка {oid} завершена!</b>\n\n"
            f"Спасибо за обращение в «Хоккейная Форма»!\n"
            f"Будем рады вашему отзыву в чате @reviews_hockeynaya_forma ⭐"
        )
    else:
        return False
    try:
        tg_api_call(token, "sendMessage", {
            "chat_id": client_tg_id,
            "text": msg,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }, timeout=6)
        notified.append(new_status)
        return True
    except Exception:
        return False


def send_db_backup_to_admins(settings, reason="Ручной бэкап"):
    token = get_bot_token(settings)
    chat_ids = parse_admin_chat_ids(settings)
    if not token or not chat_ids:
        return {"ok": False, "error": "Telegram не настроен"}
    db = read_db()
    raw_bytes = json.dumps(db, ensure_ascii=False, indent=2).encode("utf-8")
    stamp = datetime.now().strftime("%Y-%m-%d_%H-%M")
    fname = f"hockeynaya-backup-{stamp}.json"
    caption = (
        f"💾 <b>Резервная копия базы — Хоккейная Форма</b>\n"
        f"📌 {html.escape(reason)}\n"
        f"📦 Товаров: {len(db.get('products', []))} · 📋 Заявок: {len(db.get('orders', []))}\n"
        f"<i>Можно восстановить в админ-панели в 1 клик.</i>"
    )
    sent = 0
    errors = []
    for cid in chat_ids:
        try:
            tg_send_document(token, cid, fname, raw_bytes, caption=caption)
            sent += 1
        except Exception as exc:
            errors.append(f"{cid}: {exc}")
    return {"ok": sent > 0, "sentCount": sent, "totalAdmins": len(chat_ids), "errors": errors}


def format_item_params(item):
    parts = []
    if item.get("hand"):
        parts.append(f"Хват {item['hand']}")
    if item.get("size"):
        parts.append(f"Размер {item['size']}")
    if item.get("extra") and item.get("extra") != item.get("size"):
        parts.append(str(item["extra"]))
    if item.get("color") and item.get("color") != "Стандарт":
        parts.append(f"Цвет: {item['color']}")
    return " | ".join(parts) if parts else "Стандарт"


def extract_ru_phone(raw_contact):
    """Extract normalized 11-digit Russian phone (7XXXXXXXXXX) if present."""
    digits = re.sub(r"\D", "", str(raw_contact or ""))
    if len(digits) == 11 and digits.startswith("8"):
        digits = "7" + digits[1:]
    elif len(digits) == 10 and digits.startswith("9"):
        digits = "7" + digits
    if len(digits) == 11 and digits.startswith("7"):
        return digits
    return ""


def format_order_html(order):
    esc = html.escape
    items = order.get("items") or []
    tg_user = order.get("tgUser") or {}
    tg_username = (tg_user.get("username") or "").lstrip("@")
    tg_id = tg_user.get("id")

    if items:
        lines = []
        for idx, it in enumerate(items, 1):
            it_price = (
                f"{int(it.get('price', 0)) * int(it.get('quantity', 1)):,} ₽".replace(",", " ")
                if it.get("price")
                else "По запросу"
            )
            cat_tag = f"[{esc(str(it.get('category', '')))}] " if it.get("category") else ""
            lines.append(
                f"{idx}. {cat_tag}<b>{esc(str(it.get('productName') or it.get('stickName') or ''))}</b> — "
                f"{esc(format_item_params(it))} | {int(it.get('quantity', 1))} шт. ({it_price})"
            )
        items_block = "\n".join(lines)
        price_str = f"{int(order['price']):,} ₽".replace(",", " ") if order.get("price") else "По запросу"
        text = (
            f"🛒 <b>Новый заказ из корзины — Хоккейная Форма</b>\n"
            f"🆔 <code>{esc(str(order['id']))}</code>\n\n"
            f"{items_block}\n\n"
            f"<b>Итого:</b> {price_str}\n"
        )
    else:
        qty = int(order.get("quantity", 1))
        price_str = f"{int(order['price']) * qty:,} ₽".replace(",", " ") if order.get("price") else "По запросу"
        pname = order.get("productName") or order.get("stickName") or ""
        cat = order.get("category") or ""
        text = (
            f"🥅 <b>Новая заявка — Хоккейная Форма</b>\n"
            f"🆔 <code>{esc(str(order['id']))}</code>\n\n"
            f"<b>Товар:</b> {esc(str(pname))}\n"
        )
        if cat:
            text += f"<b>Категория:</b> {esc(str(cat))}\n"
        text += (
            f"<b>Параметры:</b> {esc(format_item_params(order))}\n"
            f"<b>Количество:</b> {qty} шт.\n"
            f"<b>Сумма:</b> {price_str}\n\n"
        )

    text += f"👤 <b>Клиент:</b> {esc(str(order.get('clientName', '')))}\n"
    raw_contact = str(order.get("contactValue", ""))
    phone_digits = extract_ru_phone(raw_contact)
    if phone_digits:
        # Plain +7... format makes phone directly tappable to call in Telegram
        text += f"📞 <b>Способ связи:</b> {esc(str(order.get('contactMethod', '')))} — +{phone_digits}\n"
    else:
        text += f"📞 <b>Способ связи:</b> {esc(str(order.get('contactMethod', '')))} — <code>{esc(raw_contact)}</code>\n"

    if order.get("paymentMethod"):
        text += f"💳 <b>Способ оплаты:</b> {esc(str(order['paymentMethod']))}\n"

    if tg_username:
        text += f"📱 <b>Telegram Mini App:</b> @{esc(tg_username)}\n"
    elif tg_id:
        text += f"📱 <b>Telegram ID:</b> <code>{esc(str(tg_id))}</code>\n"

    if order.get("comment"):
        text += f"💬 <b>Комментарий:</b> {esc(str(order['comment']))}\n"

    status_labels = {"new": "🆕 Новый", "in_progress": "⏳ В работе", "done": "✅ Завершён"}
    text += f"\n📌 <b>Статус:</b> {status_labels.get(order.get('status', 'new'), '🆕 Новый')}"
    return text


def build_order_keyboard(order):
    rows = []
    tg_user = order.get("tgUser") or {}
    tg_username = (tg_user.get("username") or "").lstrip("@")
    tg_id = tg_user.get("id")
    phone_digits = extract_ru_phone(order.get("contactValue", ""))

    if tg_username:
        rows.append([{"text": f"💬 Написать @{tg_username}", "url": f"https://t.me/{tg_username}"}])
    elif tg_id:
        rows.append([{"text": "💬 Открыть профиль клиента", "url": f"tg://user?id={tg_id}"}])

    if phone_digits:
        rows.append([{"text": "💬 Написать в WhatsApp", "url": f"https://wa.me/{phone_digits}"}])

    oid = order.get("id", "")
    status = order.get("status", "new")
    action_row = []
    if status == "new":
        action_row.append({"text": "⏳ В работу", "callback_data": f"order_status:{oid}:in_progress"})
        action_row.append({"text": "✅ Завершить", "callback_data": f"order_status:{oid}:done"})
    elif status == "in_progress":
        action_row.append({"text": "✅ Завершить", "callback_data": f"order_status:{oid}:done"})
    if action_row:
        rows.append(action_row)
    return {"inline_keyboard": rows}


def send_telegram_notification(settings, order):
    token = get_bot_token(settings)
    chat_ids = parse_admin_chat_ids(settings)
    if not token or not chat_ids:
        return {"sent": False, "reason": "Telegram not configured"}

    text = format_order_html(order)
    reply_markup = build_order_keyboard(order)
    fallback_markup = {
        "inline_keyboard": [[
            {"text": "⏳ В работу", "callback_data": f"order_status:{order.get('id', '')}:in_progress"},
            {"text": "✅ Завершить", "callback_data": f"order_status:{order.get('id', '')}:done"},
        ]]
    }
    sent_count = 0
    errors = []

    for cid in chat_ids:
        try:
            tg_api_call(token, "sendMessage", {
                "chat_id": cid,
                "text": text,
                "parse_mode": "HTML",
                "reply_markup": reply_markup,
                "disable_web_page_preview": True,
                "disable_notification": False,
            }, timeout=8)
            sent_count += 1
        except Exception as exc:
            try:
                tg_api_call(token, "sendMessage", {
                    "chat_id": cid,
                    "text": text,
                    "parse_mode": "HTML",
                    "reply_markup": fallback_markup,
                    "disable_web_page_preview": True,
                    "disable_notification": False,
                }, timeout=8)
                sent_count += 1
            except Exception as exc2:
                err_msg = f"{cid}: {exc2} (first: {exc})"
                print(f"[TG NOTIFY ERROR] {err_msg}")
                errors.append(err_msg)

    return {
        "sent": sent_count > 0,
        "sentCount": sent_count,
        "totalAdmins": len(chat_ids),
        "errors": errors,
    }


class TelegramBotRunner:
    """Built-in Telegram bot for Mini App launch (/start), /admin, /id, /setadmin, and order status buttons."""

    def __init__(self):
        self._stop_event = threading.Event()
        self._wake_event = threading.Event()
        self._last_token = ""
        self._last_webapp_url = ""
        self._offset = 0
        self._thread = None

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def notify_settings_changed(self):
        self._wake_event.set()

    def _sync_menu_button(self, token, webapp_url):
        if not token:
            return
        try:
            tg_api_call(token, "setMyCommands", {
                "commands": [
                    {"command": "start", "description": "Открыть магазин и меню"},
                    {"command": "admin", "description": "Панель управления (для админа)"},
                    {"command": "id", "description": "Узнать свой Telegram ID"},
                ]
            }, timeout=8)
            if webapp_url.startswith("https://"):
                tg_api_call(token, "setChatMenuButton", {
                    "menu_button": {
                        "type": "web_app",
                        "text": "🥅 Магазин",
                        "web_app": {"url": webapp_url},
                    }
                }, timeout=8)
            else:
                tg_api_call(token, "setChatMenuButton", {
                    "menu_button": {"type": "default"}
                }, timeout=8)
        except Exception:
            pass

    def _get_webapp_url(self, settings):
        raw = (settings.get("webAppUrl") or "").strip()
        if raw and ".railway.internal" not in raw:
            return normalize_webapp_url(raw)
        return APP_URL

    def _build_persistent_keyboard(self, is_admin):
        """Persistent bottom ReplyKeyboard with reliable text buttons (never breaks WebApp on iOS/Desktop)."""
        rows = [["🥅 Открыть магазин", "📞 Контакты и каналы"]]
        if is_admin:
            rows.append(["⚙️ Админ-панель"])
        return {
            "keyboard": rows,
            "resize_keyboard": True,
            "is_persistent": True,
        }

    def _build_store_inline_kb(self, webapp_url, is_admin):
        kb = []
        if webapp_url.startswith("https://"):
            kb.append([{"text": "🥅 Открыть магазин", "web_app": {"url": webapp_url}}])
            if is_admin:
                kb.append([{"text": "⚙️ Админ-панель", "web_app": {"url": f"{webapp_url}/admin"}}])
        kb.append([
            {"text": "🥅 Канал Вратари", "url": "https://t.me/hockeynaya_forma_goalie"},
            {"text": "🏒 Канал Полевые", "url": "https://t.me/hockeynaya_forma"},
        ])
        kb.append([
            {"text": "⭐ Отзывы", "url": "https://t.me/reviews_hockeynaya_forma"},
            {"text": "💬 Написать Роману", "url": "https://t.me/Roman_hockeynaya_forma"},
        ])
        return {"inline_keyboard": kb}

    def _handle_update(self, token, settings, upd):
        if "message" in upd:
            msg = upd["message"]
            chat_id = msg.get("chat", {}).get("id")
            text = (msg.get("text") or "").strip()
            user = msg.get("from") or {}
            if not chat_id:
                return

            if text.startswith("/id") or text.startswith("/myid"):
                uname = f"@{user['username']}" if user.get("username") else "не указан"
                is_perm = str(chat_id) in PERMANENT_ADMIN_IDS
                perm_note = "\n🛡️ <b>Статус:</b> Вечный администратор" if is_perm else ""
                tg_api_call(token, "sendMessage", {
                    "chat_id": chat_id,
                    "parse_mode": "HTML",
                    "text": (
                        f"🆔 Ваш Telegram ID: <code>{chat_id}</code>\n"
                        f"👤 Username: {html.escape(uname)}{perm_note}\n\n"
                        f"Добавьте этот ID в админ-панели в поле <b>Telegram Admin Chat IDs</b>, чтобы получать заказы."
                    ),
                })
                return

            if text.startswith("/setadmin"):
                parts = text.split(maxsplit=1)
                pwd = parts[1].strip() if len(parts) > 1 else ""
                expected = str(settings.get("adminPassword") or "admin")
                if str(chat_id) not in PERMANENT_ADMIN_IDS and not hmac.compare_digest(pwd, expected):
                    tg_api_call(token, "sendMessage", {
                        "chat_id": chat_id,
                        "text": "❌ Неверный пароль. Используйте: <code>/setadmin ваш_пароль</code>",
                        "parse_mode": "HTML",
                    })
                    return
                ids = parse_admin_chat_ids(settings)
                if str(chat_id) not in ids:
                    ids.append(str(chat_id))
                    db = read_db()
                    db.setdefault("settings", {})["telegramChatId"] = ", ".join(ids)
                    write_db(db)
                webapp_url = self._get_webapp_url(settings)
                admin_url = f"{webapp_url}/admin" if webapp_url.startswith("https://") else ""
                payload = {
                    "chat_id": chat_id,
                    "parse_mode": "HTML",
                    "text": (
                        "✅ <b>Ваш Telegram подключён как админ!</b>\n\n"
                        "Теперь все заказы будут приходить сюда с кнопками управления, "
                        "а в админ-панель можно заходить прямо из этого чата без пароля."
                    ),
                }
                if admin_url:
                    payload["reply_markup"] = {
                        "inline_keyboard": [[
                            {"text": "⚙️ Открыть админ-панель", "web_app": {"url": admin_url}}
                        ]]
                    }
                tg_api_call(token, "sendMessage", payload)
                return

            if text.startswith("/admin") or text == "⚙️ Админ-панель":
                webapp_url = self._get_webapp_url(settings)
                admin_ids = parse_admin_chat_ids(settings)
                if str(chat_id) not in admin_ids:
                    tg_api_call(token, "sendMessage", {
                        "chat_id": chat_id,
                        "text": "🔒 Доступ только для администраторов. Введите: <code>/setadmin пароль</code>",
                        "parse_mode": "HTML",
                    })
                    return
                if webapp_url.startswith("https://"):
                    tg_api_call(token, "sendMessage", {
                        "chat_id": chat_id,
                        "text": (
                            "⚙️ <b>Админ-панель — Хоккейная Форма</b>\n"
                            "Добавляйте товары по категориям (вратарские и полевые), "
                            "редактируйте наличие и управляйте заявками прямо с телефона:"
                        ),
                        "parse_mode": "HTML",
                        "reply_markup": {
                            "inline_keyboard": [[
                                {"text": "⚙️ Открыть админ-панель", "web_app": {"url": f"{webapp_url}/admin"}}
                            ]]
                        },
                    })
                else:
                    tg_api_call(token, "sendMessage", {
                        "chat_id": chat_id,
                        "text": "⚙️ Вы авторизованы как админ! Укажите HTTPS URL (например, Render) в настройках, чтобы открывать админ-панель кнопкой.",
                        "parse_mode": "HTML",
                    })
                return

            if text == "🥅 Открыть магазин":
                webapp_url = self._get_webapp_url(settings)
                admin_ids = parse_admin_chat_ids(settings)
                is_admin = str(chat_id) in admin_ids
                tg_api_call(token, "sendMessage", {
                    "chat_id": chat_id,
                    "parse_mode": "HTML",
                    "text": "🥅 <b>Магазин «Хоккейная Форма»</b>\nНажмите кнопку ниже, чтобы открыть каталог вратарской и полевой экипировки:",
                    "reply_markup": self._build_store_inline_kb(webapp_url, is_admin),
                })
                return

            if text == "📞 Контакты и каналы":
                tg_api_call(token, "sendMessage", {
                    "chat_id": chat_id,
                    "parse_mode": "HTML",
                    "text": (
                        "📞 <b>Контакты и каналы «Хоккейная Форма»</b>\n\n"
                        "👤 Менеджер: <b>Роман</b>\n"
                        "📱 Телефон: +79100020827\n"
                        "💬 Telegram: @Roman_hockeynaya_forma\n\n"
                        "🥅 Канал (вратари): @hockeynaya_forma_goalie\n"
                        "🏒 Канал (полевые): @hockeynaya_forma\n"
                        "⭐ Отзывы: @reviews_hockeynaya_forma"
                    ),
                    "reply_markup": {
                        "inline_keyboard": [
                            [
                                {"text": "🥅 Канал Вратари", "url": "https://t.me/hockeynaya_forma_goalie"},
                                {"text": "🏒 Канал Полевые", "url": "https://t.me/hockeynaya_forma"},
                            ],
                            [
                                {"text": "⭐ Чат с отзывами", "url": "https://t.me/reviews_hockeynaya_forma"},
                                {"text": "💬 Написать Роману", "url": "https://t.me/Roman_hockeynaya_forma"},
                            ],
                        ]
                    },
                })
                return

            if text.startswith("/start"):
                webapp_url = self._get_webapp_url(settings)
                admin_ids = parse_admin_chat_ids(settings)
                is_admin = str(chat_id) in admin_ids
                tg_api_call(token, "sendMessage", {
                    "chat_id": chat_id,
                    "parse_mode": "HTML",
                    "text": (
                        "🥅 <b>Добро пожаловать в «Хоккейная Форма»!</b>\n\n"
                        "Вратарская и полевая экипировка всех фирм и размеров: "
                        "Warrior, Bauer, True, CCM, Wall, Vaughn, Brian's.\n"
                        "Клюшки (вратарские 20–27\" и игровые), коньки (YTH / JR / INT / SR), "
                        "щитки, блин/ловушка, краги, шлемы, нагрудники, трусы и налокотники в наличии."
                    ),
                    "reply_markup": self._build_persistent_keyboard(is_admin),
                })
                tg_api_call(token, "sendMessage", {
                    "chat_id": chat_id,
                    "parse_mode": "HTML",
                    "text": (
                        "👇 <b>Быстрый доступ к магазину и нашим каналам:</b>\n"
                        "🥅 Вратари: @hockeynaya_forma_goalie\n"
                        "🏒 Полевые: @hockeynaya_forma\n"
                        "⭐ Отзывы: @reviews_hockeynaya_forma\n"
                        "📞 Роман: +79100020827 · @Roman_hockeynaya_forma"
                    ),
                    "reply_markup": self._build_store_inline_kb(webapp_url, is_admin),
                })
                return

        if "callback_query" in upd:
            cq = upd["callback_query"]
            cq_id = cq.get("id")
            data = cq.get("data") or ""
            from_id = str((cq.get("from") or {}).get("id", ""))
            admin_ids = parse_admin_chat_ids(settings)

            if data.startswith("order_status:"):
                if from_id not in admin_ids:
                    tg_api_call(token, "answerCallbackQuery", {
                        "callback_query_id": cq_id,
                        "text": "Доступно только администраторам",
                        "show_alert": True,
                    })
                    return

                _, order_id, new_status = data.split(":", 2)
                if new_status not in ("new", "in_progress", "done"):
                    return
                db = read_db()
                updated_order = None
                already_same = False
                for idx, order in enumerate(db.get("orders", [])):
                    if order.get("id") == order_id:
                        if order.get("status") == new_status:
                            already_same = True
                            updated_order = db["orders"][idx]
                            break
                        db["orders"][idx]["status"] = new_status
                        updated_order = db["orders"][idx]
                        break
                if updated_order:
                    status_names = {"in_progress": "⏳ В работе", "done": "✅ Завершён"}
                    if already_same:
                        tg_api_call(token, "answerCallbackQuery", {
                            "callback_query_id": cq_id,
                            "text": f"Уже в статусе: {status_names.get(new_status, new_status)}",
                        })
                    else:
                        notify_client_order_status(settings, updated_order, new_status)
                        write_db(db)
                        tg_api_call(token, "answerCallbackQuery", {
                            "callback_query_id": cq_id,
                            "text": f"Заказ {order_id}: {status_names.get(new_status, new_status)}",
                        })
                    msg = cq.get("message") or {}
                    if msg.get("chat", {}).get("id") and msg.get("message_id"):
                        try:
                            tg_api_call(token, "editMessageText", {
                                "chat_id": msg["chat"]["id"],
                                "message_id": msg["message_id"],
                                "text": format_order_html(updated_order),
                                "parse_mode": "HTML",
                                "reply_markup": build_order_keyboard(updated_order),
                                "disable_web_page_preview": True,
                            })
                        except Exception:
                            pass
                else:
                    tg_api_call(token, "answerCallbackQuery", {
                        "callback_query_id": cq_id,
                        "text": "Заказ не найден",
                    })

    def _loop(self):
        while not self._stop_event.is_set():
            try:
                db = read_db()
                settings = db.get("settings", {})
                token = get_bot_token(settings)
                webapp_url = self._get_webapp_url(settings)

                if not token:
                    self._last_token = ""
                    self._wake_event.wait(timeout=5)
                    self._wake_event.clear()
                    continue

                if token != self._last_token or webapp_url != self._last_webapp_url:
                    self._last_token = token
                    self._last_webapp_url = webapp_url
                    self._sync_menu_button(token, webapp_url)

                res = tg_api_call(token, "getUpdates", {
                    "offset": self._offset,
                    "timeout": 20,
                    "allowed_updates": ["message", "callback_query"],
                }, timeout=28)

                for upd in res.get("result", []):
                    self._offset = max(self._offset, upd["update_id"] + 1)
                    try:
                        self._handle_update(token, settings, upd)
                    except Exception:
                        pass
            except Exception:
                self._wake_event.wait(timeout=4)
                self._wake_event.clear()


BOT_RUNNER = TelegramBotRunner()


class GoalieStoreHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def setup(self):
        super().setup()
        # Slowloris protection: enforce socket timeout
        self.connection.settimeout(REQUEST_SOCKET_TIMEOUT)

    def handle(self):
        # Connection flood protection: cap concurrent requests
        if not CONN_SEMAPHORE.acquire(blocking=False):
            try:
                self.wfile.write(b"HTTP/1.1 503 Service Unavailable\r\nRetry-After: 5\r\nContent-Length: 19\r\n\r\nServer busy, retry.")
            except Exception:
                pass
            return
        try:
            super().handle()
        finally:
            CONN_SEMAPHORE.release()

    def _client_ip(self):
        cf_ip = (self.headers.get("CF-Connecting-IP") or "").strip()
        if cf_ip:
            return cf_ip
        xff = (self.headers.get("X-Forwarded-For") or "").strip()
        if xff:
            return xff.split(",")[0].strip()
        xri = (self.headers.get("X-Real-IP") or "").strip()
        if xri:
            return xri
        return self.client_address[0] if self.client_address else "unknown"

    def _is_admin_authenticated(self):
        auth = (self.headers.get("Authorization") or "").strip()
        token = ""
        if auth.lower().startswith("bearer "):
            token = auth[7:].strip()
        if not token:
            token = (self.headers.get("X-Admin-Token") or "").strip()
        return verify_admin_token(token)

    def _require_admin(self):
        if not self._is_admin_authenticated():
            self._send_json(401, {"error": "Требуется авторизация администратора"})
            return False
        return True

    def _check_ddos(self, bucket="general", limit=300, window_sec=60):
        # Never lock out an already-authenticated admin session
        if self._is_admin_authenticated():
            return True
        ip = self._client_ip()
        # Do not block admin login / admin panel HTML with global static bans
        if bucket not in ("auth", "orders"):
            ban_left = GUARD.is_banned(ip)
            if ban_left > 0:
                self._send_json(429, {"error": "Слишком много запросов. Попробуйте позже.", "retryAfter": ban_left}, extra_headers={"Retry-After": str(ban_left)})
                return False
        allowed, retry = GUARD.check_rate(ip, bucket, limit=limit, window_sec=window_sec)
        if not allowed:
            self._send_json(429, {"error": "Превышен лимит запросов. Подождите немного.", "retryAfter": retry}, extra_headers={"Retry-After": str(retry)})
            return False
        return True

    def end_headers(self):
        # Comprehensive OWASP & Telegram Mini App security headers
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
        self.send_header("X-XSS-Protection", "1; mode=block")
        self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; "
            "script-src 'self' 'unsafe-inline' https://telegram.org; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; "
            "img-src 'self' data: https:; "
            "connect-src 'self'; "
            "frame-ancestors *;",
        )
        # Allow short caching for static product images to reduce load during traffic spikes
        req_path = urllib.parse.urlparse(self.path).path
        if req_path.startswith("/assets/"):
            self.send_header("Cache-Control", "public, max-age=3600")
        else:
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        super().end_headers()

    def _send_json(self, status, data, extra_headers=None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self, max_bytes=MAX_JSON_BODY_BYTES):
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            raise ValueError("Invalid Content-Length")
        if length < 0 or length > max_bytes:
            raise OverflowError("Payload too large")
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _is_blocked_static_path(self, path):
        norm = urllib.parse.unquote(path).replace("\\", "/").lower()
        if ".." in norm or "/." in norm:
            return True
        if norm in BLOCKED_EXACT_FILES:
            return True
        for pref in BLOCKED_PATH_PREFIXES:
            if norm == pref or norm.startswith(pref):
                return True
        if norm.endswith((".py", ".json", ".yaml", ".yml", ".env", ".log", ".bak", ".tmp")):
            return True
        return False

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path in ("/health", "/ping"):
            return self._send_json(200, {"ok": True, "status": "alive"})

        if path == "/admin":
            self.path = "/admin.html"
            return super().do_GET()

        if path.startswith("/api/"):
            if path != "/api/admin/data" and not self._check_ddos("api_get", limit=300, window_sec=60):
                return
        else:
            if not self._check_ddos("static", limit=1200, window_sec=60):
                return

        if path == "/api/store":
            db = read_db()
            public_settings = {
                k: v for k, v in db.get("settings", {}).items()
                if k not in ("telegramBotToken", "telegramChatId", "adminPassword", "permanentAdminIds")
            }
            products = [p for p in db.get("products", []) if p.get("active", True)]
            return self._send_json(200, {
                "settings": public_settings,
                "products": products,
                "reviews": db.get("reviews", []),
            })

        if path == "/api/admin/data":
            if not self._require_admin():
                return
            db = read_db()
            settings = db.setdefault("settings", {})
            settings["telegramChatId"] = ", ".join(parse_admin_chat_ids(settings))
            visit_stats = compute_visit_stats(db)
            payload = {k: v for k, v in db.items() if k != "visits"}
            payload["security"] = GUARD.stats()
            payload["visitStats"] = visit_stats
            return self._send_json(200, payload)

        if self._is_blocked_static_path(path):
            return self._send_json(403, {"error": "Forbidden"})

        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        ip = self._client_ip()

        try:
            if path == "/api/upload":
                if not self._check_ddos("upload", limit=120, window_sec=600):
                    return
                if not self._require_admin():
                    return
                body = self._read_json_body(max_bytes=MAX_UPLOAD_BODY_BYTES)
                data_url = body.get("data") or ""
                b64 = data_url.split(",", 1)[1] if "," in data_url else data_url
                if not b64:
                    return self._send_json(400, {"error": "Пустой файл"})
                raw_bytes = base64.b64decode(b64, validate=True)
                valid, safe_ext = is_valid_image_bytes(raw_bytes)
                if not valid:
                    return self._send_json(400, {"error": "Разрешены только изображения JPG, PNG или WEBP до 5 МБ"})
                uploads_dir = BASE_DIR / "assets" / "uploads"
                uploads_dir.mkdir(parents=True, exist_ok=True)
                safe_name = f"img-{int(time.time() * 1000)}-{secrets.token_hex(4)}{safe_ext}"
                (uploads_dir / safe_name).write_bytes(raw_bytes)
                return self._send_json(201, {"url": f"assets/uploads/{safe_name}"})

            if path == "/api/visit":
                if not self._check_ddos("visit", limit=120, window_sec=60):
                    return
                body = self._read_json_body(max_bytes=2048)
                vid = clean_str(body.get("visitorId"), 80)
                if not vid or not re.match(r"^(tg|web):[A-Za-z0-9_-]{1,64}$", vid):
                    ua = clean_str(self.headers.get("User-Agent", ""), 200)
                    raw_id = f"{ip}|{ua}".encode("utf-8", errors="ignore")
                    vid = "ip:" + hashlib.sha256(raw_id).hexdigest()[:24]
                record_visit(vid)
                return self._send_json(200, {"ok": True})

            if path == "/api/auth":
                if not self._check_ddos("auth", limit=30, window_sec=60):
                    return
                body = self._read_json_body()
                db = read_db()
                settings = db.get("settings", {})
                admin_ids = parse_admin_chat_ids(settings)
                token = get_bot_token(settings)

                init_data = body.get("initData") or ""
                if init_data:
                    verified_user = verify_telegram_init_data(init_data, token)
                    if verified_user and str(verified_user.get("id", "")) in admin_ids:
                        GUARD.clear_ip(ip)
                        session_token = issue_admin_token(subject=f"tg:{verified_user['id']}")
                        return self._send_json(200, {"ok": True, "via": "telegram", "token": session_token, "user": verified_user})

                expected = str(settings.get("adminPassword") or "admin")
                provided = str(body.get("password") or "")
                if provided and hmac.compare_digest(provided, expected):
                    GUARD.clear_ip(ip)
                    session_token = issue_admin_token(subject="password")
                    return self._send_json(200, {"ok": True, "via": "password", "token": session_token})

                GUARD.record_auth_failure(ip)
                return self._send_json(401, {"ok": False, "error": "Неверный пароль или нет прав администратора"})

            if path == "/api/orders":
                # Strict anti-spam & DDoS limit on public order endpoint
                if not self._check_ddos("orders", limit=6, window_sec=600):
                    return
                body = self._read_json_body()
                # Honeypot trap for bots
                if body.get("website") or body.get("hp_field"):
                    return self._send_json(400, {"error": "Invalid request"})

                client_name = clean_str(body.get("clientName"), 80)
                contact_value = clean_str(body.get("contactValue"), 80)
                if not client_name or not contact_value:
                    return self._send_json(400, {"error": "Укажите имя и контакт для связи"})

                items = body.get("items") or []
                if len(items) > 30:
                    return self._send_json(400, {"error": "Слишком много позиций в корзине"})

                dup_sig = hashlib.sha256(f"{client_name}|{contact_value}|{body.get('productId','')}|{len(items)}".encode("utf-8")).hexdigest()[:16]
                if GUARD.is_duplicate_order(ip, dup_sig, cooldown_sec=35):
                    return self._send_json(429, {"error": "Заявка уже отправлена. Подождите 35 секунд перед повторной отправкой."})

                db = read_db()
                settings = db.get("settings", {})
                orders = db.setdefault("orders", [])
                max_num = 1000
                for existing_o in orders:
                    m_id = re.match(r"^ORD-(\d+)$", str(existing_o.get("id", "")))
                    if m_id:
                        max_num = max(max_num, int(m_id.group(1)))
                order_id = f"ORD-{max_num + 1}"
                if items:
                    clean_items = []
                    for it in items:
                        clean_items.append({
                            "productId": clean_str(it.get("productId"), 64),
                            "productName": clean_str(it.get("productName") or it.get("stickName"), 120),
                            "category": clean_str(it.get("category"), 50),
                            "price": max(0, int(it.get("price") or 0)),
                            "hand": clean_str(it.get("hand"), 24),
                            "size": clean_str(it.get("size"), 40),
                            "extra": clean_str(it.get("extra"), 40),
                            "color": clean_str(it.get("color"), 40),
                            "quantity": max(1, min(50, int(it.get("quantity") or 1))),
                        })
                    total_qty = sum(i["quantity"] for i in clean_items)
                    total_price = sum(i["price"] * i["quantity"] for i in clean_items)
                    summary_name = f"Корзина ({total_qty} шт.): " + ", ".join(i["productName"] for i in clean_items[:3])
                    if len(clean_items) > 3:
                        summary_name += f" и ещё {len(clean_items) - 3}"
                else:
                    clean_items = []
                    total_qty = max(1, min(50, int(body.get("quantity") or 1)))
                    total_price = max(0, int(body.get("price") or 0))
                    summary_name = clean_str(body.get("productName") or body.get("stickName"), 120)

                token = get_bot_token(settings)
                verified_user = verify_telegram_init_data(body.get("initData", ""), token)
                tg_user = verified_user or body.get("tgUser") or None

                order = {
                    "id": order_id,
                    "createdAt": datetime.now().isoformat(timespec="seconds"),
                    "productId": clean_str(body.get("productId") or ("cart" if clean_items else ""), 64),
                    "productName": summary_name,
                    "category": clean_str(body.get("category") or ("Корзина" if clean_items else ""), 50),
                    "price": total_price,
                    "hand": clean_str(body.get("hand"), 24),
                    "size": clean_str(body.get("size"), 40),
                    "extra": clean_str(body.get("extra"), 40),
                    "color": clean_str(body.get("color"), 40),
                    "quantity": total_qty,
                    "items": clean_items,
                    "clientName": client_name,
                    "contactMethod": clean_str(body.get("contactMethod") or "Telegram", 24),
                    "paymentMethod": clean_str(body.get("paymentMethod") or "", 32),
                    "contactValue": contact_value,
                    "comment": clean_str(body.get("comment"), 400),
                    "tgUser": tg_user,
                    "status": "new",
                }

                orders.insert(0, order)
                write_db(db)
                tg_result = send_telegram_notification(settings, order)
                return self._send_json(201, {"order": order, "telegram": tg_result})

            # All remaining POST endpoints require verified admin session
            if not self._check_ddos("api_admin", limit=60, window_sec=60):
                return
            if not self._require_admin():
                return

            if path == "/api/admin/backup":
                db = read_db()
                res = send_db_backup_to_admins(db.get("settings", {}), reason="Ручной бэкап из админ-панели")
                return self._send_json(200 if res.get("ok") else 400, res)

            if path == "/api/admin/restore":
                body = self._read_json_body(max_bytes=4 * 1024 * 1024)
                if not isinstance(body, dict) or not isinstance(body.get("products"), list):
                    return self._send_json(400, {"error": "Некорректный файл бэкапа (нужен JSON с массивом products)"})
                cur_db = read_db()
                restored_settings = body.get("settings") or cur_db.get("settings") or {}
                restored_settings["telegramChatId"] = ", ".join(parse_admin_chat_ids(restored_settings))
                new_db = {
                    "settings": restored_settings,
                    "products": body.get("products", []),
                    "reviews": body.get("reviews", cur_db.get("reviews", [])),
                    "orders": body.get("orders", cur_db.get("orders", [])),
                }
                write_db(new_db)
                BOT_RUNNER.notify_settings_changed()
                return self._send_json(200, {"ok": True, "products": len(new_db["products"]), "orders": len(new_db["orders"])})

            if path == "/api/test-telegram":
                db = read_db()
                settings = db.get("settings", {})
                token = get_bot_token(settings)
                chat_ids = parse_admin_chat_ids(settings)
                if not token or not chat_ids:
                    return self._send_json(400, {"ok": False, "error": "Укажите Bot Token и хотя бы один Admin Chat ID"})
                sent_count = 0
                errors = []
                for cid in chat_ids:
                    try:
                        tg_api_call(token, "sendMessage", {
                            "chat_id": cid,
                            "text": "✅ <b>Тест уведомлений — Хоккейная Форма</b>\nЗащита от DDoS активна. Заказы из Telegram Mini App будут приходить сюда.",
                            "parse_mode": "HTML",
                        }, timeout=6)
                        sent_count += 1
                    except Exception as exc:
                        errors.append(f"{cid}: {exc}")
                return self._send_json(200, {"ok": sent_count > 0, "sentCount": sent_count, "totalAdmins": len(chat_ids), "errors": errors})

            if path in ("/api/products", "/api/sticks"):
                body = self._read_json_body()
                db = read_db()
                products = db.setdefault("products", [])
                prod_id = clean_str(body.get("id"), 64) or f"prod-{int(datetime.now().timestamp() * 1000)}"
                price_val = body.get("price")
                new_prod = {
                    "id": prod_id,
                    "section": clean_str(body.get("section") or "Вратари", 24),
                    "brand": clean_str(body.get("brand") or "Warrior", 40),
                    "model": clean_str(body.get("model") or "Новая модель", 120),
                    "category": clean_str(body.get("category") or "Клюшка вратарская", 50),
                    "level": clean_str(body.get("level"), 40),
                    "price": int(price_val) if price_val not in (None, "", 0) else None,
                    "oldPrice": int(body["oldPrice"]) if body.get("oldPrice") else None,
                    "stock": max(0, int(body.get("stock", 1))),
                    "badge": clean_str(body.get("badge"), 40),
                    "active": bool(body.get("active", True)),
                    "image": clean_str(body.get("image") or "assets/logo.jpg", 300),
                    "images": body.get("images") or [clean_str(body.get("image") or "assets/logo.jpg", 300)],
                    "variants": body.get("variants") or [],
                    "hands": body.get("hands") or [],
                    "sizes": body.get("sizes") or [],
                    "colors": body.get("colors") or [],
                    "description": clean_str(body.get("description"), 600),
                }
                products.insert(0, new_prod)
                write_db(db)
                return self._send_json(201, {"product": new_prod})

            if path == "/api/settings":
                body = self._read_json_body()
                db = read_db()
                settings = db.setdefault("settings", {})
                for key in (
                    "storeName", "tagline", "city", "channelUrl", "playerChannelUrl", "reviewsUrl",
                    "managerName", "managerPhone", "managerTelegram",
                    "telegramBotToken", "telegramChatId", "webAppUrl", "adminPassword"
                ):
                    if key in body:
                        settings[key] = body[key]
                settings["telegramChatId"] = ", ".join(parse_admin_chat_ids(settings))
                write_db(db)
                BOT_RUNNER.notify_settings_changed()
                return self._send_json(200, {"settings": settings})

            if path == "/api/reviews":
                body = self._read_json_body()
                db = read_db()
                reviews = db.setdefault("reviews", [])
                rev = {
                    "id": f"rev-{int(datetime.now().timestamp())}",
                    "author": clean_str(body.get("author") or "Покупатель", 60),
                    "rating": max(1, min(5, int(body.get("rating", 5)))),
                    "date": clean_str(body.get("date") or datetime.now().strftime("%d.%m.%Y"), 20),
                    "item": clean_str(body.get("item"), 120),
                    "text": clean_str(body.get("text"), 600),
                    "dealType": clean_str(body.get("dealType") or "Отзыв из чата @reviews_hockeynaya_forma", 80),
                }
                reviews.insert(0, rev)
                write_db(db)
                return self._send_json(201, {"review": rev})

            return self._send_json(404, {"error": "Not found"})
        except OverflowError:
            return self._send_json(413, {"error": "Слишком большой размер запроса"})
        except (ValueError, json.JSONDecodeError):
            return self._send_json(400, {"error": "Некорректный формат данных"})

    def do_PUT(self):
        if not self._check_ddos("api_admin", limit=60, window_sec=60):
            return
        if not self._require_admin():
            return
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        try:
            if path.startswith("/api/products/") or path.startswith("/api/sticks/"):
                prefix = "/api/products/" if path.startswith("/api/products/") else "/api/sticks/"
                prod_id = path.split(prefix, 1)[1]
                body = self._read_json_body()
                db = read_db()
                for idx, prod in enumerate(db.get("products", [])):
                    if prod["id"] == prod_id:
                        updated = {**prod, **body, "id": prod_id}
                        p_val = updated.get("price")
                        updated["price"] = int(p_val) if p_val not in (None, "", 0) else None
                        updated["oldPrice"] = int(updated["oldPrice"]) if updated.get("oldPrice") else None

                        # Keep stock and variants strictly synchronized!
                        if "variants" in body and isinstance(body["variants"], list):
                            updated["stock"] = sum(max(0, int(v.get("qty") or 0)) for v in updated["variants"])
                        elif "stock" in body:
                            new_stock = max(0, int(body.get("stock") or 0))
                            updated["stock"] = new_stock
                            variants = updated.get("variants") or []
                            if variants:
                                if new_stock == 0:
                                    for v in variants:
                                        v["qty"] = 0
                                else:
                                    cur_sum = sum(max(0, int(v.get("qty") or 0)) for v in variants)
                                    diff = new_stock - cur_sum
                                    if diff > 0:
                                        variants[0]["qty"] = max(0, int(variants[0].get("qty") or 0)) + diff
                                    elif diff < 0:
                                        rem = -diff
                                        for v in variants:
                                            q = max(0, int(v.get("qty") or 0))
                                            take = min(q, rem)
                                            v["qty"] = q - take
                                            rem -= take
                                            if rem <= 0:
                                                break
                        else:
                            updated["stock"] = max(0, int(updated.get("stock", 0)))

                        db["products"][idx] = updated
                        write_db(db)
                        return self._send_json(200, {"product": updated})
                return self._send_json(404, {"error": "Product not found"})

            if path.startswith("/api/orders/"):
                order_id = path.split("/api/orders/", 1)[1]
                body = self._read_json_body()
                new_status = body.get("status")
                if new_status not in ("new", "in_progress", "done"):
                    return self._send_json(400, {"error": "Invalid status"})
                db = read_db()
                for idx, order in enumerate(db.get("orders", [])):
                    if order["id"] == order_id:
                        prev_status = order.get("status")
                        db["orders"][idx]["status"] = new_status
                        if new_status != prev_status:
                            notify_client_order_status(db.get("settings", {}), db["orders"][idx], new_status)
                        write_db(db)
                        return self._send_json(200, {"order": db["orders"][idx]})
                return self._send_json(404, {"error": "Order not found"})

            return self._send_json(404, {"error": "Not found"})
        except OverflowError:
            return self._send_json(413, {"error": "Слишком большой размер запроса"})
        except (ValueError, json.JSONDecodeError):
            return self._send_json(400, {"error": "Некорректный формат данных"})

    def do_DELETE(self):
        if not self._check_ddos("api_admin", limit=60, window_sec=60):
            return
        if not self._require_admin():
            return
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/products/") or path.startswith("/api/sticks/"):
            prefix = "/api/products/" if path.startswith("/api/products/") else "/api/sticks/"
            prod_id = path.split(prefix, 1)[1]
            db = read_db()
            before = len(db.get("products", []))
            db["products"] = [p for p in db.get("products", []) if p["id"] != prod_id]
            if len(db["products"]) == before:
                return self._send_json(404, {"error": "Product not found"})
            write_db(db)
            return self._send_json(200, {"ok": True})

        if path.startswith("/api/orders/"):
            order_id = path.split("/api/orders/", 1)[1]
            db = read_db()
            db["orders"] = [o for o in db.get("orders", []) if o["id"] != order_id]
            write_db(db)
            return self._send_json(200, {"ok": True})

        return self._send_json(404, {"error": "Not found"})


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    request_queue_size = 64


def start_keepalive_loop():
    """Ping the public HTTPS /health URL every 4 minutes so free hosting stays warm."""
    def _ping_loop():
        while True:
            time.sleep(240)
            if APP_URL.startswith("https://"):
                try:
                    req = urllib.request.Request(f"{APP_URL}/health", headers={"User-Agent": "KeepAlive/1.0"})
                    with urllib.request.urlopen(req, timeout=15):
                        pass
                except Exception:
                    pass

    t = threading.Thread(target=_ping_loop, daemon=True)
    t.start()


def start_daily_backup_loop():
    """Send automatic daily JSON backup of db.json to all admins once per day (at ~20:00 UTC / 23:00 MSK)."""
    def _backup_loop():
        time.sleep(30)
        while True:
            try:
                now_utc = datetime.utcnow()
                today_str = now_utc.strftime("%Y-%m-%d")
                db = read_db()
                settings = db.setdefault("settings", {})
                last_day = settings.get("lastAutoBackupDate", "")
                if now_utc.hour >= 20 and last_day != today_str:
                    res = send_db_backup_to_admins(settings, reason=f"Автоматический ежедневный бэкап ({today_str})")
                    if res.get("ok"):
                        db = read_db()
                        db.setdefault("settings", {})["lastAutoBackupDate"] = today_str
                        write_db(db)
                        print(f"[AUTO BACKUP] Sent daily backup for {today_str} to {res.get('sentCount')} admin(s)")
            except Exception as exc:
                print(f"[AUTO BACKUP ERROR] {exc}")
            time.sleep(1800)  # check every 30 minutes

    t = threading.Thread(target=_backup_loop, daemon=True)
    t.start()


if __name__ == "__main__":
    BOT_RUNNER.start()
    start_keepalive_loop()
    start_daily_backup_loop()
    print(f"Хоккейная Форма Mini App (DDoS Shield Enabled) running on http://localhost:{PORT}")
    server = ThreadingHTTPServer(("0.0.0.0", PORT), GoalieStoreHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
