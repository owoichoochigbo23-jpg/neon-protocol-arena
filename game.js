const $ = (id) => document.getElementById(id);
const canvas = document.createElement("canvas");
$("viewport").appendChild(canvas);
const ctx = canvas.getContext("2d", { alpha: false });
const COLORS = { player: "#66f2e0", bots: ["#ff654f", "#ffc857", "#b68cff", "#63a6ff"] };
const BOT_NAMES = ["VANTA", "CIPHER", "ROOK", "ONYX"];
const SIZE = 84;
const HALF = SIZE / 2;
const ROUND_SECONDS = 120;
const WIN_SCORE = 10;

const world = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
const structures = [];
function addStructure(x, z, width, depth, height, color) {
  const structure = { x, z, width, depth, height, color };
  structures.push(structure);
  const minX = Math.max(0, Math.floor(x - width / 2 + HALF));
  const maxX = Math.min(SIZE - 1, Math.floor(x + width / 2 + HALF));
  const minZ = Math.max(0, Math.floor(z - depth / 2 + HALF));
  const maxZ = Math.min(SIZE - 1, Math.floor(z + depth / 2 + HALF));
  for (let ix = minX; ix <= maxX; ix++) {
    for (let iz = minZ; iz <= maxZ; iz++) world[ix][iz] = structure;
  }
}

for (let i = 0; i < SIZE; i++) {
  world[i][0] = { height: 4.5, color: "#202c38" };
  world[i][SIZE - 1] = { height: 4.5, color: "#202c38" };
  world[0][i] = { height: 4.5, color: "#202c38" };
  world[SIZE - 1][i] = { height: 4.5, color: "#202c38" };
}
const coverDefs = [
  [-25, -19, 3, 3, 5], [-11, -25, 4, 3, 3], [10, -22, 3, 3, 5], [25, -18, 4, 4, 3],
  [-28, 1, 3, 5, 4], [-15, 10, 5, 3, 3], [0, 0, 4, 4, 4], [16, 11, 3, 5, 5],
  [28, 4, 4, 3, 3], [-23, 24, 5, 3, 3], [-8, 27, 3, 5, 4], [13, 24, 5, 3, 3], [25, 25, 3, 4, 5]
];
for (const [x, z, w, d, h] of coverDefs) addStructure(x, z, w, d, h, "#293843");

let state = "menu";
let player;
let bots = [];
let elapsed = 0;
let yaw = 0;
let pitch = 0;
let fireCooldown = 0;
let mouseDown = false;
let reloading = false;
let reloadTimer = 0;
let dashCooldown = 0;
let dashTime = 0;
let dashDir = { x: 0, z: -1 };
let jumpVelocity = 0;
let bob = 0;
let lastDamageAt = 0;
let toastTimer = 0;
let markerTimer = 0;
let kick = 0;
let rafTime = 0;
let zBuffer = [];
let keys = new Set();
let traces = [];
let sparks = [];
let damageFlash = 0;
let pointerLocked = false;
let frameWidth = 0;
let frameHeight = 0;
const spawns = [{ x: -33, z: -32 }, { x: 33, z: -32 }, { x: -33, z: 32 }, { x: 33, z: 32 }, { x: 0, z: -35 }, { x: 0, z: 35 }];

