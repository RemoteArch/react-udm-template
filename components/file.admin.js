// ============================================================================
// file.admin.js — Interface d'administration pour file.secure.php
// <web-app url=".../components/file.admin.js" apiurl="file.secure.php">
// Module ES natif (aucun build) — export par défaut, prop { apiurl }.
// Déployable tel quel dans react-udm-template/components/.
// ============================================================================

const { useState, useEffect, useCallback } = React;
const h = React.createElement;

// --------------------------- helpers UI ---------------------------
const cls = (...a) => a.filter(Boolean).join(" ");

const I = {
    shield: "M12 2l8 3v6c0 5-3.5 9.5-8 11-4.5-1.5-8-6-8-11V5l8-3z",
    key: "M12.65 10A6 6 0 107 12.65L2 17.6V22h4.4v-4.4h4.4v-4.4l1.85-1.85zM15.5 6a1.5 1.5 0 110 3 1.5 1.5 0 010-3z",
    user: "M12 12a4 4 0 100-8 4 4 0 000 8zm0 2c-4.4 0-8 2.2-8 5v1h16v-1c0-2.8-3.6-5-8-5z",
    lock: "M17 8h-1V6a4 4 0 10-8 0v2H7a2 2 0 00-2 2v9a2 2 0 002 2h10a2 2 0 002-2v-9a2 2 0 00-2-2zm-7-2a2 2 0 114 0v2h-4V6z",
    copy: "M16 1H4a2 2 0 00-2 2v14h2V3h12V1zm3 4H8a2 2 0 00-2 2v14a2 2 0 002 2h11a2 2 0 002-2V7a2 2 0 00-2-2zm0 16H8V7h11v14z",
    trash: "M6 7h12l-1 14a2 2 0 01-2 2H9a2 2 0 01-2-2L6 7zm3-4h6l1 2h4v2H4V5h4l1-2z",
    plus: "M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5z",
    refresh: "M17.65 6.35A8 8 0 1018 13h-2.09A6 6 0 1112 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z",
    check: "M9 16.2l-3.5-3.5L4 14.2 9 19.2 20 8.2l-1.5-1.4z",
    warn: "M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z",
};
const Icon = ({ d, size = 16, className = "" }) =>
    h("svg", { viewBox: "0 0 24 24", width: size, height: size, fill: "currentColor", className }, h("path", { d }));

