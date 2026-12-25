import { formatLeagueAwards } from "./lib/awards.js";
import { deleteLeague, getLeague, listCachedLeagues, saveLeague } from "./lib/cache.js";
import { AuthError, checkSession, getLeagueInfo, getMyLeagues } from "./lib/leaguepals.js";
import { formatStatsCsv, formatSubsReport } from "./lib/stats.js";

const el = {
  refreshBtn: document.getElementById("refreshBtn"),
  sessionDot: document.getElementById("sessionDot"),
  sessionText: document.getElementById("sessionText"),
  loginLink: document.getElementById("loginLink"),
  leagueSelect: document.getElementById("leagueSelect"),
  getInfoBtn: document.getElementById("getInfoBtn"),
  leagueMeta: document.getElementById("leagueMeta"),
  progressWrap: document.getElementById("progressWrap"),
  progressBar: document.getElementById("progressBar"),
  progressLabel: document.getElementById("progressLabel"),
  usbcBtn: document.getElementById("usbcBtn"),
  igboBtn: document.getElementById("igboBtn"),
  statsBtn: document.getElementById("statsBtn"),
  subsBtn: document.getElementById("subsBtn"),
  clearBtn: document.getElementById("clearBtn"),
  copyBtn: document.getElementById("copyBtn"),
  downloadCsvBtn: document.getElementById("downloadCsvBtn"),
  exportJsonBtn: document.getElementById("exportJsonBtn"),
  importJsonBtn: document.getElementById("importJsonBtn"),
  importFileInput: document.getElementById("importFileInput"),
  outputArea: document.getElementById("outputArea"),
  deleteCacheBtn: document.getElementById("deleteCacheBtn"),
};

const state = {
  loggedIn: false,
  user: null,
  leagues: [], // merged live + cached summaries
  selectedLeagueId: "",
  leagueInfo: null, // full loaded league JSON
  fetching: false,
  abortController: null,
};

function appendOutput(line) {
  const existing = el.outputArea.value;
  el.outputArea.value = existing ? `${existing}\n${line}` : line;
  el.outputArea.scrollTop = el.outputArea.scrollHeight;
}

function appendSectionHeader(title, subtitle = "") {
  const rule = "=".repeat(48);
  const heading = subtitle ? `${title} — ${subtitle}` : title;
  const block = `${rule}\n${heading}\n${rule}`;
  if (el.outputArea.value) {
    appendOutput(`\n${block}`);
  } else {
    appendOutput(block);
  }
}

function setSessionUI(status, text, { showLoginLink = false } = {}) {
  el.sessionDot.className = `status-dot status-${status}`;
  el.sessionText.textContent = text;
  el.loginLink.classList.toggle("hidden", !showLoginLink);
}

function getSelectedLeagueSummary() {
  return state.leagues.find((l) => l.league_id === state.selectedLeagueId) || null;
}

function updateControls() {
  const hasLeagueData = Boolean(state.leagueInfo && Array.isArray(state.leagueInfo.bowlers));
  const selected = getSelectedLeagueSummary();

  el.usbcBtn.disabled = !hasLeagueData || state.fetching;
  el.igboBtn.disabled = !hasLeagueData || state.fetching;
  el.statsBtn.disabled = !hasLeagueData || state.fetching;
  el.subsBtn.disabled = !hasLeagueData || state.fetching;
  el.downloadCsvBtn.disabled = !hasLeagueData || state.fetching;
  el.exportJsonBtn.disabled = !hasLeagueData || state.fetching;
  el.deleteCacheBtn.disabled = !selected?.cached || state.fetching;
  el.leagueSelect.disabled = state.fetching;
  el.refreshBtn.disabled = state.fetching;
  el.importJsonBtn.disabled = state.fetching;

  if (state.fetching) {
    el.getInfoBtn.textContent = "Cancel";
    el.getInfoBtn.classList.remove("btn-primary");
    el.getInfoBtn.classList.add("btn-danger");
    el.getInfoBtn.disabled = false;
  } else {
    el.getInfoBtn.textContent = "Get Info";
    el.getInfoBtn.classList.remove("btn-danger");
    el.getInfoBtn.classList.add("btn-primary");
    el.getInfoBtn.disabled = !state.loggedIn || !selected;
  }
}

