# Neon Protocol — AI Arena

A fast first-person arena shooter where you battle four competitive AI operators. Its ray-cast 3D arena, operators, effects, and HUD are generated in the browser; no asset downloads or build step are needed.

## Run locally

Serve this directory over HTTP (ES modules are not supported from `file://`):

```sh
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000). The game runs without an internet connection.

## Controls

| Input | Action |
| --- | --- |
| WASD | Move |
| Mouse | Aim |
| Left click | Fire |
| Shift | Sprint |
| Space | Jump |
| R | Reload |
| F | Phase dash |
| Esc | Pause |

Eliminate opponents to reach 10 frags before they do, or outscore them when the two-minute round ends. Damage regenerates after a short break. AI operators lead moving targets, reposition around cover, strafe in fights, dodge after taking hits, and retreat to cover when badly hurt.
