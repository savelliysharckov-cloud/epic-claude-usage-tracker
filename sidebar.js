// Epic claude usage tracker — sidebar tools: select several chats, then color-label, move or delete them.
// ⌘/Ctrl-click: select a chat · Shift-click: select a range · plain click: open the chat as usual (clears the selection)
// With a selection: 1–7 color · 0 clear color · ⌫/Delete twice: delete · Esc: deselect
// Labels live in chrome.storage.local (this browser only). Delete / move use the same endpoints claude.ai itself calls.
(() => {
  'use strict';

  const HOST_ID = 'ecut-select-bar';
  const STYLE_ID = 'ecut-sidebar-style';
  const FONT = 'Epic Tracker Mono';
  const LINK = 'a[href*="/chat/"]';
  const UUID_RX = /\/chat\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
  const ATTRS = ['data-ecut-label', 'data-ecut-sel', 'data-ecut-gone'];
  // Premiere Pro–style label colors
  const COLORS = [
    ['mango', '#F2A33A'],
    ['rose', '#EE5D8F'],
    ['lavender', '#D98BE0'],
    ['iris', '#7C8CF0'],
    ['cerulean', '#2EA6DC'],
    ['caribbean', '#22B3A0'],
    ['forest', '#5AA342'],
  ];
  const HEX = Object.fromEntries(COLORS);

  document.getElementById(HOST_ID)?.remove(); // leftovers from a reloaded/updated extension
  document.getElementById(STYLE_ID)?.remove();
  document.querySelectorAll('[data-ecut-label],[data-ecut-sel],[data-ecut-gone]').forEach((n) => ATTRS.forEach((a) => n.removeAttribute(a)));

  /* ---------- page styles (rows live in claude.ai's DOM) ---------- */
  const pageStyle = document.createElement('style');
  pageStyle.id = STYLE_ID;
  pageStyle.textContent =
    COLORS.map(([k, c]) => `[data-ecut-label="${k}"]{--ecut-c:${c}}`).join('') +
    // tint is layered over claude.ai's own background, so hover / current-chat states still show
    `[data-ecut-label]{background-image:linear-gradient(color-mix(in srgb,var(--ecut-c) 24%,transparent),color-mix(in srgb,var(--ecut-c) 24%,transparent))!important}` +
    `[data-ecut-sel]{box-shadow:inset 0 0 0 1.5px rgba(150,150,150,.85)!important}` +
    `[data-ecut-gone]{display:none!important}`;

  /* ---------- state ---------- */
  let labels = {}; // uuid -> color key
  const selected = new Set();
  const gone = new Set(); // deleted in this tab; hidden until claude.ai refetches its list
  let anchorId = null;
  let orgId = null;
  let busy = false;
  let armedDelete = 0;
  let projects = null;
  let projectsAt = 0;
  let barPos = null; // {left, bottom} after the bar was dragged; null = sits at the bottom of the sidebar

  /* ---------- sidebar DOM ---------- */
  function sidebarRoot() {
    return document.querySelector('[data-testid="sidebar"]') || document.querySelector('nav');
  }
  function inSidebar(a) {
    const root = sidebarRoot();
    return root ? root.contains(a) : !!a.closest('nav, aside');
  }
  function idOf(a) {
    const m = (a.getAttribute('href') || '').match(UUID_RX);
    return m ? m[1].toLowerCase() : null;
  }
  function sidebarLinks() {
    const root = sidebarRoot();
    return root ? [...root.querySelectorAll(LINK)].filter(idOf) : [];
  }

  // The visible "row": the link itself, or the wrapper that also holds its ⋯ button.
  const rowCache = new WeakMap();
  function rowOf(a) {
    const cached = rowCache.get(a);
    if (cached && cached.contains(a)) return cached;
    const h = a.getBoundingClientRect().height;
    if (!h) return a; // not laid out yet (collapsed group) — decide later
    const root = sidebarRoot();
    let row = a;
    for (let i = 0; i < 3; i++) {
      const p = row.parentElement;
      if (!p || p === root || p === document.body) break;
      if (p.querySelectorAll(LINK).length !== 1) break;
      if (p.getBoundingClientRect().height > Math.max(h + 12, 44)) break; // a row, not a section
      row = p;
    }
    rowCache.set(a, row);
    return row;
  }

  function setAttr(n, name, val) {
    if (val == null) {
      if (n.hasAttribute(name)) n.removeAttribute(name);
    } else if (n.getAttribute(name) !== val) n.setAttribute(name, val);
  }

  let decorated = new Set();
  function decorate() {
    const next = new Set();
    for (const a of sidebarLinks()) {
      const id = idOf(a);
      const row = rowOf(a);
      next.add(row);
      setAttr(row, 'data-ecut-label', HEX[labels[id]] ? labels[id] : null);
      setAttr(row, 'data-ecut-sel', selected.has(id) ? '' : null);
      setAttr(row, 'data-ecut-gone', gone.has(id) ? '' : null);
    }
    for (const n of decorated) if (!next.has(n)) ATTRS.forEach((x) => n.removeAttribute(x));
    decorated = next;
  }

  let rafId = 0;
  function schedule() {
    if (!rafId) rafId = requestAnimationFrame(() => ((rafId = 0), decorate()));
  }

  // Watch only the sidebar, so a streaming reply in the chat doesn't wake this up.
  const mo = new MutationObserver(schedule);
  let watched = null;
  function watch() {
    const root = sidebarRoot();
    if (root === watched) return;
    mo.disconnect();
    watched = root;
    if (root) mo.observe(root, { childList: true, subtree: true });
    schedule();
  }

  /* ---------- selection ---------- */
  // The composer usually has focus; park it while selecting so 1–7 / ⌫ / Esc reach the selection, then give it back.
  let prevFocus = null;
  function parkFocus() {
    const f = document.activeElement;
    if (!editable(f)) return;
    prevFocus = f;
    f.blur();
  }
  function restoreFocus() {
    const f = prevFocus;
    prevFocus = null;
    if (f?.isConnected && !editable(document.activeElement)) f.focus({ preventScroll: true });
  }

  function select(ids, on) {
    for (const id of ids) on ? selected.add(id) : selected.delete(id);
    if (!selected.size) restoreFocus();
    armedDelete = 0;
    closePop();
    decorate();
    renderBar();
  }
  function clearSel() {
    if (!selected.size) return;
    selected.clear();
    anchorId = null;
    select([], true);
  }
  function rangeIds(from, to) {
    const ids = [...new Set(sidebarLinks().map(idOf))];
    const i = ids.indexOf(from);
    const j = ids.indexOf(to);
    if (i < 0 || j < 0) return [to];
    return ids.slice(Math.min(i, j), Math.max(i, j) + 1);
  }

  function linkFromEvent(e) {
    if (e.button !== 0) return null;
    const a = e.target?.closest?.(LINK);
    if (!a || !idOf(a) || !inSidebar(a)) return null;
    const btn = e.target.closest('button, [role="button"]');
    if (btn && a.contains(btn) && btn !== a) return null; // a ⋯ button inside the link
    return a;
  }

  function onClick(e) {
    const a = linkFromEvent(e);
    if (!a) return;
    const mod = e.metaKey || e.ctrlKey;
    if (!mod && !e.shiftKey) {
      prevFocus = null;
      clearSel(); // plain click opens the chat as usual
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    parkFocus();
    const id = idOf(a);
    if (e.shiftKey && anchorId) {
      select(rangeIds(anchorId, id), true);
    } else {
      select([id], !selected.has(id));
      anchorId = id;
    }
  }
  // Shift-press on a link would start a text selection; ⌘/Ctrl-press would start the drag-to-pin.
  function onDown(e) {
    if ((e.shiftKey || e.metaKey || e.ctrlKey) && linkFromEvent(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  function editable(n) {
    return !!n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));
  }
  function onKey(e) {
    if (!selected.size || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (pop.classList.contains('open')) closePop();
      else clearSel();
    } else if (editable(document.activeElement) || editable(e.target)) {
      return;
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      onDelete();
    } else if (/^[0-7]$/.test(e.key)) {
      applyColor(e.key === '0' ? null : COLORS[Number(e.key) - 1][0]);
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  /* ---------- bar UI ---------- */
  const CSS = `
:host { all: initial; }
.bar {
  box-sizing: border-box; position: relative; padding: 8px 10px 9px;
  font: 400 10px/1.4 "${FONT}", ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  text-transform: lowercase; color: #E6E6E6; font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
  background: rgba(10, 10, 10, .92); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, .1); border-radius: 3px; box-shadow: 0 8px 24px rgba(0, 0, 0, .3);
  user-select: none; -webkit-user-select: none; cursor: grab; touch-action: none;
}
.bar.dragging { cursor: grabbing; }
.line { display: flex; align-items: center; gap: 6px; }
.count { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
button {
  all: unset; box-sizing: border-box; cursor: pointer; font: inherit; color: inherit;
  padding: 2px 6px; border: 1px solid rgba(255, 255, 255, .14); border-radius: 2px; white-space: nowrap;
}
button:hover { background: rgba(255, 255, 255, .08); }
button:disabled { opacity: .4; cursor: default; }
.del.armed { color: #E0897E; border-color: #C0766C; }
.x { border-color: transparent; padding: 2px 4px; }
.sw { display: flex; align-items: center; gap: 7px; margin-top: 8px; }
.dot { width: 12px; height: 12px; padding: 0; border: 0; border-radius: 50%; background: var(--c); }
.dot:hover { background: var(--c); box-shadow: 0 0 0 2px rgba(255, 255, 255, .35); }
.dot.none { background: none; border: 1px solid rgba(255, 255, 255, .35); position: relative; }
.dot.none::after { content: ''; position: absolute; left: 50%; top: 1px; bottom: 1px; width: 1px; background: rgba(255, 255, 255, .35); transform: rotate(45deg); }
.msg { color: #A8A8A8; }
.msg.err { color: #E0897E; }
.pop {
  display: none; position: absolute; left: -1px; right: -1px; bottom: calc(100% + 6px);
  max-height: 260px; overflow-y: auto; padding: 4px;
  background: rgba(10, 10, 10, .96); border: 1px solid rgba(255, 255, 255, .1); border-radius: 3px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, .3);
}
.pop.open { display: block; }
.pop.below { bottom: auto; top: calc(100% + 6px); }
.item { display: block; width: 100%; padding: 4px 6px; border: 0; overflow: hidden; text-overflow: ellipsis; }
.item.dim { color: #A8A8A8; }
`;
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483001;display:none;';
  const shadow = host.attachShadow({ mode: 'open' });
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];
  } catch {
    shadow.append(el('style', '', CSS));
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  const bar = el('div', 'bar');
  const line = el('div', 'line');
  const count = el('span', 'count');
  const moveBtn = el('button', 'move', 'move');
  const delBtn = el('button', 'del', 'delete');
  const xBtn = el('button', 'x', '×');
  xBtn.title = 'Deselect (Esc)';
  moveBtn.title = 'Move to a project';
  line.append(count, moveBtn, delBtn, xBtn);
  const sw = el('div', 'sw');
  COLORS.forEach(([k, c], i) => {
    const b = el('button', 'dot');
    b.style.setProperty('--c', c);
    b.title = `${k} · ${i + 1}`;
    b.addEventListener('click', () => applyColor(k));
    sw.append(b);
  });
  const noneBtn = el('button', 'dot none');
  noneBtn.title = 'No color · 0';
  noneBtn.addEventListener('click', () => applyColor(null));
  sw.append(noneBtn);
  const pop = el('div', 'pop');
  bar.append(pop, line, sw);
  shadow.append(bar);
  // keep clicks on the bar from reaching claude.ai (its "click outside" handlers)
  ['pointerdown', 'mousedown', 'click'].forEach((t) => bar.addEventListener(t, (e) => e.stopPropagation()));

  xBtn.addEventListener('click', clearSel);
  delBtn.addEventListener('click', onDelete);
  moveBtn.addEventListener('click', () => (pop.classList.contains('open') ? closePop() : openPop()));

  let toastTimer = 0;
  function renderBar(msg, isErr) {
    clearTimeout(toastTimer);
    const show = selected.size > 0 || !!msg;
    host.style.display = show ? '' : 'none';
    if (!show) return;
    count.className = msg ? `count msg${isErr ? ' err' : ''}` : 'count';
    count.textContent = msg || `${selected.size} selected`;
    const live = selected.size > 0 && !busy;
    [moveBtn, delBtn, ...sw.children].forEach((b) => (b.disabled = !live));
    delBtn.classList.toggle('armed', !!armedDelete);
    delBtn.textContent = armedDelete ? `delete ${selected.size}?` : 'delete';
    sw.style.display = selected.size ? '' : 'none';
    line.querySelectorAll('button').forEach((b) => (b.style.display = selected.size ? '' : 'none'));
    if (msg && !selected.size) toastTimer = setTimeout(() => renderBar(), isErr ? 4000 : 1600);
    placeBar();
  }

  // Default spot: bottom of the sidebar, lifted above Chrome's link-preview bubble (it covers the bottom-left corner
  // whenever the cursor is over a chat). Drag the bar anywhere; double-click its empty area to put it back.
  const LIFT = 44;
  function placeBar() {
    if (host.style.display === 'none') return;
    const root = sidebarRoot();
    const r = root?.getBoundingClientRect();
    const ok = r && r.width >= 160 && r.left < innerWidth / 2;
    const w = ok ? Math.min(r.width - 16, 320) : 260;
    host.style.width = `${w}px`;
    const h = host.offsetHeight || 60;
    const pos = barPos || {
      left: ok ? r.left + 8 : 12,
      bottom: ok ? Math.max(LIFT, innerHeight - r.bottom + LIFT) : LIFT,
    };
    host.style.left = `${Math.min(Math.max(0, pos.left), Math.max(0, innerWidth - w))}px`;
    host.style.bottom = `${Math.min(Math.max(0, pos.bottom), Math.max(0, innerHeight - h))}px`;
  }

  let drag = null;
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, .pop')) return;
    const r = host.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, left: r.left, bottom: innerHeight - r.bottom, moved: false };
    bar.setPointerCapture(e.pointerId);
  });
  bar.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    bar.classList.add('dragging');
    barPos = { left: drag.left + dx, bottom: drag.bottom - dy };
    placeBar();
  });
  const endDrag = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    bar.classList.remove('dragging');
    if (moved) {
      barPos = { left: parseFloat(host.style.left) || 0, bottom: parseFloat(host.style.bottom) || 0 };
      saveBar();
    }
  };
  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', endDrag);
  bar.addEventListener('dblclick', (e) => {
    if (e.target.closest('button, .pop')) return;
    barPos = null;
    saveBar();
    placeBar();
  });
  bar.title = 'Drag: move · Double-click: back to the sidebar';
  function saveBar() {
    try {
      chrome.storage.local.set({ selectBar: barPos }).catch(() => {});
    } catch {}
  }

  /* ---------- actions ---------- */
  function applyColor(key) {
    if (!selected.size || busy) return;
    const next = { ...labels };
    for (const id of selected) key ? (next[id] = key) : delete next[id];
    labels = next;
    saveLabels();
    clearSel();
  }

  async function onDelete() {
    if (!selected.size || busy) return;
    if (!armedDelete) {
      armedDelete = setTimeout(() => ((armedDelete = 0), renderBar()), 3000);
      renderBar();
      return;
    }
    clearTimeout(armedDelete);
    armedDelete = 0;
    const ids = [...selected];
    await run(`deleting ${ids.length}…`, async () => {
      const org = await getOrg();
      const done = [];
      for (let i = 0; i < ids.length; i += 50) {
        const part = ids.slice(i, i + 50);
        const res = await api(`/api/organizations/${org}/chat_conversations/delete_many`, { conversation_uuids: part });
        done.push(...(Array.isArray(res?.deleted) ? res.deleted : part));
      }
      done.forEach((id) => gone.add(String(id).toLowerCase()));
      const next = { ...labels };
      done.forEach((id) => delete next[id]);
      labels = next;
      saveLabels();
      const failed = ids.length - done.length;
      const open = location.pathname.match(UUID_RX)?.[1]?.toLowerCase();
      if (open && gone.has(open)) location.assign('/new');
      nudge();
      return failed ? [`deleted ${done.length}, failed ${failed}`, true] : [`deleted ${done.length}`];
    });
  }

  async function moveTo(projectUuid, name) {
    closePop();
    const ids = [...selected];
    await run(`moving ${ids.length}…`, async () => {
      const org = await getOrg();
      let moved = 0;
      let failed = 0;
      for (let i = 0; i < ids.length; i += 50) {
        const part = ids.slice(i, i + 50);
        const res = await api(`/api/organizations/${org}/chat_conversations/move_many`, {
          conversation_uuids: part,
          project_uuid: projectUuid,
        });
        moved += Array.isArray(res?.moved) ? res.moved.length : part.length;
        failed += Array.isArray(res?.failed) ? res.failed.length : 0;
      }
      nudge();
      return failed ? [`moved ${moved}, failed ${failed}`, true] : [`moved ${moved} → ${name}`];
    });
  }

  async function run(progress, fn) {
    busy = true;
    renderBar(progress);
    let result;
    try {
      result = await fn();
    } catch (e) {
      result = [`error: ${e.message || e}`, true];
    }
    busy = false;
    if (!result[1]) {
      selected.clear();
      anchorId = null;
    }
    decorate();
    renderBar(...result);
  }

  // Ask claude.ai to refetch its chat list (its data layer refreshes stale queries when the tab "becomes visible").
  function nudge() {
    if (document.visibilityState !== 'visible') return;
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    window.dispatchEvent(new Event('focus'));
  }

  /* ---------- move popover ---------- */
  async function openPop() {
    pop.replaceChildren(el('div', 'item dim', 'loading…'));
    pop.classList.toggle('below', host.getBoundingClientRect().top < 280); // no room above → open downwards
    pop.classList.add('open');
    try {
      const list = await getProjects();
      pop.replaceChildren();
      const out = el('button', 'item dim', 'no project');
      out.addEventListener('click', () => moveTo(null, 'no project'));
      pop.append(out);
      if (!list.length) pop.append(el('div', 'item dim', 'no projects yet'));
      for (const p of list) {
        const b = el('button', 'item', p.name || 'untitled');
        b.title = p.name || '';
        b.addEventListener('click', () => moveTo(p.uuid, p.name || 'project'));
        pop.append(b);
      }
    } catch (e) {
      pop.replaceChildren(el('div', 'item msg err', `error: ${e.message || e}`));
    }
  }
  function closePop() {
    pop.classList.remove('open');
  }

  async function getProjects() {
    if (projects && Date.now() - projectsAt < 60_000) return projects;
    const org = await getOrg();
    const res = await api(
      `/api/organizations/${org}/projects?include_harmony_projects=true&limit=200&order_by=latest_activity`,
    );
    const arr = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
    projects = arr.filter((p) => p && p.uuid && !p.archived_at && !p.is_harmony_project && !p.is_starter_project);
    projectsAt = Date.now();
    return projects;
  }

  /* ---------- API ---------- */
  function cookie(name) {
    const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : null;
  }
  async function api(path, body) {
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'anthropic-client-platform': 'web_claude_ai',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`http ${res.status}`);
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  }
  async function getOrg() {
    if (orgId) return orgId;
    orgId = cookie('lastActiveOrg');
    if (orgId) return orgId;
    const orgs = await api('/api/organizations');
    const all = Array.isArray(orgs) ? orgs : [];
    const chat = all.find((o) => !Array.isArray(o?.capabilities) || o.capabilities.includes('chat')) || all[0];
    if (!chat?.uuid) throw new Error('no organization');
    return (orgId = chat.uuid);
  }

  /* ---------- storage ---------- */
  function saveLabels() {
    decorate();
    try {
      chrome.storage.local.set({ labels }).catch(() => {});
    } catch {}
  }
  function onStorage(changes, area) {
    if (area !== 'local') return;
    if (changes.selectBar) {
      barPos = changes.selectBar.newValue || null;
      placeBar();
    }
    if (!changes.labels) return;
    labels = changes.labels.newValue || {};
    decorate();
  }

  /* ---------- lifecycle ---------- */
  function alive() {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  }
  const timer = setInterval(() => {
    if (!alive()) return teardown();
    watch();
    if (!host.isConnected) (document.body || document.documentElement).append(host);
  }, 1500);

  function teardown() {
    clearInterval(timer);
    mo.disconnect();
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('mousedown', onDown, true);
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', placeBar);
    decorated.forEach((n) => ATTRS.forEach((x) => n.removeAttribute(x)));
    host.remove();
    pageStyle.remove();
  }

  window.addEventListener('click', onClick, true);
  window.addEventListener('mousedown', onDown, true);
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', placeBar);

  (async () => {
    try {
      const { labels: saved, selectBar } = await chrome.storage.local.get(['labels', 'selectBar']);
      if (saved && typeof saved === 'object') labels = saved;
      if (selectBar && Number.isFinite(selectBar.left) && Number.isFinite(selectBar.bottom)) barPos = selectBar;
      chrome.storage.onChanged.addListener(onStorage);
    } catch {}
    (document.head || document.documentElement).append(pageStyle);
    (document.body || document.documentElement).append(host);
    watch();
    decorate();
  })();
})();
