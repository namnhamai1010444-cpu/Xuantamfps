const I18N = {
  vi: {
    nav_title: "ĐIỀU HƯỚNG",
    tabs: [
      { id: "overview", icon: "📈", label: "Tổng quan" },
      { id: "screen", icon: "🖥️", label: "Màn hình trực tiếp" },
      { id: "devices", icon: "📱", label: "Thiết bị & Tab" },
      { id: "console", icon: "💻", label: "Console & Probe" },
      { id: "cookies", icon: "🍪", label: "Kho Cookie" },
      { id: "config", icon: "🔧", label: "Autoexec & Cấu hình" },
      { id: "scripts", icon: "📜", label: "Script" },
      { id: "track", icon: "📡", label: "Theo dõi (Track)" },
      { id: "admin", icon: "⚙️", label: "Quản trị (Admin)" }
    ]
  },
  en: {
    nav_title: "NAVIGATION",
    tabs: [
      { id: "overview", icon: "📈", label: "Overview" },
      { id: "screen", icon: "🖥️", label: "Live Screen" },
      { id: "devices", icon: "📱", label: "Devices & Tabs" },
      { id: "console", icon: "💻", label: "Console & Probe" },
      { id: "cookies", icon: "🍪", label: "Cookie Vault" },
      { id: "config", icon: "🔧", label: "Autoexec & Config" },
      { id: "scripts", icon: "📜", label: "Scripts" },
      { id: "track", icon: "📡", label: "Track (PS99)" },
      { id: "admin", icon: "⚙️", label: "Admin" }
    ]
  }
};

const PS99_CATS = [
  { id: "Pets", icon: "🐶", label: "Pets" },
  { id: "Items", icon: "📦", label: "Items" },
  { id: "Potions", icon: "🧪", label: "Potions" },
  { id: "Enchants", icon: "📘", label: "Enchants" },
  { id: "Ultimates", icon: "⚡", label: "Ultimates" },
  { id: "Boards", icon: "🛹", label: "Boards" },
  { id: "Eggs", icon: "🥚", label: "Eggs" }
];

const state = {
  token: localStorage.getItem("xt_token") || "",
  lang: localStorage.getItem("xt_lang") || "vi",
  theme: localStorage.getItem("xt_theme") || "dark",
  tab: localStorage.getItem("xt_tab") || "track",
  meta: {},
  devices: [],
  track: null,
  cookies: [],
  scripts: [],
  filterDevice: "all",
  filterAccount: "all",
  gainWindow: "1h",
  ps99Cat: "Pets",
  search: "",
  fGolden: false,
  fRainbow: false,
  fShiny: false,
  selectedDevice: "",
  screenImg: "",
  screenTimer: null,
  ws: null
};

function fmtNum(n) {
  n = Number(n || 0);
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs >= 1e12) return sign + (abs / 1e12).toFixed(2).replace(/\.00$/, "") + "T";
  if (abs >= 1e9) return sign + (abs / 1e9).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1") + "B";
  if (abs >= 1e6) return sign + (abs / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (abs >= 1e3) return sign + (abs / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return sign + Math.round(abs).toString();
}

function fmtGain(n, win) {
  n = Number(n || 0);
  const p = n >= 0 ? "+" : "";
  return `${p}${fmtNum(n)} in ${win === "24h" ? "24 h" : "1 h"}`;
}

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function api(url, opts = {}) {
  const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
  if (state.token) headers.Authorization = "Bearer " + state.token;
  const r = await fetch(url, { ...opts, headers });
  if (r.status === 401) { logout(); throw new Error("Unauthorized"); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ("HTTP " + r.status));
  return data;
}

function setTheme(t) {
  state.theme = t;
  localStorage.setItem("xt_theme", t);
  const dark = t === "dark" || (t === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  for (const k of ["dark", "light", "auto"]) {
    const el = document.getElementById("btnTheme" + k[0].toUpperCase() + k.slice(1));
    if (!el) continue;
    el.className = "py-1.5 rounded-lg border font-medium " + (k === t
      ? "bg-amber-400/15 border-amber-400 text-amber-500 dark:text-amber-300"
      : "border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400");
  }
}

function setLang(l) {
  state.lang = l;
  localStorage.setItem("xt_lang", l);
  document.getElementById("btnLangVi").className = "py-1.5 rounded-lg border font-medium " + (l === "vi" ? "bg-amber-400/15 border-amber-400 text-amber-400" : "border-slate-300 dark:border-slate-700 text-slate-400");
  document.getElementById("btnLangEn").className = "py-1.5 rounded-lg border font-medium " + (l === "en" ? "bg-amber-400/15 border-amber-400 text-amber-400" : "border-slate-300 dark:border-slate-700 text-slate-400");
  document.getElementById("topVi").className = "px-2 py-1 font-bold " + (l === "vi" ? "bg-amber-400/20 text-amber-400" : "text-slate-400");
  document.getElementById("topEn").className = "px-2 py-1 font-bold " + (l === "en" ? "bg-amber-400/20 text-amber-400" : "text-slate-400");
  renderSidebar();
  renderCurrentTab();
}

function logout() {
  state.token = "";
  localStorage.removeItem("xt_token");
  if (state.ws) try { state.ws.close(); } catch {}
  document.getElementById("appShell").classList.add("hidden");
  document.getElementById("loginView").classList.remove("hidden");
}

function connectWS() {
  if (!state.token) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${location.host}/ws?role=ui&token=${encodeURIComponent(state.token)}`);
  state.ws = ws;
  ws.onopen = () => {
    document.getElementById("wsDot").className = "w-2 h-2 rounded-full bg-emerald-400";
    document.getElementById("wsLabel").className = "text-emerald-400";
    document.getElementById("wsLabel").textContent = "WS ĐÃ KẾT NỐI";
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === "screen_frame" && msg.data.deviceId === state.selectedDevice) {
        state.screenImg = msg.data.image;
        const img = document.getElementById("liveScreenImg");
        if (img) img.src = msg.data.image;
      } else if (msg.type === "state_changed" || msg.type === "device_status" || msg.type === "track_update") {
        fetchState(false);
      } else if (msg.type === "log_line" && state.tab === "console") {
        fetchState(false);
      }
    } catch {}
  };
  ws.onclose = () => {
    document.getElementById("wsDot").className = "w-2 h-2 rounded-full bg-rose-500";
    document.getElementById("wsLabel").className = "text-rose-400";
    document.getElementById("wsLabel").textContent = "WS MẤT KẾT NỐI";
    if (state.token) setTimeout(connectWS, 3000);
  };
}

let fetchBusy = false;
async function fetchState(showSpinner = false) {
  if (!state.token || fetchBusy) return;
  fetchBusy = true;
  try {
    const q = new URLSearchParams({
      deviceId: state.filterDevice,
      accountId: state.filterAccount,
      window: state.gainWindow
    });
    const data = await api("/api/state?" + q.toString());
    state.devices = data.devices || [];
    state.track = data.track;
    state.cookies = data.cookies || [];
    state.scripts = data.scripts || [];
    if (!state.selectedDevice && state.devices.length > 0) {
      state.selectedDevice = state.devices[0].id;
    }
    const online = state.devices.filter(d => d.online).length;
    const total = state.devices.length;
    document.getElementById("onlineText").textContent = `${online} / ${total} Máy đang Online`;
    document.getElementById("onlineRatio").textContent = `${online}/${total}`;

    const scopeEl = document.getElementById("scopeSelect");
    const curScope = state.filterDevice;
    scopeEl.innerHTML = `<option value="all">Phạm vi: Tất cả máy (${total})</option>` +
      state.devices.map(d => `<option value="${esc(d.id)}" ${d.id === curScope ? "selected" : ""}>${esc(d.name || d.id)} (${d.online ? "Online" : "Off"})</option>`).join("");

    renderCurrentTab();
  } catch (e) {
    console.error(e);
  } finally {
    fetchBusy = false;
  }
}

function renderSidebar() {
  const dict = I18N[state.lang] || I18N.vi;
  document.querySelector('[data-i18n="nav_title"]').textContent = dict.nav_title;
  const nav = document.getElementById("navList");
  nav.innerHTML = dict.tabs.map(t => {
    const active = t.id === state.tab;
    return `<button onclick="switchTab('${t.id}')" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium transition ${
      active
        ? "bg-amber-400/10 text-amber-500 dark:text-amber-300 border border-amber-400/40 shadow-sm"
        : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-navy-800 border border-transparent"
    }"><span>${t.icon}</span><span class="truncate">${t.label}</span></button>`;
  }).join("");
  const cur = dict.tabs.find(t => t.id === state.tab) || dict.tabs[7];
  document.getElementById("pageIcon").textContent = cur.icon;
  document.getElementById("pageTitle").textContent = cur.label;
}

