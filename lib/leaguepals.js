const BASE_URL = "https://www.leaguepals.com";

export class AuthError extends Error {
  constructor(message = "Not signed in to LeaguePals") {
    super(message);
    this.name = "AuthError";
  }
}

function compareStr(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function isLoginUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.pathname === "/login" || parsed.pathname.startsWith("/login/");
  } catch {
    return url.includes("/login");
  }
}

async function fetchJson(path, { signal } = {}) {
  const res = await fetch(BASE_URL + path, {
    credentials: "include",
    signal,
  });

  if (isLoginUrl(res.url) || res.status === 401 || res.status === 403) {
    throw new AuthError("Not signed in to LeaguePals");
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${path}`);
  }
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new AuthError("Not signed in to LeaguePals (non-JSON response)");
  }
  return res.json();
}

export async function checkSession({ signal } = {}) {
  try {
    const info = await fetchJson("/myInfo", { signal });
    const user = info?.data ?? info;
    if (
      user &&
      typeof user === "object" &&
      (user._id || user.email || user.name || user.firstName || user.user)
    ) {
      return { loggedIn: true, user, raw: info };
    }
    return { loggedIn: false, user: null, raw: info };
  } catch (err) {
    if (err.name === "AbortError") throw err;
    if (err instanceof AuthError) {
      return { loggedIn: false, user: null, raw: null };
    }
    return { loggedIn: false, user: null, error: err.message };
  }
}

export async function getMyLeagues({ signal } = {}) {
  const json = await fetchJson("/myTeams", { signal });
  const seen = new Set();
  const leagues = [];
  for (const team of json?.data || []) {
    const leagueId = team?.league?._id;
    if (!leagueId || seen.has(leagueId)) continue;
    seen.add(leagueId);
    leagues.push({
      center_id: team.center?._id || "",
      center_name: team.center?.centerName || "",
      league_id: leagueId,
      league_name: team.league?.name || leagueId,
      date_start: team.league?.seasons?.[0]?.dateStart || "",
    });
  }
  return leagues;
}

export function parseDateToMs(dateStr) {
  if (!dateStr) return 0;
  if (dateStr.includes("T")) {
    return Math.trunc(Date.parse(dateStr));
  }
  return Math.trunc(Date.parse(`${dateStr}T00:00:00Z`));
}

export async function getLeagueSubstitutes(leagueId, { signal } = {}) {
  const json = await fetchJson(
    `/substitutes?league_id=${encodeURIComponent(leagueId)}&simpleLoad=false`,
    { signal }
  );
  return json?.data || [];
}

export async function getRecentScores(
  leagueId,
  minDateMs,
  maxDateMs,
  weekIdx = 0,
  { signal } = {}
) {
  const json = await fetchJson(
    `/recentScores?leagueId=${encodeURIComponent(leagueId)}&maxDate=${maxDateMs}&minDate=${minDateMs}&weekIdx=${weekIdx}`,
    { signal }
  );
  return json?.data || [];
}

function splitName(fullName) {
  const trimmed = (fullName || "").trim();
  if (!trimmed) return ["", ""];
  const match = trimmed.match(/^(.*\S)\s+(\S+)$/);
  if (match) {
    return [match[1], match[2]];
  }
  return [trimmed, ""];
}

function buildWeekStat({
  match,
  week,
  teamId,
  teamName,
  bowlerName,
  firstName,
  lastName,
  bowlerId,
  centerName,
  leagueName,
  leagueId,
  slotGames,
  statusCode,
  isSub,
}) {
  const gamesPerMatch = match.gamesPerMatch || 3;
  const firstGame = slotGames[0][1];
  let scratchPins = 0;
  for (const [, g] of slotGames) {
    scratchPins += g.totalPins || 0;
  }
  const stat = {
    match: match._id || "",
    bowler: bowlerName,
    firstName,
    lastName,
    bowler_id: bowlerId,
    center: centerName,
    league: leagueName,
    league_id: leagueId,
    team: teamName,
    team_id: teamId,
    date: match.date.slice(0, 10),
    week,
    average: firstGame.average ?? 0,
    scratchPins,
    handicap: firstGame.handicap ?? 0,
    gameCount: gamesPerMatch,
    isSub,
  };
  const byIdx = new Map(slotGames);
  for (let i = 0; i < gamesPerMatch; i++) {
    const g = byIdx.get(i);
    if (g !== undefined) {
      stat[`game${i + 1}`] = g.totalPins || 0;
      stat[`status${i + 1}`] = statusCode;
      stat[`subName${i + 1}`] = "";
    } else {
      stat[`game${i + 1}`] = 0;
      stat[`status${i + 1}`] = "";
      stat[`subName${i + 1}`] = "";
    }
  }
  return stat;
}

function gamesFromStats(stats) {
  const games = [];
  for (const stat of stats) {
    const gameCount = stat.gameCount ?? 3;
    for (let i = 1; i <= gameCount; i++) {
      if (stat[`status${i}`]) {
        games.push(stat[`game${i}`] ?? 0);
      }
    }
  }
  return games;
}

function sortStatsChronologically(stats) {
  stats.sort(
    (a, b) =>
      compareStr(a.date || "", b.date || "") || (a.week ?? 0) - (b.week ?? 0)
  );
}

export function mergeSubsIntoLeague(
  leagueInfo,
  subsData,
  recentMatches,
  { output = () => {} } = {}
) {
  const leagueId = leagueInfo._id || "";
  const leagueName = leagueInfo.name || "";
  if (!Array.isArray(leagueInfo.bowlers)) {
    leagueInfo.bowlers = [];
  }
  const bowlers = leagueInfo.bowlers;

  // Build date -> week mapping and detect center name from regular bowlers
  const dateToWeek = new Map();
  let centerName = "";
  for (const b of bowlers) {
    for (const s of b.stats || []) {
      if (s.date && s.week !== undefined && s.week !== null) {
        dateToWeek.set(s.date, s.week);
      }
      if (!centerName && s.center) {
        centerName = s.center;
      }
    }
  }
  if (!centerName) {
    centerName = leagueInfo.centerInfo?.centerName || "";
  }

  const matchDateSet = new Set();
  for (const m of recentMatches || []) {
    if (m?.date) {
      matchDateSet.add(m.date.slice(0, 10));
    }
  }
  const allMatchDates = Array.from(matchDateSet).sort(compareStr);
  allMatchDates.forEach((dt, idx) => {
    if (!dateToWeek.has(dt)) {
      dateToWeek.set(dt, idx + 1);
    }
  });

  // Index existing regular bowlers by normalized name and bowler_id
  const regularByName = new Map();
  const regularById = new Map();
  for (const b of bowlers) {
    const name = (b.user?.name || "").trim();
    if (name) {
      regularByName.set(name.toLowerCase(), b);
    }
    for (const s of b.stats || []) {
      if (s.bowler_id) {
        regularById.set(s.bowler_id, b);
        break;
      }
    }
  }

  // Index active subs (omit subs with 0 games played)
  const activeSubs = new Map();
  const subByName = new Map();
  const subByOldId = new Map();
  for (const sub of subsData || []) {
    if ((sub.gamesPlayed || 0) <= 0) continue;
    const subName = (sub.name || "").trim();
    if (!subName) continue;
    const subKey = sub._id || subName.toLowerCase();
    activeSubs.set(subKey, sub);
    subByName.set(subName.toLowerCase(), subKey);
    for (const entry of sub.nickNamesLeague || []) {
      if (entry?.league === leagueId) {
        for (const nick of entry.nickNames || []) {
          if (nick) {
            const nickLower = nick.trim().toLowerCase();
            if (!subByName.has(nickLower)) {
              subByName.set(nickLower, subKey);
            }
          }
        }
      }
    }
    if (sub.oldBowlerId) {
      subByOldId.set(sub.oldBowlerId, subKey);
    }
  }

  // Collect stats per sub and earlier sub weeks for regular bowlers
  const subStatsMap = new Map();
  const regularSubStats = new Map();

  const sortedMatches = [...(recentMatches || [])].sort((a, b) =>
    compareStr(a?.date || "", b?.date || "")
  );

  for (const match of sortedMatches) {
    if (match?.isFunNightNotQualify || !match?.date) continue;
    const matchDate = match.date.slice(0, 10);
    const week = dateToWeek.get(matchDate) ?? 0;

    for (const teamEntry of match.teams || []) {
      const teamRef = teamEntry?.team || {};
      const teamId = teamRef._id || "";
      const teamName = teamRef.name || "";

      for (const player of teamEntry?.players || []) {
        const statusCode = player?.preBowl ? "Pre" : "R";
        const gamesArr = player?.games || [];

        // 1. Explicit substitute games (game.isSubstitute === true)
        const subSlots = new Map();
        for (let gi = 0; gi < gamesArr.length; gi++) {
          const g = gamesArr[gi];
          if (!g || g.isBlind || g.isIncomplete) continue;
          if (g.isSubstitute) {
            const sname = (g.subName || "").trim();
            if (sname) {
              if (!subSlots.has(sname)) subSlots.set(sname, []);
              subSlots.get(sname).push([gi, g]);
            }
          }
        }

        for (const [sname, slotGames] of subSlots.entries()) {
          const snameLower = sname.toLowerCase();
          if (regularByName.has(snameLower)) {
            const regBowler = regularByName.get(snameLower);
            const regName = regBowler.user.name;
            const regS0 = (regBowler.stats && regBowler.stats[0]) || {};
            const [splitFirst, splitLast] = splitName(regName);
            const firstName = regS0.firstName || splitFirst;
            const lastName = regS0.lastName || splitLast;
            const bowlerId = regS0.bowler_id || "";
            const stat = buildWeekStat({
              match,
              week,
              teamId,
              teamName,
              bowlerName: regName,
              firstName,
              lastName,
              bowlerId,
              centerName,
              leagueName,
              leagueId,
              slotGames,
              statusCode,
              isSub: true,
            });
            if (!regularSubStats.has(regBowler)) {
              regularSubStats.set(regBowler, []);
            }
            regularSubStats.get(regBowler).push(stat);
          } else {
            let subKey = subByName.get(snameLower);
            let canonicalName;
            let firstName;
            let lastName;
            let bowlerId;
            if (subKey && activeSubs.has(subKey)) {
              const subRec = activeSubs.get(subKey);
              canonicalName = subRec.name;
              const [splitFirst, splitLast] = splitName(canonicalName);
              firstName = subRec.firstName || splitFirst;
              lastName = subRec.lastName || splitLast;
              bowlerId = subRec._id || "";
            } else {
              subKey = snameLower;
              canonicalName = sname;
              [firstName, lastName] = splitName(sname);
              bowlerId = "";
            }
            const stat = buildWeekStat({
              match,
              week,
              teamId,
              teamName,
              bowlerName: canonicalName,
              firstName,
              lastName,
              bowlerId,
              centerName,
              leagueName,
              leagueId,
              slotGames,
              statusCode,
              isSub: true,
            });
            if (!subStatsMap.has(subKey)) subStatsMap.set(subKey, []);
            subStatsMap.get(subKey).push(stat);
          }
        }

        // 2. Rostered games for bowlers who later dropped to the sub list
        const pb = player?.bowler;
        if (pb && typeof pb === "object") {
          const pbId = pb._id || "";
          const pbName = (pb.name || "").trim();
          if (!regularById.has(pbId) && !regularByName.has(pbName.toLowerCase())) {
            const subKey =
              subByOldId.get(pbId) || subByName.get(pbName.toLowerCase());
            if (subKey && activeSubs.has(subKey)) {
              const rosterSlots = [];
              for (let gi = 0; gi < gamesArr.length; gi++) {
                const g = gamesArr[gi];
                if (
                  g &&
                  !g.isSubstitute &&
                  !g.isBlind &&
                  !g.isIncomplete &&
                  !g.isVacant
                ) {
                  rosterSlots.push([gi, g]);
                }
              }
              if (rosterSlots.length > 0) {
                const subRec = activeSubs.get(subKey);
                const canonicalName = subRec.name;
                const [splitFirst, splitLast] = splitName(canonicalName);
                const firstName = subRec.firstName || splitFirst;
                const lastName = subRec.lastName || splitLast;
                const stat = buildWeekStat({
                  match,
                  week,
                  teamId,
                  teamName,
                  bowlerName: canonicalName,
                  firstName,
                  lastName,
                  bowlerId: subRec._id || pbId,
                  centerName,
                  leagueName,
                  leagueId,
                  slotGames: rosterSlots,
                  statusCode,
                  isSub: true,
                });
                if (!subStatsMap.has(subKey)) subStatsMap.set(subKey, []);
                subStatsMap.get(subKey).push(stat);
              }
            }
          }
        }
      }
    }
  }

  // Merge any missing sub weeks into existing regular bowlers
  for (const b of bowlers) {
    const extra = regularSubStats.get(b);
    if (!extra || extra.length === 0) continue;
    if (!Array.isArray(b.stats)) b.stats = [];
    const existingKeys = new Set(
      b.stats.map((s) => `${s.date || ""}\0${s.match || ""}`)
    );
    let added = false;
    for (const stat of extra) {
      const key = `${stat.date || ""}\0${stat.match || ""}`;
      if (!existingKeys.has(key)) {
        b.stats.push(stat);
        existingKeys.add(key);
        added = true;
      }
    }
    if (added) {
      sortStatsChronologically(b.stats);
      b.games = gamesFromStats(b.stats);
    }
  }

  // Append synthetic bowler records for subs with > 0 games
  if (subStatsMap.size > 0) {
    output("Substitutes");
  }
  let maxGameDate = leagueInfo.last_bowled || "";
  const sortedSubEntries = Array.from(subStatsMap.entries()).sort((a, b) =>
    compareStr(a[1][0].bowler.toLowerCase(), b[1][0].bowler.toLowerCase())
  );

  for (const [subKey, statsList] of sortedSubEntries) {
    sortStatsChronologically(statsList);
    const gamesList = gamesFromStats(statsList);
    if (gamesList.length === 0) continue;
    const subName = statsList[0].bowler;
    output("  " + subName);
    const subRec = activeSubs.get(subKey);
    if (subRec) {
      const expectedGames = subRec.gamesPlayed || 0;
      const expectedPins = subRec.totalPointsScored || 0;
      const actualPins = gamesList.reduce((sum, g) => sum + g, 0);
      if (gamesList.length !== expectedGames || actualPins !== expectedPins) {
        output(
          `    warning: reconstructed ${gamesList.length} games / ${actualPins} pins` +
            ` vs substitutes list ${expectedGames} games / ${expectedPins} pins`
        );
      }
    }
    const bowlerEntry = {
      user: { name: subName },
      team: { id: "", name: "Substitute" },
      isSub: true,
      gameCount: statsList[0].gameCount ?? 3,
      games: gamesList,
      stats: statsList,
    };
    bowlers.push(bowlerEntry);
    const lastDate = statsList[statsList.length - 1].date;
    if (lastDate > maxGameDate) {
      maxGameDate = lastDate;
    }
  }

  leagueInfo.last_bowled = maxGameDate;
  return leagueInfo;
}

function formatRetrievedTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `.${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

export async function getLeagueInfo({
  leagueId,
  centerId = "",
  maxTeams = 999,
  output = () => {},
  onProgress = () => {},
  signal,
}) {
  onProgress({ phase: "league", current: 0, total: 1, label: "Loading league info…" });
  const leagueResp = await fetchJson(
    `/fullLeagueInfoBowler?id=${encodeURIComponent(leagueId)}`,
    { signal }
  );
  const leagueInfo = leagueResp?.data;
  if (!leagueInfo) {
    throw new Error("LeaguePals returned empty league info");
  }

  const effectiveCenterId =
    centerId ||
    (typeof leagueInfo.center === "string"
      ? leagueInfo.center
      : leagueInfo.center?._id) ||
    leagueInfo.centerInfo?._id ||
    "";

  const teams = (leagueInfo.teams || []).slice(0, Math.max(1, maxTeams));
  let maxGameDate = "";
  leagueInfo.bowlers = [];

  for (let tIdx = 0; tIdx < teams.length; tIdx++) {
    const team = teams[tIdx];
    output(team.name);
    onProgress({
      phase: "teams",
      current: tIdx,
      total: teams.length,
      label: `Team ${tIdx + 1}/${teams.length}: ${team.name}`,
    });

    const teamInfo = await fetchJson(
      `/api/loadIndividualTeam?id=${encodeURIComponent(team._id)}&noPre=false`,
      { signal }
    );

    const roster = teamInfo?.data || [];
    for (let bIdx = 0; bIdx < roster.length; bIdx++) {
      const bowler = roster[bIdx];
      output("  " + bowler.name);
      onProgress({
        phase: "bowlers",
        current: tIdx + (bIdx + 1) / Math.max(1, roster.length),
        total: teams.length,
        label: `Team ${tIdx + 1}/${teams.length}: ${bowler.name}`,
      });

      const bowlerInfo = await fetchJson(
        `/my-leagues-stats?center=${encodeURIComponent(effectiveCenterId)}` +
          `&league=${encodeURIComponent(leagueId)}` +
          `&userid=${encodeURIComponent(bowler._id)}`,
        { signal }
      );
      if (!bowlerInfo?.data?.stats?.length) continue;
      bowlerInfo.data.team = { id: team._id, name: team.name };
      leagueInfo.bowlers.push(bowlerInfo.data);
      const lastDate = bowlerInfo.data.stats[bowlerInfo.data.stats.length - 1].date;
      if (lastDate > maxGameDate) {
        maxGameDate = lastDate;
      }
    }
  }

  leagueInfo.last_bowled = maxGameDate;

  onProgress({
    phase: "subs",
    current: teams.length,
    total: teams.length,
    label: "Loading substitutes & season scores…",
  });
  const subsData = await getLeagueSubstitutes(leagueId, { signal });
  const startStr =
    leagueInfo.dateStart || leagueInfo.seasons?.[0]?.dateStart || "";
  const endStr = leagueInfo.dateEnd || maxGameDate;
  if (startStr && endStr) {
    const minDateMs = parseDateToMs(startStr) - 86400 * 1000;
    let endMs = parseDateToMs(endStr);
    if (maxGameDate) {
      endMs = Math.max(endMs, parseDateToMs(maxGameDate));
    }
    const maxDateMs = endMs + 7 * 86400 * 1000;
    const recentMatches = await getRecentScores(
      leagueId,
      minDateMs,
      maxDateMs,
      0,
      { signal }
    );
    mergeSubsIntoLeague(leagueInfo, subsData, recentMatches, { output });
  }

  leagueInfo.retrieved = formatRetrievedTimestamp(new Date());
  onProgress({
    phase: "done",
    current: teams.length,
    total: teams.length,
    label: `Loaded ${leagueInfo.bowlers.length} bowlers`,
  });
  return leagueInfo;
}
