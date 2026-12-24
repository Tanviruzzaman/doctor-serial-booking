# Doctor Serial Booking

Patients book a serial number online, see the live queue ("Now serving #7, you are #12")
and an estimated waiting time. Clinic staff move the queue forward with one button.
The full project plan is in [docs/PLAN.md](docs/PLAN.md).

```
doctor-serial-booking/
  backend/   Node.js + Express REST API, MySQL (Knex migrations)
  web/       React (Vite) website: patients, staff desk, doctor panel, admin panel
  mobile/    Flutter patient app (Android / iOS)
  docs/      Project plan
```

## What works now (the "Must have" list)

| Feature | Where |
|---|---|
| Phone + password login, roles (patient, staff, doctor, admin), hashed passwords | all |
| Admin: add / edit / remove doctors, weekly schedule and daily limit, staff accounts, reports | web `/admin` |
| Patient: search doctors, see schedule and free serials, book, cancel, history | web + app |
| Automatic serial number inside a locked transaction + `UNIQUE` key (no two patients get the same number) | backend |
| Staff desk: today's list, **Next patient**, done, no-show, walk-in, pause / resume | web `/staff` |
| Doctor: runs their own queue (same controls as the staff desk), schedule and leave | web `/doctor` |
| Live queue with estimated wait, auto-refresh every 10 s | web + app |

## Save patients' time (F1–F4, added 24 Dec 2026)

| Feature | Where |
|---|---|
| **Expected time** at booking ("Serial #12, about 7:40 PM") and **"Leave home by"** using the patient's travel time | web: doctor page, live queue, My bookings |
| **Check-in** with today's 4-digit desk code (or by staff). Optional per doctor: *call only checked-in patients*, so anyone not there is **skipped** and **rejoins** after 2 more patients when they arrive | web: live queue, `/staff`, `/doctor` |
| **Running late** (15/30/60 min, with a note): every expected time moves, and patients see the notice | web: `/staff`, `/doctor`, live queue, My bookings |
| **Leave / holiday:** block dates, bookings on them are cancelled and patients see why; new bookings are refused | web: `/staff`, `/doctor`, doctor page |

Feature plan and reasons: [docs/SAAS-FEATURE-PLAN.md](docs/SAAS-FEATURE-PLAN.md). Full design: [docs/SYSTEM-DESIGN.md](docs/SYSTEM-DESIGN.md).

## Several chambers per doctor (F5, added 24 Dec 2026)

A **chamber** is where and when a doctor sits: a hospital (or a private address), fee, room, weekly
schedule with a daily limit, its own serial numbers, live queue and check-in code. Real doctors often sit
in 2–3 places (a hospital in the morning, a diagnostic centre in the evening, a home chamber on Friday).

| Feature | Where |
|---|---|
| Doctor page lists every chamber; the patient picks one, then a date (it jumps to the next day that chamber sits) | web `/doctors/{id}` |
| Doctor adds, edits, schedules and switches off chambers; times may not overlap between chambers | web `/doctor`, admin `/admin` → Chambers |
| Staff desk and doctor panel pick which chamber's queue to run (today's chamber first) | web `/staff`, `/doctor` |
| Search by area or hospital finds a doctor by any of their chambers | web + API |

Demo: Dr. Mahmudul Hasan sits at Padma General Hospital (Sat–Wed mornings) and Nobanno Diagnostic
(Thu–Fri evenings, Room 204), after `npm run seed`.

## Doctors join by themselves (F6 + F13, added 24 Dec 2026)

| Feature | Where |
|---|---|
| "Join as a doctor": name, phone, password, specialty, degree, BMDC no., experience, languages, about | web `/doctor-signup` (menu "For doctors", home page, sign-up page) |
| New doctors are **pending**: they can add chambers and hours, but patients can't see or book them yet | web `/doctor` |
| Admin checks the BMDC number and approves, or rejects with a reason; each decision is kept in `audit_log` | web `/admin/verify` |
| Rejected doctor sees the reason, fixes the profile and it goes back to pending; after approval the BMDC no. is locked | web `/doctor` → My profile |
| Approved doctors get a **✔ BMDC verified** badge; experience, languages and about show on their page | web doctor list and page |

Demo after `npm run seed`: Dr. Shirin Akhter (01799999991 / doctor123) is waiting in the admin's verification queue.

## Hospitals all over Bangladesh (F7, added 24 Dec 2026)

| Feature | Where |
|---|---|
| Hospitals, clinics and diagnostic centres of all 64 districts, imported from OpenStreetMap | `npm run import:osm -- bangladesh` |
| Filter hospitals by division and district (English and Bangla names) | web `/hospitals` |
| Doctor can't find their hospital → **Add a missing hospital** in the chamber form. They can use it at once; it is public after the admin approves it | web `/doctor` → Chambers |
| Admin approves, rejects with a reason, or **merges** a request into the same place already listed (the chamber moves there) | web `/admin/verify/hospitals` |

