# Daymile

Daymile is a personal planner for one-time tasks, daily and recurring routines, and goals. It runs as a small Node.js service that stores your planner in SQLite. Open it in the browser of your phone or computer.

## Settings

Open **Settings** at the bottom of the sidebar (top right on phones). Everything Daymile can be configured with is there:

| Section | Stored | What you can change |
| --- | --- | --- |
| General | this browser | Language (English/Deutsch, defaults to the browser language), start page, first day of the week, how many goals and whether “Up next” and completed entries appear on **Today** |
| Appearance | this browser | Theme (System, Light, Dark), accent color, comfortable or compact density |
| Planner | planner data | Time zone, the time the planner day starts, the “Due soon” threshold, automatic deletion of completed tasks |
| Categories | planner data | Add, rename, recolor and delete categories |
| Data | – | Download a backup of your planner |
| About | – | Remove the built-in examples, reset this device’s preferences |

Keyboard shortcuts: <kbd>n</kbd> new entry, <kbd>/</kbd> search, <kbd>1</kbd>–<kbd>4</kbd> switch page.

On phones, **Today**, **Tasks**, **Routines** and **Goals** appear in the bottom navigation. **Today** counts only tasks and routines due on the current planner day. A fixed-rhythm routine is due on the last day of its current interval, or on its end date if that ends the interval early. An after-completion routine is due one interval after its last completion. Routines on selected weekdays are due on those days. Entries completed early count as done on their due day.

## Run locally

Use Node.js 24 or newer. The project uses JavaScript modules and has no external packages.

```sh
npm run dev      # restarts on code changes; preview at http://127.0.0.1:4321 with a sample workspace in .daymile/preview.sqlite
npm test         # node --test
```

## Architecture

The code is split into three layers. Each layer only depends on the one below it.

| Layer | Location | Responsibility |
| --- | --- | --- |
| UI | `src/ui/` | Browser app (`public/`), static asset loader and HTTP endpoint |
| Model | `src/model/` | Planner rules: validation, calendar and time zones, routine schedules, goals, milestones, commands |
| Data | `src/data/` | SQLite storage behind a small repository contract |

**Data** – `repository.mjs` documents the contract (`find`, `create`, `update`, `import`). Every write passes the revision it read, so concurrent edits are detected and retried by the model. `sqlite-repository.mjs` applies the SQL files in `migrations/` and tracks the schema version in `PRAGMA user_version`. `workspace-schema.mjs` validates stored documents and backups.

**Model** – `planner.mjs` is the entry point (`plannerService(repository).read/change`). `commands.mjs` maps each command to a handler, `snapshot.mjs` derives what the UI shows (today, status, schedules, progress). Calendar math lives in `calendar.mjs`; entry rules in `entries.mjs`, `routines.mjs`, `goals.mjs`, `milestones.mjs`, `measurement.mjs`, `categories.mjs` and `settings.mjs`.

**UI** – `public/app.mjs` wires routing and input; `public/app/` holds the store (API client), views, entry editor, quick actions, settings dialog, i18n and device preferences.

### Commands

`POST /api/planner` accepts one JSON command. Workspace commands: `saveSettings { settings: { timeZone?, dayStart?, dueSoon?, taskRetentionDays? } }`, `saveCategory { id?, name, color? }`, `deleteCategory { id }`, `clearExamples`. Entry commands take `kind` (`task`, `routine`, `goal`) and `id`: `save { fields }`, `delete`, `complete { done, occurrence? }`, `adjustTask { amount, direction }`, `adjustRoutine { occurrence, amount, direction }`, `adjustGoal { direction }`, `setGoalProgress { progress }`, `postpone { days, occurrence?, scope? }`, and for routines `skip { occurrence, skip }`, `pause { from, to }`, `resume`.

## Planner rules

Routines start on their selected start date. In a fixed rhythm, an incomplete occurrence stays due until the next one begins, and each new interval opens the routine again. With an optional end date, a routine can be checked off through that planner day and remains in the routines list as ended afterward. Use **Settings → About** to remove the built-in examples.

Choose an interval in days, weeks, months or years, or **On selected weekdays**. Monthly dates that do not exist in a shorter month fall on its last day (January 31 → February 28). For intervals, pick how the next date is set:

- **Fixed rhythm** counts from the start date, like bins every two weeks. The occurrence is due on the last day of its period.
- **After completion** opens the next occurrence the day after you finish it and makes it due one interval later. If you change a filter every 14 days and do it on day 2, it is due again on day 16. An unfinished occurrence stays due until you do it.

Open an entry’s ⋯ menu for quick changes:

- **Postpone** a task or goal by days. For routines on selected weekdays, move **only this date**, the **rest of this week** (next week is normal again) or **all following dates** (changes the weekdays). For a fixed rhythm, the current date and the rhythm after it move. For after-completion routines, the deadline is extended.
- **Skip** a routine date. It counts as neither done nor missed and does not break milestone streaks.
- **Pause** a routine, for example for a vacation. Nothing is due while it is paused, streaks continue afterwards, and after-completion deadlines are extended by the paused days. End a pause early from the same menu. Pauses can also be planned in the routine editor under **Pauses & vacations**.

