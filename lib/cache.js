const DB_NAME = "lpassist";
const DB_VERSION = 1;
const STORE_LEAGUES = "leagues";

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_LEAGUES)) {
        db.createObjectStore(STORE_LEAGUES, { keyPath: "_id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function summarizeLeague(leagueInfo) {
  const centerName =
    leagueInfo.centerInfo?.centerName ||
    leagueInfo.bowlers?.[0]?.stats?.[0]?.center ||
    "";
  const centerId =
    (typeof leagueInfo.center === "string" ? leagueInfo.center : leagueInfo.center?._id) ||
    leagueInfo.centerInfo?._id ||
    "";
  const dateStart =
    leagueInfo.dateStart ||
    leagueInfo.seasons?.[0]?.dateStart ||
    "";

  return {
    league_id: leagueInfo._id,
    league_name: leagueInfo.name || leagueInfo._id,
    center_id: centerId,
    center_name: centerName,
    date_start: dateStart,
    retrieved: leagueInfo.retrieved || "",
    last_bowled: leagueInfo.last_bowled || "",
    bowler_count: Array.isArray(leagueInfo.bowlers) ? leagueInfo.bowlers.length : 0,
    cached: true,
  };
}

export async function saveLeague(leagueInfo) {
  if (!leagueInfo || !leagueInfo._id) {
    throw new Error("Invalid league data: missing _id");
  }
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LEAGUES, "readwrite");
    tx.objectStore(STORE_LEAGUES).put(leagueInfo);
    tx.oncomplete = () => resolve(summarizeLeague(leagueInfo));
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLeague(leagueId) {
  if (!leagueId) return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LEAGUES, "readonly");
    const req = tx.objectStore(STORE_LEAGUES).get(leagueId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function listCachedLeagues() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LEAGUES, "readonly");
    const req = tx.objectStore(STORE_LEAGUES).getAll();
    req.onsuccess = () => {
      const items = (req.result || []).map(summarizeLeague);
      items.sort((a, b) => {
        const da = a.date_start || "";
        const dbDate = b.date_start || "";
        if (da !== dbDate) return da < dbDate ? 1 : -1;
        return a.league_name.localeCompare(b.league_name);
      });
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteLeague(leagueId) {
  if (!leagueId) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LEAGUES, "readwrite");
    tx.objectStore(STORE_LEAGUES).delete(leagueId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
