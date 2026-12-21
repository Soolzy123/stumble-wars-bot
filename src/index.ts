import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  ModalBuilder,
  Partials,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  escapeMarkdown,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Interaction,
  type StringSelectMenuInteraction,
  type TextChannel,
} from "discord.js";
import { randomUUID } from "node:crypto";
import { config, MAPS, type MapName } from "./config.js";
import { COUNTRIES, country } from "./countries.js";
import { activeWar, loadActiveWar, pointSessions, saveActiveWar, setActiveWar, type War, type WarPoint } from "./state.js";
import { lineupData, loadLineup, saveLineup, withLineupLock } from "./lineup.js";

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.DirectMessages, GatewayIntentBits.MessageContent], partials: [Partials.Channel] });
const publishingWars = new Set<string>();
let warStartInProgress = false;

async function isManagerMessage(message: import("discord.js").Message): Promise<boolean> {
  if (!message.guild) return false;
  const member = await message.guild.members.fetch(message.author.id);
  const allowed = [...config.roleIds.organizer, ...config.roleIds.admin, ...config.roleIds.owner];
  return allowed.some(id => member.roles.cache.has(id));
}

function isUnknownMessageError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { code?: number | string; rawError?: { code?: number | string } };
  return Number(value.code ?? value.rawError?.code) === 10008;
}

async function updateLineup(createIfMissing = false) {
  const channel = await client.channels.fetch(config.channels.codici) as TextChannel | null;
  if (!channel?.isTextBased()) throw new Error("Il canale Line Up non è disponibile o non è accessibile.");

  const players = Object.entries(lineupData.players)
    .sort((a, b) => a[1].nickname.localeCompare(b[1].nickname, undefined, { sensitivity: "base" }));

  // The roster message must not exist while the lineup is empty.
  if (players.length === 0) {
    if (lineupData.messageId) {
      try {
        const existing = await channel.messages.fetch(lineupData.messageId);
        await existing.delete();
      } catch (error) {
        if (!isUnknownMessageError(error)) throw error;
      }
      lineupData.messageId = null;
      await saveLineup();
    }
    return;
  }
  const selectedCountry = activeWar ? country(activeWar.ownCountry) : null;
  const title = selectedCountry
    ? `${selectedCountry.flag} ${selectedCountry.name} • VS LINE UP`
    : "🏆 STUMBLE WARS • VS LINE UP";
  const rosterLines = players.map(([, player], index) =>
    `**${String(index + 1).padStart(2, "0")}**　${escapeMarkdown(player.nickname)}`
  );
  const rosterFields = rosterLines.length
    ? Array.from({ length: Math.ceil(rosterLines.length / 15) }, (_, index) => ({
        name: index === 0 ? `👥 GIOCATORI • ${players.length}` : "CONTINUA",
        value: rosterLines.slice(index * 15, (index + 1) * 15).join("\n"),
        inline: true,
      }))
    : [{ name: "👥 GIOCATORI • 0", value: "_Nessun giocatore registrato._\n_There are no registered players yet._" }];

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(title)
    .setDescription("**PLAYER ROSTER**\nLa formazione ufficiale dei giocatori VS.")
    .addFields(rosterFields)
    .setFooter({ text: "STUMBLE WARS  •  Line Up aggiornata automaticamente" })
    .setTimestamp();

  // Keep one persistent roster message. Only recreate it when Discord confirms it no longer exists.
  if (lineupData.messageId) {
    try {
      const existing = await channel.messages.fetch(lineupData.messageId);
      await existing.edit({ content: null, embeds: [embed] });
      return;
    } catch (error) {
      if (!isUnknownMessageError(error)) throw error;
      lineupData.messageId = null;
      await saveLineup();
    }
  }

  if (!createIfMissing) return;

  const created = await channel.send({ embeds: [embed] });
  lineupData.messageId = created.id;
  await saveLineup();
}

