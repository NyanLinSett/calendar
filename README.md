# Personal Calendar

A personal calendar with four Singapore-time work blocks per day, a categorized DUMP inbox, exact-time events, and weekly progress.

## Development

Requires Node.js 22+ and pnpm 11.25.0. Run `pnpm install --frozen-lockfile`, `pnpm build`, then `pnpm dev`. Open `http://localhost:3000`. Run `pnpm test` for scheduling and sync tests.

The build bundles the pinned Supabase client into `dist/vendor/supabase.js` and writes the public browser configuration from `config/public.json`, with optional `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `CALENDAR_SYNC_ENABLED` overrides. Use `CALENDAR_SYNC_ENABLED=false pnpm build` for a browser-local build. No secret or service-role key belongs in the frontend or repository.

## Calendar behavior

Capture a task, choose one of seven types, then drag it into a block or choose its date in the editor. Click anywhere on the card to edit; checkboxes work separately. Time tasks accept 24-hour entry such as `9`, `21`, `21:30`, and `2130`. Long Time tasks appear as linked parts across their blocks and count once in weekly progress. Gaps belong to the upcoming block; 10:30–18:30 spans all four blocks.

Weeks start Monday. Left/right keys navigate by the current day/week view. `1`/`7` switch views, `T` returns to today, `N` captures a task, `D` toggles DUMP, and `?` opens help. Navigation can be hidden with the top-left sidebar control. Display preferences remain local to each browser.

At midnight in Asia/Singapore, unfinished ordinary tasks return to DUMP. Completed tasks and Time events retain their dates. Rollover catches up on reopening. Independent Calendar and DUMP filters allow multiple task types. **This week** opens live completed/scheduled counts with expandable task lists. It never opens automatically. Each task counts once per planned week, including plans returned to DUMP or deleted.

## Supabase

The Personal Calendar project is in Singapore. `supabase/schema.sql` is a setup template matching the deployed schema; replace its placeholder owner email before applying it to another project. `calendar_entries` contains versioned task and weekly-history records. Row-level security restricts access to the configured owner account; the browser uses only a publishable key. No anonymous access is granted.

The `calendar_apply_changes` RPC applies atomic batches, checks versions and changed fields, and rejects conflicting edits. Changes to different fields can merge. Realtime delivers updates to other open devices. Focus/reconnection checks lightweight version headers and fetches only changed records. Local changes are persisted in a retry queue during connection interruptions. The UI displays whether changes are synced, pending, offline, or need conflict review.

The local storage key `fourfold.v1` is retained solely for compatibility with existing calendars. Sync caches are scoped to the Supabase project and signed-in user. On first connection, existing local-only records are imported; matching cloud IDs win. Export the existing live calendar before migrating to a new hostname. V2 JSON backups include task times and weekly history; V1 backups remain accepted.

## Vercel

`vercel.json` builds the static output with `pnpm build` and deploys `dist/`. Set Supabase Auth's Site URL and allowed redirect URLs to the final Vercel hostname before using email confirmations there. Local sign-in uses Supabase's default `http://localhost:3000` Site URL. Pushes to the linked GitHub main branch trigger a Vercel deployment. Sign in with the existing calendar account on each device. To move tasks from an older hostname, export a V2 backup there and import it after signing in on the new hostname.

## Weekly targets

A collapsible checklist below the navigation toolbar follows the displayed Monday–Sunday week in day and week views. Targets can be added, edited, checked and deleted; they stay with their original week and do not affect scheduled-task reports. The collapse preference stays on each browser. Targets are included in V2 backups and use their own owner-restricted `calendar_weekly_targets` table, Realtime channel and retry queue, so older open clients cannot modify them. Apply `supabase/weekly-targets.sql` after the base schema when setting up another project.

## Recurring tasks

Scheduled tasks can repeat every day or on selected weekdays, keeping the title, block and exact Time window. Each occurrence is a separate task with its own completion and weekly-report entry. Editing supports one occurrence or this and future occurrences. Stop repeating removes upcoming unfinished occurrences while retaining completed and past work. Missed ordinary occurrences return to DUMP under the existing rollover rule. Series rules are included in V2 backups and stored in `calendar_recurring_tasks` with owner-only access and their own offline retry queue. Occurrences use deterministic IDs, and the server acknowledges simultaneous generation without duplication. Apply `supabase/recurring-tasks.sql` after the base schema and weekly-targets setup for a fresh project.