function switchTab(id) {
  state.tab = id;
  localStorage.setItem("xt_tab", id);
  if (state.screenTimer && id !== "screen") { clearInterval(state.screenTimer); state.screenTimer = null; }
  closeSidebarMobile();
  renderSidebar();
  renderCurrentTab();
}

function renderCurrentTab() {
  const el = document.getElementById("mainContent");
  if (!el) return;
  if (state.tab === "track") return renderTrack(el);
  if (state.tab === "overview") return renderOverview(el);
  if (state.tab === "screen") return renderScreen(el);
  if (state.tab === "devices") return renderDevices(el);
  if (state.tab === "console") return renderConsole(el);
  if (state.tab === "cookies") return renderCookies(el);
  if (state.tab === "config") return renderConfig(el);
  if (state.tab === "scripts") return renderScripts(el);
  if (state.tab === "admin") return renderAdmin(el);
}

function onTrackSearch(val) {
  state.search = val;
  renderCurrentTab();
  const inp = document.getElementById("ps99Search");
  if (inp) { inp.focus(); inp.setSelectionRange(val.length, val.length); }
}

function renderTrack(el) {
  const tr = state.track || { summary: {}, counts: {}, categories: {}, accountsList: [] };
  const s = tr.summary || {};
  const g = s.gains || {};
  const accs = tr.accountsList || [];
  const rawItems = (tr.categories?.[state.ps99Cat] || []);

  const q = state.search.trim().toLowerCase();
  const filtered = rawItems.filter(it => {
    if (q && !it.name.toLowerCase().includes(q)) return false;
    if (state.fGolden && it.pt !== 1) return false;
    if (state.fRainbow && it.pt !== 2) return false;
    if (state.fShiny && !it.sh) return false;
    return true;
  });
  const totalHeld = filtered.reduce((acc, x) => acc + Number(x.count || 0), 0);

  const renderPetCard = (it) => {
    const slotCls = it.pt === 2 ? "pet-slot-rainbow" : (it.pt === 1 ? "pet-slot-gold" : "pet-slot-normal");
    const shinyCls = it.sh ? "pet-slot-shiny" : "";
    const iconHtml = it.iconId
      ? `<img src="/api/rbx-icon/${it.iconId}" alt="" loading="lazy" class="w-full h-full object-contain p-1" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" /><div class="hidden w-full h-full items-center justify-center text-2xl">🐾</div>`
      : `<div class="w-full h-full flex items-center justify-center text-2xl">🐾</div>`;
    return `
      <button onclick="openItemDetail('${esc(state.ps99Cat)}','${esc(it.key)}')" class="group text-center w-[98px] sm:w-[106px] focus:outline-none">
        <div class="relative w-[86px] h-[86px] sm:w-[92px] sm:h-[92px] mx-auto rounded-2xl border-[3px] border-slate-900 overflow-hidden ${slotCls} ${shinyCls} group-hover:scale-105 transition">
          ${iconHtml}
          <span class="ps99-font ps99-stroke absolute -top-0.5 right-1 text-base font-bold">x${fmtNum(it.count)}</span>
          ${it.sh ? `<span class="absolute bottom-0.5 left-1 text-xs drop-shadow">✨</span>` : ""}
        </div>
        <div class="mt-1.5 text-[11px] font-bold text-slate-900 leading-tight line-clamp-2 min-h-[28px]">${esc(it.name)}</div>
        <div class="text-[10px] text-slate-500">${it.holders.length} account${it.holders.length > 1 ? "s" : ""}</div>
        <div class="text-[11px] font-extrabold text-sky-600 flex items-center justify-center gap-0.5">💎 ${fmtNum(it.rap)}</div>
      </button>
    `;
  };

  let gridHtml = "";
  if (filtered.length === 0) {
    gridHtml = `<div class="py-12 text-center text-slate-500">
      <p class="font-semibold">Chưa có dữ liệu kho đồ PS99</p>
      <p class="text-xs mt-1">Kết nối máy Redfinger hoặc bấm <button onclick="toggleDemo()" class="text-sky-600 underline font-bold">Bật dữ liệu Demo</button> để xem thử giao diện.</p>
    </div>`;
  } else if (state.ps99Cat === "Pets") {
    const groups = [
      { key: "gargantuan", title: "Gargantuan Pets" },
      { key: "titanic", title: "Titanic Pets" },
      { key: "huge", title: "Huge Pets" },
      { key: "exclusive", title: "Exclusive Pets" },
      { key: "normal", title: "Other Pets" }
    ];
    for (const grp of groups) {
      const list = filtered.filter(x => x.tier === grp.key);
      if (list.length === 0) continue;
      const sumCnt = list.reduce((a, b) => a + b.count, 0);
      gridHtml += `
        <div class="mb-6">
          <h4 class="text-center font-extrabold text-slate-800 text-sm mb-3">${grp.title} <span class="text-sky-500">${fmtNum(sumCnt)}</span></h4>
          <div class="flex flex-wrap justify-start gap-3">${list.map(renderPetCard).join("")}</div>
        </div>`;
    }
  } else {
    gridHtml = `<div class="flex flex-wrap justify-start gap-3">${filtered.map(renderPetCard).join("")}</div>`;
  }

  const kpiCards = [
    { label: "Accounts", val: s.totalAccounts || 0, sub: `${s.runningAccounts || 0} running now` },
    { label: "Diamonds", val: fmtNum(s.diamonds || 0), sub: fmtGain(g.diamonds, state.gainWindow), subCls: "text-emerald-600" },
    { label: "Inventory value", val: "≈ " + fmtNum(s.inventoryValue || 0), sub: `${fmtNum(s.pricedPets || 0)} priced pets` },
    { label: "Huge", val: fmtNum(s.huge || 0), sub: fmtGain(g.huge, state.gainWindow), subCls: "text-emerald-600" },
    { label: "Titanic", val: fmtNum(s.titanic || 0), sub: fmtGain(g.titanic, state.gainWindow), subCls: "text-emerald-600" },
    { label: "Gargantuan", val: fmtNum(s.gargantuan || 0), sub: fmtGain(g.gargantuan, state.gainWindow), subCls: "text-emerald-600" },
    { label: "Average Rank", val: s.averageRank || 0, sub: fmtGain(g.rank, state.gainWindow), subCls: "text-emerald-600" }
  ];

  el.innerHTML = `
    <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-2.5 mb-4 flex flex-wrap items-center gap-2 text-xs">
      <span class="px-3 py-1.5 rounded-full bg-amber-400 text-navy-950 font-extrabold">🐾 Pet Simulator 99 (${s.runningAccounts || 0}/${s.totalAccounts || 0})</span>
      <span class="px-3 py-1.5 rounded-full bg-emerald-500/15 text-emerald-500 dark:text-emerald-400 border border-emerald-500/30 font-bold">• Live · ${s.runningAccounts || 0}/${s.totalAccounts || 0} accs</span>

      <select onchange="state.filterDevice=this.value;state.filterAccount='all';fetchState()" class="rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium">
        <option value="all" ${state.filterDevice === "all" ? "selected" : ""}>Tất cả máy</option>
        ${state.devices.map(d => `<option value="${esc(d.id)}" ${state.filterDevice === d.id ? "selected" : ""}>${esc(d.name || d.id)}</option>`).join("")}
      </select>

      <div class="flex items-center gap-1">
        <button onclick="stepAccount(-1)" class="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700">‹</button>
        <select onchange="state.filterAccount=this.value;fetchState()" class="rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium max-w-[180px]">
          <option value="all" ${state.filterAccount === "all" ? "selected" : ""}>Tất cả tài khoản (${accs.length})</option>
          ${accs.map(a => `<option value="${esc(a.userId)}" ${state.filterAccount === a.userId ? "selected" : ""}>${esc(a.username)} (R${a.rank || 0})</option>`).join("")}
        </select>
        <button onclick="stepAccount(1)" class="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700">›</button>
      </div>

      <div class="flex items-center gap-1.5 ml-auto">
        <button onclick="exportTrack('csv')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-navy-800 hover:bg-slate-200 dark:hover:bg-navy-700 border border-slate-300 dark:border-slate-700 font-semibold">⬇ CSV</button>
        <button onclick="exportTrack('json')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-navy-800 hover:bg-slate-200 dark:hover:bg-navy-700 border border-slate-300 dark:border-slate-700 font-semibold">⬇ JSON</button>
        <button onclick="showTrackScriptModal()" class="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-navy-800 hover:bg-slate-200 dark:hover:bg-navy-700 border border-slate-300 dark:border-slate-700 font-semibold">&lt;/&gt; Script</button>
        <button onclick="toggleDemo()" class="px-2.5 py-1.5 rounded-lg bg-sky-500/15 text-sky-500 border border-sky-500/30 font-bold" title="Bật/tắt dữ liệu mẫu">Demo</button>
      </div>
    </div>

    <div class="ps99-shell rounded-3xl p-3 sm:p-4 text-slate-900 shadow-2xl">
      <div class="flex flex-wrap xl:flex-nowrap items-stretch gap-2.5 mb-4">
        <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 flex-1">
          ${kpiCards.map(c => `
            <div class="bg-white rounded-2xl ps99-card px-3 py-2.5 flex flex-col justify-between">
              <div class="text-[11px] font-semibold text-slate-500">${c.label}</div>
              <div class="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">${c.val}</div>
              <div class="text-[11px] font-semibold ${c.subCls || "text-slate-500"}">${c.sub}</div>
            </div>
          `).join("")}
        </div>
        <div class="flex xl:flex-col items-center justify-center gap-1.5 px-2 shrink-0">
          <span class="text-xs font-extrabold text-slate-800">Gains</span>
          <div class="bg-white/80 rounded-xl p-1 flex gap-1 border border-slate-800/20">
            <button onclick="state.gainWindow='1h';fetchState()" class="px-2.5 py-1 rounded-lg text-xs font-extrabold ${state.gainWindow === "1h" ? "bg-white text-slate-900 shadow" : "text-slate-600"}">1 h</button>
            <button onclick="state.gainWindow='24h';fetchState()" class="px-2.5 py-1 rounded-lg text-xs font-extrabold ${state.gainWindow === "24h" ? "bg-white text-slate-900 shadow" : "text-slate-600"}">24 h</button>
          </div>
        </div>
      </div>

      <div class="flex flex-col md:flex-row gap-3">
        <div class="flex md:flex-col gap-2 overflow-x-auto md:overflow-visible bg-white/95 rounded-2xl ps99-card p-2 shrink-0">
          ${PS99_CATS.map(c => {
            const cnt = tr.counts?.[c.id] || 0;
            const active = state.ps99Cat === c.id;
            return `
              <button onclick="state.ps99Cat='${c.id}';renderCurrentTab()" class="relative flex flex-col items-center justify-center min-w-[60px] py-2 px-1.5 rounded-xl border-2 transition ${
                active ? "bg-sky-100 border-slate-900 scale-105" : "border-transparent hover:bg-slate-100"
              }">
                <span class="text-2xl">${c.icon}</span>
                <span class="text-[10px] font-extrabold text-slate-800 mt-0.5">${c.label}</span>
                <span class="absolute -top-1 -right-1 text-[10px] font-extrabold bg-white border-2 border-slate-900 rounded-full px-1.5 leading-tight">${cnt}</span>
              </button>
            `;
          }).join("")}
        </div>

        <div class="flex-1 bg-white rounded-3xl ps99-card p-4 sm:p-5 min-h-[420px]">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 class="ps99-font text-2xl font-bold text-slate-900 leading-none">${esc(state.ps99Cat)}!</h3>
              <p class="text-xs font-semibold text-slate-500 mt-1">${filtered.length} different ${state.ps99Cat.toLowerCase()} · ${fmtNum(totalHeld)} held</p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <input id="ps99Search" type="text" value="${esc(state.search)}" oninput="onTrackSearch(this.value)" placeholder="🔍 Search" class="rounded-full border-2 border-slate-900 px-3.5 py-1.5 text-xs font-semibold w-44 sm:w-56 focus:outline-none focus:ring-2 focus:ring-sky-400" />
              <button onclick="state.fGolden=!state.fGolden;if(state.fGolden)state.fRainbow=false;renderCurrentTab()" class="ps99-font px-3.5 py-1.5 rounded-xl border-2 border-slate-900 text-xs font-bold btn-golden ${state.fGolden ? "ring-4 ring-amber-400/60 scale-105" : "opacity-85"}">Golden</button>
              <button onclick="state.fRainbow=!state.fRainbow;if(state.fRainbow)state.fGolden=false;renderCurrentTab()" class="ps99-font px-3.5 py-1.5 rounded-xl border-2 border-slate-900 text-xs font-bold btn-rainbow ${state.fRainbow ? "ring-4 ring-pink-400/60 scale-105" : "opacity-85"}">Rainbow</button>
              <button onclick="state.fShiny=!state.fShiny;renderCurrentTab()" class="ps99-font px-3.5 py-1.5 rounded-xl border-2 border-slate-900 text-xs font-bold btn-shiny ${state.fShiny ? "ring-4 ring-sky-400/70 scale-105" : "opacity-85"}">Shiny</button>
            </div>
          </div>

          ${gridHtml}
        </div>
      </div>
    </div>
  `;
}