async function isManager(interaction: Interaction): Promise<boolean> {
  if (!interaction.inGuild()) return false;
  const ids = [...config.roleIds.organizer, ...config.roleIds.admin, ...config.roleIds.owner];
  if (!ids.length) return false;
  const member = await interaction.guild!.members.fetch(interaction.user.id);
  return ids.some(id => member.roles.cache.has(id));
}

function customEmoji(map: string): { name: string; id: string } | undefined {
  const raw = config.mapEmojis[map];
  if (!raw) return undefined;
  const match = raw.match(/^(?:<:)?([a-zA-Z0-9_]{2,32}):(\d{17,20})(?:>)?$/);
  return match ? { name: match[1], id: match[2] } : undefined;
}

function mapEmoji(map: string): string {
  const emoji = customEmoji(map);
  return emoji ? `<:${emoji.name}:${emoji.id}>` : "🗺️";
}

function scores(points: WarPoint[]) {
  let own = 0;
  let opponent = 0;
  return points.map(point => {
    if (point.side === "own") own++;
    else opponent++;
    return { ...point, ownScore: own, opponentScore: opponent };
  });
}

function panelEmbed(war: War) {
  const own = country(war.ownCountry)!;
  const opponent = country(war.opponentCountry)!;
  const history = scores(war.points).map((p, i) =>
    `**${i + 1}.** ${p.side === "own" ? own.flag + " " + escapeMarkdown(p.player ?? "Giocatore") : opponent.flag + " Avversari"} — **${p.ownScore}-${p.opponentScore}** · ${mapEmoji(p.map)} \`${p.map}\``
  );
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("⚔️ CLAN WAR")
    .setDescription(`${own.flag} **${own.name}**  vs  ${opponent.flag} **${opponent.name}**\n\n## ${war.ownScore} - ${war.opponentScore}\n\n${history.length ? history.join("\n") : "_Nessun punto registrato._"}`)
    .setFooter({ text: "Pannello di gestione • Salvataggio automatico attivo" });
}

function controlRows(disabled = false) {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("war:add").setLabel("Add Point").setEmoji("➕").setStyle(ButtonStyle.Success).setDisabled(disabled),
      new ButtonBuilder().setCustomId("war:edit").setLabel("Edit Point").setEmoji("✏️").setStyle(ButtonStyle.Primary).setDisabled(disabled),
      new ButtonBuilder().setCustomId("war:remove").setLabel("Remove Point").setEmoji("➖").setStyle(ButtonStyle.Danger).setDisabled(disabled),
      new ButtonBuilder().setCustomId("war:publish").setLabel("Publish War").setEmoji("📢").setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    ),
  ];
}

async function updatePanel() {
  if (!activeWar) return;
  const channel = await client.channels.fetch(activeWar.controlChannelId) as TextChannel | null;
  if (!channel?.isTextBased()) throw new Error("Il canale del pannello War non è disponibile.");
  try {
    const message = await channel.messages.fetch(activeWar.controlMessageId);
    await message.edit({ embeds: [panelEmbed(activeWar)], components: controlRows(activeWar.published) });
  } catch (error) {
    if (!isUnknownMessageError(error)) throw error;
    const recreated = await channel.send({ embeds: [panelEmbed(activeWar)], components: controlRows(activeWar.published) });
    activeWar.controlMessageId = recreated.id;
    await saveActiveWar();
  }
  await updateCodici();
}
async function updateCodici() {
  if (!activeWar) return;
  const channel = await client.channels.fetch(activeWar.codiciChannelId) as TextChannel | null;
  if (!channel?.isTextBased()) throw new Error("Il canale Codici VS non è disponibile.");
  const own = country(activeWar.ownCountry)!;
  const playerTotals = new Map<string, number>();
  for (const point of activeWar.points) {
    if (point.side === "own" && point.player) playerTotals.set(point.player, (playerTotals.get(point.player) ?? 0) + 1);
  }
  const max = Math.max(0, ...playerTotals.values());
  const scoreById = new Map(scores(activeWar.points).map(point => [point.id, point]));
  const lines = [...playerTotals.entries()].map(([player, total]) => {
    const crown = total === max && max > 0 ? " 👑" : "";
    const results = activeWar!.points.filter(p => p.side === "own" && p.player === player)
      .map(p => {
        const score = scoreById.get(p.id)!;
        return `${score.ownScore}-${score.opponentScore} ${p.map}`;
      }).join(", ");
    return `**${escapeMarkdown(player)}${crown}:** ${results}`;
  });
  const content = `## ${own.flag} ${own.name} — Codici VS
${lines.length ? lines.join("\n") : "_Nessun punto della tua selection._"}`;
  try {
    const message = await channel.messages.fetch(activeWar.codiciMessageId);
    await message.edit({ content, allowedMentions: { parse: [] } });
  } catch (error) {
    if (!isUnknownMessageError(error)) throw error;
    const recreated = await channel.send({ content, allowedMentions: { parse: [] } });
    activeWar.codiciMessageId = recreated.id;
    await saveActiveWar();
  }
}

