# Doctor Serial Booking System — Capstone Project Plan

## 1. Project Summary

**Problem:** At many clinics and doctor chambers, patients wait for hours because they don't know when their turn will come. Serials are taken by phone or on paper, and nobody can see the queue.

**Solution:** A web and mobile system where patients book a serial number online, see the live queue ("You are #12, now serving #7"), get an estimated waiting time, and receive a notification when their turn is near.

**Goal to measure:** Reduce the time patients wait at the clinic.

---

## 2. Users and Features

### Patient (mobile app + website)
- Sign up and log in with a phone number
- Search doctors by name, specialty or area
- See the doctor's schedule, fee and free serials
- Book a serial for a date (gets a serial number automatically)
- See the live queue and estimated waiting time
- Get notifications: "3 patients before you", "Your turn is next"
- Cancel a booking
- See booking history

### Doctor's assistant / staff (web panel)
- See today's patient list in serial order
- "Next patient" button (moves the queue forward)
- Mark a patient as done or no-show
- Add walk-in patients (people who come without booking)
- Pause the queue (for example, when the doctor is late)

### Doctor (web panel)
- See today's list and the number of patients
- Set available days and times

### Admin (web panel)
- Add, edit and remove doctors and chambers
- Set the daily patient limit per doctor
- See reports: bookings per day, no-show rate, average waiting time

---

## 3. System Architecture

```
 Patient mobile app ─┐
 Patient website    ─┼──►  Backend API (REST)  ──►  MySQL database
 Staff/Admin panel  ─┘          │
                                └──► Firebase (push notifications)
```

- **One backend, one database.** The website and the app both use the same API.
- **Local database for development and demo:** MySQL on your laptop (XAMPP or MySQL Server). A phone on the same Wi-Fi can reach it using the laptop's IP address (for example `http://192.168.0.105:8000`).
- **For the real clinic trial:** host the backend and database online, because patients at home can't reach your laptop.
- **On the phone:** SQLite (or local storage) can keep the patient's current booking so it shows even without internet.

---

## 4. Suggested Tools

| Part | Option A — easier (recommended for most students) | Option B — modern |
|---|---|---|
| Backend | PHP **Laravel** | **Node.js** + Express |
| Database | MySQL | MySQL or PostgreSQL |
| Website and panels | Laravel Blade + Bootstrap | React |
| Mobile app | **Flutter** | Flutter or React Native |
| Live queue updates | Auto-refresh every 10 seconds | Socket.IO (real time) |
| Notifications | Firebase Cloud Messaging | Same |
| Design | Figma | Figma |
| Version control | Git + GitHub | Git + GitHub |

### My suggestion
- **If you know PHP:** choose **Laravel + MySQL + Flutter**. Laravel gives you login, database migrations and an API quickly.
- **If you know JavaScript:** choose **Node.js + React + Flutter**.
- **If time is short (under 3 months):** skip the separate mobile app and build a **PWA** (Progressive Web App). It is one website that patients can install on their phone like an app.
- **Start with auto-refresh** for the live queue. Add Socket.IO later only if you have time.

---

## 5. Database Design

### Tables

**users**
| Column | Type | Note |
|---|---|---|
| id | INT, PK | |
| name | VARCHAR(100) | |
| phone | VARCHAR(15), UNIQUE | used for login |
| password | VARCHAR(255) | store hashed, never plain |
| role | ENUM('patient','staff','doctor','admin') | |
| created_at | DATETIME | |

**doctors**
| Column | Type | Note |
|---|---|---|
| id | INT, PK | |
| user_id | INT, FK → users.id | |
| specialty | VARCHAR(100) | |
| chamber | VARCHAR(150) | clinic name and address |
| fee | DECIMAL(8,2) | |

**schedules**
| Column | Type | Note |
|---|---|---|
| id | INT, PK | |
| doctor_id | INT, FK → doctors.id | |
| day_of_week | TINYINT | 0 = Sunday … 6 = Saturday |
| start_time | TIME | |
| end_time | TIME | |
| max_patients | INT | daily limit |