function stepAccount(dir) {
  const accs = state.track?.accountsList || [];
  if (accs.length === 0) return;
  const list = ["all", ...accs.map(a => a.userId)];
  const cur = list.indexOf(state.filterAccount);
  state.filterAccount = list[(cur + dir + list.length) % list.length];
  fetchState();
}

function exportTrack(format) {
  const q = new URLSearchParams({ format, deviceId: state.filterDevice, accountId: state.filterAccount, window: state.gainWindow, token: state.token });
  window.open("/api/track/export?" + q.toString(), "_blank");
}

function openItemDetail(cat, key) {
  const it = (state.track?.categories?.[cat] || []).find(x => x.key === key);
  if (!it) return;
  const variant = [it.pt === 1 ? "Golden" : (it.pt === 2 ? "Rainbow" : "Normal"), it.sh ? "Shiny" : ""].filter(Boolean).join(" ");
  openModal(`${it.name} (${variant})`, `
    <div class="space-y-3">
      <div class="grid grid-cols-3 gap-2 text-center">
        <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-navy-800"><div class="text-xs text-slate-400">Tổng số lượng</div><div class="text-lg font-extrabold">x${fmtNum(it.count)}</div></div>
        <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-navy-800"><div class="text-xs text-slate-400">RAP đơn chiếc</div><div class="text-lg font-extrabold text-sky-400">💎 ${fmtNum(it.rap)}</div></div>
        <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-navy-800"><div class="text-xs text-slate-400">Tổng giá trị</div><div class="text-lg font-extrabold text-emerald-400">💎 ${fmtNum(it.totalRap)}</div></div>
      </div>
      <div class="font-bold text-xs uppercase text-slate-400">Danh sách tài khoản đang giữ (${it.holders.length})</div>
      <div class="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
        ${it.holders.map(h => `<div class="flex justify-between px-3 py-2 text-xs"><span><b>${esc(h.username)}</b> <span class="text-slate-400">(${esc(h.deviceId)})</span></span><span class="font-bold text-amber-400">x${fmtNum(h.count)}</span></div>`).join("")}
      </div>
    </div>
  `);
}

