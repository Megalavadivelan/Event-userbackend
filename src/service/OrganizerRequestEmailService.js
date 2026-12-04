const nodemailer = require("nodemailer");

const SUBJECT = "Event organizer request received";
const CONFIRMATION =
  "Your Event Organizer request was successfully submitted to the admin. Please wait for a call from us.";

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const createConfirmationEmail = (organizerName) => {
  const name =
    typeof organizerName === "string" && organizerName.trim()
      ? organizerName.trim()
      : "there";
  const greeting = `Hi ${name},`;

  return {
    subject: SUBJECT,
    text: `${greeting}\n\n${CONFIRMATION}\n\nOur admin team will review your proposal and contact you with an update.\n\nThank you,\nEvent Organizer Team 🚀`,
    html: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${SUBJECT}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#eef2f8;font-family:Arial,Helvetica,sans-serif;color:#17233c;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your organizer request is in our launch queue.</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#eef2f8;padding:32px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border-radius:18px;overflow:hidden;">
            <tr>
              <td style="padding:34px 36px 38px;background-color:#101b3b;background-image:linear-gradient(135deg,#101b3b,#253b70);color:#ffffff;">
                <p style="margin:0 0 22px;font-size:13px;font-weight:bold;letter-spacing:2px;color:#c5d5ff;">EVENTORA&nbsp; / &nbsp;ORGANIZER PORTAL</p>
                <p style="margin:0 0 10px;font-size:38px;line-height:1;">&#128640;</p>
                <h1 style="margin:0 0 12px;font-size:29px;line-height:1.2;color:#ffffff;">Your idea is cleared for takeoff!</h1>
                <p style="margin:0;font-size:16px;line-height:1.6;color:#e0e8ff;">We have received your Event Organizer request.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:34px 36px 18px;">
                <p style="margin:0 0 16px;font-size:19px;font-weight:bold;color:#17233c;">${escapeHtml(greeting)}</p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.8;color:#4b5872;">${CONFIRMATION}</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 24px;background-color:#f4f7ff;border-left:4px solid #ff8a3d;border-radius:8px;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <p style="margin:0 0 8px;font-size:14px;font-weight:bold;color:#17233c;">What happens next</p>
                      <p style="margin:0;font-size:14px;line-height:1.7;color:#4b5872;">Our admin team will review your proposal and contact you with an update. Please keep your phone available.</p>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 6px;font-size:15px;line-height:1.7;color:#4b5872;">Thanks for bringing your idea to us. We’re excited to see where it goes!</p>
                <p style="margin:0;font-size:15px;font-weight:bold;color:#17233c;">The Event Organizer Team <span aria-hidden="true">&#128640;</span></p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 36px 26px;border-top:1px solid #e8edf5;text-align:center;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#7a869b;">This is an automated confirmation of your organizer request.</p>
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

const getTransporterOptions = (env = process.env) => {
  const host = env.MAIL_HOST?.trim() || "smtp.gmail.com";
  const port = Number(env.MAIL_PORT || 465);
  const user = env.MAIL_USER?.trim();
  const from = env.MAIL_FROM?.trim() || user;
  const password =
    host.toLowerCase() === "smtp.gmail.com"
      ? env.MAIL_PASSWORD?.replace(/\s/g, "")
      : env.MAIL_PASSWORD;

  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !user ||
    !password ||
    !from
  ) {
    const error = new Error("Mail provider configuration is incomplete");
    error.code = "MAIL_CONFIGURATION";
    throw error;
  }

  return {
    host,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    tls: { minVersion: "TLSv1.2" },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
    auth: {
      user,
      pass: password,
    },
    from,
  };
};

const sendOrganizerRequestConfirmation = async ({ to, organizerName }) => {
  const { from, ...transportOptions } = getTransporterOptions();
  const transporter = nodemailer.createTransport(transportOptions);
  const email = createConfirmationEmail(organizerName);
  const result = await transporter.sendMail({
    from,
    to,
    ...email,
  });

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
  createConfirmationEmail,
  getTransporterOptions,
  sendOrganizerRequestConfirmation,
};
