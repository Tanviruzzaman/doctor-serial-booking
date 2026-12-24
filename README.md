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

Not built yet: SMS and push notifications, multiple chambers per doctor, doctor self sign-up, full Bangla language. The mobile app does not show F1–F4 yet.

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
| PUT | `/me` | logged in | `{travel_minutes}` for "leave home by" |
| GET | `/doctors/{id}/leaves` | anyone | Upcoming leave |
| POST | `/doctors/{id}/leaves` | doctor, their staff, admin | `{from_date, to_date?, reason?}`; cancels bookings in it |
| DELETE | `/doctors/{id}/leaves/{leaveId}` | doctor, their staff, admin | Remove a leave |
| POST | `/appointments/{id}/check-in` | patient (`{code}`), staff, doctor, admin | Arrived at the chamber |
| POST | `/queue/{doctorId}/delay` | staff, doctor, admin | `{minutes, note?}` running late; 0 clears |
| POST | `/queue/{doctorId}/settings` | staff, doctor, admin | `{require_checkin: true/false}` |
| GET | `/doctors?q=&specialty=&area=` | anyone | Search doctors |
| GET | `/doctors/{id}` | anyone | Doctor with weekly schedule |
| GET | `/doctors/{id}/slots?date=` | anyone | Free serials on a date |
| PUT | `/doctors/{id}/schedules` | admin, that doctor | Replace the weekly schedule |
| POST | `/appointments` | patient | Book a serial `{doctor_id, date}` |
| DELETE | `/appointments/{id}` | patient | Cancel |
| GET | `/appointments/my` | patient | My bookings |
| GET | `/queue/{doctorId}?date=` | anyone | Live queue (+ your place and wait if logged in) |
| GET | `/queue/{doctorId}/list?date=` | staff, doctor, admin | Full patient list |
| POST | `/queue/{doctorId}/next` | staff, doctor, admin | Call next patient |
| POST | `/queue/{doctorId}/pause` | staff, doctor, admin | `{paused: true/false}` |
| POST | `/appointments/{id}/done` | staff, doctor, admin | Mark done |
| POST | `/appointments/{id}/no-show` | staff, doctor, admin | Mark no-show |
| POST | `/walk-in` | staff, admin | Add walk-in `{doctor_id, name, phone?}` |
| GET/POST/PUT/DELETE | `/admin/doctors[/{id}]` | admin | Manage doctors (DELETE deactivates) |
| GET/POST | `/admin/staff` | admin | Staff accounts |
| GET | `/reports?from=&to=` | admin | Bookings per day, no-show rate, avg minutes |

Staff can only manage the doctor they are linked to; doctors only themselves.

## Database changes from the plan

The tables follow section 5 of the plan, plus: `users.doctor_id` (which doctor a staff member
works for), `doctors.area` and `doctors.active`, one schedule row per doctor per weekday,
`appointments.patient_name / patient_phone / is_walk_in / done_at` (walk-ins without an account),
and `queue_status.last_called_at`. See `backend/migrations/`.