function showTrackScriptModal() {
  const pushUrl = `${location.origin}/api/track/push`;
  const key = state.meta.agentKey || "YOUR_AGENT_KEY";
  const lua = `-- XUANTAM PS99 Standalone Tracker (dán vào Autoexecute nếu không dùng Python Agent)
local URL = "${pushUrl}"
local KEY = "${key}"
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local req = request or http_request or (syn and syn.request)
if not req then return end
task.spawn(function()
  while not game:IsLoaded() do task.wait(1) end
  local lp = Players.LocalPlayer
  while not lp do task.wait(0.5); lp = Players.LocalPlayer end
  local lib = RS:WaitForChild("Library", 60)
  while lib:GetAttribute("IsLoaded") ~= true or lp:GetAttribute("__LOADED") ~= true do task.wait(1) end
  local Save = require(lib.Client.Save)
  local CAT_MAP = { Pet="Pets", Misc="Items", Lootbox="Items", Fruit="Items", Potion="Potions", Enchant="Enchants", Ultimate="Ultimates", Hoverboard="Boards", Egg="Eggs" }
  while true do
    pcall(function()
      local sd = Save.Get()
      local inv = sd and sd.Inventory or {}
      local diamonds = 0
      for _, c in pairs(inv.Currency or {}) do if c.id == "Diamonds" then diamonds += (c._am or 1) end end
      local out = { Pets={}, Items={}, Potions={}, Enchants={}, Ultimates={}, Boards={}, Eggs={} }
      for rawCat, dstCat in pairs(CAT_MAP) do
        local bucket = {}
        for _, it in pairs(inv[rawCat] or {}) do
          local id = tostring(it.id or "")
          if id ~= "" then
            local pt, sh, tn = tonumber(it.pt or 0) or 0, it.sh and true or false, tonumber(it.tn or 0) or 0
            local k = id.."|"..pt.."|"..(sh and 1 or 0).."|"..tn
            local e = bucket[k]
            if not e then e = { id=id, pt=pt, sh=sh, tn=tn, am=0 }; bucket[k] = e end
            e.am += (tonumber(it._am) or 1)
          end
        end
        for _, v in pairs(bucket) do table.insert(out[dstCat], v) end
      end
      req({
        Url = URL, Method = "POST",
        Headers = { ["Content-Type"]="application/json", ["x-agent-key"]=KEY },
        Body = HttpService:JSONEncode({ user_id=tostring(lp.UserId), username=lp.Name, diamonds=diamonds, rank=tonumber(sd.Rank or 0) or 0, inventory=out })
      })
    end)
    task.wait(45)
  end
end)`;
  openModal("Script Track PS99 (Độc lập)", `
    <p class="text-xs text-slate-400 mb-2">Nếu bạn dùng <code>xuantam_ws_agent.py</code> trên Redfinger thì script track đã tự động cài vào Autoexecute. Script dưới đây dùng khi muốn chạy độc lập trên máy khác:</p>
    <textarea readonly rows="14" class="w-full rounded-xl bg-navy-950 text-emerald-300 font-mono text-[11px] p-3 border border-slate-700">${esc(lua)}</textarea>
    <button onclick="navigator.clipboard.writeText(this.previousElementSibling.value);alert('Đã copy script!')" class="mt-2 px-4 py-2 rounded-xl bg-amber-400 text-navy-950 font-bold text-xs">📋 Copy Script</button>
  `);
}

