# Doctor Serial Booking: System Design

Version 1.0, 24 Dec 2026. This is the design for the complete SaaS software: every feature in
[SAAS-FEATURE-PLAN.md](SAAS-FEATURE-PLAN.md) (F1–F25). Each part says what is **built now** and what is
**planned**, so it can be used for both the build and chapter 4 of the capstone report.

Contents:
1. Goal and scope ·
2. Users and roles ·
3. Architecture ·
4. Technology ·
5. SaaS model ·
6. Backend structure ·
7. Database design ·
8. Appointment life cycle ·
9. Core algorithms ·
10. Main flows ·
11. API ·
12. Notifications ·
13. Live updates ·
14. Security and privacy ·
15. Non-functional requirements ·
16. Deployment ·
17. Testing ·
18. Moving from the current schema ·
19. Build plan

---

## 1. Goal and scope

**Problem:** patients in Bangladesh wait 3–8 hours at doctors' chambers because they don't know when their turn will come.

**Goal:** a patient books a serial from home, knows the expected time, leaves home at the right moment, and waits **about 10–15 minutes** at the chamber.

**In scope:** serial booking, the live queue, check-in, notifications, multiple chambers per doctor, doctor self sign-up with verification, all hospitals in Bangladesh, assistants, reports, payments (Phase 3).

**Out of scope:** video consultation, medicine delivery, hospital billing and lab systems.

## 2. Users and roles

| Role | Uses | Can do | Status |
|---|---|---|---|
| **Patient** | Website, Flutter app, SMS | Search, book for self or family, check in, live queue, history, review | ✅ core · ❌ family, check-in, review |
| **Assistant** (`staff`) | Website | Today's list, Next, skip, done, no-show, walk-in, phone booking, running late | ✅ core · ❌ skip, late, phone booking |
| **Doctor** | Website | Profile, chambers, schedules, leave, invite assistants, run queue, dashboard | ✅ sign-up, profile, chambers, schedules, leave, queue · ❌ assistants, dashboard |
| **Hospital admin** | Website | Manage their hospital's page and doctors (Phase 3) | ❌ |
| **Platform admin** (`admin`) | Website | Verify doctors and hospitals, import hospitals, plans, reports | ✅ doctors, staff, reports, doctor verification · ❌ hospital verification |

One person has one account (one phone number) and one role. Access to a chamber's data is checked on
every request (section 14).

## 3. Architecture

A **3-tier client–server architecture** with one REST API used by every client.

```
                     ┌──────────────────────────────────────────────┐
 Patient app ────┐   │  Backend (Node.js + Express)                 │
 (Flutter)       │   │                                              │
                 │   │   Routes ─► Services ─► Knex ──────────┐     │     ┌──────────┐
 Website ────────┼──►│   (HTTP)    (rules)    (SQL)           ├─────┼────►│ MySQL 8  │
 (React: patient,│   │                                        │     │     └──────────┘
  assistant,     │   │   Notification outbox (table) ◄────────┘     │
  doctor, admin) │   └──────────────────────────────────────────────┘
                 │                     ▲
 SMS (any phone) ◄───┐                 │ reads pending messages
                     │   ┌─────────────┴────────────┐
 Push (app) ◄────────┼───│  Worker (Node.js)        │── reminders on a schedule
                     │   │  sends SMS / push        │
                     │   └──────────────────────────┘
                     │        │            │
                     └── SMS gateway   Firebase FCM      bKash / Nagad (Phase 3)

 Import script ── OpenStreetMap Overpass API ──► hospitals table
```

- **One backend, one database.** The website and the app share the same API, so business rules live in one place.
- **The API never waits for SMS.** It writes a row to the `notifications` table (the *outbox*), and a separate **worker** process sends it. A slow or failed SMS gateway can't slow down booking.
- **Live queue:** clients poll every 10 seconds today; Socket.IO is planned (section 13).

## 4. Technology

