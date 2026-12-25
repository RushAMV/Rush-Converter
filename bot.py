import asyncio
import subprocess
import os
import re
import json
import shutil
import tempfile
import hashlib
import hmac
import secrets
import sqlite3
import time
import uuid
from datetime import datetime, timezone

from aiohttp import web
from pathlib import Path
from urllib.parse import parse_qsl, urlparse
from functools import wraps

import yt_dlp
from mutagen.id3 import ID3, TIT2, TPE1, APIC
from mutagen.id3 import ID3NoHeaderError
from dotenv import load_dotenv

from telegram import (
    Update,
    KeyboardButton,
    ReplyKeyboardMarkup,
    WebAppInfo,
)

from telegram.constants import ChatAction

from telegram.ext import (
    Application,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

load_dotenv()

TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")
OWNER_ID = int(os.getenv("TELEGRAM_OWNER_ID", "0"))
WEBAPP_URL = os.getenv("WEBAPP_URL", "").strip()

if not WEBAPP_URL:
    url_file = Path(__file__).with_name("webapp_url.txt")
    if url_file.exists():
        WEBAPP_URL = url_file.read_text(encoding="utf-8").strip()

if not WEBAPP_URL:
    WEBAPP_URL = "https://mailman-gas-jill-moss.trycloudflare.com"
MAX_DURATION = int(os.getenv("MAX_DURATION", "900"))
MAX_FILE_SIZE = int(os.getenv("MAX_FILE_SIZE", "45")) * 1024 * 1024
USER_COOLDOWN_SECONDS = 30
MAX_CONCURRENT_CONVERSIONS = 2

DATABASE_PATH = Path(__file__).with_name("rush_converter.db")
API_HOST = "0.0.0.0"
API_PORT = int(os.getenv("PORT", "8000"))
TELEGRAM_INITDATA_MAX_AGE = 86400

WEBAPP_DIR = Path(__file__).with_name("webapp")

api_runner = None
api_jobs = {}
api_tasks = set()
api_user_last_request = {}
api_active_jobs = set()
api_semaphore = None

# Website guest and account sessions
WEBSITE_SESSION_COOKIE = "rush_session"
WEBSITE_SESSION_MAX_AGE = 60 * 60 * 24 * 30
WEBSITE_DOWNLOAD_RETENTION = 60 * 30

URL_PATTERN = re.compile(r"https?://\S+", re.IGNORECASE)
def owner_only(handler):
    @wraps(handler)
    async def wrapper(update, context):
        user = update.effective_user

        if user is None or user.id != OWNER_ID:
            message = update.effective_message
            if message:
                await message.reply_text("🔒 This is a private bot.")
            return

        return await handler(update, context)

    return wrapper


URL_PATTERN = re.compile(r"https?://\S+", re.IGNORECASE)


def init_database():
    with sqlite3.connect(DATABASE_PATH) as connection:
        # Existing Telegram conversion history — keep unchanged.
        connection.execute("""
            CREATE TABLE IF NOT EXISTS conversion_history (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                length TEXT,
                date TEXT NOT NULL,
                status TEXT NOT NULL,
                error TEXT,
                url TEXT NOT NULL
            )
        """)

        connection.execute("""
            CREATE INDEX IF NOT EXISTS idx_history_user_date
            ON conversion_history (user_id, date DESC)
        """)

        # Website accounts.
        connection.execute("""
            CREATE TABLE IF NOT EXISTS website_users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)

        # Website login and guest sessions.
        connection.execute("""
            CREATE TABLE IF NOT EXISTS website_sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER,
                guest_id TEXT,
                expires_at REAL NOT NULL,
                FOREIGN KEY (user_id) REFERENCES website_users(id)
            )
        """)

        # Persistent conversion history for registered website users.
        connection.execute("""
            CREATE TABLE IF NOT EXISTS website_conversion_history (
                id TEXT PRIMARY KEY,
                account_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                length TEXT,
                date TEXT NOT NULL,
                status TEXT NOT NULL,
                error TEXT,
                url TEXT NOT NULL,
                FOREIGN KEY (account_id) REFERENCES website_users(id)
            )
        """)

        connection.execute("""
            CREATE INDEX IF NOT EXISTS idx_website_history_account_date
            ON website_conversion_history (account_id, date DESC)
        """)

    print("Rush Converter database is ready.")


def authenticate_telegram(init_data):
    if not init_data or not TOKEN:
        return None

    try:
        parsed = dict(parse_qsl(init_data, keep_blank_values=True))
        received_hash = parsed.pop("hash", None)

        if not received_hash:
            return None

        auth_date = int(parsed.get("auth_date", "0"))
        current_time = time.time()

        if (
            auth_date <= 0
            or auth_date > current_time + 60
            or current_time - auth_date > TELEGRAM_INITDATA_MAX_AGE
        ):
            return None

        if not parsed.get("user"):
            return None

        data_check_string = "\n".join(
            f"{key}={value}" for key, value in sorted(parsed.items())
        )

        secret_key = hmac.new(
            b"WebAppData",
            TOKEN.encode(),
            hashlib.sha256,
        ).digest()

        calculated_hash = hmac.new(
            secret_key,
            data_check_string.encode(),
            hashlib.sha256,
        ).hexdigest()

        if not hmac.compare_digest(calculated_hash, received_hash):
            return None

        user_data = json.loads(parsed["user"])
        user_id = user_data.get("id")

        return int(user_id) if user_id else None

    except (ValueError, TypeError, json.JSONDecodeError):
        return None


def update_api_job(job_id, **updates):
    job = api_jobs.get(job_id)

    if job is not None:
        job.update(updates)


def update_api_progress(job_id, message):
    job = api_jobs.get(job_id)

    if job is None:
        return

    if "Converting audio" in message:
        job["status"] = "converting"
        job["percent"] = 85
        return

    match = re.search(r"(\d{1,3})%", message)

    if match:
        percent = min(80, int(match.group(1)))
        job["status"] = "downloading"
        job["percent"] = percent


def valid_youtube_url(url):
    host = (urlparse(url).hostname or "").lower()
    return host == "youtu.be" or host.endswith(
        ("youtube.com", "youtube-nocookie.com")
    )
def hash_session_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def hash_password(password, salt=None):
    if salt is None:
        salt = secrets.token_hex(32)

    password_hash = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        bytes.fromhex(salt),
        310000,
    ).hex()

    return password_hash, salt


def verify_password(password, stored_hash, salt):
    calculated_hash, _ = hash_password(password, salt)

    return hmac.compare_digest(calculated_hash, stored_hash)


def create_website_session(user_id=None):
    token = secrets.token_urlsafe(48)
    guest_id = None if user_id is not None else str(uuid.uuid4())

    expires_at = time.time() + WEBSITE_SESSION_MAX_AGE

    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.execute(
            """
            INSERT INTO website_sessions
            (token_hash, user_id, guest_id, expires_at)
            VALUES (?, ?, ?, ?)
            """,
            (
                hash_session_token(token),
                user_id,
                guest_id,
                expires_at,
            ),
        )

    return token, guest_id, expires_at


def get_website_session(token):
    if not token:
        return None

    token_hash = hash_session_token(token)

    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.row_factory = sqlite3.Row

        row = connection.execute(
            """
            SELECT user_id, guest_id, expires_at
            FROM website_sessions
            WHERE token_hash = ?
            """,
            (token_hash,),
        ).fetchone()

        if row is None or row["expires_at"] <= time.time():
            connection.execute(
                "DELETE FROM website_sessions WHERE token_hash = ?",
                (token_hash,),
            )
            return None

        return dict(row)



@web.middleware
async def telegram_auth_middleware(request, handler):
    if not request.path.startswith("/api/"):
        return await handler(request)

    # Registration and login manage their own session cookies.
    if request.path in ("/api/auth/register", "/api/auth/login"):
        return await handler(request)

    # Telegram authentication.
    authorization = request.headers.get("Authorization", "")

    if authorization.startswith("tma "):
        user_id = authenticate_telegram(authorization[4:])

        if not user_id:
            return web.json_response(
                {"error": "Invalid Telegram authentication."},
                status=401,
            )

        request["auth_type"] = "telegram"
        request["user_id"] = user_id
        return await handler(request)

    # Website account or guest authentication.
    token = request.cookies.get(WEBSITE_SESSION_COOKIE)
    session = get_website_session(token)

    new_token = None

    if session is None:
        new_token, guest_id, expires_at = create_website_session()

        session = {
            "user_id": None,
            "guest_id": guest_id,
            "expires_at": expires_at,
        }

    if session["user_id"] is not None:
        request["auth_type"] = "website"
        request["account_id"] = session["user_id"]
    else:
        request["auth_type"] = "guest"
        request["guest_id"] = session["guest_id"]

    response = await handler(request)

    if new_token:
        response.set_cookie(
            WEBSITE_SESSION_COOKIE,
            new_token,
            max_age=WEBSITE_SESSION_MAX_AGE,
            httponly=True,
            secure=request.scheme == "https",
            samesite="Lax",
            path="/",
        )

    return response

       
async def api_register(request):
    try:
        data = await request.json()
    except (json.JSONDecodeError, ValueError):
        return web.json_response({"error": "Invalid request."}, status=400)

    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    if len(email) > 254 or not re.fullmatch(
        r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+",
        email,
    ):
        return web.json_response(
            {"error": "Enter a valid email address."},
            status=400,
        )

    if len(password) < 8 or len(password) > 128:
        return web.json_response(
            {"error": "Password must be 8–128 characters."},
            status=400,
        )

    password_hash, salt = hash_password(password)
    created_at = datetime.now(timezone.utc).isoformat()

    try:
        with sqlite3.connect(DATABASE_PATH) as connection:
            cursor = connection.execute(
                """
                INSERT INTO website_users
                (email, password_hash, password_salt, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (email, password_hash, salt, created_at),
            )
            account_id = cursor.lastrowid

    except sqlite3.IntegrityError:
        return web.json_response(
            {"error": "An account with this email already exists."},
            status=409,
        )

    token, _, _ = create_website_session(account_id)

    response = web.json_response({
        "success": True,
        "email": email,
    })

    response.set_cookie(
        WEBSITE_SESSION_COOKIE,
        token,
        max_age=WEBSITE_SESSION_MAX_AGE,
        httponly=True,
        secure=request.scheme == "https",
        samesite="Lax",
        path="/",
    )

    return response
async def api_login(request):
    try:
        data = await request.json()
    except (json.JSONDecodeError, ValueError):
        return web.json_response(
            {"error": "Invalid request."},
            status=400,
        )

    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.row_factory = sqlite3.Row

        user = connection.execute(
            """
            SELECT id, email, password_hash, password_salt
            FROM website_users
            WHERE email = ?
            """,
            (email,),
        ).fetchone()

    if user is None or not verify_password(
        password,
        user["password_hash"],
        user["password_salt"],
    ):
        return web.json_response(
            {"error": "Incorrect email or password."},
            status=401,
        )

    token, _, _ = create_website_session(user["id"])

    response = web.json_response({
        "success": True,
        "email": user["email"],
    })

    response.set_cookie(
        WEBSITE_SESSION_COOKIE,
        token,
        max_age=WEBSITE_SESSION_MAX_AGE,
        httponly=True,
        secure=request.scheme == "https",
        samesite="Lax",
        path="/",
    )

    return response
async def api_logout(request):
    token = request.cookies.get(WEBSITE_SESSION_COOKIE)

    if token:
        with sqlite3.connect(DATABASE_PATH) as connection:
            connection.execute(
                "DELETE FROM website_sessions WHERE token_hash = ?",
                (hash_session_token(token),),
            )

    response = web.json_response({"success": True})
    response.del_cookie(WEBSITE_SESSION_COOKIE, path="/")

    return response
async def api_get_session(request):
    if request["auth_type"] == "telegram":
        return web.json_response({"type": "telegram"})

    if request["auth_type"] == "website":
        with sqlite3.connect(DATABASE_PATH) as connection:
            user = connection.execute(
                "SELECT email FROM website_users WHERE id = ?",
                (request["account_id"],),
            ).fetchone()

        return web.json_response({
            "type": "account",
            "email": user[0] if user else None,
        })

    return web.json_response({"type": "guest"})

async def api_start_conversion(request):
    try:
        data = await request.json()
    except (json.JSONDecodeError, ValueError):
        return web.json_response({"error": "Invalid request data."}, status=400)

    url = str(data.get("url", "")).strip()

    if not url or not valid_youtube_url(url):
        return web.json_response(
            {"error": "Please provide a valid YouTube URL."},
            status=400,
        )

    auth_type = request["auth_type"]

    if auth_type == "telegram":
        owner_id = f"telegram:{request['user_id']}"
    elif auth_type == "website":
        owner_id = f"account:{request['account_id']}"
    else:
        owner_id = f"guest:{request['guest_id']}"

    now = time.monotonic()
    previous = api_user_last_request.get(owner_id)

    if previous is not None:
        remaining = USER_COOLDOWN_SECONDS - (now - previous)

        if remaining > 0:
            return web.json_response(
                {"error": f"Please wait {int(remaining) + 1} seconds."},
                status=429,
            )

    if len(api_active_jobs) >= MAX_CONCURRENT_CONVERSIONS:
        return web.json_response(
            {"error": "Rush Converter is busy. Try again shortly."},
            status=429,
        )

    job_id = str(uuid.uuid4())
    api_user_last_request[owner_id] = now
    api_active_jobs.add(job_id)

    api_jobs[job_id] = {
        "id": job_id,
        "auth_type": auth_type,
        "owner_id": owner_id,
        "user_id": request.get("user_id"),
        "account_id": request.get("account_id"),
        "guest_id": request.get("guest_id"),
        "url": url,
        "title": "Reading the video",
        "length": None,
        "status": "received",
        "percent": 0,
        "error": None,
        "download_path": None,
        "expires_at": None,
    }

    application = request.app["telegram_application"]

    task = asyncio.create_task(
        api_conversion_worker(application, job_id, owner_id, url)
    )

    api_tasks.add(task)
    task.add_done_callback(api_tasks.discard)

    return web.json_response({"id": job_id}, status=202)


async def api_conversion_worker(application, job_id, owner_id, url):
    folder = None
    title = "Unknown track"
    history_status = "failed"
    history_error = None
    keep_folder = False

    job = api_jobs[job_id]
    auth_type = job["auth_type"]

    try:
        folder = tempfile.mkdtemp(prefix="rush_api_")
        loop = asyncio.get_running_loop()

        def report_progress(message):
            loop.call_soon_threadsafe(
                update_api_progress, job_id, message
            )

        audio_path, title, artist, thumbnail_path = await asyncio.to_thread(
            download_audio, url, folder, report_progress
        )
        
        api_jobs[job_id]["artist"] = artist
        
        update_api_job(
            job_id,
            title=title,
            status="converting",
            percent=95,
        )

        if auth_type == "telegram":
            with open(audio_path, "rb") as audio, open(thumbnail_path, "rb") as thumbnail:
                await application.bot.send_audio(
                    chat_id=job["user_id"],
                    audio=audio,
                    thumbnail=thumbnail,
                    title=title[:64],
                    performer=artist[:64],
                    read_timeout=120,
                    write_timeout=120,
                    connect_timeout=30,
                )

            history_status = "sent"

        else:
            # Keep the MP3 temporarily for website downloads.
            keep_folder = True
            job["download_path"] = audio_path
            job["folder_path"] = folder
            job["expires_at"] = time.time() + WEBSITE_DOWNLOAD_RETENTION

            history_status = "sent"

        update_api_job(
            job_id,
            title=title,
            status="sent",
            percent=100,
            error=None,
        )

    except ValueError as error:
        history_error = str(error)

    except Exception:
        history_error = "Conversion failed. Try another link or check the bot logs."
        import traceback
        traceback.print_exc()

    finally:
        if folder is not None and not keep_folder:
            shutil.rmtree(folder, ignore_errors=True)

        if history_status == "failed":
            update_api_job(
                job_id,
                title=title,
                status="failed",
                error=history_error,
            )

        date = datetime.now(timezone.utc).isoformat()

        try:
            with sqlite3.connect(DATABASE_PATH) as connection:

                if auth_type == "telegram":
                    connection.execute(
                        """
                        INSERT INTO conversion_history
                        (id, user_id, title, length, date, status, error, url)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            job_id,
                            job["user_id"],
                            title,
                            None,
                            date,
                            history_status,
                            history_error,
                            url,
                        ),
                    )

                elif auth_type == "website":
                    connection.execute(
                        """
                        INSERT INTO website_conversion_history
                        (id, account_id, title, length, date, status, error, url)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            job_id,
                            job["account_id"],
                            title,
                            None,
                            date,
                            history_status,
                            history_error,
                            url,
                        ),
                    )

        except Exception:
            import traceback
            traceback.print_exc()

        api_active_jobs.discard(job_id)
