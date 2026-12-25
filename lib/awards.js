const USBC_RULES = [
  {
    org: "USBC",
    name: "75 over game",
    type: "relative",
    min_games: 0,
    unit: "game",
    score_value: 75,
  },
  {
    org: "USBC",
    name: "100 over game",
    type: "relative",
    min_games: 12,
    unit: "game",
    score_value: 100,
  },
  {
    org: "USBC",
    name: "150 over series",
    type: "relative",
    min_games: 12,
    unit: "series",
    score_value: 150,
  },
  {
    org: "USBC",
    name: "200 over series",
    type: "relative",
    min_games: 12,
    unit: "series",
    score_value: 200,
  },
];

const IGBO_RULES = [
  {
    org: "IGBO",
    name: "triplicate",
    type: "triplicate",
    unit: "series",
    min_games: 0,
  },
  {
    org: "IGBO",
    name: "50 over game < 140",
    type: "relative",
    avg_ceiling: 140,
    unit: "game",
    score_value: 50,
  },
  {
    org: "IGBO",
    name: "75 over game",
    type: "relative",
    unit: "game",
    score_value: 75,
  },
  {
    org: "IGBO",
    name: "100 over game",
    type: "relative",
    unit: "game",
    score_value: 100,
  },
  {
    org: "IGBO",
    name: "500 series < 140",
    type: "absolute",
    avg_ceiling: 140,
    unit: "series",
    score_value: 500,
  },
  {
    org: "IGBO",
    name: "600 series < 175",
    type: "absolute",
    avg_ceiling: 175,
    unit: "series",
    score_value: 600,
  },
  {
    org: "IGBO",
    name: "700 series",
    type: "absolute",
    unit: "series",
    score_value: 700,
  },
];

export function getAwardTeam(bowlerInfo, stat) {
  const bowlerTeam = bowlerInfo.team?.name || "";
  const statTeam = stat.team || "";
  const isSub = Boolean(
    bowlerInfo.isSub || bowlerTeam === "Substitute" || stat.isSub
  );
  if (isSub) {
    if (statTeam && statTeam !== "Substitute") {
      return `Substitute (${statTeam})`;
    }
    return "Substitute";
  }
  return statTeam || bowlerTeam;
}

export function formatShortDate(dateStr) {
  if (!dateStr) return "";
  const parts = dateStr.slice(0, 10).split("-");
  if (parts.length === 3) {
    return `${parts[1]}/${parts[2]}`;
  }
  return dateStr;
}

function ruleMatchesGame(rule, stat, score, games) {
  const scoreValue = rule.score_value ?? 0;
  const avgCeiling = rule.avg_ceiling ?? 301;
  const minGames = rule.min_games ?? 0;
  const awardType = rule.type ?? "absolute";

  if (games < minGames || stat.average >= avgCeiling) return false;
  if (awardType === "absolute") return score >= scoreValue;
  if (awardType === "relative") return score - stat.average >= scoreValue;
  return false;
}

function ruleMatchesSeries(rule, stat, games) {
  const scoreValue = rule.score_value ?? 0;
  const avgCeiling = rule.avg_ceiling ?? 301;
  const minGames = rule.min_games ?? 0;
  const awardType = rule.type ?? "absolute";

  if (games < minGames || stat.average >= avgCeiling) return false;
  if (awardType === "absolute") return stat.scratchPins >= scoreValue;
  if (awardType === "relative") return stat.scratchPins - stat.average * 3 >= scoreValue;
  if (awardType === "triplicate") {
    return stat.game1 === stat.game2 && stat.game2 === stat.game3;
  }
  return false;
}

