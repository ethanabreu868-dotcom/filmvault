/*
 * app.js — everything FilmVault does in the browser.
 *
 *  1. Storage   – saves/loads your vault in localStorage
 *  2. Helpers   – small utility functions
 *  3. Discover  – browse lists + search, 20 movies per page with infinite
 *                 scroll; asks OUR /api/tmdb function (never TMDB directly)
 *  4. Vault     – the poster grid with locked/unlocked movies
 *  5. Dialogs   – "Have you watched it?" and the rating/review editor
 *  6. Watched   – the "My watched" list, sorting and stats
 *  7. Tabs & theme
 *  8. Start-up
 *
 * A saved movie looks like this:
 *  { id, title, year, posterPath, overview,
 *    status: 'locked' | 'watched',
 *    rating: 0-5 (0 = not rated), review, watchedDate: 'YYYY-MM-DD',
 *    addedAt, watchedAt }   // timestamps in milliseconds
 */
'use strict';

/* =========================================================
 * 1. Storage
 * ========================================================= */
const STORAGE_KEY = 'filmvault.v1';
const THEME_KEY = 'filmvault.theme';
const SORT_KEY = 'filmvault.sort';

let movies = loadMovies(); // object: { [movieId]: movie }

function loadMovies() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return saved && saved.movies && typeof saved.movies === 'object' ? saved.movies : {};
  } catch (e) {
    return {};
  }
}

function saveMovies() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, movies }));
  } catch (e) {
    showToast("Couldn't save. Your browser storage may be full or turned off.");
  }
}

/* =========================================================
 * 2. Helpers
 * ========================================================= */
const $ = (selector) => document.querySelector(selector);
const POSTER_BASE = 'https://image.tmdb.org/t/p/';

const LOCK_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></g></svg>';

