// QUESTS: the quest system's screens (browser DOM; quests.js drives them).
//   - the tracker, under the compass bar: the followed task's title and what to
//     do now, with the distance where there is a place (hidden with the settings'
//     "tracker" HUD part, as the first-hour list is);
//   - the conversation panel: a named person's name and calling in their
//     faction's colour, what they say, and two to four answers (click, or keys
//     1-4 while it is open; Escape leaves). Portrait-free;
//   - the journal: Tasks (under way and behind you, the current step, the
//     objectives, a short log of what happened) and the Codex (lore unlocked by
//     discovering things), opened from the pause menu and the pack drawer (I).
// Styled with the front end's tokens (world.html, QUESTS block; UI.md). Every
// word comes through tx(key, args) from quests.text.js, so the story-text
// language setting applies everywhere. Rebuilt only when something changed.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FACTION_COL = { wardens: 'var(--gold)', scribes: 'var(--cold, #6f9fd8)', heard: '#b0447e', folk: 'var(--parch-dim)' };

export function makeQuestUi(o) {
  const doc = typeof document !== 'undefined' ? document : null;
  const U = { tracker: null, dialog: null, journal: null, open: { dialog: false, journal: false }, tab: 'tasks', sel: null, codexSel: null, sig: '' };
  // without a page (node tests, smoke runs) the panels only keep their open state
  U.drawTracker = () => {}; U.drawJournal = () => {};
  U.showDialog = () => { U.open.dialog = true; }; U.hideDialog = () => { U.open.dialog = false; };
  U.showJournal = () => { U.open.journal = true; }; U.hideJournal = () => { U.open.journal = false; };
  if (!doc || !doc.body || !doc.createElement) return U;
  const mk = (id, cls) => { let e = doc.getElementById(id); if (!e) { e = doc.createElement('div'); e.id = id; if (cls) e.className = cls; doc.body.appendChild(e); } return e; };
  const stop = (e) => e.stopPropagation();
  U.tracker = mk('qTracker', 'feHudPart');
  U.dialog = mk('qDialog');
  U.journal = mk('qJournal');
  for (const el of [U.dialog, U.journal]) { el.addEventListener('mousedown', stop); el.addEventListener('click', stop); el.addEventListener('wheel', stop, { passive: true }); }

  // ---------------------------------------------------------------- tracker
  let trackSig = '';
  U.drawTracker = (t) => {
    // t: null or { title, lines: [{ text, dist, done }] }
    const sig = t ? `${t.title}|${t.lines.map((l) => `${l.text}${l.dist || ''}`).join('|')}` : '';
    if (sig === trackSig) return;
    trackSig = sig;
    U.tracker.classList.toggle('open', !!t);
    if (!t) { U.tracker.innerHTML = ''; return; }
    U.tracker.innerHTML = `<div class="qtTitle">${esc(t.title)}</div>${t.lines.map((l) => `<div class="qtLine">${esc(l.text)}${l.dist ? ` <span class="qtDist">${esc(l.dist)}</span>` : ''}</div>`).join('')}`;
  };

  // ---------------------------------------------------------------- conversation
  // d: { name, role, faction, lines: [text], replies: [text], hint }
  U.showDialog = (d) => {
    U.open.dialog = true;
    const col = FACTION_COL[d.faction] || 'var(--gold)';
    U.dialog.style.setProperty('--qcol', col);
    U.dialog.innerHTML = `<div class="qdHead"><span class="qdName">${esc(d.name)}</span><span class="qdRole">${esc(d.role || '')}</span></div>`
      + `<div class="qdLines">${d.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>`
      + `<div class="qdReplies">${d.replies.map((r, i) => `<button type="button" class="qdReply" data-i="${i}"><span class="qdNum">${i + 1}</span>${esc(r)}</button>`).join('')}</div>`
      + `<div class="qdHint">${esc(d.hint || '')}</div>`;
    U.dialog.classList.add('open');
  };
  U.hideDialog = () => { U.open.dialog = false; U.dialog.classList.remove('open'); U.dialog.innerHTML = ''; };
  U.dialog.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.qdReply') : null;
    if (b && o.onReply) o.onReply(+b.dataset.i);
  });

  // ---------------------------------------------------------------- journal
  // j: { title, tabs: { tasks, codex }, quests: [{ id, title, kind, state, tracked, summary, stage, objectives: [{ text, done, optional, prog }], log: [text], stateLabel }],
  //      sections: { active, finished, main, side }, codex: [{ group, groupLabel, entries: [{ id, title, text }] }], labels: {...} }
  U.showJournal = (j) => { U.open.journal = true; U.journal.classList.add('open'); U.drawJournal(j, true); };
  U.hideJournal = () => { U.open.journal = false; U.journal.classList.remove('open'); U.journal.innerHTML = ''; trackSig = trackSig + ' '; };
  U.drawJournal = (j, force = false) => {
    if (!U.open.journal || !j) return;
    const sig = JSON.stringify([U.tab, U.sel, U.codexSel, j.sig]);
    if (!force && sig === U.sig) return;
    U.sig = sig;
    const L = j.labels;
    const tabs = `<div class="qjTabs"><button type="button" data-tab="tasks" class="${U.tab === 'tasks' ? 'on' : ''}">${esc(L.tasks)}</button><button type="button" data-tab="codex" class="${U.tab === 'codex' ? 'on' : ''}">${esc(L.codex)}</button><button type="button" class="qjClose" data-act="close">${esc(L.close)}</button></div>`;
    let body = '';
    if (U.tab === 'tasks') {
      const act = j.quests.filter((q) => q.state === 'active'), fin = j.quests.filter((q) => q.state !== 'active');
      if (!U.sel || !j.quests.some((q) => q.id === U.sel)) U.sel = (act.find((q) => q.tracked) || act[0] || fin[0] || {}).id || null;
      const row = (q) => `<button type="button" class="qjRow ${q.id === U.sel ? 'on' : ''} ${q.state}" data-q="${esc(q.id)}"><span class="qjK ${q.kind}"></span>${esc(q.title)}${q.state !== 'active' ? ` <i>${esc(q.stateLabel)}</i>` : q.tracked ? ' <b>\u25C6</b>' : ''}</button>`;
      const list = `<div class="qjList"><h4>${esc(L.active)}</h4>${act.length ? act.map(row).join('') : `<div class="dim">${esc(L.none)}</div>`}${fin.length ? `<h4>${esc(L.finished)}</h4>${fin.map(row).join('')}` : ''}</div>`;
      const q = j.quests.find((x) => x.id === U.sel);
      let det = `<div class="qjDetail"><div class="dim">${esc(L.none)}</div></div>`;
      if (q) {
        det = `<div class="qjDetail"><h3>${esc(q.title)}</h3><div class="qjKind">${esc(q.kindLabel)}${q.giver ? ` · ${esc(q.giver)}` : ''}</div><p class="qjSum">${esc(q.summary)}</p>`
          + (q.state === 'active' ? `<p class="qjStage">${esc(q.stage)}</p><ul class="qjObj">${q.objectives.map((ob) => `<li class="${ob.done ? 'done' : ''}">${esc(ob.text)}${ob.prog ? ` <span class="dim">${esc(ob.prog)}</span>` : ''}${ob.optional ? ` <span class="dim">${esc(L.optional)}</span>` : ''}${ob.dist ? ` <span class="qtDist">${esc(ob.dist)}</span>` : ''}</li>`).join('')}</ul>`
            + (q.tracked ? `<div class="qjTracked">\u25C6 ${esc(L.tracked)}</div>` : `<button type="button" class="qjTrack" data-track="${esc(q.id)}">${esc(L.track)}</button>`) : `<p class="qjState">${esc(q.stateLabel)}</p>`)
          + (q.log.length ? `<h4>${esc(L.log)}</h4><div class="qjLog">${q.log.map((l) => `<p>${esc(l)}</p>`).join('')}</div>` : '')
          + '</div>';
      }
      body = `<div class="qjBody">${list}${det}</div>`;
    } else {
      const all = j.codex.flatMap((g) => g.entries);
      if (!U.codexSel || !all.some((e) => e.id === U.codexSel)) U.codexSel = (all[0] || {}).id || null;
      const list = `<div class="qjList">${all.length ? j.codex.map((g) => `<h4>${esc(g.groupLabel)}</h4>${g.entries.map((e) => `<button type="button" class="qjRow ${e.id === U.codexSel ? 'on' : ''}" data-c="${esc(e.id)}">${esc(e.title)}</button>`).join('')}`).join('') : `<div class="dim">${esc(L.noneCodex)}</div>`}</div>`;
      const e = all.find((x) => x.id === U.codexSel);
      body = `<div class="qjBody">${list}<div class="qjDetail">${e ? `<h3>${esc(e.title)}</h3><p class="qjCodex">${esc(e.text)}</p>` : ''}</div></div>`;
    }
    U.journal.innerHTML = `<div class="qjPanel"><h2>${esc(L.journal)}</h2><div class="feRuleGold"></div>${tabs}${body}</div>`;
  };
  U.journal.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!t) return;
    if (t.dataset.tab) { U.tab = t.dataset.tab; if (o.onJournal) o.onJournal('redraw'); return; }
    if (t.dataset.act === 'close') { if (o.onJournal) o.onJournal('close'); return; }
    if (t.dataset.q) { U.sel = t.dataset.q; if (o.onJournal) o.onJournal('redraw'); return; }
    if (t.dataset.c) { U.codexSel = t.dataset.c; if (o.onJournal) o.onJournal('redraw'); return; }
    if (t.dataset.track) { if (o.onJournal) o.onJournal('track', t.dataset.track); }
  });
  return U;
}
