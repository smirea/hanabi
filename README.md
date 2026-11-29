# Hanabi (Mobile Web)

Live: https://hanabi.stf.lol

https://github.com/user-attachments/assets/42f3af2d-b28c-4e6e-96b0-1f788d818d32

## Features

- Mobile portrait, single-screen gameplay UI
- Multiplayer with no game server: a room lives in its players' browsers, peer to peer over WebRTC, and carries on when whoever hosts it leaves
- A Cloudflare Worker that introduces the players and keeps users and finished games
- No hosts in the game: everyone can update lobby settings, and every seated player must ready up to start
- Reconnect flow that restores the user id and the room as last held from localStorage
- History screen for finished game scores, players, and config
- Hint metadata persists per card (known color/value + excluded colors/values + recent hint indicator)
- Rules-driven implementation based on `rules.md`, including optional Extra Suit, Black Powder, 5 Flamboyants, and Sudden Death variants