// Makes user text safe to put inside HTML (so a review can't break the page).
function escapeHTML(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function posterHTML(movie, size) {
  const path = movie.posterPath || movie.poster_path;
  if (!path) return `<span class="no-poster">${escapeHTML(movie.title)}</span>`;
  return `<img src="${POSTER_BASE}${size || 'w342'}${escapeHTML(path)}" alt="" loading="lazy">`;
}

// A drawn star icon. Filled stars use the text color; empty ones are thin outlines.
const STAR_SVG =
  '<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" stroke-linejoin="round"/></svg>';

function starsHTML(rating) {
  let html = `<span class="stars" role="img" aria-label="${rating ? rating + ' out of 5 stars' : 'Not rated'}">`;
  for (let i = 1; i <= 5; i++) html += `<span class="${i <= rating ? 'on' : ''}">${STAR_SVG}</span>`;
  return html + '</span>';
}

// --- Toast: a small message at the bottom of the screen, with an optional action ---
let toastTimer = null;
function showToast(text, action) {
  const toast = $('#toast');
  const btn = $('#toast-action');
  $('#toast-text').textContent = text;
  btn.hidden = !action;
  btn.onclick = null;
  if (action) {
    btn.textContent = action.label;
    btn.onclick = () => { hideToast(); action.run(); };
  }
  toast.hidden = false;
  requestAnimationFrame(() => toast.classList.add('is-visible'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 6000 : 3000);
}
function hideToast() {
  const toast = $('#toast');
  toast.classList.remove('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 200);
}

// Today's date as 'YYYY-MM-DD' in your local time zone.
function todayISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/* =========================================================
 * 3. Discover: browse lists + search, 20 movies per page
 * ========================================================= */
const LIST_NAMES = {
  trending: 'Trending this week',
  popular: 'Popular',
  top_rated: 'Top rated of all time',
  now_playing: 'In theaters',
  upcoming: 'Upcoming',
};

// Everything about what the Discover tab is showing right now.
const browse = {
  mode: 'list',      // 'list' (browsing) or 'search'
  list: 'trending',  // which list when browsing
  query: '',         // what you searched for
  page: 0,           // last page loaded
  totalPages: 1,
  results: [],       // every movie shown so far
  loading: false,
  run: 0,            // ignores slow, outdated responses if you switch quickly
};
let scrollObserver = null; // set up in init() for infinite scroll

// After a page loads, check again: if the bottom of the list is still on
// screen (big monitors), this loads the next page too.
function recheckScroll() {
  if (!scrollObserver) return;
  scrollObserver.unobserve($('.load-more-wrap'));
  scrollObserver.observe($('.load-more-wrap'));
}

// Asks our /api/tmdb function for one page of movies.
async function fetchMovies(params) {
  let res;
  try {
    res = await fetch('/api/tmdb?' + new URLSearchParams(params));
  } catch (e) {
    throw new Error("Couldn't load movies. Check your internet connection and try again.");
  }
  let data = {};
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok) {
    // The server's own message explains setup problems (like a missing token).
    throw new Error(data.error || `Couldn't load movies right now (error ${res.status}). Try again in a moment.`);
  }
  return data;
}

// Loads the next page. With reset = true, starts over from page 1.
async function loadPage(reset) {
  if (reset) {
    browse.run++;
    browse.page = 0;
    browse.totalPages = 1;
    browse.results = [];
    $('#results-grid').innerHTML = '';
  } else if (browse.loading || browse.page >= browse.totalPages) {
    return;
  }

  const run = browse.run;
  let loaded = false;
  browse.loading = true;
  updateLoadMore();
  if (!browse.results.length) $('#results-status').textContent = 'Loading…';

  const params = browse.mode === 'search'
    ? { query: browse.query, page: browse.page + 1 }
    : { list: browse.list, page: browse.page + 1 };

  try {
    const data = await fetchMovies(params);
    if (run !== browse.run) return;

    // TMDB lists sometimes repeat a movie on two pages; skip repeats.
    const seen = new Set(browse.results.map((m) => m.id));
    const fresh = (data.results || []).filter((m) => !seen.has(m.id));
    browse.results.push(...fresh);
    browse.page = data.page || browse.page + 1;
    browse.totalPages = data.total_pages || 1;

    $('#results-grid').insertAdjacentHTML('beforeend', fresh.map(resultCardHTML).join(''));

    if (!browse.results.length) {
      $('#results-status').textContent = browse.mode === 'search'
        ? 'No movies found. Try a different title.'
        : 'Nothing in this list right now.';
    } else if (browse.mode === 'search') {
      const total = data.total_results || browse.results.length;
      $('#results-status').textContent = `${total.toLocaleString()} ${total === 1 ? 'movie' : 'movies'} found`;
    } else {
      $('#results-status').textContent = '';
    }
    loaded = true;
  } catch (err) {
    if (run !== browse.run) return;
    // Show what went wrong plus a Retry button that tries the same page again.
    const status = $('#results-status');
    status.textContent = err.message + ' ';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'link-btn';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => loadPage(!browse.results.length));
    status.appendChild(retry);
  } finally {
    if (run === browse.run) {
      browse.loading = false;
      updateLoadMore();
      if (loaded) recheckScroll();
    }
  }
}

function updateLoadMore() {
  const btn = $('#load-more');
  btn.hidden = !browse.results.length || browse.page >= browse.totalPages;
  btn.disabled = browse.loading;
  btn.textContent = browse.loading ? 'Loading…' : 'Load more';
}

function resultCardHTML(m) {
  const year = (m.release_date || '').slice(0, 4);
  return `
    <article class="result">
      <span class="poster">${posterHTML(m, 'w342')}</span>
      <div class="card-body">
        <span class="card-title">${escapeHTML(m.title)}</span>
        <span class="card-meta">${escapeHTML(year || 'Unknown year')}</span>
      </div>
      ${addButtonHTML(m.id)}
    </article>`;
}

function addButtonHTML(id) {
  const inVault = Boolean(movies[id]);
  return `<button type="button" class="btn btn-small ${inVault ? '' : 'btn-solid'}" data-add="${id}" ${inVault ? 'disabled' : ''}>${inVault ? 'In vault' : 'Add to vault'}</button>`;
}

// After the vault changes, update every "Add to vault" button without reloading posters.
function refreshAddButtons() {
  document.querySelectorAll('#results-grid [data-add]').forEach((btn) => {
    btn.outerHTML = addButtonHTML(btn.dataset.add);
  });
}

function showList(list) {
  browse.mode = 'list';
  browse.list = LIST_NAMES[list] ? list : 'trending';
  document.querySelectorAll('.chip').forEach((chip) => {
    chip.classList.toggle('is-active', chip.dataset.list === browse.list);
  });
  $('#results-title').textContent = LIST_NAMES[browse.list];
  $('#list-chips').hidden = false;
  $('#clear-search').hidden = true;
  loadPage(true);
}

function handleSearch(event) {
  event.preventDefault();
  const query = $('#search-input').value.trim();
  if (!query) return showList(browse.list);
  browse.mode = 'search';
  browse.query = query;
  $('#results-title').textContent = `Results for “${query}”`;
  $('#list-chips').hidden = true;
  $('#clear-search').hidden = false;
  loadPage(true);
}

function clearSearch() {
  $('#search-input').value = '';
  showList(browse.list);
  $('#search-input').focus();
}

function addToVault(result) {
  if (movies[result.id]) return;
  movies[result.id] = {
    id: result.id,
    title: result.title,
    year: (result.release_date || '').slice(0, 4),
    posterPath: result.poster_path || '',
    overview: result.overview || '',
    status: 'locked',
    rating: 0,
    review: '',
    watchedDate: '',
    addedAt: Date.now(),
    watchedAt: null,
  };
  saveMovies();
  renderAll();
  bumpVaultCount();
  showToast(`“${result.title}” is locked in your vault`, {
    label: 'View vault',
    run: () => showView('vault'),
  });
}

// A quick pulse on the Vault tab's number, so you see where the movie went.
function bumpVaultCount() {
  const count = $('#vault-count');
  count.classList.remove('bump');
  void count.offsetWidth; // restart the animation
  count.classList.add('bump');
}

/* =========================================================
 * 4. Vault grid
 * ========================================================= */
function renderVault() {
  const list = Object.values(movies).sort((a, b) => b.addedAt - a.addedAt);
  const lockedCount = list.filter((m) => m.status !== 'watched').length;

  $('#vault-empty').hidden = list.length > 0;
  $('#vault-hint').hidden = list.length === 0;
  $('#vault-summary').textContent = list.length
    ? `${lockedCount} locked · ${list.length - lockedCount} watched`
    : '';

  $('#vault-grid').innerHTML = list.map((m) => {
    const locked = m.status !== 'watched';
    const meta = locked
      ? `${escapeHTML(m.year || '—')} · Locked`
      : (m.rating ? starsHTML(m.rating) : `${escapeHTML(m.year || '—')} · Not rated`);
    return `
      <button type="button" class="movie-card ${locked ? 'is-locked' : ''}" data-id="${m.id}">
        <span class="poster">
          ${posterHTML(m, 'w342')}
          ${locked ? `<span class="lock">${LOCK_ICON}</span>` : ''}
        </span>
        <span class="card-body">
          <span class="card-title">${escapeHTML(m.title)}</span>
          <span class="card-meta">${meta}</span>
        </span>
      </button>`;
  }).join('');
}

function openMovie(id) {
  const movie = movies[id];
  if (!movie) return;
  if (movie.status === 'watched') openEditor(id);
  else openUnlock(id);
}

// Removes right away, with an Undo button in a toast (safer than an "Are you sure?" box).
function removeMovie(id) {
  const movie = movies[id];
  if (!movie) return false;
  delete movies[id];
  saveMovies();
  renderAll();
  showToast(`Removed “${movie.title}”`, {
    label: 'Undo',
    run: () => { movies[movie.id] = movie; saveMovies(); renderAll(); },
  });
  return true;
}

/* =========================================================
 * 5. Dialogs
 * ========================================================= */
let activeId = null;   // which movie a dialog is showing
let draftRating = 0;   // star rating while the editor is open

// --- "Have you watched it?" ---
function openUnlock(id) {
  const movie = movies[id];
  activeId = id;
  $('#unlock-title').textContent = movie.title;
  $('#unlock-poster').innerHTML = posterHTML(movie, 'w185') + `<span class="lock">${LOCK_ICON}</span>`;
  $('#unlock-dialog').dataset.movieId = id;
  $('#unlock-dialog').returnValue = '';
  $('#unlock-dialog').showModal();
}

// "Yes" doesn't unlock yet: it opens the editor in unlock mode, and the
// movie only becomes watched when you press Save. Cancel keeps it locked.
function handleUnlockClose() {
  const movie = movies[$('#unlock-dialog').dataset.movieId];
  if (!movie || $('#unlock-dialog').returnValue !== 'yes') return;
  openEditor(movie.id, true);
}

// --- Rating / review editor ---
let editorStart = null;   // the values when the editor opened, to spot unsaved changes

function buildStarInput() {
  let html = '';
  for (let i = 1; i <= 5; i++) {
    html += `<button type="button" class="star-btn" data-value="${i}" aria-label="${plural(i, 'star')}">${STAR_SVG}</button>`;
  }
  $('#md-stars').innerHTML = html;
}

function paintStars() {
  document.querySelectorAll('#md-stars .star-btn').forEach((btn) => {
    const value = Number(btn.dataset.value);
    btn.classList.toggle('on', value <= draftRating);
    btn.setAttribute('aria-pressed', String(value === draftRating));
  });
  $('#md-rating-text').textContent = draftRating ? `${draftRating} / 5` : 'Not rated';
  $('#md-clear-rating').hidden = !draftRating;
}

function editorValues() {
  return { rating: draftRating, review: $('#md-review').value.trim(), date: $('#md-date').value };
}

function editorIsDirty() {
  if (!editorStart) return false;
  const now = editorValues();
  return now.rating !== editorStart.rating || now.review !== editorStart.review || now.date !== editorStart.date;
}

function openEditor(id, unlocking) {
  const movie = movies[id];
  const dialog = $('#movie-dialog');
  activeId = id;
  dialog.dataset.movieId = id;
  dialog.dataset.unlocking = unlocking ? '1' : '';
  dialog.classList.toggle('is-unlocking', Boolean(unlocking));

  $('#md-poster').innerHTML = posterHTML(movie, 'w342');
  $('#md-title').textContent = movie.title;
  $('#md-meta').textContent = unlocking ? `${movie.year ? movie.year + ' · ' : ''}Rate it to finish unlocking` : (movie.year || '');
  draftRating = movie.rating || 0;
  paintStars();
  $('#md-date').value = movie.watchedDate || (unlocking ? todayISO() : '');
  $('#md-date').max = todayISO();
  $('#md-review').value = movie.review || '';
  $('#md-relock').hidden = Boolean(unlocking);
  $('#md-remove').hidden = Boolean(unlocking);
  $('#md-save').textContent = unlocking ? 'Unlock' : 'Save';
  showDiscardBar(false);
  editorStart = editorValues();

  dialog.returnValue = '';
  dialog.showModal();
}

function handleEditorClose() {
  const dialog = $('#movie-dialog');
  const movie = movies[dialog.dataset.movieId];
  editorStart = null;
  if (!movie || dialog.returnValue !== 'save') return;
  const unlocking = dialog.dataset.unlocking === '1';
  if (unlocking) {
    movie.status = 'watched';
    movie.watchedAt = Date.now();
  }
  movie.rating = draftRating;
  movie.review = $('#md-review').value.trim();
  movie.watchedDate = $('#md-date').value;
  saveMovies();
  renderAll();
  showToast(unlocking ? `Unlocked “${movie.title}”` : 'Saved');
}

// Re-lock keeps the rating and review, so unlocking again brings them back.
function relockActive() {
  const movie = movies[activeId];
  if (!movie) return;
  movie.status = 'locked';
  saveMovies();
  renderAll();
  $('#movie-dialog').close('relock');
  showToast(`Re-locked “${movie.title}”. Your rating and review are kept.`);
}

// Close the editor, but ask first if something was changed.
function requestEditorClose() {
  if (editorIsDirty()) showDiscardBar(true);
  else $('#movie-dialog').close('cancel');
}

function showDiscardBar(show) {
  $('#md-discard').hidden = !show;
  $('#md-actions').hidden = show;
  if (show) $('#md-keep').focus();
}

// Clicking the dark area outside a dialog closes it (the editor asks first if you changed something).
function closeOnBackdrop(event) {
  if (event.target !== event.currentTarget) return;
  if (event.currentTarget.id === 'movie-dialog') requestEditorClose();
  else event.currentTarget.close('cancel');
}

/* =========================================================
 * 6. My watched: list, sorting, stats
 * ========================================================= */
const byRecent = (a, b) =>
  (b.watchedDate || '').localeCompare(a.watchedDate || '') || (b.watchedAt || 0) - (a.watchedAt || 0);

const SORTERS = {
  recent: byRecent,
  rating: (a, b) => (b.rating || 0) - (a.rating || 0) || byRecent(a, b),
  title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }),
};

