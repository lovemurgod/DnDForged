# Local CC0 Weather Sprites

Packaged local white/grayscale **CC0** PNG sprites in `vtt/img/weather/` (the primary and only sprite source for `fog`/`td_mist`, `leaves`/`td_leaves`, `snow`/`td_snow`, `td_swarm`, and `td_clouds`):

- `mist_01.png`, `mist_02.png` — Fog & Ground Mist puffs
- `cloud_01.png` — Top-Down Cloud Shadow
- `leaf_01.png`, `leaf_02.png` — Falling/swirling leaves & petals
- `snow_01.png`, `snow_02.png` — Snowflakes
- `swarm_01.png`, `swarm_02.png` — Bat & insect silhouettes

All sprites are dynamically tinted at runtime using each layer's **Color Tint & Strength** setting and are regenerated locally via `node scripts/generate-weather-sprites.mjs`.
