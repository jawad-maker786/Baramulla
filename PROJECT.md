# Baramulla Open World
PlayCanvas engine 2.24.4 (jsDelivr), no Editor, GitHub Pages. All files in the repository root.

Files: index.html (screen, buttons), game.js (player, camera, controls, physics, quality),
world.js (terrain, water, roads, bridges), buildings.js (houses, wall collision),
weather.js (sun, time, rain/snow/fog), map.json (OSM data, made by setup.html; do not edit).

Data: OpenStreetMap (ODbL). 164 roads, 677 buildings, 4 bridges, 4 water features, 0 shops.
Estimated, not mapped: building heights and styles, road widths, river line width, bridge height and rails.
Flat terrain for now.

Next: elevation terrain, photo textures (CC0), rigged character model, landmarks from photos,
shops from local knowledge, vehicles.

Placeholders: character figure, code-drawn textures, estimated building styles. Physics is basic (walk, jump, wall/water blocking), no physics engine.
Adaptive graphics changes resolution, view distance, shadows and particle count only, not model or texture detail.
Shops and 'other' features have no 3D models yet; named ones show as 'Nearby' text.

Building styles (buildings.js): taq, dhajji, modern, concrete, shop, apartment, public, worship. Public and worship only from OSM tags. Other types are assigned by footprint size, road distance and a fixed per-building choice; they are not surveyed.

Area: centre 34.209, 74.347, about 3.7 x 3.5 km (setup.html). Coordinates: x = east, z = south, metres. Ground is still flat (no elevation). Tap the corner map to check positions against OpenStreetMap.

terrain.js loads real elevation at run time (AWS Terrain Tiles z13 near, z11 distant; source detail about 30 m). River surface is a fitted plane, riverbed and banks are shaped, ground colours are inferred from slope and buildings.

geography.js: town sides from the river line (right bank = old town), labels only from names in map.json, minimap and geography report (tap the minimap). No neighbourhood or landmark positions are hard-coded.
