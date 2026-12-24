// Background jobs inside the API process (F14): every 5 seconds send due SMS from the outbox;
// every 10 minutes queue the morning reminders (from 8 AM, once per booking).
const notify = require('./services/notify');

function startWorker(ctx, { sendEveryMs = 5000, remindEveryMs = 600000 } = {}) {
  let busy = false;
  const send = async () => {
    if (busy) return;
    busy = true;
    try {
      await notify.sendDue(ctx);
    } catch (err) {
      console.error(`SMS worker: ${err.message}`);
    } finally {
      busy = false;
    }
  };
  const remind = () => notify.morningReminders(ctx).catch((err) => console.error(`Reminders: ${err.message}`));
  const timers = [setInterval(send, sendEveryMs), setInterval(remind, remindEveryMs)];
  remind();
  return () => timers.forEach(clearInterval);
}

module.exports = { startWorker };
