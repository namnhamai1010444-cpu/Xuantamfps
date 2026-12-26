const http = require("http");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT || 3000);
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASS = process.env.ADMIN_PASS || "xuantam123";
const AGENT_KEY = process.env.AGENT_KEY || "xt_secret_key_2026";
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.createHash("sha256").update(ADMIN_PASS + AGENT_KEY).digest("hex");
const BRAND_NAME = process.env.BRAND_NAME || "XUANTAM";

const app = express();
app.use(express.json({ limit: "12mb" }));
app.use(express.static(path.join(__dirname, "Public")));

// ===================== AUTH HELPERS =====================
function signToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + 7 * 86400e3 })).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  if (sig !== expected) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : (req.query.token || "");
  const user = verifyToken(token);
  if (!user) return res.status(401).json({ error: "Unauthorized" });
  req.user = user;
  next();
}

// ===================== IN-MEMORY STATE =====================
const devices = new Map();
const accounts = new Map();
const history = new Map();
const cookieVault = [];
const scriptVault = [
  {
    id: "ps99_main",
    name: "main_farm_ps99.lua",
    content: "-- Dán script farm PS99 chính của bạn vào đây rồi bấm Đẩy xuống máy\nprint('[XUANTAM] Main script ready')\n",
    updatedAt: Date.now()
  }
];
const uiClients = new Set();
const pendingCommands = new Map();

// ===================== BIG GAMES PS99 API CACHE =====================
const ps99Cache = {
  rapMap: new Map(),
  metaMap: new Map(),
  iconUrlCache: new Map(),
  lastUpdated: 0,
  loading: false
};

const BG_COLLECTIONS = [
  { api: "Pets", cat: "Pets", rapCat: "Pet" },
  { api: "MiscItems", cat: "Items", rapCat: "Misc" },
  { api: "Lootboxes", cat: "Items", rapCat: "Lootbox" },
  { api: "Fruits", cat: "Items", rapCat: "Fruit" },
  { api: "Potions", cat: "Potions", rapCat: "Potion" },
  { api: "Enchants", cat: "Enchants", rapCat: "Enchant" },
  { api: "Ultimates", cat: "Ultimates", rapCat: "Ultimate" },
  { api: "Hoverboards", cat: "Boards", rapCat: "Hoverboard" },
  { api: "Eggs", cat: "Eggs", rapCat: "Egg" }
];

function extractAssetId(str) {
  if (!str) return "";
  const m = String(str).match(/(\d{5,})/);
  return m ? m[1] : "";
}

function classifyPetTier(name, cfg) {
  const n = String(name || "").toLowerCase();
  if (cfg?.gargantuan || n.startsWith("gargantuan ")) return "gargantuan";
  if (cfg?.titanic || n.startsWith("titanic ")) return "titanic";
  if (cfg?.huge || n.startsWith("huge ")) return "huge";
  if (cfg?.exclusiveLevel) return "exclusive";
  return "normal";
}

