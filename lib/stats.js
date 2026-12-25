function compareStr(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function getBowlerName(bowlerInfo) {
  const stats = bowlerInfo?.stats || [];
  for (const stat of stats) {
    const first = (stat.firstName || "").trim();
    const last = (stat.lastName || "").trim();
    if (first || last) {
      return [last, first];
    }
  }

  const fullName = (bowlerInfo?.user?.name || "").trim();
  if (!fullName) return ["", ""];
  const match = fullName.match(/^(.*\S)\s+(\S+)$/);
  if (match) {
    return [match[2], match[1]];
  }
  return ["", fullName];
}

export function getBowlerTotals(bowlerInfo) {
  let pins = 0;
  let games = 0;
  if (bowlerInfo && bowlerInfo.games !== undefined && bowlerInfo.games !== null) {
    for (const g of bowlerInfo.games) {
      pins += g;
    }
    games = bowlerInfo.games.length;
  } else {
    for (const stat of bowlerInfo?.stats || []) {
      const gameCount = stat.gameCount ?? 3;
      for (let i = 1; i <= gameCount; i++) {
        if (stat[`status${i}`]) {
          pins += stat[`game${i}`] ?? 0;
          games += 1;
        }
      }
    }
  }
  const average = games > 0 ? Math.trunc(pins / games) : 0;
  return { pins, games, average };
}

export function extractStats(leagueInfo) {
  const rows = [];
  for (const bowlerInfo of leagueInfo?.bowlers || []) {
    const [last, first] = getBowlerName(bowlerInfo);
    const { pins, games, average } = getBowlerTotals(bowlerInfo);
    rows.push({ last, first, pins, games, average });
  }
  rows.sort(
    (a, b) =>
      compareStr(a.last.toLowerCase(), b.last.toLowerCase()) ||
      compareStr(a.first.toLowerCase(), b.first.toLowerCase())
  );
  return rows;
}

function escapeCsvField(value) {
  const str = String(value ?? "");
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatStatsCsv(leagueInfo) {
  const lines = ["Last,First,Pins,Games,Average"];
  for (const row of extractStats(leagueInfo)) {
    lines.push(
      [row.last, row.first, row.pins, row.games, row.average]
        .map(escapeCsvField)
        .join(",")
    );
  }
  return lines.join("\n");
}

export function formatSubsReport(leagueInfo) {
  const entries = [];
  for (const bowlerInfo of leagueInfo?.bowlers || []) {
    const bowlerTeam = bowlerInfo.team?.name || "";
    const isSubBowler = Boolean(
      bowlerInfo.isSub || bowlerTeam === "Substitute"
    );
    const bowlerStats = bowlerInfo.stats || [];
    const subStats = isSubBowler
      ? bowlerStats
      : bowlerStats.filter((s) => s.isSub);
    if (subStats.length === 0) continue;

    const [last, first] = getBowlerName(bowlerInfo);
    const name = (bowlerInfo.user?.name || "").trim();
    const { games, average } = getBowlerTotals(bowlerInfo);
    const gameLabel = games === 1 ? "game" : "games";
    const baseHeader =
      !isSubBowler && bowlerTeam ? `${name} (rostered: ${bowlerTeam})` : name;
    const header = `${baseHeader} — avg ${average}, ${games} ${gameLabel}`;

    const allStatsSorted = [...bowlerStats].sort(
      (a, b) =>
        (a.week ?? 0) - (b.week ?? 0) || compareStr(a.date || "", b.date || "")
    );
    const weekDetails = new Map();
    let priorPins = 0;
    let priorGames = 0;
    for (const s of allStatsSorted) {
      const gameCount = s.gameCount ?? 3;
      const weekGames = [];
      let weekPins = 0;
      for (let i = 1; i <= gameCount; i++) {
        if (s[`status${i}`]) {
          const score = s[`game${i}`] ?? 0;
          weekGames.push(score);
          weekPins += score;
        }
      }
      let enteringAvg = 0;
      if (typeof s.average === "number" && s.average > 0) {
        enteringAvg = Math.trunc(s.average);
      } else if (priorGames > 0) {
        enteringAvg = Math.trunc(priorPins / priorGames);
      } else if (weekGames.length > 0) {
        enteringAvg = Math.trunc(weekPins / weekGames.length);
      }
      weekDetails.set(s, { enteringAvg, weekGames });
      priorPins += weekPins;
      priorGames += weekGames.length;
    }

    const subStatsSorted = [...subStats].sort(
      (a, b) =>
        (a.week ?? 0) - (b.week ?? 0) || compareStr(a.date || "", b.date || "")
    );
    entries.push({
      sortLast: last.toLowerCase(),
      sortFirst: first.toLowerCase(),
      header,
      subStats: subStatsSorted,
      weekDetails,
    });
  }

  if (entries.length === 0) {
    return "  (no substitutes found)";
  }

  entries.sort(
    (a, b) =>
      compareStr(a.sortLast, b.sortLast) || compareStr(a.sortFirst, b.sortFirst)
  );

  const lines = [];
  for (const entry of entries) {
    lines.push(entry.header);
    for (const s of entry.subStats) {
      const week = s.week ?? "";
      const date = s.date || "";
      const team = s.team || "(unknown team)";
      const details = entry.weekDetails.get(s);
      const scoresSuffix =
        details && details.weekGames.length > 0
          ? ` — ${details.enteringAvg}: ${details.weekGames.join(", ")}`
          : "";
      if (date) {
        lines.push(`  Week ${week} (${date}): ${team}${scoresSuffix}`);
      } else {
        lines.push(`  Week ${week}: ${team}${scoresSuffix}`);
      }
    }
  }
  return lines.join("\n");
}
