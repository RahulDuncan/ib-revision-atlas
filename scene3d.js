(function () {
  "use strict";

  const PALETTES = {
    light: {
      /* Claude / Anthropic DESIGN.md — warm parchment & coral-brass */
      ink: "#141413",
      inkSoft: "#6c6a64",
      rule: "#e6dfd8",
      surface: "#efe9de",
      clay: "#e8e0d2",
      accent: "#cc785c",
      subjects: {
        "econ-hl": "#a9583e",
        "business-hl": "#8d6346",
        "compsci-sl": "#546b68",
        "math-ai-hl": "#cc785c",
        "spanish-ab-sl": "#b57a4a",
      },
      hemiSky: 0xfaf9f5,
      hemiGround: 0xe8e0d2,
      keyColor: 0xfff8f0,
      rimColor: 0xe8a55a,
    },
    dark: {
      /* Linear DESIGN.md — deep slate & lavender-indigo highlights */
      ink: "#f7f8f8",
      inkSoft: "#8a8f98",
      rule: "#23252a",
      surface: "#0f1011",
      clay: "#18191a",
      accent: "#5e6ad2",
      subjects: {
        "econ-hl": "#828fff",
        "business-hl": "#7a7fad",
        "compsci-sl": "#5e6ad2",
        "math-ai-hl": "#9ea8ff",
        "spanish-ab-sl": "#d0d6e0",
      },
      hemiSky: 0x828fff,
      hemiGround: 0x010102,
      keyColor: 0xd0d6e0,
      rimColor: 0x5e6ad2,
    },
  };

  const VALID_MODES = new Set([
    "overview",
    "econ-hl",
    "business-hl",
    "compsci-sl",
    "math-ai-hl",
    "spanish-ab-sl",
  ]);

  let container = null;
  let currentMode = "overview";
  let currentTheme = "light";
  let rafId = 0;
  let resizeObserver = null;
  let isWebGL = false;
  let startTime = performance.now();

  const orbit = {
    rotX: 0.34,
    rotY: -0.48,
    velX: 0,
    velY: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
    scalePulse: 0.92,
  };

  let renderer = null;
  let scene = null;
  let camera = null;
  let pivot = null;
  let hemiLight = null;
  let keyLight = null;
  let rimLight = null;
  let activeGroup = null;
  let animatedSatellites = [];
  let disposables = [];

  let fallbackCanvas = null;
  let fallbackCtx = null;

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function palette() {
    return PALETTES[currentTheme === "dark" ? "dark" : "light"];
  }

  function clearDisposables() {
    for (const item of disposables) {
      if (item && typeof item.dispose === "function") {
        try {
          item.dispose();
        } catch (_) {}
      }
    }
    disposables = [];
  }

  function track(obj) {
    disposables.push(obj);
    return obj;
  }

  /* ---------- Materials ---------- */

  function makeCeramicMat(color, opacity, roughness) {
    const op = opacity === undefined ? 1 : opacity;
    return track(
      new THREE.MeshStandardMaterial({
        color,
        roughness: roughness === undefined ? 0.58 : roughness,
        metalness: 0.04,
        transparent: op < 1,
        opacity: op,
        side: op < 1 ? THREE.DoubleSide : THREE.FrontSide,
        depthWrite: op >= 0.92,
      })
    );
  }

  function makeWaveMat(color, opacity) {
    return track(
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.52,
        metalness: 0.05,
        transparent: true,
        opacity: opacity === undefined ? 0.82 : opacity,
        side: THREE.DoubleSide,
        depthWrite: opacity >= 0.95,
      })
    );
  }

  function makeLineMat(color, opacity) {
    return track(
      new THREE.LineBasicMaterial({
        color,
        transparent: opacity < 1,
        opacity,
      })
    );
  }

  /* ---------- Sculptural Organic Three.js Builders ---------- */

  // 1. Overview: sculpted botanical-atlas armillary globe with engraved meridians,
  //    brass-sage axis finials, 5 subject orbital ribbons, orbiting pearl moons & halo specks
  function buildOverviewThree(group, pal) {
    animatedSatellites = [];
    const brass = currentTheme === "dark" ? "#D2BFA0" : "#937F60";
    const coreRadius = 0.68;

    // Smooth sculpted ceramic globe core
    const pebbleGeom = track(new THREE.SphereGeometry(coreRadius, 72, 54));
    const pPos = pebbleGeom.attributes.position;
    for (let i = 0; i < pPos.count; i++) {
      const x = pPos.getX(i);
      const y = pPos.getY(i);
      const z = pPos.getZ(i);
      const wave = 1 + 0.032 * Math.sin(x * 3.1 + 0.5) * Math.cos(y * 2.7) + 0.024 * Math.sin(z * 3.4);
      pPos.setXYZ(i, x * wave, y * wave * 0.96, z * wave);
    }
    pebbleGeom.computeVertexNormals();
    group.add(new THREE.Mesh(pebbleGeom, makeCeramicMat(pal.clay, 1, 0.78)));

    // Subtle engraved latitude rings hugging the globe surface
    const latLineMat = makeLineMat(pal.inkSoft, currentTheme === "dark" ? 0.34 : 0.24);
    [-0.42, -0.18, 0.18, 0.42].forEach((latY) => {
      const r = Math.sqrt(Math.max(0.01, coreRadius * coreRadius - latY * latY)) * 1.03;
      const pts = [];
      for (let s = 0; s <= 64; s++) {
        const a = (s / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, latY * 0.96, Math.sin(a) * r));
      }
      group.add(new THREE.Line(track(new THREE.BufferGeometry().setFromPoints(pts)), latLineMat));
    });

    // Subtle engraved meridian arcs around the globe
    for (let m = 0; m < 4; m++) {
      const angle = (m / 4) * Math.PI;
      const pts = [];
      for (let s = 0; s <= 64; s++) {
        const a = (s / 64) * Math.PI * 2;
        const x = Math.cos(a) * coreRadius * 1.032;
        const y = Math.sin(a) * coreRadius * 0.99;
        pts.push(new THREE.Vector3(x * Math.cos(angle), y, x * Math.sin(angle)));
      }
      group.add(new THREE.Line(track(new THREE.BufferGeometry().setFromPoints(pts)), latLineMat));
    }

    // Warm satin equatorial collar (atlas meridian band)
    const collarGeom = track(new THREE.TorusGeometry(coreRadius + 0.045, 0.016, 16, 96));
    const collar = new THREE.Mesh(collarGeom, makeCeramicMat(brass, 0.92, 0.36));
    collar.rotation.x = Math.PI / 2;
    group.add(collar);

    // Slender armillary polar axis rod & pearl finials
    const axisGeom = track(new THREE.CylinderGeometry(0.012, 0.012, 2.52, 16));
    const axisMat = makeCeramicMat(brass, 0.85, 0.42);
    const axis = new THREE.Mesh(axisGeom, axisMat);
    axis.rotation.z = 0.24;
    group.add(axis);

    const finialGeom = track(new THREE.SphereGeometry(0.052, 20, 20));
    [-1.28, 1.28].forEach((offset) => {
      const f = new THREE.Mesh(finialGeom, axisMat);
      f.position.set(-Math.sin(0.24) * offset, Math.cos(0.24) * offset, 0);
      group.add(f);
    });

    // Five subject orbital ribbons with orbiting pearl moons
    const subjectOrder = ["econ-hl", "business-hl", "compsci-sl", "math-ai-hl", "spanish-ab-sl"];
    const configs = [
      { r: 1.04, tube: 0.022, tilt: [0.42, 0.15, 0.22], speed: 0.42, phase: 0.6, moon: 0.088 },
      { r: 1.18, tube: 0.017, tilt: [-0.52, 0.34, -0.18], speed: -0.34, phase: 2.1, moon: 0.074 },
      { r: 1.32, tube: 0.021, tilt: [0.22, -0.58, 0.56], speed: 0.28, phase: 3.9, moon: 0.082 },
      { r: 1.46, tube: 0.016, tilt: [-0.3, -0.22, -0.68], speed: -0.24, phase: 5.0, moon: 0.068 },
      { r: 1.58, tube: 0.019, tilt: [0.7, 0.38, 0.08], speed: 0.19, phase: 1.3, moon: 0.078 },
    ];

    const ringGlowGeom = track(new THREE.TorusGeometry(1.72, 0.006, 8, 128));
    const outerHalo = new THREE.Mesh(ringGlowGeom, makeCeramicMat(pal.rule, 0.55, 0.6));
    outerHalo.rotation.set(0.32, 0.12, -0.15);
    group.add(outerHalo);

    subjectOrder.forEach((id, idx) => {
      const cfg = configs[idx];
      const orbitPivot = new THREE.Group();
      orbitPivot.rotation.set(cfg.tilt[0], cfg.tilt[1], cfg.tilt[2]);

      const ringGeom = track(new THREE.TorusGeometry(cfg.r, cfg.tube, 18, 112));
      const ring = new THREE.Mesh(ringGeom, makeCeramicMat(pal.subjects[id], 0.9, 0.44));
      orbitPivot.add(ring);

      const moonGeom = track(new THREE.SphereGeometry(cfg.moon, 28, 28));
      const moon = new THREE.Mesh(moonGeom, makeCeramicMat(pal.subjects[id], 1, 0.28));
      moon.position.set(Math.cos(cfg.phase) * cfg.r, Math.sin(cfg.phase) * cfg.r, 0);
      orbitPivot.add(moon);

      // Tiny companion halo ring around every other moon for tactile detail
      if (idx % 2 === 0) {
        const satRingGeom = track(new THREE.TorusGeometry(cfg.moon + 0.045, 0.007, 8, 32));
        const satRing = new THREE.Mesh(satRingGeom, makeCeramicMat(brass, 0.78, 0.38));
        satRing.rotation.x = Math.PI / 2.2;
        moon.add(satRing);
      }

      animatedSatellites.push({ mesh: moon, r: cfg.r, speed: cfg.speed, phase: cfg.phase });
      group.add(orbitPivot);
    });

    // Delicate floating botanical/celestial dust specks in the outer shell
    const speckGeom = track(new THREE.SphereGeometry(0.022, 12, 12));
    const speckMat = makeCeramicMat(brass, 0.55, 0.5);
    for (let i = 0; i < 16; i++) {
      const theta = i * 2.39996; // golden angle distribution
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 16);
      const dist = 1.62 + (i % 3) * 0.14;
      const speck = new THREE.Mesh(speckGeom, speckMat);
      speck.position.set(
        dist * Math.sin(phi) * Math.cos(theta),
        dist * Math.cos(phi) * 0.85,
        dist * Math.sin(phi) * Math.sin(theta)
      );
      group.add(speck);
    }
  }

  // 2. Economics: dual undulating ceramic wave ribbons meeting at a glowing pearl equilibrium
  function buildEconThree(group, pal) {
    const econColor = pal.subjects["econ-hl"];
    const otherColor = currentTheme === "dark" ? "#D1AF98" : "#9B8A76";

    function buildWaveRibbon(slope, color, zOffset, opacity) {
      const geom = track(new THREE.PlaneGeometry(2.65, 1.05, 40, 12));
      const pos = geom.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const v = pos.getY(i);
        const bend = Math.sin(v * 2.2) * 0.08;
        const y = slope * x + 0.14 * x * x - 0.1 + bend;
        const z = v * 0.78 + zOffset;
        pos.setXYZ(i, x, y, z);
      }
      geom.computeVertexNormals();
      const mesh = new THREE.Mesh(geom, makeWaveMat(color, opacity));
      group.add(mesh);
    }

    buildWaveRibbon(0.56, econColor, -0.06, 0.84);
    buildWaveRibbon(-0.56, otherColor, 0.06, 0.76);

    // Subtle soft circular plinth beneath
    const plinthGeom = track(new THREE.CylinderGeometry(1.32, 1.38, 0.06, 64));
    const plinth = new THREE.Mesh(plinthGeom, makeCeramicMat(pal.clay, 0.65, 0.92));
    plinth.position.y = -1.16;
    group.add(plinth);

    // Equilibrium pearl
    const eqGeom = track(new THREE.SphereGeometry(0.15, 32, 32));
    const eq = new THREE.Mesh(eqGeom, makeCeramicMat(pal.surface, 1, 0.25));
    eq.position.set(0, -0.1, 0);
    group.add(eq);

    // Soft slender stem from plinth to equilibrium
    const stemGeom = track(new THREE.CylinderGeometry(0.014, 0.014, 1.06, 12));
    const stem = new THREE.Mesh(stemGeom, makeCeramicMat(econColor, 0.55, 0.6));
    stem.position.set(0, -0.63, 0);
    group.add(stem);
  }

  // 3. Business: terraced rounded pebble columns on a calm circular ceramic disk
  function buildBusinessThree(group, pal) {
    const busColor = pal.subjects["business-hl"];
    const baseGeom = track(new THREE.CylinderGeometry(1.52, 1.58, 0.09, 64));
    const base = new THREE.Mesh(baseGeom, makeCeramicMat(pal.clay, 0.92, 0.76));
    base.position.y = -0.96;
    group.add(base);

    const pillars = [
      { x: -0.74, z: -0.45, h: 0.52, r: 0.21, peak: false },
      { x: -0.12, z: -0.62, h: 0.78, r: 0.22, peak: false },
      { x: 0.58, z: -0.42, h: 1.02, r: 0.21, peak: false },
      { x: -0.68, z: 0.22, h: 0.88, r: 0.22, peak: false },
      { x: -0.02, z: 0.02, h: 1.24, r: 0.24, peak: false },
      { x: 0.66, z: 0.26, h: 1.48, r: 0.23, peak: false },
      { x: -0.28, z: 0.66, h: 1.12, r: 0.21, peak: false },
      { x: 0.36, z: 0.72, h: 1.88, r: 0.25, peak: true },
    ];

    pillars.forEach((p, idx) => {
      const colColor = p.peak ? busColor : idx % 2 === 0 ? pal.surface : pal.clay;
      const mat = makeCeramicMat(colColor, 1, p.peak ? 0.42 : 0.68);
      const cylGeom = track(new THREE.CylinderGeometry(p.r, p.r, p.h, 32));
      const cyl = new THREE.Mesh(cylGeom, mat);
      cyl.position.set(p.x, -0.915 + p.h / 2, p.z);

      const capGeom = track(new THREE.SphereGeometry(p.r, 28, 18, 0, Math.PI * 2, 0, Math.PI / 2));
      const cap = new THREE.Mesh(capGeom, mat);
      cap.position.set(p.x, -0.915 + p.h, p.z);
      group.add(cyl, cap);
    });
  }

  // 4. Comp Sci: organic mycelial/neural node network with curved TubeGeometry filaments
  function buildCompSciThree(group, pal) {
    const csColor = pal.subjects["compsci-sl"];
    const nodeCoords = [
      new THREE.Vector3(-1.12, 0.42, 0.32),
      new THREE.Vector3(-1.05, -0.46, -0.25),
      new THREE.Vector3(-0.78, 0.08, -0.68),
      new THREE.Vector3(0, 0.72, 0.05),
      new THREE.Vector3(0.05, 0.0, 0.0),
      new THREE.Vector3(-0.08, -0.66, 0.36),
      new THREE.Vector3(0.18, 0.26, -0.68),
      new THREE.Vector3(1.02, 0.38, 0.22),
      new THREE.Vector3(1.08, -0.34, -0.22),
    ];

    const sphereMatMain = makeCeramicMat(csColor, 1, 0.36);
    const sphereMatSoft = makeCeramicMat(pal.surface, 1, 0.56);

    nodeCoords.forEach((pos, idx) => {
      const isCore = idx === 4;
      const isAccent = idx === 3 || idx === 5 || idx === 7;
      const radius = isCore ? 0.2 : isAccent ? 0.14 : 0.11;
      const geom = track(new THREE.SphereGeometry(radius, 28, 28));
      const mesh = new THREE.Mesh(geom, isCore || isAccent ? sphereMatMain : sphereMatSoft);
      mesh.position.copy(pos);
      group.add(mesh);
    });

    const links = [
      [0, 3], [0, 4], [1, 4], [1, 5], [2, 3], [2, 6], [2, 4],
      [3, 7], [4, 7], [4, 8], [5, 8], [6, 7], [6, 8], [3, 6],
    ];
    const tubeMat = makeCeramicMat(csColor, 0.5, 0.62);

    links.forEach(([aIdx, bIdx], i) => {
      const a = nodeCoords[aIdx];
      const b = nodeCoords[bIdx];
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      const lift = (i % 2 === 0 ? 1 : -1) * 0.22;
      mid.y += lift * 0.7;
      mid.z += lift * 0.5;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const tubeGeom = track(new THREE.TubeGeometry(curve, 24, 0.02, 10, false));
      group.add(new THREE.Mesh(tubeGeom, tubeMat));
    });
  }

  // 5. Math AI: smooth sculpted topographic saddle membrane with discrete contour lines
  function buildMathThree(group, pal) {
    const mathColor = pal.subjects["math-ai-hl"];
    const segs = 48;
    const size = 2.45;
    const surfGeom = track(new THREE.PlaneGeometry(size, size, segs, segs));
    const pos = surfGeom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const dist = Math.sqrt(x * x + y * y);
      const fade = Math.max(0.35, 1 - Math.pow(dist / 1.9, 3));
      const h = 0.58 * Math.sin(x * 1.38) * Math.cos(y * 1.38) * fade;
      pos.setXYZ(i, x, h, y);
    }
    surfGeom.computeVertexNormals();
    group.add(new THREE.Mesh(surfGeom, makeCeramicMat(mathColor, 0.86, 0.62)));

    // Delicate latitude contour ribs across the relief surface
    const lineMat = makeLineMat(pal.surface, 0.58);
    for (let r = -5; r <= 5; r++) {
      const z = (r / 5.5) * (size / 2);
      const pts = [];
      for (let s = 0; s <= 40; s++) {
        const x = -size / 2 + (size * s) / 40;
        const dist = Math.sqrt(x * x + z * z);
        const fade = Math.max(0.35, 1 - Math.pow(dist / 1.9, 3));
        const h = 0.58 * Math.sin(x * 1.38) * Math.cos(z * 1.38) * fade + 0.012;
        pts.push(new THREE.Vector3(x, h, z));
      }
      const lineGeom = track(new THREE.BufferGeometry().setFromPoints(pts));
      group.add(new THREE.Line(lineGeom, lineMat));
    }
  }

  // 6. Spanish: smooth pearlescent trefoil ribbon knot & delicate halo
  function buildSpanishThree(group, pal) {
    const esColor = pal.subjects["spanish-ab-sl"];
    const knotGeom = track(new THREE.TorusKnotGeometry(0.84, 0.21, 160, 28, 2, 3));
    group.add(new THREE.Mesh(knotGeom, makeCeramicMat(esColor, 0.94, 0.44)));

    const haloGeom = track(new THREE.TorusGeometry(1.42, 0.022, 16, 96));
    const halo = new THREE.Mesh(haloGeom, makeCeramicMat(pal.clay, 0.9, 0.55));
    halo.rotation.x = Math.PI / 2.5;
    halo.rotation.y = 0.25;
    group.add(halo);
  }

  function applyLightsForTheme(pal) {
    if (hemiLight) {
      hemiLight.color.setHex(pal.hemiSky);
      hemiLight.groundColor.setHex(pal.hemiGround);
    }
    if (keyLight) keyLight.color.setHex(pal.keyColor);
    if (rimLight) rimLight.color.setHex(pal.rimColor);
  }

  function rebuildThreeScene() {
    if (!scene || !pivot) return;
    while (pivot.children.length > 0) {
      pivot.remove(pivot.children[0]);
    }
    animatedSatellites = [];
    clearDisposables();

    const pal = palette();
    applyLightsForTheme(pal);
    activeGroup = new THREE.Group();

    if (currentMode === "econ-hl") buildEconThree(activeGroup, pal);
    else if (currentMode === "business-hl") buildBusinessThree(activeGroup, pal);
    else if (currentMode === "compsci-sl") buildCompSciThree(activeGroup, pal);
    else if (currentMode === "math-ai-hl") buildMathThree(activeGroup, pal);
    else if (currentMode === "spanish-ab-sl") buildSpanishThree(activeGroup, pal);
    else buildOverviewThree(activeGroup, pal);

    pivot.add(activeGroup);
    orbit.scalePulse = 0.9;
  }

  /* ---------- Soft Rounded Canvas 2D Fallback ---------- */

  function projectPoint(p, rx, ry, w, h) {
    const cosY = Math.cos(ry);
    const sinY = Math.sin(ry);
    const cosX = Math.cos(rx);
    const sinX = Math.sin(rx);

    const x1 = p[0] * cosY - p[2] * sinY;
    const z1 = p[0] * sinY + p[2] * cosY;
    const y2 = p[1] * cosX - z1 * sinX;
    const z2 = p[1] * sinX + z1 * cosX;

    const dist = 4.6;
    const scale = Math.min(w, h) * 0.4;
    const f = dist / (dist - z2);
    return [w / 2 + x1 * f * scale, h / 2 - y2 * f * scale, z2];
  }

  function buildFallbackPaths(mode, pal) {
    const paths = [];
    const primary = pal.subjects[mode] || pal.accent;

    if (mode === "math-ai-hl") {
      for (let r = -5; r <= 5; r++) {
        const z = r * 0.22;
        const pts = [];
        for (let i = 0; i <= 24; i++) {
          const x = -1.15 + (2.3 * i) / 24;
          const y = 0.5 * Math.sin(x * 1.4) * Math.cos(z * 1.4);
          pts.push([x, y, z]);
        }
        paths.push({ pts, color: primary, width: 1.8 });
      }
    } else if (mode === "econ-hl") {
      for (let zIdx = -2; zIdx <= 2; zIdx++) {
        const z = zIdx * 0.16;
        const sPts = [];
        const dPts = [];
        for (let i = 0; i <= 20; i++) {
          const x = -1.1 + (2.2 * i) / 20;
          sPts.push([x, 0.56 * x + 0.12 * x * x - 0.1, z]);
          dPts.push([x, -0.56 * x + 0.12 * x * x - 0.1, -z]);
        }
        paths.push({ pts: sPts, color: primary, width: 2 });
        paths.push({ pts: dPts, color: pal.inkSoft, width: 1.6 });
      }
    } else if (mode === "spanish-ab-sl") {
      const pts = [];
      for (let i = 0; i <= 72; i++) {
        const t = (i / 72) * Math.PI * 2;
        const r = 0.85 + 0.34 * Math.cos(3 * t);
        pts.push([r * Math.cos(2 * t), r * Math.sin(2 * t), 0.38 * Math.sin(3 * t)]);
      }
      paths.push({ pts, color: primary, width: 4 });
    } else if (mode === "compsci-sl") {
      const nodes = [
        [-1.0, 0.4, 0.2], [-0.9, -0.4, -0.2], [0, 0.65, 0],
        [0, 0, 0], [0, -0.6, 0.2], [0.95, 0.3, 0.1], [0.95, -0.3, -0.1],
      ];
      [[0,2],[0,3],[1,3],[1,4],[2,5],[3,5],[3,6],[4,6]].forEach(([a, b]) => {
        paths.push({ pts: [nodes[a], nodes[b]], color: primary, width: 1.8 });
      });
    } else {
      const ringColors = [
        pal.subjects["econ-hl"],
        pal.subjects["business-hl"],
        pal.subjects["compsci-sl"],
        pal.subjects["math-ai-hl"],
        pal.subjects["spanish-ab-sl"],
      ];
      ringColors.forEach((col, idx) => {
        const tilt = (idx - 2) * 0.38;
        const pts = [];
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          const r = 0.96 + idx * 0.12;
          const x = Math.cos(a) * r;
          const z = Math.sin(a) * r;
          pts.push([x, z * Math.sin(tilt), z * Math.cos(tilt)]);
        }
        paths.push({ pts, color: col, width: 2.2 });
      });
    }
    return paths;
  }

  function renderFallback() {
    if (!fallbackCanvas || !fallbackCtx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = fallbackCanvas.clientWidth || 400;
    const h = fallbackCanvas.clientHeight || 320;
    if (fallbackCanvas.width !== w * dpr || fallbackCanvas.height !== h * dpr) {
      fallbackCanvas.width = w * dpr;
      fallbackCanvas.height = h * dpr;
    }
    fallbackCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fallbackCtx.clearRect(0, 0, w, h);

    const pal = palette();
    const paths = buildFallbackPaths(currentMode, pal);

    fallbackCtx.lineCap = "round";
    fallbackCtx.lineJoin = "round";
    for (const path of paths) {
      fallbackCtx.strokeStyle = path.color;
      fallbackCtx.lineWidth = path.width;
      fallbackCtx.globalAlpha = 0.85;
      fallbackCtx.beginPath();
      path.pts.forEach((pt, idx) => {
        const p = projectPoint(pt, orbit.rotX, orbit.rotY, w, h);
        if (idx === 0) fallbackCtx.moveTo(p[0], p[1]);
        else fallbackCtx.lineTo(p[0], p[1]);
      });
      fallbackCtx.stroke();
    }
    fallbackCtx.globalAlpha = 1;
  }

  /* ---------- Pointer & Animation Loop ---------- */

  function bindPointer(el) {
    el.addEventListener("pointerdown", (e) => {
      orbit.dragging = true;
      orbit.lastX = e.clientX;
      orbit.lastY = e.clientY;
      orbit.velX = 0;
      orbit.velY = 0;
      if (el.setPointerCapture) {
        try {
          el.setPointerCapture(e.pointerId);
        } catch (_) {}
      }
    });

    el.addEventListener("pointermove", (e) => {
      if (!orbit.dragging) return;
      const dx = e.clientX - orbit.lastX;
      const dy = e.clientY - orbit.lastY;
      orbit.lastX = e.clientX;
      orbit.lastY = e.clientY;
      orbit.velY = dx * 0.0075;
      orbit.velX = dy * 0.0075;
      orbit.rotY += orbit.velY;
      orbit.rotX = Math.max(-1.25, Math.min(1.25, orbit.rotX + orbit.velX));
    });

    const stop = () => {
      orbit.dragging = false;
    };
    el.addEventListener("pointerup", stop);
    el.addEventListener("pointercancel", stop);
  }

  function tick() {
    rafId = window.requestAnimationFrame(tick);
    const reduced = prefersReducedMotion();
    const elapsed = (performance.now() - startTime) * 0.001;

    if (!orbit.dragging) {
      orbit.rotY += orbit.velY;
      orbit.rotX = Math.max(-1.25, Math.min(1.25, orbit.rotX + orbit.velX));
      orbit.velX *= 0.92;
      orbit.velY *= 0.92;
      if (!reduced) {
        orbit.rotY += 0.0026;
      }
    }

    orbit.scalePulse += (1 - orbit.scalePulse) * 0.1;

    if (isWebGL && renderer && scene && camera && pivot) {
      pivot.rotation.x = orbit.rotX;
      pivot.rotation.y = orbit.rotY;
      pivot.position.y = reduced ? 0 : Math.sin(elapsed * 0.78) * 0.05;
      pivot.scale.setScalar(orbit.scalePulse);

      if (!reduced && animatedSatellites.length) {
        for (const sat of animatedSatellites) {
          const a = sat.phase + elapsed * sat.speed;
          sat.mesh.position.set(Math.cos(a) * sat.r, Math.sin(a) * sat.r, 0);
        }
      }

      renderer.render(scene, camera);
    } else {
      renderFallback();
    }
  }

  function handleResize() {
    if (!container) return;
    const w = container.clientWidth || 400;
    const h = container.clientHeight || 320;
    if (isWebGL && renderer && camera) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    } else if (fallbackCanvas) {
      renderFallback();
    }
  }

  /* ---------- Public API ---------- */

  function mount(targetEl, initialMode, theme) {
    destroy();
    if (!targetEl) return;

    container = targetEl;
    currentMode = VALID_MODES.has(initialMode) ? initialMode : "overview";
    currentTheme = theme === "dark" ? "dark" : "light";
    startTime = performance.now();

    const w = container.clientWidth || 420;
    const h = container.clientHeight || 320;

    if (window.THREE) {
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: "high-performance",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h, false);
        renderer.domElement.className = "scene-webgl-canvas";
        container.appendChild(renderer.domElement);

        const pal = palette();
        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(35, w / h, 0.1, 40);
        camera.position.set(0, 0.25, 6.25);

        hemiLight = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, 0.82);
        keyLight = new THREE.DirectionalLight(pal.keyColor, 0.62);
        keyLight.position.set(4.5, 6.5, 5);
        rimLight = new THREE.DirectionalLight(pal.rimColor, 0.38);
        rimLight.position.set(-4.5, -2.5, -3.5);
        scene.add(hemiLight, keyLight, rimLight);

        pivot = new THREE.Group();
        scene.add(pivot);
        isWebGL = true;
        rebuildThreeScene();
        bindPointer(renderer.domElement);
      } catch (_) {
        isWebGL = false;
        container.innerHTML = "";
      }
    }

    if (!isWebGL) {
      fallbackCanvas = document.createElement("canvas");
      fallbackCanvas.className = "scene-webgl-canvas";
      container.appendChild(fallbackCanvas);
      fallbackCtx = fallbackCanvas.getContext("2d");
      bindPointer(fallbackCanvas);
      renderFallback();
    }

    if ("ResizeObserver" in window) {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);
    }

    tick();
  }

  function setMode(modeId) {
    const next = VALID_MODES.has(modeId) ? modeId : "overview";
    if (next === currentMode) return;
    currentMode = next;
    if (isWebGL) rebuildThreeScene();
    else renderFallback();
  }

  function setTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    if (next === currentTheme) return;
    currentTheme = next;
    if (isWebGL) rebuildThreeScene();
    else renderFallback();
  }

  function destroy() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    clearDisposables();
    if (renderer) {
      try {
        renderer.dispose();
      } catch (_) {}
      renderer = null;
    }
    scene = null;
    camera = null;
    pivot = null;
    hemiLight = null;
    keyLight = null;
    rimLight = null;
    activeGroup = null;
    fallbackCanvas = null;
    fallbackCtx = null;
    isWebGL = false;
    if (container) {
      container.innerHTML = "";
      container = null;
    }
  }

  window.IBScene3D = { mount, setMode, setTheme, destroy };
})();
