import { timingSafeEqual, randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import nodemailer from "nodemailer";

const allowedCategories = new Set(["Women", "Men", "Child"]);
const allowedTimes = new Set(["10:00 AM", "12:30 PM", "3:00 PM", "5:30 PM"]);
const salonAddress = "Türbe Yolu Caddesi, Esentepe Mahallesi, Bartın, Türkiye";
const salonWhatsApp = "https://wa.me/905376387269";
const allowedServices = new Set([
  "Knotless Box Braids",
  "Men's Cornrows & Stitch Braids",
  "Fulani & Tribal Braids",
  "Two-Strand Twists",
  "Locs Maintenance & Retwist",
  "Kids & Gentle Plaiting",
  "Basic Plaiting",
  "Signature Knotless",
  "Men's Groom & Braid",
  "VIP Full-Set & Care",
]);
const bookingColumns = `
  reference_id,
  client_category,
  service,
  booking_date,
  booking_time,
  client_name,
  client_phone,
  client_email,
  notes,
  status,
  created_at
`;

function respond(res, status, data) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json(data);
}

function getSql() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured on the server.");
  }
  return neon(process.env.DATABASE_URL);
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function salonDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function validateBooking(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Request body must be a JSON object." };
  }

  const booking = {
    client_category: typeof body.client_category === "string" ? body.client_category.trim() : "",
    service: typeof body.service === "string" ? body.service.trim() : "",
    booking_date: body.booking_date,
    booking_time: typeof body.booking_time === "string" ? body.booking_time.trim() : "",
    client_name: typeof body.client_name === "string" ? body.client_name.trim() : "",
    client_phone: typeof body.client_phone === "string" ? body.client_phone.trim() : "",
    client_email: typeof body.client_email === "string" ? body.client_email.trim() : "",
    notes: body.notes === undefined || body.notes === null ? "" : body.notes,
  };

  if (!allowedCategories.has(booking.client_category)) {
    return { error: "Choose a valid client category." };
  }
  if (!allowedServices.has(booking.service)) {
    return { error: "Choose a valid service." };
  }
  if (!isValidDate(booking.booking_date)) {
    return { error: "Choose a valid booking date in YYYY-MM-DD format." };
  }
  if (booking.booking_date < salonDate()) {
    return { error: "Choose today or a future booking date." };
  }
  if (!allowedTimes.has(booking.booking_time)) {
    return { error: "Choose one of the available time slots." };
  }
  if (!booking.client_name || booking.client_name.length > 100) {
    return { error: "Client name is required and must be 100 characters or fewer." };
  }
  const phoneDigits = booking.client_phone.replace(/\D/g, "");
  if (!/^\+?[\d ()-]+$/.test(booking.client_phone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
    return { error: "Enter a valid phone number." };
  }
  if (
    booking.client_email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(booking.client_email)
  ) {
    return { error: "Enter a valid email address." };
  }
  if (typeof booking.notes !== "string" || booking.notes.length > 2000) {
    return { error: "Hair notes must be 2,000 characters or fewer." };
  }

  return { booking };
}

function authorizedAdmin(req) {
  const configuredPin = process.env.ADMIN_PIN;
  const providedPin = req.headers["x-admin-pin"];
  if (!configuredPin || typeof providedPin !== "string") return false;

  const configured = Buffer.from(configuredPin);
  const provided = Buffer.from(providedPin);
  return configured.length === provided.length && timingSafeEqual(configured, provided);
}

function readBody(req) {
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return req.body;
}