| Part | Choice | Why |
|---|---|---|
| Backend | Node.js 20, Express 5 | One language (JavaScript) for backend and website |
| Database | MySQL 8 (XAMPP MariaDB locally) | Transactions and row locks for safe serial numbers |
| Database access | Knex (migrations, query builder) | Versioned schema changes; tests on SQLite |
| Login | JWT tokens, bcrypt password hashes, SMS OTP (planned) | Stateless, works the same for web and app |
| Website | React 19 + Vite | Fast pages, one site for all roles |
| Mobile | Flutter | One code base for Android and iOS |
| Notifications | SMS gateway (Bangladeshi provider), Firebase Cloud Messaging | SMS reaches every phone; push is free |
| Payments | bKash / Nagad via a gateway such as EPS (Phase 3) | What Bangladeshi patients and doctors use |
| Hospital data | OpenStreetMap (ODbL licence) | Free, open, covers the whole country |
| Tests | `node:test` + supertest, SQLite in memory | Fast, no MySQL needed |

## 5. SaaS model

**Tenant = a doctor's practice.** The doctor is the paying customer. Everything they own is linked to their `doctor_id`:

```
doctor (tenant, plan: free | pro)
 ├── chambers ── each at one hospital, with schedules, fee, limit, room
 │     └── appointments, queue per day
 ├── assistants (doctor_staff)
 ├── leaves
 └── subscription and payments
```

- **Data isolation:** every assistant or doctor request passes through `canManageChamber(user, chamberId)`. An assistant sees only their doctor's chambers. This is the same rule as today's `canManageDoctor`, one level deeper.
- **Shared data:** hospitals and the public doctor directory are shared by all tenants.
- **Plan limits**, checked in the services:

| | Free | Pro |
|---|---|---|
| Chambers | 1 | unlimited |
| Assistants | 1 | 5 |
| SMS per month | 100 | 2,000 |
| Dashboard and reports | basic | full |

Patients never pay for the service. A booking deposit (F21) belongs to the doctor.

## 6. Backend structure

Today: `routes/` call `services/queue.js` for the queue. Other logic sits in the routes. The target:
one service per area, so the rules are easy to test and reuse.

```
backend/src/
  app.js, server.js, config.js, db.js
  middleware/  auth.js (token, roles, canManageChamber), rateLimit.js, validate.js
  routes/      auth, doctors, chambers, hospitals, appointments, queue, family,
               staff, leaves, reviews, admin, payments          ← HTTP only: read input, call a service
  services/    queue.js        serials, Next, skip/rejoin, delay, expected time
               booking.js      book, cancel, walk-in, phone booking, follow-up
               chambers.js     chambers, schedules, leaves
               doctors.js      sign-up, profile, verification, plans
               notify.js       write to the outbox, message templates (Bangla/English)
               otp.js          create and check codes
  providers/   sms.js (gateway adapter + a console adapter for development)
               push.js (Firebase), payment.js (bKash/Nagad)
  worker.js    separate process: sends the outbox, morning reminders, end-of-day no-shows
```

## 7. Database design

### 7.1 Tables (ER overview)

```
users ─┬──< family_members
       ├──< device_tokens
       ├──1 doctors ──┬──< chambers >── hospitals
       │              │      ├──< chamber_schedules
       │              │      ├──< queue_status   (one row per chamber per day)
       │              │      └──< appointments >── users (patient), family_members
       │              ├──< doctor_staff >── users (assistant)
       │              ├──< doctor_leaves
       │              └──< subscriptions ──< payments
       └──< notifications
appointments ──1 reviews, ──1 prescriptions
otp_codes (by phone) · audit_log
```

`──<` means one-to-many; `──1` means one-to-one.

### 7.2 Tables and columns

✅ = exists today; everything else is new or changed.

**users** ✅: `id`, `name`, `phone` (unique), `password` (bcrypt, *nullable once OTP login exists*), `role` (patient, staff, doctor, admin), `created_at`.
New: `phone_verified_at`, `lang` (bn/en), `travel_minutes` (default 30, for "leave home by"). `doctor_id` moves to `doctor_staff`.

**doctors** ✅: `id`, `user_id`, `specialty`, `degree`, `bmdc_no` (unique, stored as `A-12345`), `active` (`chamber`, `area`, `fee`, `hospital_id` moved to `chambers` on 24 Dec 2026).
Added 24 Dec 2026 (F6): `status` (pending, approved, rejected; only approved doctors are public or bookable), `submitted_at`, `verified_at`, `rejection_reason`, `experience_years`, `languages`, `about`.
New: `photo_url`, `plan` (free, pro), `plan_until`, and a `suspended` status.

