
const RushAPI = (() => {
    const tg = window.Telegram?.WebApp;

if (tg) {
    tg.ready();
    tg.expand();
}

const inTelegram = Boolean(tg) && tg.platform !== "unknown";
const SAMPLE = !inTelegram;

console.log("Rush diagnostic:", {
    telegramDetected: Boolean(tg),
    platform: tg?.platform,
    initDataAvailable: Boolean(tg?.initData),
    initDataLength: tg?.initData?.length || 0
});
    const state = new URLSearchParams(location.search).get("state");

    const ago = hours => new Date(Date.now() - hours * 3600e3).toISOString();

    const file = (id, title, length, hours, error = null) => ({
        id,
        title,
        length,
        error,
        date: ago(hours),
        status: error ? "failed" : "sent",
        url: `https://youtu.be/sample-${id}`
    });

    const files = state === "empty" ? [] : [
        file("a1", "Rainy night practice mix", "12:40", 2),
        file("a2", "Bass lesson, part 2", "8:15", 5),
        file("a3", "Full concert recording", "1:32:08", 26, "Longer than 15 minutes"),
        file("a4", "áž—áŸ’áž›áŸáž„ážŸáž˜áŸ’ážšáž¶áž”áŸ‹áž’áŸ’ážœážŠáŸ†ážŽáž¾ážš", "14:52", 30),
        file("a5", "Birthday karaoke take", "4:06", 53),
        file("a6", "Acoustic set from the rooftop, second evening, full audio with the crowd", "11:27", 75),
        file("a7", "Drum loop ideas", "3:18", 98)
    ];

    const jobs = new Map();

    async function apiRequest(path, options = {}) {
        const response = await fetch(path, {
            ...options,
            headers: {
                "Content-Type": "application/json",
                "Authorization": `tma ${tg.initData}`,
                ...options.headers
            }
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(data.error || `Request failed (${response.status})`);
        }

        return data;
    }

    async function startJob(url) {
        if (SAMPLE) {
            const id = `job-${Date.now()}`;
            jobs.set(id, { url, started: Date.now(), saved: false });
            return { id };
        }

        return apiRequest("/api/convert", {
            method: "POST",
            body: JSON.stringify({ url })
        });
    }

    async function getJob(id) {
        if (!SAMPLE) {
            return apiRequest(`/api/jobs/${encodeURIComponent(id)}`);
        }

        const job = jobs.get(id);
        if (!job) throw new Error("Job not found.");

        const t = state === "progress" ? 4.2
            : state === "converting" ? 7
            : (Date.now() - job.started) / 1000;

        const base = {
            id,
            title: "Sample track",
            length: "9:31",
            error: null
        };

        if (state === "error" && t > 3) {
            return {
                ...base,
                status: "failed",
                percent: 40,
                error: "This video is private or was removed. Try another link."
            };
        }

        if (t < 1) {
            return {
                ...base,
                title: "Reading the link",
                length: null,
                status: "received",
                percent: 0
            };
        }

        if (t < 6) {
            return {
                ...base,
                status: "downloading",
                percent: Math.round((t - 1) / 5 * 80)
            };
        }

        if (t < 8.5) {
            return {
                ...base,
                status: "converting",
                percent: Math.round(80 + (t - 6) / 2.5 * 19)
            };
        }

        if (!job.saved) {
            job.saved = true;
            files.unshift({
                ...file(id, base.title, base.length, 0),
                url: job.url
            });
        }

        return { ...base, status: "sent", percent: 100 };
    }

    async function getHistory() {
        if (!SAMPLE) {
            const data = await apiRequest("/api/history");
            return data.files || [];
        }

        if (state === "offline") throw new Error("offline");
        return [...files];
    }

    return {
        SAMPLE,
        autoStart: ["progress", "converting", "error"].includes(state),
        startJob,
        getJob,
        getHistory
    };
})();
