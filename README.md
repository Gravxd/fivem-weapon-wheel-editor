# Weapon Wheel Editor

Add, replace or remove the weapon icons inside a GTA V `hud.gfx`, without a decompiler or Flash.

It is a single HTML file that runs entirely on your PC. Nothing is uploaded, and it makes no network requests at all.

## Usage

1. Download `weapon-wheel-editor.html` from the [latest release](../../releases/latest).
2. Open it in Chrome, Edge, Firefox or Safari (any recent version).
3. Drop your `hud.gfx` in. Optionally drop `hud.ytd` in as well to preview the game's own icons.
4. Make your changes and click **Download hud.gfx**, then stream it from a resource (see below).

## Streaming `hud.gfx` in FiveM

Create a resource (for example `weapon_icons`) in your server's `resources` folder with this layout:

```text
weapon_icons/
├── fxmanifest.lua
└── stream/
    └── hud.gfx
```

`fxmanifest.lua`:

```lua
fx_version 'cerulean'
game 'gta5'
```

Add `ensure weapon_icons` to your `server.cfg` and restart your server. Make sure no other resource is already streaming `hud.gfx` — if one is, edit that file instead.

## How it works

The weapon wheel finds an icon by hashing the weapon name and jumping to a frame labelled with that hash. The editor reads and rewrites those frames, images and symbols directly, then re-parses the result before letting you download it, so a broken file never leaves the page.

## Building from source

Requires Node 20.19+ or 22.12+.

```bash
npm install
npm run build
```

The output is `dist/weapon-wheel-editor.html`. Use `npm run dev` for a live dev server.

## Disclaimer

This is a community tool. It is not made, endorsed or supported by Cfx.re or Rockstar Games. Keep a backup of your original `hud.gfx`.

## Licence

[MIT](LICENSE)