**hospitals** ✅: `id`, `name`, `name_bn`, `type`, `area` (the district, one of 64), `address`, `phone`, `website`, `lat`, `lon`, `source` (osm, manual), `osm_id`, `updated_at`.
Added 24 Dec 2026 (F7): `division`, `status` (pending, approved, rejected; only approved are listed), `added_by` (user id), `rejection_reason`, `created_at`. The 64 districts and 8 divisions, with Bangla names and OpenStreetMap boundaries, are in `backend/src/lib/districts.js`.

**chambers** ✅ (F5): `id`, `doctor_id`, `hospital_id` (nullable for a private chamber), `name`, `address`, `area`, `room`, `fee`, `require_checkin` (bool, default false), `active`, `created_at`.

**schedules** ✅ (one per chamber per weekday): `id`, `chamber_id`, `doctor_id`, `day_of_week` (0 = Sunday), `start_time`, `end_time`, `max_patients`. Unique (`chamber_id`, `day_of_week`). A doctor may sit in two chambers on one day, but times may not overlap.

**staff_invites** ✅ (24 Dec 2026, F8): `id`, `doctor_id`, `name`, `phone`, `code_hash` (SHA-256 of id + 6-digit code), `tries`, `status` (pending, accepted, cancelled), `created_at`, `expires_at` (7 days), `accepted_at`, `user_id`. The assistant link itself stays `users.doctor_id` (one doctor per assistant).
**doctor_staff** (later, only if one assistant must work for several doctors): `doctor_id`, `user_id`, `invited_at`. Primary key (`doctor_id`, `user_id`).

**doctor_leaves** (new, F4): `id`, `doctor_id`, `chamber_id` (null = all chambers), `from_date`, `to_date`, `reason`, `created_at`.

**family_members** (new, F11): `id`, `user_id`, `name`, `relation`, `birth_year`, `gender`.

**appointments** ✅: `id`, `patient_id`, `patient_name`, `patient_phone`, `doctor_id`, `date`, `serial_no`, `status`, `is_walk_in`, `booked_at`, `called_at`, `done_at`.
New:
| Column | Purpose |
|---|---|
| `chamber_id` ✅ | which chamber (F5). Unique key is (`chamber_id`, `date`, `serial_no`) |
| `family_member_id` | booked for a family member (F11) |
| `source` | online, walk_in, phone, follow_up (replaces `is_walk_in`) |
| `expected_at` | expected time given at booking (F1), kept to measure accuracy (F20) |
| `checked_in_at` | arrival time (F2) — real waiting time = `called_at − checked_in_at` |
| `skipped_at`, `rejoin_after` | skip and rejoin (F2, section 9.4). A skipped patient keeps status `booked` with `skipped_at` set, so the status list didn't need to change |
| `cancel_reason` | patient, doctor_leave, admin |

**queue_status** ✅: `doctor_id`, `date`, `current_serial`, `avg_minutes_per_patient`, `is_paused`, `last_called_at`.
Changed ✅: key is (`chamber_id`, `date`), with `doctor_id` kept. Added: `delay_minutes`, `delay_note`, `delay_set_at` (F3).

**notifications** ✅ (25 Dec 2026, the outbox, section 12): `id`, `user_id`, `phone`, `appointment_id`, `channel` (sms, in_app; push later), `type` (booked, next, ahead3, late, leave, reminder), `body`, `status` (pending, sent, failed), `tries`, `next_try_at`, `error`, `dedupe_key` (unique), `created_at`, `sent_at`, `read_at`. OTP codes are never written here.

**device_tokens** (new, F15): `user_id`, `token` (unique), `platform`, `updated_at`.

**otp_codes** ✅ (25 Dec 2026, F10): `id`, `phone`, `purpose` (login, register), `code_hash` (HMAC-SHA256), `tries`, `expires_at` (5 minutes), `used_at`, `created_at`. Also `users.phone_verified_at`.

