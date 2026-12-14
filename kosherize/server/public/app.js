import { kosherize, KOSHER_OPTIONS, MEAL_TYPES, MEAL_NAMES, DEFAULT_SETTINGS } from '/shared/kosher.js';
import { icon } from '/icons.js';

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

/** A spice-coloured tile holding the icon for a kind of ingredient. */
function catTile(category = 'other') {
  return h('span', { class: `cat cat-${category}` }, ico(category));
}

/** A Lucide icon from the app's own static set (never user content). */
function ico(name, size) {
  const span = h('span', { class: 'ico', 'aria-hidden': 'true' });
  span.innerHTML = icon(name, size);
  return span.firstElementChild;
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

function goHome() {
  history.replaceState(null, '', '/');
  show('home');
}

function updateNav() {
  $('#nav-account').textContent = state.token ? 'Account' : 'Sign in';
}

// ---------------- Hero sheet (the rules engine on a sample) ----------------
const SAMPLE = {
  title: 'Chicken with olives and bacon',
  ingredients: [
    { name: 'chicken thighs', quantity: '8' },
    { name: 'bacon', quantity: '4', unit: 'slices' },
    { name: 'butter', quantity: '2', unit: 'tbsp' },
    { name: 'green olives', quantity: '1', unit: 'cup' },
    { name: 'white wine', quantity: '1/2', unit: 'cup' },
  ],
  steps: [],
};
const MEAL_FOOT = {
  meat: 'Basari. Wait six hours before dairy.',
  dairy: 'Chalavi. The chicken and bacon become parve stand-ins.',
  parve: 'Parve. Serve it with meat or dairy.',
};

function renderHeroSheet(mealType) {
  const list = $('#hero-list');
  if (!list) return;
  const result = kosherize(SAMPLE, { ...DEFAULT_SETTINGS, mealType });
  list.replaceChildren(...result.recipe.ingredients.map((i) => h('li', { class: i.changed ? 'swap' : '' },
    catTile(i.category),
    h('span', { class: 'sheet-qty' }, [i.quantity, i.unit].filter(Boolean).join(' ')),
    h('span', { class: 'sheet-name' }, i.changed ? [h('s', {}, i.original), ' ', h('b', {}, i.shortName || i.name)] : i.name),
    i.labels[0] ? h('span', { class: `chip${i.labels[0].includes('Beit Yosef') && i.changed ? ' chip-accent' : ''}` }, i.labels[0]) : null)));
  $('#hero-foot').textContent = MEAL_FOOT[result.mealType];
}

function wireHeroSheet() {
  const meal = $('#hero-meal');
  if (!meal) return;
  let current = 'meat';
  const seg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Try it as' });
  const draw = () => seg.replaceChildren(...['meat', 'dairy', 'parve'].map((id) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(current === id),
    onclick: () => { current = id; draw(); renderHeroSheet(id); },
  }, MEAL_NAMES[id])));
  draw();
  meal.replaceChildren(seg);
  meal.hidden = false;
  renderHeroSheet(current);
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
    container.append(h('div', { class: 'ad-placeholder' }, h('span', { class: 'ad-label' }, 'Ad'), 'Ads keep Kosherize free.'));
  }
}

// ---------------- Extraction ----------------
async function extract(url, text) {
  $('#extract-error').hidden = true;
  $('#extract-btn').disabled = true;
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
  } finally {
    $('#extract-btn').disabled = false;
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
    opts.map((o) => h('label', { class: 'toggle' },
      h('input', { type: 'checkbox', checked: state.settings[o.id], onchange: (e) => { state.settings[o.id] = e.target.checked; saveSettings(); onChange(); } }),
      h('span', { class: 'switch', 'aria-hidden': 'true' }),
      h('span', { class: 'toggle-text' }, h('strong', {}, o.label), h('small', {}, o.help)),
    ))));

  state.optionsOpen ??= !store.get('kz.optionsSeen', false);
  return h('details', {
    class: 'options',
    open: state.optionsOpen,
    ontoggle: (e) => { state.optionsOpen = e.target.open; store.set('kz.optionsSeen', true); },
  },
    h('summary', {}, h('span', {}, 'Kashrut settings'), h('span', { class: 'summary-tags' }, activeOptionSummary())),
    h('div', { class: 'opt-group' }, h('p', { class: 'hint' }, 'Make it'), meal),
    h('div', { class: 'opt-grid' }, toggles));
}

