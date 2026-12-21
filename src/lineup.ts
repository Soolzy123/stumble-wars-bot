import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export type LineupPlayer = {
  nickname: string;
  discordTag: string;
};

export type LineupData = {
  messageId: string | null;
  players: Record<string, LineupPlayer>;
};

const dataPath = resolve(process.cwd(), "data", "lineup.json");

export let lineupData: LineupData = { messageId: null, players: {} };

export async function loadLineup(): Promise<void> {
  try {
    const raw = await readFile(dataPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Invalid lineup data: expected an object.");
    }

    const candidate = parsed as Partial<LineupData>;
    const players: LineupData["players"] = {};
    if (candidate.players && typeof candidate.players === "object" && !Array.isArray(candidate.players)) {
      for (const [userId, value] of Object.entries(candidate.players)) {
        if (!value || typeof value !== "object") continue;
        const player = value as Partial<LineupPlayer>;
        if (typeof player.nickname !== "string" || !player.nickname.trim() || player.nickname.length > 32) continue;
        players[userId] = {
          nickname: player.nickname.trim(),
          discordTag: typeof player.discordTag === "string" ? player.discordTag : "Unknown",
        };
      }
    }

    lineupData = {
      messageId: typeof candidate.messageId === "string" ? candidate.messageId : null,
      players,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await saveLineup();
  }
}

// Serialize lineup changes so simultaneous registrations cannot overwrite each other.
let lineupQueue: Promise<void> = Promise.resolve();

export function withLineupLock<T>(task: () => Promise<T>): Promise<T> {
  const result = lineupQueue.then(task, task);
  lineupQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function saveLineup(): Promise<void> {
  await mkdir(dirname(dataPath), { recursive: true });
  const temporaryPath = `${dataPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, JSON.stringify(lineupData, null, 2), "utf8");
  await rename(temporaryPath, dataPath);
}