**reviews** (new, F17): `id`, `appointment_id` (unique: one review per visit), `patient_id`, `doctor_id`, `rating` (1–5), `comment`, `created_at`.

**subscriptions** / **payments** (new, F21–F22): `doctor_id`, `plan`, `period_from`, `period_to` / `id`, `doctor_id` or `appointment_id`, `amount`, `gateway`, `gateway_ref` (unique), `status`, `created_at`.

**prescriptions** (new, F23): `id`, `appointment_id` (unique), `body` (JSON: medicines, advice, next visit), `created_at`.

**audit_log** ✅ (24 Dec 2026): `id`, `user_id`, `action` (signed_up, resubmitted, approved, rejected, added_by_admin), `target_type`, `target_id`, `note`, `created_at`. Shown as each doctor's history on the verification page.

## 8. Appointment life cycle

```
                 check in                Next                Done / Next
  booked ───────────────────► waiting ──────────► in_progress ─────────► done
    │  ▲                         ▲
    │  │                         │ checks in later (rejoins)
    │  │ Next passes this        │
    │  └──── serial while ──► skipped
    │        not checked in      │
    │                            │ end of day, never came
    ├──► cancelled  (patient, or doctor leave)        ▼
    └──────────────────────────────────────────► no_show
```

- If a chamber has `require_checkin = false` (the default, as today), Next treats `booked` like `waiting` and nobody is skipped.
- Cancelled serial numbers are never reused, so a patient's number never changes.
- The worker marks `booked`, `waiting` and `skipped` as `no_show` when the chamber's session ends.

## 9. Core algorithms

### 9.1 Serial number (✅ built)
Inside one transaction (MySQL READ COMMITTED):
1. Lock the `queue_status` row for (chamber, date), creating it if it doesn't exist.
2. Check: the date isn't past, isn't more than 30 days ahead, the doctor sits that day, and isn't on leave (F4).
3. Check: no active booking for this patient (or family member) with this chamber on this date.
4. Check: active bookings < `max_patients` (walk-ins and phone bookings by staff may go over).
5. New serial = highest serial + 1. Insert it.

The `UNIQUE (chamber_id, date, serial_no)` key is the second line of defence. Deadlocks are retried up to 3 times.

### 9.2 Minutes per patient (✅ built)
On each Next: `gap` = minutes since the previous call. If 1 ≤ gap ≤ 120:
`avg = 0.7 × avg + 0.3 × gap`. The average starts at 10. Paused time isn't counted.

### 9.3 Expected time and "leave home by" (F1)
```
ahead = patients called before you (waiting, booked or in progress, in call order)

if the session hasn't started:
    expected = session_start + delay_minutes + ahead × avg
else:
    expected = now + delay_minutes_remaining + ahead × avg

expected  = max(expected, now)
leave_by  = expected − travel_minutes − 10 minutes buffer
```
`expected_at` is saved at booking time. Comparing it with `called_at` later shows how accurate the prediction was (F20).

### 9.4 Skip and rejoin (F2)
Only for chambers with `require_checkin = true`:
1. **Next** calls the first **checked-in** patient in call order. The call order is `rejoin_after` if it's set, otherwise `serial_no`. On a tie, the patient without `rejoin_after` goes first.
2. Patients with a lower serial who haven't checked in become `skipped`.
3. When a skipped patient checks in, they become `waiting` with `rejoin_after = current_serial + 2`, so they are called after at most 2 more patients. That's fair to the people who came on time.

### 9.5 Running late (F3)
The assistant sets `delay_minutes` (for example 30) with an optional note. Said before the session starts, the doctor is expected at *start time + delay*; said later, at *now + delay*. Every expected time moves to after that. Waiting patients see a notice (and, with F14, one SMS). Pressing Next clears it: the doctor is here. It does not pause the queue.

### 9.6 Leave (F4)
Adding a leave: in one transaction, find all `booked` appointments in the range → set them `cancelled` (`cancel_reason = doctor_leave`) → write one notification per patient. Booking checks block new bookings in the range.

