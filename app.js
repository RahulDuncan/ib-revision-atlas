(function () {
  "use strict";

  const STORAGE_KEY = "ib_study_guide_v1";
  const data = window.IB_DATA || { subjects: [], units: [], topics: [] };
  const NARROW = window.matchMedia("(max-width: 900px)");

  const state = {
    view: "home", // "home" | "topic" | "unit" | "past-exam" | "contents" | "econ-hub"
    activeId: null,
    filter: "all",
    tocSubjectFilter: "all",
    ppDifficulty: "all",
    examTab: "paper",
    econHubTab: "diagrams", // "diagrams" | "rwes"
    econUnitFilter: "all", // "all" | "micro" | "macro" | "global"
    econHubQuery: "",
    econInteractiveOnly: false,
    econRecallMode: false,
    econExpandedRwes: new Set(),
    econLabState: {},
    highlightedDiagramId: null,
    expandedAnswers: new Set(),
    expandedPpSolutions: new Set(),
    expandedPpMarkschemes: new Set(),
    expandedTranscripts: new Set(),
    openUnits: new Set(),
    interactiveResults: {},
    persisted: loadPersisted(),
  };

  /* ---------- Persistence ---------- */

  function loadPersisted() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          completedTopics: parsed.completedTopics || {},
          questionConfidence: parsed.questionConfidence || {},
          theme: parsed.theme || "light",
          lastVisited: parsed.lastVisited || null,
        };
      }
    } catch (_) {}
    return { completedTopics: {}, questionConfidence: {}, theme: "light", lastVisited: null };
  }

  function savePersisted() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.persisted));
    } catch (_) {}
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const btn = document.getElementById("themeToggle");
    if (btn) {
      btn.textContent = theme === "dark" ? "Day" : "Night";
      btn.setAttribute("aria-label", theme === "dark" ? "Switch to day reading" : "Switch to night reading");
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", theme === "dark" ? "#010102" : "#faf9f5");
    if (window.IBScene3D) window.IBScene3D.setTheme(theme);
  }

  function syncSidebarBackdrop() {
    const sb = document.getElementById("sidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    const toggle = document.getElementById("sidebarToggle");
    const isLanding = document.body.classList.contains("is-landing");
    const isOpen = !!sb && (
      NARROW.matches || isLanding
        ? sb.classList.contains("open")
        : !sb.classList.contains("collapsed")
    );
    if (backdrop) backdrop.classList.toggle("visible", !!(NARROW.matches && sb?.classList.contains("open")));
    if (toggle) toggle.setAttribute("aria-expanded", String(isOpen));
  }

  function setMobileSearchOpen(open) {
    const bar = document.getElementById("mobileSearchBar");
    const btn = document.getElementById("mobileSearchBtn");
    const input = document.getElementById("searchInput");
    if (!bar) return;
    bar.classList.toggle("mobile-open", open);
    if (btn) btn.setAttribute("aria-expanded", String(open));
    if (open && input) {
      input.focus();
    } else if (!open) {
      if (input) input.value = "";
      document.getElementById("searchResults")?.classList.add("hidden");
    }
  }

  /* ---------- Text helpers ---------- */

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Inline formatter preserving currency, code spans, and KaTeX math
  function maskCurrencyDollars(str) {
    let s = str.replace(/\(\$\)/g, "(@@DOLLAR@@)");
    let out = "";
    let i = 0;
    while (i < s.length) {
      if (s[i] === "$" && (i === 0 || s[i - 1] !== "\\") && i + 1 < s.length && /\d/.test(s[i + 1])) {
        const nl = s.indexOf("\n", i + 1);
        const lineEnd = nl === -1 ? s.length : nl;
        const rest = s.slice(i + 1, lineEnd);
        const mClose = rest.match(/(?<!\\)\$/);
        let isCurr = false;
        if (!mClose) {
          isCurr = true;
        } else {
          const closePos = i + 1 + mClose.index;
          if (closePos + 1 < s.length && /\d/.test(s[closePos + 1])) {
            isCurr = true;
          } else {
            const inside = s.slice(i + 1, closePos);
            const stripped = inside.replace(/\\[a-zA-Z]+(?:\{[^{}]*\})*/g, "");
            if (/[a-z]{3,}/.test(stripped) || inside.endsWith(" ")) {
              isCurr = true;
            }
          }
        }
        if (isCurr) {
          out += "@@DOLLAR@@";
          i += 1;
          continue;
        }
      }
      out += s[i];
      i += 1;
    }
    return out;
  }

  function formatText(str) {
    if (!str) return "";
    const codeTokens = [];
    const mathTokens = [];

    // 1. Mask inline code spans first so $ or * inside code are untouched
    let s = String(str).replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeTokens.length;
      codeTokens.push(code);
      return `@@CODE_${idx}@@`;
    });

    // 2. Mask $$...$$ display math
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => {
      const idx = mathTokens.length;
      mathTokens.push({ tex, display: true });
      return `@@MATH_${idx}@@`;
    });

    // 3. Mask currency $ before inline math matching
    s = maskCurrencyDollars(s);

    // 4. Mask inline $...$ math
    s = s.replace(/(?<!\\)\$(?!\s)((?:\\.|[^$\n\\])*?(?:\\.|[^\s$\\]))\$(?!\d)/g, (_, tex) => {
      const idx = mathTokens.length;
      mathTokens.push({ tex, display: false });
      return `@@MATH_${idx}@@`;
    });

    // 5. Mask any remaining stray unescaped $ (e.g. "$Y in PBIT")
    s = s.replace(/(?<!\\)\$/g, "@@DOLLAR@@");

    // 6. Escape HTML and apply inline markdown
    const html = escapeHtml(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(?<!\*)\*([^*\n]+?)\*(?!\*)/g, "<em>$1</em>")
      .replace(/\n/g, "<br>");

    // 7. Unmask code, math (rendering directly with KaTeX when loaded and gluing trailing punctuation), and currency
    return html
      .replace(/@@CODE_(\d+)@@/g, (_, idx) => `<code class="inline-code">${escapeHtml(codeTokens[Number(idx)])}</code>`)
      .replace(/([(\[]?)@@MATH_(\d+)@@([.,;:!?)\]]*)/g, (_, prefix, idx, suffix) => {
        const tok = mathTokens[Number(idx)];
        if (window.katex) {
          try {
            const rendered = window.katex.renderToString(tok.tex, { throwOnError: false, displayMode: tok.display });
            if (!tok.display && (prefix || suffix)) {
              return `<span class="math-nowrap">${prefix}${rendered}${suffix}</span>`;
            }
            return `${prefix}${rendered}${suffix}`;
          } catch (_) {}
        }
        const raw = tok.display ? `$$${tok.tex}$$` : `$${tok.tex}$`;
        return `${prefix}${raw}${suffix}`;
      })
      .replace(/@@DOLLAR@@/g, '<span class="curr">$</span>');
  }

  function formatFormula(f) {
    if (!f) return "";
    const looksLikeTex = /[\\^_{}]/.test(f);
    if (looksLikeTex && window.katex) {
      try {
        return window.katex.renderToString(f, { throwOnError: false, displayMode: false });
      } catch (_) {}
    }
    return `<span class="formula-plain">${escapeHtml(f)}</span>`;
  }

  function wrapKatexPunctuation(el) {
    if (!el) return;
    const nodes = el.querySelectorAll(".katex");
    for (const k of nodes) {
      if (k.closest(".katex-display") || k.closest(".math-nowrap")) continue;
      const next = k.nextSibling;
      if (next && next.nodeType === Node.TEXT_NODE) {
        const m = next.nodeValue.match(/^([.,;:!?)\]]+)/);
        if (m) {
          const punct = m[1];
          next.nodeValue = next.nodeValue.slice(punct.length);
          const wrap = document.createElement("span");
          wrap.className = "math-nowrap";
          k.parentNode.insertBefore(wrap, k);
          wrap.appendChild(k);
          wrap.appendChild(document.createTextNode(punct));
        }
      }
    }
  }

  function renderMath(el) {
    if (typeof window.renderMathInElement === "function" && el) {
      try {
        window.renderMathInElement(el, {
          delimiters: [
            { left: "$$", right: "$$", display: true },
            { left: "$", right: "$", display: false },
          ],
          throwOnError: false,
        });
      } catch (_) {}
      wrapKatexPunctuation(el);
    }
  }

  /* ---------- Data helpers ---------- */

  function getSubject(id) {
    return data.subjects.find((s) => s.id === id);
  }

  function getUnit(id) {
    return data.units.find((u) => u.unitId === id);
  }

  function getUnitsForSubject(subjectId) {
    return data.units.filter((u) => u.subject === subjectId);
  }

  function getTopicsForUnit(unitId) {
    return data.topics
      .filter((t) => t.unitId === unitId)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
  }

  function getTopicsForSubject(subjectId) {
    return data.topics.filter((t) => t.subject === subjectId);
  }

  function getSubjectProgress(subjectId) {
    const topics = getTopicsForSubject(subjectId);
    const done = topics.filter((t) => state.persisted.completedTopics[t.id]).length;
    return { done, total: topics.length };
  }

  // "Economics HL" -> { name: "Economics", level: "HL" }
  function splitSubjectName(name) {
    const m = String(name || "").match(/^(.*)\s+(HL|SL)$/);
    return m ? { name: m[1], level: m[2] } : { name: name, level: "" };
  }

  // "Unit 2: Microeconomics" -> { label: "Unit 2", name: "Microeconomics" }
  function splitUnitName(unit) {
    const raw = unit.shortTitle || String(unit.title || "").split(" — ")[0];
    const idx = raw.indexOf(": ");
    if (idx === -1) return { label: "", name: raw };
    return { label: raw.slice(0, idx), name: raw.slice(idx + 2) };
  }

  function questionCount(unit) {
    return (unit.questions || []).length;
  }

  function plural(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  /* ---------- Sidebar (contents) ---------- */

  function renderSidebar() {
    const container = document.getElementById("sidebarContent");
    if (!container) return;

    let html = `<button class="side-home ${state.view === "contents" ? "active" : ""}" data-go-contents="true">All topics</button>`;
    html += `<button class="side-home ${state.view === "triage" ? "active" : ""}" data-open-triage="true">Exam-week triage</button>`;

    for (const subj of data.subjects) {
      const prog = getSubjectProgress(subj.id);
      const sn = splitSubjectName(subj.name);

      html += `
        <section class="side-subject" data-subject="${escapeHtml(subj.id)}">
          <h2 class="side-subject-name">${escapeHtml(sn.name)} <span class="level">${escapeHtml(sn.level)}</span></h2>
          <p class="side-progress">${prog.done} of ${prog.total} read</p>
          <ul class="side-units">
      `;

      for (const unit of getUnitsForSubject(subj.id)) {
        const un = splitUnitName(unit);
        const isOpen = state.openUnits.has(unit.unitId);
        const topics = getTopicsForUnit(unit.unitId);

        html += `
          <li class="side-unit ${isOpen ? "open" : ""}">
            <button class="side-unit-btn" data-toggle-unit="${escapeHtml(unit.unitId)}" aria-expanded="${isOpen}">
              <span class="side-unit-label">${escapeHtml(un.label)}</span>
              <span class="side-unit-name">${escapeHtml(un.name)}</span>
            </button>
            <ol class="side-topics">
        `;

        for (const topic of topics) {
          const isActive = state.view === "topic" && state.activeId === topic.id;
          const isDone = !!state.persisted.completedTopics[topic.id];
          html += `
              <li>
                <button class="side-topic ${isActive ? "active" : ""} ${isDone ? "done" : ""}" data-open-topic="${escapeHtml(topic.id)}">
                  <span class="code">${escapeHtml(topic.syllabusCode)}</span>
                  <span class="title">${escapeHtml(topic.title)}</span>
                </button>
              </li>
          `;
        }

        const isQuizActive = state.view === "unit" && state.activeId === unit.unitId;
        const isExamActive = state.view === "past-exam" && state.activeId === unit.unitId;
        html += `
              <li>
                <button class="side-topic side-practice ${isQuizActive ? "active" : ""}" data-open-unit="${escapeHtml(unit.unitId)}">
                  <span class="code"></span>
                  <span class="title">Practice questions</span>
                </button>
              </li>
              ${
                unit.pastExam
                  ? `<li>
                      <button class="side-topic side-practice ${isExamActive ? "active" : ""}" data-open-exam="${escapeHtml(unit.unitId)}" data-exam-tab="paper">
                        <span class="code"></span>
                        <span class="title">Past exam &amp; mark scheme</span>
                      </button>
                    </li>`
                  : ""
              }
            </ol>
          </li>
        `;
      }

      if (subj.id === "econ-hl" && data.econHub) {
        const isHubActive = state.view === "econ-hub";
        html += `
          <li class="side-hub-item">
            <button class="side-hub-btn ${isHubActive ? "active" : ""}" data-open-econ-hub="diagrams">
              <span class="side-hub-label">Exam Hub</span>
              <span class="side-hub-name">Diagrams &amp; Paper 1 RWEs</span>
            </button>
          </li>
        `;
      }

      html += `</ul></section>`;
    }

    container.innerHTML = html;
  }

  /* ---------- Landing page ---------- */

  const SUBJECT_BLURBS = {
    "econ-hl": "Micro, macro, and global trade, paired with clear exam-ready diagrams.",
    "business-hl": "Organizations, finance, and marketing brought to life through real case studies.",
    "compsci-sl": "Systems, networks, databases, and machine learning with annotated code.",
    "math-ai-hl": "Sequences, statistics, and modeling with GDC steps and worked solutions.",
    "spanish-ab-sl": "Everyday vocabulary, core grammar, and guided reading, writing, and speaking practice.",
  };

  const SCENE_MODES = [
    { id: "overview", label: "Atlas", caption: "Armillary globe & orbiting moons" },
    { id: "econ-hl", label: "Economics", caption: "Equilibrium ceramic waves" },
    { id: "business-hl", label: "Business", caption: "Terraced pebble matrix" },
    { id: "compsci-sl", label: "Comp Sci", caption: "Mycelial node network" },
    { id: "math-ai-hl", label: "Math AI", caption: "Sculpted saddle membrane" },
    { id: "spanish-ab-sl", label: "Spanish", caption: "Woven dialogue ribbon" },
  ];

  let activeSceneMode = "overview";

  function setActiveSceneMode(modeId) {
    const mode = SCENE_MODES.find((m) => m.id === modeId) || SCENE_MODES[0];
    activeSceneMode = mode.id;
    const sel = document.getElementById("sceneSelect");
    if (sel && sel.value !== mode.id) sel.value = mode.id;
    const cap = document.getElementById("sceneCaption");
    if (cap) cap.textContent = mode.caption;
    if (window.IBScene3D) window.IBScene3D.setMode(mode.id);
  }

  function renderLanding() {
    const main = document.getElementById("mainContent");
    const totalTopics = data.topics.length;
    const totalDone = data.topics.filter((t) => state.persisted.completedTopics[t.id]).length;
    const totalQuestions = data.units.reduce((acc, u) => acc + questionCount(u), 0);
    const names = data.subjects.map((s) => splitSubjectName(s.name).name);
    const nameList = names.join(", ").replace(/, ([^,]*)$/, " and $1");

    let resume = "";
    const lv = state.persisted.lastVisited;
    if (lv) {
      let label = "";
      if (lv.view === "topic") {
        const t = data.topics.find((x) => x.id === lv.id);
        if (t) label = `${t.syllabusCode} ${t.title}`;
      } else if (lv.view === "unit") {
        const u = getUnit(lv.id);
        if (u) label = `Practice questions: ${splitUnitName(u).name}`;
      }
      if (label) {
        resume = `
          <button class="resume" ${lv.view === "topic" ? `data-open-topic="${escapeHtml(lv.id)}"` : `data-open-unit="${escapeHtml(lv.id)}"`}>
            <span class="resume-label">Continue where you left off</span>
            <span class="resume-title">${escapeHtml(label)}</span>
            <span class="resume-action">Open</span>
          </button>`;
      }
    }

    const firstTopic = data.topics.slice().sort((a, b) => (a.order || 0) - (b.order || 0))[0];

    const readinessSegments = data.subjects
      .map((subj) => {
        const prog = getSubjectProgress(subj.id);
        const pct = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
        const flex = Math.max(prog.total, 1);
        return `<span class="readiness-seg" data-subject="${escapeHtml(subj.id)}" style="flex:${flex}" title="${escapeHtml(subj.name)}: ${prog.done} of ${prog.total} read"><span style="width:${pct}%"></span></span>`;
      })
      .join("");

    const sceneOptions = SCENE_MODES.map((m) => {
      const sel = m.id === activeSceneMode ? "selected" : "";
      return `<option value="${escapeHtml(m.id)}" ${sel}>${escapeHtml(m.label)}</option>`;
    }).join("");

    const activeMeta = SCENE_MODES.find((m) => m.id === activeSceneMode) || SCENE_MODES[0];

    const subjectIslands = data.subjects
      .map((subj) => {
        const sn = splitSubjectName(subj.name);
        const units = getUnitsForSubject(subj.id);
        const prog = getSubjectProgress(subj.id);
        const pct = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
        const unitButtons = units
          .map((u) => {
            const un = splitUnitName(u);
            const firstUnitTopic = getTopicsForUnit(u.unitId)[0];
            const attr = firstUnitTopic
              ? `data-open-topic="${escapeHtml(firstUnitTopic.id)}"`
              : `data-open-unit="${escapeHtml(u.unitId)}"`;
            return `<button class="island-unit-chip" ${attr}><span class="island-unit-code">${escapeHtml(un.label)}</span><span class="island-unit-name">${escapeHtml(un.name)}</span></button>`;
          })
          .join("");

        return `
          <article class="subject-island" data-subject="${escapeHtml(subj.id)}" data-scene-hover="${escapeHtml(subj.id)}">
            <div class="island-top">
              <div class="island-head">
                <h3>${escapeHtml(sn.name)}</h3>
                <span class="level">${escapeHtml(sn.level)}</span>
              </div>
              <p class="island-blurb">${escapeHtml(SUBJECT_BLURBS[subj.id] || "")}</p>
            </div>
            <div class="island-units" aria-label="${escapeHtml(sn.name)} units">
              ${unitButtons}
            </div>
            <div class="island-footer">
              <div class="island-progress">
                <div class="mini-progress" title="${prog.done} of ${prog.total} read"><span style="width:${pct}%"></span></div>
                <span class="island-stat">${prog.done}/${prog.total} read</span>
              </div>
              <button class="island-open" data-go-contents="true" data-subject-jump="${escapeHtml(subj.id)}">Open subject</button>
            </div>
          </article>`;
      })
      .join("");

    main.innerHTML = `
      <div class="page page-landing">
        <section class="hero-atlas">
          <div class="hero-copy">
            <h1>Clear notes for every IB exam.</h1>
            <p class="hero-lede">
              Focused syllabus guides, clean diagrams, worked examples, and real markschemes across Economics, Business, Computer Science, Math AI, and Spanish.
            </p>
            <div class="hero-actions">
              ${firstTopic ? `<button class="btn btn-primary" ${lv ? (lv.view === "topic" ? `data-open-topic="${escapeHtml(lv.id)}"` : `data-open-unit="${escapeHtml(lv.id)}"`) : `data-go-contents="true"`}>${lv ? "Continue reading" : "Start reading"}</button>` : ""}
              <button class="btn btn-ghost" data-go-contents="true">Browse all topics</button>
            </div>
            <div class="readiness-strip">
              <div class="readiness-bar" aria-hidden="true">${readinessSegments}</div>
              <p class="hero-tally">${totalDone} of ${totalTopics} topics read, with ${totalQuestions} practice questions ready.</p>
            </div>
          </div>

          <div class="hero-stage-wrap">
            <div class="scene-stage">
              <div class="scene-aura" aria-hidden="true"></div>
              <svg class="scene-contours" viewBox="0 0 420 360" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true">
                <circle cx="210" cy="180" r="154" stroke-dasharray="2 7" opacity="0.65" />
                <path d="M58 184c2-74 70-128 152-122 76 5 144 58 148 124 4 68-60 116-144 114-88-2-158-46-156-116Z" />
                <path d="M96 184c4-52 54-92 114-88 58 4 104 44 106 88 2 50-46 84-106 82-66-2-118-34-114-82Z" />
                <path d="M138 184c2-28 32-48 72-46 36 2 64 24 64 48 0 26-28 46-66 44-40-2-72-20-70-46Z" />
                <circle cx="210" cy="26" r="2.2" fill="currentColor" opacity="0.6" />
                <circle cx="210" cy="334" r="2.2" fill="currentColor" opacity="0.6" />
                <circle cx="56" cy="180" r="2.2" fill="currentColor" opacity="0.5" />
                <circle cx="364" cy="180" r="2.2" fill="currentColor" opacity="0.5" />
              </svg>
              <div id="hero3dStage" class="scene-canvas" role="img" aria-label="Interactive 3D subject sculpture. Drag to rotate."></div>
              <div class="scene-hud">
                <span id="sceneCaption" class="scene-caption">${escapeHtml(activeMeta.caption)}</span>
                <label class="scene-select-wrap">
                  <span class="visually-hidden">Choose 3D sculpture</span>
                  <select id="sceneSelect" class="scene-select" aria-label="3D subject sculpture">${sceneOptions}</select>
                </label>
              </div>
            </div>
          </div>
        </section>

        ${resume}

        <section class="landing-subjects">
          <div class="section-head">
            <h2>Choose a subject</h2>
            <p>Jump straight into any unit below, or open a subject for its full syllabus and past papers.</p>
          </div>
          <div class="subject-grid">${subjectIslands}</div>
        </section>
      </div>
    `;

    const stageEl = document.getElementById("hero3dStage");
    if (stageEl && window.IBScene3D) {
      window.IBScene3D.mount(stageEl, activeSceneMode, state.persisted.theme);
    }
  }

  /* ---------- Contents: table of contents ---------- */

  function renderHome() {
    const main = document.getElementById("mainContent");
    const totalTopics = data.topics.length;
    const totalDone = data.topics.filter((t) => state.persisted.completedTopics[t.id]).length;
    const totalQuestions = data.units.reduce((acc, u) => acc + questionCount(u), 0);
    const activeFilter = state.tocSubjectFilter || "all";

    const readinessSegments = data.subjects
      .map((subj) => {
        const prog = getSubjectProgress(subj.id);
        const pct = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
        const flex = Math.max(prog.total, 1);
        return `<span class="readiness-seg" data-subject="${escapeHtml(subj.id)}" style="flex:${flex}" title="${escapeHtml(subj.name)}: ${prog.done} of ${prog.total} read"><span style="width:${pct}%"></span></span>`;
      })
      .join("");

    const filterButtons = [
      `<button class="filter ${activeFilter === "all" ? "active" : ""}" data-toc-subject="all">All subjects</button>`,
      ...data.subjects.map((subj) => {
        const sn = splitSubjectName(subj.name);
        return `<button class="filter ${activeFilter === subj.id ? "active" : ""}" data-toc-subject="${escapeHtml(subj.id)}">${escapeHtml(sn.name)}</button>`;
      }),
    ].join("");

    const visibleSubjects = activeFilter === "all"
      ? data.subjects
      : data.subjects.filter((s) => s.id === activeFilter);

    const subjectsHtml = visibleSubjects
      .map((subj) => {
        const prog = getSubjectProgress(subj.id);
        const pct = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
        const sn = splitSubjectName(subj.name);
        const units = getUnitsForSubject(subj.id);
        const expandByDefault = activeFilter !== "all";

        const unitsHtml = units
          .map((unit) => {
            const un = splitUnitName(unit);
            const topics = getTopicsForUnit(unit.unitId);
            const qCount = questionCount(unit);
            const unitDone = topics.filter((t) => state.persisted.completedTopics[t.id]).length;

            const entries = topics
              .map((t) => {
                const isDone = !!state.persisted.completedTopics[t.id];
                return `
                  <li>
                    <button class="toc-entry ${isDone ? "done" : ""}" data-open-topic="${escapeHtml(t.id)}">
                      <span class="toc-code">${escapeHtml(t.syllabusCode)}</span>
                      <span class="toc-title">${escapeHtml(t.title)}</span>
                      <span class="toc-status">${isDone ? "Read" : ""}</span>
                    </button>
                  </li>
                `;
              })
              .join("");

            const metaSummary = [
              plural(topics.length, "topic"),
              unitDone ? `${unitDone} read` : "",
              qCount ? `${qCount} Qs` : "",
              unit.pastExam ? "past exam" : "",
            ]
              .filter(Boolean)
              .join(", ");

            const actionChips = [
              qCount
                ? `<button class="island-unit-chip toc-action-chip" data-open-unit="${escapeHtml(unit.unitId)}">Practice questions (${qCount})</button>`
                : "",
              unit.pastExam
                ? `<button class="island-unit-chip toc-action-chip" data-open-exam="${escapeHtml(unit.unitId)}" data-exam-tab="paper">Past exam (${unit.pastExam.totalMarks} marks)</button>
                   <button class="island-unit-chip toc-action-chip" data-open-exam="${escapeHtml(unit.unitId)}" data-exam-tab="markscheme">Mark scheme</button>`
                : "",
            ]
              .filter(Boolean)
              .join("");

            return `
              <details class="toc-unit" ${expandByDefault ? "open" : ""}>
                <summary class="toc-unit-summary">
                  <span class="toc-unit-label">${escapeHtml(un.label)}</span>
                  <span class="toc-unit-name">${escapeHtml(un.name)}</span>
                  <span class="toc-unit-meta">${escapeHtml(metaSummary)}</span>
                </summary>
                <div class="toc-unit-body">
                  <ol class="toc-list">${entries}</ol>
                  ${actionChips ? `<div class="toc-unit-actions">${actionChips}</div>` : ""}
                </div>
              </details>
            `;
          })
          .join("");

        return `
          <section class="toc-subject" id="subj-${escapeHtml(subj.id)}" data-subject="${escapeHtml(subj.id)}">
            <header class="toc-subject-head">
              <div class="toc-subject-top">
                <h2>${escapeHtml(sn.name)}</h2>
                <span class="level">${escapeHtml(sn.level)}</span>
                <div class="toc-subject-progress">
                  <div class="mini-progress" title="${prog.done} of ${prog.total} read"><span style="width:${pct}%"></span></div>
                  <span class="island-stat">${prog.done}/${prog.total} read</span>
                </div>
              </div>
              <p class="island-blurb">${escapeHtml(SUBJECT_BLURBS[subj.id] || "")}</p>
            </header>
            <div class="toc-unit-list">${unitsHtml}</div>
          </section>
        `;
      })
      .join("");

    main.innerHTML = `
      <div class="page page-home">
        <header class="home-intro">
          <nav class="breadcrumbs" aria-label="Breadcrumb">
            <button data-go-home="true">Home</button><span class="sep">/</span><span>All topics</span>
          </nav>
          <h1>All topics</h1>
          <p class="lede">
            Filter by subject or open any unit to browse notes, practice questions, and past exam papers.
          </p>
          <div class="readiness-strip">
            <div class="readiness-bar" aria-hidden="true">${readinessSegments}</div>
            <p class="hero-tally">${totalDone} of ${totalTopics} topics read, with ${totalQuestions} practice questions ready.</p>
          </div>
          <div class="toc-filters filters" role="tablist" aria-label="Filter by subject">${filterButtons}</div>
        </header>
        <div class="toc-grid ${activeFilter !== "all" ? "is-filtered" : ""}">${subjectsHtml}</div>
      </div>
    `;
  }

  /* ---------- Topic page ---------- */

  function renderTopic(topicId) {
    const main = document.getElementById("mainContent");
    const topic = data.topics.find((t) => t.id === topicId);
    if (!topic) {
      renderHome();
      return;
    }
    const subj = getSubject(topic.subject);
    const unit = getUnit(topic.unitId);
    const un = unit ? splitUnitName(unit) : { label: "", name: topic.unitId };
    const isDone = !!state.persisted.completedTopics[topic.id];

    const unitTopics = getTopicsForUnit(topic.unitId);
    const idx = unitTopics.findIndex((t) => t.id === topic.id);
    const prevTopic = idx > 0 ? unitTopics[idx - 1] : null;
    const nextTopic = idx >= 0 && idx < unitTopics.length - 1 ? unitTopics[idx + 1] : null;

    const subjTopics = data.units
      .filter((u) => u.subject === topic.subject)
      .flatMap((u) => getTopicsForUnit(u.unitId));
    const posInSubject = subjTopics.findIndex((t) => t.id === topic.id) + 1;
    const subjProg = getSubjectProgress(topic.subject);

    const toc = []; // { id, label, sub }
    let body = "";

    // 1. Overview
    toc.push({ id: "sec-overview", label: "Overview" });
    body += `
      <section id="sec-overview" class="topic-section">
        <h2 class="section-title">Overview</h2>
        <p class="lede overview">${formatText(topic.summary)}</p>
      </section>
    `;

    // 2. Key terms
    if ((topic.definitions || []).length) {
      toc.push({ id: "sec-terms", label: "Key terms" });
      const items = topic.definitions
        .map(
          (d) => `
          <div class="term">
            <dt>${escapeHtml(d.term)}</dt>
            <dd>
              ${formatText(d.definition)}
              ${d.formula ? `<div class="term-formula">${formatFormula(d.formula)}</div>` : ""}
            </dd>
          </div>
        `
        )
        .join("");
      body += `
        <section id="sec-terms" class="topic-section">
          <h2 class="section-title">Key terms</h2>
          <dl class="terms">${items}</dl>
        </section>
      `;
    }

    // 3. Notes
    if ((topic.sections || []).length) {
      toc.push({ id: "sec-notes", label: "Notes" });
      let notesHtml = "";
      topic.sections.forEach((sec, i) => {
        const id = `note-${i + 1}`;
        toc.push({ id, label: sec.heading, sub: true });

        const bulletsHtml = (sec.bullets || []).map((b) => `<li>${formatText(b)}</li>`).join("");

        let tableHtml = "";
        if (sec.table && sec.table.headers) {
          const ths = sec.table.headers.map((h) => `<th>${formatText(h)}</th>`).join("");
          const trs = (sec.table.rows || [])
            .map((row) => `<tr>${row.map((cell) => `<td>${formatText(cell)}</td>`).join("")}</tr>`)
            .join("");
          tableHtml = `<div class="table-wrap"><table class="data-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
        }

        let codeHtml = "";
        for (const cb of sec.codeBlocks || []) {
          codeHtml += `
            <figure class="code-block">
              <figcaption>${escapeHtml(cb.label || "Code")}${cb.language ? ` <span>${escapeHtml(cb.language)}</span>` : ""}</figcaption>
              <pre><code>${escapeHtml(cb.code)}</code></pre>
            </figure>
          `;
        }

        const bulletCount = (sec.bullets || []).length;
        const metaParts = [
          bulletCount ? plural(bulletCount, "point") : "",
          tableHtml ? "table" : "",
          codeHtml ? plural((sec.codeBlocks || []).length, "code block") : "",
        ].filter(Boolean).join(", ");

        notesHtml += `
          <details class="note-disclosure" id="${id}" ${i === 0 ? "open" : ""}>
            <summary class="disclosure-summary">
              <span class="disclosure-title">${escapeHtml(sec.heading)}</span>
              ${metaParts ? `<span class="disclosure-meta">${escapeHtml(metaParts)}</span>` : ""}
            </summary>
            <div class="disclosure-body">
              ${bulletsHtml ? `<ul>${bulletsHtml}</ul>` : ""}
              ${tableHtml}
              ${codeHtml}
            </div>
          </details>
        `;
      });
      body += `
        <section id="sec-notes" class="topic-section">
          <h2 class="section-title">Notes</h2>
          ${notesHtml}
        </section>
      `;
    }

    // 4. Diagrams
    if ((topic.visuals || []).length) {
      toc.push({ id: "sec-diagrams", label: "Diagrams" });
      const items = topic.visuals
        .map((v, i) => {
          const stageClass = v.type === "svg" ? "svg-stage" : "html-stage";
          return `
            <figure class="figure">
              <div class="${stageClass}">${v.content}</div>
              <figcaption>
                <span class="fig-num">Figure ${i + 1}.</span>
                <strong>${escapeHtml(v.title)}</strong>
                ${v.caption ? ` ${formatText(v.caption)}` : ""}
              </figcaption>
            </figure>
          `;
        })
        .join("");
      body += `
        <section id="sec-diagrams" class="topic-section">
          <h2 class="section-title">Diagrams</h2>
          ${items}
        </section>
      `;
    }

    // 5. Examples
    if ((topic.examples || []).length) {
      toc.push({ id: "sec-examples", label: "Examples" });
      const items = topic.examples
        .map(
          (ex) => `
          <details class="example-disclosure">
            <summary class="disclosure-summary">
              <span class="disclosure-title">${escapeHtml(ex.title)}</span>
              ${ex.meta ? `<span class="disclosure-meta">${escapeHtml(ex.meta)}</span>` : ""}
            </summary>
            <div class="disclosure-body">
              <p><span class="run-in">Context.</span> ${formatText(ex.context)}</p>
              <p><span class="run-in">Evaluation.</span> ${formatText(ex.impact)}</p>
            </div>
          </details>
        `
        )
        .join("");
      body += `
        <section id="sec-examples" class="topic-section">
          <h2 class="section-title">Examples</h2>
          <div class="examples">${items}</div>
        </section>
      `;
    }

    // 6. Exam tips
    if ((topic.examTips || []).length) {
      toc.push({ id: "sec-tips", label: "Exam tips" });
      const items = topic.examTips.map((tip) => `<li>${formatText(tip)}</li>`).join("");
      body += `
        <section id="sec-tips" class="topic-section">
          <h2 class="section-title">Exam tips</h2>
          <aside class="tips"><ol>${items}</ol></aside>
        </section>
      `;
    }

    // 7. Past papers & review questions
    if ((topic.pastPapers || []).length) {
      toc.push({ id: "sec-past-papers", label: "Past papers" });
      const allPp = topic.pastPapers;
      const counts = { Easy: 0, Medium: 0, Hard: 0 };
      for (const q of allPp) {
        if (counts[q.difficulty] !== undefined) counts[q.difficulty] += 1;
      }
      const ppFilters = [
        { id: "all", label: `All (${allPp.length})` },
        { id: "Easy", label: `Easy (${counts.Easy})` },
        { id: "Medium", label: `Medium (${counts.Medium})` },
        { id: "Hard", label: `Hard (${counts.Hard})` },
      ]
        .map(
          (f) =>
            `<button class="filter ${state.ppDifficulty === f.id ? "active" : ""}" data-pp-diff="${escapeHtml(f.id)}">${escapeHtml(f.label)}</button>`
        )
        .join("");

      const filteredPp =
        state.ppDifficulty === "all"
          ? allPp
          : allPp.filter((q) => q.difficulty === state.ppDifficulty);

      const ppItems = filteredPp
        .map((q) => {
          const qKey = `${topic.id}#pp#${q.number}`;
          const solOpen = state.expandedPpSolutions.has(qKey);
          const msOpen = state.expandedPpMarkschemes.has(qKey);
          const trOpen = state.expandedTranscripts.has(qKey);
          const diffClass = `diff-${String(q.difficulty || "medium").toLowerCase()}`;
          const msList = (q.markscheme || []).map((m) => `<li>${formatText(m)}</li>`).join("");
          const metaParts = [q.source, q.commandTerm]
            .filter(Boolean)
            .map((p) => `<span class="meta-item">${escapeHtml(p)}</span>`)
            .join("");

          return `
            <li class="question">
              <div class="q-num">${escapeHtml(q.number)}</div>
              <div class="q-body">
                <div class="pp-meta-row">
                  <span class="diff-badge ${diffClass}">${escapeHtml(q.difficulty || "Medium")}</span>
                  ${q.skill ? `<span class="skill-badge">${escapeHtml(q.skill)}</span>` : ""}
                  ${metaParts ? `<span>${metaParts}</span>` : ""}
                </div>
                ${q.stimulus ? `<blockquote class="q-stimulus">${formatText(q.stimulus)}</blockquote>` : ""}
                <div class="q-prompt">
                  <span>${formatText(q.prompt)}</span>
                  <span class="q-marks">[${escapeHtml(q.marks)}]</span>
                </div>

                <div class="pp-disclosures">
                  ${
                    q.transcript
                      ? `<details class="answer-disclosure" data-transcript-key="${escapeHtml(qKey)}" ${trOpen ? "open" : ""}>
                          <summary class="answer-summary">Listening transcript</summary>
                          <div class="answer transcript-box"><div class="answer-part"><div>${formatText(q.transcript)}</div></div></div>
                        </details>`
                      : ""
                  }
                  <details class="answer-disclosure" data-pp-sol-key="${escapeHtml(qKey)}" ${solOpen ? "open" : ""}>
                    <summary class="answer-summary">Worked solution</summary>
                    <div class="answer pp-solution"><div class="answer-part"><div>${formatText(q.workedSolution)}</div></div></div>
                  </details>
                  <details class="answer-disclosure" data-pp-ms-key="${escapeHtml(qKey)}" ${msOpen ? "open" : ""}>
                    <summary class="answer-summary">Markscheme</summary>
                    <div class="answer pp-markscheme"><div class="answer-part"><ul>${msList}</ul></div></div>
                  </details>
                </div>
              </div>
            </li>
          `;
        })
        .join("");

      body += `
        <section id="sec-past-papers" class="topic-section">
          <h2 class="section-title">Past papers &amp; review questions</h2>
          <div class="pp-toolbar">
            <div class="filters" role="tablist">${ppFilters}</div>
          </div>
          ${
            ppItems
              ? `<ol class="questions">${ppItems}</ol>`
              : '<p class="empty">No questions at this difficulty level for this topic.</p>'
          }
        </section>
      `;
    }

    const tocHtml = toc
      .map(
        (t) =>
          `<li class="${t.sub ? "sub" : ""}"><button data-scroll-to="${t.id}">${escapeHtml(t.label)}</button></li>`
      )
      .join("");

    main.innerHTML = `
      <div class="page page-topic" data-subject="${escapeHtml(topic.subject)}">
        <nav class="breadcrumbs" aria-label="Breadcrumb">
          <button data-go-contents="true">All topics</button>
          <span class="sep">/</span>
          <span>${escapeHtml(subj ? subj.name : topic.subject)}</span>
          <span class="sep">/</span>
          <span>${escapeHtml([un.label, un.name].filter(Boolean).join(" — "))}</span>
        </nav>

        <header class="topic-head">
          <p class="topic-code">${escapeHtml(topic.syllabusCode)}</p>
          <h1>${escapeHtml(topic.title)}</h1>
          <div class="subject-progress">
            <span class="subject-progress-text">Topic ${posInSubject} of ${subjTopics.length} (${subjProg.done} read)</span>
            <span class="progress-track"><span class="progress-fill" style="width:${subjTopics.length ? Math.round((subjProg.done / subjTopics.length) * 100) : 0}%"></span></span>
          </div>
        </header>

        <div class="topic-layout">
          <div class="topic-body">
            ${body}

            <footer class="topic-footer">
              <button class="read-btn ${isDone ? "done" : ""}" data-complete-topic="${escapeHtml(topic.id)}">
                ${isDone ? "Marked as read &mdash; undo" : "Mark this topic as read"}
              </button>
              <div class="pager">
                ${
                  prevTopic
                    ? `<button class="pager-link prev" data-open-topic="${escapeHtml(prevTopic.id)}"><span class="pager-dir">Previous</span><span class="pager-title">${escapeHtml(prevTopic.syllabusCode)} ${escapeHtml(prevTopic.title)}</span></button>`
                    : "<span></span>"
                }
                ${
                  nextTopic
                    ? `<button class="pager-link next" data-open-topic="${escapeHtml(nextTopic.id)}"><span class="pager-dir">Next</span><span class="pager-title">${escapeHtml(nextTopic.syllabusCode)} ${escapeHtml(nextTopic.title)}</span></button>`
                    : unit
                    ? `<button class="pager-link next" data-open-unit="${escapeHtml(unit.unitId)}"><span class="pager-dir">End of unit</span><span class="pager-title">Practice questions</span></button>`
                    : "<span></span>"
                }
              </div>
            </footer>
          </div>

          <aside class="on-this-page" aria-label="On this page">
            <p class="otp-title">On this page</p>
            <ol>${tocHtml}</ol>
            ${unit ? `<button class="otp-practice" data-open-unit="${escapeHtml(unit.unitId)}">Practice questions for this unit</button>` : ""}
          </aside>
        </div>
      </div>
    `;

    renderMath(main);
    watchSections(main);
  }

  // Highlight the current section in "On this page"
  let sectionObserver = null;
  function watchSections(root) {
    if (sectionObserver) sectionObserver.disconnect();
    if (!("IntersectionObserver" in window)) return;
    const links = new Map();
    root.querySelectorAll(".on-this-page [data-scroll-to]").forEach((b) => links.set(b.dataset.scrollTo, b));
    const targets = Array.from(links.keys())
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    sectionObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        if (!visible.length) return;
        visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        links.forEach((b) => b.classList.remove("current"));
        const link = links.get(visible[0].target.id);
        if (link) link.classList.add("current");
      },
      { rootMargin: "-80px 0px -65% 0px" }
    );
    targets.forEach((t) => sectionObserver.observe(t));
  }

  /* ---------- Practice questions ---------- */

  function renderInteractivePractice(unit) {
    const items = unit.interactivePractices || [];
    if (!items.length) return "";
    let completed = 0;
    let correct = 0;
    items.forEach((item) => {
      const res = state.interactiveResults[`${unit.unitId}#${item.id}`];
      if (res) {
        completed += 1;
        if (res.status === "correct") correct += 1;
      }
    });

    const cards = items
      .map((item, idx) => {
        const key = `${unit.unitId}#${item.id}`;
        const res = state.interactiveResults[key];
        const statusClass = res ? `ip-${res.status}` : "";
        let controlHtml = "";

        if (item.type === "fill") {
          const val = res?.userAnswer || "";
          const accentBar = ["á", "é", "í", "ó", "ú", "ñ", "¿", "¡"]
            .map((ch) => `<button type="button" class="ip-accent-btn" data-ip-accent="${ch}" data-ip-target="${escapeHtml(key)}">${ch}</button>`)
            .join("");
          controlHtml = `
            <div class="ip-fill-row">
              <input type="text" class="ip-input" data-ip-input="${escapeHtml(key)}" value="${escapeHtml(val)}" placeholder="Type your Spanish answer..." autocomplete="off" />
              <button type="button" class="ip-btn ip-check" data-ip-check="${escapeHtml(key)}">Check</button>
              <button type="button" class="text-btn underline" data-ip-reveal="${escapeHtml(key)}">Show answer</button>
            </div>
            <div class="ip-accents" aria-label="Spanish accent helper">${accentBar}</div>
          `;
        } else if (item.type === "mcq") {
          const opts = (item.options || [])
            .map((opt, oIdx) => {
              const isSelected = res && res.selectedIndex === oIdx;
              const isCorrectOpt = oIdx === item.correctIndex;
              let cls = "ip-opt";
              if (res) {
                if (isCorrectOpt) cls += " is-correct";
                else if (isSelected) cls += " is-wrong";
              }
              return `<button type="button" class="${cls}" data-ip-option="${escapeHtml(key)}" data-ip-idx="${oIdx}">${formatText(opt)}</button>`;
            })
            .join("");
          controlHtml = `<div class="ip-options">${opts}</div>`;
        }

        let feedbackHtml = "";
        if (res) {
          const label =
            res.status === "correct"
              ? "Correct!"
              : res.status === "revealed"
              ? `Answer: ${Array.isArray(item.answer) ? item.answer[0] : item.answer}`
              : `Not quite${item.hint ? ` — Hint: ${item.hint}` : ""}`;
          feedbackHtml = `
            <div class="ip-feedback ${res.status}">
              <strong>${escapeHtml(label)}</strong>
              ${res.status === "correct" || res.status === "revealed" || item.type === "mcq" ? `<p>${formatText(item.explanation || "")}</p>` : ""}
            </div>
          `;
        }

        return `
          <div class="ip-card ${statusClass}" data-ip-card="${escapeHtml(key)}">
            <div class="ip-card-head">
              <span class="ip-num">${idx + 1}</span>
              ${item.category ? `<span class="ip-cat">${escapeHtml(item.category)}</span>` : ""}
            </div>
            ${item.stimulus ? `<blockquote class="q-stimulus">${formatText(item.stimulus)}</blockquote>` : ""}
            <p class="ip-prompt">${formatText(item.prompt)}</p>
            ${controlHtml}
            ${feedbackHtml}
          </div>
        `;
      })
      .join("");

    return `
      <section class="ip-section" aria-label="Interactive practice">
        <div class="ip-header">
          <div>
            <h2>Interactive practice</h2>
            <p class="ip-sub">Instant-feedback grammar, vocabulary, and reading checks.</p>
          </div>
          <div class="ip-score-wrap">
            <span class="ip-score">${correct} / ${items.length} correct${completed ? ` (${completed} tried)` : ""}</span>
            ${completed ? `<button type="button" class="text-btn underline" data-ip-reset="${escapeHtml(unit.unitId)}">Reset</button>` : ""}
          </div>
        </div>
        <div class="ip-grid">${cards}</div>
      </section>
    `;
  }

  function renderUnitQuiz(unitId) {
    const main = document.getElementById("mainContent");
    const unit = getUnit(unitId);
    if (!unit) {
      renderHome();
      return;
    }
    const subj = getSubject(unit.subject);
    const un = splitUnitName(unit);
    const questions = unit.questions || [];
    const conf = (q) => state.persisted.questionConfidence[`${unitId}#${q.number}`];

    const papers = Array.from(new Set(questions.map((q) => q.paper).filter(Boolean)));
    const filtered = questions.filter((q) => {
      if (state.filter === "all") return true;
      if (state.filter === "review") return conf(q) === "review";
      if (state.filter === "unrated") return !conf(q);
      return q.paper === state.filter;
    });

    const filters = [
      { id: "all", label: `All ${questions.length}` },
      ...papers.map((p) => ({ id: p, label: p })),
      { id: "review", label: "To revisit" },
      { id: "unrated", label: "Not yet tried" },
    ]
      .map(
        (f) =>
          `<button class="filter ${state.filter === f.id ? "active" : ""}" data-quiz-filter="${escapeHtml(f.id)}">${escapeHtml(f.label)}</button>`
      )
      .join("");

    const items = filtered
      .map((q) => {
        const qKey = `${unitId}#${q.number}`;
        const isOpen = state.expandedAnswers.has(qKey);
        const trOpen = state.expandedTranscripts.has(qKey);
        const c = conf(q) || "";
        const prompt = q.prompt || q.question || "";
        const msItems = (q.markscheme || []).map((m) => `<li>${formatText(m)}</li>`).join("");
        const meta = [
          q.paper,
          q.commandTerm,
          q.syllabusRef ? `Syllabus ${q.syllabusRef}` : "",
          ...(q.topicsCovered || []),
        ]
          .filter(Boolean)
          .map((m) => `<span class="meta-item">${escapeHtml(m)}</span>`)
          .join("");

        return `
          <li class="question ${c ? `rated-${c}` : ""}">
            <div class="q-num">${q.number}</div>
            <div class="q-body">
              <p class="q-meta">${meta}</p>
              ${q.stimulus ? `<blockquote class="q-stimulus">${formatText(q.stimulus)}</blockquote>` : ""}
              <div class="q-prompt">
                <span>${formatText(prompt)}</span>
                <span class="q-marks">[${q.marks}]</span>
              </div>

              <div class="q-actions">
                <span class="q-rate">
                  <button class="rate ${c === "got" ? "on" : ""}" data-conf-key="${escapeHtml(qKey)}" data-conf-val="got">I got this</button>
                  <button class="rate ${c === "review" ? "on" : ""}" data-conf-key="${escapeHtml(qKey)}" data-conf-val="review">Revisit</button>
                </span>
              </div>

              <div class="pp-disclosures">
                ${
                  q.transcript
                    ? `<details class="answer-disclosure" data-transcript-key="${escapeHtml(qKey)}" ${trOpen ? "open" : ""}>
                        <summary class="answer-summary">Listening transcript</summary>
                        <div class="answer transcript-box"><div class="answer-part"><div>${formatText(q.transcript)}</div></div></div>
                      </details>`
                    : ""
                }
                <details class="answer-disclosure" data-answer-key="${escapeHtml(qKey)}" ${isOpen ? "open" : ""}>
                  <summary class="answer-summary">Markscheme &amp; model answer</summary>
                  <div class="answer">
                    <div class="answer-part">
                      <h4>Markscheme</h4>
                      <ul>${msItems}</ul>
                    </div>
                    <div class="answer-part">
                      <h4>Model answer</h4>
                      <div>${formatText(q.modelAnswer)}</div>
                    </div>
                  </div>
                </details>
              </div>
            </div>
          </li>
        `;
      })
      .join("");

    main.innerHTML = `
      <div class="page page-practice" data-subject="${escapeHtml(unit.subject)}">
        <nav class="breadcrumbs" aria-label="Breadcrumb">
          <button data-go-contents="true">All topics</button>
          <span class="sep">/</span>
          <span>${escapeHtml(subj ? subj.name : unit.subject)}</span>
          <span class="sep">/</span>
          <span>${escapeHtml([un.label, un.name].filter(Boolean).join(" — "))}</span>
        </nav>

        <header class="topic-head">
          <p class="topic-code">Practice questions</p>
          <h1>${escapeHtml(un.name)}</h1>
          ${unit.description ? `<p class="lede">${formatText(unit.description)}</p>` : ""}
        </header>

        ${
          unit.pastExam
            ? `<div class="exam-banner">
                <div>
                  <strong>Unit Past Exam:</strong> ${escapeHtml(unit.pastExam.title)}
                  <span class="exam-banner-meta">(${escapeHtml(unit.pastExam.duration)}, ${unit.pastExam.totalMarks} marks)</span>
                </div>
                <div class="exam-banner-actions">
                  <button class="ip-btn ip-check" data-open-exam="${escapeHtml(unit.unitId)}" data-exam-tab="paper">Past Exam Paper</button>
                  <button class="text-btn underline" data-open-exam="${escapeHtml(unit.unitId)}" data-exam-tab="markscheme">Separate Mark Scheme</button>
                </div>
              </div>`
            : ""
        }

        <div class="quiz-toolbar">
          <div class="filters" role="tablist">${filters}</div>
          <div class="quiz-tools">
            <button class="text-btn underline" data-expand-all="true">Show all answers</button>
            <button class="text-btn underline" data-expand-all="false">Hide all</button>
          </div>
        </div>

        ${renderInteractivePractice(unit)}

        ${
          items
            ? `<ol class="questions">${items}</ol>`
            : '<p class="empty">No questions match this filter.</p>'
        }
      </div>
    `;

    renderMath(main);
  }

  function renderPastExam(unitId) {
    const main = document.getElementById("mainContent");
    const unit = getUnit(unitId);
    if (!unit || !unit.pastExam) {
      renderHome();
      return;
    }
    const subj = getSubject(unit.subject);
    const un = splitUnitName(unit);
    const pe = unit.pastExam;
    const isMs = state.examTab === "markscheme";

    const paperItems = (pe.questions || [])
      .map(
        (q) => `
        <li class="question">
          <div class="q-num">${q.number}</div>
          <div class="q-body">
            <p class="q-meta">${[q.markType ? `${q.markType} marks` : "", `${q.marks} marks`].filter(Boolean).map((m) => `<span class="meta-item">${escapeHtml(m)}</span>`).join("")}</p>
            <div class="q-prompt">
              <span>${formatText(q.prompt)}</span>
              <span class="q-marks">[${q.marks}]</span>
            </div>
          </div>
        </li>
      `
      )
      .join("");

    const msItems = (pe.questions || [])
      .map((q) => {
        const msList = (q.markscheme || []).map((m) => `<li>${formatText(m)}</li>`).join("");
        return `
          <li class="question">
            <div class="q-num">${q.number}</div>
            <div class="q-body">
              <p class="q-meta"><span class="meta-item">Question ${q.number} Mark Scheme</span><span class="meta-item">[${q.marks} marks]</span></p>
              <div class="answer">
                <div class="answer-part">
                  <h4>Marking Points</h4>
                  <ul>${msList}</ul>
                </div>
                <div class="answer-part">
                  <h4>Worked Solution</h4>
                  <div>${formatText(q.workedSolution)}</div>
                </div>
              </div>
            </div>
          </li>
        `;
      })
      .join("");

    main.innerHTML = `
      <div class="page page-practice" data-subject="${escapeHtml(unit.subject)}">
        <nav class="breadcrumbs" aria-label="Breadcrumb">
          <button data-go-contents="true">All topics</button>
          <span class="sep">/</span>
          <span>${escapeHtml(subj ? subj.name : unit.subject)}</span>
          <span class="sep">/</span>
          <span>${escapeHtml([un.label, un.name].filter(Boolean).join(" — "))}</span>
        </nav>

        <header class="topic-head">
          <p class="topic-code">${isMs ? "Separate Mark Scheme" : "Unit Past Exam"}</p>
          <h1>${escapeHtml(pe.title)}</h1>
          <p class="lede"><span class="meta-item">${escapeHtml(pe.source)}</span><span class="meta-item">${escapeHtml(pe.duration)}</span><span class="meta-item">${pe.totalMarks} marks</span></p>
        </header>

        <div class="quiz-toolbar">
          <div class="filters" role="tablist">
            <button class="filter ${!isMs ? "active" : ""}" data-set-exam-tab="paper">Past Exam Paper</button>
            <button class="filter ${isMs ? "active" : ""}" data-set-exam-tab="markscheme">Separate Mark Scheme</button>
          </div>
          <div class="quiz-tools">
            <button class="text-btn underline" data-open-unit="${escapeHtml(unit.unitId)}">Practice questions</button>
          </div>
        </div>

        ${
          !isMs
            ? `<div class="exam-instructions">${formatText(pe.instructions || "")}</div>
               <ol class="questions">${paperItems}</ol>
               <div class="exam-footer-cta">
                 <button class="ip-btn ip-check" data-set-exam-tab="markscheme">Open Separate Mark Scheme</button>
               </div>`
            : `<div class="exam-instructions">Complete mark scheme and worked solutions for <strong>${escapeHtml(pe.title)}</strong>.</div>
               <ol class="questions">${msItems}</ol>
               <div class="exam-footer-cta">
                 <button class="text-btn underline" data-set-exam-tab="paper">Back to Past Exam Paper</button>
               </div>`
        }
      </div>
    `;

    renderMath(main);
  }

  /* ---------- Economics HL Exam Hub ---------- */

  function getEconLabValues(labId) {
    if (!state.econLabState[labId] && window.EconDiagrams) {
      state.econLabState[labId] = window.EconDiagrams.getDefaults(labId);
    }
    return state.econLabState[labId] || {};
  }

  function renderEconLabCard(lab) {
    const spec = window.EconDiagrams?.getSpec(lab.id);
    if (!spec) return "";
    const vals = getEconLabValues(lab.id);
    const out = window.EconDiagrams.render(lab.id, vals);
    const isHi = state.highlightedDiagramId === lab.id;

    const controlsHtml = spec.controls
      .map((ctrl) => {
        const cur = vals[ctrl.key];
        if (ctrl.type === "select") {
          return `
            <label class="lab-control">
              <span class="lab-control-label">${escapeHtml(ctrl.label)}</span>
              <select class="lab-select" data-lab-control="${escapeHtml(lab.id)}" data-lab-key="${escapeHtml(ctrl.key)}">
                ${ctrl.options
                  .map(([val, lbl]) => `<option value="${escapeHtml(val)}" ${String(cur) === String(val) ? "selected" : ""}>${escapeHtml(lbl)}</option>`)
                  .join("")}
              </select>
            </label>
          `;
        }
        return `
          <label class="lab-control">
            <span class="lab-control-head">
              <span class="lab-control-label">${escapeHtml(ctrl.label)}</span>
              <span class="lab-control-val" data-lab-val="${escapeHtml(lab.id)}:${escapeHtml(ctrl.key)}">${escapeHtml(cur)}</span>
            </span>
            <input class="lab-range" type="range" min="${ctrl.min}" max="${ctrl.max}" step="${ctrl.step}" value="${cur}" data-lab-control="${escapeHtml(lab.id)}" data-lab-key="${escapeHtml(ctrl.key)}" />
          </label>
        `;
      })
      .join("");

    const readoutsHtml = (out.readouts || [])
      .map(
        (r) => `
          <div class="lab-readout">
            <span class="lab-readout-label">${escapeHtml(r.label)}</span>
            <span class="lab-readout-value">${escapeHtml(r.value)}</span>
          </div>
        `
      )
      .join("");

    return `
      <article class="diagram-lab-card ${isHi ? "is-highlighted" : ""}" id="${escapeHtml(lab.id)}" data-lab-card="${escapeHtml(lab.id)}">
        <div class="diagram-lab-head">
          <div>
            <div class="diagram-lab-meta">
              <span class="econ-unit-pill unit-${escapeHtml(lab.unit)}">${escapeHtml(lab.unit.toUpperCase())}</span>
              <span class="code">${escapeHtml(lab.syllabusCode)}</span>
              <span class="lab-badge">Interactive</span>
            </div>
            <h3 class="diagram-lab-title">${escapeHtml(lab.title)}</h3>
          </div>
          <div class="diagram-lab-actions">
            <button type="button" class="pill-btn small" data-lab-reset="${escapeHtml(lab.id)}">Reset</button>
            ${lab.linkedTopicId ? `<button type="button" class="pill-btn small" data-open-topic="${escapeHtml(lab.linkedTopicId)}">Open topic</button>` : ""}
          </div>
        </div>
        <div class="diagram-lab-body">
          <div class="diagram-lab-stage" data-lab-stage="${escapeHtml(lab.id)}">
            ${out.svg}
          </div>
          <div class="diagram-lab-panel">
            <div class="lab-readouts" data-lab-readouts="${escapeHtml(lab.id)}">${readoutsHtml}</div>
            <div class="lab-controls">${controlsHtml}</div>
            <p class="lab-live-note" data-lab-note="${escapeHtml(lab.id)}">${escapeHtml(out.note)}</p>
          </div>
        </div>
        <div class="diagram-lab-notes">
          <p><strong>Quick explainer:</strong> ${escapeHtml(lab.quickExplainer)}</p>
          <p><strong>Axes:</strong> ${escapeHtml(lab.axes)} &middot; <strong>Triggers:</strong> ${escapeHtml(lab.shiftTrigger)}</p>
          <p class="lab-exam-tip"><strong>Exam trap:</strong> ${escapeHtml(lab.examTip)}</p>
        </div>
      </article>
    `;
  }

  function updateEconLab(labId) {
    if (!window.EconDiagrams) return;
    const vals = getEconLabValues(labId);
    const out = window.EconDiagrams.render(labId, vals);
    if (!out) return;
    const stage = document.querySelector(`[data-lab-stage="${labId}"]`);
    if (stage) stage.innerHTML = out.svg;
    const ro = document.querySelector(`[data-lab-readouts="${labId}"]`);
    if (ro) {
      ro.innerHTML = (out.readouts || [])
        .map(
          (r) => `
            <div class="lab-readout">
              <span class="lab-readout-label">${escapeHtml(r.label)}</span>
              <span class="lab-readout-value">${escapeHtml(r.value)}</span>
            </div>
          `
        )
        .join("");
    }
    const note = document.querySelector(`[data-lab-note="${labId}"]`);
    if (note) note.textContent = out.note;
    Object.keys(vals).forEach((k) => {
      const valEl = document.querySelector(`[data-lab-val="${labId}:${k}"]`);
      if (valEl) valEl.textContent = String(vals[k]);
    });
  }

  function renderEconHub() {
    const main = document.getElementById("mainContent");
    const hub = data.econHub;
    if (!main || !hub) return;

    const unitFilter = state.econUnitFilter || "all";
    const q = (state.econHubQuery || "").trim().toLowerCase();
    const tab = state.econHubTab || "diagrams";

    const labs = hub.interactiveLabs || [];
    const refs = hub.referenceDiagrams || [];
    const rwes = hub.rwes || [];

    const unitCounts = {
      all: rwes.length,
      micro: rwes.filter((r) => r.unit === "micro").length,
      macro: rwes.filter((r) => r.unit === "macro").length,
      global: rwes.filter((r) => r.unit === "global").length,
    };

    const matchesFilter = (item, extraText) => {
      if (unitFilter !== "all" && item.unit !== unitFilter) return false;
      if (!q) return true;
      return `${item.title || ""} ${item.syllabusCode || ""} ${extraText || ""}`.toLowerCase().includes(q);
    };

    let tabBody = "";

    if (tab === "diagrams") {
      const filteredLabs = labs.filter((l) => matchesFilter(l, `${l.quickExplainer} ${l.shiftTrigger} ${l.examTip}`));
      const topicMap = new Map(data.topics.map((t) => [t.id, t]));
      const filteredRefs = state.econInteractiveOnly
        ? []
        : refs
            .map((r) => {
              const t = topicMap.get(r.topicId);
              const vis = t?.visuals?.[r.visualIndex];
              if (!vis) return null;
              return { ...r, topicTitle: t.title, title: vis.title, caption: vis.caption, content: vis.content };
            })
            .filter((r) => r && matchesFilter(r, `${r.caption} ${r.shiftTrigger} ${r.examTip} ${r.topicTitle}`));

      tabBody = `
        <div class="econ-toolbar">
          <div class="econ-filter-pills" role="group" aria-label="Filter by Economics unit">
            ${[["all", "All units"], ["micro", "Micro (Unit 2)"], ["macro", "Macro (Unit 3)"], ["global", "Global (Unit 4)"]]
              .map(([k, lbl]) => `<button type="button" class="pill-btn small ${unitFilter === k ? "active" : ""}" data-econ-unit="${k}">${lbl}</button>`)
              .join("")}
          </div>
          <div class="econ-toolbar-right">
            <input id="econHubSearch" class="econ-search-input" type="search" value="${escapeHtml(state.econHubQuery)}" placeholder="Filter diagrams (e.g. tariff, Phillips, Gini)" />
            <button type="button" class="pill-btn small ${state.econInteractiveOnly ? "active" : ""}" data-econ-toggle-interactive="true">Interactive only</button>
          </div>
        </div>

        <section class="econ-section">
          <div class="econ-section-head">
            <h2>Interactive Diagram Labs</h2>
            <p>${filteredLabs.length} shiftable diagram${filteredLabs.length === 1 ? "" : "s"} &mdash; drag sliders to inspect equilibrium, incidence, welfare loss, and shifts live.</p>
          </div>
          ${
            filteredLabs.length
              ? `<div class="diagram-lab-grid">${filteredLabs.map(renderEconLabCard).join("")}</div>`
              : `<p class="empty-note">No interactive labs match your current filter.</p>`
          }
        </section>

        ${
          state.econInteractiveOnly
            ? ""
            : `
          <section class="econ-section">
            <div class="econ-section-head">
              <h2>Full Syllabus Quick-Reference Gallery</h2>
              <p>${filteredRefs.length} topic diagram${filteredRefs.length === 1 ? "" : "s"} pulled directly from your Economics HL notes with axes, triggers, and exam traps.</p>
            </div>
            ${
              filteredRefs.length
                ? `<div class="diagram-ref-grid">
                    ${filteredRefs
                      .map(
                        (r) => `
                        <article class="diagram-ref-card">
                          <div class="diagram-lab-meta">
                            <span class="econ-unit-pill unit-${escapeHtml(r.unit)}">${escapeHtml(r.unit.toUpperCase())}</span>
                            <span class="code">${escapeHtml(r.syllabusCode)}</span>
                          </div>
                          <h3 class="diagram-ref-title">${escapeHtml(r.title)}</h3>
                          <div class="diagram-ref-svg">${r.content}</div>
                          <div class="diagram-ref-notes">
                            <p><strong>Axes:</strong> ${escapeHtml(r.axes)}</p>
                            <p><strong>Trigger:</strong> ${escapeHtml(r.shiftTrigger)}</p>
                            <p class="lab-exam-tip"><strong>Exam tip:</strong> ${escapeHtml(r.examTip)}</p>
                          </div>
                          <button type="button" class="pill-btn small" data-open-topic="${escapeHtml(r.topicId)}">Open ${escapeHtml(r.syllabusCode)} topic</button>
                        </article>
                      `
                      )
                      .join("")}
                  </div>`
                : `<p class="empty-note">No reference diagrams match your current filter.</p>`
            }
          </section>
        `
        }
      `;
    } else {
      const filteredRwes = rwes.filter((r) =>
        matchesFilter(r, `${r.countryYear} ${r.summary} ${r.dataHook} ${r.evaluationAngle} ${(r.tags || []).join(" ")}`)
      );

      tabBody = `
        <div class="econ-toolbar">
          <div class="econ-filter-pills" role="group" aria-label="Filter Paper 1 RWEs by unit">
            ${[
              ["all", `All (${unitCounts.all})`],
              ["micro", `Micro (${unitCounts.micro})`],
              ["macro", `Macro (${unitCounts.macro})`],
              ["global", `Global (${unitCounts.global})`],
            ]
              .map(([k, lbl]) => `<button type="button" class="pill-btn small ${unitFilter === k ? "active" : ""}" data-econ-unit="${k}">${lbl}</button>`)
              .join("")}
          </div>
          <div class="econ-toolbar-right">
            <input id="econHubSearch" class="econ-search-input" type="search" value="${escapeHtml(state.econHubQuery)}" placeholder="Search RWEs (e.g. soda, tariff, Gini)" />
            <button type="button" class="pill-btn small ${state.econRecallMode ? "active" : ""}" data-econ-toggle-recall="true">${state.econRecallMode ? "Recall mode: ON" : "Recall mode"}</button>
          </div>
        </div>

        <section class="econ-section">
          <div class="econ-section-head">
            <h2>Paper 1 Real-World Examples</h2>
            <p>${filteredRwes.length} exam-ready RWE${filteredRwes.length === 1 ? "" : "s"} (10 Micro &middot; 10 Macro &middot; 10 Global). Each card pairs a data hook, evaluation angle, matching diagram, and a ready-to-use PEEL drop-in line.</p>
          </div>
          ${
            filteredRwes.length
              ? `<div class="rwe-grid">
                  ${filteredRwes
                    .map((r) => {
                      const isHidden = state.econRecallMode && !state.econExpandedRwes.has(r.id);
                      return `
                        <article class="rwe-card">
                          <div class="rwe-card-head">
                            <div class="diagram-lab-meta">
                              <span class="econ-unit-pill unit-${escapeHtml(r.unit)}">${escapeHtml(r.unit.toUpperCase())}</span>
                              <span class="code">${escapeHtml(r.syllabusCode)}</span>
                              <span class="rwe-country">${escapeHtml(r.countryYear)}</span>
                            </div>
                            <h3 class="rwe-title">${escapeHtml(r.title)}</h3>
                            <div class="rwe-tags">${(r.tags || []).map((t) => `<span class="rwe-tag">${escapeHtml(t)}</span>`).join("")}</div>
                          </div>
                          <p class="rwe-summary">${escapeHtml(r.summary)}</p>
                          <div class="rwe-details ${isHidden ? "is-concealed" : ""}">
                            <p><strong>Data hook:</strong> ${escapeHtml(r.dataHook)}</p>
                            <p><strong>Evaluation angle:</strong> ${escapeHtml(r.evaluationAngle)}</p>
                            <blockquote class="rwe-dropin">
                              <span class="rwe-dropin-label">Paper 1 drop-in</span>
                              ${escapeHtml(r.examDropIn)}
                            </blockquote>
                          </div>
                          <div class="rwe-actions">
                            <button type="button" class="pill-btn small" data-jump-diagram="${escapeHtml(r.diagramId)}">View diagram: ${escapeHtml(r.diagramLabel)}</button>
                            ${
                              state.econRecallMode
                                ? `<button type="button" class="pill-btn small" data-rwe-reveal="${escapeHtml(r.id)}">${isHidden ? "Reveal details" : "Hide details"}</button>`
                                : `<button type="button" class="pill-btn small" data-copy-rwe="${escapeHtml(r.id)}">Copy drop-in</button>`
                            }
                          </div>
                        </article>
                      `;
                    })
                    .join("")}
                </div>`
              : `<p class="empty-note">No Paper 1 RWEs match your current filter.</p>`
          }
        </section>
      `;
    }

    main.innerHTML = `
      <div class="econ-hub-view">
        <header class="econ-hub-header">
          <p class="eyebrow">Economics HL &middot; Paper 1 &amp; Diagram Studio</p>
          <h1>${escapeHtml(hub.title)}</h1>
          <p class="econ-hub-sub">${escapeHtml(hub.subtitle)}</p>
          <div class="econ-hub-tabs" role="tablist" aria-label="Economics Exam Hub sections">
            <button type="button" role="tab" aria-selected="${tab === "diagrams"}" class="econ-tab-btn ${tab === "diagrams" ? "active" : ""}" data-econ-tab="diagrams">
              Diagrams <span class="tab-count">${labs.length} labs + ${refs.length}</span>
            </button>
            <button type="button" role="tab" aria-selected="${tab === "rwes"}" class="econ-tab-btn ${tab === "rwes" ? "active" : ""}" data-econ-tab="rwes">
              Paper 1 RWEs <span class="tab-count">${rwes.length}</span>
            </button>
          </div>
        </header>
        ${tabBody}
      </div>
    `;

    renderMath(main);

    if (state.highlightedDiagramId && tab === "diagrams") {
      const targetId = state.highlightedDiagramId;
      requestAnimationFrame(() => {
        const el = document.getElementById(targetId);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }

  /* ---------- View routing ---------- */

  function renderCurrentView(keepScroll) {
    renderSidebar();
    if (state.view !== "home" && window.IBScene3D) {
      window.IBScene3D.destroy();
    }
    if (state.view === "topic" && state.activeId) {
      renderTopic(state.activeId);
    } else if (state.view === "unit" && state.activeId) {
      renderUnitQuiz(state.activeId);
    } else if (state.view === "past-exam" && state.activeId) {
      renderPastExam(state.activeId);
    } else if (state.view === "econ-hub") {
      renderEconHub();
    } else if (state.view === "triage") {
      const main = document.getElementById("mainContent");
      if (window.IBTriage && main) {
        window.IBTriage.render(main, data, state.persisted, {
          openTopic: (topicId) => navigate("topic", topicId),
        });
      }
    } else if (state.view === "contents") {
      renderHome();
    } else {
      renderLanding();
    }
    document.body.classList.toggle("is-landing", state.view === "home");
    const triageBtn = document.getElementById("triageBtn");
    if (triageBtn) triageBtn.classList.toggle("active", state.view === "triage");
    syncSidebarBackdrop();
    if (!keepScroll) window.scrollTo({ top: 0, behavior: "instant" });
  }

  function navigate(view, id) {
    state.view = view;
    state.activeId = id || null;
    if (view === "topic") {
      const t = data.topics.find((x) => x.id === id);
      if (t) state.openUnits.add(t.unitId);
      state.ppDifficulty = "all";
    } else if (view === "unit" || view === "past-exam") {
      state.openUnits.add(id);
      state.filter = "all";
    }
    if (view === "topic" || view === "unit") {
      state.persisted.lastVisited = { view, id };
      savePersisted();
    }
    if (view === "triage") {
      if (location.hash !== "#/triage") history.replaceState(null, "", "#/triage");
    } else if (location.hash === "#/triage" || location.hash === "#triage") {
      history.replaceState(null, "", location.pathname + location.search);
    }
    document.getElementById("searchResults")?.classList.add("hidden");
    setMobileSearchOpen(false);
    const sb = document.getElementById("sidebar");
    if (sb) {
      if (NARROW.matches || view !== "home") sb.classList.remove("open");
    }
    syncSidebarBackdrop();
    renderCurrentView();
  }

  /* ---------- Search ---------- */

  function handleSearch(query) {
    const box = document.getElementById("searchResults");
    if (!box) return;
    const q = query.trim().toLowerCase();
    if (!q) {
      box.classList.add("hidden");
      box.innerHTML = "";
      return;
    }

    const matches = [];
    for (const t of data.topics) {
      const hay = [
        t.title,
        t.syllabusCode,
        t.summary,
        ...(t.definitions || []).map((d) => `${d.term} ${d.definition}`),
      ]
        .join(" ")
        .toLowerCase();
      if (hay.includes(q)) matches.push({ kind: "topic", item: t });
      if (matches.length >= 10) break;
    }

    if (data.econHub) {
      for (const lab of data.econHub.interactiveLabs || []) {
        const hay = `${lab.title} ${lab.syllabusCode} ${lab.quickExplainer}`.toLowerCase();
        if (hay.includes(q)) matches.push({ kind: "diagram", item: lab });
        if (matches.length >= 14) break;
      }
      for (const rwe of data.econHub.rwes || []) {
        const hay = `${rwe.title} ${rwe.countryYear} ${rwe.syllabusCode} ${rwe.summary} ${(rwe.tags || []).join(" ")}`.toLowerCase();
        if (hay.includes(q)) matches.push({ kind: "rwe", item: rwe });
        if (matches.length >= 16) break;
      }
    }

    if (!matches.length) {
      box.innerHTML = `<p class="search-empty">Nothing found for &ldquo;${escapeHtml(query)}&rdquo;.</p>`;
    } else {
      box.innerHTML = matches
        .map((m) => {
          if (m.kind === "diagram") {
            return `
              <button class="search-item" data-jump-diagram="${escapeHtml(m.item.id)}">
                <span class="search-item-meta">Economics HL &middot; Interactive Lab &mdash; ${escapeHtml(m.item.syllabusCode)}</span>
                <span class="search-item-title">${escapeHtml(m.item.title)}</span>
              </button>
            `;
          }
          if (m.kind === "rwe") {
            return `
              <button class="search-item" data-open-econ-hub="rwes" data-rwe-query="${escapeHtml(m.item.title)}">
                <span class="search-item-meta">Economics HL &middot; Paper 1 RWE &mdash; ${escapeHtml(m.item.countryYear)}</span>
                <span class="search-item-title">${escapeHtml(m.item.title)}</span>
              </button>
            `;
          }
          const t = m.item;
          const s = getSubject(t.subject);
          return `
            <button class="search-item" data-open-topic="${escapeHtml(t.id)}">
              <span class="search-item-meta">${escapeHtml(s ? s.name : t.subject)} — ${escapeHtml(t.syllabusCode)}</span>
              <span class="search-item-title">${escapeHtml(t.title)}</span>
            </button>
          `;
        })
        .join("");
    }
    box.classList.remove("hidden");
  }

  /* ---------- Events ---------- */

  document.addEventListener("click", (e) => {
    if (e.target.id === "sidebarBackdrop") {
      document.getElementById("sidebar")?.classList.remove("open");
      syncSidebarBackdrop();
      return;
    }
    const target = e.target.closest("button");
    if (!target) {
      const searchBox = document.getElementById("searchResults");
      if (searchBox && !e.target.closest(".masthead-search")) searchBox.classList.add("hidden");
      return;
    }

    if (target.id === "mobileSearchBtn") {
      setMobileSearchOpen(true);
      return;
    }
    if (target.id === "mobileSearchClose") {
      setMobileSearchOpen(false);
      return;
    }

    if (target.id === "sidebarToggle") {
      const sb = document.getElementById("sidebar");
      if (!sb) return;
      if (NARROW.matches || document.body.classList.contains("is-landing")) {
        const opening = !sb.classList.contains("open");
        sb.classList.toggle("open", opening);
        if (opening) sb.classList.remove("collapsed");
      } else {
        sb.classList.toggle("collapsed");
      }
      syncSidebarBackdrop();
      return;
    }
    if (target.id === "homeBtn" || target.dataset.goHome) {
      navigate("home");
      return;
    }
    if (target.dataset.goContents) {
      state.tocSubjectFilter = target.dataset.subjectJump || "all";
      navigate("contents");
      return;
    }
    if (target.dataset.tocSubject) {
      state.tocSubjectFilter = target.dataset.tocSubject;
      renderHome();
      return;
    }
    if (target.id === "themeToggle") {
      state.persisted.theme = state.persisted.theme === "dark" ? "light" : "dark";
      applyTheme(state.persisted.theme);
      savePersisted();
      return;
    }
    if (target.id === "printBtn") {
      window.print();
      return;
    }

    if (target.dataset.toggleUnit) {
      const id = target.dataset.toggleUnit;
      if (state.openUnits.has(id)) state.openUnits.delete(id);
      else state.openUnits.add(id);
      renderSidebar();
      return;
    }
    if (target.dataset.openTopic) {
      if (searchInput) searchInput.value = "";
      navigate("topic", target.dataset.openTopic);
      return;
    }
    if (target.dataset.openUnit) {
      navigate("unit", target.dataset.openUnit);
      return;
    }
    if (target.dataset.openExam) {
      state.examTab = target.dataset.examTab || "paper";
      navigate("past-exam", target.dataset.openExam);
      return;
    }
    if (target.dataset.openTriage) {
      navigate("triage");
      return;
    }
    if (target.dataset.openEconHub) {
      state.econHubTab = target.dataset.openEconHub;
      state.econHubQuery = target.dataset.rweQuery || "";
      state.highlightedDiagramId = null;
      if (searchInput) searchInput.value = "";
      navigate("econ-hub");
      return;
    }
    if (target.dataset.econTab) {
      state.econHubTab = target.dataset.econTab;
      state.highlightedDiagramId = null;
      renderEconHub();
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (target.dataset.econUnit) {
      state.econUnitFilter = target.dataset.econUnit;
      renderEconHub();
      return;
    }
    if (target.dataset.econToggleInteractive) {
      state.econInteractiveOnly = !state.econInteractiveOnly;
      renderEconHub();
      return;
    }
    if (target.dataset.econToggleRecall) {
      state.econRecallMode = !state.econRecallMode;
      state.econExpandedRwes.clear();
      renderEconHub();
      return;
    }
    if (target.dataset.rweReveal) {
      const id = target.dataset.rweReveal;
      if (state.econExpandedRwes.has(id)) state.econExpandedRwes.delete(id);
      else state.econExpandedRwes.add(id);
      renderEconHub();
      return;
    }
    if (target.dataset.copyRwe) {
      const rwe = (data.econHub?.rwes || []).find((x) => x.id === target.dataset.copyRwe);
      if (rwe && navigator.clipboard) {
        navigator.clipboard.writeText(rwe.examDropIn).catch(() => {});
        const orig = target.textContent;
        target.textContent = "Copied!";
        setTimeout(() => { target.textContent = orig; }, 1400);
      }
      return;
    }
    if (target.dataset.jumpDiagram) {
      const id = target.dataset.jumpDiagram;
      if (searchInput) searchInput.value = "";
      state.econHubTab = "diagrams";
      state.econUnitFilter = "all";
      state.econHubQuery = "";
      state.highlightedDiagramId = id;
      navigate("econ-hub");
      setTimeout(() => {
        if (state.highlightedDiagramId === id) {
          document.getElementById(id)?.classList.remove("is-highlighted");
          state.highlightedDiagramId = null;
        }
      }, 2400);
      return;
    }
    if (target.dataset.labReset) {
      const id = target.dataset.labReset;
      if (window.EconDiagrams) {
        state.econLabState[id] = window.EconDiagrams.getDefaults(id);
        renderEconHub();
      }
      return;
    }
    if (target.dataset.setExamTab) {
      state.examTab = target.dataset.setExamTab;
      renderPastExam(state.activeId);
      window.scrollTo({ top: 0, behavior: "instant" });
      return;
    }
    if (target.dataset.scrollTo) {
      const targetEl = document.getElementById(target.dataset.scrollTo);
      if (targetEl) {
        if (targetEl.tagName === "DETAILS") targetEl.open = true;
        targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return;
    }
    if (target.dataset.completeTopic) {
      const id = target.dataset.completeTopic;
      state.persisted.completedTopics[id] = !state.persisted.completedTopics[id];
      savePersisted();
      renderSidebar();
      const btn = target;
      const done = !!state.persisted.completedTopics[id];
      btn.classList.toggle("done", done);
      btn.innerHTML = done ? "Marked as read &mdash; undo" : "Mark this topic as read";
      const topic = data.topics.find((x) => x.id === id);
      const progEl = document.querySelector(".subject-progress-text");
      if (topic && progEl) {
        const subjTopics = data.units
          .filter((u) => u.subject === topic.subject)
          .flatMap((u) => getTopicsForUnit(u.unitId));
        const posInSubject = subjTopics.findIndex((t) => t.id === topic.id) + 1;
        const subjProg = getSubjectProgress(topic.subject);
        progEl.textContent = `Topic ${posInSubject} of ${subjTopics.length} (${subjProg.done} read)`;
        const fillEl = document.querySelector(".progress-fill");
        if (fillEl) {
          fillEl.style.width = `${subjTopics.length ? Math.round((subjProg.done / subjTopics.length) * 100) : 0}%`;
        }
      }
      return;
    }
    if (target.dataset.quizFilter) {
      state.filter = target.dataset.quizFilter;
      renderUnitQuiz(state.activeId);
      return;
    }
    if (target.dataset.ppDiff) {
      state.ppDifficulty = target.dataset.ppDiff;
      const y = window.scrollY;
      renderTopic(state.activeId);
      window.scrollTo(0, y);
      return;
    }
    if (target.dataset.expandAll) {
      const expand = target.dataset.expandAll === "true";
      const unit = getUnit(state.activeId);
      if (unit) {
        for (const q of unit.questions || []) {
          const key = `${unit.unitId}#${q.number}`;
          if (expand) state.expandedAnswers.add(key);
          else state.expandedAnswers.delete(key);
        }
        const y = window.scrollY;
        renderUnitQuiz(state.activeId);
        window.scrollTo(0, y);
      }
      return;
    }
    if (target.dataset.confKey) {
      const key = target.dataset.confKey;
      const val = target.dataset.confVal;
      if (state.persisted.questionConfidence[key] === val) delete state.persisted.questionConfidence[key];
      else state.persisted.questionConfidence[key] = val;
      savePersisted();
      const y = window.scrollY;
      renderUnitQuiz(state.activeId);
      window.scrollTo(0, y);
      return;
    }
    if (target.dataset.ipAccent) {
      const key = target.dataset.ipTarget;
      const input = document.querySelector(`.ip-input[data-ip-input="${key}"]`);
      if (input) {
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        const ch = target.dataset.ipAccent;
        input.value = input.value.slice(0, start) + ch + input.value.slice(end);
        input.focus();
        input.setSelectionRange(start + ch.length, start + ch.length);
      }
      return;
    }
    if (target.dataset.ipCheck) {
      const key = target.dataset.ipCheck;
      const unit = getUnit(state.activeId);
      const itemId = key.split("#")[1];
      const item = (unit?.interactivePractices || []).find((x) => x.id === itemId);
      const input = document.querySelector(`.ip-input[data-ip-input="${key}"]`);
      if (item && input) {
        const userAns = input.value.trim();
        const accepted = (Array.isArray(item.answer) ? item.answer : [item.answer]).map((a) => String(a).trim().toLowerCase());
        const isCorrect = accepted.includes(userAns.toLowerCase());
        state.interactiveResults[key] = { status: isCorrect ? "correct" : "wrong", userAnswer: userAns };
        const y = window.scrollY;
        renderUnitQuiz(state.activeId);
        window.scrollTo(0, y);
      }
      return;
    }
    if (target.dataset.ipReveal) {
      const key = target.dataset.ipReveal;
      const unit = getUnit(state.activeId);
      const itemId = key.split("#")[1];
      const item = (unit?.interactivePractices || []).find((x) => x.id === itemId);
      if (item) {
        const ans = Array.isArray(item.answer) ? item.answer[0] : item.answer;
        state.interactiveResults[key] = { status: "revealed", userAnswer: ans };
        const y = window.scrollY;
        renderUnitQuiz(state.activeId);
        window.scrollTo(0, y);
      }
      return;
    }
    if (target.dataset.ipOption) {
      const key = target.dataset.ipOption;
      const idx = Number(target.dataset.ipIdx);
      const unit = getUnit(state.activeId);
      const itemId = key.split("#")[1];
      const item = (unit?.interactivePractices || []).find((x) => x.id === itemId);
      if (item) {
        state.interactiveResults[key] = {
          status: idx === item.correctIndex ? "correct" : "wrong",
          selectedIndex: idx,
        };
        const y = window.scrollY;
        renderUnitQuiz(state.activeId);
        window.scrollTo(0, y);
      }
      return;
    }
    if (target.dataset.ipReset) {
      const uid = target.dataset.ipReset;
      Object.keys(state.interactiveResults).forEach((k) => {
        if (k.startsWith(`${uid}#`)) delete state.interactiveResults[k];
      });
      const y = window.scrollY;
      renderUnitQuiz(state.activeId);
      window.scrollTo(0, y);
      return;
    }
  });

  document.addEventListener("input", (e) => {
    if (e.target?.id === "econHubSearch") {
      state.econHubQuery = e.target.value;
      const pos = e.target.selectionStart ?? e.target.value.length;
      renderEconHub();
      const next = document.getElementById("econHubSearch");
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
      return;
    }
    if (e.target?.dataset?.labControl) {
      const labId = e.target.dataset.labControl;
      const key = e.target.dataset.labKey;
      const vals = getEconLabValues(labId);
      vals[key] = e.target.type === "range" ? Number(e.target.value) : e.target.value;
      updateEconLab(labId);
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "sceneSelect") {
      setActiveSceneMode(e.target.value);
    }
    if (e.target?.dataset?.labControl && e.target.tagName === "SELECT") {
      const labId = e.target.dataset.labControl;
      const key = e.target.dataset.labKey;
      const vals = getEconLabValues(labId);
      vals[key] = e.target.value;
      updateEconLab(labId);
    }
  });

  document.addEventListener(
    "toggle",
    (e) => {
      const d = e.target;
      if (!d || d.tagName !== "DETAILS") return;
      if (d.dataset.ppSolKey) {
        if (d.open) state.expandedPpSolutions.add(d.dataset.ppSolKey);
        else state.expandedPpSolutions.delete(d.dataset.ppSolKey);
      } else if (d.dataset.ppMsKey) {
        if (d.open) state.expandedPpMarkschemes.add(d.dataset.ppMsKey);
        else state.expandedPpMarkschemes.delete(d.dataset.ppMsKey);
      } else if (d.dataset.transcriptKey) {
        if (d.open) state.expandedTranscripts.add(d.dataset.transcriptKey);
        else state.expandedTranscripts.delete(d.dataset.transcriptKey);
      } else if (d.dataset.answerKey) {
        if (d.open) state.expandedAnswers.add(d.dataset.answerKey);
        else state.expandedAnswers.delete(d.dataset.answerKey);
      }
      if (d.open) renderMath(d);
    },
    true
  );

  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.classList?.contains("ip-input")) {
      const key = e.target.dataset.ipInput;
      const btn = document.querySelector(`[data-ip-check="${key}"]`);
      if (btn) btn.click();
    }
  });

  const searchInput = document.getElementById("searchInput");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => handleSearch(e.target.value));
    searchInput.addEventListener("focus", (e) => {
      if (e.target.value.trim()) handleSearch(e.target.value);
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.target.value = "";
        handleSearch("");
        setMobileSearchOpen(false);
        e.target.blur();
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const sb = document.getElementById("sidebar");
      if (sb?.classList.contains("open")) {
        sb.classList.remove("open");
        syncSidebarBackdrop();
      }
      setMobileSearchOpen(false);
      return;
    }
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT" || active.isContentEditable)) {
      return;
    }
    if (searchInput) {
      e.preventDefault();
      if (window.innerWidth <= 560) setMobileSearchOpen(true);
      else searchInput.focus();
    }
  });

  // Preview a subject's 3D sculpture when hovering its island card
  document.addEventListener("pointerover", (e) => {
    if (state.view !== "home") return;
    const row = e.target.closest?.(".subject-island[data-scene-hover]");
    if (!row || row.contains(e.relatedTarget)) return;
    setActiveSceneMode(row.dataset.sceneHover);
  });

  function syncInitialRoute() {
    const h = (location.hash || "").toLowerCase();
    const p = (location.pathname || "").toLowerCase();
    if (h === "#/triage" || h === "#triage" || p.endsWith("/triage") || p.endsWith("/triage/")) {
      state.view = "triage";
      state.activeId = null;
    }
  }

  window.addEventListener("hashchange", () => {
    const h = (location.hash || "").toLowerCase();
    if (h === "#/triage" || h === "#triage") {
      if (state.view !== "triage") navigate("triage");
    }
  });

  // KaTeX and Three.js load with `defer`, after this script; re-render once ready.
  window.addEventListener("load", () => renderCurrentView(true));

  applyTheme(state.persisted.theme);
  syncInitialRoute();
  renderCurrentView();
})();
