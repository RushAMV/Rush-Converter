// =====================================
// MUSICBOTS â€” MINI APP CONTROLLER
// =====================================

const tg = window.Telegram?.WebApp;

if (tg) {
    tg.ready();
    tg.expand();

    try {
        tg.setHeaderColor("#080812");
        tg.setBackgroundColor("#080812");
    } catch (error) {
        console.log("Telegram theme settings unavailable.");
    }
}

// =====================================
// ELEMENTS
// =====================================

const urlInput = document.getElementById("youtube-url");
const convertBtn = document.getElementById("convert-btn");
const pasteBtn = document.getElementById("paste-btn");

const progressArea = document.getElementById("progress-area");
const progressLabel = document.getElementById("progress-label");
const progressMessage = document.getElementById("progress-message");

const buttonLabel = convertBtn.querySelector(".button-label");

// =====================================
// YOUTUBE URL VALIDATION
// =====================================

function isYouTubeUrl(value) {
    try {
        const url = new URL(value);
        const host = url.hostname.toLowerCase();

        return (
            host === "youtu.be" ||
            host === "youtube.com" ||
            host.endsWith(".youtube.com")
        );
    } catch {
        return false;
    }
}

// =====================================
// STATUS DISPLAY
// =====================================

function showStatus(title, message, type = "normal") {
    progressArea.classList.remove("hidden");

    progressLabel.textContent = title;
    progressMessage.textContent = message;

    progressArea.dataset.status = type;
}

function hideStatus() {
    progressArea.classList.add("hidden");
    delete progressArea.dataset.status;
}

// =====================================
// PASTE BUTTON
// =====================================

pasteBtn.addEventListener("click", async () => {
    try {
        const text = await navigator.clipboard.readText();

        if (!text) {
            showStatus(
                "Clipboard empty",
                "Copy a YouTube link first.",
                "error"
            );
            return;
        }

        urlInput.value = text.trim();
        urlInput.focus();

        showStatus(
            "Link pasted",
            "Your YouTube link is ready.",
            "success"
        );

    } catch (error) {
        urlInput.focus();

        showStatus(
            "Manual paste required",
            "Tap and hold the input field, then choose Paste.",
            "error"
        );
    }
});

// =====================================
// INPUT INTERACTIONS
// =====================================

urlInput.addEventListener("input", () => {
    if (!progressArea.classList.contains("hidden")) {
        hideStatus();
    }
});

urlInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
        convertBtn.click();
    }
});

// =====================================
// CONVERT BUTTON
// =====================================

convertBtn.addEventListener("click", () => {
    const url = urlInput.value.trim();

    if (!url) {
        showStatus("Link required", "Paste a YouTube link before starting.", "error");
        urlInput.focus();
        return;
    }

    if (!isYouTubeUrl(url)) {
        showStatus("Invalid YouTube link", "Check your URL and try again.", "error");
        urlInput.focus();
        return;
    }

    if (!tg) {
        showStatus("Telegram required", "Open Rush Converter inside Telegram to convert audio.", "error");
        return;
    }

    convertBtn.disabled = true;
    pasteBtn.disabled = true;
    buttonLabel.textContent = "Link sent";

    showStatus(
        "Link sent successfully",
        "Your audio is being processed. Check your Telegram chat for the MP3.",
        "success"
    );

    try {
        tg.sendData(JSON.stringify({ url }));
    } catch (error) {
        convertBtn.disabled = false;
        pasteBtn.disabled = false;
        buttonLabel.textContent = "Start conversion";

        showStatus(
            "Could not send link",
            "Close the app and open Rush Converter again.",
            "error"
        );
    }
});
// =====================================
// NAVIGATION
// =====================================

const navButtons = document.querySelectorAll("[data-page]");

function changePage(page) {
    navButtons.forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === page
        );
    });

    if (page === "history") {
        document.querySelector(".recent").scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

    } else if (page === "settings") {
        showStatus(
            "Settings",
            "More customization options are coming soon.",
            "normal"
        );

        document.querySelector(".converter").scrollIntoView({
            behavior: "smooth",
            block: "center"
        });

    } else {
        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });
    }
}

navButtons.forEach(button => {
    button.addEventListener("click", () => {
        changePage(button.dataset.page);
    });
});

document.getElementById("view-all").addEventListener("click", () => {
    changePage("history");
});

// =====================================
// BUTTON PRESS FEEDBACK
// =====================================

const interactiveElements = document.querySelectorAll(
    "button, .input-wrap"
);

interactiveElements.forEach(element => {

    element.addEventListener("pointerdown", () => {
        if (element.matches(":disabled")) return;

        element.classList.remove("pop-feedback");
        element.classList.add("is-pressed");
    });

    const release = () => {
        element.classList.remove("is-pressed");

        if (element.matches(":disabled")) return;

        element.classList.remove("pop-feedback");

        void element.offsetWidth;

        element.classList.add("pop-feedback");
    };

    element.addEventListener("pointerup", release);

    element.addEventListener("pointercancel", () => {
        element.classList.remove("is-pressed");
    });

    element.addEventListener("pointerleave", () => {
        element.classList.remove("is-pressed");
    });

    element.addEventListener("animationend", event => {
        if (event.animationName === "popFeedback") {
            element.classList.remove("pop-feedback");
        }
    });
});

// =====================================
// APP ENTRANCE
// =====================================

function startInterface() {
    document.querySelector(".app").classList.add("app-ready");
}

if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", startInterface);
} else {
    startInterface();
}

console.log("Rush Converter interface initialized.");