function renderLeagueMeta() {
  const selected = getSelectedLeagueSummary();
  if (!selected) {
    el.leagueMeta.classList.add("hidden");
    el.leagueMeta.textContent = "";
    return;
  }

  el.leagueMeta.classList.remove("hidden");
  el.leagueMeta.textContent = "";

  const parts = [];
  if (selected.center_name) parts.push(selected.center_name);
  if (state.leagueInfo) {
    const count = (state.leagueInfo.bowlers || []).length;
    parts.push(`${count} bowlers`);
    if (state.leagueInfo.last_bowled) {
      parts.push(`Last bowled: ${state.leagueInfo.last_bowled}`);
    }
    if (state.leagueInfo.retrieved) {
      parts.push(`Retrieved: ${state.leagueInfo.retrieved}`);
    }
  } else {
    parts.push("Not cached yet");
  }

  for (const text of parts) {
    const span = document.createElement("span");
    span.textContent = text;
    el.leagueMeta.appendChild(span);
  }
}

function renderLeagueOptions() {
  const prevId = state.selectedLeagueId;
  el.leagueSelect.textContent = "";

  if (state.leagues.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = state.loggedIn
      ? "No leagues found"
      : "Sign in or import a cached JSON";
    el.leagueSelect.appendChild(opt);
    state.selectedLeagueId = "";
    return;
  }

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = state.loggedIn
    ? "Select League…"
    : "Select Cached League…";
  el.leagueSelect.appendChild(placeholder);

  for (const league of state.leagues) {
    const opt = document.createElement("option");
    opt.value = league.league_id;
    const suffix = league.cached && !league.live ? " (cached)" : league.cached ? " [cached]" : "";
    opt.textContent = `${league.league_name}${suffix}`;
    el.leagueSelect.appendChild(opt);
  }

  if (prevId && state.leagues.some((l) => l.league_id === prevId)) {
    el.leagueSelect.value = prevId;
  } else {
    el.leagueSelect.value = "";
    state.selectedLeagueId = "";
  }
}

function mergeLeagueLists(liveLeagues, cachedLeagues) {
  const byId = new Map();

  for (const c of cachedLeagues) {
    byId.set(c.league_id, { ...c, cached: true, live: false });
  }
  for (const l of liveLeagues) {
    const existing = byId.get(l.league_id);
    if (existing) {
      byId.set(l.league_id, {
        ...existing,
        ...l,
        cached: true,
        live: true,
      });
    } else {
      byId.set(l.league_id, { ...l, cached: false, live: true });
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const da = a.date_start || "";
    const db = b.date_start || "";
    if (da !== db) return da < db ? 1 : -1;
    return a.league_name.localeCompare(b.league_name);
  });
}

async function selectLeagueById(leagueId, { silent = false } = {}) {
  state.selectedLeagueId = leagueId;
  el.leagueSelect.value = leagueId;
  state.leagueInfo = null;

  if (!leagueId) {
    renderLeagueMeta();
    updateControls();
    return;
  }

  const summary = getSelectedLeagueSummary();
  const cached = await getLeague(leagueId);
  if (cached) {
    state.leagueInfo = cached;
    if (!silent) {
      appendOutput(`-- loaded ${summary?.league_name || cached.name || leagueId} from browser cache --`);
      appendOutput(`   bowlers: ${(cached.bowlers || []).length}`);
      if (cached.retrieved) appendOutput(`   retrieved: ${cached.retrieved}`);
      if (cached.last_bowled) appendOutput(`   last bowling date: ${cached.last_bowled}`);
      appendOutput("press 'USBC', 'IGBO', 'Stats', or 'Subs'");
    }
  } else if (!silent) {
    appendOutput(`-- no cached data for ${summary?.league_name || leagueId} --`);
    appendOutput(
      state.loggedIn
        ? "press 'Get Info' to retrieve data from LeaguePals"
        : "Sign in to LeaguePals, click Refresh, and press 'Get Info' to retrieve data"
    );
  }

  renderLeagueMeta();
  updateControls();
}