async function refreshBigGamesCache() {
  if (ps99Cache.loading) return;
  ps99Cache.loading = true;
  try {
    const rapRes = await fetch("https://biggamesapi.io/api/rap");
    if (rapRes.ok) {
      const rapJson = await rapRes.json();
      const newRap = new Map();
      for (const row of (rapJson.data || [])) {
        const c = row.category || "";
        const d = row.configData || {};
        const id = d.id || "";
        const pt = Number(d.pt || 0);
        const sh = d.sh ? 1 : 0;
        const tn = Number(d.tn || 0);
        const val = Number(row.value || 0);
        newRap.set(`${c}|${id}|${pt}|${sh}|${tn}`, val);
        if (tn === 0) newRap.set(`${c}|${id}|${pt}|${sh}`, val);
      }
      ps99Cache.rapMap = newRap;
    }

    const newMeta = new Map();
    await Promise.all(BG_COLLECTIONS.map(async (col) => {
      try {
        const r = await fetch(`https://biggamesapi.io/api/collection/${col.api}`);
        if (!r.ok) return;
        const j = await r.json();
        for (const item of (j.data || [])) {
          const id = item.configName || item.configData?.name || "";
          const cfg = item.configData || {};
          if (!id) continue;
          const iconId = extractAssetId(cfg.thumbnail || cfg.goldenThumbnail || cfg.icon || cfg.Icon);
          const goldIconId = extractAssetId(cfg.goldenThumbnail || cfg.thumbnail || cfg.icon);
          newMeta.set(`${col.cat}|${id}`, {
            name: cfg.name || id,
            iconId,
            goldIconId,
            rapCat: col.rapCat,
            tier: col.cat === "Pets" ? classifyPetTier(cfg.name || id, cfg) : "item"
          });
        }
      } catch {}
    }));
    if (newMeta.size > 0) ps99Cache.metaMap = newMeta;
    ps99Cache.lastUpdated = Date.now();
    console.log(`[PS99] Cached ${ps99Cache.rapMap.size} RAP entries & ${ps99Cache.metaMap.size} metadata items`);
  } catch (err) {
    console.error("[PS99] Cache refresh error:", err.message);
  } finally {
    ps99Cache.loading = false;
  }
}

refreshBigGamesCache();
setInterval(refreshBigGamesCache, 15 * 60 * 1000);

function lookupItemInfo(cat, item) {
  const id = String(item.id || "");
  const pt = Number(item.pt || 0);
  const sh = item.sh ? 1 : 0;
  const tn = Number(item.tn || 0);
  const meta = ps99Cache.metaMap.get(`${cat}|${id}`) || {};
  const rapCats = meta.rapCat ? [meta.rapCat] : (cat === "Pets" ? ["Pet"] : ["Misc", "Lootbox", "Fruit", "Potion", "Enchant", "Ultimate", "Hoverboard", "Egg"]);
  let rap = Number(item.rap || 0);
  if (!rap) {
    for (const rc of rapCats) {
      const v = ps99Cache.rapMap.get(`${rc}|${id}|${pt}|${sh}|${tn}`)
        ?? ps99Cache.rapMap.get(`${rc}|${id}|${pt}|${sh}|0`)
        ?? ps99Cache.rapMap.get(`${rc}|${id}|${pt}|${sh}`);
      if (v !== undefined) { rap = v; break; }
    }
  }
  const tier = cat === "Pets" ? (meta.tier || classifyPetTier(id, {})) : "item";
  const iconId = (pt === 1 && meta.goldIconId) ? meta.goldIconId : (meta.iconId || extractAssetId(item.icon));
  return { name: meta.name || id, rap, tier, iconId };
}

// ===================== HISTORY & AGGREGATION =====================
function recordHistory(uid, acc) {
  let huge = 0, titanic = 0, gargantuan = 0, invValue = 0;
  for (const [cat, list] of Object.entries(acc.inventory || {})) {
    for (const it of (list || [])) {
      const qty = Number(it.am || 1);
      const info = lookupItemInfo(cat, it);
      invValue += info.rap * qty;
      if (cat === "Pets") {
        if (info.tier === "huge") huge += qty;
        else if (info.tier === "titanic") titanic += qty;
        else if (info.tier === "gargantuan") gargantuan += qty;
      }
    }
  }
  const now = Date.now();
  const arr = history.get(uid) || [];
  const last = arr[arr.length - 1];
  if (!last || (now - last.ts) >= 60 * 1000) {
    arr.push({ ts: now, diamonds: Number(acc.diamonds || 0), huge, titanic, gargantuan, rank: Number(acc.rank || 0), invValue });
    const cutoff = now - 25 * 3600 * 1000;
    while (arr.length > 0 && arr[0].ts < cutoff) arr.shift();
    history.set(uid, arr);
  }
}