### 9.7 Notification triggers (F14, F15)
After every Next, for each patient still waiting, compute `ahead`:
| When | Message (Bangla by default) | Dedupe key |
|---|---|---|
| booked | "সিরিয়াল #12 নিশ্চিত, আনুমানিক সময় ৭:৪০" | `appt:{id}:booked` |
| morning of the visit (worker, 8 AM) | reminder with the expected time | `appt:{id}:reminder` |
| `ahead = 3` | "আপনার আগে ৩ জন, রওনা দিন" | `appt:{id}:3` |
| `ahead = 1` | "আপনার পরেই সিরিয়াল" | `appt:{id}:1` |
| delay / leave | "ডাক্তার ৩০ মিনিট দেরিতে আসবেন" / "ছুটিতে" | `appt:{id}:delay:{n}` |

The unique `dedupe_key` stops the same message from being sent twice.

## 10. Main flows

### 10.1 A patient books a serial
```
Patient         Website/App          API (booking service)          MySQL           Outbox/Worker
  │ pick chamber+date │                       │                         │                  │
  │──────────────────►│ POST /appointments    │                         │                  │
  │                   │──────────────────────►│ BEGIN; lock queue row   │                  │
  │                   │                       │────────────────────────►│                  │
  │                   │                       │ checks; serial = max+1  │                  │
  │                   │                       │ INSERT appointment      │                  │
  │                   │                       │ INSERT notification ───────────────────────►│
  │                   │                       │ COMMIT                  │                  │
  │                   │  201 {serial 12,      │                         │                  │
  │◄──────────────────│   expected 7:40 PM}   │                         │      SMS "#12, 7:40"
  │                   │◄──────────────────────│                         │                  │──► phone
```

### 10.2 The assistant presses Next
```
Assistant ─► POST /queue/{chamber}/next ─► queue service, in one transaction:
   1. lock queue row; refuse if paused
   2. in_progress → done (done_at = now)
   3. pick the next patient (section 9.4); mark skipped ones
   4. update avg minutes, current_serial, last_called_at
   5. for each waiting patient: ahead = 3 or 1 → INSERT notification
   COMMIT
Patients' screens pick up the new state on the next poll (≤ 10 s); the worker sends SMS/push.
```

### 10.3 A doctor joins (SaaS onboarding)
```
Sign up (/doctor-signup) → profile (degree, BMDC no., specialty) → status = pending
   (meanwhile: add chambers and hours; patients can't see them yet)
   → admin checks BMDC number → approved (Verified badge, public, BMDC no. locked)
                              → or rejected with a reason → doctor fixes profile → pending again
   → add chamber: pick hospital (or "add missing hospital" → admin approves)
   → set days, hours, fee, limit → invite assistant by phone → patients can book
```

## 11. API

All under `/api`, JSON, token as `Authorization: Bearer <token>`. Errors are `{"error": "CODE", "message": "..."}`.

**Built** ✅ (full list in the [README](../README.md)): register, login, me (and `PUT /me` travel time); doctors search, detail, slots, schedules, leaves;
appointments book, cancel, my, check-in, done, no-show; walk-in; queue view, list, next, pause, delay, settings; hospitals CRUD; admin doctors, staff, reports; stats;
chambers list, detail, add, edit, switch off, schedules (F5); doctor sign-up and own profile (`POST /doctors/signup`, `GET/PUT /doctors/me`) and the verification queue (`GET /admin/verifications`, `POST /admin/doctors/{id}/approve`, `POST /admin/doctors/{id}/reject {reason}`) (F6, F13); hospital requests (`POST /hospitals` by a doctor, `GET /hospitals/mine/requests`, `GET /admin/hospital-requests`, `POST /admin/hospitals/{id}/approve|reject|merge`) and `GET /hospitals/meta/districts` (F7); assistants (`GET /staff`, `POST /staff/invites`, `POST /staff/invites/{id}/code`, `DELETE /staff/invites/{id}`, `DELETE /staff/{userId}`, `POST /staff/join`) (F8); OTP (`POST /otp/send`, `/otp/login`, `/otp/register`), notifications (`GET /notifications`, `POST /notifications/read-all`, `POST /notifications/{id}/read`), `GET /admin/notifications`, `GET /sms-mode` (F10, F14). Queue, slots, booking and walk-in take `chamber_id`; without it the doctor's chamber for that day is used, so older clients keep working.