function makeReference() {
  return `SB-${randomBytes(2).toString("hex").toUpperCase()}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function formatBookingDate(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value ?? "");
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function emailRow(label, value) {
  return `<tr><th align="left" style="padding:8px 12px;color:#75695f">${escapeHtml(label)}</th><td style="padding:8px 12px;color:#1c1c1c">${escapeHtml(value)}</td></tr>`;
}

function createSalonTransporter(createTransport = nodemailer.createTransport) {
  const { SALON_EMAIL, SALON_EMAIL_APP_PASSWORD } = process.env;
  if (!SALON_EMAIL || !SALON_EMAIL_APP_PASSWORD) return null;
  return createTransport({
    service: "gmail",
    auth: {
      user: SALON_EMAIL,
      pass: SALON_EMAIL_APP_PASSWORD,
    },
  });
}

async function sendBookingEmails(booking) {
  const { SALON_EMAIL, SALON_EMAIL_APP_PASSWORD, SALON_NOTIFY_EMAIL } = process.env;
  if (!SALON_EMAIL || !SALON_EMAIL_APP_PASSWORD) return;

  try {
    const bookingDate = formatBookingDate(booking.booking_date);
    const transporter = createSalonTransporter();
    if (!transporter) return;
    const clientSubject = `SHELLY BRAIDS — Booking Registered (${booking.reference_id})`;
    const salonSubject = `New Booking: ${booking.client_name} — ${bookingDate} at ${booking.booking_time}`;
    const clientText = [
      `Hello ${booking.client_name},`,
      "Your booking request has been registered and is pending salon confirmation.",
      `Booking reference: ${booking.reference_id}`,
      `Category: ${booking.client_category}`,
      `Style/service: ${booking.service}`,
      `Date: ${bookingDate}`,
      `Time: ${booking.booking_time}`,
      `Salon address: ${salonAddress}`,
      `For questions or style consultations, message WhatsApp at +90 537 638 72 69: ${salonWhatsApp}`,
    ].join("\n\n");
    const clientHtml = `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1c1c1c">
        <h2 style="color:#9b7558">Your booking is registered</h2>
        <p>Hello ${escapeHtml(booking.client_name)},</p>
        <p>Your booking request has been registered and is pending salon confirmation.</p>
        <table style="border-collapse:collapse">${[
          emailRow("Booking reference", booking.reference_id),
          emailRow("Category", booking.client_category),
          emailRow("Style/service", booking.service),
          emailRow("Date", bookingDate),
          emailRow("Time", booking.booking_time),
          emailRow("Salon address", salonAddress),
        ].join("")}</table>
        <p>For questions or style consultations, message us on
          <a href="${salonWhatsApp}">WhatsApp at +90 537 638 72 69</a>.
        </p>
      </div>`;
    const phoneDigits = booking.client_phone.replace(/\D/g, "");
    const clientWhatsApp = `https://wa.me/${phoneDigits}`;
    const salonText = [
      `Booking reference: ${booking.reference_id}`,
      `Client name: ${booking.client_name}`,
      `Client phone: ${booking.client_phone}`,
      `Client email: ${booking.client_email}`,
      `Client category: ${booking.client_category}`,
      `Service: ${booking.service}`,
      `Booking date: ${bookingDate}`,
      `Booking time: ${booking.booking_time}`,
      `Notes: ${booking.notes || "None provided"}`,
      `Message client on WhatsApp: ${clientWhatsApp}`,
    ].join("\n");
    const salonHtml = `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1c1c1c">
        <h2 style="color:#9b7558">New booking request</h2>
        <table style="border-collapse:collapse">${[
          emailRow("Booking reference", booking.reference_id),
          emailRow("Client name", booking.client_name),
          emailRow("Client phone", booking.client_phone),
          emailRow("Client email", booking.client_email),
          emailRow("Client category", booking.client_category),
          emailRow("Service", booking.service),
          emailRow("Booking date", bookingDate),
          emailRow("Booking time", booking.booking_time),
          emailRow("Notes", booking.notes || "None provided"),
        ].join("")}</table>
        <p><a href="${clientWhatsApp}">Message client on WhatsApp</a></p>
      </div>`;

    const messages = [
      {
        to: booking.client_email,
        subject: clientSubject,
        text: clientText,
        html: clientHtml,
      },
      {
        to: SALON_NOTIFY_EMAIL || SALON_EMAIL,
        subject: salonSubject,
        text: salonText,
        html: salonHtml,
      },
    ];
    const results = await Promise.allSettled(
      messages.map(async (message) => transporter.sendMail({ from: SALON_EMAIL, ...message }))
    );
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        const recipient = index === 0 ? "client confirmation" : "salon notification";
        console.error(`${recipient} email failed:`, result.reason?.message || result.reason);
      }
    });
  } catch (error) {
    console.error("Booking email setup failed:", error?.message || error);
  }
}

