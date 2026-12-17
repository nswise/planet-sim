# Physical props: throwing, arcs under gravity, rolling downhill

Stones you throw, boulders you drop and anything a later spell or bow launches
are real bodies with their own pull toward the moon's centre. Code:

| file | what |
| --- | --- |
| `src/engine/bodies.js` | the physics (pure, tested in node): `PhysicsWorld`, `predictTrajectory`, figures |
| `src/engine/meshcontact.js` | sphere-against-ground-mesh contacts and sweeps (pure, tested in node) |
| `src/engine/bodiesview.js` | in the world: terrain and weather feed, keys, arc preview, drawing |
| `tests/bodies.test.mjs` | 19 tests (see below) |

## Keys

- **T**: throw a stone (a fist-sized granite stone, 8 cm, 0.72 kg) from the
  right hand along the view. A **tap** is an underarm toss (~7 m/s); **hold T**
  to charge an overarm lob, full after about 1.25 s (~24 m/s). While charging,
  a faint arc shows where it will land, with a ring at the landing point.
- **P**: drop a granite boulder 0.6-1 m across (305-1,410 kg) on the ground
  about 3 m ahead, to watch it roll down the slope.
- Walking into a stone or boulder shoves it (a 75 kg walker; heavy boulders
  barely move). The walker is not stopped by bodies.

## API (browser: `window.__props`)

```js
props.spawnBody({ kind: 'boulder', radius: 0.5, density: 2700, pos: {x, y, z}, vel: {x, y, z}, spin })
props.spawnProjectile({ pos, vel, radius, density, onHit(hit) { /* hit.what: 'ground' | 'water' | 'obstacle' | 'body' */ return 'remove'; } })
props.throwStone(charge0to1, kind), props.dropBoulder(radius), props.wakeNear(p, radius)
props.world   // the PhysicsWorld: bodies, stats {bodies, awake, substeps, ms}, wind
```

`onHit` gets `{ body, x, y, z, nx, ny, nz, speed, what, mineral, other }` at the
first impact (entering water counts). Return `'remove'` (or `true`) to remove the
body (an arrow that breaks, a spell that bursts), `'again'` to hear about the
next impact too; anything else leaves it to bounce and roll as a plain body.
Kinds: `stone`, `pebble`, `sling`, `boulder`, `pumice`, `basalt` (bodies.js
`KINDS`); any radius and density can be given.

## The model