async def api_download_job(request):
    job_id = request.match_info["job_id"]
    auth_type = request["auth_type"]

    if auth_type == "telegram":
        owner_id = f"telegram:{request['user_id']}"
    elif auth_type == "website":
        owner_id = f"account:{request['account_id']}"
    else:
        owner_id = f"guest:{request['guest_id']}"

    job = api_jobs.get(job_id)

    if job is None or job["owner_id"] != owner_id:
        return web.json_response(
            {"error": "Download not found."},
            status=404,
        )

    if job["status"] != "sent" or not job.get("download_path"):
        return web.json_response(
            {"error": "Your MP3 is not ready."},
            status=404,
        )

    if job.get("expires_at", 0) <= time.time():
        folder = job.get("folder_path")

        if folder:
            shutil.rmtree(folder, ignore_errors=True)

        job["download_path"] = None
        job["folder_path"] = None

        return web.json_response(
            {"error": "This download has expired. Convert the video again."},
            status=410,
        )

    audio_path = Path(job["download_path"])

    if not audio_path.is_file():
        return web.json_response(
            {"error": "The MP3 file is no longer available."},
            status=404,
        )

    safe_title = re.sub(
        r'[\\/:*?"<>|]', "", job.get("title", "Unknown Title")
    ).strip()

    safe_artist = re.sub(
        r'[\\/:*?"<>|]', "", job.get("artist", "Unknown Artist")
    ).strip()

    if not safe_title:
        safe_title = "Unknown Title"

    if not safe_artist:
        safe_artist = "Unknown Artist"

    filename = f"{safe_title} - {safe_artist}.mp3"

    return web.FileResponse(
        audio_path,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        },
    )

