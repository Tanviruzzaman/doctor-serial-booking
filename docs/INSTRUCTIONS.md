# Owner's instructions and decisions

Collected from the first build chat (22–24 Dec 2026). The full plan is in [PLAN.md](PLAN.md).

## What I asked for

1. Build **Doctor Serial Booking** as both a **website and a mobile app**, following PLAN.md.
2. Run the **website first**; login and create account must work.
3. Be able to **check all data in the database** to confirm it is saved correctly.
4. Use real **hospital and doctor information** for Bangladesh (an API or open data), so users benefit,
   and connect hospitals to the booking system.
5. **Landing page**: good colours, a banner, and **health advice in Bangla**.
   Then: doctor list (name, location, degree), booking, and hospital info.
6. Fix the **card design**; be able to **log in as a doctor**.
7. Explain the **project structure, architecture and how the parts connect**, step by step, so I can learn the code.
8. Make it **SaaS-style**:
   - doctors and patients enter their own data;
   - all hospitals across Bangladesh are listed;
   - when a doctor creates a profile, all their information is set and patients see
     which hospital/chamber they sit at;
   - add more features that both doctors and patients need, based on research, so it is truly usable.

## Main goal (decided 24 Dec 2026)

**Save patients' time.** Patients should not wait for hours at the hospital; they should arrive
close to their turn and finish quickly.

## Agreed next work (approved 24 Dec 2026; items 1–3 built the same day)

1. **Expected time at booking** ("Serial #12, about 7:40 PM") and a **"leave home by"** time on the live queue page.
2. **Check-in** on arrival; staff can **skip** a patient who hasn't checked in, and they **rejoin** when they arrive.
3. **"Doctor running late"** and **"Doctor on leave"** notices on the live queue page and in My bookings.

Later:

4. Notifications: in-app first, then SMS (Bangladeshi gateway) and Firebase push for the app.
5. Wait-time report for admin and doctor (average wait, prediction accuracy) as evidence for the capstone report.