function activeOptionSummary() {
  const on = KOSHER_OPTIONS.filter((o) => state.settings[o.id] && (!o.requires || state.settings[o.requires])).map((o) => o.label);
  return on.length ? on.join(', ') : 'Standard kashrut';
}

// ---------------- Recipe ----------------
function renderRecipe() {
  const root = $('#view-recipe');
  const result = kosherize(state.recipe, state.settings);
  const r = result.recipe;
  const src = state.recipe.source || {};

  const header = h('header', { class: 'recipe-head' },
    h('div', {},
      h('span', { class: `meal-badge meal-${result.mealType}` }, MEAL_NAMES[result.mealType]),
      h('h1', {}, r.title),
      r.description ? h('p', { class: 'recipe-desc' }, r.description) : null,
      h('p', { class: 'recipe-meta' },
        r.servings ? h('span', {}, /serv|people|portion/i.test(r.servings) ? r.servings : `Serves ${r.servings}`) : null,
        r.totalTime ? h('span', {}, r.totalTime) : null,
        src.url ? h('a', { href: src.url, target: '_blank', rel: 'noopener' }, `Watch the original${src.author ? ` by ${src.author}` : ''}`) : null)),
    src.thumbnail ? h('img', { class: 'thumb', src: src.thumbnail, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null);

  const actions = h('div', { class: 'recipe-actions' },
    h('button', { type: 'button', class: 'button button-primary', onclick: saveRecipe, id: 'save-btn' }, ico('bookmark'), state.token ? 'Save recipe' : 'Save with a free account'),
    h('button', { type: 'button', class: 'button button-outline', onclick: shareRecipe }, ico('share'), 'Share'),
    h('button', { type: 'button', class: 'button button-outline', onclick: () => window.print() }, ico('print'), 'Print'));

  const changes = result.changes.length || result.warnings.length
    ? h('section', { class: 'note-card changes', 'aria-label': 'What we changed' },
      h('h2', {}, 'What we changed'),
      result.changes.length ? h('ul', {}, result.changes.map((c) => h('li', { class: 'change' },
        h('span', {}, h('s', {}, c.from)),
        h('strong', {}, c.to),
        h('small', {}, c.reason)))) : null,
      result.warnings.map((w) => h('p', { class: 'warning' }, w)))
    : h('section', { class: 'note-card changes' }, h('p', {}, 'Nothing to swap. Buy each product with a hechsher, as marked.'));

  const ingredients = h('section', { class: 'recipe-block' },
    h('h2', {}, 'Ingredients'),
    h('ul', { class: 'ingredients' }, r.ingredients.map((i) => h('li', { class: i.changed ? 'changed' : '' },
      catTile(i.category || 'other'),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox' }),
        h('span', {},
          h('span', { class: 'qty' }, [i.quantity, i.unit].filter(Boolean).join(' ')), ' ',
          h('span', { class: 'name' }, i.name),
          i.notes ? h('span', { class: 'muted' }, `, ${i.notes}`) : null,
          i.estimated ? h('span', { class: 'muted', title: 'Amount estimated from the video' }, ' (about)') : null)),
      i.changed ? h('div', { class: 'was' }, 'instead of ', h('s', {}, i.original)) : null,
      i.labels.length ? h('div', { class: 'labels' }, i.labels.map((l) => h('span', { class: 'chip' }, l))) : null,
      (i.kashrutNotes || []).map((n) => h('p', { class: 'ing-note' }, n))))));

  const inlineAd = h('div', { class: 'ad ad-inline', 'aria-label': 'Advertisement' });

  const steps = h('section', { class: 'recipe-block' },
    h('h2', {}, 'Instructions'),
    h('ol', { class: 'steps' }, r.steps.map((s) => h('li', {}, h('span', {}, s)))));

  const tips = (r.tips || []).length ? h('section', { class: 'recipe-block tips' }, h('h2', {}, 'Tips'), h('ul', {}, r.tips.map((t) => h('li', {}, t)))) : null;
  const notes = h('section', { class: 'recipe-block notes' }, h('h2', {}, 'Kashrut notes'), h('ul', {}, result.notes.map((n) => h('li', {}, n))));

  root.replaceChildren(
    h('article', { class: 'page recipe' },
      h('button', { type: 'button', class: 'text-button', onclick: goHome }, ico('back', 18), 'New recipe'),
      header, actions, renderOptions(renderRecipe),
      h('div', { class: 'recipe-body' },
        h('div', { class: 'recipe-side' }, ingredients, changes),
        h('div', { class: 'recipe-main' }, steps, tips, inlineAd, notes))));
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
    btn.replaceChildren(ico('check'), 'Saved');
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
    root.replaceChildren(h('div', { class: 'page saved' }, h('div', { class: 'saved-empty' },
      h('h1', {}, 'Saved recipes'),
      h('p', {}, 'Create a free account to save recipes and keep your kashrut settings on every device.'),
      h('button', { type: 'button', class: 'button button-primary', onclick: () => openAccount() }, ico('user'), 'Sign in or create an account'))));
    return;
  }
  root.replaceChildren(h('div', { class: 'page saved' }, h('p', { class: 'muted' }, 'Loading your recipes')));
  try {
    const items = await api('/api/me/recipes');
    root.replaceChildren(h('div', { class: 'page saved' },
      h('h1', {}, 'Saved recipes'),
      items.length ? h('ul', { class: 'saved-list' }, items.map((it) => h('li', { class: 'saved-item' },
        it.recipe.source?.thumbnail ? h('img', { src: it.recipe.source.thumbnail, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
        h('button', { type: 'button', class: 'saved-title', onclick: () => { state.recipe = it.recipe; renderRecipe(); show('recipe'); } }, it.title),
        h('button', { type: 'button', class: 'text-button', 'aria-label': `Delete ${it.title}`, onclick: async () => { await api(`/api/me/recipes/${it.id}`, { method: 'DELETE' }); renderSaved(); } }, 'Delete'))))
        : h('div', { class: 'saved-empty' },
          h('p', { class: 'muted' }, 'Nothing saved yet. Paste a video link to start.'),
          h('button', { type: 'button', class: 'button button-outline', onclick: goHome }, ico('paste'), 'Paste a link'))));
  } catch (err) {
    root.replaceChildren(h('div', { class: 'page saved' }, h('p', { class: 'error' }, err.message)));
  }
}

// ---------------- Account ----------------
function openAccount(title) {
  const dlg = $('#account-dialog');
  $('#account-form').hidden = !!state.token;
  $('#account-signed-in').hidden = !state.token;
  $('#account-email').textContent = state.email || '';
  $('#account-title').textContent = title || 'Save recipes and settings';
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

// ---------------- The paste bar ----------------
const URL_RE = /https?:\/\/\S+/i;

function wirePasteBar() {
  const input = $('#url-input');
  const btn = $('#extract-btn');
  const canRead = !!navigator.clipboard?.readText;
  // Empty bar: the button pastes from the clipboard and goes. With a link in it: the button goes.
  const label = () => { btn.textContent = !input.value.trim() && canRead ? 'Paste link' : 'Make it kasher'; };
  label();
  input.addEventListener('input', label);

  // Pasting a link starts straight away; nothing else to tap.
  input.addEventListener('paste', (e) => {
    const pasted = e.clipboardData?.getData('text') || '';
    const m = pasted.match(URL_RE);
    if (!m) return;
    e.preventDefault();
    input.value = m[0];
    label();
    extract(m[0], '');
  });

  $('#extract-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('#text-fallback').hidden ? '' : $('#text-input').value.trim();
    let url = input.value.trim();
    if (!url && !text && canRead) {
      try { url = ((await navigator.clipboard.readText()).match(URL_RE) || [''])[0]; } catch { /* permission denied */ }
      input.value = url;
      label();
    }
    if (!url && !text) {
      $('#extract-error').textContent = 'Copy the link from the video’s Share menu, then paste it here.';
      $('#extract-error').hidden = false;
      input.focus();
      return;
    }
    extract(url, text);
  });
}

// ---------------- Boot ----------------
async function boot() {
  wireAccount();
  wireHeroSheet();
  updateNav();
  $('#nav-account').addEventListener('click', () => openAccount());
  $('#nav-saved').addEventListener('click', renderSaved);
  // The nav's paste bar and the closing link both lead back to the form.
  for (const a of document.querySelectorAll('a[href="#url-input"]')) {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      if ($('#view-home').hidden) goHome();
      $('#url-input').focus();
      $('#url-input').scrollIntoView({ block: 'center' });
    });
  }

  wirePasteBar();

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
