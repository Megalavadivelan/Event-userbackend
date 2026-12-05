# Event User Backend

## Eventora AI chatbot

The authenticated `POST /chatbot/ask` endpoint reads event records through the
existing User Side Event model and MongoDB connection. It returns an answer and
matching public event details, including status and an upcoming-event countdown.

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

## Login event reporting

Set `ADMIN_BACKEND_URL` to the Admin Backend origin (for example,
`https://admin-backend.example.com`) and set `LOGIN_EVENT_HMAC_SECRET` to the
same secret configured in the Admin Backend. Do not use a `VITE_` variable or
commit either value. The backend posts password and Google login outcomes to
`/security/login-events`; events contain a server-generated ID and UTC time,
the login method and status, a normalized email, and backend-derived IP plus
parsed browser/device details. Credentials and tokens are never included.

Requests are signed over the exact JSON body with HMAC-SHA256. The timestamp
header uses Unix seconds; failed deliveries time out after two seconds, are
logged without event contents, and do not block login. The event ID in the body
is the idempotency key, so the Admin Backend should enforce uniqueness there.
The locally available Admin Backend source does not currently include this
route, so verify that its deployed API accepts the supplied contract before
enabling this configuration.