function getGainForAccount(uid, windowMs, currentStats) {
  const arr = history.get(uid);
  if (!arr || arr.length === 0) return { diamonds: 0, huge: 0, titanic: 0, gargantuan: 0, rank: 0 };
  const targetTs = Date.now() - windowMs;
  let base = arr[0];
  for (const snap of arr) {
    if (snap.ts <= targetTs) base = snap;
    else break;
  }
  return {
    diamonds: currentStats.diamonds - base.diamonds,
    huge: currentStats.huge - base.huge,
    titanic: currentStats.titanic - base.titanic,
    gargantuan: currentStats.gargantuan - base.gargantuan,
    rank: currentStats.rank - base.rank
  };
}

function buildTrackSummary({ deviceId = "all", accountId = "all", windowKey = "1h" }) {
  const windowMs = windowKey === "24h" ? 24 * 3600 * 1000 : 3600 * 1000;
  const filteredAccs = [];
  for (const acc of accounts.values()) {
    if (deviceId !== "all" && acc.deviceId !== deviceId) continue;
    if (accountId !== "all" && acc.userId !== accountId) continue;
    filteredAccs.push(acc);
  }

  let totalDiamonds = 0, runningCount = 0, rankSum = 0, rankCount = 0;
  let totalInvValue = 0, pricedPets = 0, totalHuge = 0, totalTitanic = 0, totalGargantuan = 0;
  const gains = { diamonds: 0, huge: 0, titanic: 0, gargantuan: 0, rank: 0 };
  const catMaps = { Pets: new Map(), Items: new Map(), Potions: new Map(), Enchants: new Map(), Ultimates: new Map(), Boards: new Map(), Eggs: new Map() };

  for (const acc of filteredAccs) {
    if (acc.running) runningCount++;
    totalDiamonds += Number(acc.diamonds || 0);
    if (Number(acc.rank || 0) > 0) { rankSum += Number(acc.rank); rankCount++; }

    let accHuge = 0, accTitanic = 0, accGarg = 0, accInvVal = 0;
    for (const [cat, list] of Object.entries(acc.inventory || {})) {
      const targetCat = catMaps[cat] ? cat : "Items";
      const map = catMaps[targetCat];
      for (const it of (list || [])) {
        const qty = Number(it.am || 1);
        const pt = Number(it.pt || 0);
        const sh = it.sh ? 1 : 0;
        const tn = Number(it.tn || 0);
        const info = lookupItemInfo(targetCat, it);
        const val = info.rap * qty;
        accInvVal += val;
        if (targetCat === "Pets") {
          if (info.rap > 0) pricedPets += qty;
          if (info.tier === "huge") accHuge += qty;
          else if (info.tier === "titanic") accTitanic += qty;
          else if (info.tier === "gargantuan") accGarg += qty;
        }
        const key = `${it.id}|${pt}|${sh}|${tn}`;
        let entry = map.get(key);
        if (!entry) {
          entry = {
            key, id: it.id, name: info.name, category: targetCat,
            pt, sh: !!sh, tn, tier: info.tier,
            rap: info.rap, totalRap: 0, count: 0,
            iconId: info.iconId, holders: []
          };
          map.set(key, entry);
        }
        entry.count += qty;
        entry.totalRap += val;
        entry.holders.push({ userId: acc.userId, username: acc.username, deviceId: acc.deviceId, count: qty });
      }
    }
    totalInvValue += accInvVal;
    totalHuge += accHuge;
    totalTitanic += accTitanic;
    totalGargantuan += accGarg;

    const g = getGainForAccount(acc.userId, windowMs, {
      diamonds: Number(acc.diamonds || 0), huge: accHuge, titanic: accTitanic, gargantuan: accGarg, rank: Number(acc.rank || 0)
    });
    gains.diamonds += g.diamonds;
    gains.huge += g.huge;
    gains.titanic += g.titanic;
    gains.gargantuan += g.gargantuan;
    gains.rank += g.rank;
  }

  const categories = {};
  const counts = {};
  for (const [cat, map] of Object.entries(catMaps)) {
    const arr = Array.from(map.values()).sort((a, b) => (b.rap - a.rap) || (b.count - a.count));
    categories[cat] = arr;
    counts[cat] = arr.length;
  }

  return {
    summary: {
      totalAccounts: filteredAccs.length,
      runningAccounts: runningCount,
      diamonds: totalDiamonds,
      inventoryValue: totalInvValue,
      pricedPets,
      huge: totalHuge,
      titanic: totalTitanic,
      gargantuan: totalGargantuan,
      averageRank: rankCount > 0 ? Math.round(rankSum / rankCount) : 0,
      gains
    },
    counts,
    categories,
    accountsList: Array.from(accounts.values()).map(a => ({
      userId: a.userId, username: a.username, deviceId: a.deviceId, pkg: a.pkg,
      running: a.running, diamonds: a.diamonds, rank: a.rank, fps: a.fps, ping: a.ping
    }))
  };
}

