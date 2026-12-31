# workout-app

A small personal workout app. Plain HTML, CSS and JavaScript on GitHub Pages, data and login in Supabase, daily plan from Groq through a Supabase Edge Function.

- `supabase/functions/plan/rules.js`: the number rules
- `supabase/functions/plan/ladder.js`: how each exercise gets harder, and the research behind it
- `supabase/functions/plan/planner.js`: builds and saves the daily plan
- `supabase/functions/plan/coach.js`: the six month goal and the advice on settings
- `supabase/functions/plan/index.ts`: the Edge Function, signed in users only
- `reminders.js`: tells the person when the next reminder comes
- `supabase/functions/remind/index.ts`: sends the reminders, called by the database every 5 minutes when one is due
- `android/`: the Android app. It shows this same web app and can open the phone's notification settings. GitHub builds it (`.github/workflows/android.yml`)
- `supabase/schema.sql`: the database, with Row Level Security on every table
- `privacy.html`: the privacy policy, also linked from the app
- `streak.js`: the 35 day board
- `npm test`: checks the rules

The key in `app.js` is the Supabase publishable key, which is meant to be public. The Groq key lives only in Supabase secrets. The key that signs the Android app lives only in GitHub secrets and with the owner.

Copyright Salmaan730. All rights reserved: you may look at this code, but not copy, publish or sell it.
