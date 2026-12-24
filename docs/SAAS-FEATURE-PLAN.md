# SaaS Feature Plan, one feature at a time

Updated 24 Dec 2026. For each feature: what it is, whether it's built yet, **why** we need it, and
**who it helps**. The technical design for all of it is in [SYSTEM-DESIGN.md](SYSTEM-DESIGN.md).

**Main goal of the whole product: save patients' time.** A patient should leave home at the right time,
wait about 10–15 minutes at the chamber instead of 3–8 hours, and go home.

Status: ✅ built · 🟡 partly built · ❌ not built yet

---

## 1. Is the problem real? Yes, and there's evidence

- **Waiting time:** in a 2025 study at BSMMU, patients using the traditional paper system lost **3 to 8 hours per visit**. Patients with online appointments waited **5 to 10 minutes** after arriving ([IDEAS/RePEc](https://ideas.repec.org/a/bjc/journl/v12y2025i8p67-71.html)). That's your capstone goal, already measured by someone else, and a citation for your report.
- **Crowding:** in an outpatient survey, 57% of patients waited 2 to 3 hours ([core.ac.uk](https://core.ac.uk/download/352126092.pdf)). Newspapers report specialists seeing about 100 patients in one evening chamber, and 60 people waiting at one neurologist's chamber ([TBS](https://www.tbsnews.net/bangladesh/health/when-doctors-have-no-time-patientseven-private-chambers-399878?amp)).

## 2. What competitors do, and the gap

| Platform | Focus | Chamber serial with live queue? |
|---|---|---|
| **DocTime** | Video, audio and chat consultation ([App Store](https://apps.apple.com/us/app/doctime/id1586295223?l=ru)) | No, it's built for online consultation |
| **Daktarbhai** | Appointment booking from a specialist list ([App Store](https://apps.apple.com/us/app/daktarbhai/id1489638121)) | Booking only, no live queue found |
| **ePharma** | Directory of **38,000+ chambers**, but you still have to phone them ([ePharma](https://epharma.com.bd/en/doctors)) | No |
| **ChamberBD, Niramoy, Hospify** | Practice software for doctors (Niramoy: about US$20/month) ([MIT Solve](https://solve.mit.edu/solutions/28968)) | Prescriptions and records, no patient-facing queue |

**The gap:** nobody owns the experience of *"I booked serial #12, now serving #7, leave home in 30 minutes"*,
together with a simple tool for the doctor's **assistant**, who actually runs the serial today.
That's what makes this project different. Don't compete with DocTime on video calls.

## 3. The SaaS model: two sides

*"A serial management tool for doctors' chambers, with a patient booking app on top."*

```
 Doctor side (the customer who pays)           Patient side (always free)
 ────────────────────────────────────          ──────────────────────────
 Doctor signs up → BMDC verified               Finds doctor / hospital
 Adds chambers (hospital + days + fee)  ──►    Books serial for any chamber
 Assistant runs "Next patient"          ──►    Live queue + SMS alerts
 Sees reports, no-shows, income                Reviews after the visit
```

**Why doctors would pay:** fewer crowds and arguments at the chamber, fewer no-shows thanks to SMS
reminders, easier work for the assistant, and new patients who find them online.

**Pricing idea** (check it in your clinic interviews):
- **Free plan:** 1 chamber, basic serial, a limited number of SMS.
- **Pro plan:** about ৳500–1,500 per month for multiple chambers, assistant accounts, SMS alerts and reports, paid by bKash or Nagad ([EPS](https://eps.com.bd/healthcare-payment-solutions)).

---

## 4. Features, one by one

### Phase 1A: Save patients' time (built 24 Dec 2026)

These four need no paid service. They are built and tested (backend `tests/save-time.test.js`).

#### F1. Expected time at booking, and a "leave home by" time ✅
- **What:** after booking, the patient sees *"Serial #12, about 7:40 PM"*. On the live queue page they also see *"Leave home by 7:10 PM"* (the expected time minus their travel time).
- **Why:** today the system says only *"35 minutes' wait"*, and only on the queue page. A patient who books in the morning can't tell when to come in the evening, so they go early "just in case". That's the biggest source of wasted hours.
- **Patient benefit:** they plan their day, leave home at the right moment, and spend minutes at the chamber, not hours.
- **Doctor benefit:** a smaller crowd in the waiting room, and less arguing at the assistant's desk.

#### F2. Check-in on arrival, with skip and rejoin ✅ (QR code still to add; patients type a 4-digit desk code)
- **What:** the patient taps **Check in** (or scans the chamber's QR code) when they arrive. When the assistant presses **Next**, a patient who hasn't arrived yet is **skipped**, not marked no-show. When they arrive, they **rejoin** and are called after at most 2 more patients.
- **Why:** today *Next* calls the next serial even if that patient isn't there, so the assistant has to wait or mark them no-show by hand. A patient stuck in traffic loses their serial completely.
- **Patient benefit:** being 10 minutes late no longer means losing the turn.
- **Doctor benefit:** the doctor never sits idle waiting for an absent patient. Check-in times also give the **real waiting time**, which is the main result for your report.

#### F3. "Doctor running late" notice ✅ (on screen; SMS comes with F14)
- **What:** the assistant presses **Running late: 30 min**. Every waiting patient sees *"Doctor is 30 minutes late"* on the queue page and in My bookings, and all expected times move by 30 minutes.
- **Why:** today *Pause* stops the queue but tells patients nothing, so they still arrive on time and wait.
- **Patient benefit:** 30 extra minutes at home instead of in the waiting room.
- **Doctor benefit:** a calm waiting room, and fewer phone calls asking *"Has the doctor come?"*.

#### F4. Leave or holiday ✅ (on screen; SMS comes with F14)
- **What:** the doctor blocks a date (or a range of dates). New bookings stop, and everyone already booked sees *"Doctor on leave on 28 Dec, your serial is cancelled. Book another day."*
- **Why:** today a patient can book on a day the doctor won't come, travel to the chamber, and find it closed.
- **Patient benefit:** no wasted trip.
- **Doctor benefit:** the doctor cancels a day in one click instead of the assistant phoning 30 patients.

### Phase 1B: SaaS foundation (about 3–4 weeks)

Most of the later features depend on these.

#### F5. Multiple chambers per doctor ✅ (built 24 Dec 2026)
- **What:** a doctor adds several chambers. Each one has its own hospital, days, hours, fee, daily limit and room number, plus its own serial list and live queue.
- **Why:** real doctors in Bangladesh often sit in **2 or 3 places**: a hospital in the morning, a diagnostic centre in the evening, their hometown on Friday. The current design (one doctor, one schedule) can't represent that, so most real doctors couldn't use the system.
- **Patient benefit:** they see *"Dr. X: Popular on Sat/Mon, Labaid on Fri"* and book the chamber nearest to them.
- **Doctor benefit:** one account for all their practice.

#### F6. Doctor self sign-up, with BMDC verification ✅ (built 24 Dec 2026, except the photo)
- **What:** a doctor creates their own account and profile: photo, degree, BMDC number, specialty, experience, languages, about. The profile stays **pending** until the admin checks the BMDC number, then becomes public with a **Verified** badge.
- **Why:** this is what turns the project into SaaS. If the admin has to type in every doctor, the system can't grow. Verification stops fake doctors.
- **Patient benefit:** more doctors to choose from, and trust that every listed doctor is real.
- **Doctor benefit:** they join in 5 minutes without waiting for anyone, and control their own information.
- **Built:** the "Join as a doctor" page (`/doctor-signup`), linked from the menu, the home page and the patient sign-up page. While pending, the doctor can already add chambers and hours, but patients can't see or book them. If rejected, the doctor sees the reason, fixes the profile and it goes back to pending. After approval the BMDC number is locked. **Not built yet:** profile photo upload.

#### F7. All-Bangladesh hospital list, plus "add a missing hospital" ✅ (built 24 Dec 2026)
- **What:** import every hospital, clinic and diagnostic centre in the country from OpenStreetMap. A doctor who can't find their chamber's hospital adds it, and the admin approves it.
- **Why:** a doctor picks a hospital when adding a chamber (F5). OpenStreetMap doesn't have every hospital, so doctors fill the gaps.
- **Patient benefit:** they search by hospital ("Who sits at Islami Bank Hospital?"), and also see hospitals that don't take online serials yet, marked "information only".
- **Doctor benefit:** setting up a chamber takes seconds.
- **Built:** the import goes district by district (all 64, each with its division, so it survives busy servers), and the hospital list filters by division and district in English and Bangla. In the chamber form a doctor can **add a missing hospital**: they can use it at once, and patients see it in the hospital list after the admin approves it. The same name in the same district is refused, and the existing one is picked instead.

#### F8. Invite an assistant by phone number ✅ (built 24 Dec 2026)
- **What:** the doctor types their assistant's phone number. The assistant gets access to that doctor's chambers only.
- **Why:** self-serve SaaS. The doctor manages their own team without contacting the admin.
- **Patient benefit:** the chamber is set up faster, so online serials are available sooner.
- **Doctor benefit:** full control: add or remove an assistant at any time.
- **Built:** in **My panel → My assistants** the doctor enters the assistant's name and phone and gets a **6-digit code**, valid for 7 days, to give them in person. The assistant opens **Join as an assistant** (`/join-staff`) and enters phone + code. A new number creates a login; a number that already has a patient account confirms its password. Only a hash of the code is stored. Five wrong tries close the invite. A doctor has at most 5 assistants and open invites. A removed assistant keeps their login as a patient account. Without SMS (F14) a typed phone number alone would let anyone claim it, which is why the code exists; once SMS is ready it can be sent by SMS. One assistant works for one doctor for now (`users.doctor_id`); `doctor_staff` (one assistant for several doctors) is left for later.

#### F9. "Next patient" button for the doctor ✅
- **What:** a doctor without an assistant runs the queue from their own panel.
- **Status:** built 24 Dec 2026. The doctor panel now has the same controls as the staff desk (Next, pause, running late, walk-in, check-in).

#### F10. Phone OTP login ✅ (built 25 Dec 2026, in SMS test mode until an SMS account is set up)
- **What:** log in with a 6-digit code sent by SMS instead of a password.
- **Why:** many patients forget passwords. OTP also proves the phone number is really theirs, and SMS alerts (F14) depend on correct numbers.
- **Patient benefit:** nothing to remember.
- **Doctor benefit:** fewer fake bookings from fake numbers.
- **Built:** Log in and Create account have an **SMS code** option, and it's the default; the password option stays. The code is 6 digits, valid 5 minutes, stored only as a hash, closed after 5 wrong tries, at most 3 per phone per hour and 60 seconds apart. Logging in by code marks the number as verified.

#### F11. Family members ❌
- **What:** one account books for a mother, father or child. Each booking shows the family member's name.
- **Why:** in Bangladesh one person usually books for the whole family. Today they would need a separate phone number for each person.
- **Patient benefit:** a son books for his mother from his own phone, and gets her alerts.
- **Doctor benefit:** the patient list shows the real patient's name and age.

#### F12. Visit history 🟡 (My bookings exists)
- **What:** past visits by doctor and date, with a prescription later (F23).
- **Patient benefit:** they know when they last saw the doctor and when the follow-up is due.

#### F13. Admin verification queue ✅ (built 24 Dec 2026)
- **What:** one page where the admin approves or rejects new doctors (by BMDC number) and new hospitals.
- **Why:** F6 and F7 depend on it.
- **Patient benefit:** trust.
- **Doctor benefit:** quick approval.
- **Built:** the admin's **Verify doctors** tab shows how many are waiting. Each card shows the BMDC number large, with a link to the BMDC website, plus degree, chambers and history. Approve, or reject with a reason the doctor sees. Every decision is saved in `audit_log`. The **Hospitals** part lists requested hospitals with who asked, the chambers already there and **listed hospitals that may be the same place**. The admin approves, rejects (the chamber stays as a private chamber), or merges the request into the listed one, and the chamber moves there.

### Phase 2: What keeps people using it (about 3–4 weeks)

#### F14. SMS alerts ✅ (built 25 Dec 2026, in SMS test mode until an SMS account is set up)
- **What:** *"Booked #12, about 7:40 PM"*, *"3 patients before you, please start coming"*, *"You're next"*, *"Doctor is on leave tomorrow"*. Sent in Bangla through a Bangladeshi SMS gateway.
- **Why:** many patients don't have the app or mobile data. SMS reaches every phone.
- **Patient benefit:** no need to watch the queue all evening; the phone tells them when to go.
- **Doctor benefit:** reminders cut no-shows, and no-shows are lost income.
- **Built:** alerts go into an **outbox** table in the same transaction as the booking, Next, running late or leave, and a worker sends them every 5 seconds. A failed SMS is tried again after 1, 5 and 15 minutes, then marked failed. The alerts are: booked (with expected time), you're next, 3 patients before you (only to those not yet arrived), running late (with the new time), leave (serial cancelled) and an 8 AM reminder. Patients also see them under the 🔔 bell, and the admin sees every message under **Admin → SMS**. **Test mode** (`SMS_PROVIDER=console`, the default) sends nothing and prints the messages in the server log. To go live, open an account with any Bangladeshi SMS gateway and set `SMS_PROVIDER=http` and `SMS_HTTP_URL` in `backend/.env`.

#### F15. Push notifications (Firebase) ❌
- **What:** the same alerts as F14, free, for app users.
- **Why:** each SMS costs money. Push is free for patients who have the app.
- **Benefit:** the same as F14, at lower cost for the doctor's plan.

#### F16. Follow-up booking ❌
- **What:** the assistant books *"come back in 7 days"* from the patient list before the patient leaves.
- **Patient benefit:** a guaranteed serial for the follow-up, with no queue the next time.
- **Doctor benefit:** patients come back as planned.

#### F17. Ratings and reviews ❌
- **What:** a review is allowed only after a visit marked done, so every review comes from a real patient.
- **Patient benefit:** honest information for choosing a doctor, including *"waiting time was short"*.
- **Doctor benefit:** good reviews bring new patients, which gives doctors a reason to keep their queue accurate.

#### F18. Doctor dashboard 🟡 (the admin has reports)
- **What:** patients per day, no-show rate, average minutes per patient, busiest days, income.
- **Patient benefit:** indirect: the doctor sets realistic daily limits, so estimates are better.
- **Doctor benefit:** a reason to pay for the Pro plan.

#### F19. Bangla/English switch 🟡 (the landing page has Bangla advice)
- **What:** the whole site and app in Bangla, with an English option.
- **Why:** many patients and assistants are more comfortable in Bangla.
- **Patient benefit:** older patients and patients outside the cities can use it on their own.

#### F20. Wait-time report (evidence for the capstone) ❌
- **What:** average wait from check-in to call, and how close the predicted time was to the real time.
- **Why:** your report has to prove the system saves time. F2's check-in times make this measurable.
- **Benefit:** for you, the main result of the evaluation chapter. For doctors, proof that their chamber is efficient.

### Phase 3: Money and advanced features (only if time allows)

#### F21. Booking fee or deposit by bKash or Nagad ❌
- **Why:** a small deposit sharply reduces no-shows.
- **Patient benefit:** the serial is confirmed, and the deposit counts toward the fee.
- **Doctor benefit:** fewer empty slots.

#### F22. Pro subscription billing ❌
- **Why:** the SaaS business model: the doctor pays monthly for Pro features.

#### F23. Simple e-prescription ❌
- **Patient benefit:** the prescription is never lost; it stays in their visit history.
- **Doctor benefit:** a clear record when the patient comes back.

#### F24. Hospital admin accounts ❌
- **What:** a hospital claims its page and manages the doctors who sit there.
- **Why:** one hospital with 20 doctors is a bigger customer than one doctor.

#### F25. Phone booking by the assistant 🟡 (walk-ins exist, for today only)
- **What:** a patient phones the chamber, and the assistant books any future date for them in 10 seconds.
- **Why:** this keeps the system usable for people without a smartphone, and assistants already take phone bookings today, on paper.

---

## 5. Risks, and the solution for each

| Risk | Solution |
|---|---|
| Doctors won't sign up (chicken-and-egg problem) | Start with **1–3 real chambers** in Rajshahi. Make it free and very easy for the assistant. One working chamber beats 1,000 empty profiles. |
| Fake doctor profiles | BMDC number checked by the admin (F13) and a "Verified" badge |
| Patients without smartphones or internet | SMS (F14), walk-ins, and phone booking by the assistant (F25) |
| No-shows | SMS reminders, skip and rejoin (F2), an optional bKash deposit (F21), limits for repeat no-shows |
| Health data privacy | Keep only what's needed, use HTTPS, show patient phone numbers only to that chamber's staff, publish a privacy policy, never sell data |
| Wrong OSM hospital data | Marked "information only, call before visiting"; doctors and admins correct it |
| Too big for a 16-week capstone | **Build Phase 1 fully and well**, plus SMS from Phase 2. Describe the rest as "future work" in the report. A working, tested core with real trial data impresses more than many half-finished features. |

## 6. In one line

**Good idea, if you stay focused:** be the best chamber serial and live queue system for doctors and
their assistants in Bangladesh, free for patients, and measured by the hours it saves them.

## 7. Build order

1. ~~**F1–F4** (save time)~~ ✅ done 24 Dec 2026.
2. ~~**F5** multiple chambers~~ ✅ done 24 Dec 2026.
3. ~~**F6 + F13** doctor sign-up and verification~~ ✅ and ~~**F7** hospitals~~ ✅ done 24 Dec 2026. ~~**F8** assistants~~ ✅ done 24 Dec 2026.
4. ~~**F10 + F14** OTP and SMS~~ ✅ done 25 Dec 2026 in test mode. Real SMS needs an SMS gateway account in your name (NID and payment), then two lines in `.env`.
5. **F20** wait-time report, before the clinic trial in week 13.
6. Everything else, if time allows.

## Sources
- [IDEAS/RePEc: 2025 BSMMU study, digital vs traditional appointments](https://ideas.repec.org/a/bjc/journl/v12y2025i8p67-71.html)
- [core.ac.uk: outpatient waiting time study](https://core.ac.uk/download/352126092.pdf)
- [TBS: Waiting for your doctor](https://www.tbsnews.net/bangladesh/health/when-doctors-have-no-time-patientseven-private-chambers-399878?amp)
- [bdnews24: wait 78 minutes to see a DMCH doctor](https://bdnews24.com/bangladesh/wait-78-minutes-to-see-a-dmch-doctor)
- [ePharma: 38K+ doctor chambers directory](https://epharma.com.bd/en/doctors)
- [DocTime: App Store](https://apps.apple.com/us/app/doctime/id1586295223?l=ru)
- [Daktarbhai: App Store](https://apps.apple.com/us/app/daktarbhai/id1489638121)
- [Niramoy Healthcare Platform: MIT Solve](https://solve.mit.edu/solutions/28968)
- [ChamberBD: Capterra](https://www.capterra.in/software/1102523/ChamberBD)
- [EPS: healthcare payment solutions](https://eps.com.bd/healthcare-payment-solutions)