async function refreshSessionAndLeagues() {
  setSessionUI("checking", "Checking LeaguePals session…");
  let liveLeagues = [];
  let cachedLeagues = [];

  try {
    cachedLeagues = await listCachedLeagues();
  } catch (err) {
    appendOutput(`xx error reading browser cache: ${err.message} xx`);
  }

  const session = await checkSession();
  state.loggedIn = session.loggedIn;
  state.user = session.user;

  if (session.loggedIn) {
    const displayName =
      session.user?.name ||
      [session.user?.firstName, session.user?.lastName].filter(Boolean).join(" ") ||
      session.user?.email ||
      "LeaguePals user";
    setSessionUI("ok", `Signed in as ${displayName}`);

    try {
      liveLeagues = await getMyLeagues();
    } catch (err) {
      if (err instanceof AuthError) {
        state.loggedIn = false;
        setSessionUI("off", "Not signed in to LeaguePals", { showLoginLink: true });
      } else {
        appendOutput(`xx failed to fetch leagues: ${err.message} xx`);
      }
    }
  } else {
    const msg = session.error
      ? `Unable to reach LeaguePals (${session.error})`
      : "Not signed in to LeaguePals (offline cache available)";
    setSessionUI("off", msg, { showLoginLink: true });
  }

  state.leagues = mergeLeagueLists(liveLeagues, cachedLeagues);
  renderLeagueOptions();

  if (state.selectedLeagueId) {
    await selectLeagueById(state.selectedLeagueId, { silent: true });
  } else {
    renderLeagueMeta();
    updateControls();
  }
}

function setProgress(visible, percent = 0, label = "") {
  el.progressWrap.classList.toggle("hidden", !visible);
  el.progressBar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  el.progressLabel.textContent = label;
}

async function handleGetInfoClick() {
  if (state.fetching) {
    state.abortController?.abort();
    return;
  }

  const selected = getSelectedLeagueSummary();
  if (!selected) return;

  state.fetching = true;
  state.abortController = new AbortController();
  updateControls();
  setProgress(true, 2, "Starting fetch…");
  appendSectionHeader("FETCHING LEAGUE DATA", selected.league_name);

  try {
    const leagueInfo = await getLeagueInfo({
      leagueId: selected.league_id,
      centerId: selected.center_id,
      output: appendOutput,
      onProgress: ({ current, total, label }) => {
        const pct = total > 0 ? Math.round((current / total) * 100) : 0;
        setProgress(true, Math.max(4, pct), label);
      },
      signal: state.abortController.signal,
    });

    await saveLeague(leagueInfo);
    state.leagueInfo = leagueInfo;
    appendOutput("-- cached league data in browser IndexedDB --");

    const cachedLeagues = await listCachedLeagues();
    const liveLeagues = state.leagues.filter((l) => l.live);
    state.leagues = mergeLeagueLists(liveLeagues, cachedLeagues);
    renderLeagueOptions();
    renderLeagueMeta();
  } catch (err) {
    if (err.name === "AbortError") {
      appendOutput("-- fetch cancelled --");
    } else if (err instanceof AuthError) {
      state.loggedIn = false;
      setSessionUI("off", "Session expired — please sign in again", { showLoginLink: true });
      appendOutput(`xx ${err.message} xx`);
    } else {
      appendOutput(`xx failed to retrieve data for ${selected.league_name}: ${err.message} xx`);
    }
  } finally {
    state.fetching = false;
    state.abortController = null;
    setProgress(false);
    updateControls();
  }
}

function handleAwards(org) {
  if (!state.leagueInfo) return;
  appendSectionHeader(`${org} AWARDS`, state.leagueInfo.name);
  const lines = formatLeagueAwards(state.leagueInfo, org);
  if (lines.length === 0) {
    appendOutput("  (no awards found)");
  } else {
    appendOutput(lines.join("\n"));
  }
}