**Planned:**

| Method | Endpoint | Who | Feature |
|---|---|---|---|
| POST | `/auth/otp/send`, `/auth/otp/verify` | anyone | F10 |
| GET | `/chambers/{id}/checkin-qr` | staff | F2 QR code (a link with a signed chamber token) |
| POST | `/appointments/phone` | staff | F25 book a future date for a caller |
| POST | `/appointments/{id}/follow-up` | staff, doctor | F16 `{days}` |
| GET/POST/PUT/DELETE | `/family[/{id}]` | patient | F11 |
| POST | `/devices` | patient | F15 push token |
| POST | `/appointments/{id}/review` | patient | F17 (only after done) |
| GET | `/doctors/{id}/reviews` | anyone | F17 |
| GET | `/dashboard?from=&to=` | doctor | F18 |
| GET | `/reports/wait-time?from=&to=` | admin, doctor | F20 |
| POST | `/payments/start`, `/payments/callback` | patient, gateway | F21 |

## 12. Notifications design

```
API (inside the same transaction as the change) ── INSERT notifications (status = pending)
Worker, every 5 s:
   take up to 50 pending rows → send by channel → status = sent, sent_at = now
   on failure: tries + 1, try again later (after 1, 5 and 15 min); after 3 tries: failed
Worker, on a schedule:
   08:00 reminders for today · session end + 1 h: mark no-shows
```

- **Channels:** push if the user has a device token, otherwise SMS. Every notification also shows in the app and website (`in_app`).
- **Why an outbox:** if the server crashes after a booking, the message is still in the table and gets sent. The API stays fast even when the gateway is slow.
- **SMS adapter:** `src/providers/sms.js` has one function, `send(phone, text)`. `console` (test mode, the default) prints the message instead of sending it, so it costs nothing; `http` calls any gateway whose send address is put in `SMS_HTTP_URL` with `{phone880}`/`{phone}` and `{text}`. Built 25 Dec 2026, with the worker in `src/worker.js`.
- **Cost control:** SMS per doctor per month is counted against the plan (section 5). Messages are short, in Bangla (Unicode).

## 13. Live updates

- **Now:** queue pages poll `GET /queue/{id}` every 10 seconds. That's simple and works on weak networks.
- **Later:** Socket.IO. Each chamber's day is a *room*. After Next, the server sends the new state to the room. Polling stays as a fallback.

## 14. Security and privacy

| Area | Measure | Status |
|---|---|---|
| Passwords | bcrypt hash (cost 10), never stored in plain text | ✅ |
| Sessions | JWT signed with a secret from `.env`, with an expiry | ✅ |
| Roles | `requireAuth('staff', 'doctor', 'admin')` on each route | ✅ |
| Tenant isolation | `canManageDoctor` today → `canManageChamber` (through `doctor_staff`) | ✅ / ❌ |
| OTP | 6 digits, hashed, valid 5 minutes, at most 5 tries, at most 3 sends per hour per phone | ✅ |
| Rate limits | login, register, OTP and booking per IP and per phone (`express-rate-limit`) | ❌ |
| Input checks | a validation library (zod) for every body and query | 🟡 hand-written today |
| HTTP | HTTPS only, `helmet` headers, CORS restricted to the real domain | ❌ (production) |
| Privacy | the public queue shows serial numbers only; names and phones only for that chamber's staff | ✅ |
| Data minimum | no medical data except an optional prescription; privacy policy page; never sell data | ❌ policy page |
| Fake doctors | BMDC check by the admin before public; Verified badge | ✅ |
| Admin actions | written to `audit_log` | ✅ doctor verification · ❌ other admin actions |
| Backups | daily `mysqldump`, 14 days kept, one copy off the server | ❌ (production) |

## 15. Non-functional requirements

