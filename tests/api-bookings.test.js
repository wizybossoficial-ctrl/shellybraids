import assert from "node:assert/strict";
import test from "node:test";
import handler, { sendAppointmentConfirmedEmail } from "../api/bookings.js";

const adminPin = "test-admin-pin";
const initialBooking = {
  reference_id: "SB-1A2B",
  client_category: "Women",
  service: "Knotless Box Braids",
  booking_date: "2026-08-15",
  booking_time: "12:30 PM",
  client_name: "A & B",
  client_phone: "+90 537 638 72 69",
  client_email: "client@example.com",
  notes: "Shoulder-length hair",
  status: "Pending",
  created_at: "2026-08-01T10:00:00.000Z",
};

function fakeSqlFor(booking) {
  const sql = async (strings, ...values) => {
    const query = strings.join(" ");
    if (query.includes("UPDATE bookings")) {
      const [nextStatus, referenceId] = values;
      if (booking.reference_id !== referenceId || booking.status === nextStatus) return [];
      Object.assign(booking, { status: nextStatus });
      return [{ ...booking }];
    }
    if (query.includes("SELECT") && query.includes("FROM bookings")) {
      return booking.reference_id === values[1] ? [{ ...booking }] : [];
    }
    throw new Error(`Unexpected SQL in test: ${query}`);
  };
  sql.unsafe = (value) => value;
  return sql;
}

async function patchBooking(booking, status, sendConfirmedEmail) {
  const response = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  await handler(
    {
      method: "PATCH",
      headers: { "x-admin-pin": adminPin },
      body: { reference_id: booking.reference_id, status },
    },
    response,
    {
      getSql: () => fakeSqlFor(booking),
      sendConfirmedEmail,
    }
  );
  return response;
}

async function withAdminPin(callback) {
  const previous = process.env.ADMIN_PIN;
  process.env.ADMIN_PIN = adminPin;
  try {
    await callback();
  } finally {
    if (previous === undefined) delete process.env.ADMIN_PIN;
    else process.env.ADMIN_PIN = previous;
  }
}

test("sends confirmation only for the first transition to Confirmed", async () => {
  await withAdminPin(async () => {
    const booking = { ...initialBooking };
    const sent = [];
    const sendConfirmedEmail = async (record) => sent.push(record.reference_id);

    const first = await patchBooking(booking, "Confirmed", sendConfirmedEmail);
    assert.equal(first.statusCode, 200);
    assert.equal(first.body.booking.status, "Confirmed");
    assert.deepEqual(sent, ["SB-1A2B"]);

    const repeat = await patchBooking(booking, "Confirmed", sendConfirmedEmail);
    assert.equal(repeat.statusCode, 200);
    assert.equal(repeat.body.booking.status, "Confirmed");
    assert.deepEqual(sent, ["SB-1A2B"]);

    const complete = await patchBooking(booking, "Completed", sendConfirmedEmail);
    assert.equal(complete.statusCode, 200);
    assert.equal(complete.body.booking.status, "Completed");
    assert.deepEqual(sent, ["SB-1A2B"]);
  });
});

test("SMTP failures do not fail a Confirmed status update", async () => {
  await withAdminPin(async () => {
    const booking = { ...initialBooking };
    const originalConsoleError = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args);
    try {
      const response = await patchBooking(booking, "Confirmed", async () => {
        throw new Error("SMTP unavailable");
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.body.booking.status, "Confirmed");
      assert.equal(logged.length, 1);
      assert.match(logged[0][0], /Appointment confirmation email failed/);
    } finally {
      console.error = originalConsoleError;
    }
  });
});

test("confirmation email contains the appointment details and awaits SMTP", async () => {
  const previousEmail = process.env.SALON_EMAIL;
  const previousPassword = process.env.SALON_EMAIL_APP_PASSWORD;
  process.env.SALON_EMAIL = "salon@example.com";
  process.env.SALON_EMAIL_APP_PASSWORD = "test-only-app-password";
  let transportOptions;
  let sentMessage;
  let sendFinished = false;

  try {
    await sendAppointmentConfirmedEmail(initialBooking, (options) => {
      transportOptions = options;
      return {
        async sendMail(message) {
          await new Promise((resolve) => setImmediate(resolve));
          sentMessage = message;
          sendFinished = true;
        },
      };
    });
  } finally {
    if (previousEmail === undefined) delete process.env.SALON_EMAIL;
    else process.env.SALON_EMAIL = previousEmail;
    if (previousPassword === undefined) delete process.env.SALON_EMAIL_APP_PASSWORD;
    else process.env.SALON_EMAIL_APP_PASSWORD = previousPassword;
  }

  assert.equal(transportOptions.service, "gmail");
  assert.equal(transportOptions.auth.user, "salon@example.com");
  assert.equal(sentMessage.to, "client@example.com");
  assert.equal(sentMessage.subject, "SHELLY BRAIDS — Appointment Confirmed! (SB-1A2B)");
  assert.equal(sendFinished, true);
  for (const detail of [
    "Confirmed",
    "SB-1A2B",
    "Women",
    "Knotless Box Braids",
    "2026-08-15",
    "12:30 PM",
    "Türbe Yolu Caddesi, Esentepe Mahallesi, Bartın, Türkiye",
    "https://wa.me/905376387269",
  ]) {
    assert.ok(sentMessage.text.includes(detail), `Expected email text to include ${detail}`);
  }
  assert.ok(sentMessage.html.includes("A &amp; B"));
});