function renderOverview(el) {
  const online = state.devices.filter(d => d.online).length;
  const totalTabs = state.devices.reduce((a, d) => a + (d.packages?.length || 0), 0);
  const runTabs = state.devices.reduce((a, d) => a + (d.packages?.filter(p => p.running).length || 0), 0);
  const s = state.track?.summary || {};
  el.innerHTML = `
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4">
        <div class="text-xs text-slate-400">Máy Online</div>
        <div class="text-2xl font-extrabold text-emerald-400 mt-1">${online} / ${state.devices.length}</div>
      </div>
      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4">
        <div class="text-xs text-slate-400">Tab Roblox đang chạy</div>
        <div class="text-2xl font-extrabold text-sky-400 mt-1">${runTabs} / ${totalTabs}</div>
      </div>
      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4">
        <div class="text-xs text-slate-400">Tổng Diamonds</div>
        <div class="text-2xl font-extrabold text-amber-400 mt-1">💎 ${fmtNum(s.diamonds || 0)}</div>
      </div>
      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4">
        <div class="text-xs text-slate-400">Tổng RAP kho đồ</div>
        <div class="text-2xl font-extrabold text-purple-400 mt-1">≈ ${fmtNum(s.inventoryValue || 0)}</div>
      </div>
    </div>

    <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div class="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-bold text-sm">Trạng thái các máy Redfinger</div>
      <div class="overflow-x-auto">
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-50 dark:bg-navy-850 text-slate-400 uppercase">
            <tr><th class="p-3">Thiết bị</th><th class="p-3">Trạng thái</th><th class="p-3">Tabs</th><th class="p-3">SysRAM</th><th class="p-3">CPU Tool</th><th class="p-3">Android ID</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
            ${state.devices.length ? state.devices.map(d => `
              <tr>
                <td class="p-3 font-bold">${esc(d.name || d.id)}<div class="text-[10px] text-slate-400 font-normal">${esc(d.model)}</div></td>
                <td class="p-3"><span class="px-2 py-0.5 rounded-full font-bold ${d.online ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"}">${d.online ? "Online" : "Offline"}</span></td>
                <td class="p-3 font-semibold">${d.packages.filter(p => p.running).length} / ${d.packages.length}</td>
                <td class="p-3">${d.sysRam || 0}% <span class="text-slate-400">(${d.memAvailMb || 0}MB free)</span></td>
                <td class="p-3">${d.cpu || 0}%</td>
                <td class="p-3 font-mono text-[11px] text-slate-400">${esc(d.aid || "-")}</td>
              </tr>
            `).join("") : `<tr><td colspan="6" class="p-8 text-center text-slate-400">Chưa có máy nào kết nối.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderScreen(el) {
  el.innerHTML = `
    <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <select onchange="state.selectedDevice=this.value;renderCurrentTab()" class="rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-2 font-semibold">
          ${state.devices.map(d => `<option value="${esc(d.id)}" ${d.id === state.selectedDevice ? "selected" : ""}>${esc(d.name || d.id)} (${d.online ? "Online" : "Off"})</option>`).join("") || `<option value="">Chưa có máy</option>`}
        </select>
        <button onclick="captureOnce()" class="px-3.5 py-2 rounded-xl bg-amber-400 text-navy-950 font-bold">📸 Chụp 1 khung</button>
        <button onclick="toggleAutoScreen()" id="btnAutoScreen" class="px-3.5 py-2 rounded-xl ${state.screenTimer ? "bg-rose-500 text-white" : "bg-emerald-500 text-navy-950"} font-bold">${state.screenTimer ? "⏹ Dừng Stream" : "▶ Bật Stream (3s/khung)"}</button>
        <span class="text-slate-400">Chỉ chụp khi mở tab này để tiết kiệm CPU Redfinger.</span>
      </div>
      <div class="rounded-2xl bg-black/90 border border-slate-800 min-h-[360px] flex items-center justify-center overflow-hidden p-2">
        ${state.screenImg ? `<img id="liveScreenImg" src="${state.screenImg}" class="max-h-[70vh] rounded-lg" />` : `<span class="text-slate-500 text-sm">Bấm "Chụp 1 khung" hoặc "Bật Stream" để xem màn hình Redfinger trực tiếp</span>`}
      </div>
    </div>
  `;
}

async function captureOnce() {
  if (!state.selectedDevice) return alert("Chưa chọn thiết bị");
  try {
    const res = await api(`/api/devices/${encodeURIComponent(state.selectedDevice)}/cmd`, { method: "POST", body: JSON.stringify({ action: "screencap" }) });
    if (res.result?.image) {
      state.screenImg = res.result.image;
      renderCurrentTab();
    }
  } catch (e) { alert("Lỗi chụp màn hình: " + e.message); }
}

function toggleAutoScreen() {
  if (state.screenTimer) { clearInterval(state.screenTimer); state.screenTimer = null; renderCurrentTab(); return; }
  captureOnce();
  state.screenTimer = setInterval(captureOnce, 3000);
  renderCurrentTab();
}