// --------------------------- composant principal ---------------------------
const FileAdmin = ({ apiurl = "" }) => {
    const [state, setState] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [toast, setToast] = useState(null);          // {msg, kind}
    const [apiKey, setApiKey] = useState(sessionStorage.getItem("fs_api_key") || "");
    const [tab, setTab] = useState("users");
    const [generatedKey, setGeneratedKey] = useState(null);
    const [confirm, setConfirm] = useState(null);      // {label, action}
    const [newUser, setNewUser] = useState({ login: "", pass: "", scope: "" });
    const [newKey, setNewKey] = useState({ name: "", scope: "" });
    const [newJwt, setNewJwt] = useState({ secret: "", scope: "" });

    const headers = () => {
        const hd = { "Content-Type": "application/json" };
        if (apiKey) hd["X-Api-Key"] = apiKey;
        return hd;
    };

    const notify = (msg, kind = "ok") => {
        setToast({ msg, kind });
        setTimeout(() => setToast(null), 3500);
    };

    const call = async (action, payload) => {
        const res = await fetch(apiurl + "/admin", {
            method: "POST", headers: headers(),
            body: JSON.stringify({ action, ...(payload || {}) }),
        });
        const json = await res.json().catch(() => ({ success: false, message: "Réponse invalide" }));
        if (!res.ok || json.success === false) throw new Error(json.message || ("HTTP " + res.status));
        return json;
    };

    const refresh = useCallback(async () => {
        setError("");
        try {
            const res = await fetch(apiurl + "/admin?json=1", { headers: headers() });
            const json = await res.json();
            if (!res.ok || json.success === false) throw new Error(json.message || ("HTTP " + res.status));
            setState(json);
        } catch (e) { setError(e.message); }
        finally { setLoading(false); }
    }, [apiurl, apiKey]);

    useEffect(() => { refresh(); }, [refresh]);

    const run = async (action, payload, okMsg, after) => {
        setBusy(true); setError("");
        try {
            const r = await call(action, payload);
            if (r.key) setGeneratedKey(r);
            if (okMsg) notify(okMsg);
            await refresh();
            if (after) after();
        } catch (e) { setError(e.message); notify(e.message, "err"); }
        finally { setBusy(false); setConfirm(null); }
    };

    const scopes = (txt) => txt ? txt.split(",").map(s => s.trim()).filter(Boolean) : [""];
    const scopeTags = (sc) => (!sc || !sc.length || sc[0] === "")
        ? h("span", { className: "inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200" }, "Accès total")
        : sc.map((s, i) => h("span", { key: i, className: "inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 mr-1" }, s));

    const copy = (t) => navigator.clipboard && navigator.clipboard.writeText(t);
    const genPass = () => { const a = new Uint8Array(12); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 18); };

    // --------------------------- styles ---------------------------
    const card = "bg-white rounded-xl shadow-sm border border-gray-200 p-5 mb-5";
    const input = "border border-gray-300 rounded-lg px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent";
    const btn = "inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 transition";
    const btnGhost = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition";
    const btnDanger = "inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 transition";
    const tabBtn = (t) => cls("px-4 py-2 text-sm font-medium rounded-lg transition",
        tab === t ? "bg-blue-600 text-white shadow" : "text-gray-500 hover:text-gray-800 hover:bg-gray-100");
    const statCard = (label, value, icon, color) => h("div", { className: "bg-white rounded-xl border border-gray-200 p-4 flex items-center gap-3" },
        h("div", { className: cls("w-10 h-10 rounded-lg flex items-center justify-center", color) }, h(Icon, { d: icon, size: 20 })),
        h("div", null,
            h("div", { className: "text-2xl font-bold text-gray-800" }, value),
            h("div", { className: "text-xs text-gray-500" }, label)));

    // --------------------------- rendu ---------------------------
    const tabs = [
        ["users", `Utilisateurs (${state?.users?.length ?? 0})`],
        ["keys", `Clés API (${state?.api_keys?.length ?? 0})`],
        ["jwt", "JWT"],
    ];

    return h("div", { className: "min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 p-6" },
        h("div", { className: "max-w-5xl mx-auto" },

            // header
            h("div", { className: "flex items-center justify-between mb-6" },
                h("div", { className: "flex items-center gap-3" },
                    h("div", { className: "w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow" },
                        h(Icon, { d: I.shield, size: 22 })),
                    h("div", null,
                        h("h1", { className: "text-xl font-bold text-gray-900" }, "Administration"),
                        h("p", { className: "text-xs text-gray-500" }, "file.secure.php — comptes, clés API, JWT"))),
                h("div", { className: "flex items-center gap-2" },
                    state && h("span", { className: cls("text-xs px-2.5 py-1 rounded-full border font-medium",
                        state.db ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200") },
                        state.db ? "SQLite chiffrée" : "mode constantes"),
                    h("button", { className: btnGhost, onClick: refresh },
                        h(Icon, { d: I.refresh, size: 14 }), "Rafraîchir"))),

            // auth header field
            h("div", { className: card },
                h("label", { className: "block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5" },
                    "Clé API (optionnel — sinon Basic du navigateur)"),
                h("input", { className: input, type: "password", placeholder: "X-Api-Key…", value: apiKey,
                    onChange: e => { setApiKey(e.target.value); sessionStorage.setItem("fs_api_key", e.target.value); } })),

            error && h("div", { className: "flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl p-3 mb-4" },
                h(Icon, { d: I.warn, size: 16 }), error),

            // stats
            state && h("div", { className: "grid grid-cols-2 md:grid-cols-4 gap-3 mb-6" },
                statCard("Utilisateurs", state.users.length, I.user, "bg-blue-50 text-blue-600"),
                statCard("Clés API", state.api_keys.length, I.key, "bg-violet-50 text-violet-600"),
                statCard("JWT", state.jwt.configured ? "Actif" : "Off", I.lock, state.jwt.configured ? "bg-emerald-50 text-emerald-600" : "bg-gray-100 text-gray-400"),
                statCard("Scopes", state.users.filter(u => u.scope[0] !== "").length + state.api_keys.filter(k => k.scope[0] !== "").length, I.shield, "bg-amber-50 text-amber-600")),

            // tabs
            h("div", { className: "flex gap-1 bg-white border border-gray-200 rounded-xl p-1 mb-5 w-fit shadow-sm" },
                tabs.map(([t, label]) => h("button", { key: t, className: tabBtn(t), onClick: () => setTab(t) }, label))),

            loading && h("div", { className: "text-center text-gray-400 py-12" }, "Chargement…"),

            // ================= TAB : USERS =================
            state && tab === "users" && h("div", { className: card },
                h("h2", { className: "font-semibold text-gray-800 mb-4 flex items-center gap-2" }, h(Icon, { d: I.user, size: 18 }), "Comptes HTTP Basic"),
                h("div", { className: "overflow-x-auto mb-5" },
                    h("table", { className: "w-full text-sm" },
                        h("thead", null, h("tr", { className: "text-left text-xs uppercase tracking-wide text-gray-400 border-b" },
                            h("th", { className: "py-2 pr-4" }, "Login"), h("th", { className: "pr-4" }, "Périmètre"), h("th", null, ""))),
                        h("tbody", null,
                            state.users.map(u => h("tr", { key: u.login, className: "border-b last:border-0 hover:bg-gray-50" },
                                h("td", { className: "py-2.5 pr-4 font-mono font-medium text-gray-800" }, u.login),
                                h("td", { className: "pr-4" }, scopeTags(u.scope)),
                                h("td", { className: "text-right" },
                                    h("button", { className: btnDanger, onClick: () => setConfirm({ label: `Supprimer ${u.login} ?`, run: () => run("users-del", { login: u.login }, "Utilisateur supprimé") }) },
                                        h(Icon, { d: I.trash, size: 13 }))))),
                            !state.users.length && h("tr", null, h("td", { colSpan: 3, className: "py-6 text-center text-gray-400" }, "Aucun utilisateur"))))),
                h("div", { className: "border-t pt-4" },
                    h("h3", { className: "text-sm font-semibold text-gray-700 mb-3" }, "Nouvel utilisateur"),
                    h("div", { className: "grid grid-cols-1 md:grid-cols-4 gap-2" },
                        h("input", { className: input, placeholder: "login", value: newUser.login, onChange: e => setNewUser({ ...newUser, login: e.target.value }) }),
                        h("div", { className: "flex gap-1" },
                            h("input", { className: input, type: "password", placeholder: "mot de passe (min 8)", value: newUser.pass, onChange: e => setNewUser({ ...newUser, pass: e.target.value }) }),
                            h("button", { className: btnGhost + " shrink-0", title: "Générer", onClick: () => setNewUser({ ...newUser, pass: genPass() }) }, "⚡")),
                        h("input", { className: input, placeholder: "scope: projetA,projetB (vide = tout)", value: newUser.scope, onChange: e => setNewUser({ ...newUser, scope: e.target.value }) }),
                        h("button", { className: btn, disabled: busy, onClick: () => run("users-add", { login: newUser.login, pass: newUser.pass, scope: scopes(newUser.scope) }, "Utilisateur ajouté", () => setNewUser({ login: "", pass: "", scope: "" })) },
                            h(Icon, { d: I.plus, size: 14 }), "Ajouter")))),

            // ================= TAB : KEYS =================
            state && tab === "keys" && h("div", { className: card },
                h("h2", { className: "font-semibold text-gray-800 mb-4 flex items-center gap-2" }, h(Icon, { d: I.key, size: 18 }), "Clés API — pipelines CI/CD"),
                h("div", { className: "overflow-x-auto mb-5" },
                    h("table", { className: "w-full text-sm" },
                        h("thead", null, h("tr", { className: "text-left text-xs uppercase tracking-wide text-gray-400 border-b" },
                            h("th", { className: "py-2 pr-4" }, "Nom"), h("th", { className: "pr-4" }, "Empreinte"), h("th", { className: "pr-4" }, "Périmètre"), h("th", null, ""))),
                        h("tbody", null,
                            state.api_keys.map(k => h("tr", { key: k.fingerprint, className: "border-b last:border-0 hover:bg-gray-50" },
                                h("td", { className: "py-2.5 pr-4 font-medium text-gray-800" }, k.name),
                                h("td", { className: "pr-4 font-mono text-xs text-gray-400" }, k.fingerprint + "…"),
                                h("td", { className: "pr-4" }, scopeTags(k.scope)),
                                h("td", { className: "text-right" },
                                    h("button", { className: btnDanger, onClick: () => setConfirm({ label: `Révoquer la clé "${k.name}" ?`, run: () => run("keys-del", { fingerprint: k.fingerprint }, "Clé révoquée") }) },
                                        h(Icon, { d: I.trash, size: 13 }))))),
                            !state.api_keys.length && h("tr", null, h("td", { colSpan: 4, className: "py-6 text-center text-gray-400" }, "Aucune clé"))))),
                h("div", { className: "border-t pt-4" },
                    h("h3", { className: "text-sm font-semibold text-gray-700 mb-3" }, "Générer une clé"),
                    h("div", { className: "grid grid-cols-1 md:grid-cols-3 gap-2" },
                        h("input", { className: input, placeholder: "nom (ex: ci-github)", value: newKey.name, onChange: e => setNewKey({ ...newKey, name: e.target.value }) }),
                        h("input", { className: input, placeholder: "scope (vide = tout)", value: newKey.scope, onChange: e => setNewKey({ ...newKey, scope: e.target.value }) }),
                        h("button", { className: btn, disabled: busy, onClick: () => run("keys-add", { name: newKey.name, scope: scopes(newKey.scope) }, "", () => setNewKey({ name: "", scope: "" })) },
                            h(Icon, { d: I.key, size: 14 }), "Générer")))),

            // ================= TAB : JWT =================
            state && tab === "jwt" && h("div", { className: card },
                h("h2", { className: "font-semibold text-gray-800 mb-4 flex items-center gap-2" }, h(Icon, { d: I.lock, size: 18 }), "JWT (HS256)"),
                h("div", { className: cls("flex items-center gap-3 rounded-lg border p-3 mb-4",
                    state.jwt.configured ? "bg-emerald-50 border-emerald-200" : "bg-gray-50 border-gray-200") },
                    h("span", { className: cls("w-2.5 h-2.5 rounded-full", state.jwt.configured ? "bg-emerald-500" : "bg-gray-300") }),
                    h("span", { className: "text-sm text-gray-700" },
                        state.jwt.configured ? "Authentification JWT active — " : "JWT non configuré",
                        state.jwt.configured && scopeTags(state.jwt.scope))),
                h("div", { className: "grid grid-cols-1 md:grid-cols-3 gap-2" },
                    h("input", { className: input, type: "password", placeholder: "secret HMAC (min 16)", value: newJwt.secret, onChange: e => setNewJwt({ ...newJwt, secret: e.target.value }) }),
                    h("input", { className: input, placeholder: "scope par défaut (vide = tout)", value: newJwt.scope, onChange: e => setNewJwt({ ...newJwt, scope: e.target.value }) }),
                    h("div", { className: "flex gap-2" },
                        h("button", { className: btn, disabled: busy, onClick: () => run("jwt-set", { secret: newJwt.secret, scope: scopes(newJwt.scope) }, "JWT configuré", () => setNewJwt({ secret: "", scope: "" })) },
                            h(Icon, { d: I.check, size: 14 }), "Enregistrer"),
                        state.jwt.configured && h("button", { className: btnDanger, onClick: () => setConfirm({ label: "Désactiver le JWT ?", run: () => run("jwt-del", {}, "JWT désactivé") }) }, "Désactiver")))),

            // footer
            h("div", { className: "text-xs text-gray-400 mt-8 text-center" },
                "Identifiants chiffrés AES-256-GCM dans file.secure.sqlite — la DB n'est jamais lisible via le gestionnaire.")
        ),

        // ---- toast ----
        toast && h("div", { className: cls("fixed bottom-5 right-5 flex items-center gap-2 text-sm text-white px-4 py-3 rounded-xl shadow-lg z-50",
            toast.kind === "err" ? "bg-red-600" : "bg-gray-900") },
            h(Icon, { d: toast.kind === "err" ? I.warn : I.check, size: 16 }), toast.msg),

        // ---- modal clé générée ----
        generatedKey && h("div", { className: "fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4", onClick: () => setGeneratedKey(null) },
            h("div", { className: "bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6", onClick: e => e.stopPropagation() },
                h("div", { className: "flex items-center gap-3 mb-3" },
                    h("div", { className: "w-10 h-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center" }, h(Icon, { d: I.key, size: 20 })),
                    h("div", null,
                        h("h3", { className: "font-bold text-gray-900" }, `Clé « ${generatedKey.name} » générée`),
                        h("p", { className: "text-xs text-amber-700 font-medium" }, "Affichée UNE SEULE FOIS — copiez-la maintenant"))),
                h("div", { className: "flex items-center gap-2 bg-gray-50 border rounded-lg p-3 mb-4" },
                    h("code", { className: "text-sm break-all flex-1 font-mono" }, generatedKey.key),
                    h("button", { className: btn, onClick: () => { copy(generatedKey.key); notify("Copiée"); } }, h(Icon, { d: I.copy, size: 14 }), "Copier")),
                h("button", { className: btnGhost + " w-full justify-center", onClick: () => setGeneratedKey(null) }, "J'ai noté la clé"))),

        // ---- modal confirmation ----
        confirm && h("div", { className: "fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4", onClick: () => setConfirm(null) },
            h("div", { className: "bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6", onClick: e => e.stopPropagation() },
                h("h3", { className: "font-semibold text-gray-900 mb-4" }, confirm.label),
                h("div", { className: "flex justify-end gap-2" },
                    h("button", { className: btnGhost, onClick: () => setConfirm(null) }, "Annuler"),
                    h("button", { className: btn + " !bg-red-600 hover:!bg-red-700", disabled: busy, onClick: confirm.run }, "Confirmer"))))
    );
};

export default FileAdmin;