function getPublicDevices() {
  return Array.from(devices.values()).map(d => ({
    id: d.id, name: d.name, model: d.model, aid: d.aid,
    online: d.online, lastSeen: d.lastSeen,
    cpu: d.cpu, ram: d.ram, sysRam: d.sysRam,
    memAvailMb: d.memAvailMb, memTotalMb: d.memTotalMb,
    packages: d.packages || [],
    logs: (d.logs || []).slice(-80),
    config: d.config || {},
    scripts: d.scripts || [],
    hasScreen: !!d.lastScreen
  }));
}

function broadcastUI(type, data) {
  const msg = JSON.stringify({ type, data });
  for (const ws of uiClients) {
    if (ws.readyState === 1) ws.send(msg);
  }
}

function sendAgentCommand(deviceId, action, payload = {}, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const dev = devices.get(deviceId);
    if (!dev || !dev.online || !dev.ws || dev.ws.readyState !== 1) {
      return reject(new Error("Thiết bị đang offline"));
    }
    const reqId = crypto.randomUUID();
    const timer = setTimeout(() => {
      pendingCommands.delete(reqId);
      reject(new Error("Hết thời gian chờ phản hồi từ máy"));
    }, timeoutMs);
    pendingCommands.set(reqId, { resolve, timer });
    dev.ws.send(JSON.stringify({ type: "cmd", reqId, action, payload }));
  });
}

// ===================== REST API ROUTES =====================
app.get("/health", (_, res) => res.json({ ok: true, uptime: process.uptime(), devices: devices.size }));

app.post("/api/login", (req, res) => {
  const { username, password } = req.body || {};
  if (username === ADMIN_USER && password === ADMIN_PASS) {
    return res.json({ token: signToken(username), username, brand: BRAND_NAME });
  }
  return res.status(401).json({ error: "Sai tài khoản hoặc mật khẩu" });
});

app.get("/api/meta", requireAuth, (req, res) => {
  res.json({
    brand: BRAND_NAME,
    username: req.user.u,
    agentKey: AGENT_KEY,
    rapCached: ps99Cache.rapMap.size,
    metaCached: ps99Cache.metaMap.size
  });
});

app.get("/api/state", requireAuth, (req, res) => {
  const track = buildTrackSummary({
    deviceId: req.query.deviceId || "all",
    accountId: req.query.accountId || "all",
    windowKey: req.query.window || "1h"
  });
  res.json({
    devices: getPublicDevices(),
    track,
    cookies: cookieVault.map(c => ({
      id: c.id,
      preview: c.cookie.slice(0, 28) + "..." + c.cookie.slice(-8),
      note: c.note, used: c.used, addedAt: c.addedAt
    })),
    scripts: scriptVault
  });
});

