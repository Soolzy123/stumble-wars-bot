import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { MAPS, type MapName } from "./config.js";
import { country } from "./countries.js";

export type WarPoint = {
  id: string;
  side: "own" | "opponent";
  player: string | null;
  map: MapName;
  ownScore: number;
  opponentScore: number;
  createdAt: number;
};

export type War = {
  ownCountry: string;
  opponentCountry: string;
  ownScore: number;
  opponentScore: number;
  points: WarPoint[];
  controlMessageId: string;
  codiciMessageId: string;
  controlChannelId: string;
  codiciChannelId: string;
  published: boolean;
};

export type SetupSession = {
  step: "own" | "opponent";
  ownCountry?: string;
  page: number;
};

export type PointSession = {
  side?: "own" | "opponent";
  player?: string | null;
};

const dataPath = resolve(process.cwd(), "data", "war.json");

export let activeWar: War | null = null;
export const setupSessions = new Map<string, SetupSession>();
export const pointSessions = new Map<string, PointSession>();

export function setActiveWar(war: War | null) {
  activeWar = war;
}

let warSaveQueue: Promise<void> = Promise.resolve();

export function saveActiveWar(): Promise<void> {
  const operation = warSaveQueue.then(async () => {
    await mkdir(dirname(dataPath), { recursive: true });
    const temporaryPath = `${dataPath}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(activeWar, null, 2), "utf8");
    await rename(temporaryPath, dataPath);
  });
  warSaveQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

export async function loadActiveWar(): Promise<void> {
  try {
    const raw = await readFile(dataPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null) {
      activeWar = null;
      return;
    }
    if (typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Invalid war data: expected an object.");
    }

    const value = parsed as Partial<War>;
    const requiredStrings = [
      value.ownCountry,
      value.opponentCountry,
      value.controlMessageId,
      value.codiciMessageId,
      value.controlChannelId,
      value.codiciChannelId,
    ];
    if (
      requiredStrings.some(item => typeof item !== "string" || !item) ||
      !country(value.ownCountry ?? "") ||
      !country(value.opponentCountry ?? "") ||
      value.ownCountry === value.opponentCountry ||
      !Array.isArray(value.points) ||
      typeof value.published !== "boolean"
    ) {
      throw new Error("Invalid war data: required fields are missing.");
    }

    const points: WarPoint[] = [];
    for (const item of value.points) {
      if (!item || typeof item !== "object") continue;
      const point = item as Partial<WarPoint>;
      if (
        typeof point.id !== "string" ||
        !point.id ||
        (point.side !== "own" && point.side !== "opponent") ||
        typeof point.map !== "string" ||
        !MAPS.includes(point.map as MapName) ||
        (point.player !== null && typeof point.player !== "string") ||
        typeof point.createdAt !== "number" ||
        !Number.isFinite(point.createdAt)
      ) continue;
      points.push({
        id: point.id,
        side: point.side,
        player: point.player,
        map: point.map as MapName,
        ownScore: 0,
        opponentScore: 0,
        createdAt: point.createdAt,
      });
    }

    activeWar = {
      ownCountry: value.ownCountry!,
      opponentCountry: value.opponentCountry!,
      ownScore: points.filter(point => point.side === "own").length,
      opponentScore: points.filter(point => point.side === "opponent").length,
      points,
      controlMessageId: value.controlMessageId!,
      codiciMessageId: value.codiciMessageId!,
      controlChannelId: value.controlChannelId!,
      codiciChannelId: value.codiciChannelId!,
      published: value.published,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    activeWar = null;
  }
}