function handleStats() {
  if (!state.leagueInfo) return;
  appendSectionHeader("BOWLER STATS (CSV)", state.leagueInfo.name);
  appendOutput(formatStatsCsv(state.leagueInfo));
}

function handleSubs() {
  if (!state.leagueInfo) return;
  appendSectionHeader("SUBSTITUTES", state.leagueInfo.name);
  appendOutput(formatSubsReport(state.leagueInfo));
}

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(name) {
  return (name || "league")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "") || "league";
}

function handleDownloadCsv() {
  if (!state.leagueInfo) return;
  const csv = formatStatsCsv(state.leagueInfo) + "\n";
  const base = sanitizeFilename(state.leagueInfo.name || state.leagueInfo._id);
  triggerDownload(`${base}_stats.csv`, csv, "text/csv;charset=utf-8");
}

function handleExportJson() {
  if (!state.leagueInfo) return;
  const filename = `${state.leagueInfo._id || "league"}.json`;
  const json = JSON.stringify(state.leagueInfo, null, 2);
  triggerDownload(filename, json, "application/json;charset=utf-8");
}

async function handleImportJsonFile(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || !parsed._id || !Array.isArray(parsed.bowlers)) {
      throw new Error("Expected a LeaguePals league JSON object with '_id' and 'bowlers'");
    }
    await saveLeague(parsed);
    const cachedLeagues = await listCachedLeagues();
    const liveLeagues = state.leagues.filter((l) => l.live);
    state.leagues = mergeLeagueLists(liveLeagues, cachedLeagues);
    state.selectedLeagueId = parsed._id;
    renderLeagueOptions();
    appendOutput(`-- imported ${file.name} (${parsed.name || parsed._id}) --`);
    await selectLeagueById(parsed._id);
  } catch (err) {
    appendOutput(`xx failed to import ${file.name}: ${err.message} xx`);
  }
}

async function handleCopy() {
  const text = el.outputArea.value;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const orig = el.copyBtn.textContent;
    el.copyBtn.textContent = "Copied!";
    setTimeout(() => {
      el.copyBtn.textContent = orig;
    }, 1200);
  } catch (err) {
    appendOutput(`xx clipboard copy failed: ${err.message} xx`);
  }
}

async function handleDeleteCache() {
  const selected = getSelectedLeagueSummary();
  if (!selected || !selected.cached) return;
  await deleteLeague(selected.league_id);
  appendOutput(`-- removed ${selected.league_name} from browser cache --`);
  const cachedLeagues = await listCachedLeagues();
  const liveLeagues = state.leagues.filter((l) => l.live);
  state.leagues = mergeLeagueLists(liveLeagues, cachedLeagues);
  renderLeagueOptions();
  await selectLeagueById(state.selectedLeagueId, { silent: true });
}

function initEventListeners() {
  el.refreshBtn.addEventListener("click", refreshSessionAndLeagues);
  el.leagueSelect.addEventListener("change", (e) => {
    selectLeagueById(e.target.value);
  });
  el.getInfoBtn.addEventListener("click", handleGetInfoClick);
  el.usbcBtn.addEventListener("click", () => handleAwards("USBC"));
  el.igboBtn.addEventListener("click", () => handleAwards("IGBO"));
  el.statsBtn.addEventListener("click", handleStats);
  el.subsBtn.addEventListener("click", handleSubs);
  el.clearBtn.addEventListener("click", () => {
    el.outputArea.value = "";
  });
  el.copyBtn.addEventListener("click", handleCopy);
  el.downloadCsvBtn.addEventListener("click", handleDownloadCsv);
  el.exportJsonBtn.addEventListener("click", handleExportJson);
  el.importJsonBtn.addEventListener("click", () => el.importFileInput.click());
  el.importFileInput.addEventListener("change", handleImportJsonFile);
  el.deleteCacheBtn.addEventListener("click", handleDeleteCache);
}

initEventListeners();
refreshSessionAndLeagues();
