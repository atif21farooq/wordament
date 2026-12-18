# Wordament — live multiplayer word game

A Wordament-style game you can share with colleagues as a normal web link.
One person creates a game and gets a 4-letter code; everyone else opens the
link, types their name and the code, and you all play the same letter board
against the same clock with a live leaderboard.

- Host chooses round length (1, 1½, 2 or 3 minutes) and grid size
  (3×3, 4×4 classic, 5×5) when creating the game, in the lobby, or between rounds.
- Swipe or tap neighbouring letters (diagonals count, no tile twice in one word).
- Longer words and rarer letters score more. Scores add up across rounds.
- Results show everyone's words and the best words nobody found.
- No accounts for players, nothing to install. Works on PC and phone browsers.
  If a work network blocks live connections, the game automatically falls
  back to polling, so it should still work.

This folder contains everything needed to put the game on the internet for
free using **Render**. You only have to do the steps below once. They take
about 10–15 minutes, mostly waiting. No payment card is needed for the free
option.

---

## Step 1 — Unzip this folder

Unzip `wordament-render.zip` somewhere you can find it (for example your
Desktop or Downloads). You should see files including `server.js`,
`package.json`, `render.yaml`, `words.txt`, and a `public` folder.

## Step 2 — Create a free GitHub account (skip if you already have one)

GitHub is where the game's files will live so Render can pick them up.

1. Go to <https://github.com/signup>
2. Enter your email, choose a password and a username, and follow the prompts.
3. Verify your email if asked, then sign in.

## Step 3 — Put the game files on GitHub

1. While signed in to GitHub, go to <https://github.com/new>
2. **Repository name:** type `wordament`
3. Leave it set to **Public** (this is fine — there is nothing private in the
   game files) and do **not** tick any of the "Initialize this repository"
   boxes.
4. Click **Create repository**.
5. On the next page, click the link that says **"uploading an existing file"**
   (it is in the sentence "…or uploading an existing file").
6. Open the unzipped `wordament-render` folder on your computer, select
   **everything inside it** (all the files and the `public` and `test`
   folders — but not the outer folder itself), and drag them into the
   GitHub upload box.
   - You do **not** need a `node_modules` folder if one is there; leave it out.
7. Wait for the files to finish uploading, then click **Commit changes**
   (the green button near the bottom).
8. Check you can see `server.js`, `render.yaml` and the `public` folder listed
   in the repository. If `render.yaml` is missing, repeat the upload for it —
   Render needs that file.

## Step 4 — Create a free Render account

1. Go to <https://render.com> and click **Get Started** (or **Sign In**).
2. Choose **GitHub** as the sign-in method and approve the connection when
   GitHub asks. This lets Render see your `wordament` repository.
3. No payment card is required for the free plan. If Render ever asks for
   one during sign-up, look for a "skip" / free-plan option — you do not need
   to add a card for this.

## Step 5 — Deploy the game on Render

1. In Render, click **New +** (top right) and choose **Blueprint**.
2. Find your `wordament` repository in the list and click **Connect**
   (if it is not listed, click **Configure account** / grant Render access to
   the repository, then come back).
3. Render reads `render.yaml` and shows a free web service called
   `wordament`. Click **Apply** / **Create**.
4. Wait while it builds and deploys — usually 2–5 minutes. You will see log
   lines ending with something like `Wordament listening on port …` and the
   status change to **Live**.
5. At the top of the service page is your game's web address, something like
   `https://wordament-xxxx.onrender.com`. **That is the link to share.**
   Click it to open the game and check it loads.

> If **Blueprint** is not offered, use **New + → Web Service** instead,
> connect the same repository, and set: **Runtime** Node, **Build Command**
> `npm install`, **Start Command** `npm start`, **Instance Type** Free.
> Everything else can stay as the defaults. Then click **Create Web Service**.

## Step 6 — Test it, then share it in Teams

1. Open the link, create a game, and note the 4-letter code.
2. On a second device or browser (or ask a colleague), open the same link,
   enter a name and the code, and join. Start a round and check you both see
   the same board and leaderboard.
3. **Test on the work network before announcing it widely** — open the link
   on your work laptop. If the page loads, you are fine; the game has a
   built-in fallback if the network blocks live connections.
4. Paste the link into Teams with a message like:
   "Wordament is back — open this link, I'll share the room code when we start."

### One quirk of the free plan

The free service goes to sleep after about 15 minutes with nobody using it.
The first person to open the link after a quiet spell will wait roughly a
minute while it wakes up — the page may look blank or slow, then load
normally. After that it is fast. A good trick: open the link yourself a
couple of minutes before the game so it is awake when colleagues arrive.

## Step 7 (optional, later) — Make it always-on

If the wake-up wait annoys people, you can upgrade the same service — no
code changes and the link stays the same:

1. In Render, open your `wordament` service.
2. Go to **Settings** and find **Instance Type**.
3. Change **Free** to the cheapest paid instance (about **US$7/month** at the
   time of writing) and add a payment card when asked.
4. The game then stays awake permanently.

A custom web address (like `wordament.yourdomain.co.uk`) is also possible in
Settings → Custom Domains, but it is purely cosmetic — the free
`onrender.com` link works fine.

---

## How a game works

- **Host:** enter your name, pick round length and grid size, click
  **Create a game**, share the 4-letter code, and click **Start round** when
  everyone is in. Between rounds you can change the length/grid and start again.
- **Players:** open the link, enter your name and the code, click **Join game**.
- Words must be at least 3 letters, use neighbouring tiles (including
  diagonals), and not reuse a tile. Duplicate words and non-words are rejected.
- Games live in the server's memory only. If the service restarts (for
  example after sleeping), old room codes stop working — just create a new game.

## For the technically curious

- Single Node.js app (`server.js`), no database. Serves its own front end
  from `public/index.html`, listens on `process.env.PORT`.
- Live updates over WebSocket (`/ws`) with automatic 1-second polling
  fallback (`/api/state`) for networks that block WebSockets.
- Run locally with `npm install` then `npm start`, and open
  <http://localhost:3000>. Run the automated two-player test with `npm test`.
- Word list: `words.txt` (about 241,000 English words, 3–12 letters) taken
  from the `an-array-of-english-words` npm package
  (<https://github.com/words/an-array-of-english-words>), MIT licensed.
  It is a large dictionary, so some obscure words count — that is part of
  the fun, and the "best words nobody found" list may occasionally show
  some very fancy vocabulary.
