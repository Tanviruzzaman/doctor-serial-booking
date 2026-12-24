## The architecture

The project uses a **3-tier client–server architecture**: three layers that talk to each other over HTTP using a **REST API**.

```
 ┌─────────────── 1. PRESENTATION (what users see) ───────────────┐
 │  web/     React website  (patients, staff, doctors, admin)     │
 │  mobile/  Flutter app    (patients only)                        │
 └───────────────┬───────────────────────────────┬────────────────┘
                 │  HTTP + JSON  (fetch / http)  │  token in "Authorization: Bearer ..."
 ┌───────────────▼───────────────────────────────▼────────────────┐
 │  2. APPLICATION   backend/  Node.js + Express REST API           │
 │     routes  →  services  →  database (Knex)                      │
 └───────────────┬─────────────────────────────────────────────────┘
                 │  SQL (mysql2 driver), port 4306
 ┌───────────────▼─────────────────────────────────────────────────┐
 │  3. DATA          MySQL / MariaDB (XAMPP), database doctor_serial │
 └──────────────────────────────────────────────────────────────────┘
        side job:  scripts/import-osm.js  ──►  OpenStreetMap Overpass API
```

Here are the patterns used inside it, with the words to use in your report:

| Pattern | Where | Why |
|---|---|---|
| **Client–server, 3-tier** | web + mobile → backend → MySQL | One backend and one database serve both the website and the app. This is section 3 of your plan. |
| **REST API** | every URL under `/api/...` | Resources (doctors, appointments, queue) with GET, POST, PUT and DELETE. Every response is JSON. |
| **Layered backend** | `routes/` → `services/` → Knex | Routes handle HTTP, services hold the business rules, and Knex talks to the database. Each layer has one job. |
| **Monolith** | one Express app | One program is simple to run and deploy. That's right for a capstone; you don't need microservices. |
| **Stateless authentication (JWT)** | `middleware/auth.js` | After login the server gives a signed token, and the client sends it with every request. The server stores no login sessions. |
| **Role-based access control (RBAC)** | `requireAuth('staff', 'admin')` | Patient, staff, doctor and admin each see and do different things. |
| **Single-page application (SPA)** | `web/` with React Router | The browser loads one page, and React swaps the screens without reloading. |
| **Polling for live data** | `usePoll(..., 10000)` and Flutter's `Timer.periodic` | The live queue asks the server every 10 seconds. That's simpler than WebSockets, and your plan says to start this way. |
| **Database transaction + row lock** | `services/queue.js` → `book()` | Two patients booking at the same moment never get the same serial. |
| **Migrations + seeds** | `backend/migrations`, `backend/seeds` | The database structure is kept in code, so anyone can rebuild it with `npm run setup`. |

---

## The folder structure, and what each part does

```
doctor-serial-booking/
├── README.md                  how to install and run everything
├── docs/PLAN.md               your capstone plan
│
├── backend/                   ── APPLICATION TIER ──
│   ├── .env                   secrets: DB password, JWT secret (never commit)
│   ├── knexfile.js            how to connect to MySQL (host, port 4306, user)
│   ├── migrations/            database tables, as versioned code
│   │   ├── ..._init.js            users, doctors, schedules, appointments, queue_status
│   │   └── ..._hospitals.js       hospitals + doctor degree / BMDC / hospital_id
│   ├── seeds/01_demo.js       demo admin, doctors, staff, patients, hospitals
│   ├── scripts/
│   │   ├── create-db.js           creates the empty database
│   │   └── import-osm.js          downloads real hospitals from OpenStreetMap
│   ├── src/
│   │   ├── server.js          START HERE: connects to MySQL, starts listening on port 4000
│   │   ├── app.js             builds the Express app: middleware, routes, error handler
│   │   ├── config.js          reads .env into one object
│   │   ├── db.js              creates the Knex database connection
│   │   ├── middleware/auth.js login tokens, requireAuth(roles), canManageDoctor
│   │   ├── lib/util.js        HttpError, date helpers, phone check
│   │   ├── routes/            HTTP layer: read the request, check input, send the response
│   │   │   ├── auth.js            /register /login /me
│   │   │   ├── doctors.js         /doctors, slots, schedules
│   │   │   ├── hospitals.js       /hospitals
│   │   │   ├── appointments.js    book, cancel, my bookings, done, no-show, walk-in
│   │   │   ├── queue.js           live queue, staff list, next, pause
│   │   │   └── admin.js           manage doctors and staff, reports
│   │   └── services/queue.js  BUSINESS RULES: serial numbers, daily limit, wait time, Next
│   └── tests/                 12 automated API tests (in-memory SQLite, no MySQL needed)
│
├── web/                       ── PRESENTATION TIER (website) ──
│   ├── vite.config.js         dev server; forwards /api to localhost:4000
│   ├── index.html             the single HTML page and the fonts
│   └── src/
│       ├── main.jsx           START HERE: mounts React with the router and login state
│       ├── App.jsx            navigation bar, routes (URL → page), footer, role guard
│       ├── api.js             ONE place that calls the backend (fetch + token)
│       ├── auth.jsx           login state shared by every page (AuthContext)
│       ├── hooks.js           usePoll: load data, and optionally reload every N seconds
│       ├── content.js         fixed text: Bangla tips, specialties, steps
│       ├── index.css          the whole design (colours, cards, layout, phone view)
│       ├── components/        reusable pieces
│       │   ├── DoctorCard.jsx     HospitalCard.jsx
│       │   ├── QueueBoard.jsx     today's list + staff buttons (staff and doctor pages)
│       │   └── ScheduleEditor.jsx weekly days, hours and limit (doctor and admin pages)
│       └── pages/             one file per screen
│           ├── Home  Doctors  DoctorDetail  Hospitals  HospitalDetail   (public)
│           ├── Login  Register  MyBookings  QueueView                    (patient)
│           └── StaffPanel  DoctorPanel  AdminPanel                       (staff/doctor/admin)
│
└── mobile/                    ── PRESENTATION TIER (app) ──
    └── lib/
        ├── main.dart          START HERE: restores the login, shows Login or Home
        ├── api.dart           ONE place that calls the backend (same API as the web)
        └── screens/           login, doctors, doctor detail, my bookings, live queue
```

