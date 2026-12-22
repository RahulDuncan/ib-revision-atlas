(function () {
  "use strict";

  const PALETTES = {
    light: {
      /* Claude / Anthropic DESIGN.md — warm parchment, antique brass & terracotta */
      ink: "#141413",
      inkSoft: "#6c6a64",
      rule: "#d8cec3",
      surface: "#ffffff",
      clay: "#ebe3d5",
      stone: "#dcd2c3",
      accent: "#cc785c",
      metal: "#a6855c",
      metalBright: "#cfa978",
      subjects: {
        "econ-hl": "#a9583e",
        "business-hl": "#8a6244",
        "compsci-sl": "#486562",
        "math-ai-hl": "#cc785c",
        "spanish-ab-sl": "#9e5c3e",
      },
      gradLow: "#efe7d8",
      gradMid: "#d99d7a",
      gradHigh: "#a9583e",
      hemiSky: 0xfffaf2,
      hemiGround: 0xdccbb4,
      keyColor: 0xfff4e4,
      rimColor: 0xe69e60,
      fillColor: 0xc2d4d2,
      envTop: "#fff6ea",
      envMid: "#e8dfd2",
      envBottom: "#c6b29a",
      envAccent: "#e0956a",
      exposure: 1.04,
      globeBg: "#efe7d8",
      globeLine: "rgba(92, 74, 54, 0.34)",
      globeMajor: "rgba(169, 88, 62, 0.42)",
      globeSpeck: "rgba(120, 96, 70, 0.14)",
    },
    dark: {
      /* Linear DESIGN.md — obsidian slate, machined steel & lavender-indigo */
      ink: "#f7f8f8",
      inkSoft: "#8a8f98",
      rule: "#2d3039",
      surface: "#15171c",
      clay: "#1d2028",
      stone: "#282c36",
      accent: "#5e6ad2",
      metal: "#8b92a8",
      metalBright: "#c8cfe4",
      subjects: {
        "econ-hl": "#828fff",
        "business-hl": "#7b82b8",
        "compsci-sl": "#5e6ad2",
        "math-ai-hl": "#9da8ff",
        "spanish-ab-sl": "#c5cde0",
      },
      gradLow: "#181c28",
      gradMid: "#4d59b8",
      gradHigh: "#9da8ff",
      hemiSky: 0x9aa6ff,
      hemiGround: 0x0b0c12,
      keyColor: 0xe4e9ff,
      rimColor: 0x5e6ad2,
      fillColor: 0x4b629c,
      envTop: "#7c88eb",
      envMid: "#1e2230",
      envBottom: "#090a10",
      envAccent: "#828fff",
      exposure: 1.18,
      globeBg: "#161922",
      globeLine: "rgba(160, 174, 232, 0.28)",
      globeMajor: "rgba(130, 143, 255, 0.48)",
      globeSpeck: "rgba(208, 214, 224, 0.10)",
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
    scalePulse: 0.9,
  };

  let renderer = null;
  let scene = null;
  let camera = null;
  let pivot = null;
  let hemiLight = null;
  let keyLight = null;
  let rimLight = null;
  let fillLight = null;
  let pmrem = null;
  let envRT = null;
  let activeGroup = null;
  let animatedItems = [];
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

  /* ---------- Procedural Studio Environment (PMREM) ---------- */

  function buildStudioEnvMap(pal) {
    if (!renderer || !THREE.PMREMGenerator) return;
    try {
      if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
      if (envRT) {
        envRT.dispose();
        envRT = null;
      }

      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 256;
      const ctx = canvas.getContext("2d");

      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, pal.envTop);
      grad.addColorStop(0.5, pal.envMid);
      grad.addColorStop(1, pal.envBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 256);

      // Primary softbox highlight
      const s1 = ctx.createRadialGradient(140, 68, 8, 140, 68, 92);
      s1.addColorStop(0, "rgba(255,255,255,0.95)");
      s1.addColorStop(0.4, "rgba(255,255,255,0.28)");
      s1.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = s1;
      ctx.fillRect(0, 0, 512, 256);

      // Accent rim softbox
      const s2 = ctx.createRadialGradient(392, 118, 8, 392, 118, 96);
      s2.addColorStop(0, pal.envAccent);
      s2.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = s2;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(0, 0, 512, 256);
      ctx.globalAlpha = 1;

      const eqTex = new THREE.CanvasTexture(canvas);
      eqTex.mapping = THREE.EquirectangularReflectionMapping;
      if (THREE.sRGBEncoding) eqTex.encoding = THREE.sRGBEncoding;

      envRT = pmrem.fromEquirectangular(eqTex);
      scene.environment = envRT.texture;
      eqTex.dispose();
    } catch (_) {}
  }

  /* ---------- Procedural Canvas Textures ---------- */

  function createGlobeTexture(pal) {
    const w = 1024;
    const h = 512;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");

    ctx.fillStyle = pal.globeBg;
    ctx.fillRect(0, 0, w, h);

    // Subtle paper / slate tonal mottling
    for (let i = 0; i < 650; i++) {
      const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const ry = (Math.sin(i * 78.233) * 19341.213) % 1;
      const x = Math.abs(rx) * w;
      const y = Math.abs(ry) * h;
      const rad = 10 + (i % 18);
      ctx.fillStyle = pal.globeSpeck;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Abstract cartographic contour bands
    ctx.strokeStyle = pal.globeLine;
    ctx.lineWidth = 1.1;
    for (let b = 0; b < 9; b++) {
      ctx.beginPath();
      const baseY = 60 + b * 48;
      for (let x = 0; x <= w; x += 8) {
        const y =
          baseY +
          Math.sin((x / w) * Math.PI * 4 + b * 0.9) * 14 +
          Math.cos((x / w) * Math.PI * 7 - b * 0.4) * 6;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Fine latitude & longitude graticule
    ctx.strokeStyle = pal.globeLine;
    ctx.lineWidth = 1;
    for (let lon = 0; lon < 24; lon++) {
      const x = (lon / 24) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let lat = 1; lat < 12; lat++) {
      const y = (lat / 12) * h;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Emphasized equator & prime meridians
    ctx.strokeStyle = pal.globeMajor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    [0, w * 0.25, w * 0.5, w * 0.75].forEach((x) => {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    });

    // Equator degree tick marks
    ctx.strokeStyle = pal.globeMajor;
    ctx.lineWidth = 1.4;
    for (let t = 0; t < 72; t++) {
      const x = (t / 72) * w;
      const len = t % 6 === 0 ? 12 : 6;
      ctx.beginPath();
      ctx.moveTo(x, h / 2 - len);
      ctx.lineTo(x, h / 2 + len);
      ctx.stroke();
    }

    const tex = track(new THREE.CanvasTexture(c));
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
    return tex;
  }

  function createBumpNoiseTexture() {
    const size = 256;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = 115 + Math.floor(Math.random() * 26);
      img.data[i] = n;
      img.data[i + 1] = n;
      img.data[i + 2] = n;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const tex = track(new THREE.CanvasTexture(c));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  /* ---------- Calibrated Materials ---------- */

  function makeMetalMat(color, roughness, metalness) {
    return track(
      new THREE.MeshStandardMaterial({
        color,
        roughness: roughness === undefined ? 0.24 : roughness,
        metalness: metalness === undefined ? 0.88 : metalness,
        envMapIntensity: currentTheme === "dark" ? 1.35 : 1.05,
      })
    );
  }

  function makeCeramicMat(color, opacity, roughness, clearcoat) {
    const op = opacity === undefined ? 1 : opacity;
    const cc = clearcoat === undefined ? 0.28 : clearcoat;
    if (THREE.MeshPhysicalMaterial) {
      return track(
        new THREE.MeshPhysicalMaterial({
          color,
          roughness: roughness === undefined ? 0.36 : roughness,
          metalness: 0.06,
          clearcoat: cc,
          clearcoatRoughness: 0.22,
          transparent: op < 1,
          opacity: op,
          side: op < 1 ? THREE.DoubleSide : THREE.FrontSide,
          depthWrite: op >= 0.9,
          envMapIntensity: currentTheme === "dark" ? 1.15 : 0.9,
        })
      );
    }
    return track(
      new THREE.MeshStandardMaterial({
        color,
        roughness: roughness === undefined ? 0.42 : roughness,
        metalness: 0.06,
        transparent: op < 1,
        opacity: op,
        side: op < 1 ? THREE.DoubleSide : THREE.FrontSide,
        depthWrite: op >= 0.9,
      })
    );
  }

  function makeGlassMat(color, opacity) {
    const op = opacity === undefined ? 0.22 : opacity;
    return track(
      new THREE.MeshPhysicalMaterial({
        color,
        roughness: 0.08,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        transparent: true,
        opacity: op,
        side: THREE.DoubleSide,
        depthWrite: false,
        envMapIntensity: 1.5,
      })
    );
  }

  function makeGlowMat(color, intensity) {
    return track(
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: intensity === undefined ? 0.85 : intensity,
        roughness: 0.2,
        metalness: 0.1,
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

  /* ---------- Small Precision Geometry Helpers ---------- */

  function addDegreeTicks(parent, radius, count, tickLen, color, axisNormal) {
    const positions = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const len = i % 6 === 0 ? tickLen * 1.65 : tickLen;
      const r1 = radius;
      const r2 = radius + len;
      if (axisNormal === "y") {
        positions.push(Math.cos(a) * r1, 0, Math.sin(a) * r1);
        positions.push(Math.cos(a) * r2, 0, Math.sin(a) * r2);
      } else {
        positions.push(Math.cos(a) * r1, Math.sin(a) * r1, 0);
        positions.push(Math.cos(a) * r2, Math.sin(a) * r2, 0);
      }
    }
    const g = track(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const lines = new THREE.LineSegments(g, makeLineMat(color, currentTheme === "dark" ? 0.55 : 0.45));
    parent.add(lines);
    return lines;
  }

  function addTurnedFinial(parent, x, y, z, angleZ, dir, mat) {
    const pts = [
      new THREE.Vector2(0.001, 0),
      new THREE.Vector2(0.032, 0.02),
      new THREE.Vector2(0.048, 0.06),
      new THREE.Vector2(0.024, 0.11),
      new THREE.Vector2(0.038, 0.15),
      new THREE.Vector2(0.004, 0.25),
    ];
    const g = track(new THREE.LatheGeometry(pts, 24));
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    m.rotation.z = angleZ + (dir < 0 ? Math.PI : 0);
    parent.add(m);
    return m;
  }

  /* ---------- 1. Overview: Precision Celestial Armillary Sphere ---------- */

  function buildOverviewThree(group, pal) {
    const brassMat = makeMetalMat(pal.metal, 0.25, 0.9);
    const brightMetalMat = makeMetalMat(pal.metalBright, 0.18, 0.94);
    const accentMetalMat = makeMetalMat(pal.accent, 0.28, 0.72);
    const bumpTex = createBumpNoiseTexture();

    // Cartographic engraved core globe
    const coreRadius = 0.62;
    const globeTex = createGlobeTexture(pal);
    const globeGeom = track(new THREE.SphereGeometry(coreRadius, 64, 48));
    const globeMat = track(
      new THREE.MeshPhysicalMaterial({
        map: globeTex,
        bumpMap: bumpTex,
        bumpScale: 0.006,
        roughness: currentTheme === "dark" ? 0.42 : 0.56,
        metalness: currentTheme === "dark" ? 0.22 : 0.05,
        clearcoat: currentTheme === "dark" ? 0.45 : 0.18,
        clearcoatRoughness: 0.28,
        envMapIntensity: 0.9,
      })
    );
    const globe = new THREE.Mesh(globeGeom, globeMat);
    group.add(globe);
    animatedItems.push({ type: "spinY", obj: globe, speed: 0.09 });

    // Inner atmosphere / subtle glass shell hugging the globe
    const shell = new THREE.Mesh(
      track(new THREE.SphereGeometry(coreRadius + 0.028, 48, 36)),
      makeGlassMat(currentTheme === "dark" ? "#828fff" : "#f5e3cc", currentTheme === "dark" ? 0.14 : 0.09)
    );
    group.add(shell);

    // Double-beveled equatorial collar with 72 engraved degree ticks
    const eqGroup = new THREE.Group();
    const eqBand = new THREE.Mesh(
      track(new THREE.TorusGeometry(coreRadius + 0.095, 0.022, 20, 120)),
      brassMat
    );
    eqBand.rotation.x = Math.PI / 2;
    eqGroup.add(eqBand);
    const eqInner = new THREE.Mesh(
      track(new THREE.TorusGeometry(coreRadius + 0.072, 0.007, 12, 96)),
      brightMetalMat
    );
    eqInner.rotation.x = Math.PI / 2;
    eqGroup.add(eqInner);
    addDegreeTicks(eqGroup, coreRadius + 0.125, 72, 0.035, pal.metalBright, "y");
    eqGroup.rotation.z = 0.12;
    group.add(eqGroup);

    // Outer meridian cradle ring (graduated arc)
    const cradle = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.92, 0.019, 18, 128)),
      brassMat
    );
    cradle.rotation.y = Math.PI / 6;
    group.add(cradle);
    addDegreeTicks(cradle, 0.942, 48, 0.028, pal.inkSoft, "z");

    // Inclined ecliptic brass ribbon with accent rivets
    const eclipticGroup = new THREE.Group();
    const ecliptic = new THREE.Mesh(
      track(new THREE.TorusGeometry(1.06, 0.028, 16, 128)),
      accentMetalMat
    );
    ecliptic.scale.set(1, 1, 0.38);
    eclipticGroup.add(ecliptic);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const rivet = new THREE.Mesh(track(new THREE.SphereGeometry(0.02, 12, 12)), brightMetalMat);
      rivet.position.set(Math.cos(a) * 1.06, Math.sin(a) * 1.06, 0);
      eclipticGroup.add(rivet);
    }
    eclipticGroup.rotation.set(Math.PI / 2 + 0.41, 0.18, 0);
    group.add(eclipticGroup);
    animatedItems.push({ type: "spinZ", obj: eclipticGroup, speed: 0.07 });

    // Turned polar axis rod & lathed observatory finials
    const tiltZ = 0.28;
    const axis = new THREE.Mesh(track(new THREE.CylinderGeometry(0.015, 0.015, 2.52, 20)), brightMetalMat);
    axis.rotation.z = tiltZ;
    group.add(axis);

    [-1.24, 1.24].forEach((offset) => {
      const dir = offset > 0 ? 1 : -1;
      const fx = -Math.sin(tiltZ) * offset;
      const fy = Math.cos(tiltZ) * offset;
      addTurnedFinial(group, fx, fy, 0, tiltZ, dir, brassMat);
    });

    // Bearing collars where polar axis meets meridian cradle
    [-0.92, 0.92].forEach((offset) => {
      const collar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.044, 0.044, 0.07, 16)), brassMat);
      collar.position.set(-Math.sin(tiltZ) * offset, Math.cos(tiltZ) * offset, 0);
      collar.rotation.z = tiltZ;
      group.add(collar);
    });

    // Five subject orbital gimbal rings with glazed moons & satellite halos
    const subjectOrder = ["econ-hl", "business-hl", "compsci-sl", "math-ai-hl", "spanish-ab-sl"];
    const configs = [
      { r: 1.18, tube: 0.016, tilt: [0.46, 0.18, 0.2], speed: 0.46, phase: 0.5, moon: 0.088, ringed: true },
      { r: 1.31, tube: 0.013, tilt: [-0.54, 0.32, -0.22], speed: -0.36, phase: 2.2, moon: 0.072, ringed: false },
      { r: 1.44, tube: 0.016, tilt: [0.22, -0.58, 0.52], speed: 0.29, phase: 3.8, moon: 0.08, ringed: true },
      { r: 1.56, tube: 0.012, tilt: [-0.34, -0.24, -0.66], speed: -0.23, phase: 5.1, moon: 0.068, ringed: false },
      { r: 1.68, tube: 0.014, tilt: [0.68, 0.34, 0.1], speed: 0.18, phase: 1.4, moon: 0.076, ringed: true },
    ];

    subjectOrder.forEach((id, idx) => {
      const cfg = configs[idx];
      const orbitPivot = new THREE.Group();
      orbitPivot.rotation.set(cfg.tilt[0], cfg.tilt[1], cfg.tilt[2]);

      const ringMat = idx % 2 === 0 ? makeMetalMat(pal.subjects[id], 0.28, 0.72) : makeCeramicMat(pal.subjects[id], 0.92, 0.32, 0.4);
      const ring = new THREE.Mesh(track(new THREE.TorusGeometry(cfg.r, cfg.tube, 16, 128)), ringMat);
      orbitPivot.add(ring);

      const moonMat = makeCeramicMat(pal.subjects[id], 1, 0.22, 0.65);
      const moon = new THREE.Mesh(track(new THREE.SphereGeometry(cfg.moon, 28, 28)), moonMat);
      moon.position.set(Math.cos(cfg.phase) * cfg.r, Math.sin(cfg.phase) * cfg.r, 0);
      orbitPivot.add(moon);

      if (cfg.ringed) {
        const satRing = new THREE.Mesh(
          track(new THREE.TorusGeometry(cfg.moon + 0.044, 0.006, 8, 36)),
          brightMetalMat
        );
        satRing.rotation.x = Math.PI / 2.2;
        moon.add(satRing);
      }

      // Small glowing pinpoint node opposite the moon for balance
      const node = new THREE.Mesh(track(new THREE.SphereGeometry(0.024, 12, 12)), makeGlowMat(pal.metalBright, 0.4));
      node.position.set(-Math.cos(cfg.phase) * cfg.r, -Math.sin(cfg.phase) * cfg.r, 0);
      orbitPivot.add(node);

      animatedItems.push({ type: "orbit", obj: moon, r: cfg.r, speed: cfg.speed, phase: cfg.phase });
      animatedItems.push({ type: "orbit", obj: node, r: cfg.r, speed: cfg.speed, phase: cfg.phase + Math.PI });
      group.add(orbitPivot);
    });

    // Floating brass pedestal ring beneath the instrument
    const pedestal = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.68, 0.014, 12, 72)),
      brassMat
    );
    pedestal.rotation.x = Math.PI / 2;
    pedestal.position.y = -1.36;
    group.add(pedestal);

    const outerHalo = new THREE.Mesh(
      track(new THREE.TorusGeometry(1.82, 0.004, 8, 128)),
      makeCeramicMat(pal.rule, 0.45, 0.5, 0)
    );
    outerHalo.rotation.set(0.32, 0.12, -0.15);
    group.add(outerHalo);

    // Subtle floating star/dust constellation
    const starGeom = track(new THREE.OctahedronGeometry(0.022, 0));
    const starMat = makeGlowMat(pal.metalBright, currentTheme === "dark" ? 0.9 : 0.35);
    for (let i = 0; i < 20; i++) {
      const theta = i * 2.39996;
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 20);
      const dist = 1.74 + (i % 3) * 0.12;
      const star = new THREE.Mesh(starGeom, starMat);
      star.position.set(
        dist * Math.sin(phi) * Math.cos(theta),
        dist * Math.cos(phi) * 0.85,
        dist * Math.sin(phi) * Math.sin(theta)
      );
      star.rotation.set(i * 0.5, i * 0.8, 0);
      group.add(star);
    }
  }

  /* ---------- 2. Economics: Sculptural Supply & Demand Monument ---------- */

  function buildEconThree(group, pal) {
    const supplyColor = pal.subjects["econ-hl"];
    const demandColor = currentTheme === "dark" ? "#9aa6ff" : "#5e7472";
    const brassMat = makeMetalMat(pal.metal, 0.24, 0.9);
    const brightMat = makeMetalMat(pal.metalBright, 0.18, 0.94);

    // Stepped architectural plinth with engraved grid
    const plinth = new THREE.Mesh(
      track(new THREE.CylinderGeometry(1.56, 1.66, 0.09, 64)),
      makeCeramicMat(pal.clay, 1, 0.62, 0.15)
    );
    plinth.position.y = -1.08;
    group.add(plinth);

    const plinthRim = new THREE.Mesh(
      track(new THREE.TorusGeometry(1.57, 0.012, 10, 96)),
      brassMat
    );
    plinthRim.rotation.x = Math.PI / 2;
    plinthRim.position.y = -1.035;
    group.add(plinthRim);

    // Fine L-shaped price/quantity axes with arrowhead cones
    const axisY = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.016, 2.24, 16)), brassMat);
    axisY.position.set(-1.12, 0.06, 0);
    group.add(axisY);
    const coneY = new THREE.Mesh(track(new THREE.ConeGeometry(0.046, 0.14, 16)), brightMat);
    coneY.position.set(-1.12, 1.21, 0);
    group.add(coneY);

    const axisX = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.016, 2.38, 16)), brassMat);
    axisX.rotation.z = Math.PI / 2;
    axisX.position.set(0.06, -0.96, 0);
    group.add(axisX);
    const coneX = new THREE.Mesh(track(new THREE.ConeGeometry(0.046, 0.14, 16)), brightMat);
    coneX.rotation.z = -Math.PI / 2;
    coneX.position.set(1.28, -0.96, 0);
    group.add(coneX);

    // Extruded sculptural ribbon curves (Supply & Demand) with metallic edge piping
    function buildExtrudedRibbon(slope, color, zOffset, curveSign) {
      const pts = [];
      for (let i = 0; i <= 32; i++) {
        const t = -1 + (2 * i) / 32;
        const x = t * 1.12;
        const y = slope * x + 0.12 * curveSign * x * x + 0.02;
        pts.push(new THREE.Vector3(x, y, zOffset));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const ribbonTube = new THREE.Mesh(
        track(new THREE.TubeGeometry(curve, 64, 0.09, 16, false)),
        makeCeramicMat(color, 0.94, 0.24, 0.65)
      );
      ribbonTube.scale.set(1, 0.42, 2.2);
      group.add(ribbonTube);

      // Sleek bright edge rails along the top of each curve
      const railPts = pts.map((p) => new THREE.Vector3(p.x, p.y + 0.045, p.z));
      const rail = new THREE.Mesh(
        track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 48, 0.012, 8, false)),
        brightMat
      );
      group.add(rail);
    }

    buildExtrudedRibbon(0.66, supplyColor, -0.06, 0.8);
    buildExtrudedRibbon(-0.66, demandColor, 0.06, 0.8);

    // Consumer & Producer surplus translucent wedges
    const csShape = new THREE.Shape();
    csShape.moveTo(-1.02, 0.02);
    csShape.lineTo(-1.02, 0.72);
    csShape.lineTo(0, 0.02);
    csShape.closePath();
    const csMesh = new THREE.Mesh(
      track(new THREE.ShapeGeometry(csShape)),
      makeGlassMat(demandColor, 0.22)
    );
    csMesh.position.z = 0.0;
    group.add(csMesh);

    const psShape = new THREE.Shape();
    psShape.moveTo(-1.02, 0.02);
    psShape.lineTo(-1.02, -0.68);
    psShape.lineTo(0, 0.02);
    psShape.closePath();
    const psMesh = new THREE.Mesh(
      track(new THREE.ShapeGeometry(psShape)),
      makeGlassMat(supplyColor, 0.22)
    );
    psMesh.position.z = 0.0;
    group.add(psMesh);

    // Equilibrium nested gyroscope sphere
    const eqGroup = new THREE.Group();
    eqGroup.position.set(0, 0.02, 0);
    eqGroup.add(new THREE.Mesh(track(new THREE.SphereGeometry(0.145, 32, 32)), makeGlowMat(pal.surface, 0.22)));
    const eqRing1 = new THREE.Mesh(track(new THREE.TorusGeometry(0.24, 0.013, 12, 48)), brassMat);
    const eqRing2 = new THREE.Mesh(track(new THREE.TorusGeometry(0.3, 0.009, 10, 48)), brightMat);
    eqRing2.rotation.x = Math.PI / 2;
    eqGroup.add(eqRing1, eqRing2);
    group.add(eqGroup);
    animatedItems.push({ type: "spinY", obj: eqRing1, speed: 0.7 });
    animatedItems.push({ type: "spinX", obj: eqRing2, speed: -0.55 });

    // Equilibrium plumb drop-lines to P* and Q*
    const dropV = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 0.98, 10)), brassMat);
    dropV.position.set(0, -0.47, 0);
    group.add(dropV);
    const dropH = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 1.12, 10)), brassMat);
    dropH.rotation.z = Math.PI / 2;
    dropH.position.set(-0.56, 0.02, 0);
    group.add(dropH);
  }

  /* ---------- 3. Business: Architectural Strategy Pavilion ---------- */

  function buildBusinessThree(group, pal) {
    const busColor = pal.subjects["business-hl"];
    const brassMat = makeMetalMat(pal.metal, 0.22, 0.92);
    const brightMat = makeMetalMat(pal.metalBright, 0.16, 0.94);

    // Multi-tiered circular architectural base
    const base1 = new THREE.Mesh(
      track(new THREE.CylinderGeometry(1.56, 1.68, 0.1, 72)),
      makeCeramicMat(pal.stone, 1, 0.68, 0.1)
    );
    base1.position.y = -1.04;
    const base2 = new THREE.Mesh(
      track(new THREE.CylinderGeometry(1.42, 1.48, 0.08, 72)),
      makeCeramicMat(pal.clay, 1, 0.56, 0.15)
    );
    base2.position.y = -0.95;
    const rim = new THREE.Mesh(track(new THREE.TorusGeometry(1.43, 0.013, 12, 96)), brassMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.91;
    group.add(base1, base2, rim);
    addDegreeTicks(rim, 1.47, 36, 0.03, pal.metalBright, "z");

    // 10 ascending spiral fluted/beveled columns
    const pillars = [];
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const angle = -2.2 + t * 4.15;
      const radius = 0.98 - t * 0.64;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const h = 0.36 + Math.pow(t, 1.28) * 1.68;
      const r = 0.135 + t * 0.045;
      pillars.push({ x, z, h, r, peak: i === 9, t });
    }

    const trajectoryPts = [];
    pillars.forEach((p, idx) => {
      const colColor = p.peak ? busColor : idx >= 6 ? pal.accent : idx % 2 === 0 ? pal.surface : pal.clay;
      const mat = makeCeramicMat(colColor, 1, p.peak ? 0.24 : 0.42, p.peak ? 0.65 : 0.3);

      // Column shaft
      const cyl = new THREE.Mesh(track(new THREE.CylinderGeometry(p.r * 0.92, p.r, p.h, 16)), mat);
      cyl.position.set(p.x, -0.91 + p.h / 2, p.z);
      group.add(cyl);

      // Base collar ring
      const foot = new THREE.Mesh(track(new THREE.TorusGeometry(p.r * 0.98, 0.012, 10, 28)), brassMat);
      foot.rotation.x = Math.PI / 2;
      foot.position.set(p.x, -0.905, p.z);
      group.add(foot);

      // Top chamfered cap & metallic crown
      const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(p.r * 1.08, p.r * 0.92, 0.045, 24)), p.peak ? brightMat : brassMat);
      cap.position.set(p.x, -0.91 + p.h + 0.02, p.z);
      group.add(cap);

      const dome = new THREE.Mesh(
        track(new THREE.SphereGeometry(p.r * 0.72, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2)),
        mat
      );
      dome.position.set(p.x, -0.91 + p.h + 0.04, p.z);
      group.add(dome);

      trajectoryPts.push(new THREE.Vector3(p.x, -0.91 + p.h + 0.22, p.z));
    });

    // Sweeping trajectory arch connecting column milestones
    const curve = new THREE.CatmullRomCurve3(trajectoryPts);
    const arch = new THREE.Mesh(
      track(new THREE.TubeGeometry(curve, 80, 0.018, 12, false)),
      brightMat
    );
    group.add(arch);

    // Animated growth beacon travelling along the arch
    const beacon = new THREE.Mesh(track(new THREE.SphereGeometry(0.068, 24, 24)), makeGlowMat(pal.accent, 0.75));
    group.add(beacon);
    animatedItems.push({ type: "path", obj: beacon, curve, speed: 0.22, phase: 0 });
  }

  /* ---------- 4. Comp Sci: Neural Lattice & Silicon Core ---------- */

  function buildCompSciThree(group, pal) {
    const csColor = pal.subjects["compsci-sl"];
    const brightMat = makeMetalMat(pal.metalBright, 0.16, 0.95);
    const coreMat = makeCeramicMat(csColor, 0.96, 0.18, 0.85);

    // Central crystalline silicon core with rotating brass cage
    const coreCrystal = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.32, 0)), coreMat);
    group.add(coreCrystal);
    const innerKernel = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.16, 0)), makeGlowMat(pal.accent, 1.1));
    group.add(innerKernel);
    animatedItems.push({ type: "spinY", obj: coreCrystal, speed: 0.35 });
    animatedItems.push({ type: "spinX", obj: innerKernel, speed: -0.6 });

    const cage1 = new THREE.Mesh(track(new THREE.TorusGeometry(0.54, 0.012, 12, 64)), brightMat);
    const cage2 = new THREE.Mesh(track(new THREE.TorusGeometry(0.62, 0.01, 10, 64)), makeMetalMat(csColor, 0.24, 0.8));
    cage2.rotation.x = Math.PI / 2;
    group.add(cage1, cage2);
    animatedItems.push({ type: "spinY", obj: cage1, speed: -0.4 });
    animatedItems.push({ type: "spinZ", obj: cage2, speed: 0.32 });

    // Multi-shell constellation nodes
    const nodeCoords = [
      new THREE.Vector3(-1.26, 0.44, 0.34),
      new THREE.Vector3(-1.18, -0.52, -0.3),
      new THREE.Vector3(-0.88, 0.1, -0.82),
      new THREE.Vector3(-0.46, 0.94, 0.38),
      new THREE.Vector3(0.08, 0.98, -0.42),
      new THREE.Vector3(-0.18, -0.92, 0.48),
      new THREE.Vector3(0.46, -0.86, -0.46),
      new THREE.Vector3(0.92, 0.22, -0.78),
      new THREE.Vector3(1.18, 0.48, 0.28),
      new THREE.Vector3(1.24, -0.38, -0.22),
      new THREE.Vector3(0.62, 0.46, 0.88),
      new THREE.Vector3(-0.62, -0.24, 0.88),
    ];

    nodeCoords.forEach((pos, idx) => {
      const r = idx % 3 === 0 ? 0.115 : 0.085;
      const node = new THREE.Mesh(
        track(new THREE.SphereGeometry(r, 24, 24)),
        idx % 2 === 0 ? makeMetalMat(pal.subjects["compsci-sl"], 0.24, 0.72) : makeCeramicMat(pal.surface, 1, 0.22, 0.7)
      );
      node.position.copy(pos);
      const collar = new THREE.Mesh(track(new THREE.TorusGeometry(r + 0.036, 0.008, 8, 28)), brightMat);
      collar.rotation.x = idx * 0.6;
      collar.rotation.y = idx * 0.4;
      node.add(collar);
      group.add(node);
    });

    // Fiber-optic curved connections + live animated signal beads
    const linkPairs = [
      [0, 3], [0, 11], [1, 5], [1, 2], [2, 4], [2, 7],
      [3, 4], [3, 10], [4, 8], [5, 6], [5, 11], [6, 9],
      [7, 8], [7, 9], [8, 10], [10, 11],
    ];
    const fiberMat = makeCeramicMat(csColor, 0.68, 0.35, 0.5);
    const pulseMat = makeGlowMat(pal.accent, 1.0);
    const pulseGeom = track(new THREE.SphereGeometry(0.036, 12, 12));

    // Radial spokes into core
    [0, 3, 5, 7, 8, 10].forEach((nIdx, i) => {
      const a = nodeCoords[nIdx];
      const mid = a.clone().multiplyScalar(0.5);
      mid.y += (i % 2 === 0 ? 1 : -1) * 0.16;
      const c = new THREE.QuadraticBezierCurve3(a, mid, new THREE.Vector3(0, 0, 0));
      group.add(new THREE.Mesh(track(new THREE.TubeGeometry(c, 24, 0.015, 8, false)), brightMat));
      if (i % 2 === 0) {
        const bead = new THREE.Mesh(pulseGeom, pulseMat);
        group.add(bead);
        animatedItems.push({ type: "path", obj: bead, curve: c, speed: 0.45, phase: i * 0.25 });
      }
    });

    linkPairs.forEach(([aIdx, bIdx], i) => {
      const a = nodeCoords[aIdx];
      const b = nodeCoords[bIdx];
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      const lift = (i % 2 === 0 ? 1 : -1) * 0.2;
      mid.y += lift * 0.65;
      mid.z += lift * 0.45;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      group.add(new THREE.Mesh(track(new THREE.TubeGeometry(curve, 24, 0.014, 8, false)), fiberMat));

      if (i % 3 === 0) {
        const bead = new THREE.Mesh(pulseGeom, pulseMat);
        group.add(bead);
        animatedItems.push({ type: "path", obj: bead, curve, speed: 0.3 + (i % 3) * 0.1, phase: (i * 0.19) % 1 });
      }
    });
  }

  /* ---------- 5. Math AI: Topographic Saddle Manifold & Critical Points ---------- */

  function buildMathThree(group, pal) {
    const segs = 64;
    const size = 2.48;
    const surfGeom = track(new THREE.PlaneGeometry(size, size, segs, segs));
    const pos = surfGeom.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    const cLow = new THREE.Color(pal.gradLow);
    const cMid = new THREE.Color(pal.gradMid);
    const cHigh = new THREE.Color(pal.gradHigh);
    const tmp = new THREE.Color();

    function heightAt(x, z) {
      const dist = Math.sqrt(x * x + z * z);
      const fade = Math.max(0.32, 1 - Math.pow(dist / 1.88, 3));
      return 0.62 * Math.sin(x * 1.48) * Math.cos(z * 1.48) * fade;
    }

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getY(i);
      const h = heightAt(x, z);
      pos.setXYZ(i, x, h, z);

      const t = Math.max(0, Math.min(1, (h + 0.56) / 1.12));
      if (t < 0.5) tmp.copy(cLow).lerp(cMid, t * 2);
      else tmp.copy(cMid).lerp(cHigh, (t - 0.5) * 2);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    surfGeom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    surfGeom.computeVertexNormals();

    const surfMat = track(
      new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.34,
        metalness: currentTheme === "dark" ? 0.28 : 0.06,
        clearcoat: 0.48,
        clearcoatRoughness: 0.22,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.94,
      })
    );
    group.add(new THREE.Mesh(surfGeom, surfMat));

    // Orthogonal contour mesh ribs (X and Z families)
    const brightLine = makeLineMat(pal.metalBright, currentTheme === "dark" ? 0.45 : 0.42);
    for (let r = -5; r <= 5; r++) {
      const coord = (r / 5.2) * (size / 2);
      const ptsX = [];
      const ptsZ = [];
      for (let s = 0; s <= 44; s++) {
        const u = -size / 2 + (size * s) / 44;
        ptsX.push(new THREE.Vector3(u, heightAt(u, coord) + 0.012, coord));
        ptsZ.push(new THREE.Vector3(coord, heightAt(coord, u) + 0.012, u));
      }
      group.add(new THREE.Line(track(new THREE.BufferGeometry().setFromPoints(ptsX)), brightLine));
      if (r % 2 === 0) {
        group.add(new THREE.Line(track(new THREE.BufferGeometry().setFromPoints(ptsZ)), brightLine));
      }
    }

    // Recessed analytical reference grid plane beneath
    const baseGrid = new THREE.GridHelper(size, 8, pal.metal, pal.rule);
    baseGrid.position.y = -0.82;
    group.add(baseGrid);

    // Critical point markers with brass collars & plumb lines
    const brassMat = makeMetalMat(pal.metalBright, 0.18, 0.92);
    const extrema = [
      [1.06, 0],
      [-1.06, 0],
      [0, 0],
    ];
    extrema.forEach(([ex, ez]) => {
      const ey = heightAt(ex, ez);
      const dot = new THREE.Mesh(track(new THREE.SphereGeometry(0.068, 20, 20)), makeGlowMat(pal.accent, 0.8));
      dot.position.set(ex, ey + 0.08, ez);
      const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.125, 0.01, 10, 32)), brassMat);
      ring.rotation.x = Math.PI / 2;
      dot.add(ring);
      group.add(dot);

      const stemLen = Math.max(0.05, ey + 0.82);
      const plumb = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, stemLen, 8)), brassMat);
      plumb.position.set(ex, -0.82 + stemLen / 2, ez);
      group.add(plumb);
    });
  }

  /* ---------- 6. Spanish: Braided Trefoil Sculpture & Astrolabe Rings ---------- */

  function buildSpanishThree(group, pal) {
    const esColor = pal.subjects["spanish-ab-sl"];
    const brassMat = makeMetalMat(pal.metal, 0.22, 0.92);
    const brightMat = makeMetalMat(pal.metalBright, 0.16, 0.95);

    // Glossy ceramic trefoil knot centerpiece
    const knotGeom = track(new THREE.TorusKnotGeometry(0.76, 0.18, 200, 32, 2, 3));
    const knot = new THREE.Mesh(knotGeom, makeCeramicMat(esColor, 0.96, 0.22, 0.72));
    group.add(knot);

    // Fine metallic counter-wound filament hugging the knot
    const braidGeom = track(new THREE.TorusKnotGeometry(0.76, 0.032, 220, 14, 3, 5));
    const braid = new THREE.Mesh(braidGeom, brightMat);
    group.add(braid);

    // Double counter-rotating astrolabe rings with cardinal beads
    const astrolabe1 = new THREE.Group();
    const r1 = new THREE.Mesh(track(new THREE.TorusGeometry(1.36, 0.02, 16, 112)), brassMat);
    astrolabe1.add(r1);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const bead = new THREE.Mesh(track(new THREE.SphereGeometry(0.042, 16, 16)), i % 2 === 0 ? brightMat : makeGlowMat(pal.accent, 0.55));
      bead.position.set(Math.cos(a) * 1.36, Math.sin(a) * 1.36, 0);
      astrolabe1.add(bead);
    }
    astrolabe1.rotation.set(Math.PI / 2.6, 0.28, 0);
    group.add(astrolabe1);

    const astrolabe2 = new THREE.Group();
    const r2 = new THREE.Mesh(track(new THREE.TorusGeometry(1.56, 0.012, 12, 112)), makeMetalMat(esColor, 0.28, 0.76));
    astrolabe2.add(r2);
    addDegreeTicks(astrolabe2, 1.58, 48, 0.028, pal.metalBright, "z");
    astrolabe2.rotation.set(-Math.PI / 3.4, -0.4, 0.2);
    group.add(astrolabe2);

    animatedItems.push({ type: "spinZ", obj: astrolabe1, speed: 0.16 });
    animatedItems.push({ type: "spinZ", obj: astrolabe2, speed: -0.11 });
  }

  /* ---------- Scene Lifecycle ---------- */

  function applyLightsForTheme(pal) {
    if (hemiLight) {
      hemiLight.color.setHex(pal.hemiSky);
      hemiLight.groundColor.setHex(pal.hemiGround);
      hemiLight.intensity = currentTheme === "dark" ? 0.7 : 0.92;
    }
    if (keyLight) {
      keyLight.color.setHex(pal.keyColor);
      keyLight.intensity = currentTheme === "dark" ? 1.1 : 0.95;
    }
    if (rimLight) {
      rimLight.color.setHex(pal.rimColor);
      rimLight.intensity = currentTheme === "dark" ? 0.95 : 0.58;
    }
    if (fillLight) {
      fillLight.color.setHex(pal.fillColor);
      fillLight.intensity = currentTheme === "dark" ? 0.55 : 0.4;
    }
    if (renderer) {
      renderer.toneMappingExposure = pal.exposure;
    }
  }

  function rebuildThreeScene() {
    if (!scene || !pivot) return;
    while (pivot.children.length > 0) {
      pivot.remove(pivot.children[0]);
    }
    animatedItems = [];
    clearDisposables();

    const pal = palette();
    applyLightsForTheme(pal);
    buildStudioEnvMap(pal);
    activeGroup = new THREE.Group();

    if (currentMode === "econ-hl") buildEconThree(activeGroup, pal);
    else if (currentMode === "business-hl") buildBusinessThree(activeGroup, pal);
    else if (currentMode === "compsci-sl") buildCompSciThree(activeGroup, pal);
    else if (currentMode === "math-ai-hl") buildMathThree(activeGroup, pal);
    else if (currentMode === "spanish-ab-sl") buildSpanishThree(activeGroup, pal);
    else buildOverviewThree(activeGroup, pal);

    pivot.add(activeGroup);
    orbit.scalePulse = 0.88;
  }

  /* ---------- Canvas 2D Fallback ---------- */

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
          const y = 0.5 * Math.sin(x * 1.48) * Math.cos(z * 1.48);
          pts.push([x, y, z]);
        }
        paths.push({ pts, color: primary, width: 1.8 });
      }
    } else if (mode === "econ-hl") {
      for (let zIdx = -1; zIdx <= 1; zIdx++) {
        const z = zIdx * 0.14;
        const sPts = [];
        const dPts = [];
        for (let i = 0; i <= 24; i++) {
          const x = -1.1 + (2.2 * i) / 24;
          sPts.push([x, 0.66 * x + 0.1 * x * x, z]);
          dPts.push([x, -0.66 * x + 0.1 * x * x, -z]);
        }
        paths.push({ pts: sPts, color: primary, width: 2.2 });
        paths.push({ pts: dPts, color: pal.metalBright, width: 1.6 });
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
          const r = 0.96 + idx * 0.14;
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
      fallbackCtx.globalAlpha = 0.88;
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
        orbit.rotY += 0.0028;
      }
    }

    orbit.scalePulse += (1 - orbit.scalePulse) * 0.1;

    if (isWebGL && renderer && scene && camera && pivot) {
      pivot.rotation.x = orbit.rotX;
      pivot.rotation.y = orbit.rotY;
      pivot.position.y = reduced ? 0 : Math.sin(elapsed * 0.85) * 0.055;
      pivot.scale.setScalar(orbit.scalePulse);

      if (!reduced && animatedItems.length) {
        for (const item of animatedItems) {
          if (item.type === "orbit") {
            const a = item.phase + elapsed * item.speed;
            item.obj.position.set(Math.cos(a) * item.r, Math.sin(a) * item.r, 0);
          } else if (item.type === "spinY") {
            item.obj.rotation.y = elapsed * item.speed;
          } else if (item.type === "spinX") {
            item.obj.rotation.x = elapsed * item.speed;
          } else if (item.type === "spinZ") {
            item.obj.rotation.z = elapsed * item.speed;
          } else if (item.type === "path") {
            const u = (item.phase + elapsed * item.speed) % 1;
            item.obj.position.copy(item.curve.getPointAt(u < 0 ? u + 1 : u));
          }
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
        if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
        if (THREE.ACESFilmicToneMapping) renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.domElement.className = "scene-webgl-canvas";
        container.appendChild(renderer.domElement);

        const pal = palette();
        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(35, w / h, 0.1, 40);
        camera.position.set(0, 0.25, 6.45);

        hemiLight = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, 0.85);
        keyLight = new THREE.DirectionalLight(pal.keyColor, 1.0);
        keyLight.position.set(4.5, 6.5, 5.2);
        rimLight = new THREE.DirectionalLight(pal.rimColor, 0.72);
        rimLight.position.set(-4.5, -2.5, -3.5);
        fillLight = new THREE.PointLight(pal.fillColor, 0.45, 18);
        fillLight.position.set(-3.2, 2.2, 3.8);
        scene.add(hemiLight, keyLight, rimLight, fillLight);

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
    animatedItems = [];
    clearDisposables();
    if (envRT) {
      try {
        envRT.dispose();
      } catch (_) {}
      envRT = null;
    }
    if (pmrem) {
      try {
        pmrem.dispose();
      } catch (_) {}
      pmrem = null;
    }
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
    fillLight = null;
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
