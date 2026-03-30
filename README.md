# Multiplayer FPS Game - Setup Guide

## Installation & Running

### 1. Install Dependencies
```bash
npm install
```

### 2. Start the Server
```bash
npm start
```

The server will run on `http://localhost:3000`

### 3. Join a Game
Open two browser windows/tabs and navigate to:
- Player 1: `http://localhost:3000/?username=Player1&game=1`
- Player 2: `http://localhost:3000/?username=Player2&game=1`

Both players must use the same `game` ID to meet in the same arena.

## Features

✅ **2-Player Multiplayer**: Real-time combat with another player
✅ **First-Person View**: Each player sees from their own perspective
✅ **Synchronized Positions**: Both players see each other's real-time movement
✅ **Bullet Synchronization**: Bullets fired by either player are synchronized
✅ **Health System**: Damage is tracked and synchronized
✅ **Kill Counter**: Tracks kills per session
✅ **Lobby System**: URL-based game room joining

## Controls

- **WASD** or **Arrow Keys**: Move
- **Mouse**: Look around
- **Click**: Shoot
- **R**: Reload
- **Lock Mouse**: Click canvas to enter pointer lock mode

## Game Mechanics

1. Two players join the same game ID
2. Both players are placed in the arena
3. Each player sees themselves in first-person view
4. Each player sees the opponent as a yellow character with blue eyes
5. Weapons have 30 ammo with 25 damage per hit
6. First player to die loses (health starts at 100 HP)
7. Game displays kill counts and damage feedback

## Game IDs

Use any number 1-9999 as a game ID. Players must use the same ID to meet.

Examples:
- `http://localhost:3000/?username=Alice&game=1`
- `http://localhost:3000/?username=Bob&game=1` (meets Alice)
- `http://localhost:3000/?username=Charlie&game=2` (separate game)
- `http://localhost:3000/?username=Diana&game=2` (meets Charlie)

## Original Game

The original single-player game is backed up as `index-original.html` if you want to play solo.

## Technologies

- **Three.js**: 3D graphics
- **Socket.io**: Real-time multiplayer communication
- **Node.js/Express**: Backend server
- **WebGL**: Rendering engine