function agent(name, color, isPlayer = false) {
  return {
    name, color, isPlayer, x: 0, z: 0, y: 0, vx: 0, vz: 0,
    health: 100, frags: 0, deaths: 0, ammo: 24, reserve: 120,
    alive: true, respawn: 0, shield: 0, skill: isPlayer ? 1 : .86 + Math.random() * .13,
    target: null, memory: null, memoryTime: 0, strafe: Math.random() < .5 ? -1 : 1,
    strafeTimer: Math.random() * 2, shotTimer: .3 + Math.random() * .6,
    dodgeTimer: 0, dodgeX: 0, dodgeZ: 0, damageAt: 0, stuck: 0, lastX: 0, lastZ: 0
  };
}
function occupied(x, z, radius = .6) {
  if (Math.abs(x) > 40.3 || Math.abs(z) > 40.3) return true;
  const minX = Math.floor(x - radius + HALF);
  const maxX = Math.floor(x + radius + HALF);
  const minZ = Math.floor(z - radius + HALF);
  const maxZ = Math.floor(z + radius + HALF);
  for (let ix = minX; ix <= maxX; ix++) for (let iz = minZ; iz <= maxZ; iz++) if (world[ix]?.[iz]) return true;
  return false;
}
function place(a, p) {
  a.x = p.x; a.z = p.z; a.y = 0; a.vx = 0; a.vz = 0;
  a.health = 100; a.alive = true; a.respawn = 0; a.shield = 1.25;
  a.ammo = a.isPlayer ? Math.max(a.ammo, 12) : 24;
  a.memory = null; a.memoryTime = 0;
}
function reset() {
  elapsed = 0;
  player = agent("YOU", COLORS.player, true);
  bots = BOT_NAMES.map((name, i) => agent(name, COLORS.bots[i]));
  place(player, spawns[0]);
  bots.forEach((bot, i) => place(bot, spawns[i + 1]));
  yaw = Math.atan2(player.x, player.z); pitch = 0; fireCooldown = 0; reloading = false;
  traces = []; sparks = [];
  $("kill-feed").replaceChildren();
  updateScoreboard(); updateHud();
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  frameWidth = Math.max(320, Math.floor(innerWidth * dpr));
  frameHeight = Math.max(240, Math.floor(innerHeight * dpr));
  canvas.width = frameWidth;
  canvas.height = frameHeight;
  canvas.style.width = `${innerWidth}px`;
  canvas.style.height = `${innerHeight}px`;
  zBuffer = new Float32Array(frameWidth);
}
window.addEventListener("resize", resize);
resize();

