// Words practice: the parts without a screen (sets, one round through a set, marks/filters, checking a typed word). Classic script + node tests.
(function (root) {
  "use strict";
  const SET = 25;
  const TAIL = 9;   // a last set smaller than this joins the one before it

  const REASONS = [
    { id: "stress", label: "Stress" },
    { id: "vowel", label: "Vowel" },
    { id: "consonant", label: "Consonant" },
    { id: "ending", label: "Ending" },
    { id: "whole", label: "Whole word" },
    { id: "meaning", label: "Meaning" },
  ];
  const REASON_ORDER = REASONS.map((r) => r.id);
  const REASON_LABEL = Object.fromEntries(REASONS.map((r) => [r.id, r.label]));

  function normReasons(list) {
    if (!Array.isArray(list)) return [];
    const set = new Set(list);
    return REASON_ORDER.filter((id) => set.has(id));
  }

  function cleanMarks(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v === 1) out[k] = 1;
      else if (Array.isArray(v)) out[k] = normReasons(v);
    }
    return out;
  }

  function markStatus(mark) {
    if (mark === 1) return "done";
    if (Array.isArray(mark)) return "notyet";
    return "unchecked";
  }

  function matchesFilter(mark, status, reason = "all") {
    const st = markStatus(mark);
    if (status === "all") return true;
    if (status === "unchecked") return st === "unchecked";
    if (status === "notyet") {
      if (st !== "notyet") return false;
      if (!reason || reason === "all") return true;
      if (reason === "untagged") return mark.length === 0;
      return mark.includes(reason);
    }
    return true;
  }

  function filterIds(ids, keyOf, marks, status, reason = "all") {
    if (status === "all") return ids.slice();
    return ids.filter((id) => matchesFilter(marks[keyOf(id)], status, reason));
  }

  function countMarks(ids, keyOf, marks) {
    const byReason = { untagged: 0 };
    for (const r of REASON_ORDER) byReason[r] = 0;
    let done = 0;
    let notyet = 0;
    let unchecked = 0;
    for (const id of ids) {
      const m = marks[keyOf(id)];
      if (m === 1) done += 1;
      else if (Array.isArray(m)) {
        notyet += 1;
        if (!m.length) byReason.untagged += 1;
        else for (const r of m) if (r in byReason) byReason[r] += 1;
      } else unchecked += 1;
    }
    return { total: ids.length, done, notyet, unchecked, byReason };
  }

  // Round 1 sets Done or Not yet. Round 2+ never clears Not yet on "Got it"; if "Not yet" has new reasons, updates them.
  function applyMark(marks, key, got, reasons, round) {
    const prevRaw = marks[key];
    const prev = Array.isArray(prevRaw) ? prevRaw.slice() : prevRaw;
    const clean = normReasons(reasons);
    if (round > 1) {
      if (got) return { marks, changed: false, prev };
      if (Array.isArray(prevRaw) && !clean.length) return { marks, changed: false, prev };
      const nextVal = clean;
      if (Array.isArray(prevRaw) && prevRaw.length === nextVal.length && prevRaw.every((x, i) => x === nextVal[i])) {
        return { marks, changed: false, prev };
      }
      return { marks: { ...marks, [key]: nextVal }, changed: true, prev };
    }
    const nextVal = got ? 1 : clean;
    const same = (prevRaw === 1 && nextVal === 1) ||
      (Array.isArray(prevRaw) && Array.isArray(nextVal) && prevRaw.length === nextVal.length && prevRaw.every((x, i) => x === nextVal[i]));
    if (same) return { marks, changed: false, prev };
    return { marks: { ...marks, [key]: nextVal }, changed: true, prev };
  }

  function restoreMark(marks, key, prev) {
    const next = { ...marks };
    if (prev === undefined) delete next[key];
    else next[key] = Array.isArray(prev) ? prev.slice() : prev;
    return next;
  }

  // ids of one unit, in book order → sets of 25
  function setsOf(ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += SET) out.push(ids.slice(i, i + SET));
    if (out.length > 1 && out[out.length - 1].length < TAIL) out[out.length - 2].push(...out.pop());
    return out;
  }

  /* One trip through a set. "Not yet" cards come back after the last card, until every card is "Got it".
     q: the cards of this round · i: where we are · again: cards for the next round · first: the first answer of each card (1/0) */
  const start = (ids) => ({ ids: ids.slice(), q: ids.slice(), i: 0, again: [], round: 1, first: {}, past: [], done: !ids.length });

  const now = (s) => (s.done ? null : s.q[s.i]);

  function answer(s, got, meta) {
    if (s.done) return s;
    const id = s.q[s.i];
    const snap = { q: s.q, i: s.i, again: s.again, round: s.round, first: s.first };
    if (meta !== undefined) snap.meta = meta;
    const past = s.past.concat(snap).slice(-60);
    const again = got ? s.again : s.again.concat(id);
    const first = id in s.first ? s.first : { ...s.first, [id]: got ? 1 : 0 };
    const next = { ...s, past, again, first, i: s.i + 1 };
    if (next.i < s.q.length) return next;
    if (!again.length) return { ...next, done: true };
    return { ...next, q: again, i: 0, again: [], round: s.round + 1 };
  }

  const lastMeta = (s) => (s.past.length ? (s.past[s.past.length - 1].meta ?? null) : null);

  // Back to the card before this one, as it was before it was answered
  function undo(s) {
    if (!s.past.length) return s;
    const { q, i, again, round, first } = s.past[s.past.length - 1];
    return { ...s, q, i, again, round, first, past: s.past.slice(0, -1), done: false };
  }

  // Hands-free: step through the set without answers
  function step(s, by) {
    const i = s.i + by;
    if (i < 0) return { ...s, i: 0 };
    if (i >= s.q.length) return { ...s, i: s.q.length - 1, end: true };
    return { ...s, i, end: false };
  }

  const missed = (s) => s.ids.filter((id) => s.first[id] === 0);

  function shuffle(ids, random = Math.random) {
    const a = ids.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  const norm = (t) => String(t ?? "").toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  // The headword, the way it is written in the sentence (kittens), and without 's (weather's → weather) all count
  function accepts(typed, word, form) {
    const t = norm(typed);
    if (!t) return false;
    return [word, form].filter(Boolean).some((x) => { const n = norm(x); return t === n || t === n.replace(/'s$/, "") || t.replace(/[ -]/g, "") === n.replace(/[ -]/g, ""); });
  }

  // Where a whole word stands in a sentence (-1: nowhere): "car" is not found in "card"
  function wordAt(sentence, word) {
    const low = sentence.toLowerCase();
    const w = word.toLowerCase();
    for (let at = low.indexOf(w); at >= 0; at = low.indexOf(w, at + 1)) {
      if (!/[a-z'’-]/.test(low[at - 1] || " ") && !/^([a-z-]|['’][a-z])/.test(low.slice(at + w.length))) return at;
    }
    return -1;
  }

  // The voices of this device, best first: Natural (Edge on a computer), then US, then UK
  function rankVoices(list) {
    const lang = (v) => String(v.lang || "").replace("_", "-").toLowerCase();
    const score = (v) => (/natural/i.test(v.name) ? 0 : 10) + (lang(v) === "en-us" ? 0 : lang(v) === "en-gb" ? 1 : 2);
    return [...(list || [])].filter((v) => /^en\b/.test(lang(v))).sort((a, b) => score(a) - score(b) || String(a.name).localeCompare(String(b.name)));
  }

  root.WordsCore = {
    SET, REASONS, REASON_ORDER, REASON_LABEL,
    normReasons, cleanMarks, markStatus, matchesFilter, filterIds, countMarks, applyMark, restoreMark,
    setsOf, start, now, answer, lastMeta, undo, step, missed, shuffle, norm, accepts, wordAt, rankVoices,
  };
})(globalThis);
