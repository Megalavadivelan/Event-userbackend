const nodemailer = require("nodemailer");
const QRCode = require("qrcode");
const { getTransporterOptions } = require("./OrganizerRequestEmailService");

const SUBJECT_PREFIX = "Booking confirmed – Eventora";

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
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Date to be announced";
  }

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
};

const createBookingEmailContent = (booking, tickets) => {
  const eventName = booking.eventName || "Event";
  const eventDate = formatEventDate(booking.eventDate);
  const eventTime = booking.eventTime || "To be announced";
  const venue = booking.eventLocation || "To be announced";
  const bookingId = booking._id?.toString() || "Not available";
  const safeEventName = escapeHtml(eventName);
  const safeEventDate = escapeHtml(eventDate);
  const safeEventTime = escapeHtml(eventTime);
  const safeVenue = escapeHtml(venue);
  const safeBookingId = escapeHtml(bookingId);

  const ticketCards = tickets
    .map(
      (ticket) => `<tr>
        <td style="padding:0 0 14px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#111a31" style="background-color:#111a31;border:1px solid #354067;border-radius:14px;">
            <tr>
              <td style="padding:18px 20px;">
                <p style="margin:0 0 6px;font-size:10px;font-weight:bold;letter-spacing:2px;color:#a89bc6;">ADMIT ONE</p>
                <p style="margin:0 0 14px;font-size:18px;font-weight:bold;color:#ffffff;">${escapeHtml(ticket.attendeeName)}</p>
                <p style="margin:0 0 7px;font-size:12px;color:#a9b5d3;">TICKET ID&nbsp; <strong style="color:#e8e4ff;">${escapeHtml(ticket.ticketId)}</strong></p>
                <p style="margin:0;font-size:12px;color:#a9b5d3;">SEAT&nbsp; <strong style="color:#d8b8ff;">${escapeHtml(ticket.seatNumber)}</strong></p>
              </td>
              <td width="126" align="center" style="width:126px;padding:14px 14px 14px 4px;">
                <img src="cid:${escapeHtml(ticket.cid)}" width="104" height="104" alt="QR code for ticket ${escapeHtml(ticket.ticketId)}" style="display:block;width:104px;height:104px;padding:7px;background-color:#ffffff;border:0;border-radius:8px;">
              </td>
            </tr>
          </table>
        </td>
      </tr>`
    )
    .join("");

  const textTickets = tickets
    .map(
      (ticket, index) =>
        `Ticket ${index + 1}\nAttendee: ${ticket.attendeeName}\nTicket ID: ${ticket.ticketId}\nSeat: ${ticket.seatNumber}`
    )
    .join("\n\n");

  const subjectEventName = String(eventName)
    .replace(/[\r\n]+/g, " ")
    .slice(0, 120);

  return {
    subject: `${SUBJECT_PREFIX}: ${subjectEventName}`,
    text: `BOOKING CONFIRMED\n\n${eventName}\nDate: ${eventDate}\nTime: ${eventTime}\nVenue: ${venue}\nBooking ID: ${bookingId}\n\n${textTickets}\n`,
    html: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      @media only screen and (max-width: 620px) {
        .universe-outer { padding: 12px 6px !important; }
        .universe-card { width: 100% !important; }
        .universe-pad { padding-left: 18px !important; padding-right: 18px !important; }
        .event-title { font-size: 25px !important; }
        .ticket-name { font-size: 16px !important; }
      }
    </style>
    <title>${escapeHtml(SUBJECT_PREFIX)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#050711;font-family:Arial,Helvetica,sans-serif;color:#f5f2ff;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your Eventora booking is confirmed. Your digital tickets are inside.</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#050711" class="universe-outer" style="padding:30px 12px;background-color:#050711;background-image:radial-gradient(ellipse at 50% 0%,#251747 0%,#0b1021 48%,#050711 100%);">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" bgcolor="#0b1020" class="universe-card" style="width:100%;max-width:600px;background-color:#0b1020;border:1px solid #2d3554;border-radius:20px;overflow:hidden;">
            <tr>
              <td class="universe-pad" bgcolor="#11162b" style="padding:26px 34px 30px;background-color:#11162b;background-image:radial-gradient(circle at 15% 20%,#c9b9ff 0 1px,transparent 1.5px),radial-gradient(circle at 82% 15%,#9fb5ff 0 1px,transparent 1.5px),radial-gradient(circle at 72% 68%,#d7c8ff 0 1px,transparent 1.5px),linear-gradient(145deg,#17132e 0%,#111a35 52%,#24163f 100%);">
                <p style="margin:0 0 27px;text-align:center;font-size:17px;font-weight:bold;letter-spacing:4px;color:#ffffff;">EVENTORA<span style="color:#bba1ff;">.</span></p>
                <p style="margin:0 0 8px;text-align:center;font-size:11px;font-weight:bold;letter-spacing:3px;color:#bba7f6;">YOUR PLACE IN THE UNIVERSE IS RESERVED</p>
                <h1 class="event-title" style="margin:0 0 18px;text-align:center;font-size:31px;line-height:1.2;color:#ffffff;">BOOKING CONFIRMED</h1>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#151d38" style="background-color:#151d38;background-image:linear-gradient(125deg,#151d38,#24183e);border:1px solid #48416c;border-radius:14px;">
                  <tr><td align="center" style="padding:18px 16px 8px;font-size:22px;letter-spacing:7px;color:#d4c6ff;">✦ &nbsp; ✧ &nbsp; ✦</td></tr>
                  <tr><td align="center" style="padding:0 20px 20px;font-size:13px;letter-spacing:1px;color:#aebbe0;">AN EXPERIENCE AMONG THE STARS</td></tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="universe-pad" bgcolor="#0b1020" style="padding:27px 34px 8px;background-color:#0b1020;">
                <h2 style="margin:0 0 15px;font-size:21px;line-height:1.35;color:#ffffff;">${safeEventName}</h2>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#111a31" style="background-color:#111a31;border:1px solid #2d3858;border-radius:13px;">
                  <tr><td style="padding:14px 17px;border-bottom:1px solid #26314d;font-size:12px;color:#a8b3cf;">DATE</td><td align="right" style="padding:14px 17px;border-bottom:1px solid #26314d;font-size:13px;font-weight:bold;color:#f5f2ff;">${safeEventDate}</td></tr>
                  <tr><td style="padding:14px 17px;border-bottom:1px solid #26314d;font-size:12px;color:#a8b3cf;">TIME</td><td align="right" style="padding:14px 17px;border-bottom:1px solid #26314d;font-size:13px;font-weight:bold;color:#f5f2ff;">${safeEventTime}</td></tr>
                  <tr><td style="padding:14px 17px;border-bottom:1px solid #26314d;font-size:12px;color:#a8b3cf;">VENUE</td><td align="right" style="padding:14px 17px;border-bottom:1px solid #26314d;font-size:13px;font-weight:bold;color:#f5f2ff;">${safeVenue}</td></tr>
                  <tr><td style="padding:14px 17px;font-size:12px;color:#a8b3cf;">BOOKING ID</td><td align="right" style="padding:14px 17px;font-size:12px;font-weight:bold;color:#cbb6ff;word-break:break-all;">${safeBookingId}</td></tr>
                </table>
                <p style="margin:24px 0 13px;font-size:11px;font-weight:bold;letter-spacing:2px;color:#bba7f6;">YOUR DIGITAL TICKETS</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${ticketCards}</table>
                <p style="margin:9px 0 22px;text-align:center;font-size:13px;line-height:1.7;color:#aab5d0;">Present the QR code on each ticket at the entrance. Each ticket is assigned to its attendee and seat.</p>
              </td>
            </tr>
            <tr>
              <td class="universe-pad" style="padding:18px 34px 22px;border-top:1px solid #252d47;text-align:center;">
                <p style="margin:0 0 6px;font-size:13px;font-weight:bold;letter-spacing:1px;color:#ddd4f7;">Eventora</p>
                <p style="margin:0;font-size:11px;line-height:1.6;color:#818da9;">A universe of experiences, made for you.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`,
  };
};

const groupTicketsByEmail = (attendees) => {
  const groups = new Map();
  for (const attendee of attendees) {
    const email = attendee.email.trim().toLowerCase();
    const group = groups.get(email) || [];
    group.push(attendee);
    groups.set(email, group);
  }
  return groups;
};

const sendBookingConfirmationEmails = async (
  booking,
  {
    transportFactory = nodemailer.createTransport,
    qrCode = QRCode,
    transporterOptions = getTransporterOptions(),
  } = {}
) => {
  const { from, ...smtpOptions } = transporterOptions;
  const transporter = transportFactory(smtpOptions);
  const groups = groupTicketsByEmail(booking.attendees);
  let sentCount = 0;
  let failedCount = 0;

  for (const [recipient, attendees] of groups) {
    try {
      const tickets = [];
      const attachments = [];

      for (const attendee of attendees) {
        if (!attendee.ticketId || !attendee.seatNumber) {
          throw new Error("Booking attendee is missing ticket allocation");
        }

        const cid = `ticket-${attendee.ticketId}@eventora`;
        const qrDataUrl = await qrCode.toDataURL(attendee.ticketId, {
          errorCorrectionLevel: "H",
          margin: 1,
          width: 192,
          color: { dark: "#11162B", light: "#FFFFFF" },
        });
        const encodedQr = qrDataUrl.match(/^data:image\/png;base64,(.+)$/);
        if (!encodedQr) {
          throw new Error("QR code generator returned invalid image data");
        }

        tickets.push({
          attendeeName: attendee.name,
          ticketId: attendee.ticketId,
          seatNumber: attendee.seatNumber,
          cid,
        });
        attachments.push({
          filename: `${attendee.ticketId}.png`,
          content: Buffer.from(encodedQr[1], "base64"),
          contentType: "image/png",
          cid,
        });
      }

      const content = createBookingEmailContent(booking, tickets);
      const result = await transporter.sendMail({
        from,
        to: recipient,
        ...content,
        attachments,
      });

      if (
        Array.isArray(result.accepted) &&
        !result.accepted.some(
          (address) => String(address).toLowerCase() === recipient
        )
      ) {
        throw new Error("Mail provider did not accept the recipient");
      }
      sentCount += 1;
    } catch (error) {
      failedCount += 1;
      console.error("BOOKING CONFIRMATION EMAIL ERROR:", {
        name: error instanceof Error ? error.name : "UnknownError",
        ...(typeof error?.code === "string" ? { code: error.code } : {}),
      });
    }
  }

  return {
    recipientCount: groups.size,
    sentCount,
    failedCount,
  };
};

module.exports = {
  createBookingEmailContent,
  groupTicketsByEmail,
  sendBookingConfirmationEmails,
};
