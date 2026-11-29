# Daymile

Daymile is a personal planner for one-time tasks, daily and recurring routines, and goals. The interface defaults to English. Change it under **My workspace → Language**. The language choice is saved in the browser. Sign in with the same account on your computer and phone to see the same planner.

Under **My workspace → Appearance**, choose **System**, **Light** or **Dark**. The default follows your device. Your choice is saved in the browser.

On phones, **Today**, **Tasks**, **Routines** and **Goals** appear in the bottom navigation. The desktop layout puts the main navigation in the sidebar. Only the active view scrolls, so the navigation and page actions stay in place.

## Run locally

Use Node.js 24 or newer. The project uses JavaScript modules and has no external packages.

```sh
node scripts/dev.mjs
```

Open `http://127.0.0.1:4321` for the local preview. It uses a local sample workspace in `.tagesplan/preview.sqlite`.

```sh
node --test
node scripts/build.mjs
```

## Three layers

| Layer | Location | Responsibility |
| --- | --- | --- |
| UI | `src/ui/` | Interface, user input and HTTP endpoint |
| Model | `src/model/` | Validation, due dates, repeat intervals and progress |
| Data | `src/data/` | SQLite and Cloudflare D1 through a shared repository |

The UI calls the model, which uses the repository. Updates check the stored revision so simultaneous edits to different entries can both be saved.

Routines repeat from their selected start date. An incomplete occurrence stays due until the next one begins. Each new interval opens the routine again. With an optional end date, a routine can be checked off through that planner day and remains in the routines list as ended afterward. Use **My workspace** to remove the built-in examples.

Choose **Daily**, **Weekly** or **Selected weekdays**. Daily and weekly intervals start at 1. With selected weekdays, each chosen planner day has its own occurrence and quantity progress. A missed weekday ends at the planner day boundary.

Open an entry's three-dot menu to edit its settings. Use the checkbox to complete a simple task or routine. Select the title of a goal, a measured task or an active measured routine to expand its progress controls and notes. To log a task or routine in portions, enable **Track an amount** in its settings and enter a target, step size and optional unit. You can add or subtract the preset step or a custom amount. The entry counts as done once the target is reached. Task progress persists across planner days, while a routine starts at zero in its next interval.

The planner day starts at midnight by default. Change **My workspace → Day starts at** to keep late-night completions on the previous day. The setting applies across devices and follows the Europe/Berlin time zone. On clock-change days, an ambiguous cutoff uses the first occurrence. A cutoff in the spring gap moves forward by the length of the gap.

Entry status starts as **Open** (green), becomes **Due soon** (yellow) when the remaining part of its time window reaches the threshold, and becomes **Overdue** (red) at the deadline. Completion shows **Done** (blue). Change the default 25% threshold under **My workspace**. A dated task or goal defaults to the full due day when its start is blank. An optional deadline time makes a routine overdue within its active interval, on the last planner day. Each new interval has its own status.

The goal editor shows the start and target dates. Open **Adjust times** to set more precise hours.
Choose **Increase** or **Decrease** for a goal. For a decrease, the starting value defaults to the current value when you create the goal. Decimal values use a point or comma. Set a step size in the goal editor to adjust progress with **+** and **−** on the goal card. Use **Update progress** to enter an exact current value. A decreasing goal is reached when the current value reaches or falls below the target.

Assign a category when editing a task, routine or goal. Create one in the entry editor or open **My workspace → Manage categories** to add, rename or remove categories. Removing a category leaves its entries in the planner as uncategorized. Use the category filter in each list to find related entries.

## GitHub and hosting

Track the source in a GitHub repository. The hosted app uses ChatGPT Sites for sign-in and Cloudflare D1 for storage. The build writes the Worker to `dist/server/index.js`. The schema lives in `drizzle/` and the Sites configuration in `.openai/hosting.json`. A new Sites instance requires its own project ID.
