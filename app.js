// Words practice on the phone: hear a sentence, catch the word, flip. No server, no account, no statistics:
// the page only remembers which card you are on (localStorage "words.*").
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const C = window.WordsCore;
  const { u: UNITS, c: CARDS } = window.WORDS;
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const read = (k) => { try { const v = localStorage.getItem(k); return v === null ? undefined : JSON.parse(v); } catch { return undefined; } };
  const store = {
    get: (k, d) => { const v = read("words." + k); return v === undefined || v === null ? d : v; },
    set: (k, v) => { try { localStorage.setItem("words." + k, JSON.stringify(v)); } catch { /* private mode: lasts until the page closes */ } },
  };
  const card = (id) => { const [w, ipa, pos, def, ex, long, form, vi, s] = CARDS[id]; return { w, ipa, pos, def, ex, long, form: form || w, vi, s }; };

  // ---------- what the person chose ----------
  const MODES = {
    listen: ["Listen, then flip", "Hear the sentence, tap to see the word"],
    auto: ["Hands-free", "It plays by itself: sentence, word, sentence"],
    type: ["Listen and type", "Hear the sentence, type the word you caught"],
    read: ["See the word", "Say it, recall the meaning, then flip"],
    meaning: ["Meaning to word", "See the meaning, think of the word"],
  };
  let mode = MODES[store.get("mode", "listen")] ? store.get("mode", "listen") : "listen";
  let only = store.get("only", "new") === "all" ? "all" : "new";
  let viAll = store.get("vi", false);
  let size = store.get("size", 17);
  let gap = store.get("gap", 3);
  let atEnd = store.get("atEnd", "next");
  // The dictionary lives on the same site, so the voice and speed picked there are the starting point here.
  let rate = store.get("rate", read("dict.rate") || 1);
  let voiceName = store.get("voice", read("dict.voice") || null);

  const byUnit = { all: UNITS.map(() => []), new: UNITS.map(() => []) };
  CARDS.forEach((c, id) => { byUnit.all[c[10]].push(id); if (c[9]) byUnit.new[c[10]].push(id); });
  const setsIn = (unit, which = only) => C.setsOf(byUnit[which][unit]);
  const total = (which) => byUnit[which].reduce((n, l) => n + l.length, 0);

  let toastTimer = 0;
  function toast(msg) {
    $("toast").textContent = msg;
    $("toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 2600);
  }

  // ---------- sound: words are Jon's files (shared with the dictionary), sentences are read by the device ----------
  const ON_WEB = /github\.io$/.test(location.hostname);
  const DICT = ON_WEB ? "/english-words-dictionary/" : "/typing-app/exports/dictionary/site/";
  const AUDIO_CACHE = "dict-audio-v1";   // the dictionary's own cache: what "Save all" put there plays here too
  const audioUrl = (s) => new URL(DICT + "audio/" + s + ".mp3", location.href).href;
  const synth = window.speechSynthesis;
  const voices = () => C.rankVoices(synth ? synth.getVoices() : []);

  const blobs = new Map();
  async function wordFile(id) {
    if (blobs.has(id)) return blobs.get(id);
    const url = audioUrl(CARDS[id][8]);
    let res = null;
    try {
      const c = window.caches ? await caches.open(AUDIO_CACHE) : null;
      res = c && await c.match(url);
      if (!res) {
        const r = await fetch(url);
        if (!r.ok) return null;
        res = r.clone();
        if (c) c.put(url, r).catch(() => {});
      }
      const src = URL.createObjectURL(await res.blob());
      if (blobs.has(id)) { URL.revokeObjectURL(src); return blobs.get(id); }
      blobs.set(id, src);
      if (blobs.size > 8) { const old = blobs.keys().next().value; URL.revokeObjectURL(blobs.get(old)); blobs.delete(old); }
      return src;
    } catch { return null; }
  }

  // One sound at a time. word() and sentence() resolve with "ended", "stopped", "blocked" or "failed".
  const Sound = (() => {
    const player = new Audio();
    let turn = 0;
    let finish = null;
    function stop() {
      turn += 1;
      const f = finish;
      finish = null;
      player.onended = player.onerror = null;
      player.pause();
      if (synth) synth.cancel();
      if (f) f("stopped");
    }
    function run(start) {
      stop();
      const my = turn;
      return new Promise((resolve) => {
        let timer = 0;
        let over = false;
        const end = (result) => {
          if (over) return;
          over = true;
          clearTimeout(timer);
          if (finish === end) finish = null;
          resolve(result);
        };
        finish = end;
        start({ end, alive: () => my === turn && !over, limit: (ms) => { clearTimeout(timer); timer = setTimeout(() => end("ended"), ms); } });
      });
    }
    function speak(text, job, voice, second) {
      if (!synth) { job.end("failed"); return; }
      const u = new SpeechSynthesisUtterance(text);
      const list = voices();
      const v = voice || list.find((x) => x.name === voiceName) || list[0] || null;
      u.lang = v ? v.lang : "en-US";
      if (v) u.voice = v;
      u.rate = rate;
      job.u = u;   // keep a reference, or the browser may drop it before onend
      u.onend = () => job.end("ended");
      u.onerror = (ev) => {
        if (!job.alive() || ev.error === "interrupted" || ev.error === "canceled") return;
        if (ev.error === "not-allowed") { job.end("blocked"); return; }
        const local = second ? null : list.find((x) => x.localService && x !== v);   // an online voice without a network
        if (local) speak(text, job, local, true); else job.end("failed");
      };
      job.limit(6000 + (text.length * 140) / rate);   // some voices never say that they finished
      synth.speak(u);
    }
    return {
      stop,
      sentence: (text) => run((job) => speak(text, job)),
      word: (id) => run(async (job) => {
        const device = () => { if (job.alive()) speak(CARDS[id][0], job); };
        const src = await wordFile(id);
        if (!job.alive()) return;
        if (!src) { device(); return; }
        let fell = false;
        const fall = () => { if (!fell) { fell = true; device(); } };
        player.onended = () => job.end("ended");
        player.onerror = fall;
        job.limit(9000);
        player.src = src;
        player.play().catch((err) => { if (!job.alive()) return; if (err.name === "NotAllowedError") job.end("blocked"); else fall(); });
      }),
    };
  })();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // Browsers stay silent until the first touch. Opening a card straight from a link shows "Tap to start" first.
  let touched = false;
  for (const t of ["pointerdown", "keydown"]) addEventListener(t, () => { touched = true; }, { capture: true, once: true });

  // ---------- routes: #/ · #/W12 · #/W12/3. Back on the phone goes up one page. ----------
  const route = () => {
    const m = location.hash.match(/^#\/(W\d\d)(?:\/(\d+))?$/);
    const unit = m ? UNITS.indexOf(m[1]) : -1;
    if (unit < 0) return { page: "home", hash: "#/" };
    if (m[2] === undefined) return { page: "unit", unit, hash: `#/${m[1]}` };
    return { page: "study", unit, set: +m[2] - 1, hash: location.hash };
  };
  function go(hash) {
    history.pushState({ from: route().hash }, "", hash);
    render();
  }
  function replace(hash) {
    history.replaceState({ ...(history.state || {}) }, "", hash);
    render();
  }
  function up() {
    const r = route();
    const parent = r.page === "study" ? "#/" + UNITS[r.unit] : "#/";
    const from = history.state && history.state.from;
    if (from === parent || (from === "#/" && r.page === "study")) history.back();
    else { history.replaceState({}, "", parent); render(); }
  }
  addEventListener("popstate", render);

  const app = $("app");
  function render() {
    stopAuto();
    Sound.stop();
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    const r = route();
    if (r.page === "study") { openSet(r.unit, r.set); return; }
    st = null;
    if (r.page === "unit") unitPage(r.unit); else homePage();
    scrollTo(0, 0);
  }

  // ---------- home ----------
  const modeBox = () => `<button type="button" class="big" data-a="modes"><span><small>How to study</small><b>${MODES[mode][0]}</b><small>${MODES[mode][1]}</small></span>${icon("down")}</button>`;
  const filterBox = () => `<div class="seg wide" role="group" aria-label="Which words">
      <button type="button" data-a="only" data-v="new" aria-pressed="${only === "new"}">New to me<br><small>${total("new").toLocaleString("en-US")} words</small></button>
      <button type="button" data-a="only" data-v="all" aria-pressed="${only === "all"}">All words<br><small>${total("all").toLocaleString("en-US")} words</small></button></div>`;
  const gear = `<button type="button" class="bare" data-a="settings" aria-label="Settings">${icon("gear")}</button>`;
  function resume() {
    const s = store.get("session", null);
    if (!s || !UNITS[s.unit] || !["new", "all"].includes(s.only)) return null;
    const ids = setsIn(s.unit, s.only)[s.set];
    if (!ids || !s.s || !sameCards(s.s.ids, ids)) return null;
    return s;
  }
  const sameCards = (a, b) => Array.isArray(a) && a.length === b.length && b.every((id) => a.includes(id));

  function homePage() {
    const s = resume();
    const here = s ? s.unit : -1;
    let cont = "";
    if (s) {
      const where = s.s.done ? "finished" : `card ${s.s.i + 1} of ${s.s.q.length}`;
      cont = `<button type="button" class="big main" data-a="continue"><span><b>${s.s.done ? "Open the last set" : "Continue"}</b><small>${UNITS[s.unit]} · set ${s.set + 1} · ${where}</small></span>${icon("next")}</button>`;
    }
    app.innerHTML = `<div class="page"><div class="top"><h1>Words</h1>${gear}</div>
      <div class="stack">${cont}${modeBox()}${filterBox()}</div>
      <div class="units">${UNITS.map((u, i) => (byUnit[only][i].length ? `<button type="button" data-a="unit" data-v="${i}"${i === here ? ' class="here"' : ""}><b>${u}</b><small>${byUnit[only][i].length}</small></button>` : "")).join("")}</div></div>`;
  }

  // ---------- one unit: its sets ----------
  function unitPage(unit) {
    const s = resume();
    const sets = setsIn(unit);
    let at = 0;
    const rows = sets.map((ids, k) => {
      const first = at + 1;
      at += ids.length;
      const here = s && s.unit === unit && s.set === k && s.only === only;
      const tag = here ? `<span class="tag">${s.s.done ? "finished" : `card ${s.s.i + 1}`}</span>` : "";
      return `<button type="button" data-a="set" data-v="${k}"><span>Set ${k + 1} <span class="soft">· ${first}–${at}</span><small>${ids.slice(0, 5).map((id) => esc(CARDS[id][0])).join(", ")}…</small></span>${tag}${icon("next")}</button>`;
    }).join("");
    app.innerHTML = `<div class="page"><div class="top"><button type="button" class="bare" data-a="up" aria-label="All units">${icon("back")}</button><h1>${UNITS[unit]}</h1>${gear}</div>
      <div class="stack">${modeBox()}${filterBox()}</div>
      <div class="sets">${rows || `<p class="soft">Every word in ${UNITS[unit]} is already on your known list. Choose “All words” to study them.</p>`}</div></div>`;
  }

  // ---------- study ----------
  let st = null;   // { unit, set, only, s, side, … } for the card on screen
  function openSet(unit, set) {
    const ids = setsIn(unit)[set];
    if (!ids) { history.replaceState({}, "", "#/" + UNITS[unit]); render(); return; }
    const old = resume();
    const same = old && old.unit === unit && old.set === set && old.only === only && !(mode === "auto" && old.s.done);
    st = { unit, set, only, s: same ? old.s : C.start(ids), side: "front" };
    if (st.s.end) st.s = { ...st.s, end: false };
    app.innerHTML = `<div class="study"><div class="top"><button type="button" class="bare" data-a="up" aria-label="Back to the sets">${icon("back")}</button>
      <div class="count" id="count"></div>
      <button type="button" class="bare" id="undo" data-a="undo" aria-label="Previous card">${icon("undo")}</button>
      <button type="button" class="rate" data-a="settings" aria-label="Speed and settings" id="rateChip"></button></div>
      <div class="bar"><i id="bar"></i></div>
      <button type="button" class="modebtn" data-a="modes" id="modeBtn"></button>
      <div id="face" class="face"></div><div id="acts" class="acts"></div></div>`;
    showChips();
    newCard();
    if (mode === "auto" && touched) playAuto();
  }
  function showChips() {
    if ($("rateChip")) $("rateChip").textContent = rate.toFixed(1) + "×";
    if ($("modeBtn")) $("modeBtn").innerHTML = MODES[mode][0] + icon("down");
  }
  function save() {
    if (st) store.set("session", { unit: st.unit, set: st.set, only: st.only, s: { ...st.s, past: st.s.past.slice(-8) } });
  }

  function newCard() {
    save();
    if (st.s.done) { doneView(); return; }
    Object.assign(st, { id: C.now(st.s), side: "front", hint: false, vi: false, typed: null, ok: null, start: !touched });
    const q = st.s.q;
    for (const k of [st.s.i + 1, 0]) if (q[k] !== undefined) { wordFile(st.id).then(() => wordFile(q[k])); break; }   // the next word is ready before it is needed
    draw();
    if (!st.start && mode !== "auto") playFront();
  }
  const hears = () => mode === "listen" || mode === "type" || mode === "auto";
  function earOn(on) { const e = $("ear"); if (e) e.classList.toggle("on", on); }

  async function playFront() {
    if (!hears()) return;
    const turn = st;
    const id = st.id;
    earOn(true);
    const r = await Sound.sentence(card(id).long);
    if (st !== turn || st.id !== id || st.side !== "front") return;
    if (r !== "stopped") earOn(false);
    if (r === "blocked") { st.start = true; draw(); }
    if (r === "failed") toast("This device couldn't read the sentence. Try another voice in Settings.");
  }
  async function playBack() {
    const id = st.id;
    const here = () => st && st.id === id && st.side === "back";
    mark("word");
    if (await Sound.word(id) !== "ended" || !here()) { mark(null); return; }
    await wait(350);
    if (!here() || markNow !== "word") return;
    mark("long");
    await Sound.sentence(card(id).long);
    if (here() && markNow === "long") mark(null);
  }
  let markNow = null;
  function mark(what) {
    markNow = what;
    document.querySelectorAll("[data-say]").forEach((b) => b.classList.toggle("playing", b.dataset.say === what));
  }
  async function say(what) {   // one of the small speakers on the back
    const c = card(st.id);
    const id = st.id;
    if (markNow === what) { Sound.stop(); mark(null); return; }
    const p = what === "word" ? Sound.word(id) : Sound.sentence(what === "long" ? c.long : c.ex);
    mark(what);
    const r = await p;
    if (r !== "stopped" && st && st.id === id && markNow === what) mark(null);
  }

  function draw() {
    const c = card(st.id);
    const s = st.s;
    $("count").innerHTML = `${UNITS[st.unit]} · set ${st.set + 1} · ${s.i + 1}/${s.q.length}${s.round > 1 ? ' <span class="again">not yet</span>' : ""}`;
    $("bar").style.width = `${Math.round(((s.i + (st.side === "back" ? 1 : 0)) / s.q.length) * 100)}%`;
    $("undo").disabled = mode === "auto" || !s.past.length;   // hands-free has its own ‹ ›
    $("undo").style.visibility = $("undo").disabled ? "hidden" : "";
    if (st.side === "front") drawFront(c); else drawBack(c);
    $("face").scrollTop = 0;
    if (mode === "auto") drawAutoButtons();
  }

  const typeBox = (label) => `<form class="answer" id="answer"><input id="typed" type="text" aria-label="${label}" placeholder="${label}" enterkeyhint="go" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false"><button class="main">Check</button></form><button type="button" class="link" data-a="flip">Show answer</button>`;
  function drawFront(c) {
    const f = $("face");
    f.className = "face front";
    const ear = `<div class="ear" id="ear">${icon(st.start ? "play" : "sound")}</div>`;
    const hint = st.hint ? `<p class="hintbox">${esc(c.def)} <span class="soft">${esc(c.pos)}</span></p>` : "";
    if (mode === "listen") f.innerHTML = `${ear}<div class="soft">${st.start ? "Tap to start" : "Tap anywhere to flip"}</div>${hint}`;
    else if (mode === "auto") f.innerHTML = `${ear}<div class="soft">${st.start ? "Tap to start" : playing ? "Listen for the word" : "Paused"}</div>`;
    else if (mode === "type") f.innerHTML = `${ear}${st.start ? '<div class="soft">Tap to start</div>' : ""}${hint}${typeBox("The word you heard")}`;
    else if (mode === "read") f.innerHTML = `<p class="word">${esc(c.w)}</p><div class="soft">${esc(c.pos)}</div><div class="soft">Say it, then tap to flip</div>`;
    else f.innerHTML = `<p class="meaning">${esc(c.def)}</p><div class="soft">${esc(c.pos)}</div>${viAll || st.vi ? `<div class="vi">${esc(c.vi)}</div>` : ""}${typeBox("Type it, or just think")}`;
    const b = (a, text, more = "") => `<button type="button" data-a="${a}"${more}>${text}</button>`;
    if (mode === "listen" || mode === "type") $("acts").innerHTML = b("again", "Again") + b("wordonly", "Only the word") + b("hint", st.hint ? "Hide meaning" : "Meaning");
    else if (mode === "read") $("acts").innerHTML = b("wordonly", "Hear it") + b("sentence", "Hear a sentence");
    else if (mode === "meaning") $("acts").innerHTML = viAll ? b("flip", "Flip") : b("vi", st.vi ? "Hide Vietnamese" : "Show Vietnamese") + b("flip", "Flip");
    $("acts").className = "acts";
    if (mode === "type" && !st.start) $("typed").focus({ preventScroll: true });
  }

  function drawBack(c) {
    const at = C.wordAt(c.long, c.form);
    const long = at < 0 ? esc(c.long) : `${esc(c.long.slice(0, at))}<b>${esc(c.long.slice(at, at + c.form.length))}</b>${esc(c.long.slice(at + c.form.length))}`;
    const sound = (what, label) => `<button type="button" class="bare" data-a="say" data-say="${what}" aria-label="${label}">${icon("sound")}</button>`;
    let said = "";
    if (st.typed !== null) said = st.ok ? '<p class="said ok">Right</p>' : `<p class="said bad">You typed: ${esc(st.typed)}</p>`;
    const vi = viAll || st.vi;
    $("face").className = "face back";
    $("face").innerHTML = `${said}<div class="head"><p class="word">${esc(c.w)}</p>${sound("word", "Hear the word")}</div>
      <div><span class="ipa">${c.ipa ? `/${esc(c.ipa)}/` : ""}</span> <span class="soft">${esc(c.pos)}</span></div>
      <p class="def">${esc(c.def)}</p>
      <div class="line">${sound("long", "Hear the long sentence")}<p class="long">${long}</p></div>
      ${c.ex ? `<div class="line">${sound("ex", "Hear the short sentence")}<p class="short">${esc(c.ex)}</p></div>` : ""}
      <div class="under">${viAll ? `<span class="vi">${esc(c.vi)}</span>` : `<button type="button" data-a="vi">${vi ? `<span class="vi">${esc(c.vi)}</span>` : "Show Vietnamese"}</button>`}
      <a href="${DICT}${ON_WEB ? "" : "index.html"}#q=${encodeURIComponent(c.w)}" target="_blank" rel="noopener">Dictionary</a></div>`;
    if (markNow) mark(markNow);
    if (mode === "auto") return;
    const pick = st.ok === null ? "" : st.ok ? "yes" : "no";
    $("acts").className = "acts";
    $("acts").innerHTML = `<button type="button" class="no${pick === "no" ? " next" : ""}" data-a="no">Not yet</button><button type="button" class="yes${pick === "yes" ? " next" : ""}" data-a="yes">Got it</button>`;
  }

  function flip() {
    if (!st || st.side === "back" || st.s.done) return;
    st.side = "back";
    if (document.activeElement && document.activeElement.id === "typed") document.activeElement.blur();
    mark(null);
    draw();
    playBack();
  }
  function grade(got) {
    if (!st || st.side !== "back" || mode === "auto") return;
    const before = st.s.round;
    st.s = C.answer(st.s, got);
    mark(null);
    Sound.stop();
    newCard();
    if (!st.s.done && st.s.round > before) toast(st.s.q.length === 1 ? "1 card to go again" : `${st.s.q.length} cards to go again`);
  }
  function check() {
    const v = $("typed").value.trim();
    if (!v) { toast("Type the word first, or tap Show answer"); return; }
    const c = card(st.id);
    st.typed = v;
    st.ok = C.accepts(v, c.w, c.form);
    flip();
  }

  // ---------- hands-free ----------
  let autoTurn = 0;
  let playing = false;
  let lock = null;
  async function keepAwake(on) {
    try {
      if (on && !lock && navigator.wakeLock) {
        lock = await navigator.wakeLock.request("screen");
        lock.addEventListener("release", () => { lock = null; });
        if (!playing) keepAwake(false);
      } else if (!on && lock) { const l = lock; lock = null; await l.release(); }
    } catch { /* not supported: the screen follows the phone's own setting */ }
  }
  function stopAuto() {
    autoTurn += 1;
    if (!playing) return;
    playing = false;
    keepAwake(false);
  }
  function drawAutoButtons() {
    $("acts").className = "acts auto";
    $("acts").innerHTML = `<button type="button" data-a="aprev" aria-label="Previous card">${icon("back")}</button>
      <button type="button" class="main" data-a="aplay">${icon(playing ? "pause" : "play")}${playing ? "Pause" : "Play"}</button>
      <button type="button" data-a="anext" aria-label="Next card">${icon("next")}</button>`;
  }
  async function playAuto() {
    stopAuto();
    if (!st || st.s.done) return;
    const my = ++autoTurn;
    playing = true;
    st.start = false;
    keepAwake(true);
    const live = () => my === autoTurn;
    while (live()) {
      const c = card(st.id);
      st.side = "front";
      draw();
      earOn(true);
      let r = await Sound.sentence(c.long);
      if (!live()) return;
      earOn(false);
      if (r === "blocked") { stopAuto(); st.start = true; draw(); return; }
      if (r === "failed") toast("This device couldn't read the sentence");
      await wait(gap * 1000);
      if (!live()) return;
      st.side = "back";
      draw();
      mark("word");
      await Sound.word(st.id);
      if (!live()) return;
      await wait(500);
      if (!live()) return;
      mark("long");
      r = await Sound.sentence(c.long);
      if (!live()) return;
      mark(null);
      await wait(r === "failed" ? 3000 : 1300);
      if (!live()) return;
      if (!autoStep(1)) return;
    }
  }
  function autoStep(by) {   // false: there is nothing after this card
    const s = C.step(st.s, by);
    if (!s.end) st.s = s;
    else if (atEnd === "repeat") st.s = C.start(st.s.ids);
    else {
      const n = nextSet();
      if (!n) { stopAuto(); st.side = "front"; draw(); toast("That was the last set"); return false; }
      history.replaceState({ ...(history.state || {}) }, "", `#/${UNITS[n.unit]}/${n.set + 1}`);
      Object.assign(st, { unit: n.unit, set: n.set, s: C.start(setsIn(n.unit)[n.set]) });
    }
    newCard();
    return true;
  }
  function autoMove(by) {
    const was = playing;
    stopAuto();
    Sound.stop();
    mark(null);
    if (!autoStep(by)) return;
    if (was) playAuto();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    save();
    if (!st || st.s.done) return;
    const was = playing;
    stopAuto();
    Sound.stop();
    mark(null);
    earOn(false);
    if (was) { st.side = "front"; draw(); }   // Play starts this card from its sentence
  });

  // ---------- end of a set ----------
  function nextSet() {
    if (setsIn(st.unit)[st.set + 1]) return { unit: st.unit, set: st.set + 1 };
    for (let u = st.unit + 1; u < UNITS.length; u++) if (byUnit[only][u].length) return { unit: u, set: 0 };
    return null;
  }
  function doneView() {
    $("toast").hidden = true;
    const s = st.s;
    const missed = C.missed(s);
    const n = nextSet();
    $("count").textContent = `${UNITS[st.unit]} · set ${st.set + 1}`;
    $("bar").style.width = "100%";
    $("undo").style.visibility = s.past.length ? "" : "hidden";
    $("undo").disabled = !s.past.length;
    $("acts").innerHTML = "";
    $("acts").className = "acts";
    $("face").className = "face";
    $("face").innerHTML = `<h2>Set finished</h2><p class="soft" style="margin:4px 0 14px">${s.ids.length - missed.length} of ${s.ids.length} on the first try</p>
      <div class="stack">${n ? `<button type="button" class="main" data-a="nextset">Next: ${UNITS[n.unit]} · set ${n.set + 1}</button>` : ""}
      ${missed.length ? `<button type="button" data-a="missed">Only the ${missed.length} I missed</button>` : ""}
      <button type="button" data-a="sameset">Same set again, mixed</button></div>
      <ul class="donelist">${s.ids.map((id) => `<li${s.first[id] === 0 ? ' class="miss"' : ""}><button type="button" data-a="hearid" data-v="${id}"><i aria-hidden="true"></i><b>${esc(CARDS[id][0])}</b><span>${esc(CARDS[id][3])}</span></button></li>`).join("")}</ul>`;
    $("face").scrollTop = 0;
  }
  function restart(ids) { st.s = C.start(ids); newCard(); if (mode === "auto") playAuto(); }

  // ---------- taps ----------
  function setMode(m) {
    mode = m;
    store.set("mode", m);
    $("modes").close();
    if (!st) { render(); return; }
    stopAuto();
    Sound.stop();
    mark(null);
    showChips();
    newCard();
    if (m === "auto" && !st.s.done) playAuto();
  }
  function openSettings() {
    if (playing) { stopAuto(); Sound.stop(); mark(null); st.side = "front"; draw(); }
    fillVoices();
    showSettings();
    audioState();
    $("settings").showModal();
  }
  function openModes() {
    if (playing) { stopAuto(); Sound.stop(); mark(null); st.side = "front"; draw(); }
    $("modeList").innerHTML = Object.entries(MODES).map(([k, [name, what]]) => `<button type="button" class="big" data-a="mode" data-v="${k}" aria-pressed="${k === mode}"><span><b>${name}</b><small>${what}</small></span></button>`).join("");
    $("modes").showModal();
  }
  const ACT = {
    up, flip,
    modes: openModes, settings: openSettings,
    mode: (v) => setMode(v),
    only: (v) => { only = v; store.set("only", v); const y = scrollY; render(); scrollTo(0, y); },
    unit: (v) => go("#/" + UNITS[v]),
    set: (v) => go(`#/${UNITS[route().unit]}/${+v + 1}`),
    continue: () => { const s = resume(); if (!s) return; only = s.only; store.set("only", only); go(`#/${UNITS[s.unit]}/${s.set + 1}`); },
    again: () => playFront(),
    wordonly: async () => { earOn(false); await Sound.word(st.id); },
    sentence: () => Sound.sentence(card(st.id).long),
    hint: () => { st.hint = !st.hint; const v = $("typed") ? $("typed").value : ""; const on = $("ear").classList.contains("on"); drawFront(card(st.id)); earOn(on); if ($("typed")) $("typed").value = v; },
    vi: () => { st.vi = !st.vi; const v = $("typed") ? $("typed").value : null; draw(); if (v !== null && $("typed")) $("typed").value = v; },
    say: (_, t) => say(t.dataset.say),
    yes: () => grade(true), no: () => grade(false),
    undo: () => { Sound.stop(); mark(null); st.s = C.undo(st.s); newCard(); },
    aplay: () => { if (playing) { stopAuto(); Sound.stop(); mark(null); if (st.side === "front") draw(); else drawAutoButtons(); } else playAuto(); },
    aprev: () => autoMove(-1), anext: () => autoMove(1),
    nextset: () => { const n = nextSet(); if (n) replace(`#/${UNITS[n.unit]}/${n.set + 1}`); },
    missed: () => restart(C.shuffle(C.missed(st.s))),
    sameset: () => restart(C.shuffle(setsIn(st.unit)[st.set])),
    hearid: (v) => Sound.word(+v),
  };
  document.addEventListener("click", (ev) => {
    if (ev.target.tagName === "DIALOG") { ev.target.close(); return; }
    const t = ev.target.closest("[data-a]");
    if (t) { ACT[t.dataset.a]?.(t.dataset.v, t); return; }
    if (!st || st.s.done || st.side !== "front" || !ev.target.closest("#face") || ev.target.closest("form, a, button, input")) return;
    if (st.start) { st.start = false; draw(); if (mode === "auto") playAuto(); else playFront(); return; }
    if (mode === "auto") return;
    if (mode === "type") { playFront(); return; }   // here a stray tap must not give the answer away
    if (mode === "meaning" && $("typed") && document.activeElement === $("typed")) return;
    flip();
  });
  document.addEventListener("submit", (ev) => { if (ev.target.id === "answer") { ev.preventDefault(); check(); } });
  // On a computer: Space or Enter flips, 1 / 2 grade, R plays again, W the word, M the meaning, Z the card before.
  document.addEventListener("keydown", (ev) => {
    if (!st || ev.ctrlKey || ev.metaKey || ev.altKey || document.querySelector("dialog[open]") || /^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName)) return;
    const k = ev.key.toLowerCase();
    const onButton = ev.target.closest && ev.target.closest("button, a");
    if ((k === " " || k === "enter") && onButton && !onButton.closest(".study .top")) return;   // the focused button does its own job
    const hit = (fn) => { ev.preventDefault(); fn(); };
    if (st.s.done) { if (k === "enter" && nextSet()) hit(ACT.nextset); return; }
    if (mode === "auto") { if (k === " ") hit(ACT.aplay); else if (k === "arrowright") hit(ACT.anext); else if (k === "arrowleft") hit(ACT.aprev); return; }
    if (k === "z") { if (st.s.past.length) hit(ACT.undo); return; }
    if (st.side === "front") {
      if (st.start && (k === " " || k === "enter")) hit(() => { st.start = false; draw(); playFront(); });
      else if (k === " " || k === "enter") hit(flip);
      else if (k === "r" && hears()) hit(playFront);
      else if (k === "w" && mode !== "meaning") hit(ACT.wordonly);
      else if (k === "m" && hears()) hit(ACT.hint);
    } else if (k === "1") hit(ACT.no);
    else if (k === "2") hit(ACT.yes);
    else if ((k === " " || k === "enter") && st.ok !== null) hit(() => grade(st.ok));
    else if (k === "r") hit(() => { mark(null); say("long"); });
    else if (k === "w") hit(() => { mark(null); say("word"); });
    else if (k === "v") hit(ACT.vi);
  });

  // ---------- settings ----------
  const applySize = () => document.documentElement.style.setProperty("--size", size + "px");
  function showSettings() {
    $("rate").value = rate;
    $("rateOut").textContent = rate.toFixed(1) + "×";
    $("gap").value = String(gap);
    $("atEnd").value = atEnd;
    $("setVi").checked = viAll;
  }
  function fillVoices() {
    const list = voices();
    const now = list.find((v) => v.name === voiceName) || list[0];
    const label = (v) => `${v.name.replace(/^(Microsoft|Google|Apple)\s+/i, "").replace(/\s+-\s+English.*$/i, "").replace(/\s*Online\s*/i, " ").trim()} · ${String(v.lang).replace("_", "-").split("-")[1] || v.lang}`;
    $("voice").innerHTML = list.length ? list.map((v) => `<option value="${esc(v.name)}"${v === now ? " selected" : ""}>${esc(label(v))}</option>`).join("") : "<option>This device's voice</option>";
    $("voice").disabled = list.length < 2;
  }
  if (synth && synth.addEventListener) synth.addEventListener("voiceschanged", () => { if ($("settings").open) fillVoices(); });
  $("rate").addEventListener("input", (ev) => { rate = Math.round(ev.target.value * 10) / 10; store.set("rate", rate); showSettings(); showChips(); });
  $("voice").addEventListener("change", (ev) => { voiceName = ev.target.value; store.set("voice", voiceName); });
  $("tryVoice").addEventListener("click", () => Sound.sentence(st && !st.s.done ? "This is how every sentence will sound at this speed." : card(0).long));
  $("gap").addEventListener("change", (ev) => { gap = +ev.target.value; store.set("gap", gap); });
  $("atEnd").addEventListener("change", (ev) => { atEnd = ev.target.value; store.set("atEnd", atEnd); });
  $("setVi").addEventListener("change", (ev) => { viAll = ev.target.checked; store.set("vi", viAll); if (st && !st.s.done) draw(); });
  $("sizeUp").addEventListener("click", () => { size = Math.min(24, size + 1); store.set("size", size); applySize(); });
  $("sizeDown").addEventListener("click", () => { size = Math.max(14, size - 1); store.set("size", size); applySize(); });
  $("settings").addEventListener("close", () => Sound.stop());

  // Word audio: how much is already on this device, and a way to save the rest
  const names = [...new Set(CARDS.map((c) => c[8]))];
  let saving = false;
  async function savedNames() {
    const c = await caches.open(AUDIO_CACHE);
    return new Set((await c.keys()).map((r) => r.url.split("/").pop().replace(/\.mp3$/, "")));
  }
  async function audioState() {
    if (!window.caches) { $("audioState").textContent = "Plays from the internet."; return; }
    const have = await savedNames();
    const n = names.filter((s) => have.has(s)).length;
    if (saving) return;
    $("audioState").textContent = n === names.length ? "All word audio is saved on this device." : `${n.toLocaleString("en-US")} of ${names.length.toLocaleString("en-US")} words saved on this device (all: about 150 MB).`;
    $("audioAll").hidden = n === names.length;
    $("audioAll").textContent = "Save all";
  }
  $("audioAll").addEventListener("click", async () => {
    if (saving) { saving = false; return; }
    saving = true;
    $("audioAll").textContent = "Stop";
    const c = await caches.open(AUDIO_CACHE);
    const have = await savedNames();
    const todo = names.filter((s) => !have.has(s));
    let done = names.length - todo.length;
    let failed = 0;
    const worker = async () => {
      while (saving && todo.length) {
        const url = audioUrl(todo.pop());
        try { const r = await fetch(url); if (r.ok) await c.put(url, r); else failed += 1; } catch { failed += 1; }
        done += 1;
        if (done % 20 === 0) $("audioState").textContent = `Saving ${done} of ${names.length}…`;
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    saving = false;
    if (failed) toast(`${failed} files failed. Try Save all again`);
    audioState();
  });

  // ---------- start ----------
  applySize();
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
  fetch("sw.js").then((r) => r.text()).then((t) => { const m = t.match(/BUILD = "([^"]+)"/); if (m) $("build").textContent = `Build ${m[1]}.`; }).catch(() => {});
  if (!location.hash) history.replaceState({}, "", "#/");
  addEventListener("pagehide", () => { save(); Sound.stop(); });
  render();
})();
