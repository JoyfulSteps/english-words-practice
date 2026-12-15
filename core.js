// Words practice: the parts without a screen (sets, one round through a set, checking a typed word). Classic script + node tests.
(function (root) {
  "use strict";
  const SET = 25;
  const TAIL = 9;   // a last set smaller than this joins the one before it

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

  function answer(s, got) {
    if (s.done) return s;
    const id = s.q[s.i];
    const past = s.past.concat({ q: s.q, i: s.i, again: s.again, round: s.round, first: s.first }).slice(-60);
    const again = got ? s.again : s.again.concat(id);
    const first = id in s.first ? s.first : { ...s.first, [id]: got ? 1 : 0 };
    const next = { ...s, past, again, first, i: s.i + 1 };
    if (next.i < s.q.length) return next;
    if (!again.length) return { ...next, done: true };
    return { ...next, q: again, i: 0, again: [], round: s.round + 1 };
  }

  // Back to the card before this one, as it was before it was answered
  function undo(s) {
    if (!s.past.length) return s;
    const last = s.past[s.past.length - 1];
    return { ...s, ...last, past: s.past.slice(0, -1), done: false };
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

  root.WordsCore = { SET, setsOf, start, now, answer, undo, step, missed, shuffle, norm, accepts, wordAt, rankVoices };
})(globalThis);
