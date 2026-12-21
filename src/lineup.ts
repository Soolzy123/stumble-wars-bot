import { mkdir, readFile, writeFile } from "node:fs/promises";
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
    const parsed = JSON.parse(raw) as Partial<LineupData>;
    lineupData = {
      messageId: typeof parsed.messageId === "string" ? parsed.messageId : null,
      players: parsed.players && typeof parsed.players === "object" ? parsed.players : {},
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await saveLineup();
  }
}

export async function saveLineup(): Promise<void> {
  await mkdir(dirname(dataPath), { recursive: true });
  await writeFile(dataPath, JSON.stringify(lineupData, null, 2), "utf8");
}