async def api_get_job(request):
    job_id = request.match_info["job_id"]
    auth_type = request["auth_type"]

    if auth_type == "telegram":
        owner_id = f"telegram:{request['user_id']}"
    elif auth_type == "website":
        owner_id = f"account:{request['account_id']}"
    else:
        owner_id = f"guest:{request['guest_id']}"

    job = api_jobs.get(job_id)

    if job is None or job["owner_id"] != owner_id:
        return web.json_response(
            {"error": "Job not found."},
            status=404,
        )

    download_url = None

    if (
        auth_type != "telegram"
        and job["status"] == "sent"
        and job.get("download_path")
        and job.get("expires_at", 0) > time.time()
    ):
        download_url = f"/api/jobs/{job_id}/download"

    return web.json_response({
        "id": job["id"],
        "title": job.get("title", "Processing your audio"),
        "length": job.get("length"),
        "status": job["status"],
        "percent": job["percent"],
        "error": job.get("error"),
        "download_url": download_url,
        "expires_at": job.get("expires_at"),
    })
async def api_get_history(request):
    auth_type = request["auth_type"]

    if auth_type == "telegram":
        with sqlite3.connect(DATABASE_PATH) as connection:
            connection.row_factory = sqlite3.Row

            rows = connection.execute(
                """
                SELECT id, title, length, date, status, error, url
                FROM conversion_history
                WHERE user_id = ?
                ORDER BY date DESC
                LIMIT 100
                """,
                (request["user_id"],),
            ).fetchall()

    elif auth_type == "website":
        with sqlite3.connect(DATABASE_PATH) as connection:
            connection.row_factory = sqlite3.Row

            rows = connection.execute(
                """
                SELECT id, title, length, date, status, error, url
                FROM website_conversion_history
                WHERE account_id = ?
                ORDER BY date DESC
                LIMIT 100
                """,
                (request["account_id"],),
            ).fetchall()

    else:
        # Guests do not get permanent conversion history.
        rows = []

    return web.json_response({
        "files": [dict(row) for row in rows]
    })