app.get("/api/rbx-icon/:assetId", async (req, res) => {
  const id = String(req.params.assetId || "").replace(/\D/g, "");
  if (!id) return res.status(404).end();
  if (ps99Cache.iconUrlCache.has(id)) {
    return res.redirect(ps99Cache.iconUrlCache.get(id));
  }
  try {
    const r = await fetch(`https://thumbnails.roblox.com/v1/assets?assetIds=${id}&size=150x150&format=Png&isCircular=false`);
    if (r.ok) {
      const j = await r.json();
      const url = j.data?.[0]?.imageUrl;
      if (url) {
        ps99Cache.iconUrlCache.set(id, url);
        return res.redirect(url);
      }
    }
  } catch {}
  res.status(404).end();
});

app.post("/api/track/push", (req, res) => {
  const key = req.headers["x-agent-key"] || req.query.key || req.body?.key;
  if (key !== AGENT_KEY) return res.status(401).json({ error: "Invalid key" });
  const body = req.body || {};
  const uid = String(body.user_id || "");
  if (!uid) return res.status(400).json({ error: "Missing user_id" });
  const prev = accounts.get(uid) || {};
  const acc = {
    userId: uid,
    username: body.username || prev.username || "Unknown",
    deviceId: body.device_id || prev.deviceId || "standalone",
    pkg: body.pkg || prev.pkg || "standalone",
    running: true,
    fps: Number(body.fps ?? prev.fps ?? 0),
    ping: Number(body.ping_ms ?? prev.ping ?? 0),
    ramMb: Number(body.ram_mb ?? prev.ramMb ?? 0),
    diamonds: Number(body.diamonds ?? prev.diamonds ?? 0),
    rank: Number(body.rank ?? prev.rank ?? 0),
    worldReady: true,
    inventory: body.inventory || prev.inventory || {},
    updatedAt: Date.now()
  };
  accounts.set(uid, acc);
  recordHistory(uid, acc);
  broadcastUI("track_update", { ts: Date.now() });
  res.json({ ok: true });
});

