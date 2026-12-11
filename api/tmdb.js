/*
 * api/tmdb.js — FilmVault's tiny backend (a Vercel serverless function).
 *
 * Why this exists:
 *   The TMDB token is a secret. If it were in app.js, anyone could open
 *   your site, view the source and copy it. Instead the browser calls
 *   THIS function at /api/tmdb, and this function (running on Vercel's
 *   servers, never in the browser) adds the token and asks TMDB.
 *
 * Where the token comes from:
 *   process.env.TMDB_TOKEN — an Environment Variable you set in the
 *   Vercel dashboard. It never appears in your code or on GitHub.
 *
 * What it accepts:
 *   GET /api/tmdb?query=inception&page=2   → search all of TMDB
 *   GET /api/tmdb?list=popular&page=3      → browse a ready-made list
 *   Each page has 20 movies; TMDB allows up to 500 pages (10,000 movies)
 *   per list. Only these movie lists and searches are allowed, so nobody
 *   can use your token for anything else.
 */

// The lists FilmVault can browse, and the TMDB address for each.
const LISTS = {
  trending: '/trending/movie/week',
  popular: '/movie/popular',
  top_rated: '/movie/top_rated',
  now_playing: '/movie/now_playing',
  upcoming: '/movie/upcoming',
};

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Only GET requests are allowed.' });
  }

  const token = (process.env.TMDB_TOKEN || '').trim();
  if (!token) {
    return res.status(500).json({
      error: 'Search is not set up yet: the TMDB_TOKEN environment variable is missing on the server.',
    });
  }

  const query = String(req.query.query || '').trim();
  const list = String(req.query.list || '').trim();
  if (query.length > 100) {
    return res.status(400).json({ error: 'That search is too long.' });
  }

  let path;
  if (query) path = '/search/movie';
  else if (LISTS[list]) path = LISTS[list];
  else return res.status(400).json({ error: 'Type something to search for, or pick a list.' });

  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 500);

  const url = new URL('https://api.themoviedb.org/3' + path);
  if (query) {
    url.searchParams.set('query', query);
    url.searchParams.set('include_adult', 'false');
  }
  url.searchParams.set('page', String(page));
  url.searchParams.set('language', 'en-US');

  // TMDB gives you two kinds of credentials. The long "API Read Access
  // Token" goes in a header; the short 32-character "API Key" goes in the
  // URL. Either works here, so you can't paste the "wrong" one.
  const headers = { accept: 'application/json' };
  if (/^[a-f0-9]{32}$/i.test(token)) {
    url.searchParams.set('api_key', token);
  } else {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const tmdbRes = await fetch(url, { headers });

    if (tmdbRes.status === 401) {
      return res.status(500).json({ error: 'TMDB rejected the token. Check the TMDB_TOKEN value in Vercel.' });
    }
    if (!tmdbRes.ok) {
      return res.status(502).json({ error: `TMDB returned an error (${tmdbRes.status}). Try again in a moment.` });
    }

    const data = await tmdbRes.json();

    // Send back only the fields the site uses.
    const results = (data.results || []).map((m) => ({
      id: m.id,
      title: m.title,
      release_date: m.release_date || '',
      poster_path: m.poster_path || '',
      overview: m.overview || '',
    }));

    // Let Vercel's CDN cache identical searches for an hour (faster, fewer TMDB calls).
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).json({
      results,
      page: data.page || page,
      total_pages: Math.min(data.total_pages || 1, 500),
      total_results: data.total_results || results.length,
    });
  } catch (err) {
    return res.status(502).json({ error: 'Could not reach TMDB. Try again in a moment.' });
  }
};