def download_audio(url, folder, progress_callback=None):
    def duration_filter(info, *, incomplete):
        duration = info.get("duration")
        if duration and duration > MAX_DURATION:
            return "That video is longer than the 15-minute limit."
        return None

    def progress_hook(data):
        if not progress_callback:
            return

        if data["status"] == "downloading":
            downloaded = data.get("downloaded_bytes", 0)
            total = data.get("total_bytes") or data.get("total_bytes_estimate")

            if total:
                percent = min(100, int(downloaded / total * 100))
                size_mb = downloaded / (1024 * 1024)
                progress_callback(
                    f"\U0001F3B5 Rush Converter\n\n"
                    f"\U00002B07 Downloading audio...\n"
                    f"{'?' * (percent // 10)}"
                    f"{'?' * (10 - percent // 10)} {percent}%\n\n"
                        cookie_source = Path("/etc/secrets/youtube.com_cookies")
    cookie_copy = Path(folder) / "youtube_cookies.txt"
    shutil.copy2(cookie_source, cookie_copy)

        options = {
        "cookiefile": str(cookie_copy),
        "format": "140/bestaudio[ext=m4a]/bestaudio",
        "js_runtimes": {
            "deno": {
                "path": str(Path(__file__).with_name(".deno") / "bin" / "deno"),
            },
        },
        "extractor_args": {
            "youtubepot-bgutilscript": {
                "server_home": [
                    str(
                        Path(__file__).with_name("bgutil-ytdlp-pot-provider")
                        / "server"
                    )
                ],
            },
            "youtube": {
                "player_client": ["mweb", "tv", "web_safari"],
            },
        },
        "outtmpl": str(Path(folder) / "%(id)s.%(ext)s"),
        "noplaylist": True,
        "verbose": True,
        "quiet": False,
        "no_warnings": False,
        "socket_timeout": 30,
        "retries": 3,
        "fragment_retries": 3,
        "max_filesize": MAX_FILE_SIZE,
        "match_filter": duration_filter,
       
    def progress_hook(data):
        if not progress_callback:
            return

        if data["status"] == "downloading":
            downloaded = data.get("downloaded_bytes", 0)
            total = data.get("total_bytes") or data.get("total_bytes_estimate")

            if total:
                percent = min(100, int(downloaded / total * 100))
                size_mb = downloaded / (1024 * 1024)

                progress_callback(
                    f"🎵 Rush Converter\n\n"
                    f"⬇ Downloading audio...\n"
                    f"{'█' * (percent // 10)}"
                    f"{'░' * (10 - percent // 10)} {percent}%\n\n"
                    f"Downloaded: {size_mb:.1f} MB"
                )
    cookie_source = Path("/etc/secrets/youtube.com_cookies")
    cookie_copy = Path(folder) / "youtube_cookies.txt"
    shutil.copy2(cookie_source, cookie_copy)

    options = {
        "writethumbnail": True,
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": "128",
            },
            {
                "key": "FFmpegThumbnailsConvertor",
                "format": "jpg",
            },
        ],
    }


    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(url, download=True)
        if not info:
            raise ValueError("Could not download this video.")

        filename = ydl.prepare_filename(info)
        mp3_path = str(Path(filename).with_suffix(".mp3"))

    if not os.path.isfile(mp3_path):
        raise RuntimeError("The MP3 file was not created.")

    video_id = info.get("id")
    folder_path = Path(folder)

    if not video_id:
        raise RuntimeError("Could not identify the video thumbnail.")

    candidates = [
        folder_path / f"{video_id}{ext}"
        for ext in (".jpg", ".jpeg", ".webp", ".png", ".avif")
    ]
    source_thumbnail = next(
        (candidate for candidate in candidates if candidate.is_file()),
        None
    )

    if source_thumbnail is None:
        raise RuntimeError("YouTube thumbnail was not downloaded.")

    cover_path = folder_path / f"{video_id}_cover.jpg"
    thumbnail_path = folder_path / f"{video_id}_telegram.jpg"

    result = subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(source_thumbnail),
            "-frames:v", "1", "-q:v", "2", str(cover_path),
        ],
        capture_output=True,
        text=True,
    )

    if result.returncode != 0 or not cover_path.is_file():
        raise RuntimeError("Could not convert the cover image.")

    thumbnail_created = False

    for quality in (5, 8, 11, 14, 17, 20):
        result = subprocess.run(
            [
                "ffmpeg", "-y", "-i", str(cover_path),
                "-frames:v", "1",
                "-vf", "scale=160:160:force_original_aspect_ratio=decrease",
                "-q:v", str(quality),
                str(thumbnail_path),
            ],
            capture_output=True,
            text=True,
        )

        if (
            result.returncode == 0
            and thumbnail_path.is_file()
            and thumbnail_path.stat().st_size < 200 * 1024
        ):
            thumbnail_created = True
            break

    if not thumbnail_created:
        raise RuntimeError("Could not create a Telegram-compatible thumbnail.")

    artist = (
        info.get("artist")
        or info.get("creator")
        or info.get("uploader")
        or info.get("channel")
        or "Unknown Artist"
    )

    artist = re.sub(r"\\s+-\\s+Topic$", "", artist, flags=re.IGNORECASE).strip()

    title = info.get("track") or info.get("title") or "Audio"
    title = re.sub(r"^\s*official\b[\s:–-]*", "", title, flags=re.IGNORECASE)

    # Remove promotional labels at the end.
    title = re.sub(
        r"\s*[\[(].*?(?:video|audio|visualizer|visualiser|4k|hd).*?[\])]",
        "",
        title,
        flags=re.IGNORECASE,
    ).strip()

    # Remove repeated artist names from the beginning of the title.
    while artist and artist.lower() != "unknown artist":
        cleaned = re.sub(
            r"^\s*" + re.escape(artist) + r"\s*[-–:|]+\s*",
            "",
            title,
            count=1,
            flags=re.IGNORECASE,
        )
        if cleaned == title:
            break
        title = cleaned.strip()

    title = re.sub(r"\s+", " ", title).strip(" -–:")
    if not title:
        title = "Audio"

    try:
        tags = ID3(mp3_path)
    except ID3NoHeaderError:
        tags = ID3()

    tags.delall("TIT2")
    tags.delall("TPE1")
    tags.delall("APIC")

    tags.add(TIT2(encoding=3, text=title))
    tags.add(TPE1(encoding=3, text=artist))
    tags.add(
        APIC(
            encoding=3,
            mime="image/jpeg",
            type=3,
            desc="Cover",
            data=cover_path.read_bytes(),
        )
    )
    tags.save(mp3_path)

    if os.path.getsize(mp3_path) > MAX_FILE_SIZE:
        raise ValueError("The MP3 is larger than the 45 MB limit.")

    return mp3_path, title, artist, str(thumbnail_path)


