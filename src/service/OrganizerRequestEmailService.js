const nodemailer = require("nodemailer");

const SUBJECT = "Event organizer request received";
const TEXT =
  "Your Event Organizer request was successfully submitted to the admin. Please wait for a call from us.";

const sendOrganizerRequestConfirmation = async ({ to, requestId }) => {
  const {
    MAIL_HOST,
    MAIL_PORT,
    MAIL_USER,
    MAIL_PASSWORD,
    MAIL_FROM,
  } = process.env;
  const port = Number(MAIL_PORT);

  if (
    !MAIL_HOST ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !MAIL_USER ||
    !MAIL_PASSWORD ||
    !MAIL_FROM
  ) {
    throw new Error("Mail provider configuration is incomplete");
  }

  const transporter = nodemailer.createTransport({
    host: MAIL_HOST,
    port,
    secure: port === 465,
    auth: {
      user: MAIL_USER,
      pass: MAIL_PASSWORD,
    },
  });
  const result = await transporter.sendMail({
    from: MAIL_FROM,
    to,
    subject: SUBJECT,
    text: TEXT,
    messageId: `<organizer-request-${requestId}@eventora>`,
  });

  if (
    Array.isArray(result.accepted) &&
    !result.accepted.some(
      (address) => String(address).toLowerCase() === to.toLowerCase()
    )
  ) {
    throw new Error("Mail provider did not accept the recipient");
  }

  return result;
};

module.exports = {
  sendOrganizerRequestConfirmation,
};