| Requirement | Target | How |
|---|---|---|
| Speed | API answers in < 300 ms; first page < 2 s on 3G | Small pages, indexes on (`chamber_id`, `date`), polling a small JSON |
| Correct serials | never two patients with one number | Lock + unique key + test with parallel bookings ✅ |
| Weak internet | usable on 2G/3G | SMS alerts; the app keeps the current booking offline |
| Availability | the service stays up during chamber hours (evening) | pm2 restarts on crash; health check `/api/health` ✅ |
| Language | Bangla first, English option | Translation files on web and app |
| Accessibility | older users | Big buttons, large serial numbers, simple words |
| Scale | one server: thousands of bookings a day | Later: more API servers behind Nginx, Redis for Socket.IO, a MySQL replica |

## 16. Deployment

```
Internet ── HTTPS ──► Nginx (Let's Encrypt certificate)
                        ├── /        → web/dist (the built React site)
                        └── /api     → Node.js API (pm2, port 4000)
                      Node.js worker (pm2)
                      MySQL 8 (localhost only) ── daily backup
```

- **Server:** one Ubuntu VPS (2 GB RAM is enough for the trial), with a domain name.
- **Environments:** *development* (laptop, XAMPP, console SMS) → *production* (VPS, real SMS gateway). Settings come only from `.env`.
- **Release:** `git pull` → `npm ci` → `npm run migrate` → `pm2 reload`. Run migrations before each release; never run the seed in production (it deletes data).
- **Mobile:** build the APK with `flutter build apk --dart-define=API_BASE=https://<domain>/api`.

## 17. Testing

| Level | What | Tool |
|---|---|---|
| Unit | expected time, skip/rejoin order, average update, leave ranges. The clock is fixed through `ctx.now()` ✅ | `node:test` |
| API | every endpoint: success, wrong role, wrong tenant, bad input (12 tests ✅, grows with each feature) | supertest + SQLite |
| Concurrency | 20 parallel bookings get 20 different serials ✅ | API test on MySQL |
| Web | main pages render and the booking flow works | manual now; Playwright later |
| User acceptance | 1–3 real chambers in the clinic trial (week 13–14) | surveys, wait-time report (F20) |

Rule: a feature is finished only when its tests pass.

## 18. Moving from the old schema (done 24 Dec 2026, migration `20261225000000_chambers.js`)

One Knex migration, written so existing demo and trial data are kept:
1. Create `chambers`. For each doctor, insert one chamber using their current `hospital_id`, `chamber`, `fee`.
2. Link every `schedules` row to that doctor's chamber (`chamber_id`); unique key (`chamber_id`, `day_of_week`).
3. Add `appointments.chamber_id` and fill it in. Change the unique key to (`chamber_id`, `date`, `serial_no`). Keep `doctor_id` for reports and search.
4. Re-key `queue_status` to (`chamber_id`, `date`).
5. Remove `hospital_id`, `chamber`, `area`, `fee`, `require_checkin` from `doctors`.
6. (Later, F8) Create `doctor_staff` from `users.doctor_id` for staff accounts.
7. Old endpoints that take a `doctorId` keep working: the chamber is picked by the patient's own booking, then the chamber that sits that day, then the first one. The Flutter app works without changes.

## 19. Build plan

| Step | Features | Main changes | Done when |
|---|---|---|---|
| 1 ✅ | F1–F4 save time | `appointments` + `queue_status` columns; queue service; queue page, My bookings, staff desk | tests pass; expected time and late notice show on the web |
| 2 ✅ | F5 chambers | migration (section 18); chamber routes; booking by chamber | a doctor has 2 chambers with separate queues |
| 3 ✅ | F6, F13, F7, F8 SaaS onboarding | doctor sign-up, verification page, hospital requests, staff invites | a new doctor goes live without the admin typing anything |
| 4 ✅ | F10, F14 OTP + SMS (test mode until a gateway account exists) | `otp_codes`, outbox, worker, SMS adapter | OTP login works; "3 ahead" SMS arrives |
| 5 | F20 wait-time report | report query on `checked_in_at`, `called_at`, `expected_at` | numbers ready for the trial |
| 6 | F11, F15–F19, F25 | family, push, follow-up, reviews, dashboard, Bangla, phone booking | as time allows |
| 7 | F21–F24 | payments, subscriptions, prescriptions, hospital admins | future work in the report if time runs out |