async def handle_link(update: Update, context: ContextTypes.DEFAULT_TYPE):
    message = update.effective_message

    if message.web_app_data:
        try:
            payload = json.loads(message.web_app_data.data)
            submitted_url = payload.get("url", "")
        except (json.JSONDecodeError, AttributeError):
            await message.reply_text("Invalid Mini App data.")
            return
    else:
        submitted_url = message.text or ""

    match = URL_PATTERN.search(submitted_url)

    if not match:
        await message.reply_text("Send me a YouTube link to get started.")
        return

    url = match.group(0).rstrip(".,!?)]}")

    if not valid_youtube_url(url):
        await message.reply_text("Please send a valid YouTube URL.")
        return

    user = update.effective_user
    if user is None:
        return

    user_id = user.id
    now = asyncio.get_running_loop().time()

    last_requests = context.application.bot_data.setdefault(
        "last_requests", {}
    )
    active = context.application.bot_data.get("active_conversions", 0)

    previous_request = last_requests.get(user_id)
    if previous_request is not None:
        remaining = USER_COOLDOWN_SECONDS - (now - previous_request)
        if remaining > 0:
            await message.reply_text(
                f"Please wait {int(remaining) + 1} seconds before trying again."
            )
            return

    if active >= MAX_CONCURRENT_CONVERSIONS:
        await message.reply_text(
            "Rush Converter is busy right now. Please try again shortly."
        )
        return

    context.application.bot_data["active_conversions"] = active + 1
    last_requests[user_id] = now

    status = None
    folder = None

    try:
        status = await message.reply_text("⏳ Processing your audio...")
        start_time = asyncio.get_running_loop().time()
        folder = tempfile.mkdtemp(prefix="musicbots_")

        await context.bot.send_chat_action(
            chat_id=message.chat_id,
            action=ChatAction.TYPING,
        )

        progress = {"text": ""}
        loop = asyncio.get_running_loop()

        def report_progress(text):
            loop.call_soon_threadsafe(
                progress.update, {"text": text}
            )

        download_task = asyncio.create_task(
            asyncio.to_thread(
                download_audio, url, folder, report_progress
            )
        )

        last_text = ""

        while not download_task.done():
            current_text = progress["text"]

            if current_text and current_text != last_text:
                try:
                    await status.edit_text(current_text)
                    last_text = current_text
                except Exception:
                    pass

            await asyncio.sleep(1)

        audio_path, title, artist, thumbnail_path = await download_task
        download_finished = asyncio.get_running_loop().time()

        print(
            f"Download + conversion: "
            f"{download_finished - start_time:.2f}s"
        )

        await status.edit_text("📤 Uploading your MP3...")

        with open(audio_path, "rb") as audio, open(thumbnail_path, "rb") as thumbnail:
            await message.reply_audio(
                audio=audio,
                thumbnail=thumbnail,
                title=title[:64],
                performer=artist[:64],
                read_timeout=120,
                write_timeout=120,
                connect_timeout=30,
            )

        upload_finished = asyncio.get_running_loop().time()

        print(
            f"Telegram upload: "
            f"{upload_finished - download_finished:.2f}s"
        )
        print(f"Total time: {upload_finished - start_time:.2f}s")

        await status.delete()

    except ValueError as error:
        if status is not None:
            await status.edit_text(f"⚠️ {error}")

    except Exception:
        if status is not None:
            await status.edit_text(
                "❌ Conversion failed. Try another link or check the bot logs."
            )
        raise

    finally:
        if folder is not None:
            shutil.rmtree(folder, ignore_errors=True)

        context.application.bot_data["active_conversions"] = max(
            0,
            context.application.bot_data.get("active_conversions", 1) - 1,
        )

