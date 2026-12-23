// =====================================================================
// DATA LAYER. The only file that talks to the backend.
//
// Everything below returns SAMPLE DATA until the bot has an API.
// To connect the real one, keep these three functions and their return
// shapes, replace the bodies with fetch() calls, and set SAMPLE = false.
//
//   startJob(url)  ->  { id }                          POST /convert
//   getJob(id)     ->  Job                             GET  /jobs/:id
//   getHistory()   ->  File[]                          GET  /history
//
//   Job  = { id, title, length, status, percent, error }
//          status: "received" | "downloading" | "converting" | "sent" | "failed"
//          length: "9:31" or null, percent: 0-100, error: text or null
//   File = { id, title, length, date, status, error, url }
//          date: ISO string, status: "sent" | "failed"
//
// See any state while designing: add ?state=empty, ?state=error,
// ?state=offline, ?state=progress or ?state=converting to the address
// in a normal browser.
// =====================================================================

const RushAPI = (() => {
    const SAMPLE = true;
    const state = new URLSearchParams(location.search).get("state");

    const ago = hours => new Date(Date.now() - hours * 3600e3).toISOString();
    const file = (id, title, length, hours, error = null) => ({
        id, title, length, error,
        date: ago(hours),
        status: error ? "failed" : "sent",
        url: `https://youtu.be/sample-${id}`
    });

    const files = state === "empty" ? [] : [
        file("a1", "Rainy night practice mix", "12:40", 2),
        file("a2", "Bass lesson, part 2", "8:15", 5),
        file("a3", "Full concert recording", "1:32:08", 26, "Longer than 15 minutes"),
        file("a4", "ភ្លេងសម្រាប់ធ្វើដំណើរ", "14:52", 30),
        file("a5", "Birthday karaoke take", "4:06", 53),
        file("a6", "Acoustic set from the rooftop, second evening, full audio with the crowd", "11:27", 75),
        file("a7", "Drum loop ideas", "3:18", 98)
    ];

    const jobs = new Map();

    async function startJob(url) {
        const id = `job-${Date.now()}`;
        jobs.set(id, { url, started: Date.now(), saved: false });
        return { id };
    }

    async function getJob(id) {
        const job = jobs.get(id);
        const t = state === "progress" ? 4.2 : state === "converting" ? 7 : (Date.now() - job.started) / 1000;
        const base = { id, title: "Sample track", length: "9:31", error: null };

        if (state === "error" && t > 3) {
            return { ...base, status: "failed", percent: 40, error: "This video is private or was removed. Try another link." };
        }
        if (t < 1) return { ...base, title: "Reading the link", length: null, status: "received", percent: 0 };
        if (t < 6) return { ...base, status: "downloading", percent: Math.round((t - 1) / 5 * 80) };
        if (t < 8.5) return { ...base, status: "converting", percent: Math.round(80 + (t - 6) / 2.5 * 19) };

        if (!job.saved) {
            job.saved = true;
            files.unshift({ ...file(id, base.title, base.length, 0), url: job.url });
        }
        return { ...base, status: "sent", percent: 100 };
    }

    async function getHistory() {
        if (state === "offline") throw new Error("offline");
        return [...files];
    }

    return { SAMPLE, autoStart: ["progress", "converting", "error"].includes(state), startJob, getJob, getHistory };
})();
