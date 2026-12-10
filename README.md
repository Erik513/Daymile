# Daymile

**Live:** https://erik513.github.io/Daymile/ – open it on your phone and add it to the home screen.

Daymile is a personal planner for one-time tasks, daily and recurring routines, goals, fitness and trips. It is an installable web app on GitHub Pages that also works offline. There is no account and no server that stores data: your planner stays in the browser of each device, so your phone and computer keep separate data.

## Settings

Open **Settings** at the bottom of the sidebar (top right on phones). Everything Daymile can be configured with is there:

| Section | Stored | What you can change |
| --- | --- | --- |
| General | this browser | Language (English/Deutsch, defaults to the browser language), which areas are shown (Tasks, Routines, Goals, Fitness, Trips; Today is always on), start page, first day of the week, how many goals, upcoming routines and completed entries appear on **Today**, confetti for a finished day, daily summary and app icon counter |
| Appearance | this browser | Theme (System, Light, Dark), accent color, comfortable or compact density |
| Planner | this browser’s planner | Time zone, the time the planner day starts, the “Due soon” threshold, automatic deletion of completed tasks |
| Categories | this browser’s planner | Add, rename, recolor and delete categories |
| Templates | this browser’s planner | See and delete the templates you saved from tasks, routines and goals |
| Data | – | Download or share a backup, restore one to move your planner to another device, and the automatic copies of the last seven days |
| About | – | Remove the built-in examples, reset this device’s preferences |

Keyboard shortcuts: <kbd>n</kbd> new entry (a training plan on Fitness), <kbd>/</kbd> search (the list’s filter field, or everything on other pages), <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> search everything, <kbd>1</kbd>–<kbd>9</kbd> switch page. In the installed app, pull down at the top of a page (or use **Settings → About → Reload app**) to reload and fetch the latest version.

On phones, the areas appear in the bottom navigation; when there are more than four, the last ones move into **More**. Keys 1–9 open the visible areas in order. Switch **Today** between **Day** and **Week**. The week shows the next seven days with the tasks and goals dated on each day and the routine dates their rules put there (paused and skipped dates left out). **Today** is sorted by urgency: a summary card shows how much is left for today, then **Do today** lists everything overdue or due today (overdue first, then by time), **Due soon** what turns due shortly, and **Later** folds away below. Entries finished today stay at the bottom of **Do today**, so you can still add to them (e.g. more steps than the target). Dates show their weekday. When the last entry due today is done, Daymile celebrates with confetti (switch it off under **Settings → General**). The first time you open Daymile on a day, a short summary shows what is due, and the installed app shows the number of entries left for today on its icon where the system supports app badges. Both can be switched off under **Settings → General → Reminders**. Notifications at a set time need a server and will come with it. The daily progress counts tasks and routines due on the current planner day. A fixed-rhythm routine is due on the last day of its current interval, or on its end date if that ends the interval early. An after-completion routine is due one interval after its last completion. Routines on selected weekdays are due on those days. Entries completed early count as done on their due day.

Due dates show how many days are left (or how many days an entry is late). Forgotten something? In an entry's menu, **Add or correct** takes an earlier day of a routine, a goal's value on a date, or the day a task was done.

## Fitness

**Fitness** keeps your training and your body weight in one place and connects them with the rest of Daymile. It is part of the planner data, so it is included in backups.

