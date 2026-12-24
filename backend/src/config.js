require('dotenv').config({ quiet: true });

const config = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'doctor_serial',
  },
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  tz: process.env.APP_TZ || 'Asia/Dhaka',
  maxBookingDaysAhead: Number(process.env.MAX_BOOKING_DAYS_AHEAD || 30),
  // F10/F14. console = test mode (nothing sent). http = a real gateway; see src/providers/sms.js.
  sms: {
    provider: process.env.SMS_PROVIDER || 'console',
    url: process.env.SMS_HTTP_URL || '',
    failWords: (process.env.SMS_HTTP_FAIL_WORDS || '').split(',').map((w) => w.trim()).filter(Boolean),
  },
  production: process.env.NODE_ENV === 'production',
};

module.exports = config;