Every body is a **solid sphere** (moment of inertia 2/5 m r^2) with position
(metres from the moon's centre, doubles), velocity, angular velocity and an
orientation quaternion (for drawing only). Fixed **120 Hz sub-steps**, at most
8 per frame. Each sub-step:

1. **Gravity**: radial, `gravityAt(r)` from physics.js (7.8 m/s^2 at the
   surface, inverse square above, linear inside).
2. **Buoyancy**: water density 1,000 kg/m^3 times the submerged spherical cap
   volume pi d^2 (3r - d) / 3, times g, upward.
3. **Air drag**: F = 1/2 rho Cd A |v - wind| (v - wind), Cd = 0.47 (a sphere at
   Re 1e3-2e5; a thrown stone is at ~1e5). Air density 1.225 kg/m^3 at sea level
   (a 1-bar N2/O2 air, environment.js), thinning as exp(-h / 10.6 km): scale
   height R_air T / g = 287.05 x 288.15 / 7.8. Wind comes from the weather model
   here (`weatherState().here.u/v`, east and north) below 3 km.
4. **Water drag** on the submerged share, plus a gentle linear wave-making
   damping (1.5 /s) so floats settle in seconds as real ones do.
   Drag is applied implicitly (it can slow a body to the air's speed, never
   push it backwards), so it is stable at any speed.
5. Motion by the trapezoid rule (exact for constant acceleration).
6. **Contacts** (below), then trunks and standing rocks, then body against body.
7. **Sleep**: touching ground (or floating) and slower than 6 cm/s for 0.6 s
   (2.5 s afloat): the body stops being simulated and costs nothing.

### A contact

Push the sphere out along the contact normal, then:

- **bounce**: normal impulse -(1 + e) v_n m, with e = 0 below 0.5 m/s (resting);
- **rolling resistance**: a torque crr N r against the rolling (and half of it
  against spin about the normal);
- **friction at the contact point**: the slip velocity v + w x (-r n); the
  impulse that would stop it is slip / (1/m + r^2 / I) = (2/7) m slip, capped
  by mu N (Coulomb). So on a slope a ball **rolls** with
  a = (5/7) g (sin theta - crr cos theta), and slides instead where
  mu < (2/7) tan theta (ice).

### Ground materials (by MineralId, minerals.js)

| ground | e (bounce) | mu (sliding) | crr (rolling) |
| --- | --- | --- | --- |
| granite, basalt, limestone, slate, schist, ores | 0.50 | 0.65 | 0.02 |
| sandstone, shale, sulfides | 0.40 | 0.60 | 0.03 |
| obsidian, tidal crystal | 0.55 | 0.55 / 0.50 | 0.015 |
| tuff | 0.35 | 0.60 | 0.04 |
| salt | 0.35 | 0.55 | 0.03 |
| soil | 0.25 | 0.60 | 0.08 |
| clay | 0.20 | 0.50 | 0.10 |
| gravel | 0.30 | 0.60 | 0.12 |
| peat | 0.10 | 0.50 | 0.20 |
| ash | 0.12 | 0.55 | 0.25 |
| sand | 0.12 | 0.55 | 0.30 |
| ice | 0.35 | 0.06 | 0.01 |
| tree bark (trunks) | 0.35 | 0.50 | 0.05 |
| body on body | 0.45 | 0.40 | - |

Sources for the ranges: normal restitution of falling rock about 0.35-0.5 on
bedrock, ~0.3 on scree, 0.2-0.3 on soil, 0.1-0.2 on loose sand (rockfall model
calibrations, e.g. RocFall / CRSP tables); rock-on-rock friction 0.6-0.85
(Byerlee 1978); ice near melting 0.02-0.1; rolling resistance of a hard ball
~0.01-0.03 on rock, 0.05-0.1 on firm soil or turf, 0.2-0.4 on loose sand.

### Densities and kinds (kg/m^3)

granite 2,700 (the stone and the boulder), basalt 2,900, pumice 550 (250-650:
it floats until waterlogged), fired clay 1,900 (sling balls), iron 7,870,
lead 11,340, oak 750, ice 917.

### Throw speeds

`throwSpeed(m, charge)`: full charge 24 (0.72 / m)^0.25 m/s, between 6 and 35
(a strong adult: ~35 m/s with a 0.15 kg ball, 20-25 m/s with a 0.7 kg stone,
13-14 m/s with a 7.26 kg shot). A tap gives 60 % of it, at most 7 m/s. The stone
leaves with ~5 turns/s of backspin and keeps the walker's own velocity.

## What the bodies stand on (bodiesview.js)

- **Near the eye** (chunks of 0.5-4 m voxels within 400 m): the real ground
  meshes. Each mesh's triangles are put once into a 16 x 16 x 16 bucket grid
  (about 0.2-0.3 ms per chunk when warm, at most 2 builds a frame); a body then
  asks only the triangles in the buckets it overlaps for the closest point
  within its radius (Ericson's closest-point-on-triangle), with the normal facing
  the air (the mesh's own vertex normals orient the faces). A body moving more
  than half its radius in a step is also **swept** (segment against the front
  faces), so a 25 m/s stone cannot pass through the ground. This makes stones
  roll into dug pits, under overhangs and into caves. The ground's mineral at the
  contact comes from `shape.mineralAt` (cached per body, refreshed every 0.75 m).
- **Farther off** (or before a chunk's grid is built): the analytic ground,
  `terrain.groundWater` (digging included), as a plane through the point under
  the body with the slope's normal from two samples 1 m away. Cached per body
  and refreshed every 0.75 m or 1.5 s (less often high in the air).
- **Water**: the level from `terrain.groundWater` (sea, lakes, rivers).
- **Trunks and standing rocks**: the same lists and sizes `collision.js` uses for
  the player (felled and cleared trees skipped), as vertical cylinders with a
  flat top; refreshed every 8 frames per moving body.
- **Not collided**: placed structures (worldobjects.js colliders), falling
  trees, footprints. A stone thrown at a wall passes through it for now.
- A sleeping body remembers the mesh it rests on; when that chunk is rebuilt
  (dug, built up, re-seamed) it wakes and looks again, so digging under a
  boulder lets it drop and roll. No main.js digging code was touched for this.

## Limits and cost

- 64 awake bodies at most (the oldest moving one goes), 128 in all (the oldest
  sleeping one goes first), removed beyond 600 m from the eye or 150 m below the
  ground.
- Measured in node (tests/bodies.test.mjs, 20 awake bodies on a 16 m chunk mesh
  of 2,048 triangles, 60 fps = 2 sub-steps): **~0.12 ms per frame**. The whole
  browser module run in node against a stub terrain that costs 15 us per height
  lookup and 8 us per mineral lookup (measured: heightWater 11-30 us, mineralAt
  ~8 us on this machine): **~0.15-0.35 ms per frame** for 22 moving bodies,
  ~4 height lookups a frame; charging a throw adds ~8 lookups a frame (the arc is
  recomputed every third frame, ~30 lookups each).

## Tests (tests/bodies.test.mjs)

Ground table covers every MineralId; air density and scale height; throw speeds;
**free fall in vacuum matches g(r)** (0.5 g t^2 near the ground, and energy
conservation over a 100 km drop where g falls off); **45-degree throw: range
v^2/g with drag off, shorter with drag**; wind drift; the arc preview lands
where the real throw lands; **rolling on a tilted plane at (5/7) g (sin - crr
cos)** with w r = v (15 degrees granite, 10 degrees soil); sliding on ice; sand
stopping distance v^2 / (2 (5/7) crr g); **a ball at rest sleeps** (and costs
nothing); bounce heights e^2 h; **pumice floats** (submerged share = density
ratio) **and granite sinks** to the bottom; projectile onHit; trunks stop a
rolling stone; body-body collisions; mesh grid contacts and sweeps; no
tunnelling at 30 m/s; a boulder rolls down a mesh slope; per-frame cost.

## Not done (yet)

- Capsules and boxes (logs, crates): only spheres. Felled trees keep their own
  tumble in fallingtrees.js.
- Collisions with placed structures, and the player being blocked by boulders
  (the player shoves them but walks through a heavy one).
- Magnus lift from spin, water currents, sea-water density (1,025) in the sea.
- Not seen on screen: there is no browser here; checked by tests, a node run of
  the browser module against a stub terrain, and the esbuild bundle.