- **Two parts:** a bar at the top switches between **Progress** (today and the last 7 days) and **Goals** (the part last used is remembered).
- **Today and the last 7 days:** **Today** holds your weight, the marks *Trained*, *Alcohol* and *Sick*, and the training days of your plans that are planned for today, so everything of the day is entered in one place. Below it, **Last 7 days** shows each day with its weight, the change to the weight before and its marks (read-only), with the average, the change and how many trainings, alcohol and sick days there were. Earlier days are changed in the detail view.
- **Steps:** the **Steps** card below Today takes the steps of the day (saved by itself) and shows the last seven days as bars. **Daily target as routine** creates a routine that follows the steps: the steps set its amount, and an amount entered on **Today** counts as steps. Only one routine follows the steps. Goals can follow the steps too (*total*, up to what a goal can hold, or the *best day*).
- **Weight goals and more:** the Fitness page also lists the goal that follows your weight (with buttons to edit or delete it; only one open weight goal can exist at a time, levels cover the steps on the way), and has the buttons for the training plans and for *Statistics*.
- **Statistics:** *Statistics* opens one detail view with a switch between **Weight** and **Steps**. Both are laid out the same way (the two switches stay at the top; then import and export, adding a day, figures, the marks, the charts for development, months, change per week, weekdays and marks, and every day as a table per month). The CSV holds weights, steps and marks and can be imported again. **Body weight in detail** covers 1 month, 3 months, 6 months, 1 year or everything. It has figures (current, change, average and median, lowest and highest with their dates, fluctuation, trend in kg per week, weighings and how many days have one, logging streak, change since the first entry, trainings, alcohol and sick days, and for goals that follow your weight the distance and the date they are reached at the current trend), five charts with axes and values (the development with every weight, the 7-day average, goal lines and a tooltip on hover or touch; trainings, alcohol and sick days per week; the range of each month with its average; the change per week; the average per weekday against your overall average) and **every day as a table per month** with the change to the weight before, the 7-day average and the marks. The buttons *Training*, *Alcohol* and *Sick* choose which marks the charts show: sick days appear as shaded bands behind the weight line, trainings and alcohol as ticks below it. All charts keep their data inside their axes. Here you can correct a day, add or backfill one for any date and delete one; deleting always asks for confirmation.
- **Marks (trained, sick, alcohol):** in the **Today** card you mark today as *Trained* or *Sick*, and as *Alcohol* if you switch on **Settings → Fitness → Track alcohol** (off by default; while off, the mark, its figures and its chart lanes are hidden, and marks already set are kept). *Trained* counts up to two trainings a day: tap again for the second one (a third tap clears it). Earlier days are changed in the detail view (trainings 0 to 3, alcohol and sick as tick boxes). A training day of a plan that you tick also counts as a training. The weekly review shows trainings and sick days.
- **Export:** in the detail view, *CSV* downloads a table with the columns `Datum;Gewicht;Trainiert;Alkohol;Krank;Schritte` (one x per training, so `xx` is two) that opens in a spreadsheet and that *Import* reads again; *JSON* exports everything of the fitness area including the plans. The full backup under **Settings → Data** contains the fitness data as well.
- **Import:** *Import* reads a text or CSV file with one weight per line (or the table of the export, including steps, trainings, alcohol and sick days; empty weights are fine on days that only have steps or marks), e.g. `2026-12-01;82,4` or `01.12.2026 82,4` (the date as year-month-day or day.month.year, the weight with comma or point). It shows how many weights it found and from when to when before it imports; values of days that already have one are replaced. Body weights are kept without the usual limit of 400 entries (up to 5000). The chart switches between 3 months, 1 year and everything.
- **Training plans:** they have their own view behind the *Training plans* button on the Fitness page, so the page itself stays short. There you build a plan of training days (e.g. Push, Pull, Legs), each with optional weekdays and a list of exercises (sets × repetitions or seconds, weight in kg). Start from a template (full body, push/pull/legs, home workout) and adjust it. Tick **Done today?** on a training day; the week counts how many trainings you did against how many the plan schedules (a day on two weekdays counts twice). Training days scheduled for today also appear on **Today**.
- **Values per exercise:** the pencil on an exercise changes its weight (or repetitions and seconds for body-weight exercises). Every change is kept as the exercise’s history.
- **Goals from your data:** Goals that follow your weight are listed under the weight, with buttons to edit or delete them. *Set a goal* creates a goal that follows your body weight (down by 5 kg to start with, change it in the editor). The target icon on an exercise creates a goal for its weight (or repetitions) that follows every new value of that exercise. In the goal editor, **Progress from Fitness** shows what the goal follows and lets you release it; a goal follows either a routine or a fitness value.
- **Routines from your plan:** *Routine* on a training day creates a routine on the day’s weekdays with the exercises in its notes. The routine icon on an exercise creates a routine that tracks its sets × repetitions in portions of one set. Both open in the editor first, so you can change anything before saving.

## Trips

**Trips** plans journeys inside Daymile, with the same design, language and layers as the rest of the app: trip info and accommodation, the route out and back (meeting point, legs with transport, departure and duration, stops along the way; arrival times are worked out and later times move along when one changes), to-dos, a shopping list and a packing list with categories and suggestions. You can keep several trips and switch between them with the trip picker at the top or in **Settings → Trips**. Trips are stored in the document `daymile-trips` and are part of the Daymile backup. Trips saved by the former stand-alone trip planner in the same browser (keys `trip-planner-v1` or `packliste-v2`) are taken over once, the first time the area opens.

## Use it on your phone