function watchedMovies() {
  return Object.values(movies).filter((m) => m.status === 'watched');
}

function renderWatched() {
  const sortBy = $('#sort-select').value;
  const list = watchedMovies().sort(SORTERS[sortBy] || byRecent);

  $('#watched-empty').hidden = list.length > 0;
  $('#watched-list').innerHTML = list.map((m) => `
    <li>
      <button type="button" class="watched-item" data-id="${m.id}">
        <span class="poster">${posterHTML(m, 'w185')}</span>
        <span class="watched-main">
          <span class="watched-top">
            <span class="watched-title">${escapeHTML(m.title)}<span class="year">${escapeHTML(m.year)}</span></span>
            ${starsHTML(m.rating || 0)}
          </span>
          <span class="watched-date">${m.watchedDate ? 'Watched ' + escapeHTML(formatDate(m.watchedDate)) : 'Date not set'}</span>
          <span class="watched-review ${m.review ? '' : 'is-empty'}">${m.review ? escapeHTML(m.review) : 'No review yet.'}</span>
        </span>
      </button>
    </li>`).join('');

  renderStats();
}

function renderStats() {
  const list = watchedMovies();
  const rated = list.filter((m) => m.rating > 0);

  $('#stat-total').textContent = list.length;

  if (rated.length) {
    const avg = rated.reduce((sum, m) => sum + m.rating, 0) / rated.length;
    $('#stat-avg').textContent = avg.toFixed(1);
    $('#stat-avg-sub').textContent = `out of 5 · from ${plural(rated.length, 'rating')}`;

    const top = rated.slice().sort(SORTERS.rating)[0];
    $('#stat-top').textContent = top.title;
    $('#stat-top').title = top.title;
    $('#stat-top-sub').innerHTML = starsHTML(top.rating);
  } else {
    $('#stat-avg').textContent = '—';
    $('#stat-avg-sub').textContent = list.length ? 'No ratings yet' : '';
    $('#stat-top').textContent = '—';
    $('#stat-top').title = '';
    $('#stat-top-sub').textContent = '';
  }
}

