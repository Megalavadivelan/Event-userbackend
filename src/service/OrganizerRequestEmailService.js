const nodemailer = require("nodemailer");

const SUBJECT = "Event organizer request received";
const TEXT =
  "Your Event Organizer request was successfully submitted to the admin. Please wait for a call from us.";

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

const sendOrganizerRequestConfirmation = async ({ to }) => {
  const { from, ...transportOptions } = getTransporterOptions();
  const transporter = nodemailer.createTransport(transportOptions);
  const result = await transporter.sendMail({
    from,
    to,
    subject: SUBJECT,
    text: TEXT,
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
  getTransporterOptions,
  sendOrganizerRequestConfirmation,
};
