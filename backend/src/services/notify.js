// F14: SMS alerts through an outbox (docs/SYSTEM-DESIGN.md, section 12).
// Alerts are written to `notifications` inside the same transaction as the change, so a crash
// can't lose one, and the API never waits for the SMS company. src/worker.js sends them.
// Texts are short and in Bangla; names and times stay in English letters so they read on any phone.
const { todayIn } = require('../lib/util');

const RETRY_MIN = [1, 5, 15]; // wait before the 2nd, 3rd and 4th try; then failed
const MAX_TRIES = 3;

function timeText(ctx, d) {
  if (!d) return null;
  return new Intl.DateTimeFormat('en-US', { timeZone: ctx.tz, hour: 'numeric', minute: '2-digit' }).format(new Date(d));
}

function dateText(date) {
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Booking rows with what a message needs: phone, doctor name, chamber name. */
function apptInfo(db) {
  return db('appointments as a')
    .join('doctors as d', 'd.id', 'a.doctor_id')
    .join('users as du', 'du.id', 'd.user_id')
    .leftJoin('chambers as c', 'c.id', 'a.chamber_id')
    .leftJoin('users as pu', 'pu.id', 'a.patient_id')
    .select('a.*', 'du.name as doctor_name', 'c.name as chamber_name', db.raw('COALESCE(pu.phone, a.patient_phone) as phone'));
}

/** Writes one alert. The same dedupe_key twice is ignored, so retries and re-runs are safe. */
async function enqueue(ctx, db, { userId = null, phone = null, appointmentId = null, type, body, dedupeKey = null }) {
  if (!userId && !phone) return;
  const now = ctx.now();
  await db('notifications').insert({
    user_id: userId,
    phone,
    appointment_id: appointmentId,
    channel: phone ? 'sms' : 'in_app',
    type,
    body: body.slice(0, 500),
    status: phone ? 'pending' : 'sent',
    next_try_at: now,
    dedupe_key: dedupeKey,
    created_at: now,
    sent_at: phone ? null : now,
  }).onConflict('dedupe_key').ignore();
}

const forAppt = (a) => ({ userId: a.patient_id || null, phone: a.phone || null, appointmentId: a.id });

const MESSAGES = {
  booked: (ctx, a) => `সিরিয়াল #${a.serial_no} নিশ্চিত: ${a.doctor_name}, ${a.chamber_name || ''}, ${dateText(a.date)}`
    + `${a.expected_at ? `, আনুমানিক ${timeText(ctx, a.expected_at)}` : ''}। -DoctorSerial`,
  ahead3: (_ctx, a) => `${a.doctor_name}: আপনার আগে আর ৩ জন রোগী। এখন রওনা দিন। সিরিয়াল #${a.serial_no}`,
  next: (_ctx, a) => `${a.doctor_name}: আপনি পরের রোগী (সিরিয়াল #${a.serial_no})। চেম্বারের দরজার কাছে থাকুন।`,
  late: (ctx, a, minutes) => `${a.doctor_name} আজ প্রায় ${minutes} মিনিট দেরিতে আসবেন।`
    + `${a.expected_at ? ` আপনার নতুন আনুমানিক সময় ${timeText(ctx, new Date(new Date(a.expected_at).getTime() + minutes * 60000))}।` : ''}`
    + ` সিরিয়াল #${a.serial_no}`,
  leave: (_ctx, a) => `${a.doctor_name} ${dateText(a.date)} ছুটিতে থাকবেন। আপনার সিরিয়াল #${a.serial_no} বাতিল হয়েছে। অন্য দিনে বুক করুন।`,
  reminder: (ctx, a) => `আজ ${a.doctor_name}, ${a.chamber_name || ''}। সিরিয়াল #${a.serial_no}`
    + `${a.expected_at ? `, আনুমানিক ${timeText(ctx, a.expected_at)}` : ''}। লাইভ সিরিয়াল দেখে রওনা দিন।`,
};

/** "Booked #12, about 7:40 PM". */
async function booked(ctx, trx, appointmentId) {
  const a = await apptInfo(trx).where('a.id', appointmentId).first();
  if (a && !a.is_walk_in) {
    await enqueue(ctx, trx, { ...forAppt(a), type: 'booked', body: MESSAGES.booked(ctx, a), dedupeKey: `booked:${a.id}` });
  }
}

/**
 * After "Next": tell the patient who is now next, and the one with 3 patients before them
 * (if they haven't arrived yet), to start coming. `order` = the waiting bookings in call order.
 */
async function afterNext(ctx, trx, order) {
  const nextOne = order[0];
  const fourth = order[3];
  if (nextOne && !nextOne.is_walk_in) {
    const a = await apptInfo(trx).where('a.id', nextOne.id).first();
    await enqueue(ctx, trx, { ...forAppt(a), type: 'next', body: MESSAGES.next(ctx, a), dedupeKey: `next:${a.id}` });
  }
  if (fourth && !fourth.is_walk_in && fourth.status === 'booked') {
    const a = await apptInfo(trx).where('a.id', fourth.id).first();
    await enqueue(ctx, trx, { ...forAppt(a), type: 'ahead3', body: MESSAGES.ahead3(ctx, a), dedupeKey: `ahead3:${a.id}` });
  }
}

/** "Doctor running about N minutes late" to today's patients of this chamber who are still waiting. */
async function late(ctx, trx, { chamberId, date, minutes }) {
  const rows = await apptInfo(trx).where({ 'a.chamber_id': chamberId, 'a.date': date }).whereIn('a.status', ['booked', 'waiting'])
    .where('a.is_walk_in', false);
  for (const a of rows) {
    await enqueue(ctx, trx, { ...forAppt(a), type: 'late', body: MESSAGES.late(ctx, a, minutes), dedupeKey: `late:${a.id}:${minutes}` });
  }
}

/** "Doctor on leave, your serial is cancelled" for bookings a leave cancelled. */
async function leave(ctx, trx, appointmentIds) {
  if (!appointmentIds.length) return;
  const rows = await apptInfo(trx).whereIn('a.id', appointmentIds).where('a.is_walk_in', false);
  for (const a of rows) {
    await enqueue(ctx, trx, { ...forAppt(a), type: 'leave', body: MESSAGES.leave(ctx, a), dedupeKey: `leave:${a.id}` });
  }
}

/** From 8 AM: a reminder to everyone booked for today (not those who booked in the last 3 hours). */
async function morningReminders(ctx) {
  const now = ctx.now();
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: ctx.tz, hour: 'numeric', hourCycle: 'h23' }).format(now));
  if (hour < 8 || hour >= 22) return 0;
  const rows = await apptInfo(ctx.db).where({ 'a.date': todayIn(ctx.tz, now), 'a.status': 'booked', 'a.is_walk_in': false })
    .where('a.booked_at', '<', new Date(now.getTime() - 3 * 3600000));
  for (const a of rows) {
    await enqueue(ctx, ctx.db, { ...forAppt(a), type: 'reminder', body: MESSAGES.reminder(ctx, a), dedupeKey: `remind:${a.id}` });
  }
  return rows.length;
}

/** Sends up to 50 due alerts. A failed SMS is tried again after 1, 5 and 15 minutes, then marked failed. */
async function sendDue(ctx, limit = 50) {
  const now = ctx.now();
  const due = await ctx.db('notifications').where({ status: 'pending' }).where('next_try_at', '<=', now)
    .orderBy('id').limit(limit);
  let sent = 0;
  for (const n of due) {
    try {
      await ctx.sms.send(n.phone, n.body);
      await ctx.db('notifications').where({ id: n.id }).update({ status: 'sent', sent_at: ctx.now(), tries: n.tries + 1, error: null });
      sent += 1;
    } catch (err) {
      const tries = n.tries + 1;
      await ctx.db('notifications').where({ id: n.id }).update({
        tries,
        error: String(err.message).slice(0, 255),
        ...(tries > MAX_TRIES ? { status: 'failed' } : { next_try_at: new Date(now.getTime() + RETRY_MIN[tries - 1] * 60000) }),
      });
    }
  }
  return sent;
}

module.exports = { enqueue, booked, afterNext, late, leave, morningReminders, sendDue, MESSAGES };
