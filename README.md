# Stumble Wars Bot

Discord bot for managing Stumble Guys clan wars.

## Requirements
- Node.js 20.11 or newer
- A Discord application with a bot user
- A Discord server where the bot can view/send messages and use application commands

## Setup
1. Copy `.env.example` to `.env`.
2. Fill in the bot token, application ID, server ID and channel IDs.
3. Add role IDs to the role lists. At least one Organizer, Admin or Owner role is required.
4. Optionally add player nicknames and map emoji IDs.
5. Run `npm install`.
6. Run `npm run build` to compile the TypeScript source.
7. Run `npm run register` once to register the slash command in the configured server.
8. Run `npm start` to start the compiled bot.

For development in Codespaces, use `npm run dev` after installing dependencies. Keep that process running while you want the bot online.

Never commit `.env` or share your bot token.

## Important
Active war data and the VS lineup are saved locally in `data/war.json` and `data/lineup.json`, so they survive a normal bot restart in the same workspace. These files are intentionally ignored by Git and are not uploaded to the repository. If you delete or recreate the Codespace/workspace, local data may be lost: keep a private backup or use persistent storage. The bot must still run on an always-on host to stay online 24/7.
