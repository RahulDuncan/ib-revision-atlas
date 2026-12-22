/* ==========================================================
   IB Economics HL — Interactive Diagram Lab Engine
   14 shiftable/parameterized SVG diagrams (6 Micro, 4 Macro, 4 Global)
   Theme-aware using Atlas CSS variables.
   ========================================================== */
(function () {
  "use strict";

  const W = 440;
  const H = 265;
  const PL = 46;
  const PR = 18;
  const PT = 18;
  const PB = 38;
  const PW = W - PL - PR;
  const PH = H - PT - PB;

  const X = (q) => (PL + (Math.max(0, Math.min(100, q)) / 100) * PW).toFixed(1);
  const Y = (p) => (PT + (1 - Math.max(0, Math.min(100, p)) / 100) * PH).toFixed(1);

  const C = {
    ink: "var(--ink)",
    soft: "var(--ink-soft)",
    faint: "var(--ink-faint)",
    rule: "var(--rule-strong)",
    card: "var(--card)",
    sunk: "var(--sunk)",
    blue: "#2E6F95",
    red: "#B5483A",
    green: "#3E7A5A",
    amber: "#B87A2B",
    purple: "#6B528C",
    blueFill: "rgba(46,111,149,0.16)",
    redFill: "rgba(181,72,58,0.17)",
    greenFill: "rgba(62,122,90,0.16)",
    amberFill: "rgba(184,122,43,0.18)",
    purpleFill: "rgba(107,82,140,0.16)",
  };

  function svgShell(yLabel, xLabel, body) {
    return `
      <svg class="diagram-lab-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(yLabel)} vs ${esc(xLabel)}">
        <defs>
          <marker id="econ-arrow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="${C.rule}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
          </marker>
        </defs>
        <g stroke="var(--rule)" stroke-width="1" opacity="0.55">
          <line x1="${PL}" y1="${Y(25)}" x2="${W - PR}" y2="${Y(25)}" />
          <line x1="${PL}" y1="${Y(50)}" x2="${W - PR}" y2="${Y(50)}" />
          <line x1="${PL}" y1="${Y(75)}" x2="${W - PR}" y2="${Y(75)}" />
          <line x1="${X(25)}" y1="${PT}" x2="${X(25)}" y2="${H - PB}" />
          <line x1="${X(50)}" y1="${PT}" x2="${X(50)}" y2="${H - PB}" />
          <line x1="${X(75)}" y1="${PT}" x2="${X(75)}" y2="${H - PB}" />
        </g>
        ${body}
        <g stroke="${C.ink}" stroke-width="1.6" fill="none">
          <line x1="${PL}" y1="${H - PB}" x2="${PL}" y2="${PT - 4}" />
          <line x1="${PL}" y1="${H - PB}" x2="${W - PR + 4}" y2="${H - PB}" />
        </g>
        <text x="14" y="${PT + PH / 2}" fill="${C.soft}" font-size="11" font-family="var(--sans)" text-anchor="middle" transform="rotate(-90 14 ${PT + PH / 2})">${esc(yLabel)}</text>
        <text x="${PL + PW / 2}" y="${H - 9}" fill="${C.soft}" font-size="11" font-family="var(--sans)" text-anchor="middle">${esc(xLabel)}</text>
      </svg>
    `;
  }

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function dashLine(x1, y1, x2, y2, color) {
    return `<line x1="${X(x1)}" y1="${Y(y1)}" x2="${X(x2)}" y2="${Y(y2)}" stroke="${color || C.faint}" stroke-width="1" stroke-dasharray="4 3" />`;
  }

  function dot(q, p, color, r) {
    return `<circle cx="${X(q)}" cy="${Y(p)}" r="${r || 3.8}" fill="${color || C.ink}" />`;
  }

  function label(q, p, txt, color, anchor, dx, dy, weight) {
    const px = Number(X(q)) + (dx || 0);
    const py = Number(Y(p)) + (dy || 0);
    return `<text x="${px.toFixed(1)}" y="${py.toFixed(1)}" fill="${color || C.ink}" font-size="10.5" font-weight="${weight || 600}" font-family="var(--mono)" text-anchor="${anchor || "start"}">${esc(txt)}</text>`;
  }

  function poly(pts, fill, stroke, op) {
    const d = pts.map(([q, p]) => `${X(q)},${Y(p)}`).join(" ");
    return `<polygon points="${d}" fill="${fill}" stroke="${stroke || "none"}" stroke-width="${stroke ? 0.9 : 0}" opacity="${op ?? 1}" />`;
  }

  function lineSeg(q1, p1, q2, p2, color, width, dash) {
    return `<line x1="${X(q1)}" y1="${Y(p1)}" x2="${X(q2)}" y2="${Y(p2)}" stroke="${color}" stroke-width="${width || 2.2}" ${dash ? `stroke-dasharray="${dash}"` : ""} stroke-linecap="round" />`;
  }

  function lineClipped(fnP, color, width, dash, qMin = 0, qMax = 100) {
    const pts = [];
    for (let q = qMin; q <= qMax; q += 1) {
      const p = fnP(q);
      if (p >= 0 && p <= 100) pts.push(`${X(q)},${Y(p)}`);
    }
    if (pts.length < 2) return "";
    return `<polyline points="${pts.join(" ")}" fill="none" stroke="${color}" stroke-width="${width || 2.2}" ${dash ? `stroke-dasharray="${dash}"` : ""} stroke-linecap="round" />`;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /* =========================================================
     14 LAB DEFINITIONS
     Each lab has: defaults, controls[], render(state) -> { svg, readouts[], note }
     ========================================================= */

  const LABS = {
    "lab-demand-supply": {
      defaults: { dShift: 0, sShift: 0 },
      controls: [
        { key: "dShift", label: "Demand shift (D)", type: "range", min: -25, max: 25, step: 1 },
        { key: "sShift", label: "Supply shift (S)", type: "range", min: -25, max: 25, step: 1 },
      ],
      render(st) {
        // Base: D: P = 95 - 0.9Q, S: P = 5 + 0.9Q => Qe=50, Pe=50
        const dInt = 95 + st.dShift;
        const sInt = 5 - st.sShift; // shifting supply right lowers vertical intercept
        const qe = clamp((dInt - sInt) / 1.8, 5, 95);
        const pe = clamp(sInt + 0.9 * qe, 5, 95);
        const cs = 0.5 * qe * (dInt - pe);
        const ps = 0.5 * qe * (pe - sInt);
        const baseD = (q) => 95 - 0.9 * q;
        const curD = (q) => dInt - 0.9 * q;
        const baseS = (q) => 5 + 0.9 * q;
        const curS = (q) => sInt + 0.9 * q;

        let body = "";
        body += poly([[0, Math.min(100, dInt)], [0, pe], [qe, pe]], C.blueFill);
        body += poly([[0, Math.max(0, sInt)], [0, pe], [qe, pe]], C.greenFill);
        if (st.dShift !== 0) body += lineClipped(baseD, C.blue, 1.3, "4 3");
        if (st.sShift !== 0) body += lineClipped(baseS, C.amber, 1.3, "4 3");
        body += lineClipped(curD, C.blue, 2.4);
        body += lineClipped(curS, C.amber, 2.4);
        body += dashLine(qe, 0, qe, pe);
        body += dashLine(0, pe, qe, pe);
        body += dot(qe, pe, C.ink, 4.2);
        body += label(qe, 0, `Qe=${qe.toFixed(0)}`, C.ink, "middle", 0, 13);
        body += label(0, pe, `Pe=${pe.toFixed(0)}`, C.ink, "end", -5, 3);
        body += label(12, clamp(pe + 12, 8, 92), "CS", C.blue, "start");
        body += label(12, clamp(pe - 12, 8, 92), "PS", C.green, "start");
        body += label(86, clamp(curD(86) + 5, 6, 94), st.dShift ? "D₂" : "D₁", C.blue);
        body += label(86, clamp(curS(86) - 6, 6, 94), st.sShift ? "S₂" : "S₁", C.amber);

        let gapNote = "Market clears cleanly at equilibrium (Qd = Qs).";
        if (st.dShift > 0 && st.sShift <= 0) gapNote = "Higher demand creates excess demand at P₁, bidding price upward to Pe.";
        else if (st.dShift < 0 && st.sShift >= 0) gapNote = "Lower demand creates excess supply at P₁, putting downward pressure on price.";
        else if (st.sShift > 0) gapNote = "Outward supply shift creates excess supply at P₁, lowering Pe and raising Qe.";
        else if (st.sShift < 0) gapNote = "Leftward supply shock creates excess demand at P₁, pushing Pe up and Qe down.";

        return {
          svg: svgShell("Price (P)", "Quantity (Q)", body),
          readouts: [
            { label: "Pe", value: pe.toFixed(1) },
            { label: "Qe", value: qe.toFixed(1) },
            { label: "CS", value: Math.max(0, cs).toFixed(0) },
            { label: "PS", value: Math.max(0, ps).toFixed(0) },
          ],
          note: gapNote,
        };
      },
    },

    "lab-indirect-tax": {
      defaults: { tax: 22, pedSlope: 1.0, pesSlope: 0.9 },
      controls: [
        { key: "tax", label: "Tax per unit (t)", type: "range", min: 6, max: 40, step: 1 },
        { key: "pedSlope", label: "Demand steepness (inelastic →)", type: "range", min: 0.35, max: 2.0, step: 0.05 },
        { key: "pesSlope", label: "Supply steepness (inelastic →)", type: "range", min: 0.35, max: 2.0, step: 0.05 },
      ],
      render(st) {
        const md = st.pedSlope;
        const ms = st.pesSlope;
        const qe = 50;
        const pe = 50;
        const ad = pe + md * qe;
        const as = pe - ms * qe;
        const qt = clamp((ad - (as + st.tax)) / (md + ms), 4, 90);
        const pc = ad - md * qt;
        const pp = pc - st.tax;
        const consBurden = Math.max(0, (pc - pe) * qt);
        const prodBurden = Math.max(0, (pe - pp) * qt);
        const rev = st.tax * qt;
        const dwl = 0.5 * st.tax * (qe - qt);
        const consPct = (pc - pe) / st.tax * 100;

        const D = (q) => ad - md * q;
        const S1 = (q) => as + ms * q;
        const S2 = (q) => as + st.tax + ms * q;

        let body = "";
        body += poly([[0, pe], [0, pc], [qt, pc], [qt, pe]], C.blueFill);
        body += poly([[0, pp], [0, pe], [qt, pe], [qt, pp]], C.amberFill);
        body += poly([[qt, pc], [qt, pp], [qe, pe]], C.redFill, C.red);
        body += lineClipped(D, C.blue, 2.3);
        body += lineClipped(S1, C.amber, 1.8, "4 3");
        body += lineClipped(S2, C.red, 2.3);
        body += dashLine(qt, 0, qt, pc);
        body += dashLine(qe, 0, qe, pe);
        body += dashLine(0, pc, qt, pc);
        body += dashLine(0, pe, qe, pe);
        body += dashLine(0, pp, qt, pp);
        body += dot(qe, pe, C.faint, 3.2);
        body += dot(qt, pc, C.ink, 3.8);
        body += dot(qt, pp, C.ink, 3.4);
        body += label(0, pc, `Pc=${pc.toFixed(0)}`, C.blue, "end", -4, 3);
        body += label(0, pp, `Pp=${pp.toFixed(0)}`, C.amber, "end", -4, 3);
        body += label(qt, 0, `Qt=${qt.toFixed(0)}`, C.ink, "middle", 0, 13);
        body += label(qe, 0, `Qe`, C.faint, "middle", 0, 24);
        body += label(qt + (qe - qt) * 0.3, pe + 1, "DWL", C.red, "start", 2, 0);

        return {
          svg: svgShell("Price (P)", "Quantity (Q)", body),
          readouts: [
            { label: "Consumer share", value: `${consPct.toFixed(0)}%` },
            { label: "Producer share", value: `${(100 - consPct).toFixed(0)}%` },
            { label: "Tax rev", value: rev.toFixed(0) },
            { label: "DWL", value: dwl.toFixed(0) },
          ],
          note: consPct > 55
            ? "Demand is more inelastic than supply → consumers bear most of the tax burden."
            : consPct < 45
              ? "Supply is more inelastic than demand → producers bear most of the tax burden."
              : "Similar elasticities → tax burden is split roughly evenly.",
        };
      },
    },

    "lab-subsidy": {
      defaults: { sub: 20, md: 0.9 },
      controls: [
        { key: "sub", label: "Subsidy per unit (s)", type: "range", min: 6, max: 36, step: 1 },
        { key: "md", label: "Demand steepness (inelastic →)", type: "range", min: 0.4, max: 1.8, step: 0.05 },
      ],
      render(st) {
        const md = st.md;
        const ms = 0.85;
        const qe = 46;
        const pe = 50;
        const ad = pe + md * qe;
        const as = pe - ms * qe;
        const qs = clamp((ad - (as - st.sub)) / (md + ms), qe + 2, 92);
        const pc = ad - md * qs;
        const pp = pc + st.sub;
        const govCost = st.sub * qs;
        const dwl = 0.5 * st.sub * (qs - qe);

        const D = (q) => ad - md * q;
        const S1 = (q) => as + ms * q;
        const S2 = (q) => as - st.sub + ms * q;

        let body = "";
        body += poly([[0, pc], [0, pp], [qs, pp], [qs, pc]], C.greenFill);
        body += poly([[qe, pe], [qs, pp], [qs, pc]], C.redFill, C.red);
        body += lineClipped(D, C.blue, 2.3);
        body += lineClipped(S1, C.amber, 1.8, "4 3");
        body += lineClipped(S2, C.green, 2.3);
        body += dashLine(qe, 0, qe, pe);
        body += dashLine(qs, 0, qs, pp);
        body += dashLine(0, pc, qs, pc);
        body += dashLine(0, pp, qs, pp);
        body += dot(qe, pe, C.faint, 3.2);
        body += dot(qs, pc, C.ink, 3.6);
        body += dot(qs, pp, C.green, 3.6);
        body += label(0, pp, `Pp=${pp.toFixed(0)}`, C.green, "end", -4, 3);
        body += label(0, pc, `Pc=${pc.toFixed(0)}`, C.blue, "end", -4, 3);
        body += label(qe, 0, "Qe", C.faint, "middle", 0, 13);
        body += label(qs, 0, `Qs=${qs.toFixed(0)}`, C.ink, "middle", 0, 13);
        body += label(qe + 3, pe + 1, "WL", C.red, "start");

        return {
          svg: svgShell("Price (P)", "Quantity (Q)", body),
          readouts: [
            { label: "Pc (buyers)", value: pc.toFixed(1) },
            { label: "Pp (firms)", value: pp.toFixed(1) },
            { label: "Gov cost", value: govCost.toFixed(0) },
            { label: "Welfare loss", value: dwl.toFixed(0) },
          ],
          note: "Total subsidy outlay (green box) exceeds the combined consumer + producer surplus gain by the red welfare loss triangle.",
        };
      },
    },

    "lab-price-controls": {
      defaults: { mode: "ceiling", price: 32 },
      controls: [
        { key: "mode", label: "Control type", type: "select", options: [["ceiling", "Price Ceiling (Pmax)"], ["floor", "Price Floor (Pmin)"]] },
        { key: "price", label: "Regulated price", type: "range", min: 15, max: 85, step: 1 },
      ],
      render(st) {
        const D = (q) => 95 - 0.9 * q;
        const S = (q) => 5 + 0.9 * q;
        const qe = 50, pe = 50;
        const p = st.price;
        const qd = clamp((95 - p) / 0.9, 0, 100);
        const qs = clamp((p - 5) / 0.9, 0, 100);
        const binding = st.mode === "ceiling" ? p < pe : p > pe;

        let body = "";
        body += lineClipped(D, C.blue, 2.3);
        body += lineClipped(S, C.amber, 2.3);
        if (binding) {
          const qLo = Math.min(qd, qs);
          const qHi = Math.max(qd, qs);
          const dAtLo = D(qLo);
          const sAtLo = S(qLo);
          body += poly([[qLo, sAtLo], [qLo, dAtLo], [qe, pe]], C.redFill, C.red);
          body += lineSeg(0, p, 95, p, C.red, 2, "6 4");
          body += lineSeg(qLo, p, qHi, p, C.red, 3);
          body += dashLine(qLo, 0, qLo, dAtLo);
          body += dashLine(qHi, 0, qHi, p);
          body += dot(qLo, p, C.red, 3.8);
          body += dot(qHi, p, C.red, 3.8);
          body += label(qLo, 0, st.mode === "ceiling" ? "Qs" : "Qd", C.red, "middle", 0, 13);
          body += label(qHi, 0, st.mode === "ceiling" ? "Qd" : "Qs", C.red, "middle", 0, 13);
          body += label((qLo + qHi) / 2, p, st.mode === "ceiling" ? "Shortage" : "Surplus", C.red, "middle", 0, st.mode === "ceiling" ? -8 : 14);
        } else {
          body += lineSeg(0, p, 95, p, C.faint, 1.8, "6 4");
          body += dashLine(qe, 0, qe, pe);
        }
        body += dot(qe, pe, C.ink, 3.8);
        body += label(0, p, st.mode === "ceiling" ? "Pmax" : "Pmin", binding ? C.red : C.faint, "end", -4, 3);
        body += label(qe, 0, "Qe", C.ink, "middle", 0, 24);

        const gap = binding ? Math.abs(qd - qs) : 0;
        const dwl = binding ? 0.5 * Math.abs(p - pe) * (qe - Math.min(qd, qs)) : 0;

        return {
          svg: svgShell("Price (P)", "Quantity (Q)", body),
          readouts: [
            { label: "Status", value: binding ? "Binding" : "Non-binding" },
            { label: st.mode === "ceiling" ? "Shortage" : "Surplus", value: gap.toFixed(1) },
            { label: "Traded Q", value: (binding ? Math.min(qd, qs) : qe).toFixed(1) },
            { label: "DWL", value: dwl.toFixed(0) },
          ],
          note: !binding
            ? "Non-binding control: market remains at equilibrium (Pe = 50, Qe = 50)."
            : st.mode === "ceiling"
              ? "Binding ceiling causes excess demand (Qd > Qs), queueing, and parallel-market incentives."
              : "Binding floor creates excess supply (Qs > Qd) that requires government buying or storage.",
        };
      },
    },

    "lab-externality": {
      defaults: { type: "neg-prod", wedge: 22 },
      controls: [
        {
          key: "type",
          label: "Externality type",
          type: "select",
          options: [
            ["neg-prod", "Negative Production (MSC > MPC)"],
            ["neg-cons", "Negative Consumption (MPB > MSB)"],
            ["pos-cons", "Positive Consumption (MSB > MPB)"],
          ],
        },
        { key: "wedge", label: "External cost/benefit size", type: "range", min: 8, max: 36, step: 1 },
      ],
      render(st) {
        const w = st.wedge;
        let body = "";
        let qm = 50, qStar = 36, pm = 50, pStar = 60, dwl = 0, note = "";

        if (st.type === "neg-prod") {
          const MPB = (q) => 92 - 0.85 * q;
          const MPC = (q) => 12 + 0.75 * q;
          const MSC = (q) => 12 + w + 0.75 * q;
          qm = (92 - 12) / 1.6;
          pm = MPC(qm);
          qStar = (92 - (12 + w)) / 1.6;
          pStar = MSC(qStar);
          dwl = 0.5 * w * (qm - qStar);
          body += poly([[qStar, pStar], [qm, pm], [qm, MSC(qm)]], C.redFill, C.red);
          body += lineClipped(MPB, C.blue, 2.2);
          body += lineClipped(MPC, C.amber, 2.1, "4 3");
          body += lineClipped(MSC, C.red, 2.4);
          body += label(86, clamp(MPB(86) - 5, 8, 90), "MPB=MSB", C.blue, "end");
          body += label(82, clamp(MPC(82) - 5, 8, 90), "MPC", C.amber, "end");
          body += label(70, clamp(MSC(70) + 5, 8, 94), "MSC", C.red, "end");
          note = `Market overproduces by ${(qm - qStar).toFixed(1)} units. Optimal Pigouvian tax ≈ ${w.toFixed(0)}.`;
        } else if (st.type === "neg-cons") {
          const MPB = (q) => 92 - 0.85 * q;
          const MSB = (q) => 92 - w - 0.85 * q;
          const MPC = (q) => 12 + 0.75 * q;
          qm = (92 - 12) / 1.6;
          pm = MPC(qm);
          qStar = (92 - w - 12) / 1.6;
          pStar = MSB(qStar);
          dwl = 0.5 * w * (qm - qStar);
          body += poly([[qStar, pStar], [qm, pm], [qm, MSB(qm)]], C.redFill, C.red);
          body += lineClipped(MPB, C.blue, 2.1, "4 3");
          body += lineClipped(MSB, C.red, 2.4);
          body += lineClipped(MPC, C.amber, 2.2);
          body += label(88, clamp(MPB(88) + 6, 8, 94), "MPB", C.blue, "end");
          body += label(82, clamp(MSB(82) - 5, 8, 90), "MSB", C.red, "end");
          body += label(84, clamp(MPC(84) + 5, 8, 92), "MPC=MSC", C.amber, "end");
          note = `Demerit good is overconsumed by ${(qm - qStar).toFixed(1)} units. Arrow of DWL points toward Q*.`;
        } else {
          const MPB = (q) => 78 - 0.8 * q;
          const MSB = (q) => 78 + w - 0.8 * q;
          const MPC = (q) => 12 + 0.75 * q;
          qm = (78 - 12) / 1.55;
          pm = MPC(qm);
          qStar = (78 + w - 12) / 1.55;
          pStar = MSB(qStar);
          dwl = 0.5 * w * (qStar - qm);
          body += poly([[qm, pm], [qm, MSB(qm)], [qStar, pStar]], C.greenFill, C.green);
          body += lineClipped(MPB, C.blue, 2.1, "4 3");
          body += lineClipped(MSB, C.green, 2.4);
          body += lineClipped(MPC, C.amber, 2.2);
          body += label(80, clamp(MPB(80) - 5, 8, 90), "MPB", C.blue, "end");
          body += label(84, clamp(MSB(84) + 6, 8, 94), "MSB", C.green, "end");
          body += label(84, clamp(MPC(84) - 5, 8, 90), "MPC=MSC", C.amber, "end");
          note = `Merit good is underconsumed by ${(qStar - qm).toFixed(1)} units. Optimal Pigouvian subsidy ≈ ${w.toFixed(0)}.`;
        }

        body += dashLine(qm, 0, qm, pm);
        body += dashLine(qStar, 0, qStar, pStar);
        body += dot(qm, pm, C.ink, 3.8);
        body += dot(qStar, pStar, C.green, 3.8);
        body += label(qm, 0, "Qm", C.ink, "middle", 0, 13);
        body += label(qStar, 0, "Q*", C.green, "middle", 0, 24);

        return {
          svg: svgShell("P, Costs & Benefits", "Quantity (Q)", body),
          readouts: [
            { label: "Qm (market)", value: qm.toFixed(1) },
            { label: "Q* (optimum)", value: qStar.toFixed(1) },
            { label: "Gap", value: Math.abs(qm - qStar).toFixed(1) },
            { label: "Welfare loss", value: dwl.toFixed(0) },
          ],
          note,
        };
      },
    },

    "lab-monopoly": {
      defaults: { demand: 92, mc: 28, regime: "monopoly" },
      controls: [
        { key: "regime", label: "Benchmark", type: "select", options: [["monopoly", "Monopoly (MC = MR)"], ["competitive", "Allocative Eff. (P = MC)"]] },
        { key: "demand", label: "Market demand level", type: "range", min: 68, max: 100, step: 1 },
        { key: "mc", label: "Marginal cost (MC)", type: "range", min: 14, max: 48, step: 1 },
      ],
      render(st) {
        const a = st.demand;
        const b = 0.85;
        const AR = (q) => a - b * q;
        const MR = (q) => a - 2 * b * q;
        const mc = st.mc;
        const qm = clamp((a - mc) / (2 * b), 6, 85);
        const pm = AR(qm);
        const qc = clamp((a - mc) / b, 10, 96);
        const pc = mc;
        const ac = mc + 6 + 0.08 * (qm - 35) * (qm - 35) / 20;
        const profit = (pm - ac) * qm;
        const dwl = 0.5 * (pm - mc) * (qc - qm);

        let body = "";
        if (st.regime === "monopoly") {
          body += poly([[0, ac], [0, pm], [qm, pm], [qm, ac]], profit >= 0 ? C.greenFill : C.redFill);
          body += poly([[qm, pm], [qm, mc], [qc, mc]], C.redFill, C.red);
        }
        body += lineClipped(AR, C.blue, 2.3);
        body += lineClipped(MR, C.purple, 2.0, "5 3");
        body += lineSeg(0, mc, 98, mc, C.amber, 2.2);
        body += lineSeg(0, ac, 98, ac, C.faint, 1.5, "3 3");
        body += dashLine(qm, 0, qm, pm);
        body += dashLine(0, pm, qm, pm);
        body += dashLine(qc, 0, qc, pc);
        body += dot(qm, mc, C.purple, 3.6);
        body += dot(qm, pm, C.blue, 4);
        body += dot(qc, pc, C.green, 3.8);
        body += label(qm, 0, "Qm", C.blue, "middle", 0, 13);
        body += label(qc, 0, "Qc", C.green, "middle", 0, 13);
        body += label(0, pm, "Pm", C.blue, "end", -4, 3);
        body += label(0, mc, "MC", C.amber, "end", -4, 3);
        body += label(qm + 2, mc + 5, st.regime === "monopoly" ? "DWL" : "", C.red, "start");
        body += label(86, clamp(AR(86) + 5, 8, 94), "AR=D", C.blue, "end");
        body += label(clamp((a - 10) / (2 * b), 15, 65), 10, "MR", C.purple, "start");

        return {
          svg: svgShell("P, Costs & Rev", "Quantity (Q)", body),
          readouts: [
            { label: st.regime === "monopoly" ? "Pm" : "Pc", value: (st.regime === "monopoly" ? pm : pc).toFixed(1) },
            { label: st.regime === "monopoly" ? "Qm" : "Qc", value: (st.regime === "monopoly" ? qm : qc).toFixed(1) },
            { label: "Abn. profit", value: (st.regime === "monopoly" ? profit : 0).toFixed(0) },
            { label: "DWL", value: (st.regime === "monopoly" ? dwl : 0).toFixed(0) },
          ],
          note: st.regime === "monopoly"
            ? "Monopoly sets MC = MR then reads Pm off AR, restricting output below Qc and generating DWL."
            : "At allocative efficiency (P = MC), consumer + producer surplus is maximized and DWL = 0.",
        };
      },
    },

    "lab-new-classical": {
      defaults: { adShift: 0, srasShift: 0, lrasShift: 0 },
      controls: [
        { key: "adShift", label: "AD shift", type: "range", min: -25, max: 25, step: 1 },
        { key: "srasShift", label: "SRAS shift", type: "range", min: -25, max: 25, step: 1 },
        { key: "lrasShift", label: "LRAS shift", type: "range", min: -15, max: 20, step: 1 },
      ],
      render(st) {
        const yp = clamp(50 + st.lrasShift, 25, 80);
        const adInt = 95 + st.adShift;
        const srasInt = 5 - st.srasShift;
        const y = clamp((adInt - srasInt) / 1.8, 10, 92);
        const pl = clamp(srasInt + 0.9 * y, 8, 94);
        const gap = y - yp;

        const AD1 = (q) => 95 - 0.9 * q;
        const AD2 = (q) => adInt - 0.9 * q;
        const SR1 = (q) => 5 + 0.9 * q;
        const SR2 = (q) => srasInt + 0.9 * q;

        let body = "";
        if (Math.abs(gap) > 1.5) {
          body += poly([[yp, 0], [y, 0], [y, 100], [yp, 100]], gap > 0 ? C.redFill : C.blueFill, "none", 0.5);
        }
        body += lineSeg(yp, 0, yp, 98, C.green, 2.4);
        if (st.adShift !== 0) body += lineClipped(AD1, C.blue, 1.3, "4 3");
        if (st.srasShift !== 0) body += lineClipped(SR1, C.amber, 1.3, "4 3");
        body += lineClipped(AD2, C.blue, 2.4);
        body += lineClipped(SR2, C.amber, 2.4);
        body += dashLine(y, 0, y, pl);
        body += dashLine(0, pl, y, pl);
        body += dot(y, pl, C.ink, 4);
        body += label(yp, 94, "LRAS", C.green, "middle", 0, -4);
        body += label(yp, 0, "Yp", C.green, "middle", 0, 24);
        body += label(y, 0, `Y=${y.toFixed(0)}`, C.ink, "middle", 0, 13);
        body += label(0, pl, `PL=${pl.toFixed(0)}`, C.ink, "end", -4, 3);
        body += label(86, clamp(AD2(86) + 5, 8, 92), "AD", C.blue);
        body += label(86, clamp(SR2(86) - 6, 8, 92), "SRAS", C.amber);

        let status = "LR Equilibrium";
        let note = "Economy is operating at potential output (Y = Yp).";
        if (gap > 2) {
          status = "Inflationary gap";
          note = `Y exceeds Yp by ${gap.toFixed(0)}. Tight labor markets push wages up, eventually shifting SRAS left back to LRAS.`;
        } else if (gap < -2) {
          status = "Deflationary gap";
          note = `Y is ${Math.abs(gap).toFixed(0)} below Yp. In New Classical theory, falling wages shift SRAS right to self-correct.`;
        }

        return {
          svg: svgShell("Price Level (PL)", "Real GDP (Y)", body),
          readouts: [
            { label: "PL", value: pl.toFixed(1) },
            { label: "Real Y", value: y.toFixed(1) },
            { label: "Gap (Y−Yp)", value: (gap >= 0 ? "+" : "") + gap.toFixed(1) },
            { label: "State", value: status },
          ],
          note,
        };
      },
    },

    "lab-keynesian-adas": {
      defaults: { adPos: 32 },
      controls: [
        { key: "adPos", label: "Aggregate Demand (AD) level", type: "range", min: 15, max: 98, step: 1 },
      ],
      render(st) {
        // Piecewise Keynesian AS:
        // Phase 1: y in [0, 38], PL = 22
        // Phase 2: y in [38, 76], curved up from 22 to 72
        // Phase 3: y = 76, PL from 72 to 98
        const asPts = [];
        for (let q = 0; q <= 38; q += 2) asPts.push([q, 22]);
        for (let q = 40; q <= 76; q += 2) {
          const t = (q - 38) / 38;
          asPts.push([q, 22 + 50 * Math.pow(t, 2.2)]);
        }
        asPts.push([76, 98]);

        const asFn = (q) => {
          if (q <= 38) return 22;
          if (q >= 76) return 98;
          const t = (q - 38) / 38;
          return 22 + 50 * Math.pow(t, 2.2);
        };

        const adInt = 30 + st.adPos * 1.15;
        const AD = (q) => adInt - 0.85 * q;

        // find intersection numerically
        let bestQ = 0, bestDiff = 999;
        for (let q = 4; q <= 76; q += 0.5) {
          const diff = Math.abs(AD(q) - asFn(q));
          if (diff < bestDiff) { bestDiff = diff; bestQ = q; }
        }
        const y = bestQ >= 75.5 ? 76 : bestQ;
        const pl = clamp(AD(y), 22, 95);

        const phase = y <= 38 ? "Phase 1 (Spare capacity)" : y < 74 ? "Phase 2 (Bottlenecks)" : "Phase 3 (Full employment)";

        let body = "";
        body += `<polyline points="${asPts.map(([q, p]) => `${X(q)},${Y(p)}`).join(" ")}" fill="none" stroke="${C.amber}" stroke-width="2.6" stroke-linejoin="round" />`;
        body += lineClipped(AD, C.blue, 2.4);
        body += dashLine(y, 0, y, pl);
        body += dashLine(0, pl, y, pl);
        body += dot(y, pl, C.ink, 4.2);
        body += dashLine(38, 0, 38, 22, C.faint);
        body += label(76, 0, "Yf", C.amber, "middle", 0, 13);
        body += label(y, 0, `Y=${y.toFixed(0)}`, C.ink, "middle", 0, 24);
        body += label(0, pl, `PL=${pl.toFixed(0)}`, C.ink, "end", -4, 3);
        body += label(18, 28, "Phase 1", C.faint, "middle");
        body += label(56, 44, "Phase 2", C.faint, "middle");
        body += label(84, 86, "LRAS", C.amber, "start");

        return {
          svg: svgShell("Price Level (PL)", "Real GDP (Y)", body),
          readouts: [
            { label: "Phase", value: phase.split(" ")[0] + " " + phase.split(" ")[1] },
            { label: "Real Y", value: y.toFixed(0) },
            { label: "PL", value: pl.toFixed(0) },
            { label: "Inflation?", value: y <= 38 ? "None" : y < 74 ? "Moderate" : "Pure" },
          ],
          note: phase + (y <= 38
            ? ": Fiscal stimulus expands real GDP strongly with no rise in price level."
            : y < 74
              ? ": Rising AD raises BOTH real GDP and inflation as spare resources tighten."
              : ": Economy is at full employment (Yf)—further AD growth causes pure inflation."),
        };
      },
    },

    "lab-phillips": {
      defaults: { adShock: 0, supplyShock: 0 },
      controls: [
        { key: "adShock", label: "AD demand shock (along SRPC)", type: "range", min: -18, max: 18, step: 1 },
        { key: "supplyShock", label: "Supply shock (shifts SRPC)", type: "range", min: -10, max: 25, step: 1 },
      ],
      render(st) {
        const nru = 50;
        const baseSr = (u) => clamp(12 + 1900 / (u + 12) - 10, 5, 95);
        const srShift = (u) => clamp(baseSr(u) + st.supplyShock, 5, 95);
        const uCur = clamp(nru - st.adShock * 1.1, 14, 86);
        const infCur = srShift(uCur);

        let body = "";
        body += lineSeg(nru, 0, nru, 96, C.green, 2.2);
        if (st.supplyShock !== 0) body += lineClipped(baseSr, C.blue, 1.3, "4 3", 6, 92);
        body += lineClipped(srShift, C.blue, 2.5, "", 6, 92);
        body += dashLine(uCur, 0, uCur, infCur);
        body += dashLine(0, infCur, uCur, infCur);
        body += dot(uCur, infCur, C.red, 4.4);
        body += label(nru, 94, "LRPC", C.green, "middle", 0, -4);
        body += label(nru, 0, "NRU", C.green, "middle", 0, 24);
        body += label(uCur, 0, `U=${(uCur / 10).toFixed(1)}%`, C.ink, "middle", 0, 13);
        body += label(0, infCur, `${(infCur / 8).toFixed(1)}%`, C.ink, "end", -4, 3);
        body += label(86, clamp(srShift(86) + 6, 8, 92), st.supplyShock ? "SRPC₂" : "SRPC₁", C.blue, "end");

        let note = "Economy is at long-run equilibrium on LRPC at the natural rate of unemployment.";
        if (st.supplyShock > 4) note = "Outward SRPC shift = stagflation (higher inflation AND higher unemployment simultaneously).";
        else if (st.adShock > 4) note = "Positive AD shock moves UP along SRPC: lower unemployment, higher demand-pull inflation.";
        else if (st.adShock < -4) note = "Negative AD shock moves DOWN along SRPC: higher unemployment, disinflation.";

        return {
          svg: svgShell("Inflation (%)", "Unemployment (%)", body),
          readouts: [
            { label: "Inflation", value: `${(infCur / 8).toFixed(1)}%` },
            { label: "Unemp.", value: `${(uCur / 10).toFixed(1)}%` },
            { label: "Shift?", value: st.supplyShock > 2 ? "Outward" : st.supplyShock < -2 ? "Inward" : "None" },
            { label: "NRU", value: "5.0%" },
          ],
          note,
        };
      },
    },

    "lab-lorenz": {
      defaults: { power: 2.7, transfer: 0 },
      controls: [
        { key: "power", label: "Market inequality (skew)", type: "range", min: 1.2, max: 4.5, step: 0.1 },
        { key: "transfer", label: "Tax & transfer redistribution", type: "range", min: 0, max: 100, step: 2 },
      ],
      render(st) {
        const effPow = Math.max(1.05, st.power - (st.transfer / 100) * (st.power - 1.2));
        const ptsBase = [];
        const ptsCur = [];
        let areaUnderBase = 0, areaUnderCur = 0;
        for (let i = 0; i <= 50; i++) {
          const x = i / 50;
          const yb = Math.pow(x, st.power);
          const yc = Math.pow(x, effPow);
          ptsBase.push([x * 100, yb * 100]);
          ptsCur.push([x * 100, yc * 100]);
          if (i > 0) {
            areaUnderBase += 0.5 * (yb + Math.pow((i - 1) / 50, st.power)) * (1 / 50);
            areaUnderCur += 0.5 * (yc + Math.pow((i - 1) / 50, effPow)) * (1 / 50);
          }
        }
        const giniBase = clamp(1 - 2 * areaUnderBase, 0, 1);
        const giniCur = clamp(1 - 2 * areaUnderCur, 0, 1);
        const bottom20 = Math.pow(0.2, effPow) * 100;

        let body = "";
        const polyA = [[0, 0], ...ptsCur, [100, 100]];
        body += poly(polyA, C.blueFill);
        body += lineSeg(0, 0, 100, 100, C.faint, 1.5, "4 3");
        if (st.transfer > 0) {
          body += `<polyline points="${ptsBase.map(([q, p]) => `${X(q)},${Y(p)}`).join(" ")}" fill="none" stroke="${C.red}" stroke-width="1.6" stroke-dasharray="4 3" />`;
        }
        body += `<polyline points="${ptsCur.map(([q, p]) => `${X(q)},${Y(p)}`).join(" ")}" fill="none" stroke="${C.blue}" stroke-width="2.5" />`;
        body += label(48, 56, "Line of Equality", C.faint, "end");
        body += label(55, 36, "Area A", C.blue, "middle");
        body += label(82, 16, "Area B", C.soft, "middle");
        body += dot(20, bottom20, C.green, 3.6);
        body += dashLine(20, 0, 20, bottom20, C.green);
        body += label(20, 0, "20%", C.green, "middle", 0, 13);

        return {
          svg: svgShell("Cumulative % Income", "Cumulative % Population", body),
          readouts: [
            { label: "Gini (market)", value: giniBase.toFixed(2) },
            { label: "Gini (after)", value: giniCur.toFixed(2) },
            { label: "Bottom 20%", value: `${bottom20.toFixed(1)}%` },
            { label: "Reduction", value: `${((giniBase - giniCur) * 100).toFixed(0)} pts` },
          ],
          note: "Gini = A / (A + B). Progressive taxes and cash transfers pull the Lorenz curve closer to the 45° diagonal.",
        };
      },
    },

    "lab-tariff": {
      defaults: { pw: 26, tariff: 18 },
      controls: [
        { key: "pw", label: "World price (Pw)", type: "range", min: 14, max: 40, step: 1 },
        { key: "tariff", label: "Per-unit tariff (t)", type: "range", min: 0, max: 28, step: 1 },
      ],
      render(st) {
        const Sd = (q) => 6 + 0.85 * q;
        const Dd = (q) => 94 - 0.85 * q;
        const pw = st.pw;
        const pt = Math.min(pw + st.tariff, 50);
        const q1 = clamp((pw - 6) / 0.85, 0, 50);
        const q4 = clamp((94 - pw) / 0.85, 50, 100);
        const q2 = clamp((pt - 6) / 0.85, q1, 51);
        const q3 = clamp((94 - pt) / 0.85, 51, q4);
        const imports = Math.max(0, q3 - q2);
        const rev = (pt - pw) * imports;
        const dwl = 0.5 * (pt - pw) * ((q2 - q1) + (q4 - q3));

        let body = "";
        if (st.tariff > 0) {
          body += poly([[q2, pw], [q2, pt], [q3, pt], [q3, pw]], C.blueFill);
          body += poly([[q1, pw], [q2, pw], [q2, pt]], C.redFill, C.red);
          body += poly([[q3, pt], [q3, pw], [q4, pw]], C.redFill, C.red);
        }
        body += lineClipped(Sd, C.amber, 2.3);
        body += lineClipped(Dd, C.blue, 2.3);
        body += lineSeg(0, pw, 98, pw, C.faint, 1.7, "5 3");
        if (st.tariff > 0) body += lineSeg(0, pt, 98, pt, C.red, 2.2);
        body += dashLine(q1, 0, q1, pw);
        body += dashLine(q2, 0, q2, pt);
        body += dashLine(q3, 0, q3, pt);
        body += dashLine(q4, 0, q4, pw);
        body += label(0, pw, "Pw", C.faint, "end", -4, 3);
        if (st.tariff > 0) body += label(0, pt, "Pw+t", C.red, "end", -4, 3);
        body += label(q1, 0, "Q1", C.faint, "middle", 0, 13);
        body += label(q2, 0, "Q2", C.ink, "middle", 0, 24);
        body += label(q3, 0, "Q3", C.ink, "middle", 0, 24);
        body += label(q4, 0, "Q4", C.faint, "middle", 0, 13);
        if (st.tariff > 3) body += label((q2 + q3) / 2, (pw + pt) / 2, "Rev", C.blue, "middle", 0, 3);

        return {
          svg: svgShell("Price (P)", "Quantity (Q)", body),
          readouts: [
            { label: "Imports", value: imports.toFixed(1) },
            { label: "Dom. gain", value: `+${(q2 - q1).toFixed(1)}` },
            { label: "Tariff rev", value: rev.toFixed(0) },
            { label: "DWL", value: dwl.toFixed(0) },
          ],
          note: "Domestic producers gain Q1 → Q2; government captures the blue revenue box; two red triangles measure production + consumption DWL.",
        };
      },
    },

    "lab-quota": {
      defaults: { quota: 26 },
      controls: [
        { key: "quota", label: "Allowed import quota", type: "range", min: 6, max: 60, step: 1 },
      ],
      render(st) {
        const Sd = (q) => 6 + 0.85 * q;
        const Dd = (q) => 94 - 0.85 * q;
        const pw = 24;
        const q1 = (pw - 6) / 0.85;
        const q4 = (94 - pw) / 0.85;
        const freeImports = q4 - q1;
        const effQuota = Math.min(st.quota, freeImports);
        // Solve Sd(q2) = Dd(q2 + effQuota)
        const q2 = clamp((88 - 0.85 * effQuota) / 1.7, q1, 51);
        const pq = clamp(Sd(q2), pw, 50);
        const q3 = q2 + effQuota;
        const binding = st.quota < freeImports - 1;
        const quotaRent = binding ? (pq - pw) * effQuota : 0;
        const dwl = binding ? 0.5 * (pq - pw) * ((q2 - q1) + (q4 - q3)) : 0;

        let body = "";
        if (binding) {
          body += poly([[q2, pw], [q2, pq], [q3, pq], [q3, pw]], C.amberFill, C.amber);
          body += poly([[q1, pw], [q2, pw], [q2, pq]], C.redFill, C.red);
          body += poly([[q3, pq], [q3, pw], [q4, pw]], C.redFill, C.red);
        }
        body += lineClipped(Sd, C.amber, 2.2);
        body += lineClipped((q) => 6 + 0.85 * (q - effQuota), C.purple, 2.0, "5 3", Math.max(0, q1), 100);
        body += lineClipped(Dd, C.blue, 2.3);
        body += lineSeg(0, pw, 98, pw, C.faint, 1.6, "5 3");
        if (binding) body += lineSeg(0, pq, 98, pq, C.red, 2.1);
        body += dashLine(q2, 0, q2, pq);
        body += dashLine(q3, 0, q3, pq);
        body += label(0, pw, "Pw", C.faint, "end", -4, 3);
        if (binding) body += label(0, pq, "Pq", C.red, "end", -4, 3);
        body += label(q2, 0, "Q2", C.ink, "middle", 0, 13);
        body += label(q3, 0, "Q3", C.ink, "middle", 0, 13);
        if (binding && pq - pw > 4) body += label((q2 + q3) / 2, (pw + pq) / 2, "Rent", C.amber, "middle", 0, 3);

        return {
          svg: svgShell("Price (P)", "Quantity (Q)", body),
          readouts: [
            { label: "Status", value: binding ? "Binding" : "Non-binding" },
            { label: "Price (Pq)", value: pq.toFixed(1) },
            { label: "Quota rent", value: quotaRent.toFixed(0) },
            { label: "DWL", value: dwl.toFixed(0) },
          ],
          note: "Unlike a tariff, the amber rectangle is quota rent captured by import license holders / foreign exporters rather than automatic government revenue.",
        };
      },
    },

    "lab-floating-fx": {
      defaults: { dShift: 0, sShift: 0 },
      controls: [
        { key: "dShift", label: "Demand for currency (exports/FDI)", type: "range", min: -25, max: 25, step: 1 },
        { key: "sShift", label: "Supply of currency (imports/outflows)", type: "range", min: -25, max: 25, step: 1 },
      ],
      render(st) {
        const dInt = 95 + st.dShift;
        const sInt = 5 - st.sShift;
        const qe = clamp((dInt - sInt) / 1.8, 8, 92);
        const er = clamp(sInt + 0.9 * qe, 8, 92);
        const pct = ((er - 50) / 50) * 100;

        let body = "";
        if (st.dShift !== 0) body += lineClipped((q) => 95 - 0.9 * q, C.blue, 1.3, "4 3");
        if (st.sShift !== 0) body += lineClipped((q) => 5 + 0.9 * q, C.amber, 1.3, "4 3");
        body += lineClipped((q) => dInt - 0.9 * q, C.blue, 2.4);
        body += lineClipped((q) => sInt + 0.9 * q, C.amber, 2.4);
        body += dashLine(50, 0, 50, 50, C.faint);
        body += dashLine(0, 50, 50, 50, C.faint);
        body += dashLine(qe, 0, qe, er);
        body += dashLine(0, er, qe, er);
        body += dot(50, 50, C.faint, 3.2);
        body += dot(qe, er, C.ink, 4.2);
        body += label(0, er, `ER=${(er / 50).toFixed(2)}`, C.ink, "end", -4, 3);
        body += label(qe, 0, `Q=${qe.toFixed(0)}`, C.ink, "middle", 0, 13);
        body += label(86, clamp(dInt - 0.9 * 86 + 5, 8, 92), "D", C.blue);
        body += label(86, clamp(sInt + 0.9 * 86 - 6, 8, 92), "S", C.amber);

        return {
          svg: svgShell("ER (USD per unit)", "Quantity of Currency", body),
          readouts: [
            { label: "Exchange rate", value: (er / 50).toFixed(2) },
            { label: "Change", value: `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%` },
            { label: "Direction", value: pct > 1 ? "Appreciation" : pct < -1 ? "Depreciation" : "Stable" },
            { label: "Qty traded", value: qe.toFixed(0) },
          ],
          note: pct > 1
            ? "Currency appreciates → exports become relatively pricier, imports become cheaper (dampens inflation)."
            : pct < -1
              ? "Currency depreciates → exports gain competitiveness, but imported fuel/inputs raise cost-push inflation."
              : "Floating rate balances demand and supply at initial parity (1.00).",
        };
      },
    },

    "lab-fixed-fx": {
      defaults: { importSurge: 18, defend: true },
      controls: [
        { key: "importSurge", label: "Import-driven supply shift (S)", type: "range", min: 0, max: 32, step: 1 },
        { key: "defend", label: "Central Bank FX reserve defense", type: "select", options: [["true", "ON — Buy currency with reserves"], ["false", "OFF — Let rate fall"]] },
      ],
      render(st) {
        const defend = st.defend === true || st.defend === "true";
        const peg = 50;
        const sInt = 5 - st.importSurge;
        const qAtPegS2 = clamp((peg - sInt) / 0.9, 50, 96);
        const qAtPegD1 = 50;
        const gap = Math.max(0, qAtPegS2 - qAtPegD1);
        const dShift = defend ? st.importSurge : 0;
        const dInt = 95 + dShift;
        const qe = clamp((dInt - sInt) / 1.8, 10, 95);
        const er = defend ? peg : clamp(sInt + 0.9 * qe, 8, 92);

        let body = "";
        body += lineSeg(0, peg, 98, peg, C.green, 1.8, "6 4");
        body += lineClipped((q) => 5 + 0.9 * q, C.amber, 1.3, "4 3");
        body += lineClipped((q) => sInt + 0.9 * q, C.amber, 2.4);
        if (defend && st.importSurge > 0) {
          body += lineClipped((q) => 95 - 0.9 * q, C.blue, 1.3, "4 3");
          body += lineClipped((q) => dInt - 0.9 * q, C.blue, 2.4);
          body += lineSeg(qAtPegD1, peg, qAtPegS2, peg, C.red, 3);
        } else {
          body += lineClipped((q) => 95 - 0.9 * q, C.blue, 2.4);
        }
        body += dashLine(qe, 0, qe, er);
        body += dot(qe, er, C.ink, 4.2);
        body += label(0, peg, "Peg=1.00", C.green, "end", -4, 3);
        body += label(qe, 0, `Q=${qe.toFixed(0)}`, C.ink, "middle", 0, 13);
        if (defend && gap > 3) body += label((qAtPegD1 + qAtPegS2) / 2, peg, "Reserves spent", C.red, "middle", 0, -9);

        return {
          svg: svgShell("ER (USD per BSD)", "Quantity of BSD", body),
          readouts: [
            { label: "Actual ER", value: (er / 50).toFixed(2) },
            { label: "Target Peg", value: "1.00" },
            { label: "Excess supply", value: gap.toFixed(0) },
            { label: "Reserves used", value: defend ? gap.toFixed(0) : "0" },
          ],
          note: defend
            ? `Central bank buys ${gap.toFixed(0)} units of domestic currency using foreign reserves, shifting D right to hold the 1.00 peg.`
            : `Without intervention, excess supply pushes the currency down to ${(er / 50).toFixed(2)} (devaluation pressure / black market).`,
        };
      },
    },
  };

  window.EconDiagrams = {
    ids: Object.keys(LABS),
    getSpec(id) {
      return LABS[id] || null;
    },
    getDefaults(id) {
      const spec = LABS[id];
      return spec ? { ...spec.defaults } : {};
    },
    render(id, values) {
      const spec = LABS[id];
      if (!spec) return null;
      const merged = { ...spec.defaults, ...(values || {}) };
      return spec.render(merged);
    },
  };
})();