function raycast(originX, originZ, dirX, dirZ, maxDistance = 60) {
  let mapX = Math.floor(originX + HALF);
  let mapZ = Math.floor(originZ + HALF);
  const deltaX = Math.abs(1 / (dirX || 1e-8));
  const deltaZ = Math.abs(1 / (dirZ || 1e-8));
  const stepX = dirX < 0 ? -1 : 1;
  const stepZ = dirZ < 0 ? -1 : 1;
  let sideX = (dirX < 0 ? originX + HALF - mapX : mapX + 1 - (originX + HALF)) * deltaX;
  let sideZ = (dirZ < 0 ? originZ + HALF - mapZ : mapZ + 1 - (originZ + HALF)) * deltaZ;
  let side = 0;
  for (let i = 0; i < 128; i++) {
    if (sideX < sideZ) { sideX += deltaX; mapX += stepX; side = 0; }
    else { sideZ += deltaZ; mapZ += stepZ; side = 1; }
    const distance = (side === 0 ? sideX - deltaX : sideZ - deltaZ);
    if (distance > maxDistance || mapX < 0 || mapZ < 0 || mapX >= SIZE || mapZ >= SIZE) return null;
    const structure = world[mapX][mapZ];
    if (structure) return { distance: Math.max(.01, distance), side, structure, mapX, mapZ };
  }
  return null;
}
function visible(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const distance = Math.hypot(dx, dz);
  const hit = raycast(a.x, a.z, dx / distance, dz / distance, distance);
  return !hit || hit.distance > distance - .8;
}
function randomOpen() {
  for (let i = 0; i < 50; i++) {
    const x = Math.random() * 70 - 35, z = Math.random() * 70 - 35;
    if (!occupied(x, z, .8)) return { x, z };
  }
  return spawns[Math.floor(Math.random() * spawns.length)];
}
function pickSpawn(a) {
  const foes = (a.isPlayer ? bots : [player, ...bots.filter((b) => b !== a)]).filter((b) => b.alive);
  return [...spawns, randomOpen()].sort((p, q) => {
    const pd = Math.min(...foes.map((e) => Math.hypot(p.x - e.x, p.z - e.z)));
    const qd = Math.min(...foes.map((e) => Math.hypot(q.x - e.x, q.z - e.z)));
    return qd - pd + Math.random() * 2;
  })[0];
}
function clearColor(color, factor) {
  const c = Number.parseInt(color.slice(1), 16);
  const r = Math.min(255, ((c >> 16) & 255) * factor);
  const g = Math.min(255, ((c >> 8) & 255) * factor);
  const b = Math.min(255, (c & 255) * factor);
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

function renderWorld() {
  const w = frameWidth, h = frameHeight;
  const horizon = h * (.5 + pitch * .32);
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#070a12"); sky.addColorStop(1, "#1a2834");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
  const floorGrad = ctx.createLinearGradient(0, horizon, 0, h);
  floorGrad.addColorStop(0, "#19232d"); floorGrad.addColorStop(1, "#080d13");
  ctx.fillStyle = floorGrad; ctx.fillRect(0, horizon, w, h - horizon);

  const focal = w * .72;
  const camX = -Math.sin(yaw), camZ = -Math.cos(yaw);
  const planeX = Math.cos(yaw) * .66, planeZ = -Math.sin(yaw) * .66;
  const step = Math.max(1, Math.floor(w / 640));
  for (let x = 0; x < w; x += step) {
    const cameraX = 2 * x / w - 1;
    const dx = camX + planeX * cameraX;
    const dz = camZ + planeZ * cameraX;
    const hit = raycast(player.x, player.z, dx, dz);
    const distance = hit ? hit.distance * Math.cos(Math.atan(cameraX * .66)) : 70;
    for (let sx = x; sx < Math.min(x + step, w); sx++) zBuffer[sx] = distance;
    if (!hit) continue;
    const wallHeight = (hit.structure.height || 4.5) * focal / Math.max(distance, .1);
    const top = Math.max(0, horizon + (1.6 + player.y - (hit.structure.height || 4.5)) * focal / Math.max(distance, .1));
    const bottom = Math.min(h, horizon + (1.6 + player.y) * focal / Math.max(distance, .1));
    const shade = Math.max(.18, 1 - distance / 58) * (hit.side ? .72 : 1);
    const hash = (hit.mapX * 13 + hit.mapZ * 7) % 17;
    ctx.fillStyle = clearColor(hit.structure.color || "#202c38", shade * (hash < 3 ? .85 : 1));
    ctx.fillRect(x, top, step + 1, bottom - top);
    const stripeY = top + wallHeight * .64;
    if (stripeY > 0 && stripeY < bottom) {
      ctx.fillStyle = `rgba(72, 196, 198, ${Math.max(0, .4 - distance / 110)})`;
      ctx.fillRect(x, stripeY, step + 1, Math.max(1, wallHeight * .012));
    }
  }
  drawFloorGrid(w, h, horizon, focal);
  drawBots(w, h, horizon, focal, camX, camZ, planeX, planeZ);
  drawEffects();
}
function drawFloorGrid(w, h, horizon, focal) {
  if (horizon >= h - 1) return;
  ctx.lineWidth = Math.max(1, w / 1000);
  for (let z = -40; z <= 40; z += 5) {
    const dz = z - player.z;
    const distance = Math.abs(dz);
    if (distance < .5) continue;
    const screenY = horizon + (1.6 - player.y) * focal / distance;
    if (screenY < horizon || screenY > h) continue;
    const leftX = player.x + (z > player.z ? -1 : 1) * distance * Math.tan(yaw - .75);
    const rightX = player.x + (z > player.z ? -1 : 1) * distance * Math.tan(yaw + .75);
    const left = w / 2 + (leftX - player.x) * focal / distance;
    const right = w / 2 + (rightX - player.x) * focal / distance;
    ctx.strokeStyle = `rgba(82, 133, 147, ${Math.max(.015, .11 - distance * .002)})`;
    ctx.beginPath(); ctx.moveTo(left, screenY); ctx.lineTo(right, screenY); ctx.stroke();
  }
  for (let x = -40; x <= 40; x += 5) {
    const dx = x - player.x, dz = -Math.cos(yaw) * 5;
    const forward = dx * -Math.sin(yaw) + (0 - player.z) * -Math.cos(yaw);
    if (forward <= 1) continue;
    const screenX = w / 2 + (dx * Math.cos(yaw) - (0 - player.z) * Math.sin(yaw)) * focal / forward;
    ctx.strokeStyle = "rgba(82, 133, 147, .045)";
    ctx.beginPath(); ctx.moveTo(screenX, horizon); ctx.lineTo(screenX, h); ctx.stroke();
  }
}
function project(x, z, focal, w, h) {
  const dx = x - player.x, dz = z - player.z;
  const forward = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
  const sideways = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  if (forward <= .1) return null;
  return { forward, screenX: w / 2 + sideways * focal / forward, screenY: h * (.5 + pitch * .32) + (1.6 - player.y) * focal / forward };
}
function drawBots(w, h, horizon, focal, camX, camZ, planeX, planeZ) {
  const visibleBots = bots.filter((b) => b.alive && !b.isPlayer).map((b) => ({ b, p: project(b.x, b.z, focal, w, h) })).filter((o) => o.p).sort((a, b) => b.p.forward - a.p.forward);
  for (const { b, p } of visibleBots) {
    const screenX = p.screenX, distance = p.forward;
    if (screenX < -w * .25 || screenX > w * 1.25 || distance > zBuffer[Math.max(0, Math.min(w - 1, Math.floor(screenX)))] + .5) continue;
    const scale = focal / distance;
    const height = scale * 1.9;
    const width = height * .48;
    const baseY = p.screenY;
    if (baseY < 0 || baseY > h + height) continue;
    ctx.save();
    ctx.translate(screenX, baseY);
    ctx.globalAlpha = b.shield > 0 ? .55 + Math.sin(elapsed * 20) * .2 : 1;
    ctx.fillStyle = "rgba(0,0,0,.4)";
    ctx.beginPath(); ctx.ellipse(0, 0, width * .42, Math.max(2, width * .15), 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = b.color; ctx.shadowBlur = Math.min(24, scale * .09);
    ctx.fillStyle = "#141c25";
    ctx.fillRect(-width * .34, -height * .39, width * .68, height * .37);
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.moveTo(-width * .42, -height * .7); ctx.lineTo(-width * .28, -height * .82);
    ctx.lineTo(width * .28, -height * .82); ctx.lineTo(width * .42, -height * .7);
    ctx.lineTo(width * .34, -height * .39); ctx.lineTo(-width * .34, -height * .39); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#131a22";
    ctx.fillRect(-width * .48, -height * .7, width * .16, height * .3);
    ctx.fillRect(width * .32, -height * .7, width * .16, height * .3);
    ctx.fillStyle = "#1a222b";
    ctx.fillRect(-width * .28, -height * .39, width * .22, height * .34);
    ctx.fillRect(width * .06, -height * .39, width * .22, height * .34);
    ctx.fillStyle = "#111921";
    ctx.beginPath(); ctx.ellipse(0, -height * .88, width * .24, height * .12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = b.color;
    ctx.fillRect(-width * .19, -height * .91, width * .38, Math.max(2, height * .025));
    ctx.fillStyle = "#0a1018";
    ctx.fillRect(width * .25, -height * .64, width * .48, Math.max(2, height * .045));
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#1b252e";
    ctx.fillRect(-width * .4, -height - 13 * (scale / 50), width * .8, Math.max(2, 4 * (scale / 50)));
    ctx.fillStyle = b.color;
    ctx.fillRect(-width * .4, -height - 13 * (scale / 50), width * .8 * b.health / 100, Math.max(2, 4 * (scale / 50)));
    if (distance < 17) {
      ctx.font = `${Math.max(8, Math.min(13, scale * .17))}px "DM Mono", monospace`;
      ctx.textAlign = "center"; ctx.fillStyle = "#dbe6eb";
      ctx.fillText(b.name, 0, -height - 18 * (scale / 50));
    }
    ctx.restore();
  }
}
function drawEffects() {
  for (let i = traces.length - 1; i >= 0; i--) {
    const t = traces[i]; t.life -= Math.min(.04, (performance.now() - rafTime) / 1000);
    ctx.globalAlpha = Math.max(0, t.life / .12);
    ctx.strokeStyle = t.color; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(canvas.width / 2, canvas.height * .52); ctx.lineTo(t.x, t.y); ctx.stroke();
    ctx.globalAlpha = 1;
    if (t.life <= 0) traces.splice(i, 1);
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i]; s.life -= Math.min(.04, (performance.now() - rafTime) / 1000);
    ctx.globalAlpha = Math.max(0, s.life / .12); ctx.fillStyle = s.color;
    ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(1, 5 * s.life / .12), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    if (s.life <= 0) sparks.splice(i, 1);
  }
}

function updateScoreboard() {
  const rows = [player, ...bots].sort((a, b) => b.frags - a.frags || a.deaths - b.deaths);
  $("score-list").innerHTML = rows.map((a) => `<div class="score-row ${a.isPlayer ? "player" : ""}"><span class="score-name"><i style="--row-color:${a.color}"></i>${a.name}</span><b>${a.frags}</b></div>`).join("");
}
function updateHud() {
  if (!player) return;
  $("health-number").textContent = Math.ceil(player.health);
  $("health-fill").style.width = `${player.health}%`;
  $("health-fill").style.background = player.health < 35 ? "#ff654f" : "";
  $("ammo-current").textContent = player.ammo;
  $("ammo-reserve").textContent = player.reserve;
  $("dash-fill").style.width = `${Math.max(0, 1 - dashCooldown / 4.3) * 100}%`;
}
function notify(text) {
  $("toast").textContent = text; $("toast").classList.add("show"); toastTimer = 1.5;
}
function addFeed(killer, victim) {
  const row = document.createElement("div");
  row.className = "feed-item";
  row.innerHTML = `<span style="color:${killer.color}">${killer.name}</span> &nbsp;▸&nbsp; <span style="color:${victim.color}">${victim.name}</span>`;
  $("kill-feed").prepend(row);
  while ($("kill-feed").children.length > 4) $("kill-feed").lastElementChild.remove();
  setTimeout(() => row.remove(), 5000);
}
function finishMatch() {
  if (state !== "playing") return;
  state = "result";
  const winner = [player, ...bots].sort((a, b) => b.frags - a.frags)[0];
  $("result-label").textContent = winner.frags >= WIN_SCORE ? `SIMULATION COMPLETE // ${winner.name} WINS` : "SIMULATION COMPLETE // TIME";
  $("result-title").textContent = winner.isPlayer ? "YOU OWN THIS ARENA." : winner.frags >= WIN_SCORE ? `${winner.name} TAKES IT.` : "TIME IS UP.";
  $("result-copy").textContent = `Final score: ${player.frags} eliminations · ${player.deaths} deaths.`;
  $("result-screen").classList.remove("hidden");
  document.exitPointerLock?.();
}
function eliminate(victim, attacker) {
  victim.alive = false; victim.deaths++; victim.respawn = victim.isPlayer ? 2 : 1.6 + Math.random() * 1.3;
  attacker.frags++; addFeed(attacker, victim); updateScoreboard();
  if (attacker === player) notify("ELIMINATION CONFIRMED");
  else if (victim === player) notify("REDEPLOYING...");
  if ([player, ...bots].some((a) => a.frags >= WIN_SCORE)) finishMatch();
}
function applyDamage(victim, attacker, damage) {
  if (victim.shield > 0) return;
  victim.health = Math.max(0, victim.health - damage);
  victim.damageAt = elapsed;
  if (victim === player) {
    lastDamageAt = elapsed; damageFlash = .8; $("damage-flash").style.opacity = ".82"; updateHud();
  }
  if (victim.health <= 0) eliminate(victim, attacker);
}
function showHit() {
  $("hit-marker").classList.add("show"); markerTimer = .15;
}
function shoot(shooter, target, isBot = false) {
  if (!shooter.alive || shooter.ammo <= 0) return;
  shooter.ammo--;
  let shotAngle, aimY;
  if (shooter === player) {
    shotAngle = yaw;
    aimY = pitch;
  } else {
    const dx = target.x - shooter.x, dz = target.z - shooter.z;
    const distance = Math.hypot(dx, dz);
    const lead = Math.min(distance / 25, .45) * (shooter.skill > .9 ? .9 : .65);
    const tx = target.x + target.vx * lead, tz = target.z + target.vz * lead;
    shotAngle = Math.atan2(-(tx - shooter.x), -(tz - shooter.z));
    const spread = (1 - shooter.skill) * .075 + Math.max(0, distance - 12) * .0008;
    shotAngle += (Math.random() - .5) * spread;
    aimY = Math.atan2(1.45 - (target.y || 0), Math.max(1, distance));
    aimY += (Math.random() - .5) * spread * .8;
  }
  const dx = -Math.sin(shotAngle), dz = -Math.cos(shotAngle);
  const maxDistance = 60;
  let victim = null, hitDist = maxDistance, screenX = frameWidth / 2, screenY = frameHeight * .52;
  for (const candidate of [player, ...bots]) {
    if (candidate === shooter || !candidate.alive) continue;
    const vx = candidate.x - shooter.x, vz = candidate.z - shooter.z;
    const along = vx * dx + vz * dz;
    const perpendicular = Math.abs(vx * dz - vz * dx);
    const hitRadius = shooter === player ? .5 : .55 + along * .006;
    if (along > .2 && along < hitDist && perpendicular < hitRadius && Math.abs(aimY) < .38 && visible(shooter, candidate)) {
      victim = candidate; hitDist = along;
    }
  }
  const wall = raycast(shooter.x, shooter.z, dx, dz, maxDistance);
  if (wall && wall.distance < hitDist) { hitDist = wall.distance; victim = null; }
  if (shooter === player) {
    const focal = frameWidth * .72;
    screenX = frameWidth / 2 + Math.tan(shotAngle - yaw) * focal;
    screenY = frameHeight * (.5 + pitch * .32) - (1.6 - Math.tan(pitch) * hitDist) * focal / Math.max(1, hitDist);
    $("crosshair").classList.add("firing");
    setTimeout(() => $("crosshair").classList.remove("firing"), 60);
    kick = Math.min(kick + .018, .06);
    updateHud();
  }
  traces.push({ x: screenX, y: screenY, life: .12, color: shooter === player ? "#8cfff2" : shooter.color });
  if (victim) {
    const damage = Math.random() < .2 ? 37 : 24;
    applyDamage(victim, shooter, damage);
    sparks.push({ x: screenX, y: screenY, life: .12, color: victim.color });
    if (shooter === player) showHit();
  } else if (wall && shooter === player) {
    const planeOffset = Math.tan(shotAngle - yaw);
    sparks.push({ x: frameWidth / 2 + planeOffset * frameWidth * .72, y: frameHeight * .55, life: .1, color: "#8beef5" });
  }
}

function move(a, dx, dz, speed, dt) {
  const nx = a.x + dx * speed * dt, nz = a.z + dz * speed * dt;
  if (!occupied(nx, a.z, .55)) a.x = nx;
  if (!occupied(a.x, nz, .55)) a.z = nz;
  a.x = Math.max(-40, Math.min(40, a.x));
  a.z = Math.max(-40, Math.min(40, a.z));
}
function nearestCover(a, target) {
  let best = null, score = Infinity;
  for (const c of structures) {
    const distance = Math.hypot(c.x - a.x, c.z - a.z);
    if (distance > 22 || visible({ x: c.x, z: c.z }, target)) continue;
    const value = distance + Math.hypot(c.x - target.x, c.z - target.z) * .2;
    if (value < score) { score = value; best = c; }
  }
  return best;
}
function updateBot(bot, dt) {
  if (!bot.alive) {
    bot.respawn -= dt;
    if (bot.respawn <= 0) place(bot, pickSpawn(bot));
    return;
  }
  bot.shield = Math.max(0, bot.shield - dt);
  const foes = [player, ...bots.filter((b) => b !== bot)].filter((b) => b.alive);
  const seen = foes.filter((e) => Math.hypot(e.x - bot.x, e.z - bot.z) < 39 && visible(bot, e));
  seen.sort((a, b) => Math.hypot(a.x - bot.x, a.z - bot.z) / (a === player ? 2.2 : 1) - Math.hypot(b.x - bot.x, b.z - bot.z) / (b === player ? 2.2 : 1));
  let target = seen[0];
  if (target) { bot.memory = { x: target.x, z: target.z }; bot.memoryTime = 2.8; }
  else {
    bot.memoryTime = Math.max(0, bot.memoryTime - dt);
    if (bot.memoryTime > 0 && foes.length) target = foes.sort((a, b) => Math.hypot(a.x - bot.x, a.z - bot.z) - Math.hypot(b.x - bot.x, b.z - bot.z))[0];
  }
  if (!target) return;
  bot.target = target;
  const dx = target.x - bot.x, dz = target.z - bot.z, distance = Math.hypot(dx, dz);
  const dirX = dx / Math.max(distance, .001), dirZ = dz / Math.max(distance, .001);
  const los = visible(bot, target);
  bot.strafeTimer -= dt;
  if (bot.strafeTimer <= 0) { bot.strafe *= Math.random() < .7 ? -1 : 1; bot.strafeTimer = .45 + Math.random() * .95; }
  let mx = 0, mz = 0;
  if (bot.health < 38 && target.health > bot.health && distance < 13) {
    const c = nearestCover(bot, target);
    if (c) { mx = c.x - bot.x; mz = c.z - bot.z; }
    else { mx = -dirX; mz = -dirZ; }
  } else if (!los || distance > 20) {
    const dest = los ? target : bot.memory;
    mx = dest.x - bot.x; mz = dest.z - bot.z;
  } else if (distance < 7) {
    mx = -dirX + -dirZ * bot.strafe * .72;
    mz = -dirZ + dirX * bot.strafe * .72;
  } else {
    mx = -dirZ * bot.strafe + dirX * (distance > 15 ? .35 : .05);
    mz = dirX * bot.strafe + dirZ * (distance > 15 ? .35 : .05);
  }
  if (bot.dodgeTimer > 0) {
    bot.dodgeTimer -= dt; mx += bot.dodgeX * 1.8; mz += bot.dodgeZ * 1.8;
  } else if (target === player && elapsed - bot.damageAt < .75 && Math.random() < dt * 1.3) {
    bot.dodgeX = -dirZ * (Math.random() < .5 ? -1 : 1); bot.dodgeZ = dirX * (Math.random() < .5 ? -1 : 1);
    bot.dodgeTimer = .25 + Math.random() * .18;
  }
  const length = Math.hypot(mx, mz);
  if (length > .001) { mx /= length; mz /= length; }
  const previousX = bot.x, previousZ = bot.z;
  move(bot, mx, mz, bot.dodgeTimer > 0 ? 9.2 : distance > 20 ? 6.8 : 5.2, dt);
  bot.vx = (bot.x - previousX) / dt; bot.vz = (bot.z - previousZ) / dt;
  if (Math.hypot(bot.x - bot.lastX, bot.z - bot.lastZ) < .02) bot.stuck += dt;
  else bot.stuck = 0;
  if (bot.stuck > .5) { bot.strafe *= -1; bot.stuck = 0; }
  bot.lastX = bot.x; bot.lastZ = bot.z;
  bot.shotTimer -= dt;
  if (los && distance < 34 && bot.shotTimer <= 0 && Math.random() < bot.skill) {
    shoot(bot, target, true);
    bot.shotTimer = (distance > 20 ? .39 : .29) + (1 - bot.skill) * .25 + Math.random() * .16;
  }
}
function reload() {
  if (reloading || player.ammo >= 24 || player.reserve <= 0) return;
  reloading = true; reloadTimer = 1.25; $("reload-label").classList.remove("hidden");
}
function updatePlayer(dt) {
  if (!player.alive) {
    player.respawn -= dt;
    if (player.respawn <= 0) {
      place(player, pickSpawn(player));
      yaw = Math.atan2(player.x, player.z);
      notify("DEPLOYED");
    }
    return;
  }
  player.shield = Math.max(0, player.shield - dt);
  let fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  let mx = 0, mz = 0;
  if (keys.has("KeyW")) { mx += fx; mz += fz; }
  if (keys.has("KeyS")) { mx -= fx; mz -= fz; }
  if (keys.has("KeyD")) { mx += rx; mz += rz; }
  if (keys.has("KeyA")) { mx -= rx; mz -= rz; }
  const length = Math.hypot(mx, mz);
  if (length) { mx /= length; mz /= length; }
  const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 10.8 : 7.4;
  move(player, dashTime > 0 ? dashDir.x : mx, dashTime > 0 ? dashDir.z : mz, dashTime > 0 ? 19 : speed, dt);
  dashTime = Math.max(0, dashTime - dt);
  if (player.y > 0 || jumpVelocity > 0) {
    jumpVelocity -= 19 * dt; player.y = Math.max(0, player.y + jumpVelocity * dt);
    if (player.y === 0) jumpVelocity = 0;
  }
  player.vx = mx * speed; player.vz = mz * speed;
  bob += dt * (length ? speed > 8 ? 15 : 10 : 2);
  kick = Math.max(0, kick - dt * .12);
  if (mouseDown && !reloading && fireCooldown <= 0) {
    if (player.ammo > 0) { shoot(player); fireCooldown = .105; }
    else reload();
  }
}
function tick(dt) {
  if (state !== "playing") return;
  elapsed += dt;
  fireCooldown = Math.max(0, fireCooldown - dt);
  dashCooldown = Math.max(0, dashCooldown - dt);
  if (reloading) {
    reloadTimer -= dt;
    if (reloadTimer <= 0) {
      const count = Math.min(24 - player.ammo, player.reserve);
      player.ammo += count; player.reserve -= count; reloading = false;
      $("reload-label").classList.add("hidden"); updateHud();
    }
  }
  updatePlayer(dt);
  bots.forEach((bot) => updateBot(bot, dt));
  if (elapsed - lastDamageAt > 4 && player.alive && player.health < 100) {
    player.health = Math.min(100, player.health + dt * 4); updateHud();
  }
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $("toast").classList.remove("show");
  if (markerTimer > 0 && (markerTimer -= dt) <= 0) $("hit-marker").classList.remove("show");
  if (damageFlash > 0) {
    damageFlash = Math.max(0, damageFlash - dt * 4);
    if (!damageFlash) $("damage-flash").style.opacity = "0";
  }
  for (let i = traces.length - 1; i >= 0; i--) if ((traces[i].life -= dt) <= 0) traces.splice(i, 1);
  for (let i = sparks.length - 1; i >= 0; i--) if ((sparks[i].life -= dt) <= 0) sparks.splice(i, 1);
  const remaining = Math.max(0, ROUND_SECONDS - elapsed);
  $("timer").textContent = `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(Math.floor(remaining % 60)).padStart(2, "0")}`;
  if (elapsed >= ROUND_SECONDS) finishMatch();
}
function animate(now) {
  const dt = Math.min((now - rafTime) / 1000 || 0, .05);
  rafTime = now;
  if (state === "playing") tick(dt);
  if (player) {
    player.y = Math.max(0, player.y);
    renderWorld();
    if (state === "playing") updateHud();
  }
  requestAnimationFrame(animate);
}

function startMatch() {
  reset(); state = "playing";
  $("menu").classList.add("hidden"); $("pause-screen").classList.add("hidden"); $("result-screen").classList.add("hidden"); $("hud").classList.remove("hidden");
  canvas.requestPointerLock?.();
}
function pauseMatch() {
  if (state !== "playing") return;
  state = "paused"; $("pause-screen").classList.remove("hidden"); document.exitPointerLock?.();
}
function resumeMatch() {
  if (state !== "paused") return;
  state = "playing"; $("pause-screen").classList.add("hidden"); canvas.requestPointerLock?.();
}
document.addEventListener("pointerlockchange", () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (state === "playing" && !pointerLocked) pauseMatch();
});
document.addEventListener("mousemove", (event) => {
  if (!pointerLocked || state !== "playing") return;
  yaw -= event.movementX * .0022;
  pitch = Math.max(-1.1, Math.min(1.1, pitch - event.movementY * .0022));
});
document.addEventListener("keydown", (event) => {
  keys.add(event.code);
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
  if (event.repeat || state !== "playing") return;
  if (event.code === "KeyR") reload();
  if (event.code === "Space" && player.alive && player.y <= 0) jumpVelocity = 7.5;
  if (event.code === "KeyF" && dashCooldown <= 0 && player.alive) {
    dashCooldown = 4.3; dashTime = .2;
    let dx = 0, dz = 0;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    if (keys.has("KeyW")) { dx += fx; dz += fz; }
    if (keys.has("KeyS")) { dx -= fx; dz -= fz; }
    if (keys.has("KeyD")) { dx += rx; dz += rz; }
    if (keys.has("KeyA")) { dx -= rx; dz -= rz; }
    const l = Math.hypot(dx, dz) || 1;
    dashDir = l > 1 ? { x: dx / l, z: dz / l } : { x: fx, z: fz };
    updateHud();
  }
});
document.addEventListener("keyup", (event) => keys.delete(event.code));
document.addEventListener("mousedown", (event) => {
  if (event.button !== 0) return;
  if (state === "playing") mouseDown = true;
  else if (state === "paused") resumeMatch();
});
document.addEventListener("mouseup", (event) => { if (event.button === 0) mouseDown = false; });
window.addEventListener("blur", () => { keys.clear(); mouseDown = false; });
$("start-button").addEventListener("click", startMatch);
$("resume-button").addEventListener("click", resumeMatch);
$("again-button").addEventListener("click", startMatch);
$("pause-button").addEventListener("click", pauseMatch);

reset();
requestAnimationFrame(animate);
