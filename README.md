# Game site setup

Two parts:
- `index.html` and `config.js` are the game (plain files). GitHub Pages hosts it.
- `server/` handles sign up and log in. Render hosts it, Upstash stores the accounts.

You can skip the server at first. With `window.SB_API = ""` in `config.js`, accounts live only in each person's own browser.

## 1. Put the game online (GitHub Pages)
1. Make a free GitHub account, then New repository (any name, Public).
2. Upload everything from this folder (drag the files onto the repo page, or use git).
3. Repo Settings > Pages > Source: "Deploy from a branch", branch `main`, folder `/ (root)`.
4. Wait a minute. Your game is at `https://YOURNAME.github.io/REPO/`.

## 2. Create the database (Upstash)
1. Sign up at upstash.com, Create Database (Redis), pick the region closest to you, free plan.
2. On the database page, REST API section: copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.

## 3. Start the account server (Render)
1. Sign up at render.com with GitHub.
2. New > Web Service > pick your repo. Root directory `server`, build command empty, start command `node index.js`, plan Free. (Or New > Blueprint, which reads `render.yaml`.)
3. Environment variables:
   - `ADMIN_NAME` = Theron
   - `ADMIN_PASSWORD` = the admin password you choose (only here, never in a file)
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from step 2
   - `ALLOW_ORIGIN` = `https://YOURNAME.github.io`
4. Deploy. Open `https://YOUR-SERVICE.onrender.com/health`. It should say `{"ok":true}`.
   The free plan sleeps when idle, so the first login after a break can take about 30 seconds.

## 4. Connect them
Edit `config.js`:
```js
window.SB_API = "https://YOUR-SERVICE.onrender.com";
```
Commit. Done: everyone shares one set of accounts, and Theron is the admin.

## Notes
- The admin panel checks happen in the browser. Real multiplayer must make the server re-check admin actions.
- Test locally: `cd server && ADMIN_PASSWORD=test node index.js`, then open `index.html`.