**Rule of thumb for where to put new code:**

| You want to… | Put it in… |
|---|---|
| change a business rule (limit, wait formula) | `backend/src/services/` |
| add a new URL | `backend/src/routes/`, then register it in `app.js` |
| add a column or table | a **new** file in `backend/migrations/` (never edit an old one) |
| add a screen | `web/src/pages/`, and a `<Route>` in `App.jsx` |
| reuse a piece of UI | `web/src/components/` |
| change colours or layout | `web/src/index.css` |

---

## How the parts connect: two journeys through the code

### Journey 1: a patient books a serial

```
Browser (DoctorDetail.jsx)
  │ 1. click "Book serial"  →  book()
  │ 2. api('/appointments', { method:'POST', body:{doctor_id, date} })      web/src/api.js
  │       adds header  Authorization: Bearer <token from localStorage>
  ▼
Vite dev server (vite.config.js)  forwards /api/...  →  http://localhost:4000/api/...
  ▼
backend/src/app.js
  │ 3. express.json() reads the body
  │ 4. app.use('/api', appointmentRoutes)
  ▼
routes/appointments.js  r.post('/appointments', requireAuth('patient'), ...)
  │ 5. requireAuth (middleware/auth.js): checks the token and loads req.user from MySQL
  │       (wrong role or no token → 401/403, and the request stops here)
  │ 6. checks doctor_id and date are present and valid
  │ 7. calls queue.book(ctx, {patientId, doctorId, date})
  ▼
services/queue.js  book()
  │ 8. starts a TRANSACTION (read committed on MySQL)
  │ 9. checks: doctor active? date not past and ≤ 30 days? doctor sits that weekday?
  │10. lockQueue(): SELECT ... FOR UPDATE on queue_status(doctor, date)
  │       → a second patient booking at the same moment WAITS here
  │11. already booked? daily limit full?
  │12. serial = highest serial + 1 → INSERT INTO appointments
  │13. COMMIT → the lock is released, and the next patient gets serial + 1
  ▼
MySQL  (appointments table; the UNIQUE(doctor_id, date, serial_no) key is the second safety net)
  ▼ JSON {id, serial_no: 5, status: 'booked', ...}  with status 201
Browser shows "Booked! Your serial number is 5"
```

When something goes wrong, the service throws an `HttpError` (for example `409 FULL`). The error handler at the bottom of `app.js` turns it into `{"error":"FULL","message":"No serial left"}`, and the page shows the message.

### Journey 2: staff press "Next patient", and the patient's phone updates

```
Staff browser  QueueBoard.jsx → api('/queue/7/next', POST)
   → routes/queue.js  requireAuth('staff','doctor','admin') + assertCanManageDoctor
   → services/queue.js callNext():
        patient "in_progress" → "done"
        lowest waiting serial → "in_progress", called_at = now
        avg_minutes_per_patient = 0.7 × old + 0.3 × real gap since the last call
        queue_status.current_serial = that serial
Patient phone  QueueScreen (Flutter) or QueueView.jsx (web)
   every 10 s → GET /api/queue/7?date=...  → services/queue.js queueView()
        counts the patients still ahead of you × average minutes = estimated wait
```

The two screens never talk to each other directly. They both read and write the **same database through the same API**. That is the main idea of this architecture.

### Connections summary