Choose **Edit all details** in the ⋯ menu to open the editor, where you can also delete the entry. Use the checkbox to complete a simple task or routine. Select the title of a goal, a measured task or an active measured routine to expand its progress controls and notes. To log a task or routine in portions, enable **Track an amount** in its settings and enter a target, step size and optional unit. You can add or subtract the preset step or a custom amount. The entry counts as done once the target is reached. Task progress persists across planner days, while a routine starts at zero in its next interval.

The planner day starts at midnight by default. Change **Settings → Planner → Day starts at** to keep late-night completions on the previous day. The setting is stored with your planner and follows the workspace time zone (default Europe/Berlin, changeable under **Settings → Planner → Time zone**). On clock-change days, an ambiguous cutoff uses the first occurrence. A cutoff in the spring gap moves forward by the length of the gap.

Under **Settings → Planner → Delete completed tasks after**, set how many planner days to keep completed tasks. At the chosen day start, tasks whose completion date is that many days ago become eligible for permanent deletion. For example, with 7 days, a task completed on Monday is deleted at the following Monday's planner day start. Enter 0 to turn this off. Saving an active setting also removes tasks that are already old enough. The server checks at startup and every minute, including when your browser is closed.

Entry status starts as **Open** (gray), becomes **Due soon** (yellow) when the remaining part of its time window reaches the threshold, and becomes **Overdue** (red) at the deadline. Completion shows **Done** (green). Routines can also be **Paused** (blue) or **Skipped** (gray) for the current date. Change the default 25% threshold under **Settings → Planner**. A dated task or goal defaults to the full due day when its start is blank. An optional deadline time makes a routine overdue within its active interval, on the last planner day. Each new interval has its own status.

Tasks and goals have an optional due or target date and time. Open **Start date & time** in the editor to set when the time window begins.

Choose **Increase** or **Decrease** for a goal. For a decrease, the starting value defaults to the current value when you create the goal. Decimal values use a point or comma. Set a step size in the goal editor to adjust progress with **+** and **−** on the goal card. Select the goal title to enter an exact current value. A decreasing goal is reached when the current value reaches or falls below the target.

In the goal editor, add **Milestones** in order toward the final target. Each milestone can require the threshold on several consecutive planner days. For a goal of 10,000 steps, you could first aim for at least 6,000 steps on seven consecutive days. Save that day's value to count it. A missed day breaks an active streak, and reached milestones stay complete. The goal is done once the milestones and the final target are reached.

For recurring goals, enable **Track an amount** in the routine editor, then open **Milestones**. The routine is done for the current occurrence once you reach the current milestone amount. When you reach it for the configured number of consecutive occurrences, the next amount applies to the following occurrence. For a daily routine this means consecutive days. For selected weekdays or intervals, only scheduled occurrences count.

Assign a category when editing a task, routine or goal. Create one in the entry editor or open **Settings → Categories** to add, rename, recolor or remove categories. Removing a category leaves its entries in the planner as uncategorized. Use the search field and category filter in each list to find related entries.

## Self-host Daymile

Daymile runs as a private, single-owner Node.js service. Its built-in browser sign-in uses the same username and password on each device. Store its SQLite database on a persistent, private disk. GitHub holds the source and the configuration template in this guide.

1. Clone the repository onto a server with Node.js 24 or newer. Run the following commands from the repository directory.
2. Generate a password with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Create a local `.env` file with the configuration below, replacing the domain, path and password. Restrict access to the file to the account running Daymile, for example with `chmod 600 .env` on Linux.

```dotenv
DAYMILE_URL=https://daymile.example.com
DAYMILE_PORT=4321
DAYMILE_USER=daymile
DAYMILE_PASSWORD=
DAYMILE_DB=/var/lib/daymile/workspace.sqlite
```

3. If you are moving an existing workspace, import it before opening the new site. Follow the steps below.
4. Run `npm start` under your server's service manager so Daymile starts again on reboot. Run it as an unprivileged account with write access to the directory containing the database. The app listens on loopback.
5. Point the domain's DNS at the server and serve the app through an HTTPS reverse proxy on that server. For example, with Caddy and inbound ports 80 and 443, use this Caddyfile. Keep the host header set to the public domain. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

```caddy
daymile.example.com {
    reverse_proxy 127.0.0.1:4321
}
```

Open the HTTPS address on your computer and phone and enter the credentials from `.env`. For an authenticated test on the server itself, omit `DAYMILE_URL` and open `http://127.0.0.1:4321` locally.

For backups, stop Daymile briefly and copy its SQLite database to a private backup location. Keep the credentials and the database outside Git.

### Move an existing workspace

1. In the old Daymile, choose **Settings → Data → Download backup** (or open `/api/planner` and save the JSON response) and keep the file as `daymile.json`. Avoid further edits on the old site after taking the snapshot for the move.
2. On the new server, with the new `.env` in place, run `npm run import -- /path/to/daymile.json`. The importer only inserts into an unused Daymile workspace and preserves the original entries, categories, settings and recorded progress.
3. Open the new URL on both devices and check your data before retiring the old site. Language and appearance are browser settings. Select them again on the new address. Keep the JSON private.
