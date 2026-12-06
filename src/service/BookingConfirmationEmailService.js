const nodemailer = require("nodemailer");
const { getTransporterOptions } = require("./OrganizerRequestEmailService");

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const formatEventDate = (value) => {
  if (!value) {
    return "Not provided";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Not provided";
  }
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
};

const createBookingConfirmationEmail = (booking) => {
  const bookingId = String(booking._id || "");
  const eventName = booking.eventName || "Event";
  const eventDate = formatEventDate(booking.eventDate);
  const eventTime = booking.eventTime || "Not provided";
  const eventLocation = booking.eventLocation || "Not provided";
  const ticketCount = Number(booking.numberOfTickets) || 0;
  const totalAmount = Number(booking.totalAmount);
  const formattedAmount = Number.isFinite(totalAmount)
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(totalAmount)
    : "Not available";
  const attendees = Array.isArray(booking.attendees)
    ? booking.attendees
        .map((attendee) => attendee.name)
        .filter((name) => typeof name === "string" && name.trim())
    : [];
  const attendeeText = attendees.length ? attendees.join(", ") : "Not provided";
  const safe = {
    bookingId: escapeHtml(bookingId),
    eventName: escapeHtml(eventName),
    eventDate: escapeHtml(eventDate),
    eventTime: escapeHtml(eventTime),
    eventLocation: escapeHtml(eventLocation),
    ticketCount: escapeHtml(ticketCount),
    totalAmount: escapeHtml(formattedAmount),
    attendeeText: escapeHtml(attendeeText),
  };

  return {
    subject: "Your Eventora booking is confirmed",
    text: `Your Eventora booking is confirmed.\n\nEvent: ${eventName}\nDate: ${eventDate}\nTime: ${eventTime}\nVenue: ${eventLocation}\nBooking ID: ${bookingId}\nTickets: ${ticketCount}\nAttendees: ${attendeeText}\nTotal: ${formattedAmount}\n\nWe look forward to seeing you!`,
    html: `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f4f2fb;font-family:Arial,Helvetica,sans-serif;color:#211b2b;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr><td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">
          <tr><td style="padding:28px 32px;background:#38206b;color:#ffffff;">
            <p style="margin:0 0 10px;font-size:13px;font-weight:bold;letter-spacing:3px;">EVENTORA</p>
            <h1 style="margin:0;font-size:26px;">Your booking is confirmed</h1>
          </td></tr>
          <tr><td style="padding:28px 32px;">
            <p style="margin:0 0 22px;line-height:1.6;">We’re excited to see you. Keep these booking details handy:</p>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
              <tr><td style="padding:10px 0;color:#70677c;">Event</td><td align="right" style="padding:10px 0;font-weight:bold;">${safe.eventName}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Date</td><td align="right" style="padding:10px 0;">${safe.eventDate}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Time</td><td align="right" style="padding:10px 0;">${safe.eventTime}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Venue</td><td align="right" style="padding:10px 0;">${safe.eventLocation}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Booking ID</td><td align="right" style="padding:10px 0;">${safe.bookingId}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Tickets</td><td align="right" style="padding:10px 0;">${safe.ticketCount}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Attendees</td><td align="right" style="padding:10px 0;">${safe.attendeeText}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Total</td><td align="right" style="padding:10px 0;font-weight:bold;">${safe.totalAmount}</td></tr>
            </table>
            <p style="margin:24px 0 0;line-height:1.6;">Thank you for choosing Eventora. We look forward to seeing you!</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`,
  };
};

