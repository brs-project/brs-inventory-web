# Testing against a scratch database

This runs the app on your own computer, against a local copy of a backup. Nothing you save there reaches the live database.

**Never test with `npm run dev`.** `.env`, `.env.local` and the default in `src/services/supabaseClient.ts` point at the live database. Always use `npx vite --mode scratch`, which refuses to start unless the database is on `127.0.0.1`.

**Status:** every step was run on 2026-12-29 with a real local Supabase, and all tabs loaded signed in as Admin and as Operator.

Run every command in PowerShell from the `inventory-web` folder.

## Once only

1. In Docker Desktop, open **Settings > Resources > Network** and set **Port binding behavior** to bind to localhost by default. Apply and restart. Without this, other computers on your network could open the local database, and the restore script refuses to run. If the setting is somewhere else in your version, search the settings for "port binding".
2. The first start downloads the Supabase images, which are large.

No Supabase login or link is needed. Never run `supabase login`, `supabase link` or `supabase db push` for this.

## 1. Check that Docker is ready

```powershell
docker image inspect postgres:17-alpine --format '{{.Id}}'
```

## 2. Start the local Supabase

```powershell
npx supabase@3.8.0 start --workdir scripts/scratch
```

`--workdir scripts/scratch` matters. That folder has its own settings and no migrations, so the database starts empty and the backup can fill it.

## 3. Restore the 13:04 backup

```powershell
powershell -ExecutionPolicy Bypass -File scripts/scratch/restore.ps1 -Backup ..\backups\2026-12-29_130429_ddsmjjkjsvwvvpgyoblc
```

Continue only if the last line is `SCRATCH RESTORE PASSED`. The project name in the folder is only where the backup came from: the script has no address setting and writes only to the local database. It reads the backup and does not change it. Live passwords are removed from the copy, so live logins do not work there.

Keep the backup inside the `backups` folder. Docker remembers each folder it shares and will not start while one is missing, so never share a folder of this project with it.

## 4. Point scratch mode at it

```powershell
npx supabase@3.8.0 status -o env --workdir scripts/scratch
```

Create `.env.scratch.local` with the values it prints. Git ignores this file. Leave `.env` and `.env.local` alone.

```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<ANON_KEY>
SCRATCH_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY>
```

## 5. Make the test logins

```powershell
node scripts/scratch/seed-logins.ts
```

This makes one login per role: `scratch-admin@example.test`, and the same for `manager`, `accountant`, `auditor`, `operator` and `viewer`. They share one password, saved as `SCRATCH_LOGIN_PASSWORD` in `.env.scratch.local`. The helper stops unless that file points at `127.0.0.1`. It needs Node 22.18 or later. You can run it again safely.

## 6. Open the app

```powershell
npx vite --mode scratch
```

Open <http://127.0.0.1:5174/brs-inventory-web/>. **Check the port: 5174 is scratch, 5173 is live.** Before saving anything, open the browser's Network tab and check that requests go to `127.0.0.1:54321`.

The records run from 1 October to 22 December 2026. If a tab looks empty, check its date filter first. Masters lists 3 of the 9 parties, because the others are dummy records with types it does not show.

## Stop, or start again

Stop and keep the data:

```powershell
npx supabase@3.8.0 stop --workdir scripts/scratch
```

Stop and delete the scratch data, to restore afresh from step 2:

```powershell
npx supabase@3.8.0 stop --no-backup --workdir scripts/scratch
```

Always include `--workdir scripts/scratch`, and never add `--all`.
