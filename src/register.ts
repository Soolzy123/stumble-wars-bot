import { REST, Routes, SlashCommandBuilder } from "discord.js";
import { config } from "./config.js";

const command = new SlashCommandBuilder()
  .setName("startwar")
  .setDescription("Avvia una nuova Clan War")
  .addStringOption(option =>
    option.setName("own")
      .setDescription("La tua selection")
      .setRequired(true)
      .setAutocomplete(true)
  )
  .addStringOption(option =>
    option.setName("opponent")
      .setDescription("La selection avversaria")
      .setRequired(true)
      .setAutocomplete(true)
  )
  .toJSON();

const rest = new REST({ version: "10" }).setToken(config.token);

await rest.put(
  Routes.applicationGuildCommands(config.clientId, config.guildId),
  { body: [command] },
);

console.log("Slash command /startwar registered.");
