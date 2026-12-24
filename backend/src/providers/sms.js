// The one place that talks to an SMS company. Everything else calls sms.send(phone, text).
//
// SMS_PROVIDER=console (default, "test mode"): nothing is sent and nothing costs money; each
//   message is printed in the server log, and OTP codes are also shown on screen (not in production).
// SMS_PROVIDER=http: any Bangladeshi gateway with a simple web API (BulkSMSBD, Alpha SMS,
//   SSL Wireless...). Put the address from the company's documentation in SMS_HTTP_URL, with
//   {phone} (01XXXXXXXXX), {phone880} (8801XXXXXXXXX) and {text} where they go, for example:
//   SMS_HTTP_URL=https://gateway.example.com/send?api_key=KEY&senderid=ID&number={phone880}&message={text}
//   Success = an HTTP 2xx answer that does not look like an error. Check the company's docs:
//   some answer 200 with an error code in the body; list those words in SMS_HTTP_FAIL_WORDS.

function consoleSms({ log = true } = {}) {
  return {
    name: 'console',
    testMode: true,
    async send(phone, text) {
      if (log) console.log(`[SMS test mode] to ${phone}: ${text}`);
      return { id: `console-${Date.now()}` };
    },
  };
}

function httpSms({ url, failWords = [] }) {
  if (!url || !url.includes('{text}')) throw new Error('SMS_HTTP_URL must be set and contain {text}');
  return {
    name: 'http',
    testMode: false,
    async send(phone, text) {
      const target = url
        .replaceAll('{phone}', encodeURIComponent(phone))
        .replaceAll('{phone880}', encodeURIComponent(`88${phone}`))
        .replaceAll('{text}', encodeURIComponent(text));
      const res = await fetch(target, { signal: AbortSignal.timeout(15000) });
      const body = (await res.text()).slice(0, 300);
      if (!res.ok) throw new Error(`gateway answered ${res.status}: ${body}`);
      const bad = failWords.find((w) => w && body.toLowerCase().includes(w.toLowerCase()));
      if (bad) throw new Error(`gateway said: ${body}`);
      return { id: body.slice(0, 60) };
    },
  };
}

function createSms(options = {}) {
  const provider = options.provider || 'console';
  if (provider === 'console') return consoleSms(options);
  if (provider === 'http') return httpSms(options);
  throw new Error(`Unknown SMS_PROVIDER "${provider}" (use console or http)`);
}

module.exports = { createSms };