async def start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    keyboard = [
        [
            KeyboardButton(
                text="🎵 Open Rush Converter",
                web_app=WebAppInfo(
    url=WEBAPP_URL
),
            )
        ]
    ]

    reply_markup = ReplyKeyboardMarkup(
        keyboard,
        resize_keyboard=True,
    )

    await update.message.reply_text(
        "🎵 Welcome to Rush Converter!\n\n"
        "Open the Mini App or send me a YouTube link.\n"
        "Maximum length: 15 minutes.",
        reply_markup=reply_markup,
    )






async def start_api(application):
    init_database()

    api = web.Application(middlewares=[telegram_auth_middleware])
    api["telegram_application"] = application

    # Website accounts
    # Website accounts
    api.router.add_post("/api/auth/register", api_register)
    api.router.add_post("/api/auth/login", api_login)
    api.router.add_post("/api/auth/logout", api_logout)
    api.router.add_get("/api/session", api_get_session)

    # Conversions and history
    api.router.add_post("/api/convert", api_start_conversion)
    api.router.add_get("/api/jobs/{job_id}", api_get_job)
    api.router.add_get("/api/jobs/{job_id}/download", api_download_job)
    api.router.add_get("/api/history", api_get_history)
    api.router.add_get(
        "/",
        lambda request: web.FileResponse(WEBAPP_DIR / "index.html"),
    )

    api.router.add_static("/", WEBAPP_DIR, show_index=False)

    runner = web.AppRunner(api)
    await runner.setup()

    site = web.TCPSite(runner, API_HOST, API_PORT)
    await site.start()

    application.bot_data["api_runner"] = runner

    print(f"Rush Converter API is running on port {API_PORT}.")


async def stop_api(application):
    runner = application.bot_data.get("api_runner")

    if runner is not None:
        await runner.cleanup()

    print("Rush Converter API stopped.")


def main():
    if not TOKEN:
        raise RuntimeError("TELEGRAM_BOT_TOKEN is missing from .env")

    if OWNER_ID == 0:
        raise RuntimeError("TELEGRAM_OWNER_ID is missing from .env")

    app = (
        Application.builder()
        .token(TOKEN)
        .connect_timeout(20)
        .read_timeout(30)
        .get_updates_connect_timeout(20)
        .get_updates_read_timeout(30)
        .post_init(start_api)
        .post_shutdown(stop_api)
        .build()
    )

    app.add_handler(
        CommandHandler("start", start)
    )

    app.add_handler(
        MessageHandler(
            filters.StatusUpdate.WEB_APP_DATA,
            handle_link,
        )
    )

    app.add_handler(
        MessageHandler(
            filters.TEXT & ~filters.COMMAND,
            handle_link,
        )
    )

    print("Rush Converter Personal Edition is running.")
    app.run_polling(bootstrap_retries=5)


if __name__ == "__main__":
    main()
