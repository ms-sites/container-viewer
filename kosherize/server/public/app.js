import { kosherize, KOSHER_OPTIONS, MEAL_TYPES, DEFAULT_SETTINGS } from '/shared/kosher.js';

// ---------------- State ----------------
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(key, JSON.stringify(value)); },
  del(key) { localStorage.removeItem(key); },
};

const state = {
  token: store.get('kz.token', null),
  email: store.get('kz.email', null),
  settings: { ...DEFAULT_SETTINGS, ...store.get('kz.settings', {}) },
  recipe: null, // original recipe as extracted
  config: null,
};

const $ = (sel) => document.querySelector(sel);

/** Tiny DOM builder; all text goes through textContent, never innerHTML. */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(state.token ? { authorization: `Bearer ${state.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401 && state.token) signOut();
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Something went wrong.'), { status: res.status, data });
  return data;
}

// ---------------- Views ----------------
function show(view) {
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== `view-${view}`;
  window.scrollTo({ top: 0 });
}

function updateNav() {
  $('#nav-account').textContent = state.token ? 'Account' : 'Sign in';
}

// ---------------- Ads ----------------
function renderAd(container, slotKey) {
  const ads = state.config?.ads;
  container.replaceChildren();
  if (ads?.provider === 'adsense' && ads.slots?.[slotKey]) {
    if (!document.querySelector('script[data-adsense]')) {
      const s = h('script', { async: true, src: `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ads.client)}`, crossorigin: 'anonymous', 'data-adsense': true });
      document.head.append(s);
    }
    container.append(h('ins', { class: 'adsbygoogle', style: 'display:block', 'data-ad-client': ads.client, 'data-ad-slot': ads.slots[slotKey], 'data-ad-format': 'auto', 'data-full-width-responsive': 'true' }));
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  } else {
    container.append(h('div', { class: 'ad-placeholder' }, h('span', { class: 'ad-label' }, 'Ad'), 'Your ad here — supports free kosher recipes'));
  }
}

// ---------------- Extraction ----------------
async function extract(url, text) {
  $('#extract-error').hidden = true;
  show('loading');
  try {
    const { recipe } = await api('/api/extract', { method: 'POST', body: { url, text } });
    state.recipe = recipe;
    store.set('kz.lastRecipe', recipe);
    history.replaceState(null, '', url ? `/?url=${encodeURIComponent(url)}` : '/');
    renderRecipe();
    show('recipe');
  } catch (err) {
    show('home');
    if (err.data?.needsText) {
      $('#text-fallback').hidden = false;
      $('#text-fallback-msg').textContent = err.message;
      $('#text-input').focus();
    } else {
      $('#extract-error').textContent = err.message;
      $('#extract-error').hidden = false;
    }
  }
}

// ---------------- Settings ----------------
function saveSettings() {
  store.set('kz.settings', state.settings);
  if (state.token) api('/api/me/settings', { method: 'PUT', body: state.settings }).catch(() => {});
}

function renderOptions(onChange) {
  const meal = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Make it' },
    MEAL_TYPES.map((m) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(state.settings.mealType === m.id),
      class: state.settings.mealType === m.id ? 'on' : '',
      onclick: () => { state.settings.mealType = m.id; saveSettings(); onChange(); },
    }, m.label)));

  const groups = new Map();
  for (const o of KOSHER_OPTIONS) {
    if (o.requires && !state.settings[o.requires]) continue;
    if (!groups.has(o.group)) groups.set(o.group, []);
    groups.get(o.group).push(o);
  }
  const toggles = [...groups.entries()].map(([group, opts]) => h('fieldset', { class: 'opt-group' },
    h('legend', {}, group),
    opts.map((o) => h('label', { class: 'toggle', title: o.help },
      h('input', { type: 'checkbox', checked: state.settings[o.id], onchange: (e) => { state.settings[o.id] = e.target.checked; saveSettings(); onChange(); } }),
      h('span', { class: 'switch', 'aria-hidden': 'true' }),
      h('span', { class: 'toggle-text' }, h('strong', {}, o.label), h('small', {}, o.help)),
    ))));

  state.optionsOpen ??= !store.get('kz.optionsSeen', false);
  return h('details', {
    class: 'card options',
    open: state.optionsOpen,
    ontoggle: (e) => { state.optionsOpen = e.target.open; store.set('kz.optionsSeen', true); },
  },
    h('summary', {}, h('span', {}, 'Kosher settings'), h('span', { class: 'summary-tags' }, activeOptionSummary())),
    h('p', { class: 'opt-heading' }, 'Make it'), meal, toggles);
}

function activeOptionSummary() {
  const on = KOSHER_OPTIONS.filter((o) => state.settings[o.id] && (!o.requires || state.settings[o.requires])).map((o) => o.label);
  return on.length ? on.join(' · ') : 'Standard kosher';
}

// ---------------- Recipe ----------------
const MEAL_BADGE = { meat: ['Fleishig', 'meat'], dairy: ['Milchig', 'dairy'], parve: ['Parve', 'parve'] };

function renderRecipe() {
  const root = $('#view-recipe');
  const result = kosherize(state.recipe, state.settings);
  const r = result.recipe;
  const [badgeText, badgeClass] = MEAL_BADGE[result.mealType];
  const src = state.recipe.source || {};

  const header = h('div', { class: 'recipe-head' },
    src.thumbnail ? h('img', { class: 'thumb', src: src.thumbnail, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
    h('div', {},
      h('span', { class: `badge ${badgeClass}` }, badgeText),
      h('h1', {}, r.title),
      r.description ? h('p', { class: 'muted' }, r.description) : null,
      h('p', { class: 'meta' },
        [r.servings, r.totalTime].filter(Boolean).join(' · '),
        src.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener' }, ` Watch original${src.author ? ` by ${src.author}` : ''} ↗`) : null)));

  const actions = h('div', { class: 'row actions' },
    h('button', { type: 'button', class: 'primary', onclick: saveRecipe, id: 'save-btn' }, state.token ? 'Save recipe' : 'Save (free account)'),
    h('button', { type: 'button', class: 'secondary', onclick: shareRecipe }, 'Share'),
    h('button', { type: 'button', class: 'secondary', onclick: () => window.print() }, 'Print'));

  const changes = result.changes.length || result.warnings.length
    ? h('div', { class: 'card changes' },
      h('h2', {}, 'What we changed'),
      result.changes.length ? h('ul', {}, result.changes.map((c) => h('li', {}, h('s', {}, c.from), ' → ', h('strong', {}, c.to), h('br'), h('small', {}, c.reason)))) : null,
      result.warnings.map((w) => h('p', { class: 'warning' }, w)))
    : h('div', { class: 'card changes ok' }, h('p', {}, 'No ingredient changes needed — just use kosher-certified products as labelled below.'));

  const ingredients = h('div', { class: 'card' },
    h('h2', {}, 'Ingredients'),
    h('ul', { class: 'ingredients' }, r.ingredients.map((i) => h('li', { class: i.changed ? 'changed' : '' },
      h('label', { class: 'check' },
        h('input', { type: 'checkbox' }),
        h('span', {},
          h('span', { class: 'qty' }, [i.quantity, i.unit].filter(Boolean).join(' ')), ' ',
          h('span', { class: 'name' }, i.name),
          i.notes ? h('span', { class: 'muted' }, `, ${i.notes}`) : null,
          i.estimated ? h('span', { class: 'est', title: 'Amount estimated from the video' }, ' ≈') : null)),
      i.changed ? h('div', { class: 'was' }, 'instead of ', h('s', {}, i.original)) : null,
      i.labels.length ? h('div', { class: 'labels' }, i.labels.map((l) => h('span', { class: 'label' }, l))) : null,
      i.kashrusNotes.map((n) => h('p', { class: 'ing-note' }, n))))));

  const inlineAd = h('div', { class: 'ad ad-inline', 'aria-label': 'Advertisement' });

  const steps = h('div', { class: 'card' },
    h('h2', {}, 'Instructions'),
    h('ol', { class: 'steps' }, r.steps.map((s) => h('li', {}, s))));

  const tips = (r.tips || []).length ? h('div', { class: 'card' }, h('h2', {}, 'Tips'), h('ul', {}, r.tips.map((t) => h('li', {}, t)))) : null;
  const notes = h('div', { class: 'card notes' }, h('h2', {}, 'Kashrus notes'), h('ul', {}, result.notes.map((n) => h('li', {}, n))));

  root.replaceChildren(
    h('button', { type: 'button', class: 'link back', onclick: () => { history.replaceState(null, '', '/'); show('home'); } }, '← New recipe'),
    header, actions, renderOptions(renderRecipe), changes, ingredients, inlineAd, steps, tips, notes);
  renderAd(inlineAd, 'inline');
}

async function saveRecipe() {
  if (!state.token) {
    openAccount('Create a free account to save recipes');
    return;
  }
  const btn = $('#save-btn');
  btn.disabled = true;
  try {
    await api('/api/me/recipes', { method: 'POST', body: { recipe: state.recipe, settings: state.settings } });
    btn.textContent = 'Saved ✓';
  } catch (err) {
    btn.disabled = false;
    alert(err.message);
  }
}

async function shareRecipe() {
  const url = `${location.origin}/?url=${encodeURIComponent(state.recipe.source?.url || '')}`;
  if (navigator.share) navigator.share({ title: state.recipe.title, url }).catch(() => {});
  else { await navigator.clipboard.writeText(url); alert('Link copied'); }
}

// ---------------- Saved ----------------
async function renderSaved() {
  const root = $('#view-saved');
  show('saved');
  if (!state.token) {
    root.replaceChildren(h('div', { class: 'card center' },
      h('h1', {}, 'Saved recipes'),
      h('p', {}, 'Create a free account to save recipes and keep your kosher settings on every device.'),
      h('button', { type: 'button', class: 'primary', onclick: () => openAccount() }, 'Sign in or create account')));
    return;
  }
  root.replaceChildren(h('p', { class: 'center' }, 'Loading…'));
  try {
    const items = await api('/api/me/recipes');
    root.replaceChildren(h('h1', {}, 'Saved recipes'),
      items.length ? h('ul', { class: 'saved-list' }, items.map((it) => h('li', { class: 'card saved-item' },
        it.recipe.source?.thumbnail ? h('img', { src: it.recipe.source.thumbnail, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
        h('button', { type: 'button', class: 'link saved-title', onclick: () => { state.recipe = it.recipe; renderRecipe(); show('recipe'); } }, it.title),
        h('button', { type: 'button', class: 'link danger', 'aria-label': `Delete ${it.title}`, onclick: async () => { await api(`/api/me/recipes/${it.id}`, { method: 'DELETE' }); renderSaved(); } }, 'Delete'))))
        : h('p', { class: 'muted' }, 'Nothing saved yet.'));
  } catch (err) {
    root.replaceChildren(h('p', { class: 'error' }, err.message));
  }
}

// ---------------- Account ----------------
function openAccount(title) {
  const dlg = $('#account-dialog');
  $('#account-form').hidden = !!state.token;
  $('#account-signed-in').hidden = !state.token;
  $('#account-email').textContent = state.email || '';
  $('#account-title').textContent = title || 'Save recipes & settings';
  $('#account-error').hidden = true;
  dlg.showModal();
}

function signIn({ token, email, settings }, merge) {
  state.token = token;
  state.email = email;
  store.set('kz.token', token);
  store.set('kz.email', email);
  if (settings && !merge) state.settings = { ...DEFAULT_SETTINGS, ...settings };
  store.set('kz.settings', state.settings);
  updateNav();
  if (state.recipe && !$('#view-recipe').hidden) renderRecipe();
}

function signOut() {
  state.token = null;
  state.email = null;
  store.del('kz.token');
  store.del('kz.email');
  updateNav();
}

function wireAccount() {
  const form = $('#account-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mode = e.submitter?.value || 'login';
    const body = { email: form.email.value, password: form.password.value, settings: state.settings };
    try {
      const data = await api(`/api/auth/${mode}`, { method: 'POST', body });
      // New accounts keep the settings chosen before signing up.
      signIn(data, mode === 'signup');
      $('#account-dialog').close();
      form.reset();
    } catch (err) {
      $('#account-error').textContent = err.message;
      $('#account-error').hidden = false;
    }
  });
  $('#account-close').addEventListener('click', () => $('#account-dialog').close());
  $('#account-close-2').addEventListener('click', () => $('#account-dialog').close());
  $('#signout-btn').addEventListener('click', () => { signOut(); $('#account-dialog').close(); });
  $('#delete-account-btn').addEventListener('click', async () => {
    if (!confirm('Delete your account and all saved recipes? This cannot be undone.')) return;
    await api('/api/me', { method: 'DELETE' });
    signOut();
    $('#account-dialog').close();
  });
}

// ---------------- Boot ----------------
async function boot() {
  wireAccount();
  updateNav();
  $('#nav-account').addEventListener('click', () => openAccount());
  $('#nav-saved').addEventListener('click', renderSaved);

  if (navigator.clipboard?.readText) {
    $('#paste-btn').hidden = false;
    $('#paste-btn').addEventListener('click', async () => {
      try { $('#url-input').value = (await navigator.clipboard.readText()).trim(); } catch { /* permission denied */ }
    });
  }

  $('#extract-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#text-fallback').hidden ? '' : $('#text-input').value.trim();
    extract($('#url-input').value.trim(), text);
  });
  // Allow submitting pasted text with no link.
  $('#url-input').addEventListener('input', () => { $('#url-input').required = $('#text-fallback').hidden; });

  state.config = await api('/api/config').catch(() => ({ ads: { provider: 'house' } }));
  renderAd($('#ad-top'), 'top');

  if (state.token) {
    api('/api/me').then((me) => signIn({ token: state.token, ...me })).catch(() => {});
  }

  // Links shared to /?url=..., /share?url=... or /share?text=... (share sheets, iOS Shortcut).
  const params = new URLSearchParams(location.search);
  const shared = params.get('url') || params.get('text') || params.get('link');
  if (shared) {
    $('#url-input').value = shared;
    extract(shared);
  }

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

boot();
