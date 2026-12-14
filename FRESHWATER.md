# Rivers, lakes and wetlands: landscapes and life

The companion to MARINE.md, for fresh water. The new engine already has river networks, flood plains and lakes (milestone 2, src/engine/tectonics.js). Everything here is what grows in and around them, and how they look. It gets built with the sea flora in milestone 4. Status: **To do** unless marked.

## 1. A river from source to sea

Every river changes along its length. The engine knows each river's flow (m³/s) and how steep it is, which is enough to tell these zones apart.

| Zone | Where | What it looks like | Life |
|---|---|---|---|
| Spring, source | Where groundwater comes out, or a glacier's snout | A trickle from rock or moss; cold, clear water | Mosses, liverworts, watercress, springtails, cold-water insects |
| Headwater stream (upper course) | Steep and small, in hills and mountains | Fast, shallow, turbulent; boulders, riffles and pools; waterfalls and rapids | Mosses and algae on rocks; shaded by the forest; trout-like fish, insect larvae |
| Middle course | Gentler slope, wider | Riffles and pools, gravel bars, first meanders, braided channels below mountains | Water crowfoot in the current, willows on the gravel bars, alder on the banks |
| Lower course (lowland river) | Nearly flat, wide, slow | Big meanders, oxbow lakes, flood plain, levees, muddy banks | Reeds, rushes and water lilies on the edges, floodplain forest, big slow fish |
| Estuary, delta | Where it meets the sea | Brackish water, mudflats, sandbars, many channels | Salt marsh in cool climates, mangroves in the tropics (see MARINE.md) |

Rapids and waterfalls form where a river crosses hard rock, so they wait for the rock layers of milestone 2.

## 2. River banks (the riparian zone)

**Now (new engine):** the bank strip is the river's flood plain and the low shores of lakes. Trees there are denser than around them (at least 78% cover, so a gallery forest even in dry lands), with willows, alders, poplars and birches favoured; jungle trees, palms and tree ferns in the tropics; date palms and acacias at desert oases; reeds at the water's edge. Still to do: the other species named below (tamarisk, oleander, figs, bamboo, papyrus, sedges, horsetails, cotton grass), and flooded forest.

The strip along a river is the greenest place in any climate. In a desert it is a ribbon of green (a gallery forest).

| Climate | Bank trees and shrubs | Ground |
|---|---|---|
| Boreal, cold | Willow scrub, alder, birch; spruce behind | Sedges, horsetails, mosses |
| Temperate | Willows, alders, poplars and cottonwoods, ash, plane trees | Reeds, nettles, butterbur, ferns |
| Mediterranean, dry | Oleander, tamarisk, poplar, plane, giant cane | Rushes |
| Tropical wet | Flooded forest (seasonally under water for months), palms, figs, bamboo | Giant grasses, aroids |
| Tropical dry, savanna | Gallery forest: a narrow band of tall trees (fig, acacia, doum palm) | Papyrus where the water is still |
| Desert | Date and doum palms, tamarisk at oases | Reeds at springs |
| Tundra, high mountains | Dwarf willow, cotton grass | Mosses on wet gravel |

## 3. Plants in the water (from the shore outwards)

This order holds for lakes, ponds and slow rivers anywhere.

1. **Wet ground:** sedges, rushes, marsh marigold, horsetails.
2. **Emergent plants** (rooted under water, standing above it): reeds, cattails (bulrush), papyrus in the tropics, wild rice. Up to about 1.5 m of water. **Now:** reeds and cattails (cattails in warmer water) up to 1 m deep and on the bank just above the water.
3. **Floating-leaved plants** (rooted, with leaves on the surface): water lilies, lotus, pondweeds. About 0.5 to 3 m deep. **Now:** water lilies, with white and pink flowers, 1 to 2.8 m deep on lakes (still water).
4. **Submerged plants:** waterweeds, water milfoil, hornwort, stoneworts. As deep as light reaches, often 5 to 10 m in clear water.
5. **Free-floating plants:** duckweed, water lettuce, water hyacinth. These cover still, warm, nutrient-rich water.
6. **Open water:** phytoplankton (microscopic algae) colours the water green in summer.

Fast water only keeps what can hold on: mosses, algae films and water crowfoot.

## 4. Lakes

| Kind | How it forms | Look |
|---|---|---|
| Basin lake | Low ground with no outlet; the engine already fills these | Can be salty if it never overflows (see salt flats in LANDFORMS.md) |
| Mountain and glacial lake (tarn) | Glacier-carved hollow | Small, round, deep, cold; turquoise when fed by a glacier |
| Oxbow lake | A cut-off meander | Curved, shallow, full of water lilies |
| Crater lake | Volcano | Round, deep, steep sides |
| Rift lake | Plates pulling apart | Long, narrow and very deep (up to 1.5 km) |
| Reservoir behind a natural dam | Landslide or lava flow | Drowned valley with dead trees standing in it |

Depth zones in a lake:
- **Littoral:** the shore, with plants as far down as light reaches.
- **Open water:** plankton and fish.
- **Profundal:** dark, cold and still deep water.

In cold climates, lakes freeze over in winter, from the shore inwards.

## 5. Wetlands

| Kind | Water | Plants | Where |
|---|---|---|---|
| Marsh | Shallow, often flooded, mineral soil | Reeds, cattails, grasses; no trees | Lake edges, deltas, flood plains |
| Swamp | Flooded forest | Swamp cypress, tupelo, red maple; mangroves on coasts | Warm lowlands |
| Bog | Rain-fed, acidic, peat | Sphagnum moss, heather, cotton grass, sundews, stunted pines | Cool, wet, flat ground |
| Fen | Fed by groundwater, less acidic, peat | Sedges, reeds, orchids, alder carr | Cool lowlands |
| Seasonal flood plain | Flooded for part of the year | Grasses, flooded forest | Big tropical rivers |
| Oasis, desert spring | Groundwater reaches the surface | Palms, reeds | Deserts (**Now** where a river or lake crosses a desert) |

## 6. The water's colour (for the renderer)

| Water | Colour | Cause |
|---|---|---|
| Mountain stream, spring | Clear, green-blue over stones | Little sediment |
| Glacial river or lake | Milky turquoise | Rock flour ground by the glacier |
| Lowland river ("white water" rivers) | Brown, opaque | Mud |
| Forest and bog rivers ("black water") | Tea-coloured, dark | Tannins from leaves and peat |
| Warm, still, rich water | Green | Algae |
| Rapids and waterfalls | White | Air bubbles |
| Frozen | White to blue-black ice | Winter, cold climates |

Rivers also carry floating leaves in autumn, ice floes at the spring thaw and foam below waterfalls. They flood after heavy rain (WEATHER.md) and shrink or dry up in droughts. In dry climates some rivers only flow after rain (wadis, arroyos).

## 7. What the engine needs for this

- **From the map (already there):** each river's flow, its slope, and the lakes.
- **To add:**
  - waterfalls and rock layers (milestone 2);
  - water colour from where the river comes from: glacier, bog or mud;
  - water plants placed by depth (**now**; by current still to do);
  - bank vegetation from the climate, in a band along every river (**now**);
  - wetlands where the ground is flat, low and wet;
  - seasonal floods and freezing (milestone 4 weather and seasons).
