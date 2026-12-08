# FairShare — hosted version (Vercel + Supabase)

Standalone deployable codebase for FairShare, the shared-home app for
housemates: a fair chore rota, split bills with fewest-payment settle-up,
recurring bills, house notes, a fairness record, and a Launch guide.

Stack: **Vite + React 18** (static SPA, Vercel framework preset "Vite"),
**Supabase** for auth (email magic link), Postgres database and Row Level
Security. No server code of our own — the browser talks to Supabase
directly through the anon key, and RLS makes sure one house can never see
another house's data.

This is packaging/preparation only. Nothing here has been pushed, deployed
or connected yet, and no money has been spent.

## What is in this folder

| File | What it is |
| --- | --- |
| `package.json`, `vite.config.js`, `index.html`, `vercel.json` | Vite app + Vercel config (SPA rewrite to `index.html`) |
| `src/main.jsx`, `src/App.jsx`, `src/styles.css` | The app: Home, Chores, Bills, House, Launch guide |
| `src/components/Auth.jsx` | Email magic-link sign-in |
| `src/supabaseClient.js` | Supabase client — reads `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` only |
| `src/lib/fairshare.js` | Money in integer pence, equal-split shares (odd pennies to the payer), fewest-payment settle-up, rota rotation, roll-forward from today, next monthly due date keeping its day of month |
| `supabase/schema.sql` | Postgres schema + RLS for houses, house_members, housemates, chores, chore_completions, expenses, settlements, recurring_bills, invite_codes, launch_checks |
| `.env.example` | The two env vars to set — copy to `.env` locally; never commit real keys |
| `.gitignore` | Excludes `node_modules`, `dist`, `.env` |

## Features (matching the tested Muse prototype)

- **Fair chore rota** — rotates to the next housemate when done. An "Anyone"
  chore joins the rota on first completion (first housemate does it, then it
  rotates normally). Overdue chores roll forward **from today**, not from
  the stale due date.
- **Bill splitting** — split a bill between any mix of housemates; shares
  are equal, odd pennies go to the payer. Balances are worked out to the
  penny, settle-up uses the fewest payments, and "Mark paid" records a
  settlement.
- **Regular bills** — set up once (rent, broadband…), "Log as paid" files
  the split expense and works out the next due date, keeping its day of
  the month even when logged late.
- **House tab** — house name (shown at the top), shared notes (bin day,
  landlord, boiler codes), housemate renaming, invite codes.
- **Fairness record** — every chore completion is logged: who did what,
  chores done and money fronted per housemate.
- **This week at home** — chores done this week, money spent together this
  month, regular bills coming up.
- **Pricing** — per-house monthly price slider, paying-households slider,
  monthly/yearly revenue, and saved pricing notes.
- **Launch guide** — 7 steps, saved per house. "Ship the MVP" starts
  ticked (it was done in the prototype on 2026-12-08); the rest start open.
- **Invite flow** — a house owner creates a single-use invite code (expires
  in 7 days). A housemate signs in with a magic email link, enters the
  code, and joins that house only.

## Accounts already set up (free tier, $0)

- **GitHub:** `sam25-spec`
- **Vercel:** Hobby team **FairShare**, slug `fair-share8` — https://vercel.com/fair-share8
- **Supabase:** organisation **Fairshare**, Free plan, project renamed to
  **FairShare**, region `eu-west-1`

## Go live — exact steps

### 1. Run the database schema in Supabase (once)

1. Sign in at https://supabase.com/dashboard — organisation **Fairshare**,
   project **FairShare**.
2. Left menu: **SQL Editor > New query**.
3. Open `supabase/schema.sql` from this folder, copy the whole file, paste
   it in, press **Run**. It should report success, no errors.
4. Optional, for live updates on two phones: **Database > Replication**,
   turn on replication for `chores`, `expenses`, `settlements`,
   `recurring_bills`, `housemates`, `chore_completions`, `houses`. The app
   also refetches after every write, so this is a nice-to-have, not a blocker.