| From | To | How | Configured in |
|---|---|---|---|
| Website | Backend | `fetch('/api/...')` through the Vite proxy | `web/vite.config.js`, `web/src/api.js` |
| Flutter app | Backend | `http` package to `API_BASE` | `mobile/lib/api.dart` (`--dart-define=API_BASE=...`) |
| Backend | MySQL | Knex + mysql2, port **4306** | `backend/.env`, `backend/knexfile.js` |
| Import script | OpenStreetMap | HTTPS POST to the Overpass API | `backend/scripts/import-osm.js` |
| phpMyAdmin | MySQL | port 4306 | `C:\xampp\phpMyAdmin\config.inc.php` |

---

## Learning path: read the code in this order

Each step builds on the one before. Read the file, then try the small exercise.

**Step 1: the database (what is stored).** Open phpMyAdmin and look at the 6 tables, then read `backend/migrations/..._init.js`.
*Try:* find your own booking in `appointments` and match its columns to the migration.

**Step 2: how the server starts.** Read `server.js`, then `config.js`, `db.js` and `app.js`. Understand **middleware** (functions that run in order for every request) and how routes are attached.
*Try:* open http://localhost:4000/api/health and find the line in `app.js` that answers it.

**Step 3: a simple route.** Read `routes/auth.js` (register, login): input checks, `bcrypt.hash` for passwords, `signToken`.
*Try:* register with a 5-character password and find which line refuses it.

**Step 4: security.** Read `middleware/auth.js`: how the token is checked, how `requireAuth('admin')` blocks other roles, and `canManageDoctor`.
*Try:* call `/api/admin/doctors` without logging in and see the 401.

**Step 5: the heart of the project.** Read `services/queue.js` slowly, in this order: `slots`, `book`, `lockQueue`, `transaction`, `queueView`, `callNext`. This is what makes the project a capstone and not just a website, so explain it in your report and viva.
*Try:* change `AVG_WEIGHT` from 0.3 to 0.5, run `npm test`, and see which test fails and why.

**Step 6: tests.** Read `tests/api.test.js`. Every feature has a test, and "parallel bookings never share a serial" proves the concurrency fix.
*Try:* run `npm test` in `backend`.

**Step 7: the website's skeleton.** Read `main.jsx`, then `App.jsx` (routes and the role guard), `auth.jsx` (login state), `api.js` (all backend calls) and `hooks.js` (`usePoll`).
*Try:* add a new page `/about` with a route in `App.jsx`.

**Step 8: one full screen.** Read `pages/DoctorDetail.jsx`. It loads the doctor and slots with `usePoll` and books with `api()`, which is the same pattern as every other page. Then read `components/DoctorCard.jsx` and how it's reused on Home, Doctors and HospitalDetail.

**Step 9: the live queue end to end.** Read `components/QueueBoard.jsx` (staff) and `pages/QueueView.jsx` (patient). Open them in two browser windows and press Next.

**Step 10: the mobile app.** Read `mobile/lib/api.dart`. It's the same API as `web/src/api.js`, written in Dart. Then read `screens/queue_screen.dart` and compare it with `QueueView.jsx`.

**Step 11: outside data.** Read `scripts/import-osm.js`: calling an external API, retries, and turning raw data into your table.

---

## Suggested changes to the structure as the project grows

The current structure is right for the project's size. Do these when the code grows, not now:

1. **Backend: a service per area.** Only the queue has a service today; the doctor, hospital and admin logic lives inside their routes. When `routes/admin.js` (149 lines) grows, move its logic into `services/doctors.js` and `services/hospitals.js`, so every route file stays thin.
2. **Backend: a validation library.** Input checks are written by hand (`requireFields`, regexes). A library like **zod** gives one schema per request and clearer errors.
3. **Web: group files by feature** once there are around 20 pages:
   ```
   src/features/booking/   (DoctorDetail, MyBookings, QueueView)
   src/features/admin/     (AdminPanel split into Doctors, Hospitals, Staff, Reports)
   src/features/queue/     (StaffPanel, QueueBoard)
   ```
   `AdminPanel.jsx` (336 lines) is the first candidate to split.
4. **Notifications (next on your plan).** Add `backend/src/services/notify.js` (Firebase Cloud Messaging). Call it from `callNext()` when a patient reaches 3 or 1 patients ahead. Add a `device_tokens` table through a **new** migration.
5. **Real time (optional, later).** Replace 10-second polling with **Socket.IO**: `callNext()` emits an event and the pages listen. Only the queue screens change, because the architecture stays the same.
6. **Going online (week 13).** Host the backend and MySQL on one server, build the website (`npm run build`) and serve `web/dist`, and point the Flutter app's `API_BASE` at the https address.

In your report, describe it as: *"A three-tier client–server system with a RESTful Node.js/Express API, a React single-page web client and a Flutter mobile client, backed by MySQL. The backend uses a layered architecture (routes → services → data access), stateless JWT authentication with role-based access control, and database transactions with row-level locking to guarantee unique serial numbers under concurrent bookings."*

I can also turn this into a page with the diagrams that you can share with your supervisor or use in the report's design chapter.