The import downloads one district at a time from the free Overpass servers, which are often busy:

```bash
npm run import:osm                           # Rajshahi district
npm run import:osm -- dhaka                  # one district (old spellings like Bogra, Comilla work)
npm run import:osm -- division khulna        # one division
npm run import:osm -- bangladesh             # all 64 districts, 10-30 minutes
npm run import:osm -- bangladesh --from feni # carry on after an interrupted run
```

Places with no name, or only a generic one like "Clinic" or "Community clinic", are skipped. Running it again updates the same places and never deletes. It prints the districts that failed, so you can run them again.
Demo after `npm run seed`: Dr. Shirin Akhter asked for "Green Leaf Clinic", which waits in the admin's queue.

## Doctors add their own assistants (F8, added 24 Dec 2026)

| Feature | Where |
|---|---|
| Doctor invites an assistant by name and phone and gets a 6-digit code (valid 7 days) to give them in person | web `/doctor` → My assistants |
| Assistant joins with phone + code (new login, or their existing patient account's password) and runs the queue desk | web `/join-staff` (linked from Log in) |
| Doctor makes a new code, cancels an invite, or removes an assistant (their login becomes a patient account) | web `/doctor` → My assistants |

Only a hash of the code is stored; 5 wrong tries close the invite; at most 5 assistants and open invites per doctor.

## Log in with an SMS code, and SMS alerts (F10 + F14, added 25 Dec 2026)

| Feature | Where |
|---|---|
| Log in or create an account with a 6-digit SMS code, no password (the password option stays) | web `/login`, `/register` |
| Alerts: booked (with time), you're next, 3 patients before you, running late, leave, 8 AM reminder | SMS + 🔔 bell, web `/notifications` |
| Every SMS with its status (pending, sent, failed); failed ones retried after 1, 5, 15 minutes | web `/admin/messages` |

**Test mode (the default):** no SMS company is set up yet, so nothing is sent and nothing costs money. Messages are
printed in the API window, OTP codes are also shown on screen (not when `NODE_ENV=production`), and the admin's
SMS tab lists them. To send real SMS, open an account with a Bangladeshi SMS gateway (it needs your NID and prepaid
balance), then put two lines in `backend/.env` (see `.env.example`):

```
SMS_PROVIDER=http
SMS_HTTP_URL=https://<gateway>/send?api_key=<KEY>&senderid=<ID>&number={phone880}&message={text}
```

Not built yet: push notifications, profile photo, full Bangla language.
The mobile app does not show F1–F5 yet, but it still works: without a chamber, the server picks the doctor's chamber for that day.

## 1. Install once

- **Node.js** 20 or newer (you have it).
- **MySQL 8** — install [MySQL Community Server](https://dev.mysql.com/downloads/mysql/) or
  [XAMPP](https://www.apachefriends.org/) (XAMPP's MariaDB works too). Remember the root password.
  On this PC Windows reserves ports 3290–3389 (Hyper-V/WSL), so MySQL cannot use 3306:
  XAMPP's `C:\xampp\mysql\bin\my.ini` was changed to `port=4306` (backup: `my.ini.bak-3306`)
  and `backend/.env` has `DB_PORT=4306`. Check with `netsh int ipv4 show excludedportrange protocol=tcp`.
- **Flutter** — already installed with FVM: `C:\Users\Admin\fvm\versions\3.44.0\bin\flutter.bat`,
  or run `fvm use 3.44.0` inside `mobile/` and then use `fvm flutter ...`.

## 2. Backend

```bash
cd backend
npm install
copy .env.example .env      # then set DB_PASSWORD and JWT_SECRET in .env
npm run setup               # creates the database, the tables and demo data
npm run dev                 # API on http://localhost:4000/api
npm test                    # API tests (in-memory SQLite, MySQL not needed)
```

`npm run setup` = `db:create` + `migrate` + `seed`. **The seed deletes all data**: run `npm run seed`
again only when you want a fresh demo.

Demo accounts (password in brackets):

| Role | Phone | Password |
|---|---|---|
| Admin | 01700000000 | admin123 |
| Doctor (Dr. Abdur Rahim) | 01711111111 | doctor123 |
| Staff of Dr. Rahim | 01800000001 | staff123 |
| Patient | 01900000001 | patient123 |
| Patient | 01900000002 | patient123 |
| Doctor waiting for verification (Dr. Shirin Akhter) | 01799999991 | doctor123 |

The three demo doctors sit every day except Friday, 17:00–21:00, 30 patients a day.

## 3. Website

```bash
cd web
npm install
npm run dev                 # http://localhost:5173
```

During development Vite forwards `/api` to the backend on port 4000.
For production: `npm run build`, then serve `web/dist` and set `VITE_API_BASE` to the API address.

## 4. Mobile app (Flutter)

```bash
cd mobile
flutter pub get
# Android emulator (10.0.2.2 is your laptop as the emulator sees it):
flutter run
# Real phone on the same Wi-Fi: use your laptop's IP (ipconfig → IPv4 Address)
flutter run --dart-define=API_BASE=http://192.168.0.105:4000/api
```

If the phone cannot connect, allow Node.js through Windows Firewall (private networks).
The app is for patients; staff, doctors and the admin use the website.

## How the queue works

- **Booking:** the queue row for (doctor, date) is locked, the daily limit is checked, and the
  new serial is the highest serial + 1. Cancelled serials are not reused. One active booking per
  patient per doctor per day. Bookings up to 30 days ahead (`MAX_BOOKING_DAYS_AHEAD`).
- **Walk-ins** get the next serial too, already checked in. The daily limit does not stop staff from adding them.
- **Next patient:** the patient being seen becomes *done*; the next serial in call order is called
  (no-shows and cancellations are skipped). With *call only checked-in patients* on, Next calls the first
  checked-in patient, and anyone before them who hasn't arrived is marked skipped. When a skipped patient
  checks in, they are called after at most 2 more patients. Next also clears a running-late notice.
- **Expected time** = when the queue starts (session start, or now if running, moved later by a
  running-late notice) + patients ahead × average minutes per patient. The time given at booking is saved in
  `appointments.expected_at`, so it can be compared with the real call time for the report.
  "Leave home by" = expected time − travel time − 10 minutes.
- **Estimated wait** = patients still ahead of you (waiting or being seen) × average minutes per
  patient. The average starts at 10 and is updated on every "Next" with the real gap:
  `new = 0.7 × old + 0.3 × gap`. Gaps under 1 or over 120 minutes, and the time the queue
  was paused, are not counted.
- "Today" is the date in `APP_TZ` (Asia/Dhaka).

## API

All endpoints are under `/api`. Send the token from login as `Authorization: Bearer <token>`.
Errors are `{"error": "CODE", "message": "..."}`.

| Method | Endpoint | Who | Purpose |
|---|---|---|---|
| POST | `/register` | anyone | Create a patient account |
| POST | `/login` | anyone | Log in, get a token |
| GET | `/me` | logged in | Current user |
| POST | `/doctors/signup` | anyone | Doctor sign-up `{name, phone, password, specialty, degree, bmdc_no, experience_years?, languages?, about?}`; starts **pending** |
| GET/PUT | `/doctors/me` | doctor | Own profile with status and rejection reason; edit it (BMDC no. locked once approved) |
| GET | `/admin/verifications?status=pending` | admin | Doctors waiting (or rejected/approved), with chambers and history |
| POST | `/admin/doctors/{id}/approve` · `/admin/doctors/{id}/reject` | admin | Approve, or reject `{reason}` |
| PUT | `/me` | logged in | `{travel_minutes}` for "leave home by" |
| GET | `/doctors/{id}/leaves` | anyone | Upcoming leave |
| POST | `/doctors/{id}/leaves` | doctor, their staff, admin | `{from_date, to_date?, reason?}`; cancels bookings in it |
| DELETE | `/doctors/{id}/leaves/{leaveId}` | doctor, their staff, admin | Remove a leave |
| POST | `/appointments/{id}/check-in` | patient (`{code}`), staff, doctor, admin | Arrived at the chamber |
| POST | `/queue/{doctorId}/delay` | staff, doctor, admin | `{minutes, note?}` running late; 0 clears |
| POST | `/queue/{doctorId}/settings` | staff, doctor, admin | `{require_checkin: true/false}` |
| GET | `/doctors?q=&specialty=&area=&hospital_id=` | anyone | Search approved doctors (each with `chambers`) |
| GET | `/doctors/{id}` | anyone | Doctor with chambers, all schedules and upcoming leave |
| GET | `/doctors/{id}/slots?date=&chamber_id=` | anyone | Free serials on a date in a chamber |
| PUT | `/doctors/{id}/schedules?chamber_id=` | admin, that doctor | Older form of `PUT /chambers/{id}/schedules` (first chamber by default) |
| GET | `/chambers?doctor_id=&all=` | anyone (`all=1`: that doctor, admin) | A doctor's chambers with schedules |
| GET | `/chambers/{id}` | anyone | One chamber |
| POST | `/chambers` | doctor (own), admin (`doctor_id`) | Add `{hospital_id?, name?, address?, area?, room?, fee?}` |
| PUT | `/chambers/{id}` | that doctor, admin | Edit, or `{active: true/false}` |
| DELETE | `/chambers/{id}` | that doctor, admin | Switch off (refused while patients are booked) |
| PUT | `/chambers/{id}/schedules` | that doctor, admin | Replace the weekly schedule |
| POST | `/appointments` | patient | Book a serial `{chamber_id, date}` (or `{doctor_id, date}`) |
| DELETE | `/appointments/{id}` | patient | Cancel |
| GET | `/appointments/my` | patient | My bookings |
| GET | `/queue/{doctorId}?date=&chamber_id=` | anyone | Live queue (+ your place and wait if logged in). All `/queue` routes take `chamber_id` |
| GET | `/queue/{doctorId}/list?date=` | staff, doctor, admin | Full patient list |
| POST | `/queue/{doctorId}/next` | staff, doctor, admin | Call next patient |
| POST | `/queue/{doctorId}/pause` | staff, doctor, admin | `{paused: true/false}` |
| POST | `/appointments/{id}/done` | staff, doctor, admin | Mark done |
| POST | `/appointments/{id}/no-show` | staff, doctor, admin | Mark no-show |
| POST | `/walk-in` | staff, doctor, admin | Add walk-in `{doctor_id, chamber_id?, name, phone?}` |
| GET/POST/PUT/DELETE | `/admin/doctors[/{id}]` | admin | Manage doctors (DELETE deactivates) |
| GET/POST | `/admin/staff` | admin | Staff accounts |
| GET | `/staff` | doctor | My assistants and open invites |
| POST | `/staff/invites` | doctor (approved) | `{name, phone}` → `{invite, code}`; the code is shown only once |
| POST · DELETE | `/staff/invites/{id}/code` · `/staff/invites/{id}` | doctor | New code · cancel the invite |
| DELETE | `/staff/{userId}` | doctor | Remove my assistant |
| POST | `/staff/join` | anyone | `{phone, code, password, name?}` → login token as the doctor's assistant |
| POST | `/otp/send` | anyone | `{phone, purpose: login \| register}` → `{sent, expires_in, dev_code}` (`dev_code` only in test mode) |
| POST | `/otp/login` · `/otp/register` | anyone | `{phone, code}` · `{phone, code, name}` → `{token, user}` |
| GET | `/notifications` | logged in | My alerts and unread count; `POST /notifications/read-all`, `/notifications/{id}/read` |
| GET | `/admin/notifications?status=` | admin | The SMS outbox, newest 100 |
| GET | `/sms-mode` | anyone | `{test_mode, provider}` |
| GET | `/reports?from=&to=` | admin | Bookings per day, no-show rate, avg minutes |
| GET | `/hospitals?q=&district=&division=&type=&bookable=1&mine=1` | anyone | Listed hospitals (`mine=1`: also the ones you asked for) |
| GET | `/hospitals/meta/districts` | anyone | 8 divisions and 64 districts, with hospital counts |
| GET | `/hospitals/{id}` | anyone | Hospital with its doctors (a waiting one: only the admin and who asked) |
| POST | `/hospitals` | admin (listed at once), doctor (waits) | `{name, district, type?, address?, phone?}`; same name in the district → 409 `HOSPITAL_EXISTS` with `hospital_id` |
| GET | `/hospitals/mine/requests` | logged in | Hospitals I asked for, with status and reason |
| PUT/DELETE | `/hospitals/{id}` | admin | Edit; delete (refused while chambers use it) |
| GET | `/admin/hospital-requests?status=pending` | admin | Requests with who asked, chambers and possible duplicates |
| POST | `/admin/hospitals/{id}/approve` · `/reject {reason}` · `/merge {into_id}` | admin | Decide a request |

Staff can only manage the doctor they are linked to; doctors only themselves.

## Database changes from the plan

The tables follow section 5 of the plan, plus: `users.doctor_id` (which doctor a staff member
works for), `doctors.active`, `appointments.patient_name / patient_phone / is_walk_in / done_at`
(walk-ins without an account), and `queue_status.last_called_at`. Since F5 a doctor's place, fee and
schedule live in **`chambers`**: schedules are one row per chamber per weekday, and serial numbers and
the live queue are per chamber per day. Since F6 `doctors.status` (pending, approved, rejected) decides who
is public, `doctors.bmdc_no` is unique, and `audit_log` records verification decisions. The full, current table list is in
[docs/SYSTEM-DESIGN.md](docs/SYSTEM-DESIGN.md), section 7. See `backend/migrations/`.

Before a migration that changes existing tables, back up the database (the `backups/` folder is ignored by git):
`mysqldump -h 127.0.0.1 -P 4306 -u root -p doctor_serial > backups/doctor_serial-YYYYMMDD.sql`
