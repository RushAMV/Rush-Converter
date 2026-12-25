const $ = id => document.getElementById(id);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// The Telegram script also creates this object in a normal browser,
// so check the platform to know whether we are really inside Telegram.
const tg = window.Telegram?.WebApp;
const inTelegram = Boolean(tg) && tg.platform !== "unknown";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const GLIDE = "cubic-bezier(.22, 1, .36, 1)";

if (inTelegram) {
    tg.ready();
    tg.expand();
}

$("sample-note").hidden = !RushAPI.SAMPLE;

// ---------------------------------------------------------------- Sliding highlight
// Used by the navbar and every group of choices.

function placeThumb(slider) {
    const active = slider.querySelector('[aria-current="page"], label:has(input:checked)');
    if (!active || !active.offsetWidth) return;
    const thumb = slider.querySelector(".thumb");
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.transform = `translateX(${active.offsetLeft}px)`;
    if (!slider.classList.contains("ready")) {
        thumb.getBoundingClientRect();
        slider.classList.add("ready");
    }
}

const thumbWatcher = new ResizeObserver(entries => entries.forEach(e => placeThumb(e.target)));
document.querySelectorAll(".slider").forEach(slider => {
    thumbWatcher.observe(slider);
    slider.addEventListener("change", () => placeThumb(slider));
});

// ---------------------------------------------------------------- Tabs

const views = ["convert", "history", "settings"];
let currentView = null;

function showView() {
    const name = views.includes(location.hash.slice(1)) ? location.hash.slice(1) : "convert";
    if (name === currentView) return;
    const direction = views.indexOf(name) - views.indexOf(currentView);

    views.forEach(view => { $(`view-${view}`).hidden = view !== name; });
    document.querySelectorAll(".tabs a").forEach(link => {
        if (link.hash === `#${name}`) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    });
    placeThumb(document.querySelector(".tabs"));
    window.scrollTo(0, 0);

    if (currentView && !reducedMotion.matches) {
        $(`view-${name}`).animate(
            [{ transform: `translateX(${Math.sign(direction) * 36}px)` }, { transform: "none" }],
            { duration: 420, easing: GLIDE }
        );
    }
    currentView = name;
    Stage.wake();
}

window.addEventListener("hashchange", showView);

// ---------------------------------------------------------------- Link field

const form = $("convert-form");
const urlInput = $("youtube-url");
const defaultMessage = $("url-message").textContent;

function setMessage(text = defaultMessage, isError = false) {
    $("url-message").textContent = text;
    $("url-field").classList.toggle("invalid", isError);
    $("url-message").classList.toggle("error", isError);
    urlInput.setAttribute("aria-invalid", String(isError));
}