app.post("/api/devices/:id/cmd", requireAuth, async (req, res) => {
  try {
    const result = await sendAgentCommand(req.params.id, req.body.action, req.body.payload || {});
    res.json({ ok: true, result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get("/api/devices/:id/screen", requireAuth, (req, res) => {
  const dev = devices.get(req.params.id);
  if (!dev || !dev.lastScreen) return res.status(404).json({ error: "Chưa có khung hình" });
  res.json({ image: dev.lastScreen, ts: dev.lastScreenTs || 0 });
});

app.post("/api/cookies", requireAuth, (req, res) => {
  const lines = String(req.body.text || "").split(/\r?\n/);
  let added = 0;
  for (const raw of lines) {
    const idx = raw.indexOf("_|WARNING:");
    if (idx < 0) continue;
    const ck = raw.slice(idx).trim().split(/[\s;,'"]/)[0];
    if (ck.length < 40) continue;
    if (!cookieVault.some(x => x.cookie === ck)) {
      cookieVault.push({ id: crypto.randomUUID(), cookie: ck, note: req.body.note || "", used: false, addedAt: Date.now() });
      added++;
    }
  }
  res.json({ ok: true, added, total: cookieVault.length });
});

app.delete("/api/cookies/:id", requireAuth, (req, res) => {
  const i = cookieVault.findIndex(c => c.id === req.params.id);
  if (i >= 0) cookieVault.splice(i, 1);
  res.json({ ok: true });
});

app.post("/api/cookies/inject", requireAuth, async (req, res) => {
  const { deviceId, pkg, cookieId } = req.body || {};
  const item = cookieId ? cookieVault.find(c => c.id === cookieId) : cookieVault.find(c => !c.used);
  if (!item) return res.status(400).json({ ok: false, error: "Không còn cookie khả dụng trong kho" });
  try {
    const result = await sendAgentCommand(deviceId, "inject_cookie", { pkg, cookie: item.cookie }, 20000);
    if (result?.ok) item.used = true;
    res.json({ ok: !!result?.ok, result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post("/api/scripts", requireAuth, (req, res) => {
  const { id, name, content } = req.body || {};
  if (!name || !name.endsWith(".lua")) return res.status(400).json({ error: "Tên file phải kết thúc bằng .lua" });
  const existing = scriptVault.find(s => s.id === id || s.name === name);
  if (existing) {
    existing.name = name;
    existing.content = content || "";
    existing.updatedAt = Date.now();
  } else {
    scriptVault.push({ id: crypto.randomUUID(), name, content: content || "", updatedAt: Date.now() });
  }
  res.json({ ok: true, scripts: scriptVault });
});

app.delete("/api/scripts/:id", requireAuth, (req, res) => {
  const i = scriptVault.findIndex(s => s.id === req.params.id);
  if (i >= 0) scriptVault.splice(i, 1);
  res.json({ ok: true, scripts: scriptVault });
});

app.post("/api/demo/toggle", requireAuth, (req, res) => {
  const hasDemo = devices.has("demo_rf_01");
  if (hasDemo) {
    devices.delete("demo_rf_01");
    for (const [uid, acc] of accounts.entries()) {
      if (acc.deviceId === "demo_rf_01") accounts.delete(uid);
    }
    broadcastUI("state_changed", { ts: Date.now() });
    return res.json({ ok: true, demo: false });
  }
  devices.set("demo_rf_01", {
    id: "demo_rf_01", name: "Redfinger SVIP #01 (Demo)", model: "Redfinger Android 10",
    aid: "a1b2c3d4e5f60001", online: true, lastSeen: Date.now(),
    cpu: 1.4, ram: 1.2, sysRam: 68.5, memAvailMb: 1850, memTotalMb: 6144,
    packages: [
      { pkg: "com.roblox.clien1", edition: "QT", username: "FarmAcc_01", userId: "900001", running: true, status: "Joined (8fps/72ms)", fps: 8, ping: 72, ramMb: 340 },
      { pkg: "com.roblox.clien2", edition: "QT", username: "FarmAcc_02", userId: "900002", running: true, status: "Joined (8fps/85ms)", fps: 8, ping: 85, ramMb: 355 },
      { pkg: "com.roblox.clien3", edition: "VNG", username: "FarmAcc_03", userId: "900003", running: false, status: "Waiting turn (8s)...", fps: 0, ping: 0, ramMb: 0 }
    ],
    logs: [
      "SVIP Engine Ready | OS-Tune=ON | Lua: ON (Bridge+RAM-U+Track | +12s)",
      "[Autoexec] zz_xuantam_suite.lua & zz_xuantam_ps99_track.lua synced.",
      "[Ready] com.roblox.clien1 stable in-game -> next tab in 15s."
    ],
    config: { auto_deploy_lua: true, deploy_headless_ram: true, headless_ultra_max: true, headless_fps_cap: 8, headless_bg_fps_cap: 6, ram_trim_threshold: 80, ram_pause_threshold: 88, ram_kill_threshold: 94, stagger_delay_sec: 15, auto_reset_hwid: false }
  });
  const demoAccs = [
    {
      userId: "900001", username: "FarmAcc_01", deviceId: "demo_rf_01", pkg: "com.roblox.clien1",
      running: true, fps: 8, ping: 72, ramMb: 340, diamonds: 19400000, rank: 14, worldReady: true,
      inventory: {
        Pets: [
          { id: "Titanic Werewolf", pt: 0, sh: false, am: 1 },
          { id: "Huge Happy Rock", pt: 0, sh: false, am: 10 },
          { id: "Huge Hell Rock", pt: 1, sh: false, am: 6 },
          { id: "Huge Goblin", pt: 2, sh: false, am: 4 },
          { id: "Huge Peacock", pt: 0, sh: true, am: 2 }
        ],
        Potions: [{ id: "Damage", tn: 9, am: 42 }, { id: "Coins", tn: 9, am: 35 }],
        Enchants: [{ id: "Diamonds", tn: 9, am: 12 }, { id: "Treasure Hunter", tn: 9, am: 8 }],
        Items: [{ id: "Crystal Key", am: 18 }, { id: "Tech Key", am: 9 }],
        Ultimates: [{ id: "Tornado", am: 1 }],
        Boards: [{ id: "Hoverboard", am: 1 }],
        Eggs: [{ id: "Exclusive Egg", am: 3 }]
      }
    },
    {
      userId: "900002", username: "FarmAcc_02", deviceId: "demo_rf_01", pkg: "com.roblox.clien2",
      running: true, fps: 8, ping: 85, ramMb: 355, diamonds: 12900000, rank: 12, worldReady: true,
      inventory: {
        Pets: [
          { id: "Titanic Hubert", pt: 0, sh: false, am: 1 },
          { id: "Huge Happy Rock", pt: 0, sh: false, am: 5 },
          { id: "Huge Cyber Agony", pt: 1, sh: false, am: 3 },
          { id: "Huge Wizard Westie", pt: 0, sh: false, am: 3 }
        ],
        Potions: [{ id: "Treasure Hunter", tn: 8, am: 25 }],
        Enchants: [{ id: "Strong Pets", tn: 9, am: 10 }],
        Items: [{ id: "Spinny Wheel Ticket", am: 44 }]
      }
    }
  ];
  for (const a of demoAccs) {
    accounts.set(a.userId, { ...a, updatedAt: Date.now() });
    history.set(a.userId, [{ ts: Date.now() - 3600e3, diamonds: a.diamonds - 1150000, huge: 10, titanic: 1, gargantuan: 0, rank: a.rank, invValue: 0 }]);
    recordHistory(a.userId, a);
  }
  broadcastUI("state_changed", { ts: Date.now() });
  res.json({ ok: true, demo: true });
});

app.get("/api/track/export", requireAuth, (req, res) => {
  const fmt = req.query.format === "csv" ? "csv" : "json";
  const data = buildTrackSummary({
    deviceId: req.query.deviceId || "all",
    accountId: req.query.accountId || "all",
    windowKey: req.query.window || "1h"
  });
  if (fmt === "json") {
    res.setHeader("Content-Disposition", "attachment; filename=xuantam_ps99_track.json");
    return res.json(data);
  }
  const rows = [["Category", "Name", "Variant", "Tier", "Count", "UnitRAP", "TotalRAP", "Accounts"]];
  for (const [cat, list] of Object.entries(data.categories)) {
    for (const it of list) {
      const variant = [it.pt === 1 ? "Golden" : (it.pt === 2 ? "Rainbow" : "Normal"), it.sh ? "Shiny" : ""].filter(Boolean).join(" ");
      rows.push([cat, `"${String(it.name).replace(/"/g, '""')}"`, variant, it.tier, it.count, it.rap, it.totalRap, it.holders.length]);
    }
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=xuantam_ps99_track.csv");
  res.send(rows.map(r => r.join(",")).join("\n"));
});

// ===================== WEBSOCKET SERVER =====================
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const role = url.searchParams.get("role");

  if (role === "ui") {
    const user = verifyToken(url.searchParams.get("token"));
    if (!user) return ws.close(4001, "Unauthorized");
    uiClients.add(ws);
    ws.isAlive = true;
    ws.on("pong", () => { ws.isAlive = true; });
    ws.on("close", () => uiClients.delete(ws));
    return;
  }

  if (role === "agent") {
    const key = url.searchParams.get("key");
    const deviceId = url.searchParams.get("deviceId") || ("dev_" + crypto.randomBytes(3).toString("hex"));
    if (key !== AGENT_KEY) return ws.close(4003, "Invalid agent key");

    const prev = devices.get(deviceId) || { id: deviceId, logs: [] };
    const dev = { ...prev, id: deviceId, online: true, lastSeen: Date.now(), ws };
    devices.set(deviceId, dev);
    ws.isAlive = true;
    ws.deviceId = deviceId;
    broadcastUI("device_status", { deviceId, online: true });

    ws.on("pong", () => { ws.isAlive = true; });
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf8"));
        dev.lastSeen = Date.now();
        if (msg.type === "telemetry") {
          dev.name = msg.name || dev.name || deviceId;
          dev.model = msg.model || dev.model || "Android 10";
          dev.aid = msg.aid || dev.aid || "";
          dev.cpu = msg.cpu ?? dev.cpu ?? 0;
          dev.ram = msg.ram ?? dev.ram ?? 0;
          dev.sysRam = msg.sysRam ?? dev.sysRam ?? 0;
          dev.memAvailMb = msg.memAvailMb ?? dev.memAvailMb ?? 0;
          dev.memTotalMb = msg.memTotalMb ?? dev.memTotalMb ?? 0;
          dev.packages = msg.packages || dev.packages || [];
          if (msg.config) dev.config = msg.config;
          if (msg.scripts) dev.scripts = msg.scripts;
          if (Array.isArray(msg.logs)) dev.logs = msg.logs.slice(-100);

          const pkgByUid = new Map();
          for (const p of dev.packages) {
            if (p.userId) pkgByUid.set(String(p.userId), p);
          }
          for (const tr of (msg.tracks || [])) {
            const uid = String(tr.user_id || "");
            if (!uid) continue;
            const pInfo = pkgByUid.get(uid);
            const acc = {
              userId: uid,
              username: tr.username || pInfo?.username || "Unknown",
              deviceId,
              pkg: pInfo?.pkg || tr.pkg || "",
              running: pInfo ? !!pInfo.running : true,
              fps: Number(pInfo?.fps ?? tr.fps ?? 0),
              ping: Number(pInfo?.ping ?? tr.ping_ms ?? 0),
              ramMb: Number(pInfo?.ramMb ?? tr.ram_mb ?? 0),
              diamonds: Number(tr.diamonds || 0),
              rank: Number(tr.rank || 0),
              worldReady: true,
              inventory: tr.inventory || {},
              updatedAt: Date.now()
            };
            accounts.set(uid, acc);
            recordHistory(uid, acc);
          }
          for (const p of dev.packages) {
            if (!p.userId) continue;
            const uid = String(p.userId);
            const existing = accounts.get(uid);
            if (existing) {
              existing.running = !!p.running;
              existing.fps = p.fps ?? existing.fps;
              existing.ping = p.ping ?? existing.ping;
            }
          }
          broadcastUI("state_changed", { deviceId, ts: Date.now() });
        } else if (msg.type === "screen") {
          dev.lastScreen = msg.image;
          dev.lastScreenTs = Date.now();
          broadcastUI("screen_frame", { deviceId, image: msg.image, ts: dev.lastScreenTs });
        } else if (msg.type === "log") {
          dev.logs = [...(dev.logs || []), msg.line].slice(-120);
          broadcastUI("log_line", { deviceId, line: msg.line });
        } else if (msg.type === "cmd_result" && msg.reqId) {
          const waiter = pendingCommands.get(msg.reqId);
          if (waiter) {
            clearTimeout(waiter.timer);
            pendingCommands.delete(msg.reqId);
            waiter.resolve(msg.result);
          }
        }
      } catch {}
    });

    ws.on("close", () => {
      if (devices.get(deviceId)?.ws === ws) {
        dev.online = false;
        dev.ws = null;
        broadcastUI("device_status", { deviceId, online: false });
      }
    });
    return;
  }

  ws.close(4000, "Unknown role");
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[${BRAND_NAME}] Server listening on port ${PORT}`);
});