export async function sendAppointmentConfirmedEmail(booking, createTransport = nodemailer.createTransport) {
  const { SALON_EMAIL } = process.env;
  const transporter = createSalonTransporter(createTransport);
  if (!transporter) return;

  const bookingDate = formatBookingDate(booking.booking_date);
  const subject = `SHELLY BRAIDS — Appointment Confirmed! (${booking.reference_id})`;
  const text = [
    `Hello ${booking.client_name},`,
    "Your appointment has been Confirmed by SHELLY BRAIDS.",
    `Booking reference: ${booking.reference_id}`,
    `Category: ${booking.client_category}`,
    `Style/service: ${booking.service}`,
    `Date: ${bookingDate}`,
    `Time: ${booking.booking_time}`,
    `Salon address: ${salonAddress}`,
    `Questions or need to reschedule? Message us on WhatsApp at +90 537 638 72 69: ${salonWhatsApp}`,
  ].join("\n\n");
  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1c1c1c">
      <h2 style="color:#9b7558">Your appointment is confirmed</h2>
      <p>Hello ${escapeHtml(booking.client_name)},</p>
      <p>Your appointment has been <strong>Confirmed</strong> by SHELLY BRAIDS.</p>
      <table style="border-collapse:collapse">${[
        emailRow("Booking reference", booking.reference_id),
        emailRow("Category", booking.client_category),
        emailRow("Style/service", booking.service),
        emailRow("Date", bookingDate),
        emailRow("Time", booking.booking_time),
        emailRow("Salon address", salonAddress),
      ].join("")}</table>
      <p>Questions or need to reschedule? Message us on
        <a href="${salonWhatsApp}">WhatsApp at +90 537 638 72 69</a>.
      </p>
    </div>`;

  await transporter.sendMail({
    from: SALON_EMAIL,
    to: booking.client_email,
    subject,
    text,
    html,
  });
}

export default async function handler(req, res, dependencies = {}) {
  const sqlFactory = dependencies.getSql || getSql;
  const sendConfirmedEmail = dependencies.sendConfirmedEmail || sendAppointmentConfirmedEmail;

  if (req.method === "GET") {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const date = url.searchParams.get("date");
    if (date !== null && !isValidDate(date)) {
      return respond(res, 400, { error: "Date must use YYYY-MM-DD format." });
    }
    if (date === null && !authorizedAdmin(req)) {
      return respond(res, process.env.ADMIN_PIN ? 401 : 503, {
        error: process.env.ADMIN_PIN ? "Admin PIN is invalid." : "ADMIN_PIN is not configured.",
      });
    }

    try {
      const sql = sqlFactory();
      if (date !== null) {
        const rows = await sql`
          SELECT booking_time
          FROM bookings
          WHERE booking_date = ${date}::date
            AND status IN ('Pending', 'Confirmed')
          ORDER BY booking_time
        `;
        return respond(res, 200, { bookedSlots: rows.map((row) => row.booking_time) });
      }

      const bookings = await sql`
        SELECT ${sql.unsafe(bookingColumns)}
        FROM bookings
        ORDER BY created_at DESC
      `;
      return respond(res, 200, { bookings });
    } catch (error) {
      console.error("GET /api/bookings failed:", error);
      return respond(res, 500, { error: "Unable to load bookings." });
    }
  }

  if (req.method === "POST") {
    const { booking, error } = validateBooking(readBody(req));
    if (error) return respond(res, 400, { error });

    try {
      const sql = sqlFactory();
      const referenceId = makeReference();
      const rows = await sql`
        INSERT INTO bookings (
          reference_id,
          client_category,
          service,
          booking_date,
          booking_time,
          client_name,
          client_phone,
          client_email,
          notes,
          status
        )
        VALUES (
          ${referenceId},
          ${booking.client_category},
          ${booking.service},
          ${booking.booking_date}::date,
          ${booking.booking_time},
          ${booking.client_name},
          ${booking.client_phone},
          ${booking.client_email},
          ${booking.notes},
          'Pending'
        )
        RETURNING ${sql.unsafe(bookingColumns)}
      `;
      await sendBookingEmails(rows[0]);
      return respond(res, 201, { booking: rows[0] });
    } catch (error) {
      if (error && error.code === "23505") {
        return respond(res, 409, { error: "That time slot has just been booked. Please choose another." });
      }
      console.error("POST /api/bookings failed:", error);
      return respond(res, 500, { error: "Unable to register this booking." });
    }
  }

  if (req.method === "PATCH") {
    if (!authorizedAdmin(req)) {
      return respond(res, process.env.ADMIN_PIN ? 401 : 503, {
        error: process.env.ADMIN_PIN ? "Admin PIN is invalid." : "ADMIN_PIN is not configured.",
      });
    }

    const body = readBody(req);
    const referenceId = typeof body?.reference_id === "string" ? body.reference_id.trim() : "";
    const status = body?.status;
    if (!/^SB-[A-F0-9]{4}$/.test(referenceId)) {
      return respond(res, 400, { error: "A valid booking reference is required." });
    }
    if (!["Confirmed", "Completed", "Cancelled"].includes(status)) {
      return respond(res, 400, { error: "Choose a valid booking status." });
    }

    try {
      const sql = sqlFactory();
      const rows = await sql`
        UPDATE bookings
        SET status = ${status}
        WHERE reference_id = ${referenceId}
          AND status IS DISTINCT FROM ${status}
        RETURNING ${sql.unsafe(bookingColumns)}
      `;
      let booking = rows[0];
      const transitionedToConfirmed = status === "Confirmed" && Boolean(booking);
      if (!booking) {
        const existingRows = await sql`
          SELECT ${sql.unsafe(bookingColumns)}
          FROM bookings
          WHERE reference_id = ${referenceId}
        `;
        booking = existingRows[0];
      }
      if (!booking) return respond(res, 404, { error: "Booking not found." });

      if (transitionedToConfirmed) {
        try {
          await sendConfirmedEmail(booking);
        } catch (error) {
          console.error("Appointment confirmation email failed:", error?.message || error);
        }
      }
      return respond(res, 200, { booking });
    } catch (error) {
      console.error("PATCH /api/bookings failed:", error);
      return respond(res, 500, { error: "Unable to update this booking." });
    }
  }

  res.setHeader("Allow", "GET, POST, PATCH");
  return respond(res, 405, { error: "Method not allowed." });
}
