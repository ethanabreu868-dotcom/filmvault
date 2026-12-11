# FilmVault

A minimalist, dark-mode-first movie vault with three tabs:

- **Discover**: browse TMDB's Trending, Popular, Top rated, In theaters and Upcoming lists, or search any movie. Results load 20 at a time and keep loading as you scroll (up to 10,000 per list).
- **Vault**: movies you've added. They start **locked** (blurred, grayscale, with a lock icon) until you mark them watched; then you can rate, review and date them, or re-lock them.
- **My watched**: everything you've seen, sortable by recent, rating or title, with stats.

Plain HTML, CSS and JavaScript. No frameworks, no build step. Data is saved in your browser's `localStorage`.

## Files

| File | What it does |
|---|---|
| `index.html` | The page structure: header with the three tabs, search bar and list buttons, vault grid, "My watched" tab, the two pop-up dialogs, and the footer with the TMDB credit. |
| `style.css` | All the styling. Colors are variables at the top; dark mode (the default) swaps them. Black/white/gray only, Inter font, Bebas Neue for the logo, 1px lines. |
| `app.js` | All the behavior: browsing and search with infinite scroll, add to vault, lock/unlock, ratings, reviews, sorting, stats, theme switch, and saving to `localStorage`. |
| `api/tmdb.js` | A Vercel **serverless function**. The browser calls `/api/tmdb?query=...` or `/api/tmdb?list=popular&page=2`; this function adds your secret token and asks TMDB. Your token never reaches the browser. |
| `.env.example` | Shows the name of the environment variable (`TMDB_TOKEN`). Holds no real secret. |
| `.gitignore` | Tells Git never to upload secret files like `.env.local`. |

Anything inside a folder named `api` is automatically turned into a serverless function by Vercel. That's why there's no config file.

---

## Deploy to Vercel (free Hobby plan), step by step

### Step 1: Get your TMDB token
1. Create a free account at <https://www.themoviedb.org/signup> and confirm your email.
2. Click your avatar → **Settings** → **API** (left menu).
3. Request an API key: choose **Developer**, accept the terms, and fill in the short form (personal / non-commercial project is fine).
4. On the same API page, copy the long **API Read Access Token** (it starts with `eyJ`). Keep it private: don't paste it into any file in this project.

> The shorter 32-character "API Key" also works. The function accepts either.

### Step 2: Put the code on GitHub
1. Create a free account at <https://github.com>.
2. Click **+** (top right) → **New repository**. Name it `filmvault`, keep it **Public** or **Private** (either works), and click **Create repository**.
3. On the new repo page, click **uploading an existing file**.
4. Drag in **all** the project files and the `api` folder (keep `api/tmdb.js` inside its folder).
5. Click **Commit changes**.

Check: your repo should show `index.html`, `style.css`, `app.js`, `README.md` and a folder `api` containing `tmdb.js`.

### Step 3: Create the Vercel project
1. Go to <https://vercel.com/signup>, choose the **Hobby** plan, and **Continue with GitHub**.
2. In the Vercel dashboard click **Add New…** → **Project**.
3. Find `filmvault` in the list and click **Import**. (If it's not listed, click **Adjust GitHub App Permissions** and give Vercel access to that repo.)
4. On the configure screen:
   - **Framework Preset:** `Other`
   - **Root Directory:** leave as `./`
   - **Build and Output Settings:** leave everything empty / default
5. Open **Environment Variables** and add:
   - **Key:** `TMDB_TOKEN`
   - **Value:** paste your TMDB token
6. Click **Deploy** and wait about 30 seconds.

### Step 4: Try it
1. Click the preview or **Visit** to open your site (something like `filmvault-yourname.vercel.app`).
2. **Discover** should fill with this week's trending movies and their posters. Scroll down to load more.
3. Add a movie, open **Vault**, click it, choose **Yes, unlock**, rate it, then check **My watched**.

### Updating the site later
Edit files on GitHub (or upload new versions). Every commit makes Vercel redeploy automatically within a minute.

### Troubleshooting
- **"TMDB_TOKEN environment variable is missing"**: add it under Project → **Settings** → **Environment Variables**, then go to **Deployments**, click **⋯** on the latest one → **Redeploy**. Environment variable changes only take effect after a redeploy.
- **"TMDB rejected the token"**: the value is wrong or has extra characters. Re-copy it from TMDB, update it in Vercel, and redeploy.
- **Discover shows error 404**: the `api` folder didn't upload. Make sure the repo has `api/tmdb.js`.
- **Discover is empty when opening `index.html` directly on your computer**: expected. The `/api` function only runs on Vercel (or with `vercel dev`, below). The rest of the site still works.

### Optional: run it on your computer
1. Install Node.js (LTS) from <https://nodejs.org>.
2. In a terminal inside the project folder:
   ```
   npm i -g vercel
   vercel login
   vercel link
   vercel env pull .env.local
   vercel dev
   ```
3. Open <http://localhost:3000>.

---

## Notes
- **Your data lives in one browser.** A different browser, device, or clearing site data shows an empty vault. A future step could add accounts and a database.
- **Re-locking keeps your rating and review**, so they come back if you unlock it again. Use **Remove** to delete a movie completely.
- **TMDB attribution:** the About section shows the TMDB logo and notice as TMDB requires. This product uses the TMDB API but is not endorsed or certified by TMDB.
