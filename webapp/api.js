
const RushAPI = (() => {
    const tg = window.Telegram?.WebApp;

    if (tg) {
        tg.ready();
        tg.expand();
    }

    const inTelegram = Boolean(tg?.initData);
    const SAMPLE = false;

    async function apiRequest(path, options = {}) {
        const headers = {
            "Content-Type": "application/json",
            ...options.headers
        };

        if (inTelegram) {
            headers.Authorization = `tma ${tg.initData}`;
        }

        const response = await fetch(path, {
            ...options,
            headers,
            credentials: "same-origin"
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(
                data.error || `Request failed (${response.status})`
            );
        }

        return data;
    }

    async function getSession() {
        return apiRequest("/api/session");
    }

    async function register(email, password) {
        return apiRequest("/api/auth/register", {
            method: "POST",
            body: JSON.stringify({ email, password })
        });
    }

    async function login(email, password) {
        return apiRequest("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ email, password })
        });
    }

    async function logout() {
        return apiRequest("/api/auth/logout", {
            method: "POST"
        });
    }

    async function startJob(url) {
        return apiRequest("/api/convert", {
            method: "POST",
            body: JSON.stringify({ url })
        });
    }

    async function getJob(id) {
        return apiRequest(
            `/api/jobs/${encodeURIComponent(id)}`
        );
    }

    async function getHistory() {
        const data = await apiRequest("/api/history");
        return data.files || [];
    }

    return {
        SAMPLE,
        autoStart: false,
        inTelegram,
        getSession,
        register,
        login,
        logout,
        startJob,
        getJob,
        getHistory
    };
})();
