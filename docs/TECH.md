# Tech choices
- Physics: Rapier WASM DynamicRayCastVehicleController + heightfield terrain (Jolt is native; Rapier is web equivalent).
- Particles: Effekseer-style layered Points (dust/spray/sparks); EffekseerForWebGL not integrated this chunk.
- AI: road-spline waypoint rivals + avoidance/rubber-band (Recast navmesh not needed for racing line; documented).
- Terrain: heightmap fbm + mountain rim + road flattening (Terrain3D/Voxel are Godot-native; web equivalent).
- meshoptimizer: not applied (no GLB hero assets this chunk; geometry procedural, dist 22MB).
- Adaptive Low/Med/High DPR/shadow, phone touch, PeerJS ping/interpolation.