const createBookingCancellationEmail = (booking) => {
  const userName = String(booking.userName || "Eventora customer");
  const eventName = String(booking.eventName || "Event");
  const bookingId = String(booking._id || "");
  const refundStatus = String(booking.refundStatus || "Not available");
  const refundAmount = Number(booking.refundAmount);
  const formattedRefund = Number.isFinite(refundAmount)
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(refundAmount)
    : "Not available";
  const refundReferenceId = String(booking.refundReferenceId || "");
  const cancellationDate = booking.cancellationDate
    ? new Intl.DateTimeFormat("en-IN", {
        dateStyle: "long",
        timeZone: "Asia/Kolkata",
      }).format(new Date(booking.cancellationDate))
    : "Not available";
  const mockNotice =
    refundStatus === "Mock Refunded"
      ? "This is a mock refund record only; no real payment gateway refund was processed."
      : "";
  const safe = {
    userName: escapeHtml(userName),
    eventName: escapeHtml(eventName),
    bookingId: escapeHtml(bookingId),
    refundStatus: escapeHtml(refundStatus),
    refundAmount: escapeHtml(formattedRefund),
    refundReferenceId: escapeHtml(refundReferenceId || "Not applicable"),
    cancellationDate: escapeHtml(cancellationDate),
    mockNotice: escapeHtml(mockNotice),
  };

  return {
    subject:
      "Event Booking Cancellation & Refund Confirmation – Eventora",
    text: [
      `Hello ${userName},`,
      "",
      `Your booking for ${eventName} has been cancelled.`,
      `Booking ID: ${bookingId}`,
      `Cancellation date: ${cancellationDate}`,
      `Refund status: ${refundStatus}`,
      `Refund amount: ${formattedRefund}`,
      `Refund reference: ${refundReferenceId || "Not applicable"}`,
      mockNotice,
    ]
      .filter(Boolean)
      .join("\n"),
    html: `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f4f2fb;font-family:Arial,Helvetica,sans-serif;color:#211b2b;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
      <tr><td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">
          <tr><td style="padding:28px 32px;background:#38206b;color:#ffffff;">
            <p style="margin:0 0 10px;font-size:13px;font-weight:bold;letter-spacing:3px;">EVENTORA</p>
            <h1 style="margin:0;font-size:26px;">Booking cancellation confirmed</h1>
          </td></tr>
          <tr><td style="padding:28px 32px;">
            <p style="margin:0 0 22px;line-height:1.6;">Hello ${safe.userName}, your booking cancellation has been recorded.</p>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
              <tr><td style="padding:10px 0;color:#70677c;">Event</td><td align="right" style="padding:10px 0;font-weight:bold;">${safe.eventName}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Booking ID</td><td align="right" style="padding:10px 0;">${safe.bookingId}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Cancelled on</td><td align="right" style="padding:10px 0;">${safe.cancellationDate}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Refund status</td><td align="right" style="padding:10px 0;font-weight:bold;">${safe.refundStatus}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Refund amount</td><td align="right" style="padding:10px 0;">${safe.refundAmount}</td></tr>
              <tr><td style="padding:10px 0;color:#70677c;">Refund reference</td><td align="right" style="padding:10px 0;">${safe.refundReferenceId}</td></tr>
            </table>
            ${safe.mockNotice ? `<p style="margin:20px 0 0;line-height:1.6;color:#9a4f00;">${safe.mockNotice}</p>` : ""}
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`,
  };
};

const sendBookingConfirmationEmail = async (booking) => {
  const to =
    typeof booking.userEmail === "string" ? booking.userEmail.trim() : "";
  if (!to) {
    const error = new Error("Booking owner email is unavailable");
    error.code = "MAIL_RECIPIENT_MISSING";
    throw error;
  }

  const { from, ...transportOptions } = getTransporterOptions();
  const transporter = nodemailer.createTransport(transportOptions);
  const email = createBookingConfirmationEmail(booking);
  const result = await transporter.sendMail({ from, to, ...email });

  if (
    Array.isArray(result.accepted) &&
    !result.accepted.some(
      (address) => String(address).toLowerCase() === to.toLowerCase()
    )
  ) {
    const error = new Error("Mail provider did not accept the recipient");
    error.code = "MAIL_RECIPIENT_REJECTED";
    throw error;
  }

  return result;
};

const sendBookingCancellationEmail = async (booking) => {
  const to =
    typeof booking.userEmail === "string" ? booking.userEmail.trim() : "";
  if (!to) {
    const error = new Error("Booking owner email is unavailable");
    error.code = "MAIL_RECIPIENT_MISSING";
    throw error;
  }

  const { from, ...transportOptions } = getTransporterOptions();
  const transporter = nodemailer.createTransport(transportOptions);
  const email = createBookingCancellationEmail(booking);
  const result = await transporter.sendMail({ from, to, ...email });

  if (
    Array.isArray(result.accepted) &&
    !result.accepted.some(
      (address) => String(address).toLowerCase() === to.toLowerCase()
    )
  ) {
    const error = new Error("Mail provider did not accept the recipient");
    error.code = "MAIL_RECIPIENT_REJECTED";
    throw error;
  }

  return result;
};

module.exports = {
  createBookingCancellationEmail,
  createBookingConfirmationEmail,
  sendBookingCancellationEmail,
  sendBookingConfirmationEmail,
};