**appointments**
| Column | Type | Note |
|---|---|---|
| id | INT, PK | |
| patient_id | INT, FK → users.id | |
| doctor_id | INT, FK → doctors.id | |
| date | DATE | |
| serial_no | INT | unique per doctor per date |
| status | ENUM('booked','waiting','in_progress','done','no_show','cancelled') | |
| booked_at | DATETIME | |
| called_at | DATETIME | when the patient was called (for measuring) |

**queue_status**
| Column | Type | Note |
|---|---|---|
| doctor_id | INT, FK | |
| date | DATE | |
| current_serial | INT | the serial being served now |
| avg_minutes_per_patient | DECIMAL(5,2) | updated as patients finish |
| is_paused | BOOLEAN | |

### Starter SQL

```sql
CREATE DATABASE doctor_serial;
USE doctor_serial;

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  phone VARCHAR(15) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('patient','staff','doctor','admin') NOT NULL DEFAULT 'patient',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE doctors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  specialty VARCHAR(100),
  chamber VARCHAR(150),
  fee DECIMAL(8,2),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE schedules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  doctor_id INT NOT NULL,
  day_of_week TINYINT NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  max_patients INT NOT NULL DEFAULT 30,
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

CREATE TABLE appointments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  patient_id INT NOT NULL,
  doctor_id INT NOT NULL,
  date DATE NOT NULL,
  serial_no INT NOT NULL,
  status ENUM('booked','waiting','in_progress','done','no_show','cancelled')
         NOT NULL DEFAULT 'booked',
  booked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  called_at DATETIME NULL,
  UNIQUE KEY one_serial (doctor_id, date, serial_no),
  FOREIGN KEY (patient_id) REFERENCES users(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

CREATE TABLE queue_status (
  doctor_id INT NOT NULL,
  date DATE NOT NULL,
  current_serial INT NOT NULL DEFAULT 0,
  avg_minutes_per_patient DECIMAL(5,2) NOT NULL DEFAULT 10.00,
  is_paused BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (doctor_id, date),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);
```

---

## 6. Core Logic

### Giving a serial number
1. Count today's bookings for that doctor and date.
2. If the count has reached `max_patients`, say "No serial left".
3. Otherwise, new serial = highest serial + 1.
4. Do this inside a **database transaction**, so two patients booking at the same second don't get the same number. (The `UNIQUE` key also protects this.)

### Estimated waiting time
```
patients_before_you = your_serial − current_serial
estimated_wait     = patients_before_you × avg_minutes_per_patient
```
Update `avg_minutes_per_patient` each time staff press "Next patient", using the real time between calls. This makes the estimate more accurate during the day.

### Notifications
- When `patients_before_you` becomes 3, send "3 patients before you — please start coming."
- When it becomes 1, send "Your turn is next."

---

## 7. Main API Endpoints

| Method | Endpoint | Who | Purpose |
|---|---|---|---|
| POST | `/api/register` | Patient | Create account |
| POST | `/api/login` | All | Log in, get a token |
| GET | `/api/doctors?specialty=&area=` | Patient | Search doctors |
| GET | `/api/doctors/{id}/slots?date=` | Patient | Free serials for a date |
| POST | `/api/appointments` | Patient | Book a serial |
| DELETE | `/api/appointments/{id}` | Patient | Cancel |
| GET | `/api/appointments/my` | Patient | My bookings |
| GET | `/api/queue/{doctorId}?date=` | All | Live queue and wait time |
| POST | `/api/queue/{doctorId}/next` | Staff | Call next patient |
| POST | `/api/appointments/{id}/no-show` | Staff | Mark no-show |
| POST | `/api/walk-in` | Staff | Add a walk-in patient |
| GET | `/api/reports?from=&to=` | Admin | Statistics |