function isYouTubeUrl(value) {
    try {
        const { protocol, hostname } = new URL(value);
        const host = hostname.toLowerCase();
        return /^https?:$/.test(protocol) &&
            (host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com"));
    } catch {
        return false;
    }
}

urlInput.addEventListener("input", () => setMessage());

$("paste-btn").addEventListener("click", async () => {
    try {
        const text = (await navigator.clipboard.readText()).trim();
        if (!text) {
            setMessage("Nothing is copied yet. Copy a YouTube link first.", true);
            return;
        }
        urlInput.value = text;
        if (isYouTubeUrl(text)) setMessage("Link pasted.");
        else setMessage("That isn't a YouTube link. Copy one from YouTube and paste again.", true);
    } catch {
        urlInput.focus();
        setMessage("Paste is blocked here. Hold the field and choose Paste.", true);
    }
});

form.addEventListener("submit", event => {
    event.preventDefault();
    const url = urlInput.value.trim();

    if (!url || !isYouTubeUrl(url)) {
        setMessage(url ? "Use a link from youtu.be or youtube.com." : "Paste a YouTube link first.", true);
        urlInput.focus();
        return;
    }

    runJob(url);
});

// ---------------------------------------------------------------- Running job

const DETAILS = {
    received: "Checking the video",
    downloading: "Downloading the audio",
    converting: "Converting to MP3",
    sent: "Sent to your Telegram chat"
};

function setText(id, text) {
    if ($(id).textContent !== text) $(id).textContent = text;
}

// Swaps the form and the job text, and keeps the hidden one out of reach.
function showJob(show) {
    $("job-fold").classList.toggle("open", show);
    $("form-fold").classList.toggle("open", !show);
    $("job-fold").inert = !show;
    $("form-fold").inert = show;
    $("job-progress").hidden = !show;
}

function drawJob(job) {
    const failed = job.status === "failed";
    const finished = failed || job.status === "sent";
    const readyToDownload = job.status === "sent" && job.download_url;

    Stage.set(job.status, job.percent);
    setText("job-title", job.title);

    setText(
        "job-detail",
        failed ? job.error : readyToDownload
            ? "Your MP3 is ready to download."
            : DETAILS[job.status]
    );

    $("job-detail").classList.toggle("error", failed);
    $("job-progress").setAttribute("aria-valuenow", job.percent || 0);

    $("job-action").hidden = !finished;
    $("job-another").hidden = !readyToDownload;

    setText(
        "job-action",
        failed ? "Try again" : readyToDownload
            ? "Download MP3"
            : "Convert another"
    );

    $("job-action").dataset.retry = failed;
    $("job-action").dataset.download = readyToDownload
        ? job.download_url
        : "";

    showJob(true);
}

// Today the bot receives links through sendData, which closes this page.
// The short animation plays first, then the link goes out.
async function sendToBot(url) {
    Heatwave.pulse();
    drawJob({ title: "Sending your link", status: "received", percent: 0 });
    setText("job-detail", "The MP3 will arrive in this chat");
    await wait(reducedMotion.matches ? 0 : 700);
    try {
        tg.sendData(JSON.stringify({ url }));
        Stage.set("sent");
        setText("job-title", "Link sent");
    } catch {
        drawJob({ title: "Link not sent", status: "failed", error: "Close this page and open it again from the bot's button." });
    }
}

async function runJob(url) {
    setMessage();
    Heatwave.pulse();
    try {
        const { id } = await RushAPI.startJob(url);
        let job;
        do {
            job = await RushAPI.getJob(id);
            drawJob(job);
            if (job.status === "sent" || job.status === "failed") break;
            await wait(400);
        } while (true);

        if (job.status === "sent") {
            Heatwave.pulse();
            urlInput.value = "";
            await wait(reducedMotion.matches ? 0 : 600);
            await loadFiles(id);
        }
        } catch (error) {
        console.error("Rush Converter error:", error);

        drawJob({
            title: "Request failed",
            status: "failed",
            error: error.message || "Unknown error"
        });
    }
}

function resetJob() {
    Stage.set("idle");
    showJob(false);
}

$("job-action").addEventListener("click", () => {
    const button = $("job-action");
    const retry = button.dataset.retry === "true";
    const downloadUrl = button.dataset.download;

    if (downloadUrl) {
        const link = document.createElement("a");
        link.href = downloadUrl;
        link.download = "Rush-Converter.mp3";
        document.body.appendChild(link);
        link.click();
        link.remove();
        return;
    }

    resetJob();

    if (retry && isYouTubeUrl(urlInput.value.trim())) {
        form.requestSubmit();
    } else {
        urlInput.focus({ preventScroll: true });
    }
});

$("job-another").addEventListener("click", () => {
    resetJob();
    urlInput.focus({ preventScroll: true });
});

// ---------------------------------------------------------------- Files

let files = [];

function formatDate(iso) {
    const date = new Date(iso);
    const midnight = new Date().setHours(0, 0, 0, 0);
    const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    if (date >= midnight) return `Today, ${time}`;
    if (date >= midnight - 864e5) return `Yesterday, ${time}`;
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

// Each title always gets the same little cover, so files are easy to spot.
function cover(file) {
    let seed = 7;
    for (const letter of file.title) seed = (seed * 31 + letter.codePointAt(0)) % 9973;
    const node = el("span", "cover");
    node.setAttribute("aria-hidden", "true");
    node.dataset.tone = file.status === "failed" ? "failed" : seed % 3;
    for (let i = 0; i < 5; i++) {
        const bar = el("i");
        bar.style.height = `${file.status === "failed" ? 4 : 7 + (seed >> i) % 17}px`;
        node.append(bar);
    }
    return node;
}

function fileRow(file, isNew) {
    const li = el("li", "file");
    const info = el("div", "file-info");
    info.append(el("p", "file-title", file.title));
    if (file.error) info.append(el("p", "file-meta error", file.error));
    else info.append(el("p", "file-meta", [file.length, formatDate(file.date)].filter(Boolean).join("  ")));

    const reuse = el("button", "quiet", "Use link");
    reuse.type = "button";
    reuse.setAttribute("aria-label", `Use the link for ${file.title}`);
    reuse.addEventListener("click", () => {
        if ($("job-action").hidden && $("job-fold").classList.contains("open")) {
            location.hash = "#convert";
            return;
        }
        resetJob();
        urlInput.value = file.url;
        setMessage("Link added. Press Convert to start.");
        location.hash = "#convert";
        window.scrollTo({ top: 0, behavior: reducedMotion.matches ? "auto" : "smooth" });
    });

    li.append(cover(file), info, reuse);
    if (isNew && !reducedMotion.matches) requestAnimationFrame(() => {
        li.animate([{ height: 0, opacity: 0 }, { height: `${li.offsetHeight}px`, opacity: 1 }], { duration: 600, easing: GLIDE });
    });
    return li;
}

function note(title, text, action) {
    const li = el("li", "files-note");
    li.append(el("p", "file-title", title), el("p", "", text));
    if (action) {
        const button = el("button", "quiet", "Try again");
        button.type = "button";
        button.addEventListener("click", action);
        li.append(button);
    }
    return li;
}

function drawHistory(newId) {
    const query = $("history-search").value.trim().toLowerCase();
    const status = document.querySelector('input[name="status"]:checked').value;
    const found = files.filter(f =>
        f.title.toLowerCase().includes(query) && (status === "all" || f.status === status));

    if (!files.length) {
        const empty = () => note("No files yet", "Convert a link and it will be listed here.");
        $("recent-list").replaceChildren(empty());
        $("history-list").replaceChildren(empty());
        return;
    }

    $("recent-list").replaceChildren(...files.slice(0, 4).map(f => fileRow(f, f.id === newId)));
    $("history-list").replaceChildren(...(found.length
        ? found.map(f => fileRow(f))
        : [note("No matches", "Try another title or choose All.")]));
}

async function loadFiles(newId) {
    try {
        files = await RushAPI.getHistory();
        drawHistory(newId);
    } catch {
        for (const id of ["recent-list", "history-list"]) {
            $(id).replaceChildren(note("Files could not load", "Check your connection.", () => loadFiles()));
        }
    }
}

$("history-search").addEventListener("input", () => drawHistory());
document.querySelectorAll('input[name="status"]').forEach(input =>
    input.addEventListener("change", () => drawHistory()));

// ---------------------------------------------------------------- Theme

function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const input = document.querySelector(`input[name="theme"][value="${theme}"]`);
    input.checked = true;
    placeThumb(input.closest(".slider"));

    const ground = theme === "dark" ? "#12131f" : "#eef0f8";
    document.querySelector('meta[name="theme-color"]').content = ground;
    if (inTelegram) {
        try {
            tg.setHeaderColor(ground);
            tg.setBackgroundColor(ground);
        } catch { /* older Telegram versions */ }
    }
    Stage.refresh();
    Heatwave.refresh();
}

// The new theme spreads in a circle from the choice that was pressed.
document.querySelectorAll('input[name="theme"]').forEach(input => input.addEventListener("change", async () => {
    const next = input.value;
    try { localStorage.setItem("rush-theme", next); } catch { /* private mode */ }

    if (!document.startViewTransition || reducedMotion.matches) {
        applyTheme(next);
        return;
    }

    const box = input.closest("label").getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

    try {
        await document.startViewTransition(() => applyTheme(next)).ready;
        document.documentElement.animate(
            { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
            { duration: 650, easing: GLIDE, pseudoElement: "::view-transition-new(root)" }
        );
    } catch { /* the theme still changes without the animation */ }
}));

// ---------------------------------------------------------------- Start

applyTheme(document.documentElement.dataset.theme);
showView();
loadFiles();
