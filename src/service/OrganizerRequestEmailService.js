const nodemailer = require("nodemailer");

const SUBJECT = "Your Organizer Request Has Been Received – Eventora 🚀";
const CONFIRMATION =
  "Your Organizer Request has been successfully submitted. We are excited that you want to become part of the Eventora community.";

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

const createConfirmationEmail = ({
  organizerName,
  emailAddress,
  submittedAt,
  status,
}) => {
  const name =
    typeof organizerName === "string" && organizerName.trim()
      ? organizerName.trim()
      : "there";
  const submissionDate = new Date(submittedAt);
  const formattedDate = Number.isNaN(submissionDate.getTime())
    ? "Not available"
    : new Intl.DateTimeFormat("en-US", {
        dateStyle: "long",
        timeZone: "UTC",
      }).format(submissionDate);
  const displayStatus =
    status === "Pending" || !status ? "Pending Review" : status;
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(emailAddress);
  const safeDate = escapeHtml(formattedDate);
  const safeStatus = escapeHtml(displayStatus);

  return {
    subject: SUBJECT,
    text: `Hello ${name},\n\nThank you for choosing Eventora!\n\n${CONFIRMATION}\n\nRequest Details:\n- Organizer Name: ${name}\n- Email Address: ${emailAddress || "Not available"}\n- Request Submission Date: ${formattedDate}\n- Request Status: ${displayStatus}\n\nOur team will review your request and notify you once it has been approved or rejected.\n\n"Dream Big. Create Events. Launch Memories."\n\nThank you,\nTeam Eventora`,
    html: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      @media only screen and (max-width: 620px) {
        .email-outer { padding: 14px 8px !important; }
        .email-card { width: 100% !important; }
        .email-pad { padding-left: 22px !important; padding-right: 22px !important; }
        .hero-title { font-size: 30px !important; }
      }
    </style>
    <title>${SUBJECT}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#080611;font-family:Arial,Helvetica,sans-serif;color:#f7f3ff;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your Eventora Organizer Request is in our launch queue.</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#080611" class="email-outer" style="background-color:#080611;padding:36px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" bgcolor="#120d20" class="email-card" style="width:100%;max-width:600px;background-color:#120d20;border:1px solid #302044;border-radius:22px;overflow:hidden;">
            <tr>
              <td class="email-pad" bgcolor="#171027" style="padding:31px 38px 34px;background-color:#171027;background-image:linear-gradient(145deg,#171027 0%,#281246 58%,#160c27 100%);">
                <p style="margin:0 0 24px;font-size:17px;font-weight:bold;letter-spacing:4px;color:#ffffff;">EVENTORA<span style="color:#bf8cff;">.</span></p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td align="center" style="padding:8px 0 20px;">
                      <table role="presentation" width="118" height="118" cellspacing="0" cellpadding="0" border="0" bgcolor="#2c1850" style="width:118px;height:118px;background-color:#2c1850;background-image:radial-gradient(circle,#56318c 0%,#24133f 68%);border:1px solid #8154bc;border-radius:60px;">
                        <tr><td align="center" valign="middle" style="font-size:55px;line-height:1;">&#128640;</td></tr>
                      </table>
                      <p style="margin:14px 0 0;font-size:12px;letter-spacing:5px;color:#bd9bea;">&#10022; &nbsp; &#10022; &nbsp; &#10022;</p>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 9px;text-align:center;font-size:11px;font-weight:bold;letter-spacing:3px;color:#c59bff;">ORGANIZER REQUEST RECEIVED</p>
                <h1 class="hero-title" style="margin:0;text-align:center;font-size:36px;line-height:1.18;font-weight:700;color:#ffffff;">Your Journey<br>Starts Here!</h1>
                <p style="margin:16px 0 0;text-align:center;font-size:15px;line-height:1.7;color:#d9ccea;">Thank you for choosing Eventora. Your next big idea is now on its way.</p>
              </td>
            </tr>
            <tr>
              <td class="email-pad" bgcolor="#120d20" style="padding:31px 38px 18px;background-color:#120d20;">
                <p style="margin:0 0 14px;font-size:19px;font-weight:bold;color:#ffffff;">Hello ${safeName},</p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.8;color:#d0c7dc;">Thank you for choosing Eventora!<br><br>${escapeHtml(CONFIRMATION)}</p>
                <p style="margin:0 0 12px;font-size:12px;font-weight:bold;letter-spacing:2px;color:#bd8cff;">REQUEST DETAILS</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#1b1429" style="margin:0 0 22px;background-color:#1b1429;border:1px solid #382750;border-radius:13px;">
                  <tr>
                    <td style="padding:18px 20px;border-bottom:1px solid #382750;font-size:13px;color:#a998bd;">Organizer Name</td>
                    <td align="right" style="padding:18px 20px;border-bottom:1px solid #382750;font-size:13px;font-weight:bold;color:#ffffff;">${safeName}</td>
                  </tr>
                  <tr>
                    <td style="padding:15px 20px;border-bottom:1px solid #382750;font-size:13px;color:#a998bd;">Email Address</td>
                    <td align="right" style="padding:15px 20px;border-bottom:1px solid #382750;font-size:13px;color:#e8dcf7;word-break:break-word;">${safeEmail}</td>
                  </tr>
                  <tr>
                    <td style="padding:15px 20px;border-bottom:1px solid #382750;font-size:13px;color:#a998bd;">Request Submission Date</td>
                    <td align="right" style="padding:15px 20px;border-bottom:1px solid #382750;font-size:13px;color:#e8dcf7;">${safeDate}</td>
                  </tr>
                  <tr>
                    <td style="padding:15px 20px;font-size:13px;color:#a998bd;">Request Status</td>
                    <td align="right" style="padding:15px 20px;font-size:13px;font-weight:bold;color:#d7adff;">${safeStatus}</td>
                  </tr>
                </table>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#211438" style="margin:0 0 25px;background-color:#211438;border-left:3px solid #a855f7;border-radius:8px;">
                  <tr>
                    <td style="padding:16px 18px;font-size:14px;line-height:1.75;color:#d9ccea;">Our team will review your request and notify you once it has been approved or rejected.</td>
                  </tr>
                </table>
                <p style="margin:0 0 20px;text-align:center;font-size:14px;font-style:italic;letter-spacing:.3px;color:#cda8ff;">“Dream Big. Create Events. Launch Memories.”</p>
                <p style="margin:0 0 5px;font-size:14px;color:#b9adc8;">Thank you,</p>
                <p style="margin:0 0 24px;font-size:15px;font-weight:bold;color:#ffffff;">Team Eventora</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#1b1429" style="background-color:#1b1429;border-radius:10px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:12px;line-height:1.6;color:#a998bd;">Your organizer request is now with our review team. Keep an eye on your inbox for updates.</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="email-pad" style="padding:19px 38px 24px;border-top:1px solid #302044;text-align:center;">
                <p style="margin:0;font-size:11px;line-height:1.6;color:#887a99;">This is an automated confirmation from Eventora. Please do not reply to this email.</p>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0;font-size:11px;letter-spacing:2px;color:#675872;">DREAM BIG&nbsp; · &nbsp;LAUNCH BOLDLY</p>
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

const sendOrganizerRequestConfirmation = async ({
  to,
  organizerName,
  emailAddress,
  submittedAt,
  status,
}) => {
  if (typeof to !== "string" || !to.trim()) {
    const error = new Error("Authenticated recipient email is unavailable");
    error.code = "MAIL_RECIPIENT_MISSING";
    throw error;
  }

  const { from, ...transportOptions } = getTransporterOptions();
  const transporter = nodemailer.createTransport(transportOptions);
  const email = createConfirmationEmail({
    organizerName,
    emailAddress,
    submittedAt,
    status,
  });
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