async function showMapMenu(interaction: Interaction, userId: string) {
  const menu = new StringSelectMenuBuilder().setCustomId("point:map").setPlaceholder("Seleziona la mappa")
    .addOptions(MAPS.map(map => ({ label: map, value: map, emoji: customEmoji(map) })));
  const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
  if (interaction.isRepliable()) {
    const payload = { content: "Scegli la mappa del punto:", components: [row], ephemeral: true };
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
    else await interaction.reply(payload);
  }
}

async function startWar(interaction: ChatInputCommandInteraction) {
  if (warStartInProgress) {
    await interaction.reply({ content: "Un'altra War è già in fase di avvio. Attendi qualche secondo.", ephemeral: true });
    return;
  }
  warStartInProgress = true;
  try {
  if (!(await isManager(interaction))) {
    await interaction.reply({ content: "Non hai il ruolo necessario per avviare una War.", ephemeral: true });
    return;
  }
  if (activeWar && !activeWar.published) {
    await interaction.reply({ content: "C'è già una War attiva. Pubblicala prima di avviarne un'altra.", ephemeral: true });
    return;
  }

  const ownCountry = interaction.options.getString("own", true);
  const opponentCountry = interaction.options.getString("opponent", true);
  if (ownCountry === opponentCountry) {
    await interaction.reply({ content: "Le due selection devono essere diverse. Riprova /startwar.", ephemeral: true });
    return;
  }
  if (!country(ownCountry) || !country(opponentCountry)) {
    await interaction.reply({ content: "Una delle due selection non è valida. Seleziona i paesi dai suggerimenti di /startwar.", ephemeral: true });
    return;
  }

  const controlChannel = await client.channels.fetch(config.channels.control) as TextChannel | null;
  const codiciChannel = await client.channels.fetch(config.channels.codici) as TextChannel | null;
  if (!controlChannel?.isTextBased() || !codiciChannel?.isTextBased()) {
    await interaction.reply({ content: "Controlla gli ID dei canali nel file .env.", ephemeral: true });
    return;
  }

  const war: War = {
    ownCountry,
    opponentCountry,
    ownScore: 0,
    opponentScore: 0,
    points: [],
    controlMessageId: "",
    codiciMessageId: "",
    controlChannelId: controlChannel.id,
    codiciChannelId: codiciChannel.id,
    published: false,
  };
  const panel = await controlChannel.send({ embeds: [panelEmbed(war)], components: controlRows() });
  war.controlMessageId = panel.id;
  let codici: import("discord.js").Message;
  try {
    codici = await codiciChannel.send({ content: `## ${country(war.ownCountry)!.flag} ${country(war.ownCountry)!.name} — Codici VS
_Nessun punto registrato._` });
  } catch (error) {
    await panel.delete().catch(() => undefined);
    throw error;
  }
  war.codiciMessageId = codici.id;
  setActiveWar(war);
  try {
    await saveActiveWar();
  } catch (error) {
    setActiveWar(null);
    await saveActiveWar().catch(() => undefined);
    await Promise.all([panel.delete().catch(() => undefined), codici.delete().catch(() => undefined)]);
    throw error;
  }
  let lineupWarning = false;
  try {
    await withLineupLock(() => updateLineup(true));
  } catch (error) {
    lineupWarning = true;
    console.error("War started, but the VS lineup could not be refreshed:", error);
  }
  await interaction.reply({
    content: lineupWarning
      ? "✅ War avviata, ma non sono riuscito ad aggiornare la Line Up. Il pannello War è attivo: controlla i permessi del bot in #codici-vs."
      : "✅ War avviata! Il pannello è stato pubblicato nel canale di controllo.",
    ephemeral: true,
  });
  } finally {
    warStartInProgress = false;
  }
}
async function showPointPicker(interaction: ButtonInteraction, mode: "edit" | "remove") {
  if (!activeWar || !activeWar.points.length) {
    await interaction.reply({ content: "Non ci sono punti da modificare.", ephemeral: true });
    return;
  }
  const options = activeWar.points.slice(-25).map((p, i, arr) => {
    const absoluteIndex = activeWar!.points.length - arr.length + i;
    const label = `#${absoluteIndex + 1} ${p.side === "own" ? p.player ?? "Tua selection" : "Avversari"} • ${p.map}`;
    return { label: label.slice(0, 100), value: p.id };
  });
  const menu = new StringSelectMenuBuilder().setCustomId(`point:${mode}`).setPlaceholder("Seleziona il punto").addOptions(options);
  await interaction.reply({ content: mode === "edit" ? "Quale punto vuoi modificare?" : "Quale punto vuoi rimuovere?", components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], ephemeral: true });
}

