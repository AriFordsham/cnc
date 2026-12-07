# Commitments & Consequences

Web app per `SPEC.md` (v2).

## Run
```bash
npm install
npm run dev     # Vite dev server
npm run build   # tsc && vite build -> dist/
```

Without `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` the app runs in **demo mode** (localStorage store, seeded members: Admin Arlo, Scribe Sam, Schmuck Sue, Leader Lee, Alice, Bob). Pick a demo login on the Join screen to exercise Home / Feed / Meeting / Admin.

With Supabase env set, Google OAuth button is enabled and the live schema + Edge Function below are used for persistence.

## Backend (Supabase)

1. Create a project. Enable Google provider in Auth > Providers.
2. Apply `supabase/migrations/001_init.sql` (SQL Editor or `supabase db push`).
3. Deploy Edge Function: `supabase functions deploy meeting` (requires `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` secrets set in the project).
4. Seed first Admin:
   ```sql
   insert into public.members (auth_user_id, email, display_name, is_admin)
   values ('<auth.users id>', 'you@example.com', 'You', true);
   ```
   (The Google Auth user must be created first by signing in once; the Edge Function's `validate-code` then provisions the member row for invitees.)
5. GH Pages: add repo secrets `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`; workflow `.github/workflows/gh-pages.yml` deploys `dist/` on push to `main`. Enable Pages > Source: GitHub Actions.

## Status / known limits

- Frontend data layer is wired to the local demo store; live read/write wiring to Supabase tables (beyond OAuth) is pending the real project keys — schema + Edge Function are ready for that switch.
- Meeting drafts are localStorage as per spec (R19); Finish/Undo/force-discard logic mirrors in both the demo store and the Edge Function.