/* =========================================================
 * 7. Tabs & theme
 * ========================================================= */
const VIEWS = ['discover', 'vault', 'watched'];

function showView(name) {
  if (!VIEWS.includes(name)) name = 'discover';
  VIEWS.forEach((view) => {
    const active = view === name;
    $(`#view-${view}`).hidden = !active;
    $(`#tab-${view}`).classList.toggle('is-active', active);
    if (active) $(`#tab-${view}`).setAttribute('aria-current', 'page');
    else $(`#tab-${view}`).removeAttribute('aria-current');
  });
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme-toggle').setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
  applyTheme(next);
}

function renderCounts() {
  const all = Object.values(movies);
  $('#vault-count').textContent = all.length;
  $('#watched-count').textContent = all.filter((m) => m.status === 'watched').length;
}

function renderAll() {
  renderCounts();
  renderVault();
  renderWatched();
  refreshAddButtons();
}

/* =========================================================
 * 8. Start-up: connect buttons to functions, then draw
 * ========================================================= */
function init() {
  buildStarInput();
  applyTheme(document.documentElement.dataset.theme || 'light');

  try { $('#sort-select').value = localStorage.getItem(SORT_KEY) || 'recent'; } catch (e) { /* ignore */ }
  if (!$('#sort-select').value) $('#sort-select').value = 'recent';

  $('#search-form').addEventListener('submit', handleSearch);
  $('#clear-search').addEventListener('click', clearSearch);

  $('#results-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-add]');
    if (!btn) return;
    const result = browse.results.find((r) => String(r.id) === btn.dataset.add);
    if (result) addToVault(result);
  });

  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => showList(chip.dataset.list));
  });

  $('#load-more').addEventListener('click', () => loadPage(false));

  // Infinite scroll: when the "Load more" button scrolls into view, load the next page by itself.
  if ('IntersectionObserver' in window) {
    scrollObserver = new IntersectionObserver((entries) => {
      if (entries[entries.length - 1].isIntersecting && !$('#view-discover').hidden) loadPage(false);
    }, { rootMargin: '600px' });
    scrollObserver.observe($('.load-more-wrap'));
  }

  $('#vault-grid').addEventListener('click', (e) => {
    const card = e.target.closest('[data-id]');
    if (card) openMovie(card.dataset.id);
  });

  $('#watched-list').addEventListener('click', (e) => {
    const item = e.target.closest('[data-id]');
    if (item) openEditor(item.dataset.id);
  });

  $('#unlock-dialog').addEventListener('close', handleUnlockClose);
  $('#unlock-dialog').addEventListener('click', closeOnBackdrop);
  $('#unlock-remove').addEventListener('click', () => {
    if (removeMovie(activeId)) $('#unlock-dialog').close('removed');
  });

  $('#movie-dialog').addEventListener('close', handleEditorClose);
  $('#movie-dialog').addEventListener('click', closeOnBackdrop);
  // Esc key: ask before throwing away changes.
  $('#movie-dialog').addEventListener('cancel', (e) => {
    if (editorIsDirty()) { e.preventDefault(); showDiscardBar(true); }
  });
  $('#md-cancel').addEventListener('click', requestEditorClose);
  $('#md-keep').addEventListener('click', () => { showDiscardBar(false); $('#md-review').focus(); });
  $('#md-discard-yes').addEventListener('click', () => $('#movie-dialog').close('cancel'));
  $('#md-clear-rating').addEventListener('click', () => { draftRating = 0; paintStars(); });
  $('#md-relock').addEventListener('click', relockActive);
  $('#md-remove').addEventListener('click', () => {
    if (removeMovie(activeId)) $('#movie-dialog').close('removed');
  });
  $('#md-stars').addEventListener('click', (e) => {
    const btn = e.target.closest('.star-btn');
    if (!btn) return;
    const value = Number(btn.dataset.value);
    draftRating = value === draftRating ? 0 : value; // click the same star again to clear
    paintStars();
  });

  $('#sort-select').addEventListener('change', () => {
    try { localStorage.setItem(SORT_KEY, $('#sort-select').value); } catch (e) { /* ignore */ }
    renderWatched();
  });

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => showView(tab.dataset.view));
  });
  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
  $('.logo').addEventListener('click', (e) => { e.preventDefault(); showView('discover'); });

  $('#theme-toggle').addEventListener('click', toggleTheme);

  // If you have FilmVault open in two tabs, keep them in sync.
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) { movies = loadMovies(); renderAll(); }
  });

  showView(location.hash.slice(1));
  renderAll();
  showList('trending'); // fill Discover with this week's trending movies
}

init();