5. Get the keys: **Project Settings > API**. Copy the **Project URL** and
   the **anon / public** key. Never use the `service_role` key in this app.

### 2. Push this code to a new GitHub repo (under sam25-spec)

From a terminal, in this folder (`hosted/`):

```bash
npm install
npm run build        # should finish with no errors; ignore the "Supabase is
                     # not connected" warning — that only needs .env (step 3)
git init
git add .
git commit -m "FairShare hosted version"
git branch -M main
git remote add origin https://github.com/sam25-spec/fairshare.git
git push -u origin main
```

That last push will fail until the repo exists — so first, on GitHub
(signed in as `sam25-spec`): **New repository**, name `fairshare`,
**Public or Private — your choice** (Private is fine), **do not** tick
"Add a README" (this folder already has one), then **Create repository**.
Then run the `git push` above.

Check: the repo should contain `package.json`, `src/`, `supabase/schema.sql`
and `.env.example` — and **no** `.env` file and **no** real keys.

### 3. Import it in Vercel (team FairShare) and add the env vars

1. Sign in at https://vercel.com/fair-share8 — team **FairShare**, Hobby plan.
2. **Add New… > Project > Import Git Repository**, pick
   `sam25-spec/fairshare`.
3. Framework Preset should say **Vite** (it reads `vercel.json`).
   Leave Build Command `npm run build` and Output Directory `dist` as they are.
4. Before deploying, open **Environment Variables** and add:
   - `VITE_SUPABASE_URL` = the Project URL from step 1 (e.g.
     `https://<project-ref>.supabase.co`)
   - `VITE_SUPABASE_ANON_KEY` = the anon / public key from step 1
   Apply to **Production** (and Preview, if you want test deploys to work).
5. Press **Deploy**. When it finishes, Vercel gives you a live link like
   `https://fairshare-xxxx.vercel.app`. Open it on your phone — you should
   see FairShare's sign-in page, **not** the "Supabase is not connected"
   notice. If you see that notice, an env var is missing or misspelled;
   fix it in Vercel > Settings > Environment Variables and redeploy.

### 4. Test on two phones (Sam + Brooke)

1. Sam opens the live link, enters his email, clicks the magic link in
   his inbox, and creates the house — **leave it empty for Brooke**:
   do not add housemates yet. Brooke names the house and adds her
   housemates herself when she first opens it.
2. In the House tab, Sam taps **Create invite code** and sends the code
   to Brooke (e.g. on Snapchat, as before).
3. Brooke opens the same live link on her phone, signs in with her own
   email magic link, enters the invite code, and joins the house.
4. Together, check it syncs:
   - Sam adds a chore and a housemate on his phone — Brooke sees it on hers.
   - Brooke ticks a chore done — Sam sees it rotate to the next housemate.
   - Sam adds a £10 bill split 2 ways — both phones show the same balance.
   - Brooke taps **Mark paid** — it clears on both phones.
5. If anything does not match on both phones, check the Supabase
   **Table Editor** for that house's rows, and that both phones are signed
   in to the same live link (not the old FairShare Test demo link).

### 5. Hand over to Brooke's house, then price it

- Leave the house for Brooke and her housemates to use for a week for real.
- After that week, use what they actually used (and what was confusing,
  and what would make them keep using it weekly) to set a price range.
- Only then consider paid tiers: Vercel Hobby is non-commercial — charging
  needs Vercel Pro ($20/month), and Supabase Pro (from $25/month) adds
  daily backups. Do not take payments in the app itself; Stripe is the
  usual next step, as a separate piece of work.

## Local development (optional)

```bash
cp .env.example .env   # fill in your real Supabase URL + anon key
npm install
npm run dev            # http://localhost:5173
```

## Costs

- GitHub, Vercel Hobby, Supabase Free: **$0/month**.
- First real cost, only when charging: about $45/month (Vercel Pro $20 +
  Supabase Pro from $25). Supabase Free pauses after 1 week of inactivity —
  a house used weekly should stay awake; export a backup weekly until Pro.
