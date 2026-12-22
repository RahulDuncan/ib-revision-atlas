(function () {
  "use strict";

  const TRIAGE_STORAGE_KEY = "ib_triage_state_v1";
  const TERRAIN_STORAGE_KEY = "ib_terrain_data";
  const GCAL_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
  const TIME_ZONE = "Asia/Manila";
  const EXAM_KEYWORDS = /\b(exam|test|quiz|paper\s*[123]|ia|mock|midterm|final|assessment)\b/i;

  // --- Core Triage Math (shared contract with scripts/triage-tester.mjs) ---

  function computeUrgency(mastery, daysUntilExam) {
    const safeDays = Math.max(daysUntilExam, 1);
    return Number(((1 - mastery) * (1 / safeDays)).toFixed(4));
  }

  function buildRankedBacklog(topics, examDatesBySubject, today) {
    const refToday = today instanceof Date ? today : new Date();
    const enriched = topics.map((t) => {
      const examDateStr = examDatesBySubject[t.subject] || examDatesBySubject[t.subjectId];
      const daysUntilExam = examDateStr
        ? Math.ceil((parseLocalDate(examDateStr) - startOfLocalDay(refToday)) / (1000 * 60 * 60 * 24))
        : 14;
      const urgency = computeUrgency(t.mastery, daysUntilExam);
      const gainPerHour = Number((urgency / Math.max(t.noteCount, 1)).toFixed(4));

      return {
        ...t,
        daysUntilExam,
        urgency,
        gainPerHour,
        isMastered: t.mastery >= 0.8,
      };
    });

    const weak = enriched
      .filter((t) => !t.isMastered)
      .sort((a, b) => {
        if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
        return b.gainPerHour - a.gainPerHour;
      });

    const mastered = enriched
      .filter((t) => t.isMastered)
      .sort((a, b) => b.gainPerHour - a.gainPerHour);

    return { weak, mastered, all: [...weak, ...mastered] };
  }

  function checkAllocationWarning(allocations, backlog) {
    const weakUnscheduled = backlog.weak.filter(
      (t) => !t.skipped && (allocations[t.id] ?? 0) === 0
    );
    const masteredScheduled = backlog.mastered.filter(
      (t) => (allocations[t.id] ?? 0) > 0
    );

    if (weakUnscheduled.length > 0 && masteredScheduled.length > 0) {
      return `Warning: ${masteredScheduled[0].name} (mastered) has scheduled time while ${weakUnscheduled[0].name} (weak) has 0h.`;
    }
    return null;
  }

  // --- Date Helpers ---

  function startOfLocalDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function toISODate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDays(base, offset) {
    return new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
  }

  function parseLocalDate(str) {
    if (!str) return startOfLocalDay(new Date());
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const [y, m, d] = str.split("-").map(Number);
      return new Date(y, m - 1, d);
    }
    const parsed = new Date(str);
    return Number.isNaN(parsed.getTime()) ? startOfLocalDay(new Date()) : parsed;
  }

  function formatShortDay(iso) {
    const d = parseLocalDate(iso);
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  }

  function formatLongDate(iso) {
    const d = parseLocalDate(iso);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function formatMonthTitle(d) {
    return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }

  function formatMonthShort(d) {
    return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shortSubjectLabel(name) {
    if (!name) return "";
    if (name.includes("Business")) return "Business HL";
    if (name.includes("Economics")) return "Econ HL";
    if (name.includes("Computer")) return "CompSci";
    if (name.includes("Math")) return "Math AI";
    if (name.includes("Spanish")) return "Spanish SL";
    if (name.includes("English")) return "English A";
    return name;
  }

  function extractWeightLabel(title) {
    const m = String(title || "").match(/(\d{1,3})\s*%/);
    return m ? `${m[1]}% of Grade` : "Summative Exam";
  }

  function cleanEventTitle(title) {
    return String(title || "").replace(/^Assignment:\s*/i, "").trim();
  }

  // --- State ---

  function defaultRealState() {
    return {
      examDates: {},
      dailyCaps: {},
      dailyCapDefault: 3,
      blocks: {}, // { "YYYY-MM-DD": [{ id, topicId, hours, label? }] }
      pinned: {},
      skipped: {},
      appliedPlans: {}, // { [examId]: { targetHours, prepDays, appliedAt } }
      subjectFilter: "all",
      selectedCalendarName: "School",
      gcalClientId: "",
    };
  }

  function loadRealState() {
    try {
      const raw = localStorage.getItem(TRIAGE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...defaultRealState(),
          ...parsed,
          examDates: parsed.examDates || {},
          dailyCaps: parsed.dailyCaps || {},
          blocks: parsed.blocks || {},
          pinned: parsed.pinned || {},
          skipped: parsed.skipped || {},
          appliedPlans: parsed.appliedPlans || {},
        };
      }
    } catch (_) {}
    return defaultRealState();
  }

  function saveRealState() {
    try {
      localStorage.setItem(TRIAGE_STORAGE_KEY, JSON.stringify(triageState.real));
    } catch (_) {}
  }

  function initialMonthCursor() {
    const src = window.IB_CALENDAR_EXAMS;
    if (src && Array.isArray(src.events) && src.events.length) {
      const todayIso = toISODate(startOfLocalDay(new Date()));
      const future = src.events.filter((e) => e.isExam && e.date >= todayIso).sort((a, b) => a.date.localeCompare(b.date));
      const pick = future[0] || src.events.filter((e) => e.isExam).sort((a, b) => b.date.localeCompare(a.date))[0];
      if (pick) {
        const d = parseLocalDate(pick.date);
        return new Date(d.getFullYear(), d.getMonth(), 1);
      }
    }
    const now = startOfLocalDay(new Date());
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }

  const triageState = {
    real: loadRealState(),
    scheduleView: "month", // "month" | "week"
    monthCursor: initialMonthCursor(),
    selectedExamId: null,
    plannerOpen: true,
    plannerConfig: {}, // { [examId]: { targetHours, prepDays } }
    calendarExamsOnly: true,
    backlogCollapsed: false,
    masteredOpen: false,
    dragPayload: null,
    gcal: {
      panelOpen: false,
      loading: false,
      error: null,
      token: null,
      calendars: [],
      selectedCalendarId: null,
      importedEvents: [],
      lastSyncAt: null,
    },
    callbacks: {
      openTopic: null,
    },
  };

  function getActiveModel() {
    return triageState.real;
  }

  function loadTerrainOverrides() {
    if (window.IB_TERRAIN && typeof window.IB_TERRAIN === "object") {
      return window.IB_TERRAIN;
    }
    try {
      const raw = localStorage.getItem(TERRAIN_STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  function getRealSubjectsAndTopics(data, persisted) {
    const subjects = (data.subjects || []).map((s) => ({
      id: s.id,
      name: s.name || s.title || s.id,
    }));
    const subjectNameById = Object.fromEntries(subjects.map((s) => [s.id, s.name]));
    const completed = (persisted && persisted.completedTopics) || {};
    const conf = (persisted && persisted.questionConfidence) || {};
    const terrain = loadTerrainOverrides();

    const unitStats = {};
    for (const [key, val] of Object.entries(conf)) {
      const hashIdx = key.indexOf("#");
      if (hashIdx === -1) continue;
      const unitId = key.slice(0, hashIdx);
      if (!unitStats[unitId]) unitStats[unitId] = { got: 0, review: 0 };
      if (val === "got") unitStats[unitId].got += 1;
      else if (val === "review") unitStats[unitId].review += 1;
    }

    const topics = (data.topics || []).map((t) => {
      const terrainEntry = terrain[t.id];
      const isDone = !!completed[t.id];
      const stats = unitStats[t.unitId];
      let mastery;

      if (terrainEntry && typeof terrainEntry.mastery === "number") {
        mastery = Math.max(0, Math.min(1, terrainEntry.mastery));
      } else if (stats && stats.got + stats.review > 0) {
        const ratio = stats.got / (stats.got + stats.review);
        mastery = isDone ? 0.55 + 0.45 * ratio : 0.15 + 0.6 * ratio;
      } else {
        mastery = isDone ? 0.85 : 0.35;
      }

      const noteCount = Math.max((t.sections && t.sections.length) || 0, 1);

      return {
        id: t.id,
        subject: subjectNameById[t.subject] || t.subject,
        subjectId: t.subject,
        code: t.syllabusCode || "",
        name: t.title || t.id,
        mastery: Number(mastery.toFixed(2)),
        noteCount,
        lastPracticed: (terrainEntry && terrainEntry.lastPracticed) || null,
        isRealTopic: true,
      };
    });

    return { subjects, topics };
  }

  function getCurrentData(data, persisted) {
    const real = getRealSubjectsAndTopics(data, persisted);
    return {
      subjects: real.subjects,
      topics: real.topics.map((t) => ({
        ...t,
        pinned: !!triageState.real.pinned[t.id],
        skipped: !!triageState.real.skipped[t.id],
      })),
    };
  }

  function getAllocations(blocks) {
    const alloc = {};
    for (const list of Object.values(blocks || {})) {
      for (const blk of list || []) {
        alloc[blk.topicId] = Number(((alloc[blk.topicId] || 0) + (Number(blk.hours) || 0)).toFixed(2));
      }
    }
    return alloc;
  }

  function getSyncedCalendarData() {
    const src = window.IB_CALENDAR_EXAMS;
    if (!src || !Array.isArray(src.events)) {
      return { account: "28ra016@ismanila.org", syncedAt: null, events: [] };
    }
    return src;
  }

  function getActiveCalendarEvents() {
    const todayIso = toISODate(startOfLocalDay(new Date()));
    const cal = getSyncedCalendarData();
    const filtered = triageState.calendarExamsOnly
      ? cal.events.filter((e) => e.isExam)
      : cal.events;
    return {
      account: cal.account || "28ra016@ismanila.org",
      syncedAt: cal.syncedAt || null,
      events: filtered.map((e) => ({ ...e, isPast: e.date < todayIso })),
    };
  }

  function ensureSelectedExam(events) {
    if (!events.length) {
      triageState.selectedExamId = null;
      return null;
    }
    const existing = events.find((e) => e.id === triageState.selectedExamId);
    if (existing) return existing;

    const todayIso = toISODate(startOfLocalDay(new Date()));
    const upcoming = events.filter((e) => e.isExam && e.date >= todayIso).sort((a, b) => a.date.localeCompare(b.date));
    const past = events.filter((e) => e.isExam && e.date < todayIso).sort((a, b) => b.date.localeCompare(a.date));
    const pick = upcoming[0] || past[0] || events[0];
    triageState.selectedExamId = pick.id;
    return pick;
  }

  // --- Study Plan Generator for a Specific Exam ---

  function getPlannerConfigForExam(exam) {
    if (!triageState.plannerConfig[exam.id]) {
      const m = getActiveModel();
      const saved = m.appliedPlans && m.appliedPlans[exam.id];
      const defaultHours = (saved && saved.targetHours) || 12;
      const defaultDays = (saved && saved.prepDays) || 5;
      triageState.plannerConfig[exam.id] = {
        targetHours: defaultHours,
        prepDays: defaultDays,
      };
    }
    return triageState.plannerConfig[exam.id];
  }

  function generateStudyPlan(exam, backlog) {
    const cfg = getPlannerConfigForExam(exam);
    const prepDays = Math.max(1, Math.min(14, Number(cfg.prepDays) || 5));
    const targetHours = Math.max(1, Math.min(60, Number(cfg.targetHours) || 12));
    const examDate = parseLocalDate(exam.date);

    // Pick weakest topics from matching subject (fallback to overall weak backlog)
    let pool = backlog.weak.filter((t) => t.subject === exam.subject && !t.skipped);
    if (pool.length === 0) {
      pool = backlog.all.filter((t) => t.subject === exam.subject);
    }
    if (pool.length === 0) {
      pool = backlog.weak.filter((t) => !t.skipped).slice(0, 6);
    }

    const sessionTemplates = [
      "Active Recall & Concept Check",
      "Practice Questions & Markscheme",
      "Past Paper Drill",
      "Weak Basin Consolidation",
      "Timed Section Test",
      "Summary & Error Log Review",
    ];

    const perDayRaw = Math.round((targetHours / prepDays) * 2) / 2;
    const days = [];
    let allocated = 0;

    for (let i = prepDays; i >= 1; i -= 1) {
      const dayDate = addDays(examDate, -i);
      const iso = toISODate(dayDate);
      const isLast = i === 1;
      const dayTotal = isLast
        ? Math.max(0.5, Number((targetHours - allocated).toFixed(1)))
        : Math.max(0.5, Math.min(perDayRaw, Number((targetHours - allocated).toFixed(1))));
      allocated = Number((allocated + dayTotal).toFixed(1));

      const tA = pool[(prepDays - i) % pool.length];
      const tB = pool[(prepDays - i + 1) % pool.length];
      const h1 = Number((Math.round((dayTotal * 0.5) * 2) / 2).toFixed(1));
      const h2 = Number(Math.max(0.5, dayTotal - h1).toFixed(1));
      const blocks = [];

      if (tA) {
        blocks.push({
          topicId: tA.id,
          topicName: tA.name,
          code: tA.code,
          hours: dayTotal <= 0.5 ? dayTotal : h1,
          note: `${tA.code ? `Topic ${tA.code}: ` : ""}${tA.name}`,
        });
      }
      if (dayTotal > 0.5 && tB) {
        blocks.push({
          topicId: tB.id,
          topicName: tB.name,
          code: tB.code,
          hours: h2,
          note: sessionTemplates[(prepDays - i) % sessionTemplates.length],
        });
      }

      days.push({
        iso,
        label: formatShortDay(iso),
        totalHours: Number(blocks.reduce((s, b) => s + b.hours, 0).toFixed(1)),
        isExamDay: false,
        blocks,
      });
    }

    // Exam day morning light review
    days.push({
      iso: exam.date,
      label: `${formatShortDay(exam.date)} (Exam Day)`,
      totalHours: 0,
      isExamDay: true,
      blocks: [
        {
          topicId: pool[0] ? pool[0].id : null,
          topicName: pool[0] ? pool[0].name : exam.subject,
          hours: 0.5,
          note: "1.0h Morning Light Review & Formula Check",
        },
      ],
    });

    const plannedHours = Number(days.filter((d) => !d.isExamDay).reduce((s, d) => s + d.totalHours, 0).toFixed(1));
    const avgPerDay = Number((plannedHours / prepDays).toFixed(1));

    return {
      exam,
      targetHours,
      prepDays,
      plannedHours,
      avgPerDay,
      days,
      weightLabel: extractWeightLabel(exam.title),
    };
  }

  function applyStudyPlanToCalendar(plan) {
    const m = getActiveModel();
    for (const day of plan.days) {
      if (day.isExamDay) continue;
      if (!m.blocks[day.iso]) m.blocks[day.iso] = [];
      for (const blk of day.blocks) {
        if (!blk.topicId) continue;
        const existing = m.blocks[day.iso].find((b) => b.topicId === blk.topicId && b.planExamId === plan.exam.id);
        if (existing) {
          existing.hours = blk.hours;
        } else {
          m.blocks[day.iso].push({
            id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            topicId: blk.topicId,
            hours: blk.hours,
            planExamId: plan.exam.id,
          });
        }
      }
    }
    if (plan.exam.subject && plan.exam.subject !== "School") {
      m.examDates[plan.exam.subject] = plan.exam.date;
    }
    if (!m.appliedPlans) m.appliedPlans = {};
    m.appliedPlans[plan.exam.id] = {
      targetHours: plan.targetHours,
      prepDays: plan.prepDays,
      appliedAt: new Date().toISOString(),
    };
    persistIfReal();
  }

  function exportStudyPlan(plan) {
    const lines = [
      `# Study Plan: ${cleanEventTitle(plan.exam.title)}`,
      `- Subject: ${plan.exam.subject}`,
      `- Exam Date: ${formatLongDate(plan.exam.date)}`,
      `- Target: ${plan.targetHours}h over ${plan.prepDays} days (${plan.avgPerDay}h/day avg)`,
      "",
      "## Day-by-Day Schedule",
      ...plan.days.flatMap((d) => [
        `### ${d.label}${d.isExamDay ? "" : ` (${d.totalHours}h)`}`,
        ...d.blocks.map((b) => (d.isExamDay ? `- ${b.note}` : `- ${b.hours}h — ${b.note}`)),
        "",
      ]),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `study-plan-${plan.exam.date}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // --- Month Matrix (Sun-Sat) ---

  function buildMonthMatrix(cursorDate) {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const first = new Date(year, month, 1);
    const startWeekday = first.getDay(); // Sun = 0
    const gridStart = new Date(year, month, 1 - startWeekday);
    const cells = [];
    for (let i = 0; i < 42; i += 1) {
      const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      cells.push({
        iso: toISODate(cellDate),
        dayNum: cellDate.getDate(),
        inMonth: cellDate.getMonth() === month,
      });
    }
    return cells;
  }

  function getDayColumns(examDatesBySubject, blocks) {
    const today = startOfLocalDay(new Date());
    let maxOffset = 6;

    for (const dateStr of Object.values(examDatesBySubject || {})) {
      if (!dateStr) continue;
      const diff = Math.ceil((parseLocalDate(dateStr) - today) / (1000 * 60 * 60 * 24));
      if (diff > maxOffset) maxOffset = Math.min(diff, 13);
    }

    for (const dateStr of Object.keys(blocks || {})) {
      if (!blocks[dateStr] || !blocks[dateStr].length) continue;
      const diff = Math.ceil((parseLocalDate(dateStr) - today) / (1000 * 60 * 60 * 24));
      if (diff > maxOffset) maxOffset = Math.min(diff, 13);
    }

    const cols = [];
    for (let i = 0; i <= maxOffset; i += 1) {
      const iso = toISODate(addDays(today, i));
      const exams = Object.entries(examDatesBySubject || {})
        .filter(([, d]) => d === iso)
        .map(([subj]) => subj);
      cols.push({
        iso,
        label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : formatShortDay(iso),
        sublabel: iso,
        exams,
      });
    }
    return cols;
  }

  function getDailyCapForDay(dayIso, model, subjects) {
    const upcomingCaps = [];
    for (const s of subjects) {
      const examDate = model.examDates[s.name];
      const cap = model.dailyCaps[s.name];
      if (examDate && examDate >= dayIso && typeof cap === "number" && cap > 0) {
        upcomingCaps.push(cap);
      }
    }
    return upcomingCaps.length > 0 ? Math.max(...upcomingCaps) : Number(model.dailyCapDefault) || 3;
  }

  // --- Google Calendar Browser Sync (Read-Only) ---

  function matchSubjectFromEvent(text, subjects) {
    const low = text.toLowerCase();
    for (const s of subjects) {
      const nameLow = s.name.toLowerCase();
      if (low.includes(nameLow)) return s.name;
      if (nameLow.includes("econ") && /\becon(omics)?\b/.test(low)) return s.name;
      if (nameLow.includes("computer") && /\b(cs|comp\s*sci|computer\s*science)\b/.test(low)) return s.name;
      if (nameLow.includes("business") && /\b(bm|business)\b/.test(low)) return s.name;
      if (nameLow.includes("math") && /\b(math|maths|aa|ai)\b/.test(low)) return s.name;
      if (nameLow.includes("spanish") && /\bspanish\b/.test(low)) return s.name;
    }
    return null;
  }

  function pickDefaultCalendar(calendars, preferredName) {
    const findByName = (name) =>
      calendars.find((c) => c.summary && c.summary.toLowerCase() === name.toLowerCase());
    if (preferredName) {
      const exact = findByName(preferredName);
      if (exact) return exact;
    }
    return findByName("School") || findByName("Advisory") || calendars.find((c) => c.primary) || calendars[0] || null;
  }

  async function fetchCalendarsAndEvents(token, calendarId, subjects, container, data, persisted) {
    triageState.gcal.loading = true;
    triageState.gcal.error = null;
    renderTriage(container, data, persisted);

    try {
      const listRes = await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!listRes.ok) {
        throw new Error(`Calendar list failed (HTTP ${listRes.status}). Check your token and read-only scope.`);
      }
      const listJson = await listRes.json();
      const calendars = listJson.items || [];
      triageState.gcal.calendars = calendars;
      triageState.gcal.token = token;
      if (!calendars.length) throw new Error("No calendars found on this Google account.");

      const chosen =
        (calendarId && calendars.find((c) => c.id === calendarId)) ||
        pickDefaultCalendar(calendars, triageState.real.selectedCalendarName);
      triageState.gcal.selectedCalendarId = chosen.id;
      triageState.real.selectedCalendarName = chosen.summary || "School";

      const now = new Date();
      const twoWeeksOut = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
      const params = new URLSearchParams({
        singleEvents: "true",
        orderBy: "startTime",
        timeMin: now.toISOString(),
        timeMax: twoWeeksOut.toISOString(),
        timeZone: TIME_ZONE,
      });

      const eventsRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(chosen.id)}/events?${params}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!eventsRes.ok) throw new Error(`Fetching events failed (HTTP ${eventsRes.status}).`);

      const eventsJson = await eventsRes.json();
      const events = eventsJson.items || [];
      const exams = events.filter((e) => EXAM_KEYWORDS.test(`${e.summary || ""} ${e.description || ""}`));

      const imported = [];
      const today = startOfLocalDay(new Date());
      for (const ev of exams) {
        const rawStart = ev.start && (ev.start.date || ev.start.dateTime);
        if (!rawStart) continue;
        const isoDate = rawStart.slice(0, 10);
        const title = ev.summary || "Untitled assessment";
        const matchedSubject = matchSubjectFromEvent(`${title} ${ev.description || ""}`, subjects);
        if (matchedSubject) {
          if (!triageState.real.examDates[matchedSubject] || isoDate < triageState.real.examDates[matchedSubject]) {
            triageState.real.examDates[matchedSubject] = isoDate;
            const daysAway = Math.max(Math.ceil((parseLocalDate(isoDate) - today) / (1000 * 60 * 60 * 24)), 1);
            triageState.real.dailyCaps[matchedSubject] = daysAway <= 3 ? 4 : daysAway <= 7 ? 3 : 2;
          }
        }
        imported.push({ title, date: isoDate, subject: matchedSubject });
      }

      saveRealState();
      triageState.gcal.importedEvents = imported;
      triageState.gcal.lastSyncAt = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      triageState.gcal.error = null;
    } catch (err) {
      triageState.gcal.error = err.message || "Calendar sync failed.";
    } finally {
      triageState.gcal.loading = false;
      renderTriage(container, data, persisted);
    }
  }

  function loadGoogleIdentityScript() {
    return new Promise((resolve, reject) => {
      if (window.google && window.google.accounts && window.google.accounts.oauth2) {
        resolve();
        return;
      }
      const existing = document.querySelector('script[data-gis-script="true"]');
      if (existing) {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", () => reject(new Error("Could not load Google sign-in script.")), { once: true });
        return;
      }
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      s.dataset.gisScript = "true";
      s.onload = resolve;
      s.onerror = () => reject(new Error("Could not load Google sign-in script."));
      document.head.appendChild(s);
    });
  }

  async function launchOAuthSync(clientId, subjects, container, data, persisted) {
    if (!clientId) {
      triageState.gcal.error = "Enter a Google OAuth Client ID, or paste a read-only access token below.";
      renderTriage(container, data, persisted);
      return;
    }
    triageState.real.gcalClientId = clientId;
    saveRealState();
    triageState.gcal.loading = true;
    triageState.gcal.error = null;
    renderTriage(container, data, persisted);

    try {
      await loadGoogleIdentityScript();
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: GCAL_SCOPE,
        callback: (resp) => {
          if (resp.error) {
            triageState.gcal.loading = false;
            triageState.gcal.error = `Google auth error: ${resp.error}`;
            renderTriage(container, data, persisted);
            return;
          }
          fetchCalendarsAndEvents(resp.access_token, null, subjects, container, data, persisted);
        },
      });
      tokenClient.requestAccessToken({ prompt: "consent" });
    } catch (err) {
      triageState.gcal.loading = false;
      triageState.gcal.error = err.message || "Failed to start Google OAuth.";
      renderTriage(container, data, persisted);
    }
  }

  // --- Mutations ---

  function persistIfReal() {
    saveRealState();
  }

  function addBlock(dayIso, topicId, hours = 0.5) {
    const model = getActiveModel();
    if (!model.blocks[dayIso]) model.blocks[dayIso] = [];
    const existing = model.blocks[dayIso].find((b) => b.topicId === topicId);
    if (existing) existing.hours = Number((existing.hours + hours).toFixed(2));
    else model.blocks[dayIso].push({ id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, topicId, hours });
    persistIfReal();
  }

  function moveBlock(fromDay, blockId, toDay) {
    if (fromDay === toDay) return;
    const model = getActiveModel();
    const list = model.blocks[fromDay] || [];
    const idx = list.findIndex((b) => b.id === blockId);
    if (idx === -1) return;
    const [blk] = list.splice(idx, 1);
    if (!model.blocks[toDay]) model.blocks[toDay] = [];
    const existing = model.blocks[toDay].find((b) => b.topicId === blk.topicId);
    if (existing) existing.hours = Number((existing.hours + blk.hours).toFixed(2));
    else model.blocks[toDay].push(blk);
    persistIfReal();
  }

  function adjustBlockHours(dayIso, blockId, delta) {
    const model = getActiveModel();
    const list = model.blocks[dayIso] || [];
    const idx = list.findIndex((b) => b.id === blockId);
    if (idx === -1) return;
    const next = Number((list[idx].hours + delta).toFixed(2));
    if (next <= 0) list.splice(idx, 1);
    else list[idx].hours = next;
    persistIfReal();
  }

  function removeBlock(dayIso, blockId) {
    const model = getActiveModel();
    if (!model.blocks[dayIso]) return;
    model.blocks[dayIso] = model.blocks[dayIso].filter((b) => b.id !== blockId);
    persistIfReal();
  }

  // --- Rendering ---

  function renderTopicCard(topic, scheduledHours, firstDayIso) {
    const pct = Math.round(topic.mastery * 100);
    const isMastered = topic.isMastered;

    return `
      <article
        class="tr-topic ${isMastered ? "is-mastered" : ""} ${topic.pinned ? "is-pinned" : ""} ${topic.skipped ? "is-skipped" : ""}"
        draggable="true"
        data-tr-drag-topic="${escapeHtml(topic.id)}"
      >
        <div class="tr-topic-meta">
          <span>${escapeHtml(topic.subject)}${topic.code ? ` · <span class="tr-mono">${escapeHtml(topic.code)}</span>` : ""}</span>
          ${scheduledHours > 0 ? `<span class="tr-mono tr-topic-sched">${scheduledHours}h</span>` : ""}
        </div>
        <div class="tr-topic-name">${escapeHtml(topic.name)}</div>
        <div class="tr-topic-gain tr-mono">Gain ${topic.gainPerHour.toFixed(4)}</div>
        <div class="tr-mastery-row">
          <div class="tr-bar-track" aria-hidden="true">
            <div class="tr-bar-fill ${isMastered ? "mastered" : "weak"}" style="width: ${pct}%"></div>
          </div>
          <span class="tr-mono tr-mastery-pct">${pct}%</span>
        </div>
        <div class="tr-topic-actions">
          <button type="button" class="tr-act-btn" data-tr-quick-add="${escapeHtml(topic.id)}" data-tr-day="${escapeHtml(firstDayIso)}">+ +0.5h</button>
          <button type="button" class="tr-act-btn ${topic.pinned ? "active" : ""}" data-tr-pin="${escapeHtml(topic.id)}">${topic.pinned ? "Pinned" : "Pin"}</button>
          <button type="button" class="tr-act-btn ${topic.skipped ? "active" : ""}" data-tr-skip="${escapeHtml(topic.id)}">${topic.skipped ? "Restore" : "Skip"}</button>
        </div>
      </article>
    `;
  }

  function renderGcalPanel() {
    if (!triageState.gcal.panelOpen) return "";
    const g = triageState.gcal;
    const calOptions = g.calendars
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${c.id === g.selectedCalendarId ? "selected" : ""}>${escapeHtml(c.summary)}${c.primary ? " (primary)" : ""}</option>`
      )
      .join("");

    return `
      <section class="tr-gcal-panel" aria-label="Google Calendar sync">
        <div class="tr-gcal-head">
          <div>
            <h2>Sync from Google Calendar</h2>
            <p class="tr-muted">Strictly read-only (<code class="inline-code">calendar.readonly</code>). Pre-synced from <strong>28ra016@ismanila.org</strong>. Refresh anytime via <code class="inline-code">node scripts/sync-gcal-exams.mjs</code> or live OAuth below.</p>
          </div>
          <button type="button" class="tr-icon-close" data-tr-gcal-close="true" aria-label="Close">&times;</button>
        </div>
        <div class="tr-gcal-grid">
          <div class="tr-field">
            <label for="trGcalClientId">Google OAuth Client ID</label>
            <div class="tr-inline-input">
              <input id="trGcalClientId" type="text" placeholder="123456-abc.apps.googleusercontent.com" value="${escapeHtml(triageState.real.gcalClientId || "")}" />
              <button type="button" class="tr-btn-solid" data-tr-gcal-oauth="true" ${g.loading ? "disabled" : ""}>${g.loading ? "Syncing…" : "Connect"}</button>
            </div>
          </div>
          <div class="tr-field">
            <label for="trGcalToken">Or paste read-only access token</label>
            <div class="tr-inline-input">
              <input id="trGcalToken" type="password" placeholder="ya29.a0..." value="" autocomplete="off" />
              <button type="button" class="tr-btn-outline" data-tr-gcal-token-sync="true" ${g.loading ? "disabled" : ""}>Sync</button>
            </div>
          </div>
        </div>
        ${
          g.calendars.length
            ? `<div class="tr-gcal-calrow">
                 <label for="trGcalSelect">Calendar</label>
                 <select id="trGcalSelect">${calOptions}</select>
                 <button type="button" class="tr-act-btn" data-tr-gcal-refresh="true">Refresh 14d</button>
                 ${g.lastSyncAt ? `<span class="tr-mono tr-muted">Synced ${escapeHtml(g.lastSyncAt)}</span>` : ""}
               </div>`
            : ""
        }
        ${g.error ? `<p class="tr-gcal-error" role="alert">${escapeHtml(g.error)}</p>` : ""}
      </section>
    `;
  }

  function renderCalendarColumn(model, calInfo, selectedExam, daysHtml) {
    const cursor = triageState.monthCursor || startOfLocalDay(new Date());
    const todayIso = toISODate(startOfLocalDay(new Date()));
    const eventsByDay = {};
    for (const ev of calInfo.events) {
      if (!eventsByDay[ev.date]) eventsByDay[ev.date] = [];
      eventsByDay[ev.date].push(ev);
    }

    const cells = buildMonthMatrix(cursor);
    const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
      .map((w) => `<div class="tr-cal-wd">${w}</div>`)
      .join("");

    const cellsHtml = cells
      .map((cell) => {
        const dayEvs = eventsByDay[cell.iso] || [];
        const dayBlocks = model.blocks[cell.iso] || [];
        const blkHours = Number(dayBlocks.reduce((s, b) => s + (Number(b.hours) || 0), 0).toFixed(1));
        const hasSelectedExam = selectedExam && dayEvs.some((ev) => ev.id === selectedExam.id);
        const isToday = cell.iso === todayIso;

        const chips = dayEvs
          .slice(0, 2)
          .map((ev) => {
            const isSel = selectedExam && ev.id === selectedExam.id;
            const label = cleanEventTitle(ev.title);
            return `
              <button
                type="button"
                class="tr-cal-chip ${isSel ? "selected" : ""} ${ev.isPast ? "past" : "future"}"
                data-tr-select-exam="${escapeHtml(ev.id)}"
                title="${escapeHtml(ev.subject + " — " + label)}"
              >${escapeHtml(label)}</button>
            `;
          })
          .join("");
        const more = dayEvs.length > 2 ? `<span class="tr-cal-more tr-mono">+${dayEvs.length - 2}</span>` : "";

        return `
          <div
            class="tr-cal-cell ${cell.inMonth ? "" : "out"} ${hasSelectedExam ? "selected-day" : ""} ${isToday ? "today" : ""}"
            data-tr-dropzone="${escapeHtml(cell.iso)}"
          >
            <div class="tr-cal-cell-top">
              <span class="tr-cal-num tr-mono ${hasSelectedExam ? "selected" : ""}">${cell.dayNum}</span>
              ${blkHours > 0 ? `<span class="tr-cal-hrs tr-mono">${blkHours}h</span>` : ""}
            </div>
            <div class="tr-cal-chips">${chips}${more}</div>
          </div>
        `;
      })
      .join("");

    return `
      <section class="tr-center-card" aria-label="Exam calendar">
        <div class="tr-cal-top">
          <h2 class="tr-cal-month">${escapeHtml(formatMonthTitle(cursor))}</h2>
          <div class="tr-cal-nav">
            <button type="button" class="tr-cal-nav-btn" data-tr-month-nav="-1" aria-label="Previous month">&lsaquo;</button>
            <span class="tr-mono tr-cal-nav-label">${escapeHtml(formatMonthShort(cursor))}</span>
            <button type="button" class="tr-cal-nav-btn" data-tr-month-nav="1" aria-label="Next month">&rsaquo;</button>
            <button type="button" class="tr-today-btn" data-tr-month-today="true">Today</button>
          </div>
        </div>

        <div class="tr-cal-controls">
          <div class="tr-seg-group" role="tablist" aria-label="Schedule view">
            <button type="button" class="tr-seg ${triageState.scheduleView === "month" ? "active" : ""}" data-tr-sched-view="month">Month Calendar</button>
            <button type="button" class="tr-seg ${triageState.scheduleView === "week" ? "active" : ""}" data-tr-sched-view="week">Triage Week Grid</button>
          </div>
          <button type="button" class="tr-filter-chip ${triageState.calendarExamsOnly ? "active" : ""}" data-tr-cal-filter="toggle">
            ${triageState.calendarExamsOnly ? "Exams" : "All classwork"}
          </button>
        </div>

        ${
          triageState.scheduleView === "month"
            ? `<div class="tr-cal-weekdays">${weekdays}</div><div class="tr-cal-grid">${cellsHtml}</div>`
            : `<div class="tr-days-grid">${daysHtml}</div>`
        }
      </section>
    `;
  }

  function renderPlannerColumn(selectedExam, backlog, model) {
    if (!triageState.plannerOpen || !selectedExam) {
      return `
        <aside class="tr-planner-card tr-planner-empty" aria-label="Exam Study Planner">
          <h2>Exam Study Planner</h2>
          <p class="tr-muted">Click any exam on the monthly calendar to generate a focused day-by-day study plan using your weakest ranked topics.</p>
        </aside>
      `;
    }

    const plan = generateStudyPlan(selectedExam, backlog);
    const appliedInfo = model.appliedPlans && model.appliedPlans[selectedExam.id];
    const isApplied = !!appliedInfo;
    const allocPct = plan.targetHours > 0 ? Math.min(100, Math.round((plan.plannedHours / plan.targetHours) * 100)) : 100;

    return `
      <aside class="tr-planner-card" aria-label="Exam Study Planner">
        <div class="tr-planner-head">
          <div>
            <h2>Exam Study Planner</h2>
            <p class="tr-planner-sub">${escapeHtml(selectedExam.subject)} — ${escapeHtml(formatLongDate(selectedExam.date))}</p>
          </div>
          <button type="button" class="tr-icon-close" data-tr-close-planner="true" aria-label="Close planner">&times;</button>
        </div>

        <div class="tr-planner-pill">${escapeHtml(plan.weightLabel)} · Target: ${plan.targetHours}h Prep</div>

        <div class="tr-planner-stats">
          <div class="tr-pstat">
            <strong class="tr-mono">${plan.targetHours}h</strong>
            <span>Total Hours Plan</span>
          </div>
          <div class="tr-pstat">
            <strong class="tr-mono">${plan.prepDays}</strong>
            <span>Days</span>
          </div>
          <div class="tr-pstat">
            <strong class="tr-mono">${plan.avgPerDay}h</strong>
            <span>/ Day Avg</span>
          </div>
          <div class="tr-pstat">
            <span class="tr-status-label">Status:</span>
            <strong class="tr-status-val ${isApplied ? "applied" : ""}">${isApplied ? "Scheduled" : "Draft"}</strong>
          </div>
        </div>

        <div class="tr-planner-tune">
          <label>
            <span>Hours</span>
            <input type="number" min="1" max="40" step="1" data-tr-plan-hours="${escapeHtml(selectedExam.id)}" value="${plan.targetHours}" />
          </label>
          <label>
            <span>Days</span>
            <input type="number" min="1" max="14" step="1" data-tr-plan-days="${escapeHtml(selectedExam.id)}" value="${plan.prepDays}" />
          </label>
          ${selectedExam.htmlLink ? `<a class="tr-planner-ext" href="${escapeHtml(selectedExam.htmlLink)}" target="_blank" rel="noopener">Calendar ↗</a>` : ""}
        </div>

        <div class="tr-planner-alloc">
          <div class="tr-alloc-label">Study Schedule Allocation: <span class="tr-mono">${plan.plannedHours} / ${plan.targetHours}</span> hrs planned</div>
          <div class="tr-bar-track"><div class="tr-bar-fill weak" style="width: ${allocPct}%"></div></div>
        </div>

        <div class="tr-planner-actions">
          <button type="button" class="tr-btn-solid tr-flex-1" data-tr-apply-plan="${escapeHtml(selectedExam.id)}">
            ${isApplied ? "✓ Applied to Calendar" : "✓ Apply to Calendar"}
          </button>
        </div>
      </aside>
    `;
  }

  function renderTriage(container, data, persisted) {
    if (!container) return;
    const model = getActiveModel();
    const { subjects, topics } = getCurrentData(data, persisted);
    const topicById = Object.fromEntries(topics.map((t) => [t.id, t]));
    const allocations = getAllocations(model.blocks);
    const backlog = buildRankedBacklog(topics, model.examDates, new Date());
    const warning = checkAllocationWarning(allocations, backlog);

    const calInfo = getActiveCalendarEvents();
    const selectedExam = ensureSelectedExam(calInfo.events);

    const filter = model.subjectFilter || "all";
    const visibleWeak = backlog.weak.filter((t) => filter === "all" || t.subject === filter);
    const visibleMastered = backlog.mastered.filter((t) => filter === "all" || t.subject === filter);
    const days = getDayColumns(model.examDates, model.blocks);
    const firstDayIso = days[0]?.iso || toISODate(new Date());

    // Coverage stats
    let weakHours = 0;
    let masteredHours = 0;
    for (const [topicId, h] of Object.entries(allocations)) {
      const t = topicById[topicId];
      if (!t || h <= 0) continue;
      if (t.mastery >= 0.8) masteredHours += h;
      else weakHours += h;
    }
    weakHours = Number(weakHours.toFixed(1));
    masteredHours = Number(masteredHours.toFixed(1));
    const totalHours = Number((weakHours + masteredHours).toFixed(1));
    const activeWeak = backlog.weak.filter((t) => !t.skipped);
    const coveredWeakCount = activeWeak.filter((t) => (allocations[t.id] || 0) > 0).length;
    const masteredPct = totalHours > 0 ? Math.round((masteredHours / totalHours) * 100) : 0;

    const filterPillsHtml = [
      { id: "all", label: "All" },
      ...subjects.map((s) => ({ id: s.name, label: shortSubjectLabel(s.name) })),
    ]
      .map(
        (p) =>
          `<button type="button" class="tr-pill ${filter === p.id ? "active" : ""}" data-tr-filter="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`
      )
      .join("");

    const dayPickerOptions = backlog.all
      .filter((t) => !t.skipped)
      .map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${Math.round(t.mastery * 100)}%)</option>`)
      .join("");

    const daysHtml = days
      .map((d) => {
        const dayBlocks = model.blocks[d.iso] || [];
        const usedHours = Number(dayBlocks.reduce((acc, b) => acc + (Number(b.hours) || 0), 0).toFixed(1));
        const capHours = getDailyCapForDay(d.iso, model, subjects);
        const overCap = usedHours > capHours;

        const blocksHtml = dayBlocks
          .map((blk) => {
            const t = topicById[blk.topicId];
            if (!t) return "";
            const isM = t.mastery >= 0.8;
            return `
              <div class="tr-block ${isM ? "is-mastered" : ""}" draggable="true" data-tr-drag-block="${escapeHtml(blk.id)}" data-tr-from-day="${escapeHtml(d.iso)}">
                <div class="tr-block-head">
                  <span class="tr-block-name">${escapeHtml(t.name)}</span>
                  <button type="button" class="tr-block-del" data-tr-remove="${escapeHtml(blk.id)}" data-tr-day="${escapeHtml(d.iso)}" aria-label="Remove">&times;</button>
                </div>
                <div class="tr-block-meta">
                  <span class="tr-muted">${escapeHtml(shortSubjectLabel(t.subject))}</span>
                  <div class="tr-stepper">
                    <button type="button" data-tr-step="${escapeHtml(blk.id)}" data-tr-day="${escapeHtml(d.iso)}" data-tr-delta="-0.5">−</button>
                    <span class="tr-mono">${blk.hours}h</span>
                    <button type="button" data-tr-step="${escapeHtml(blk.id)}" data-tr-day="${escapeHtml(d.iso)}" data-tr-delta="0.5">+</button>
                  </div>
                </div>
              </div>
            `;
          })
          .join("");

        return `
          <div class="tr-day-col" data-tr-dropzone="${escapeHtml(d.iso)}">
            <div class="tr-day-head">
              <strong>${escapeHtml(d.label)}</strong>
              <span class="tr-mono ${overCap ? "tr-danger-text" : "tr-muted"}">${usedHours}h / ${capHours}h</span>
            </div>
            <div class="tr-day-blocks">${blocksHtml || `<p class="tr-day-empty">Drop topic</p>`}</div>
            <select class="tr-day-select" data-tr-add-select="${escapeHtml(d.iso)}" aria-label="Add block to ${escapeHtml(d.label)}">
              <option value="">+ Add block…</option>
              ${dayPickerOptions}
            </select>
          </div>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="tr-page">
        <header class="tr-header">
          <div class="tr-header-left">
            <h1>Allocate time where marks are still on the table.</h1>
            <p class="tr-lead">Ranked by gain-per-hour · Weak basins stay at the top · Mastered topics stay collapsed below</p>
          </div>
          <div class="tr-header-right">
            <div class="tr-account-chip tr-mono">${escapeHtml(calInfo.account)}</div>
            <div class="tr-header-btns">
              <button type="button" class="tr-btn-solid" data-tr-gcal-open="true">Sync from Calendar</button>
            </div>
          </div>
        </header>

        ${renderGcalPanel()}

        <div class="tr-metrics-line tr-mono">
          <span>Total Scheduled: <strong>${totalHours}h</strong></span>
          <span class="tr-sep">|</span>
          <span>Weak Basin Hours: <strong>${weakHours}h</strong></span>
          <span class="tr-sep">|</span>
          <span>Mastered: <strong>${masteredPct}%</strong></span>
          <span class="tr-sep">|</span>
          <span>Covered: <strong>${coveredWeakCount} / ${activeWeak.length}</strong></span>
        </div>

        ${
          warning
            ? `<div class="tr-warning-line" role="alert">
                 <span class="tr-warning-dot" aria-hidden="true"></span>
                 <span>${escapeHtml(warning)}</span>
               </div>`
            : ""
        }

        <div class="tr-3col ${triageState.backlogCollapsed ? "backlog-collapsed" : ""}">
          <aside class="tr-left-card ${triageState.backlogCollapsed ? "is-collapsed" : ""}" aria-label="Ranked Weak Topics">
            ${
              triageState.backlogCollapsed
                ? `<button type="button" class="tr-collapse-rail" data-tr-toggle-backlog="true" aria-label="Expand Ranked Weak Topics" title="Show Ranked Weak Topics">
                     <span class="tr-rail-arrow">&rsaquo;</span>
                     <span class="tr-rail-text">Ranked Weak Topics</span>
                   </button>`
                : `<div class="tr-left-head">
                     <h2>Ranked Weak Topics</h2>
                     <button type="button" class="tr-icon-close" data-tr-toggle-backlog="true" aria-label="Collapse Ranked Weak Topics" title="Collapse">&lsaquo;</button>
                   </div>
                   <div class="tr-pill-row">${filterPillsHtml}</div>
                   <div class="tr-backlog-list">
                     ${
                       visibleWeak.length
                         ? visibleWeak.map((t) => renderTopicCard(t, allocations[t.id] || 0, firstDayIso)).join("")
                         : `<p class="tr-muted">All topics in this filter are mastered (≥80%).</p>`
                     }
                   </div>
                   ${
                     visibleMastered.length
                       ? `<details class="tr-mastered-drawer" ${triageState.masteredOpen ? "open" : ""}>
                            <summary><span>Mastered topics (≥80%)</span><span class="tr-mono">${visibleMastered.length}</span></summary>
                            <div class="tr-backlog-list">${visibleMastered.map((t) => renderTopicCard(t, allocations[t.id] || 0, firstDayIso)).join("")}</div>
                          </details>`
                       : ""
                   }`
            }
          </aside>

          ${renderCalendarColumn(model, calInfo, selectedExam, daysHtml)}

          ${renderPlannerColumn(selectedExam, backlog, model)}
        </div>
      </div>
    `;

    bindTriageEvents(container, data, persisted, backlog, calInfo.events);
  }

  function bindTriageEvents(container, data, persisted, backlog, events) {
    const rerender = () => renderTriage(container, data, persisted);

    const drawer = container.querySelector(".tr-mastered-drawer");
    if (drawer) {
      drawer.addEventListener("toggle", () => {
        triageState.masteredOpen = drawer.open;
      });
    }

    container.onclick = (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;

      if (btn.dataset.trSelectExam) {
        triageState.selectedExamId = btn.dataset.trSelectExam;
        triageState.plannerOpen = true;
        rerender();
        return;
      }
      if (btn.dataset.trToggleBacklog) {
        triageState.backlogCollapsed = !triageState.backlogCollapsed;
        rerender();
        return;
      }
      if (btn.dataset.trClosePlanner) {
        triageState.plannerOpen = false;
        rerender();
        return;
      }
      if (btn.dataset.trApplyPlan) {
        const exam = events.find((ev) => ev.id === btn.dataset.trApplyPlan);
        if (exam) {
          const plan = generateStudyPlan(exam, backlog);
          applyStudyPlanToCalendar(plan);
          rerender();
        }
        return;
      }
      if (btn.dataset.trSchedView) {
        triageState.scheduleView = btn.dataset.trSchedView;
        rerender();
        return;
      }
      if (btn.dataset.trMonthNav) {
        const delta = Number(btn.dataset.trMonthNav);
        const cur = triageState.monthCursor || startOfLocalDay(new Date());
        triageState.monthCursor = new Date(cur.getFullYear(), cur.getMonth() + delta, 1);
        rerender();
        return;
      }
      if (btn.dataset.trMonthToday) {
        const now = startOfLocalDay(new Date());
        triageState.monthCursor = new Date(now.getFullYear(), now.getMonth(), 1);
        rerender();
        return;
      }
      if (btn.dataset.trCalFilter) {
        triageState.calendarExamsOnly = !triageState.calendarExamsOnly;
        rerender();
        return;
      }
      if (btn.dataset.trGcalOpen) {
        triageState.gcal.panelOpen = !triageState.gcal.panelOpen;
        rerender();
        return;
      }
      if (btn.dataset.trGcalClose) {
        triageState.gcal.panelOpen = false;
        rerender();
        return;
      }
      if (btn.dataset.trGcalOauth) {
        const cid = container.querySelector("#trGcalClientId")?.value.trim() || "";
        launchOAuthSync(cid, getRealSubjectsAndTopics(data, persisted).subjects, container, data, persisted);
        return;
      }
      if (btn.dataset.trGcalTokenSync) {
        const tok = container.querySelector("#trGcalToken")?.value.trim() || "";
        if (!tok) {
          triageState.gcal.error = "Paste a valid Google Calendar read-only access token first.";
          rerender();
          return;
        }
        fetchCalendarsAndEvents(tok, null, getRealSubjectsAndTopics(data, persisted).subjects, container, data, persisted);
        return;
      }
      if (btn.dataset.trGcalRefresh && triageState.gcal.token) {
        fetchCalendarsAndEvents(
          triageState.gcal.token,
          triageState.gcal.selectedCalendarId,
          getRealSubjectsAndTopics(data, persisted).subjects,
          container,
          data,
          persisted
        );
        return;
      }
      if (btn.dataset.trFilter) {
        getActiveModel().subjectFilter = btn.dataset.trFilter;
        persistIfReal();
        rerender();
        return;
      }
      if (btn.dataset.trQuickAdd) {
        addBlock(btn.dataset.trDay, btn.dataset.trQuickAdd, 0.5);
        rerender();
        return;
      }
      if (btn.dataset.trPin) {
        const m = getActiveModel();
        m.pinned[btn.dataset.trPin] = !m.pinned[btn.dataset.trPin];
        persistIfReal();
        rerender();
        return;
      }
      if (btn.dataset.trSkip) {
        const m = getActiveModel();
        m.skipped[btn.dataset.trSkip] = !m.skipped[btn.dataset.trSkip];
        persistIfReal();
        rerender();
        return;
      }
      if (btn.dataset.trStep) {
        adjustBlockHours(btn.dataset.trDay, btn.dataset.trStep, Number(btn.dataset.trDelta));
        rerender();
        return;
      }
      if (btn.dataset.trRemove) {
        removeBlock(btn.dataset.trDay, btn.dataset.trRemove);
        rerender();
        return;
      }
    };

    container.onchange = (e) => {
      const el = e.target;
      if (el.dataset.trExamDate) {
        const m = getActiveModel();
        if (el.value) m.examDates[el.dataset.trExamDate] = el.value;
        else delete m.examDates[el.dataset.trExamDate];
        persistIfReal();
        rerender();
        return;
      }
      if (el.dataset.trPlanHours) {
        const id = el.dataset.trPlanHours;
        const val = Math.max(1, Math.min(40, parseInt(el.value, 10) || 12));
        triageState.plannerConfig[id] = { ...(triageState.plannerConfig[id] || { prepDays: 5 }), targetHours: val };
        rerender();
        return;
      }
      if (el.dataset.trPlanDays) {
        const id = el.dataset.trPlanDays;
        const val = Math.max(1, Math.min(14, parseInt(el.value, 10) || 5));
        triageState.plannerConfig[id] = { ...(triageState.plannerConfig[id] || { targetHours: 12 }), prepDays: val };
        rerender();
        return;
      }
      if (el.dataset.trAddSelect && el.value) {
        addBlock(el.dataset.trAddSelect, el.value, 0.5);
        rerender();
        return;
      }
      if (el.id === "trGcalSelect" && triageState.gcal.token) {
        fetchCalendarsAndEvents(
          triageState.gcal.token,
          el.value,
          getRealSubjectsAndTopics(data, persisted).subjects,
          container,
          data,
          persisted
        );
      }
    };

    container.ondragstart = (e) => {
      const topicCard = e.target.closest("[data-tr-drag-topic]");
      const blockEl = e.target.closest("[data-tr-drag-block]");
      if (topicCard) {
        triageState.dragPayload = { type: "topic", topicId: topicCard.dataset.trDragTopic };
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("text/plain", topicCard.dataset.trDragTopic);
      } else if (blockEl) {
        triageState.dragPayload = {
          type: "block",
          blockId: blockEl.dataset.trDragBlock,
          fromDay: blockEl.dataset.trFromDay,
        };
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", blockEl.dataset.trDragBlock);
      }
    };

    container.ondragover = (e) => {
      const zone = e.target.closest("[data-tr-dropzone]");
      if (!zone) return;
      e.preventDefault();
      zone.classList.add("is-dragover");
    };

    container.ondragleave = (e) => {
      const zone = e.target.closest("[data-tr-dropzone]");
      if (!zone) return;
      if (!zone.contains(e.relatedTarget)) zone.classList.remove("is-dragover");
    };

    container.ondrop = (e) => {
      const zone = e.target.closest("[data-tr-dropzone]");
      if (!zone) return;
      e.preventDefault();
      zone.classList.remove("is-dragover");
      const toDay = zone.dataset.trDropzone;
      const payload = triageState.dragPayload;
      triageState.dragPayload = null;
      if (!payload) return;
      if (payload.type === "topic") addBlock(toDay, payload.topicId, 0.5);
      else if (payload.type === "block") moveBlock(payload.fromDay, payload.blockId, toDay);
      rerender();
    };

    container.ondragend = () => {
      triageState.dragPayload = null;
      container.querySelectorAll(".is-dragover").forEach((el) => el.classList.remove("is-dragover"));
    };
  }

  window.IBTriage = {
    render(container, data, persisted, callbacks) {
      if (callbacks) triageState.callbacks = callbacks;
      renderTriage(container, data, persisted);
    },
    computeUrgency,
    buildRankedBacklog,
    checkAllocationWarning,
  };
})();