async function openEditModal(interaction: StringSelectMenuInteraction, pointId: string) {
  const point = activeWar!.points.find(item => item.id === pointId);
  if (!point) {
    await interaction.reply({ content: "Questo punto non esiste più. Riapri il menu e riprova.", ephemeral: true });
    return;
  }
  const modal = new ModalBuilder().setCustomId(`point:editmodal:${pointId}`).setTitle("Modifica punto");
  const side = new TextInputBuilder().setCustomId("side").setLabel("Lato: own oppure opponent").setStyle(TextInputStyle.Short).setValue(point.side).setRequired(true);
  const player = new TextInputBuilder().setCustomId("player").setLabel("Nickname (vuoto se avversari)").setStyle(TextInputStyle.Short).setValue(point.player ?? "").setRequired(false);
  const map = new TextInputBuilder().setCustomId("map").setLabel("Nome esatto della mappa").setStyle(TextInputStyle.Short).setValue(point.map).setRequired(true);
  modal.addComponents(
    new ActionRowBuilder<TextInputBuilder>().addComponents(side),
    new ActionRowBuilder<TextInputBuilder>().addComponents(player),
    new ActionRowBuilder<TextInputBuilder>().addComponents(map),
  );
  await interaction.showModal(modal);
}

async function handleInteraction(interaction: Interaction) {
  if (interaction.isAutocomplete() && interaction.commandName === "startwar") {
    const focused = interaction.options.getFocused().toLocaleLowerCase("en");
    const matches = COUNTRIES
      .filter(item => item.name.toLocaleLowerCase("en").includes(focused) || item.code.toLowerCase().includes(focused))
      .slice(0, 25)
      .map(item => ({ name: `${item.flag} ${item.name}`, value: item.code }));
    await interaction.respond(matches);
    return;
  }
  if (interaction.isChatInputCommand() && interaction.commandName === "startwar") return startWar(interaction);

  if (interaction.isButton()) {
    if (interaction.customId.startsWith("vs:register:")) {
      const recipientId = interaction.customId.slice("vs:register:".length);
      if (interaction.user.id !== recipientId) {
        await interaction.reply({ content: "Questo pulsante è personale: usa il messaggio che hai ricevuto nel tuo DM. / This button is personal: use the DM you received.", ephemeral: interaction.inGuild() });
        return;
      }
      const modal = new ModalBuilder().setCustomId(`vs:nickname-modal:${recipientId}`).setTitle("Registrazione nickname VS");
      const nicknameInput = new TextInputBuilder()
        .setCustomId("nickname")
        .setLabel("Il tuo nickname in game")
        .setPlaceholder("Scrivi il nickname esatto")
        .setStyle(TextInputStyle.Short)
        .setMinLength(1)
        .setMaxLength(32)
        .setRequired(true);
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(nicknameInput));
      if (interaction.inGuild()) {
        await interaction.reply({ content: "La registrazione è disponibile solo nel DM inviato dal bot. / Registration is only available in the bot's DM.", ephemeral: true });
        return;
      }
      await interaction.showModal(modal);
      return;
    }
    if (interaction.customId.startsWith("war:")) {
      if (!(await isManager(interaction))) return interaction.reply({ content: "Non sei autorizzato a gestire la War.", ephemeral: true });
      if (!activeWar || activeWar.published) return interaction.reply({ content: "Nessuna War modificabile.", ephemeral: true });
      if (interaction.customId === "war:add") {
        const menu = new StringSelectMenuBuilder().setCustomId("point:side").setPlaceholder("Chi ha segnato?")
          .addOptions({ label: "La mia selection", value: "own" }, { label: "Avversari", value: "opponent" });
        return interaction.reply({ content: "Seleziona chi ha segnato:", components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], ephemeral: true });
      }
      if (interaction.customId === "war:edit") return showPointPicker(interaction, "edit");
      if (interaction.customId === "war:remove") return showPointPicker(interaction, "remove");
      if (interaction.customId === "war:publish") {
        const publishKey = activeWar.controlMessageId;
        if (publishingWars.has(publishKey)) {
          return interaction.reply({ content: "Pubblicazione già in corso. Attendi qualche secondo.", ephemeral: true });
        }
        publishingWars.add(publishKey);
        let messageSent = false;
        try {
          const channel = await client.channels.fetch(config.channels.publish) as TextChannel | null;
          if (!channel) return interaction.reply({ content: "Canale publish non trovato.", ephemeral: true });
          const own = country(activeWar.ownCountry)!;
          const opponent = country(activeWar.opponentCountry)!;
          const history = scores(activeWar.points);
          const lines = history.map((p, i) => `${i + 1}. ${p.side === "own" ? `${own.flag} ${escapeMarkdown(p.player ?? own.name)}` : `${opponent.flag} ${opponent.name}`} — **${p.ownScore}-${p.opponentScore}** — ${mapEmoji(p.map)} \`${p.map}\``);
          await channel.send({ embeds: [new EmbedBuilder().setTitle("🏁 WAR CONCLUSA").setDescription(`${own.flag} **${own.name}** ${activeWar.ownScore} - ${activeWar.opponentScore} ${opponent.flag} **${opponent.name}**\\n**Data:** <t:${Math.floor(Date.now()/1000)}:F>\\n\\n${lines.join("\\n") || "_Nessun punto registrato._"}`).setColor(0x57f287)] });
          messageSent = true;
          activeWar.published = true;
          await saveActiveWar();
          await updatePanel();
          return interaction.reply({ content: "✅ Risultato pubblicato.", ephemeral: true });
        } catch (error) {
          if (!messageSent) {
            activeWar.published = false;
            await saveActiveWar().catch(() => undefined);
          }
          throw error;
        } finally {
          publishingWars.delete(publishKey);
        }
      }
    }
    if (interaction.customId === "point:manual") {
      if (!activeWar || activeWar.published) {
        return interaction.reply({ content: "Questa War non è più modificabile.", ephemeral: true });
      }
      const modal = new ModalBuilder().setCustomId("point:playermodal").setTitle("Inserisci nickname");
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("player").setLabel("Nickname del giocatore").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(32)));
      return interaction.showModal(modal);
    }
  }

  if (interaction.isStringSelectMenu()) {
    if (interaction.customId === "point:side") {
      if (!activeWar || activeWar.published) {
        return interaction.reply({ content: "Questa War non è più modificabile.", ephemeral: true });
      }
      const side = interaction.values[0] as "own" | "opponent";
      if (side !== "own" && side !== "opponent") {
        return interaction.reply({ content: "Selezione non valida.", ephemeral: true });
      }
      pointSessions.set(interaction.user.id, { side, player: null });
      if (side === "opponent") {
        await interaction.update({ content: "Avversari selezionati. Ora scegli la mappa:", components: [] });
        return showMapMenu(interaction, interaction.user.id);
      }
      if (config.players.length) {
        const options = config.players.slice(0, 24).map(p => ({ label: p.slice(0, 100), value: p }));
        options.push({ label: "Inserisci nickname manualmente", value: "__manual__" });
        const menu = new StringSelectMenuBuilder().setCustomId("point:player").setPlaceholder("Seleziona il giocatore").addOptions(options);
        return interaction.update({ content: "Chi ha segnato?", components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)] });
      }
      return interaction.update({ content: "Inserisci il nickname:", components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("point:manual").setLabel("Inserisci nickname").setStyle(ButtonStyle.Primary))] });
    }
    if (interaction.customId === "point:player") {
      if (!activeWar || activeWar.published) {
        return interaction.reply({ content: "Questa War non è più modificabile.", ephemeral: true });
      }
      if (interaction.values[0] === "__manual__") return interaction.showModal(new ModalBuilder().setCustomId("point:playermodal").setTitle("Inserisci nickname").addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("player").setLabel("Nickname del giocatore").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(32))));
      pointSessions.set(interaction.user.id, { ...pointSessions.get(interaction.user.id), player: interaction.values[0] });
      await interaction.update({ content: `Giocatore: **${interaction.values[0]}**. Scegli la mappa:`, components: [] });
      return showMapMenu(interaction, interaction.user.id);
    }
    if (interaction.customId === "point:map") {
      const session = pointSessions.get(interaction.user.id);
      if (!activeWar || activeWar.published || !session?.side) return interaction.reply({ content: "Sessione punto scaduta o War non più modificabile.", ephemeral: true });
      if (!MAPS.includes(interaction.values[0] as MapName)) {
        return interaction.reply({ content: "Mappa non valida. Riapri la selezione e riprova.", ephemeral: true });
      }
      if (session.side === "own" && !session.player) {
        return interaction.reply({ content: "Nickname mancante. Riapri la registrazione del punto e scegli un giocatore.", ephemeral: true });
      }
      const map = interaction.values[0] as MapName;
      const point: WarPoint = { id: randomUUID(), side: session.side, player: session.side === "own" ? session.player ?? null : null, map, ownScore: 0, opponentScore: 0, createdAt: Date.now() };
      activeWar.points.push(point);
      activeWar.ownScore += point.side === "own" ? 1 : 0;
      activeWar.opponentScore += point.side === "opponent" ? 1 : 0;
      await saveActiveWar();
      pointSessions.delete(interaction.user.id);
      await interaction.update({ content: "✅ Punto registrato.", components: [] });
      await updatePanel();
      return;
    }
    if (interaction.customId === "point:remove") {
      if (!(await isManager(interaction)) || !activeWar || activeWar.published) return interaction.reply({ content: "Non autorizzato o War non più modificabile.", ephemeral: true });
      const index = activeWar.points.findIndex(point => point.id === interaction.values[0]);
      if (index < 0) {
        return interaction.reply({ content: "Questo punto non esiste più. Riapri il menu e riprova.", ephemeral: true });
      }
      activeWar.points.splice(index, 1);
      activeWar.ownScore = activeWar.points.filter(p => p.side === "own").length;
      activeWar.opponentScore = activeWar.points.filter(p => p.side === "opponent").length;
      await saveActiveWar();
      await interaction.update({ content: "✅ Punto rimosso.", components: [] });
      await updatePanel();
      return;
    }
    if (interaction.customId === "point:edit") {
      if (!(await isManager(interaction)) || !activeWar || activeWar.published) return interaction.reply({ content: "Non autorizzato o War non più modificabile.", ephemeral: true });
      const pointId = interaction.values[0];
      if (!activeWar.points.some(point => point.id === pointId)) {
        return interaction.reply({ content: "Questo punto non esiste più. Riapri il menu e riprova.", ephemeral: true });
      }
      return openEditModal(interaction, pointId);
    }
  }

  if (interaction.isModalSubmit()) {
    if (interaction.customId.startsWith("vs:nickname-modal:")) {
      const recipientId = interaction.customId.slice("vs:nickname-modal:".length);
      if (interaction.user.id !== recipientId) {
        await interaction.reply({ content: "Questa registrazione non appartiene al tuo account. / This registration does not belong to your account." });
        return;
      }
      if (interaction.inGuild()) {
        await interaction.reply({ content: "La registrazione è disponibile solo nel DM inviato dal bot. / Registration is only available in the bot's DM." });
        return;
      }
      const nickname = interaction.fields.getTextInputValue("nickname").trim();
      if (!nickname || nickname.length > 32) {
        await interaction.reply({ content: "🇮🇹 Nickname non valido: usa da 1 a 32 caratteri.\n🇬🇧 Invalid nickname: use 1–32 characters." });
        return;
      }
      try {
        const guild = await client.guilds.fetch(config.guildId);
        const member = await guild.members.fetch(interaction.user.id);
        if (!member.roles.cache.has(config.roleIds.vs)) {
          await interaction.reply({ content: "⛔ Non hai più il ruolo VS. Chiedi allo staff di assegnartelo di nuovo.\n🇬🇧 You no longer have the VS role. Ask staff to assign it again." });
          return;
        }
        await withLineupLock(async () => {
          lineupData.players[interaction.user.id] = { nickname, discordTag: interaction.user.tag };
          await saveLineup();
          await updateLineup(true);
        });
        await interaction.reply({ content: `✅ Nickname registrato: **${nickname}**.\n🇬🇧 Your in-game nickname has been registered!` });
      } catch (error) {
        console.error("VS nickname modal error:", error);
        await interaction.reply({ content: "❌ Non sono riuscito a registrare il nickname. Riprova tra poco o contatta lo staff.\n🇬🇧 I couldn't register your nickname. Please try again or contact staff." });
      }
      return;
    }
    if (interaction.customId === "point:playermodal") {
      const session = pointSessions.get(interaction.user.id);
      if (!activeWar || activeWar.published || !session?.side) {
        return interaction.reply({ content: "Sessione scaduta o War non più modificabile. Riapri il pannello.", ephemeral: true });
      }
      const player = interaction.fields.getTextInputValue("player").trim();
      if (!player || player.length > 32) {
        return interaction.reply({ content: "Inserisci un nickname valido da 1 a 32 caratteri.", ephemeral: true });
      }
      pointSessions.set(interaction.user.id, { ...session, player });
      const menu = new StringSelectMenuBuilder().setCustomId("point:map").setPlaceholder("Seleziona la mappa")
        .addOptions(MAPS.map(map => ({ label: map, value: map, emoji: customEmoji(map) })));
      return interaction.reply({ content: `Giocatore: **${player}**. Scegli la mappa:`, components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], ephemeral: true });
    }
    if (interaction.customId.startsWith("point:editmodal:")) {
      if (!(await isManager(interaction)) || !activeWar || activeWar.published) return interaction.reply({ content: "Non autorizzato o War non più modificabile.", ephemeral: true });
      const pointId = interaction.customId.slice("point:editmodal:".length);
      const point = activeWar.points.find(item => item.id === pointId);
      if (!point) return interaction.reply({ content: "Punto non trovato.", ephemeral: true });
      const side = interaction.fields.getTextInputValue("side").trim().toLowerCase();
      const player = interaction.fields.getTextInputValue("player").trim();
      const map = interaction.fields.getTextInputValue("map").trim();
      if (!(["own", "opponent"] as string[]).includes(side) || !MAPS.includes(map as MapName) || (side === "own" && (!player || player.length > 32))) {
        return interaction.reply({ content: "Dati non validi. Usa side own/opponent, una mappa esatta e un nickname per own.", ephemeral: true });
      }
      point.side = side as "own" | "opponent";
      point.player = point.side === "own" ? player : null;
      point.map = map as MapName;
      activeWar.ownScore = activeWar.points.filter(p => p.side === "own").length;
      activeWar.opponentScore = activeWar.points.filter(p => p.side === "opponent").length;
      await saveActiveWar();
      await interaction.reply({ content: "✅ Punto modificato.", ephemeral: true });
      await updatePanel();
    }
  }
}

