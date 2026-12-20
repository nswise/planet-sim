# Credits

## Textures

All photo textures are public domain (CC0). No payment or permission is needed, but we credit the makers with thanks.

From **Poly Haven** (https://polyhaven.com), CC0:

| Use in the game | Poly Haven texture |
|---|---|
| Grass | leafy_grass |
| Soil | forest_ground_04 |
| Sand | coast_sand_01 |
| Gravel | gravel_floor |
| Rock | aerial_rocks_02 |
| Snow | snow_02 |
| Tree bark | bark_brown_02 |

The full-size moon's ground (colour, relief and roughness maps of each):

| Use in the game | Poly Haven texture |
|---|---|
| Grass | leafy_grass |
| Dry grass | withered_grass |
| Dark forest soil | forest_ground_04 |
| Red tropical soil | red_laterite_soil_stones |
| Bare earth, paths | dirt |
| Cracked dry earth | dry_ground_01 |
| Leaf litter | forest_leaves_04 |
| Moss | forest_leaves_02 |
| Mud | mud_forest |
| Scree, pebbles | rocks_ground_06 |
| Sand | coast_sand_01 |
| Snow | snow_02 |
| Granite | rock_01 |
| Volcanic rock | dark_rock |
| Sandstone | rock_boulder_cracked |
| Limestone | marble_cliff_05 |
| Lichen on rock | lichen_rock |

Rocks, pebbles and boulders (`assets/textures/rocks/`, colour and normal map each, scaled to 512 px), from **Poly Haven**, CC0:

| Use in the game | Poly Haven texture |
|---|---|
| Granite rocks | rock_boulder_dry |
| Basalt and lava rocks | dark_rock |
| Sandstone rocks | rock_boulder_cracked |
| Limestone rocks | marble_rock_01 |
| River cobbles, beach pebbles | rock_surface |
| Moss on rocks | mossy_rock |

From **ambientCG** (https://ambientcg.com), CC0:
- Leaves: LeafSet009, photographed leaves, arranged into the game's leaf sheet

Plant models of the full-size moon (`assets/flora/`, first models; see ASSETS.md):
- From **ambientCG** (https://ambientcg.com), CC0: PineNeedles001 (pine needles), LeafSet019 (spruce and fir sprays), LeafSet016 (oak leaves), LeafSet009 (broad leaves), Foliage008 (grass blades). These are photographed leaves, built into twig cards in Blender.
- From **Poly Haven** (https://polyhaven.com), CC0, bark photos (colour and normal map each, scaled to 512 px): bark_brown_02, bark_platanus, pine_bark, bark_willow, fever_tree_bark, palm_bark. `assets/textures/bark_n.jpg` is bark_brown_02's normal map.

## Code library

- three.js (MIT licence), https://threejs.org, with its GLTFLoader and helpers (`vendor/addons/`, MIT)

## Trees and plants made in Blender (`assets/flora/<species>/`, see ASSETS.md and tools/blender/README.md)

All CC0 (public domain); no permission or payment needed, credited with thanks.

From **ambientCG** (https://ambientcg.com), photographed leaves (colour, cut-out and relief), arranged into twig cards in Blender:

| Leaf set | Used for |
|---|---|
| LeafSet001 | dwarf shrubs, saplings |
| LeafSet004 | silver birch |
| LeafSet010 | sycamore maple |
| LeafSet013 | willow |
| LeafSet014 | beech, woodland shrubs |
| LeafSet016 | oak |
| LeafSet018 | rainforest emergent, baobab |
| LeafSet022 | mangrove |
| LeafSet023 | black poplar |
| LeafSet024 | shrubs |

From **Poly Haven** (https://polyhaven.com), bark scans (colour and normal map, scaled to 1024 px):

| Poly Haven texture | Used for |
|---|---|
| tree_bark_03 | spruce, fir |
| pine_bark | Scots pine |
| knotted_pine_bark | larch |
| jolcham_oak_bark_01 | oak |
| japanese_zelkova_bark | beech |
| trident_maple_bark | maple |
| bark_willow | willow |
| bark_willow_02 | black poplar |
| bark_bluegum | rainforest emergent |
| palm_bark | coconut palm |
| palm_tree_bark | date palm |
| bark_brown_01 | acacia, mangrove |
| japanese_sycamore | baobab |
| bark_brown_02 | woodland and dwarf shrubs |

Needles, palm fronds, acacia leaves and the silver birch bark are modelled or generated in Blender (no outside source).

## Modular structures & props (`assets/textures/structures/`, colour and normal map, 1024 px)

From **Poly Haven** (https://polyhaven.com), CC0:

| Poly Haven texture | Used for |
|---|---|
| medieval_blocks_03 | gothic stone walls, foundations, stairs, watchtowers, village wells |
| dark_wood | aged medieval timber framing, roof beams, crates |
| roof_slates_02 | pitched dark slate roofs and well canopies |
| plastered_wall_02 | limewashed daub plaster on half-timbered cottage walls |

## Sculpted & photogrammetry rock models (`assets/rocks/`, `rocks-v1`, 18 shapes × 4 LODs)

From **Poly Haven** (https://polyhaven.com), CC0 3D rock scans decimated to 4 smooth-shaded LODs with baked crevice AO in Blender 5.3 (`tools/blender/build_rocks.py`):
- `boulder_01`, `rock_07`, `rock_09`
- `namaqualand_boulder_02`, `namaqualand_boulder_03`, `namaqualand_boulder_04`, `namaqualand_boulder_05`, `namaqualand_boulder_06`
- `moon_rock_01`, `moon_rock_02`, `moon_rock_03`, `moon_rock_04`, `moon_rock_05`, `moon_rock_06`, `moon_rock_07`, `stone_01`

Hexagonal basalt columns (`column`, `column_stub`) are modelled in Blender 5.3 (no outside geometry source). All 18 shapes are textured at runtime using the Poly Haven CC0 rock scans listed above.

## 3D RPG props & modular structures (`assets/props/`, `props-v1`, 32 models)

From **Poly Haven** (https://polyhaven.com), CC0 3D models optimized and grounded in Blender 5.3 (`tools/blender/build_props.py`):
- `gothic_statue`, `large_castle_door`, `large_iron_gate`, `modular_wooden_pier`, `stone_fire_pit`, `street_lamp_01`
- `Lantern_01`, `vintage_oil_lamp`, `brass_candleholders`, `treasure_chest`, `wine_barrel_01`, `wooden_crate_01`
- `GothicCabinet_01`, `WoodenTable_01`, `WoodenChair_01`, `wooden_bookshelf_worn`, `vintage_grandfather_clock_01`, `dead_tree_trunk`
- `Chandelier_01`, `industrial_wall_sconce`, `wooden_lantern_01`, `caged_hanging_light`, `wooden_ladder`, `painted_wooden_bench`
- `wooden_bucket_01`, `wooden_axe`, `kite_shield`, `book_encyclopedia_set_01`, `tree_stump_01`, `wicker_basket_01`, `ceramic_vase_01`, `wooden_stool_01`

## Field recordings & sound effects (`assets/audio/`, lazy-packed into `build/audio/`)

Royalty-free sound effects from **SoundDino** (https://sounddino.com, free for commercial use without sign-up):
- Ambient loops: `wind_loop`, `rain_loop`, `surf_loop`, `river_loop`, `fire_loop`
- Footsteps & environment SFX: `step_snow`, `step_gravel`, `step_mud`, `step_wood`, `door_creak`, `tree_fall`, `wolf_howl`, `quake`, `bell_toll`

## Realistic human characters & animated wildlife (`assets/creatures/`, lazy-packed into `build/creatures/`)

All models, photographic skins, garments, weapons, and rigs are **CC0 1.0 Universal (Public Domain)**:
- **6 Realistic Adult Human NPCs** (`pilgrim`, `warden`, `traveller`, `villager`, `scribe`, `scout`) — generated, clothed, weathered, and rigged on the 53-bone `game_engine` skeleton in Blender 5.3 using **MPFB2 (MakeHuman Plugin for Blender)** (https://github.com/makehumancommunity/mpfb2) and official **MakeHuman Community CC0 Asset Packs** (https://static.makehumancommunity.org/assets/assetpacks.html):
  - `makehuman_system_assets_cc0` (photographic adult skins, eyes, eyebrows, hair)
  - `suits02_cc0` (`donitz_monk_robe`, `donitz_monk_robe_hood`, `donitz_monk_robe_hood_down`, `rehmanpolanski_viking_tunic`, `rehmanpolanski_viking_pants`, `rehmanpolanski_viking_boots`)
  - `hats02_cc0` (`javherre_casco_caballero_templario_templar_knight_helmet`)
  - `dress01_cc0` (`wdg_mycenaean_tunic`), `shirts01_cc0` (`toigo_fisherman_sweater`), `pants01_cc0` (`toigo_wool_pants`)
  - `shoes01_cc0` (`toigo_ankle_boots_male`, `toigo_ankle_boots_female`, `grinsegold_female_pirate_boots`), `gloves01_cc0` (`culturalibre_hero-heroine_gloves`, `toigo_gloves_medium`)
  - `equipment01_cc0` (`joepal_crude_sword`, `o4saken_dagger`, `culturalibre_magic_sceptre`, `culturalibre_wooden_bow`)
- **Raven & Crypt Arachnid** (`raven.glb`, `giant_spider.glb`) — 55-bone articulated bird (`Flap`/`Glide`) and multi-legged spider (`Idle`/`Walk`/`Attack`) from **Mesh2Motion** (https://github.com/Mesh2Motion/mesh2motion-app, CC0), re-shaded in Blender 5.3.
- **Dark-Fantasy Races & Monsters** (`elf`, `dwarf`, `orc`, `goblin`, `troll`, `wight`) — built on **MPFB2 / MakeHuman CC0** adult base anatomy + official CC0 anatomical ear/jaw morph targets, CC0 garments/helmets/weapons (`culturalibre_warrior_helmet`, `culturalibre_skull_helmet`, `culturalibre_war_hammer`, `joepal_crude_sword`, `o4saken_dagger`, `culturalibre_wooden_bow`), and procedural sculpted dwarven beards & orc tusks in Blender 5.3 (`tools/blender/build_fantasy_races.py`).
- **Woodland Stag & Timber Wolf** (`stag.glb`, `wolf.glb`) — animated animal models from **Quaternius** (https://quaternius.com, CC0), grounded and dark-fantasy shaded in Blender 5.3.
- **HP Lovecraft Gas-Giant Horrors ("Minions of Ithrax")** (`star_spawn.glb`, `mi_go.glb`, `shoggoth.glb`) + **River Trout & Choir Stalker** (`trout.glb`, `choir_stalker.glb`) — original voxel-remeshed, organically displaced, skeletal-rigged sculptures authored directly in Blender 5.3 (`tools/blender/build_lovecraft_horrors.py`, `tools/blender/build_creatures.py`).

## Music

<!-- MUSIC (see MUSIC.md) -->
- **Original score, generated in the browser.** Every note of the music is composed for this game and synthesised live in WebAudio (`src/engine/music*.js`): no recordings, samples or third-party music, so there is nothing to licence. Methods credited in the code: Karplus-Strong plucked string (Karplus & Strong, 1983), bell partials (Rossing, *The Science of Sound*), vowel formants (Peterson & Barney, 1952), look-ahead scheduling ("A Tale of Two Clocks", C. Wilson, 2013).