export function checkBowlerAwards(rules, bowlerInfo, emit) {
  const bname = bowlerInfo.user.name;

  const gameRules = rules
    .filter((r) => (r.unit ?? "game") === "game")
    .sort((a, b) => (b.score_value ?? 0) - (a.score_value ?? 0));

  const scoreSeriesRules = rules
    .filter((r) => r.unit === "series" && r.type !== "triplicate")
    .sort((a, b) => (b.score_value ?? 0) - (a.score_value ?? 0));

  const triplicateRules = rules.filter(
    (r) => r.unit === "series" && r.type === "triplicate"
  );

  if (scoreSeriesRules.length > 0 || triplicateRules.length > 0) {
    let games = 0;
    for (const stat of bowlerInfo.stats || []) {
      const team = getAwardTeam(bowlerInfo, stat);
      const shortDate = formatShortDate(stat.date || "");

      if (stat.status1 === "R" && stat.status2 === "R" && stat.status3 === "R") {
        // A given series is only eligible for the single highest tiered series award
        for (const rule of scoreSeriesRules) {
          if (ruleMatchesSeries(rule, stat, games)) {
            const record = {
              org: rule.org,
              award: rule.name,
              bowler: bname,
              team,
              week: stat.week,
              date: shortDate,
              average: stat.average,
              series: stat.scratchPins,
            };
            if (rule.type === "relative") {
              record["series over"] = rule.score_value ?? 0;
            }
            emit(record);
            break;
          }
        }

        for (const rule of triplicateRules) {
          if (ruleMatchesSeries(rule, stat, games)) {
            emit({
              org: rule.org,
              award: rule.name,
              triplicate: stat.game1,
              bowler: bname,
              team,
              week: stat.week,
              date: shortDate,
            });
          }
        }
      }

      if (stat.status1 === "R") games += 1;
      if (stat.status2 === "R") games += 1;
      if (stat.status3 === "R") games += 1;
    }
  }

  if (gameRules.length > 0) {
    let games = 0;
    for (const stat of bowlerInfo.stats || []) {
      const team = getAwardTeam(bowlerInfo, stat);
      const shortDate = formatShortDate(stat.date || "");
      const gameEntries = [
        [stat.game1, stat.status1],
        [stat.game2, stat.status2],
        [stat.game3, stat.status3],
      ];
      for (const [score, status] of gameEntries) {
        if (status !== "R") continue;
        // A given game is only eligible for the single highest award it qualifies for
        for (const rule of gameRules) {
          if (ruleMatchesGame(rule, stat, score, games)) {
            emit({
              org: rule.org,
              award: rule.name,
              bowler: bname,
              team,
              week: stat.week,
              date: shortDate,
              average: stat.average,
              game: score,
            });
            break;
          }
        }
        games += 1;
      }
    }
  }
}

export function calculateLeagueAwards(leagueInfo, org = "USBC") {
  const rules = org === "USBC" ? USBC_RULES : org === "IGBO" ? IGBO_RULES : [];
  const collected = [];
  const emit = (record) => collected.push(record);

  for (const bowlerInfo of leagueInfo?.bowlers || []) {
    checkBowlerAwards(rules, bowlerInfo, emit);
  }

  collected.sort((a, b) => (a.week ?? 0) - (b.week ?? 0));

  // Suppress further occurrences after a given bowler/award combo has been emitted
  const seen = new Set();
  const deduped = [];
  for (const record of collected) {
    const key = `${(record.bowler || "").trim().toLowerCase()}\0${record.award}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(record);
  }

  return deduped;
}

function pickWeekDate(records) {
  const counts = new Map();
  for (const r of records) {
    if (!r.date) continue;
    counts.set(r.date, (counts.get(r.date) || 0) + 1);
  }
  let bestDate = "";
  let bestCount = 0;
  for (const [date, count] of counts.entries()) {
    if (count > bestCount) {
      bestDate = date;
      bestCount = count;
    }
  }
  return bestDate;
}

function formatAwardEntry(record) {
  const who = record.team ? `${record.bowler} (${record.team})` : record.bowler;
  if (record.triplicate !== undefined) {
    return `   - ${who} triplicate = ${record.triplicate}`;
  }
  if (record.game !== undefined) {
    return `   - ${who} average = ${record.average}, game = ${record.game}`;
  }
  if (record.series !== undefined) {
    return `   - ${who} average = ${record.average}, series = ${record.series}`;
  }
  return `   - ${who}`;
}

export function formatLeagueAwards(leagueInfo, org = "USBC") {
  const rules = org === "USBC" ? USBC_RULES : org === "IGBO" ? IGBO_RULES : [];
  const ruleOrder = new Map(rules.map((r, idx) => [r.name, idx]));
  const awards = calculateLeagueAwards(leagueInfo, org);
  if (awards.length === 0) return [];

  const byWeek = new Map();
  for (const record of awards) {
    const week = record.week ?? 0;
    if (!byWeek.has(week)) byWeek.set(week, []);
    byWeek.get(week).push(record);
  }

  const lines = [];
  const weeks = Array.from(byWeek.keys()).sort((a, b) => a - b);

  weeks.forEach((week, weekIdx) => {
    if (weekIdx > 0) lines.push("");
    const weekRecords = byWeek.get(week);
    const weekDate = pickWeekDate(weekRecords);
    lines.push(weekDate ? `week ${week} - ${weekDate}` : `week ${week}`);

    const byAward = new Map();
    for (const record of weekRecords) {
      if (!byAward.has(record.award)) byAward.set(record.award, []);
      byAward.get(record.award).push(record);
    }

    const awardNames = Array.from(byAward.keys()).sort(
      (a, b) => (ruleOrder.get(a) ?? 999) - (ruleOrder.get(b) ?? 999)
    );

    for (const awardName of awardNames) {
      lines.push(`- ${awardName}`);
      for (const record of byAward.get(awardName)) {
        lines.push(formatAwardEntry(record));
      }
    }
  });

  return lines;
}