1. Open [erik513.github.io/Daymile](https://erik513.github.io/Daymile/) in the phone’s browser.
2. Tap **Install app** at the top (on a computer: in the sidebar). The guide shows the steps for Android, iPhone/iPad and computers and offers a one-tap install where the browser supports it. It is also under **Settings → About → Install as app**.
3. Daymile now opens like an app and starts without a connection. Updates load automatically the next time you open it online.

## Build and test

Use Node.js 24 or newer. The project uses JavaScript modules and has no external packages.

```sh
npm run dev      # development version at http://localhost:4321, always up to date
npm run dev:lan  # the same, also reachable from a phone in the same Wi-Fi
npm test
npm run build    # writes the web app to dist/
```

`npm test` also runs UI tests in a real headless browser (Chrome or Edge, found automatically or set with `DAYMILE_BROWSER`): starting the app, creating and ticking a task, undoing a delete, typing in settings while data changes, switching the language, the **More** menu on phones, the Trips area and starting offline. Without such a browser they are skipped.

The development version rebuilds whenever a file in `src/` changes and reloads open pages by itself. It is marked **DEV**, never caches through the service worker and keeps its data apart from the published app, so you can try things without touching your real planner. In Windows PowerShell, use `npm.cmd` (e.g. `npm.cmd run dev`) if running scripts is disabled.

`dist/index.html` also opens directly from disk for a quick look; offline support and installing need the hosted version.

## Publishing

The workflow `.github/workflows/pages.yml` runs the tests on every push and pull request and publishes `main` to GitHub Pages. In the repository settings, **Pages → Source** must be **GitHub Actions**. On the free GitHub plan, Pages requires a public repository; the repository contains only code, never planner data.

## Your data

Everything you enter is saved in the browser’s local storage, immediately and only on this device. It never leaves the device. Other apps on erik513.github.io share the same browser storage area; Daymile only uses its own `daymile-` keys (and reads the former trip planner’s `trip-planner-v1` once to take over its trip).

- Data is tied to the browser and the address. The installed app and the website in the same browser share it.
- Clearing the browser’s site data deletes the planner. Download a backup now and then under **Settings → Data → Download backup**. Once you have your own entries, **Today** reminds you when your last backup is older than 30 days (choose 7, 14, 30 days or off under **Settings → Data**); **Later** hides the reminder for a week.
- To move to another device or browser, download a backup there, copy the file over and choose **Settings → Data → Restore backup**. Restoring replaces everything in that browser.
- Daymile also keeps an **automatic copy** of the last seven days in this browser (updated a few seconds after each change). Under **Settings → Data** you can download or restore one, e.g. to undo a mistake. They live in the same browser, so clearing the browser data removes them too: they do not replace a downloaded backup. Where the device supports it (most phones), **Share** sends the backup to Files, a cloud drive or another app.
- If the saved data is ever damaged, Daymile shows an error with a button to restore a backup.

## Architecture

The code is split into three layers. Each layer only depends on the one below it. `scripts/build.mjs` bundles all modules, the stylesheet and the logo into `dist/index.html` and adds the service worker (`public/sw.js`), the manifest and the icons for the web app.

| Layer | Location | Responsibility |
| --- | --- | --- |
| UI | `src/ui/public/` | Browser app: pages, entry editor, quick actions, settings |
| Model | `src/model/` | Planner rules: validation, calendar and time zones, routine schedules, goals, milestones, fitness, templates, commands |
| Data | `src/data/` | Browser storage (localStorage) behind a small repository contract |

**Data** – `repository.mjs` documents the contract (`find`, `create`, `update`, `import`). Every write passes the revision it read, so concurrent edits are detected and retried by the model. `browser-repository.mjs` keeps the workspace as one JSON document in localStorage, which also protects against two open tabs overwriting each other. `workspace-schema.mjs` validates stored documents and backups.

**Model** – `planner.mjs` is the entry point (`plannerService(repository).read/change`). `commands.mjs` maps each command to a handler, `snapshot.mjs` derives what the UI shows (today, status, schedules, progress). Calendar math lives in `calendar.mjs`; entry rules in `entries.mjs`, `routines.mjs`, `goals.mjs`, `milestones.mjs`, `measurement.mjs`, `categories.mjs` and `settings.mjs`.

**UI** – `public/app.mjs` wires routing and input; `public/app/` holds the store (runs the model against browser storage), views, entry editor, quick actions, settings dialog, install support, i18n and device preferences.

### Commands

The UI changes data only through `plannerService().change(userId, command)`. Workspace commands: `saveSettings { settings: { timeZone?, dayStart?, dueSoon?, taskRetentionDays? } }`, `saveCategory { id?, name, color? }`, `deleteCategory { id }`, `clearExamples`. Entry commands take `kind` (`task`, `routine`, `goal`) and `id`: `save { fields }`, `delete`, `complete { done, occurrence? }`, `adjustTask { amount, direction }`, `adjustRoutine { occurrence, amount, direction }`, `adjustGoal { direction }`, `setGoalProgress { progress }`, `postpone { days, occurrence?, scope? }`, and for routines `skip { occurrence, skip }`, `pause { from, to }`, `resume`.

## Planner rules

Routines start on their selected start date. In a fixed rhythm, an incomplete occurrence stays due until the next one begins, and each new interval opens the routine again. With an optional end date, a routine can be checked off through that planner day and remains in the routines list as ended afterward. Use **Settings → About** to remove the built-in examples.

A routine repeats either at an interval or on set days:

- **Interval:** every N days, weeks, months or years. Monthly dates that do not exist in a shorter month fall on its last day (January 31 → February 28).
- **On weekdays:** e.g. Tuesday and Thursday, every week or every N weeks (bins every other Tuesday).
- **On days of the month:** e.g. the 1st and 15th, or the last day; every month or every N months. Days a month does not have fall on its last day.
- **On a weekday of the month:** the first, second, third, fourth or last Monday … Sunday, every month or every N months.

Routines on set days are due on each of those days. Under **Several times a day** in the routine editor, add times such as 08:00 and 20:00: each one is ticked separately on the entry, and the routine is done once all times of the day are ticked (the main check ticks all at once). For intervals, pick how the next date is set:

- **Fixed rhythm** counts from the start date. Under **Due**, choose whether each date is due *any time until the end of its period* or *on the date itself* (rent on the 1st). A missed date stays overdue until the next one begins.
- **After completion** opens the next occurrence the day after you finish it and makes it due one interval later. If you change a filter every 14 days and do it on day 2, it is due again on day 16. An unfinished occurrence stays due until you do it.

Open an entry’s ⋯ menu for quick changes:

- **Postpone** a task or goal by days. For routines on selected weekdays, move **only this date**, the **rest of this week** (next week is normal again) or **all following dates** (changes the weekdays). For a fixed rhythm, the current date and the rhythm after it move. For after-completion routines, the deadline is extended.
- **Delete** an entry right away; for a few seconds the message offers **Undo**, which puts it back in place with its progress (and, for a routine, the goals it fed).
- See the **History** of a routine (its last 14 dates as done, partly done or missed, with streak, completion rate and average amount) or a goal (its value over time against the target). Daymile records from the moment a routine is created or first used after this update. The **Week** view starts with the weekly review (below).
- **Weekly review:** switch **Today** to **Week** to see what happened in this or an earlier week (up to twelve weeks back): finished tasks, routine dates kept (with a strip of each routine’s dates, the strongest routine and the one that needs attention), changes of your goals, trainings and body weight.
- **Amounts over time:** a routine that tracks an amount shows bars per date in its history (last 7 or 30 dates) with the target as a dashed line, plus total, average, best value and how often the target was reached. Expanded measured routines show a small chart of the last seven dates.
- **Templates:** choose **Save as template** in the ⋯ menu of a task, routine or goal. When you create a new entry, **Start from a template** fills the editor with its settings (without progress and dates; routines start today). Manage them under **Settings → Templates**.
- **Search everything:** the magnifier in the sidebar (top right on phones), <kbd>/</kbd> or <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> searches titles, notes, categories and training plans of all areas. The lists also have a **Important** filter next to the category filter.
- **Trip reminder:** when a trip from the Trips area starts within two weeks (or is running), **Today** shows its destination, the countdown and how many to-do, shopping and packing items are still open.
- **Duplicate** any entry: the copy keeps all settings but starts without progress (no ticks, amounts or level streaks) and opens in the editor.
- **Skip** a routine date. It counts as neither done nor missed and does not break level streaks.
- **Pause** a routine, for example for a vacation. Nothing is due while it is paused, streaks continue afterwards, and after-completion deadlines are extended by the paused days. End a pause early from the same menu. Pauses can also be planned in the routine editor under **Pauses & vacations**.

Choose **Edit all details** in the ⋯ menu to open the editor, where you can also delete the entry. Use the checkbox to complete a simple task or routine. Select the title of a goal, a measured task or an active measured routine to expand its progress controls and notes. To log a task or routine in portions, enable **Track an amount** in its settings and enter a target, step size and optional unit. You can add or subtract the preset step or a custom amount. The entry counts as done once the target is reached. Task progress persists across planner days, while a routine starts at zero in its next interval. A task can instead have a **Checklist** of up to 30 sub-steps: it shows how many are ticked (e.g. 2/5), and the task is done once all are ticked.

The planner day starts at midnight by default. Change **Settings → Planner → Day starts at** to keep late-night completions on the previous day. The setting is stored with your planner and follows the workspace time zone (default Europe/Berlin, changeable under **Settings → Planner → Time zone**). On clock-change days, an ambiguous cutoff uses the first occurrence. A cutoff in the spring gap moves forward by the length of the gap.

Under **Settings → Planner → Delete completed tasks after**, set how many planner days to keep completed tasks. At the chosen day start, tasks whose completion date is that many days ago become eligible for permanent deletion. For example, with 7 days, a task completed on Monday is deleted at the following Monday's planner day start. Enter 0 to turn this off. Saving an active setting also removes tasks that are already old enough. Daymile checks when it opens and every minute while it is open.

Entry status starts as **Open** (gray), becomes **Due soon** (yellow) when the remaining part of its time window reaches the threshold, and becomes **Overdue** (red) at the deadline. Completion shows **Done** (green). Routines can also be **Paused** (blue) or **Skipped** (gray) for the current date. Change the default 25% threshold under **Settings → Planner**. A dated task or goal defaults to the full due day when its start is blank. An optional deadline time makes a routine overdue within its active interval, on the last planner day. Each new interval has its own status.

Tasks and goals have an optional due or target date and time. Open **Start date & time** in the editor to set when the time window begins.

Choose **Increase** or **Decrease** for a goal. For a decrease, the starting value defaults to the current value when you create the goal. Decimal values use a point or comma. Set a step size in the goal editor to adjust progress with **+** and **−** on the goal card. Select the goal title to enter an exact current value. A decreasing goal is reached when the current value reaches or falls below the target.

**Levels** let you raise or lower a target with one tap. The target you enter in the editor is the one that applies now; under **Levels** (for routines inside **Track an amount**) add more values to switch to later, harder or easier, in any order: e.g. a daily target of 10,000 steps with levels 8,000 and 12,000, or a goal set to **Decrease** of 1,500 kcal with levels 1,600 and 1,400 (with Decrease, harder means lower). Daymile sorts them from easy to hard. The goal card, the routine row and the goal in Fitness show **Level 2 of 3** with two buttons, one for the previous and one for the next level; the arrows show whether the value goes up or down. The new level applies from the current day or occurrence; earlier days keep the level they had. Optionally a level moves on by itself after a number of days (or occurrences) in a row; after you switch by hand, the count starts again on the new level. Switching back on the same day (or **Undo** in the message) restores the streak. The **Goals** tab in Fitness shows how many goals moved on since you last opened it. A goal is done when it reaches the target that applies now (unless that level moves on by itself); harder levels are there to raise it later.

A goal that increases a value can take its progress from a routine that tracks an amount: choose the routine under **Progress from a routine** in the goal editor. Every amount you add or subtract on the routine is added to the goal, e.g. km run toward a 100 km goal. Deleting the routine keeps the goal and its progress.

Mark a task, routine or goal as **Important** in the editor or with the switch in its ⋯ menu. It gets a red flag and is listed first within its group (on Today right after overdue entries).

Assign one or more categories (up to 10) when editing a task, routine or goal by tapping their chips; type a name to create a new one. Open **Settings → Categories** to add, rename, recolor or remove categories. Removing a category leaves its entries in the planner as uncategorized. Use the search field and category filter in each list to find related entries. Each list can be ordered **By due date** or in **My own order** (chosen per device); in your own order, move entries with the ↑/↓ buttons, and the order is saved with your planner.

## Trips: export, import and packing

- **Export / import:** in the list of trips (tap the trip name under the switch), *Export this trip* saves it as a file; *Import from file* (or pasted text) adds it as a new trip. Files of the former stand-alone trip planner can be imported too. *Link & QR code* shows a link and a QR code that add a copy of the trip (without ticks) on another device after a confirmation.
- **Packing list:** name and quantity are edited right in the list; ↑/↓ and the category field move an entry, deleting asks first (and can be undone). Categories fold. *Insert example entries* can be undone.
