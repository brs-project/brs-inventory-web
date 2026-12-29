# Testing against a scratch database

**Not set up yet.** This note says what must be in place before anyone clicks through the app with test data.

`npm run dev` is not safe for testing. `.env`, `.env.local` and the default in `src/services/supabaseClient.ts` can all point at the live database, so anything saved on localhost may be saved live.

The plan is to run `npx vite --mode scratch` with the address of a local Supabase in `.env.scratch.local` (never committed). Vite reads that file last, so it wins over `.env.local`. If the file or the address is missing, Vite falls back to the live address. So this mode must check the address and refuse to start.

Add this to `vite.config.ts` **before** the first use of scratch mode:

```ts
import { defineConfig, loadEnv } from 'vite'

/** Scratch mode may only talk to this computer. A missing, live or any other address stops Vite. */
function requireLocalDatabase(mode: string) {
  if (mode !== 'scratch') return
  const address = loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL ?? ''
  const host = URL.canParse(address) ? new URL(address).hostname : ''
  if (host !== '127.0.0.1') {
    throw new Error(`Scratch mode refused: VITE_SUPABASE_URL must be on 127.0.0.1, not "${host || 'missing'}".`)
  }
}

export default defineConfig(({ mode }) => {
  requireLocalDatabase(mode)
  return { /* the current settings */ }
})
```

- Allow only `127.0.0.1`. Do not make a list of blocked addresses: a new live project would not be on it.
- The guard covers only `--mode scratch`. Plain `npm run dev` still uses the live address.
- Start Vite with `--host 127.0.0.1` as well. The current settings let other computers on the network open it.
- Before saving anything, check in the browser's Network tab that requests go to `127.0.0.1`.
