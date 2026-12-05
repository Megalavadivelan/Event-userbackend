# Event User Backend

## Eventora AI chatbot

The authenticated `POST /chatbot/ask` endpoint reads the existing User Side
Event collection. Event names, categories, dates, statuses, and countdowns are
matched and filtered deterministically; individual facts and verified Eventora
help answers are returned without asking Gemini to infer database values.
Gemini receives only the single matched event when a natural-language overview
is needed. The response remains `{ success, answer, events }`.

Configure `GEMINI_API_KEY` in the backend environment. `GEMINI_MODEL` is
optional and defaults to `gemini-3.5-flash-lite`. For local development, put
these settings in the Backend root `.env` file; `index.js` loads it before the
routers are imported. For Vercel, add them to the Backend project's Environment
Variables for Production and redeploy. Vercel supplies those values directly to
the serverless runtime. Never use a `VITE_` variable for provider credentials.
The existing `MONGO_URI` and `JWT_SECRET` settings are also required by the
User Side API.

The Gemini free tier has usage limits, and Google states that free-tier content
may be used to improve its products. Avoid sending sensitive user information
through this chatbot unless that use is disclosed and appropriate.

The User Side frontend defaults to `https://event-userbackend.vercel.app`.
Set `VITE_USER_API_URL` to the User Side API base URL only when using a local or
alternate backend deployment.

Chatbot request logs contain only the method, path (without query parameters),
HTTP status, and a fixed or sanitized response message. They never include
request bodies, bearer tokens, or provider credentials.