client.on(Events.MessageCreate, async message => {
  if (message.author.bot) return;

  try {
    // Nickname registration uses the DM button and modal; ignore ordinary DMs.
    if (!message.guild) return;

    const command = message.content.trim().split(/\s+/)[0]?.toLowerCase();
    if (command !== ".vs" && command !== ".vsr") return;

    if (!(await isManagerMessage(message))) {
      await message.reply("⛔ Solo Organizer, Admin e Owner possono usare questo comando. / Only Organizers, Admins and Owners can use this command.");
      return;
    }

    const target = message.mentions.members?.first();
    if (!target) {
      await message.reply(command === ".vs"
        ? "Uso: `.vs @membro` — assegna il ruolo VS e invia la richiesta del nickname in DM."
        : "Uso: `.vsr @membro` — rimuove il ruolo VS e il membro dalla Line Up.");
      return;
    }
    if (target.user.bot) {
      await message.reply("Non puoi registrare un bot nella Line Up.");
      return;
    }

    const role = message.guild.roles.cache.get(config.roleIds.vs)
      ?? await message.guild.roles.fetch(config.roleIds.vs);
    if (!role) {
      await message.reply("❌ Ruolo VS non trovato. Controlla VS_ROLE_ID nel file .env.");
      return;
    }

    if (command === ".vs") {
      await target.roles.add(role, `VS role assigned by ${message.author.tag}`);
      try {
        await target.send({
          content: "🇮🇹 **Registrazione nickname VS**\nHai ricevuto il ruolo VS! Premi il pulsante qui sotto e inserisci il tuo nickname in game nella finestra che si aprirà.\n\n🇬🇧 **VS nickname registration**\nYou've received the VS role! Press the button below and enter your in-game nickname in the window that opens.",
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder()
                .setCustomId(`vs:register:${target.id}`)
                .setLabel("Registra nickname")
                .setEmoji("🎮")
                .setStyle(ButtonStyle.Primary)
            ),
          ],
        });
      } catch {
        await message.reply(`⚠️ Ruolo VS assegnato a ${target}, ma non posso inviargli DM. Deve consentire i messaggi diretti dal server.`);
      }
      return;
    }

    await target.roles.remove(role, `VS role removed by ${message.author.tag}`);
    await withLineupLock(async () => {
      delete lineupData.players[target.id];
      await saveLineup();
      await updateLineup(true);
    });
    // Successful .vsr is intentionally silent; only errors are reported.
  } catch (error) {
    console.error("VS command error:", error);
    if (message.guild) await message.reply("❌ Errore durante il comando VS. Controlla i permessi del bot e la configurazione.").catch(() => undefined);
  }
});

client.on(Events.InteractionCreate, interaction => {
  void handleInteraction(interaction).catch(async error => {
    console.error(error);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "Si è verificato un errore. Controlla la configurazione e i permessi del bot.", ephemeral: true }).catch(() => undefined);
    }
  });
});

client.once(Events.ClientReady, ready => {
  console.log(`Logged in as ${ready.user.tag}`);
  void withLineupLock(() => updateLineup(true))
    .catch(error => console.error("Could not restore the VS lineup:", error));
  if (activeWar) {
    void updatePanel().catch(error => console.error("Could not restore the active war panel:", error));
  }
});

await loadLineup();
await loadActiveWar();
await client.login(config.token);
