// Copyright (c) 2026 M3DS AI. All rights reserved. See LICENSE.
// Move the existing controls, preserving their listeners, state and access locks.
export function attachWorkspaceNavigation(app, pickTracks) {
  const header = document.querySelector('.app-header');
  const nav = header?.querySelector('.view-switch');
  if (!nav) return null;
  const groups = new Map();
  let opened = null;
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const focusable = panel => [...panel.querySelectorAll('button:not(:disabled):not([inert]),a[href]')].filter(node => node.getClientRects().length);
  const close = ({restore = false} = {}) => {
    if (!opened) return;
    const group = opened;
    opened = null;
    group.panel.hidden = true;
    group.toggle.setAttribute('aria-expanded', 'false');
    if (restore) group.toggle.focus({preventScroll: true});
  };
  const position = group => {
    const rect = group.toggle.getBoundingClientRect();
    const width = Math.min(group.id === 'setup' ? 370 : 320, innerWidth - 16);
    const top = Math.min(rect.bottom + 6, innerHeight - 60);
    Object.assign(group.panel.style, {width: `${width}px`, left: `${Math.max(8, Math.min(rect.left, innerWidth - width - 8))}px`, top: `${top}px`, maxHeight: `${Math.max(44, innerHeight - top - 8)}px`});
  };
  const open = (id, focus = false) => {
    const group = groups.get(id);
    if (!group || group.root.hidden) return;
    close();
    app.helpMenu?.close?.();
    opened = group;
    group.panel.hidden = false;
    group.toggle.setAttribute('aria-expanded', 'true');
    position(group);
    if (focus) focusable(group.panel)[0]?.focus();
  };
  const createGroup = (id, label, host = nav) => {
    const root = make('div', 'workspace-nav-group');
    root.dataset.navGroup = id;
    const toggle = make('button', 'workspace-nav-toggle', label);
    toggle.type = 'button';
    toggle.id = `nav-${id}-toggle`;
    toggle.dataset.navToggle = id;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', `nav-${id}-panel`);
    const panel = make('div', 'workspace-nav-panel');
    panel.id = `nav-${id}-panel`;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-labelledby', toggle.id);
    panel.hidden = true;
    root.append(toggle, panel);
    host.append(root);
    const group = {id, root, toggle, panel};
    groups.set(id, group);
    toggle.addEventListener('click', () => opened === group ? close() : open(id));
    toggle.addEventListener('keydown', event => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      open(id, true);
      if (event.key === 'ArrowUp') focusable(panel).at(-1)?.focus();
    });
    panel.addEventListener('keydown', event => {
      if (event.key === 'Tab') {
        const items = focusable(panel);
        const index = items.indexOf(document.activeElement);
        const next = items[index + (event.shiftKey ? -1 : 1)];
        if (next) { event.preventDefault(); next.focus(); return; }
        if (event.shiftKey) { event.preventDefault(); toggle.focus(); return; }
        const controls = focusable(header);
        const nextControl = controls[controls.indexOf(items.at(-1)) + 1];
        if (nextControl) { event.preventDefault(); close(); nextControl.focus(); }
        return;
      }
      const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      const items = focusable(panel);
      const index = items.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    });
    // Close before the original action opens a modal so native dialogs remember
    // a visible disclosure as their return target, rather than a hidden item.
    panel.addEventListener('click', event => {
      if (event.target.closest('button,a')) close({restore: true});
    }, true);
    root.addEventListener('focusout', event => {
      if (opened === group && event.relatedTarget && !root.contains(event.relatedTarget)) close();
    });
    return group;
  };
  const equipment = createGroup('equipment', 'EQUIPMENT');
  const music = createGroup('music', 'MUSIC');
  const setup = createGroup('setup', 'SETUP');
  const utilities = header.querySelector('.header-meta');
  const loadTracks = make('button', 'workspace-load', 'Load music');
  loadTracks.type = 'button';
  loadTracks.addEventListener('click', pickTracks);
  header.insertBefore(loadTracks, nav);
  header.insertBefore(utilities, nav);
  const account = createGroup('account', 'ACCOUNT', utilities);
  for (const [href, label] of [['/auth/account', 'Manage account'], ['/auth/subscription', 'Subscription']]) {
    const link = make('a', 'workspace-account-link', label);
    link.href = href;
    account.panel.append(link);
  }
  const themeLabel = make('label', 'workspace-theme', 'Theme');
  const themeSelect = document.createElement('select');
  themeSelect.setAttribute('aria-label', 'Workspace theme');
  const themes = ['dark', 'light', 'neon'];
  for (const [value, title] of [['light', 'Light'], ['dark', 'Dark'], ['neon', 'Neon']]) themeSelect.append(new Option(title, value));
  const applyTheme = value => {
    const theme = themes.includes(value) ? value : 'dark';
    document.body.dataset.uiTheme = theme;
    themeSelect.value = theme;
  };
  let savedTheme = 'dark';
  try { savedTheme = localStorage.getItem('prodj:workspace-theme') || savedTheme; } catch {}
  applyTheme(savedTheme);
  themeSelect.addEventListener('change', () => {
    applyTheme(themeSelect.value);
    try { localStorage.setItem('prodj:workspace-theme', themeSelect.value); } catch {}
  });
  window.addEventListener('storage', event => { if (event.key === 'prodj:workspace-theme') applyTheme(event.newValue); });
  themeLabel.append(themeSelect);
  utilities.prepend(themeLabel);
  const quickRecording = make('span', 'workspace-recording-status', '● QUICK REC');
  quickRecording.setAttribute('role', 'status');
  quickRecording.hidden = true;
  utilities.prepend(quickRecording);
  const help = header.querySelector('.help-menu');
  if (help) utilities.append(help);
  nav.setAttribute('aria-label', 'Workspace navigation');
  document.body.classList.add('workspace-navigation-ready');
  const footer = document.querySelector('footer');
  if (app.access && !app.access.full && footer) {
    const controls = make('div', 'master-rig-controls');
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'Master rig controls');
    for (const node of nav.querySelectorAll('[data-control="power-on-rig"],[data-control="power-off-rig"]')) controls.append(node);
    footer.prepend(controls);
  }

  const move = (selector, panel) => {
    for (const node of document.querySelectorAll(selector)) if (node.parentElement !== panel) panel.append(node);
  };
  const label = (selector, text, title) => {
    const node = document.querySelector(selector);
    if (!node) return;
    if (node.textContent !== text) node.textContent = text;
    if (title && node.title !== title && !node.disabled) node.title = title;
  };
  function refresh() {
    // Ordering existing direct controls without moving them on every frame.
    const primary = ['#performance-toggle', '[data-view="booth"]', '[data-view="all"]'].map(selector => nav.querySelector(selector)).filter(Boolean);
    let anchor = equipment.root;
    for (const node of primary.reverse()) { if (node.nextElementSibling !== anchor) nav.insertBefore(node, anchor); anchor = node; }
    move('.view-switch [data-view="A"],.view-switch [data-view="mixer"],.view-switch [data-view="B"],.view-switch [data-view="efx"],.view-switch [data-view="rmx"],.view-switch [data-view="djs"],.view-switch [data-view="ignite"]', equipment.panel);
    move('#tracks-toggle,[data-control="cloud-music"],[data-control="prep-library"],#rbx-toggle', music.panel);
    move('#audio-toggle,[data-control="cue-setup"],#midimap-toggle,[data-control="arrange-gear"],[data-control="studio"],#mp-toggle,#rec-toggle', setup.panel);
    const arrangement = app.samplerRack?.workspace.opened && document.querySelector('.gear-workspace .master-rig-controls');
    move('[data-control="connect-full-rig"],[data-control="disconnect-full-rig"]', arrangement || footer.querySelector('.master-rig-controls') || setup.panel);
    move('[data-control="rig-presets"]', arrangement || setup.panel);
    move('.app-header .m3-user', account.panel);
    // Session expiry is actionable information for restricted users; keep their
    // countdown visible. Unlimited/paid membership details live with the account.
    if (app.access?.full !== false) move('.app-header .membership-status', account.panel);
    // Keep live routing details available inside Setup, out of the performance footer.
    move('.master-rig-state', arrangement || setup.panel);
    label('[data-view="all"]', 'ALL', 'Full studio: decks, mixer, effects, pads and Ignite');
    label('[data-control="studio"]', 'SESSION TOOLS', 'Studio: first mix guide, checkpoints, recovery and MIDI setup');
    const rec = document.querySelector('#rec-toggle');
    const recording = rec?.getAttribute('aria-pressed') === 'true';
    label('#rec-toggle', recording ? '● STOP RECORDING' : 'RECORDING OPTIONS', 'Record the master with format and export options. RECORD MIX also keeps a tracklist.');
    if (quickRecording.hidden === recording) quickRecording.hidden = !recording;
    setup.toggle.classList.toggle('has-recording', recording);
    for (const group of [equipment, music, setup]) {
      group.root.hidden = !group.panel.querySelector('button,a');
      group.toggle.classList.toggle('has-current', !!group.panel.querySelector('[data-view][aria-pressed="true"]'));
    }
    if (opened) position(opened);
  }
  // Async feature modules add their original controls after the main coordinator.
  // Observe only the header/footer (not waveforms or the equipment animation DOM).
  let pending = false;
  const observer = new MutationObserver(records => {
    // Live routing/status text and connection lamps update continuously. Their
    // original nodes already reflect state; they do not require regrouping.
    if (!records.some(record => record.type === 'attributes'
      ? record.target.matches('#rec-toggle,[data-view]')
      : !record.target.closest?.('.master-rig-state,.membership-status'))) return;
    if (pending) return;
    pending = true;
    queueMicrotask(() => { pending = false; refresh(); });
  });
  observer.observe(header, {childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed']});
  if (footer) observer.observe(footer, {childList: true, subtree: true});
  const legal = footer?.querySelector('.workspace-legal');
  const positionLegal = () => {
    if (!legal?.open) return;
    const top = legal.querySelector('summary').getBoundingClientRect().top;
    Object.assign(legal.querySelector('.workspace-legal-panel').style, {
      bottom: `${Math.max(8, innerHeight - top + 6)}px`, maxHeight: `${Math.max(44, top - 14)}px`
    });
  };
  legal?.addEventListener('toggle', positionLegal);
  legal?.addEventListener('keydown', event => {
    if (event.key === 'Escape') { legal.open = false; legal.querySelector('summary').focus(); }
  });
  document.addEventListener('keydown', event => {
    // Safari pointer activation can leave focus outside the toolbar.
    if (event.key !== 'Escape' || !opened) return;
    event.preventDefault();
    event.stopPropagation();
    close({restore: true});
  }, true);
  header.addEventListener('keydown', event => {
    if (event.key === 'Escape' && app.helpMenu?.isOpen) {
      event.preventDefault(); app.helpMenu.close(); header.querySelector('#help-menu-btn')?.focus();
    }
    else if (event.key === 'Escape') return; // Nonmodal tools also use global Escape.
    event.stopPropagation();
  });
  header.addEventListener('click', event => {
    if (event.target.closest('.help-menu') && opened) close();
  });
  document.addEventListener('pointerdown', event => {
    if (opened && !opened.root.contains(event.target)) close();
    if (legal?.open && !legal.contains(event.target)) legal.open = false;
  });
  window.addEventListener('resize', () => { if (opened) position(opened); positionLegal(); });
  document.addEventListener('scroll', () => { if (opened) position(opened); positionLegal(); }, true);
  refresh();
  return {open, close, refresh};
}