function renderDevices(el) {
  const dev = state.devices.find(d => d.id === state.selectedDevice) || state.devices[0];
  if (dev) state.selectedDevice = dev.id;
  el.innerHTML = `
    <div class="space-y-4">
      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center gap-2 text-xs">
        <select onchange="state.selectedDevice=this.value;renderCurrentTab()" class="rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-2 font-bold">
          ${state.devices.map(d => `<option value="${esc(d.id)}" ${d.id === state.selectedDevice ? "selected" : ""}>${esc(d.name || d.id)} (${d.online ? "Online" : "Off"})</option>`).join("") || `<option value="">Chưa có máy</option>`}
        </select>
        <input id="vipLinkInput" type="text" placeholder="Dán VIP Server link hoặc Place ID (VD: 8737899170)" class="flex-1 min-w-[220px] rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-2" />
        <button onclick="sendDevCmd('set_link', { link: document.getElementById('vipLinkInput').value })" class="px-3 py-2 rounded-xl bg-amber-400 text-navy-950 font-bold">🔗 Đặt link Server</button>
        <button onclick="sendDevCmd('sync_pkgs')" class="px-3 py-2 rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/30 font-bold">↻ Quét lại App</button>
        <button onclick="sendDevCmd('open_all')" class="px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold">▶ Mở tất cả Tab</button>
      </div>

      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-50 dark:bg-navy-850 text-slate-400 uppercase">
            <tr><th class="p-3">Package</th><th class="p-3">Bản</th><th class="p-3">Tài khoản</th><th class="p-3">Trạng thái</th><th class="p-3">FPS / Ping / RAM</th><th class="p-3 text-right">Điều khiển</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
            ${(dev?.packages || []).map(p => `
              <tr>
                <td class="p-3 font-mono font-semibold text-sky-400">${esc(p.pkg)}</td>
                <td class="p-3"><span class="px-2 py-0.5 rounded font-bold ${p.edition === "VNG" ? "bg-amber-500/15 text-amber-400" : "bg-cyan-500/15 text-cyan-400"}">${esc(p.edition || "QT")}</span></td>
                <td class="p-3 font-bold">${esc(p.username || "Unknown")}</td>
                <td class="p-3"><span class="${p.running ? "text-emerald-400" : "text-amber-400"} font-semibold">${esc(p.status || (p.running ? "Running" : "Stopped"))}</span></td>
                <td class="p-3 text-slate-400">${p.fps || 0}fps · ${p.ping || 0}ms · ${p.ramMb || 0}MB</td>
                <td class="p-3 text-right space-x-1 whitespace-nowrap">
                  <button onclick="sendDevCmd('launch_pkg', { pkg: '${esc(p.pkg)}', bypass: false })" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 font-bold">Mở</button>
                  <button onclick="sendDevCmd('rejoin_pkg', { pkg: '${esc(p.pkg)}', bypass: true })" class="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-400 font-bold">Rejoin</button>
                  <button onclick="sendDevCmd('stop_pkg', { pkg: '${esc(p.pkg)}' })" class="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 font-bold">Tắt</button>
                </td>
              </tr>
            `).join("") || `<tr><td colspan="6" class="p-8 text-center text-slate-400">Chưa có danh sách package.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderConsole(el) {
  const dev = state.devices.find(d => d.id === state.selectedDevice) || state.devices[0];
  if (dev) state.selectedDevice = dev.id;
  el.innerHTML = `
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <select onchange="state.selectedDevice=this.value;renderCurrentTab()" class="rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 px-3 py-2 font-bold">
          ${state.devices.map(d => `<option value="${esc(d.id)}" ${d.id === state.selectedDevice ? "selected" : ""}>${esc(d.name || d.id)}</option>`).join("") || `<option value="">Chưa có máy</option>`}
        </select>
        <button onclick="sendDevCmd('reset_hwid')" class="px-3 py-2 rounded-xl bg-purple-500/20 text-purple-300 border border-purple-500/30 font-bold">🔑 Reset HWID Discord</button>
        <button onclick="runProbe('free -m && uptime')" class="px-3 py-2 rounded-xl bg-slate-200 dark:bg-navy-800 font-semibold">Probe RAM/Uptime</button>
        <button onclick="runProbe('getprop ro.product.model && settings get secure android_id')" class="px-3 py-2 rounded-xl bg-slate-200 dark:bg-navy-800 font-semibold">Probe HWID</button>
      </div>
      <div class="rounded-2xl bg-navy-950 border border-slate-800 p-4 font-mono text-xs text-emerald-300 h-[420px] overflow-y-auto whitespace-pre-wrap" id="consoleOutput">${esc((dev?.logs || ["Chưa có log."]).join("\n"))}</div>
      <div class="flex gap-2">
        <input id="shellInput" type="text" placeholder="Nhập lệnh shell chạy trên Redfinger (VD: ps -A | grep roblox)..." class="flex-1 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-mono" onkeydown="if(event.key==='Enter')runProbe(this.value)" />
        <button onclick="runProbe(document.getElementById('shellInput').value)" class="px-4 py-2 rounded-xl bg-amber-400 text-navy-950 font-bold text-xs">Chạy</button>
      </div>
    </div>
  `;
}

async function runProbe(cmd) {
  if (!cmd || !state.selectedDevice) return;
  try {
    const res = await api(`/api/devices/${encodeURIComponent(state.selectedDevice)}/cmd`, { method: "POST", body: JSON.stringify({ action: "shell_cmd", payload: { cmd } }) });
    const box = document.getElementById("consoleOutput");
    if (box) { box.textContent += `\n$ ${cmd}\n${res.result?.output || "(trống)"}`; box.scrollTop = box.scrollHeight; }
  } catch (e) { alert("Lỗi: " + e.message); }
}

function renderCookies(el) {
  const dev = state.devices.find(d => d.id === state.selectedDevice) || state.devices[0];
  el.innerHTML = `
    <div class="grid lg:grid-cols-2 gap-4">
      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <h3 class="font-bold text-sm">Thêm Cookie vào kho</h3>
        <textarea id="cookiePaste" rows="6" placeholder="Dán danh sách .ROBLOSECURITY (mỗi dòng 1 cookie chứa _|WARNING:...)..." class="w-full rounded-xl bg-slate-100 dark:bg-navy-850 border border-slate-300 dark:border-slate-700 p-3 text-xs font-mono"></textarea>
        <button onclick="addCookies()" class="px-4 py-2 rounded-xl bg-amber-400 text-navy-950 font-bold text-xs">+ Lưu vào kho</button>
      </div>

      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <h3 class="font-bold text-sm">Bơm Cookie xuống máy Redfinger</h3>
        <div class="grid grid-cols-2 gap-2 text-xs">
          <select id="ckDev" onchange="state.selectedDevice=this.value;renderCurrentTab()" class="rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-2">
            ${state.devices.map(d => `<option value="${esc(d.id)}" ${d.id === state.selectedDevice ? "selected" : ""}>${esc(d.name || d.id)}</option>`).join("") || `<option value="">Chưa có máy</option>`}
          </select>
          <select id="ckPkg" class="rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-2">
            ${(dev?.packages || []).map(p => `<option value="${esc(p.pkg)}">${esc(p.pkg)} (${esc(p.username)})</option>`).join("") || `<option value="">Chưa có tab</option>`}
          </select>
        </div>
        <div class="flex gap-2">
          <button onclick="injectNextCookie()" class="px-4 py-2 rounded-xl bg-emerald-500 text-navy-950 font-bold text-xs">🍪 Bơm 1 Cookie chưa dùng</button>
          <button onclick="sendDevCmd('logout_pkg', { pkg: document.getElementById('ckPkg').value })" class="px-4 py-2 rounded-xl bg-rose-500/20 text-rose-400 font-bold text-xs">Đăng xuất Tab này</button>
        </div>
        <div class="text-xs font-bold text-slate-400 pt-2">Kho hiện có (${state.cookies.length})</div>
        <div class="max-h-56 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          ${state.cookies.map(c => `
            <div class="py-2 flex items-center justify-between gap-2">
              <span class="font-mono truncate">${esc(c.preview)}</span>
              <div class="flex items-center gap-2 shrink-0">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold ${c.used ? "bg-slate-600/30 text-slate-400" : "bg-emerald-500/15 text-emerald-400"}">${c.used ? "Đã dùng" : "Sẵn sàng"}</span>
                <button onclick="delCookie('${c.id}')" class="text-rose-400">✕</button>
              </div>
            </div>
          `).join("") || `<div class="py-6 text-center text-slate-400">Kho cookie trống.</div>`}
        </div>
      </div>
    </div>
  `;
}

async function addCookies() {
  const text = document.getElementById("cookiePaste").value;
  const r = await api("/api/cookies", { method: "POST", body: JSON.stringify({ text }) });
  alert(`Đã thêm ${r.added} cookie hợp lệ.`);
  fetchState();
}
async function delCookie(id) { await api("/api/cookies/" + id, { method: "DELETE" }); fetchState(); }
async function injectNextCookie() {
  const deviceId = document.getElementById("ckDev").value;
  const pkg = document.getElementById("ckPkg").value;
  if (!deviceId || !pkg) return alert("Chọn máy và package trước");
  try {
    const r = await api("/api/cookies/inject", { method: "POST", body: JSON.stringify({ deviceId, pkg }) });
    alert(r.ok ? "Bơm cookie thành công!" : ("Thất bại: " + (r.result?.msg || r.error)));
    fetchState();
  } catch (e) { alert("Lỗi: " + e.message); }
}

function renderConfig(el) {
  const dev = state.devices.find(d => d.id === state.selectedDevice) || state.devices[0];
  if (dev) state.selectedDevice = dev.id;
  const c = dev?.config || {};
  const boolFields = [
    ["auto_deploy_lua", "Bật Autoexec Suite (zz_xuantam_suite.lua)"],
    ["deploy_console_bridge", "Lua Heartbeat & Disconnect Bridge"],
    ["deploy_headless_ram", "Lua Headless RAM/CPU Optimizer (V7.5-A10)"],
    ["headless_ultra_max", "Headless Android 10 Ultra-Max Strip"],
    ["headless_disable_3d", "Tắt 3D Render sau boot grace"],
    ["deploy_tab_overlay", "Hiện nhãn tên Acc trên Tab"],
    ["deploy_leaderboard_hud", "Hiện PS99 Leaderboard HUD"],
    ["svip_os_tuning", "SVIP OS Anti-Freezer & Doze Whitelist"],
    ["android10_ultra_tuning", "Android 10 OS/ZRAM Ultra Tune"],
    ["auto_reset_hwid", "Tự động Reset HWID qua Discord"]
  ];
  const numFields = [
    ["headless_fps_cap", "Active FPS Cap (5-60)", 8],
    ["headless_bg_fps_cap", "Background FPS Cap (5-60)", 6],
    ["tool_lua_delay_sec", "Lua Head-Start Delay (s)", 12],
    ["stagger_delay_sec", "Delay mở Tab tiếp theo (s)", 15],
    ["ram_trim_threshold", "Ngưỡng RAM Trim (%)", 80],
    ["ram_pause_threshold", "Ngưỡng RAM Pause Launch (%)", 88],
    ["ram_kill_threshold", "Ngưỡng RAM Deep Relief (%)", 94]
  ];
  el.innerHTML = `
    <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <select onchange="state.selectedDevice=this.value;renderCurrentTab()" class="rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold">
          ${state.devices.map(d => `<option value="${esc(d.id)}" ${d.id === state.selectedDevice ? "selected" : ""}>${esc(d.name || d.id)}</option>`).join("") || `<option value="">Chưa có máy</option>`}
        </select>
        <div class="flex gap-2 text-xs">
          <button onclick="applyPreset('ultra')" class="px-3 py-2 rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 font-bold">Preset A10 Ultra-Max</button>
          <button onclick="applyPreset('safe')" class="px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold">Preset Safe-Mode</button>
          <button onclick="saveDevConfig()" class="px-4 py-2 rounded-xl bg-amber-400 text-navy-950 font-bold">💾 Lưu & Đồng bộ</button>
        </div>
      </div>

      <div class="grid md:grid-cols-2 gap-3 text-xs" id="cfgForm">
        <div class="space-y-2">
          ${boolFields.map(([k, lbl]) => `
            <label class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-navy-850 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span class="font-medium">${lbl}</span>
              <input type="checkbox" data-cfg-bool="${k}" ${c[k] ? "checked" : ""} class="w-4 h-4 accent-amber-400" />
            </label>
          `).join("")}
        </div>
        <div class="space-y-2">
          ${numFields.map(([k, lbl, def]) => `
            <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-navy-850 border border-slate-200 dark:border-slate-800">
              <span class="font-medium">${lbl}</span>
              <input type="number" data-cfg-num="${k}" value="${c[k] ?? def}" class="w-24 text-right rounded-lg bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 px-2 py-1 font-bold" />
            </div>
          `).join("")}
        </div>
      </div>
    </div>
  `;
}

async function saveDevConfig(override = null) {
  if (!state.selectedDevice) return alert("Chưa chọn máy");
  const patch = override || {};
  if (!override) {
    document.querySelectorAll("[data-cfg-bool]").forEach(i => { patch[i.dataset.cfgBool] = i.checked; });
    document.querySelectorAll("[data-cfg-num]").forEach(i => { patch[i.dataset.cfgNum] = Number(i.value); });
  }
  await sendDevCmd("save_config", { config: patch });
}

function applyPreset(mode) {
  if (mode === "ultra") {
    saveDevConfig({ auto_deploy_lua: true, deploy_console_bridge: true, deploy_headless_ram: true, headless_ultra_max: true, headless_disable_3d: true, headless_fps_cap: 8, headless_bg_fps_cap: 6, deploy_leaderboard_hud: false, deploy_tab_overlay: false, android10_ultra_tuning: true });
  } else {
    saveDevConfig({ auto_deploy_lua: true, deploy_console_bridge: true, deploy_headless_ram: false, deploy_tab_overlay: false, deploy_leaderboard_hud: false });
  }
}

function renderScripts(el) {
  const first = state.scripts[0] || { id: "", name: "farm.lua", content: "" };
  el.innerHTML = `
    <div class="grid lg:grid-cols-3 gap-4">
      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
        <div class="flex items-center justify-between">
          <h3 class="font-bold text-sm">Kho Script (.lua)</h3>
          <button onclick="document.getElementById('scName').value='new_script.lua';document.getElementById('scContent').value='';" class="text-xs px-2.5 py-1 rounded-lg bg-amber-400 text-navy-950 font-bold">+ Mới</button>
        </div>
        <div class="space-y-1.5 text-xs">
          ${state.scripts.map(s => `
            <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-navy-850 border border-slate-200 dark:border-slate-800">
              <button onclick="loadScriptEditor('${s.id}')" class="font-mono font-semibold text-left truncate flex-1">${esc(s.name)}</button>
              <button onclick="deployScriptToDevice('${s.id}')" class="px-2 py-1 rounded bg-emerald-500/15 text-emerald-400 font-bold mr-1">Đẩy</button>
              <button onclick="deleteScript('${s.id}')" class="text-rose-400">✕</button>
            </div>
          `).join("")}
        </div>
      </div>

      <div class="lg:col-span-2 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div class="flex flex-wrap gap-2 text-xs">
          <input id="scName" value="${esc(first.name)}" class="flex-1 rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-2 font-mono font-bold" />
          <select id="scTargetDev" class="rounded-xl bg-slate-100 dark:bg-navy-800 border border-slate-300 dark:border-slate-700 px-3 py-2">
            ${state.devices.map(d => `<option value="${esc(d.id)}">${esc(d.name || d.id)}</option>`).join("") || `<option value="">Chưa có máy</option>`}
          </select>
          <button onclick="saveScript()" class="px-4 py-2 rounded-xl bg-amber-400 text-navy-950 font-bold">💾 Lưu Script</button>
        </div>
        <textarea id="scContent" rows="15" class="w-full rounded-xl bg-navy-950 text-emerald-300 font-mono text-xs p-3 border border-slate-700">${esc(first.content)}</textarea>
      </div>
    </div>
  `;
}

function loadScriptEditor(id) {
  const s = state.scripts.find(x => x.id === id);
  if (!s) return;
  document.getElementById("scName").value = s.name;
  document.getElementById("scContent").value = s.content;
}
async function saveScript() {
  const name = document.getElementById("scName").value.trim();
  const content = document.getElementById("scContent").value;
  await api("/api/scripts", { method: "POST", body: JSON.stringify({ name, content }) });
  alert("Đã lưu script!");
  fetchState();
}
async function deleteScript(id) { await api("/api/scripts/" + id, { method: "DELETE" }); fetchState(); }
async function deployScriptToDevice(id) {
  const s = state.scripts.find(x => x.id === id);
  const devId = document.getElementById("scTargetDev")?.value || state.selectedDevice;
  if (!s || !devId) return alert("Chưa chọn máy đích");
  state.selectedDevice = devId;
  await sendDevCmd("deploy_script", { name: s.name, content: s.content });
}

function renderAdmin(el) {
  const wsProto = location.protocol === "https:" ? "wss" : "ws";
  const wsUrl = `${wsProto}://${location.host}/ws`;
  el.innerHTML = `
    <div class="max-w-2xl space-y-4 text-xs">
      <div class="rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <h3 class="font-bold text-sm">Thông số kết nối cho Redfinger (xuantam_ws_agent.py)</h3>
        <div>
          <label class="text-slate-400">WebSocket Server URL</label>
          <div class="flex gap-2 mt-1">
            <input readonly value="${esc(wsUrl)}" class="flex-1 rounded-xl bg-slate-100 dark:bg-navy-850 border border-slate-300 dark:border-slate-700 px-3 py-2 font-mono" />
            <button onclick="navigator.clipboard.writeText('${esc(wsUrl)}');alert('Đã copy URL!')" class="px-3 py-2 rounded-xl bg-amber-400 text-navy-950 font-bold">Copy</button>
          </div>
        </div>
        <div>
          <label class="text-slate-400">Agent Key (AGENT_KEY trên Render)</label>
          <div class="flex gap-2 mt-1">
            <input readonly value="${esc(state.meta.agentKey || '')}" class="flex-1 rounded-xl bg-slate-100 dark:bg-navy-850 border border-slate-300 dark:border-slate-700 px-3 py-2 font-mono" />
            <button onclick="navigator.clipboard.writeText('${esc(state.meta.agentKey || '')}');alert('Đã copy Key!')" class="px-3 py-2 rounded-xl bg-amber-400 text-navy-950 font-bold">Copy</button>
          </div>
        </div>
        <div class="p-3 rounded-xl bg-slate-50 dark:bg-navy-850 border border-slate-200 dark:border-slate-800">
          Big Games API Cache: <b>${state.meta.rapCached || 0}</b> giá RAP · <b>${state.meta.metaCached || 0}</b> item metadata.
        </div>
        <button onclick="toggleDemo()" class="px-4 py-2 rounded-xl bg-sky-500 text-white font-bold">Bật / Tắt dữ liệu Demo PS99</button>
      </div>
    </div>
  `;
}

async function sendDevCmd(action, payload = {}) {
  if (!state.selectedDevice) return alert("Chưa có máy nào được chọn");
  try {
    const r = await api(`/api/devices/${encodeURIComponent(state.selectedDevice)}/cmd`, { method: "POST", body: JSON.stringify({ action, payload }) });
    alert(r.result?.msg || "Đã gửi lệnh thành công!");
    fetchState();
  } catch (e) { alert("Lỗi: " + e.message); }
}

async function toggleDemo() {
  await api("/api/demo/toggle", { method: "POST" });
  fetchState();
}

function openModal(title, html) {
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalBody").innerHTML = html;
  document.getElementById("modalBox").classList.remove("hidden");
}
function closeModal() { document.getElementById("modalBox").classList.add("hidden"); }

function closeSidebarMobile() {
  document.getElementById("sidebar").classList.add("-translate-x-full");
  document.getElementById("sidebarBackdrop").classList.add("hidden");
}

document.getElementById("menuToggleBtn").onclick = () => {
  document.getElementById("sidebar").classList.toggle("-translate-x-full");
  document.getElementById("sidebarBackdrop").classList.toggle("hidden");
};
document.getElementById("sidebarBackdrop").onclick = closeSidebarMobile;
document.getElementById("scopeSelect").onchange = (e) => {
  state.filterDevice = e.target.value;
  state.filterAccount = "all";
  fetchState();
};

document.getElementById("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("loginErr");
  errEl.classList.add("hidden");
  try {
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: document.getElementById("loginUser").value.trim(),
        password: document.getElementById("loginPass").value
      })
    }).then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; });
    state.token = res.token;
    localStorage.setItem("xt_token", res.token);
    initAuthed();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
};

async function initAuthed() {
  try {
    state.meta = await api("/api/meta");
    document.getElementById("brandTitle").textContent = state.meta.brand || "XUANTAM";
    document.getElementById("adminLabel").textContent = state.meta.username || "Admin";
    document.getElementById("loginView").classList.add("hidden");
    document.getElementById("appShell").classList.remove("hidden");
    setTheme(state.theme);
    setLang(state.lang);
    connectWS();
    fetchState();
    setInterval(() => fetchState(false), 15000);
  } catch {
    logout();
  }
}

setTheme(state.theme);
if (state.token) initAuthed();
else document.getElementById("loginView").classList.remove("hidden");
