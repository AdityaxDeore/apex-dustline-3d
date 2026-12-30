# DUSTLINE APEX — open-world offroad racing, browser AAA-style
Stack: Vite + TypeScript + Three.js latest + @dimforge/rapier3d-compat (raycast vehicle) + PeerJS. 1 unit=1m.
Name/title exactly: DUSTLINE APEX. No neon, no AI slop, no purple gradients, no pill UI.
Budgets: <400 draw calls, <2M tris on screen, dist <80MB, hero tex 2K props 1K, 60fps mid GPU / 30+ integrated+phone Low.
Adaptive Low/Med/High + auto FPS/DPR, manual override, phone touch controls.
PBR only: Poly Haven/ambientCG CC0 textures+HDRI (CREDITS.md every asset+licence+URL), ACES, PCFSoft shadows, fog, clearcoat paint, wet-road puddle reflections, AO.
Real/high-poly hero vehicles (Blender scripted detailed or CC0), never procedural boxes as hero. LOD+instancing+meshopt where feasible.
Physics: Rapier heightfield terrain + DynamicRayCastVehicleController, suspension, drift, dash/ram knock rivals, destructible props.
AI rivals follow road spline/waypoints (Recast nav web equiv if it earns place; document choice). PeerJS host/join room code, ping ms, interpolation.
Screenshot gate: fixed-camera headless shots docs/shot-*.png vs Forza Horizon reference composition; MUST fix, bad=stop.
Commands: npm run dev / build / preview. Base path './' for GitHub Pages.
Never call done without build pass + screenshots + console-error check.
