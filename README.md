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
6. Run `npm run register` once to register the slash command in the configured server.
7. Run `npm start`.

Never commit `.env` or share your bot token.

## Important
War data is held in memory only. An active war and its history are lost when the process restarts. This bot is not a 24/7 host; it must be run on an always-on hosting service to stay online.
