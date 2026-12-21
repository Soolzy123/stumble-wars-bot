import "dotenv/config";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

function idList(name: string): string[] {
  return (process.env[name] ?? "").split(",").map(x => x.trim()).filter(Boolean);
}

let mapEmojis: Record<string, string> = {};
try {
  mapEmojis = JSON.parse(process.env.MAP_EMOJIS || "{}") as Record<string, string>;
} catch {
  throw new Error("MAP_EMOJIS must be valid JSON.");
}

export const config = {
  token: required("DISCORD_TOKEN"),
  clientId: required("CLIENT_ID"),
  guildId: required("GUILD_ID"),
  channels: {
    control: required("CONTROL_CHANNEL_ID"),
    codici: required("CODICI_CHANNEL_ID"),
    publish: required("PUBLISH_CHANNEL_ID"),
  },
  roleIds: {
    organizer: idList("ORGANIZER_ROLE_IDS"),
    admin: idList("ADMIN_ROLE_IDS"),
    owner: idList("OWNER_ROLE_IDS"),
    vs: required("VS_ROLE_ID"),
  },
  players: (process.env.PLAYERS ?? "").split(",").map(x => x.trim()).filter(Boolean),
  mapEmojis,
};

export const MAPS = [
  "SM_OverUnder",
  "SM_PaintSplash",
  "SM_SpinGoRound",
  "SM_BD",
  "SM_BotBash",
  "laser",
  "cove01",
  "CannonClimb",
  "sm_lavaland",
  "SM_SuperSlide",
  "Jungle",
  "LavaRush",
  "LostTemple",
] as const;

export type MapName = typeof MAPS[number];