---

## 8. Week-by-Week Roadmap (16 weeks)

| Week | Tasks | Output |
|---|---|---|
| 1 | Visit 1–2 clinics. Talk to staff and 5–10 patients about waiting problems. | Problem statement, interview notes |
| 2 | Final feature list, ER diagram, screen designs in Figma | Proposal for supervisor |
| 3 | Install tools, create project, set up GitHub and database | Running empty project |
| 4 | Registration, login, roles, password hashing | Working login |
| 5 | Admin panel: add doctors, chambers, schedules | Doctor management |
| 6 | Patient: search doctor, book serial, cancel, history | Booking works |
| 7 | Staff panel: today's list, "Next patient", no-show, walk-in | Queue control |
| 8 | Live queue screen and estimated waiting time | **First full demo (web)** |
| 9 | Mobile app (Flutter) or PWA: login and booking | App connects to API |
| 10 | Mobile app: live queue and history | App feature-complete |
| 11 | Push notifications and Bangla language | Alerts working |
| 12 | Testing, bug fixes, security checks, slow-internet test | Stable version |
| 13 | Host online. Start trial at one clinic. | Real users |
| 14 | Continue trial. Collect waiting-time data and surveys. | Results data |
| 15 | Write report: problem, design, results with charts | Draft report |
| 16 | Final report, slides, practice demo | **Submission** |

**Tip:** Show your supervisor progress at weeks 2, 8 and 12.

---

## 9. Priorities

**Must have (build first)**
- Login with roles
- Doctor and schedule management
- Booking with automatic serial number and daily limit
- Staff panel with "Next patient"
- Live queue with estimated wait

**Should have**
- Mobile app or PWA
- Push notifications
- Walk-in patients
- Bangla language

**Nice to have (only if time is left)**
- SMS alerts for patients without smartphones
- Online fee payment
- Doctor ratings and reviews
- QR code check-in at the clinic
- Multiple chambers per doctor

---

## 10. How to Prove It Works (Evaluation)

1. **Waiting time:** Record the average time patients wait at the clinic **without** the app (normal patients) and **with** the app. Show the difference in a chart.
2. **Prediction accuracy:** Compare estimated wait with actual wait (using `booked_at` and `called_at`). Report the average error in minutes.
3. **User satisfaction:** Short survey (1–5 scale) for patients and staff: easy to use? saved time? would use again?
4. **Usage numbers:** Number of bookings, cancellations and no-shows during the trial.

---

## 11. Risks and Solutions

| Risk | Solution |
|---|---|
| No clinic agrees to a trial | Ask a doctor you know, a university medical center, or a small local chamber. Start asking in week 1. |
| Patients without smartphones | Staff can book walk-ins. Add SMS later. |
| Doctor arrives late, estimate becomes wrong | "Pause queue" button and automatic re-estimate |
| Two people get the same serial | Database transaction + UNIQUE key |
| Poor internet at the clinic | Small, fast pages. Auto-refresh instead of heavy real-time. |
| Running out of time | Follow the "Must have" list first. Use a PWA instead of a separate app. |

---

## 12. Report Structure (suggested)

1. Introduction and problem statement
2. Literature review / existing systems and their gaps
3. Requirements (users and features)
4. System design (architecture, ER diagram, screens)
5. Implementation (tools, key logic, screenshots)
6. Testing
7. Real-world trial and results
8. Conclusion and future work
9. References and appendix (survey forms, SQL)

---

## 13. First Steps to Start Today

1. Choose your tools (Option A or B in section 4).
2. Install: XAMPP (or MySQL), VS Code, Git, and Flutter (if you build the app).
3. Create a GitHub repository named `doctor-serial-booking`.
4. Run the starter SQL in section 5.
5. Make a list of 2–3 clinics or doctors to ask about a trial.
6. Draw the main screens on paper: doctor search, booking, live queue, staff panel.
