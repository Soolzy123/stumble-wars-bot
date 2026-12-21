import type { MapName } from "./config.js";

export type WarPoint = {
  id: number;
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

export let activeWar: War | null = null;
export const setupSessions = new Map<string, SetupSession>();
export const pointSessions = new Map<string, PointSession>();

export function setActiveWar(war: War | null) {
  activeWar = war;
}
