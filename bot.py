import asyncio
import os
import re
import json
import shutil
import tempfile
from pathlib import Path
from urllib.parse import urlparse
from functools import wraps

import yt_dlp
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

URL_PATTERN = re.compile(r"https?://\S+", re.IGNORECASE)
def owner_only(handler):
    @wraps(handler)
    async def wrapper(update, context):
        user = update.effective_user

        if user is None or user.id != OWNER_ID:
            message = update.effective_message
            if message:
                await message.reply_text("ðŸ”’ This is a private bot.")
            return

        return await handler(update, context)

    return wrapper


def valid_youtube_url(url):
    host = (urlparse(url).hostname or "").lower()
    return host == "youtu.be" or host.endswith(
        ("youtube.com", "youtube-nocookie.com")
    )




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
                    f"ðŸŽµ Rush Converter\n\n"
                    f"â¬‡ï¸ Downloading audio...\n"
                    f"{'â–ˆ' * (percent // 10)}"
                    f"{'â–‘' * (10 - percent // 10)} {percent}%\n\n"
                    f"ðŸ“¦ Downloaded: {size_mb:.2f} MB"
                )

        elif data["status"] == "finished":
            progress_callback(
                "ðŸŽ§ Download complete!\n\n"
                "Converting audio to MP3..."
            )

    options = {
        "format": "140/bestaudio[ext=m4a]/bestaudio",
        "js_runtimes": {"deno": {}},
        "outtmpl": str(Path(folder) / "%(id)s.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "socket_timeout": 30,
        "retries": 3,
        "fragment_retries": 3,
        "max_filesize": MAX_FILE_SIZE,
        "match_filter": duration_filter,
        "progress_hooks": [progress_hook],
        "postprocessors": [{
    "key": "FFmpegExtractAudio",
    "preferredcodec": "mp3",
    "preferredquality": "128",
}],
"postprocessor_args": [
    "-threads", "0",
    "-preset", "ultrafast",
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

    if os.path.getsize(mp3_path) > MAX_FILE_SIZE:
        raise ValueError("The MP3 is larger than the 45 MB limit.")

    return mp3_path, info.get("title", "Audio")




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

    status = await message.reply_text("â³ Processing your audio...")
    start_time = asyncio.get_running_loop().time()
    folder = tempfile.mkdtemp(prefix="musicbots_")

    try:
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

        audio_path, title = await download_task
        download_finished = asyncio.get_running_loop().time()

        print(
            f"Download + conversion: "
            f"{download_finished - start_time:.2f}s"
        )

        await status.edit_text("ðŸ“¤ Uploading your MP3...")

        with open(audio_path, "rb") as audio:
            await message.reply_audio(
                audio=audio,
                title=title[:64],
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
        await status.edit_text(f"âš ï¸ {error}")
    except Exception:
        await status.edit_text(
            "âŒ Conversion failed. Try another link or check the bot logs."
        )
        raise
    finally:
        shutil.rmtree(folder, ignore_errors=True)



def main():
    if not TOKEN:
        raise RuntimeError("TELEGRAM_BOT_TOKEN is missing from .env")

    if OWNER_ID == 0:
        raise RuntimeError("TELEGRAM_OWNER_ID is missing from .env")

    app = Application.builder().token(TOKEN).build()

    app.add_handler(
        CommandHandler("start", owner_only(start))
    )

    app.add_handler(
        MessageHandler(
            filters.StatusUpdate.WEB_APP_DATA,
            owner_only(handle_link),
        )
    )

    app.add_handler(
        MessageHandler(
            filters.TEXT & ~filters.COMMAND,
            owner_only(handle_link),
        )
    )

    print("Rush Converter Personal Edition is running.")
    app.run_polling()


if __name__ == "__main__":
    main()
