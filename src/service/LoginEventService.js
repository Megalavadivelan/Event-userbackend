const crypto = require("node:crypto");

const LOGIN_EVENT_PATH = "/security/login-events";
const DELIVERY_TIMEOUT_MS = 2000;

const describeUserAgent = (userAgent) => {
  if (!userAgent) {
    return { browser: "Unknown", device: "Unknown" };
  }

  const browserMatchers = [
    [/Edg\/([\d.]+)/, "Edge"],
    [/OPR\/([\d.]+)/, "Opera"],
    [/SamsungBrowser\/([\d.]+)/, "Samsung Internet"],
    [/Firefox\/([\d.]+)/, "Firefox"],
    [/FxiOS\/([\d.]+)/, "Firefox"],
    [/Chrome\/([\d.]+)/, "Chrome"],
    [/Version\/([\d.]+).*Safari/, "Safari"],
  ];
  const browserMatch = browserMatchers.find(([pattern]) =>
    pattern.test(userAgent)
  );
  const browser = browserMatch
    ? `${browserMatch[1]} ${userAgent.match(browserMatch[0])[1]}`
    : "Unknown";

  let device = "Unknown";
  if (/iPad|Tablet/i.test(userAgent)) {
    device = "Tablet";
  } else if (/iPhone|iPod|Android.*Mobile|Mobile/i.test(userAgent)) {
    device = "Mobile";
  } else if (/Android/i.test(userAgent)) {
    device = "Tablet";
  } else if (/Windows NT/i.test(userAgent)) {
    device = "Desktop (Windows)";
  } else if (/Macintosh|Mac OS X/i.test(userAgent)) {
    device = "Desktop (macOS)";
  } else if (/Linux/i.test(userAgent)) {
    device = "Desktop (Linux)";
  }

  return { browser, device };
};

const createLoginEvent = ({
  request,
  userId = null,
  userEmail,
  status,
  loginMethod,
}) => {
  const userAgent =
    (typeof request?.get === "function" && request.get("user-agent")) ||
    request?.headers?.["user-agent"] ||
    "";
  const { browser, device } = describeUserAgent(userAgent);
  const normalizedEmail =
    typeof userEmail === "string" ? userEmail.trim().toLowerCase() : "";

  return {
    eventId: crypto.randomUUID(),
    userId: userId == null ? null : String(userId),
    userEmail: normalizedEmail.slice(0, 320),
    status,
    loginMethod,
    ipAddress: request?.ip || request?.socket?.remoteAddress || "",
    browser,
    device,
    occurredAt: new Date().toISOString(),
  };
};

const logDeliveryFailure = (eventId, reason, statusCode) => {
  const details = { eventId, reason };
  if (statusCode !== undefined) {
    details.statusCode = statusCode;
  }
  console.error("Login event delivery failed", details);
};

const reportLoginEvent = async (details) => {
  let event;
  try {
    event = createLoginEvent(details);
  } catch {
    console.error("Login event delivery failed", {
      reason: "event_creation_failed",
    });
    return false;
  }

  const baseUrl = process.env.ADMIN_BACKEND_URL;
  const secret = process.env.LOGIN_EVENT_HMAC_SECRET;
  if (!baseUrl || !secret) {
    logDeliveryFailure(event.eventId, "missing_configuration");
    return false;
  }

  let endpoint;
  try {
    endpoint = new URL(LOGIN_EVENT_PATH, baseUrl);
  } catch {
    logDeliveryFailure(event.eventId, "invalid_admin_backend_url");
    return false;
  }

  const isLocalHttp =
    endpoint.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (endpoint.protocol !== "https:" && !isLocalHttp) {
    logDeliveryFailure(event.eventId, "https_required");
    return false;
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const rawBody = JSON.stringify(event);
  const signaturePayload = `POST\n${LOGIN_EVENT_PATH}\n${timestamp}\n${rawBody}`;
  const signature = crypto
    .createHmac("sha256", secret)
    .update(signaturePayload, "utf8")
    .digest("hex");

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Event-Timestamp": timestamp,
        "X-Event-Signature": `v1=${signature}`,
      },
      body: rawBody,
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });

    if (!response.ok) {
      logDeliveryFailure(
        event.eventId,
        "admin_backend_rejected_event",
        response.status
      );
      return false;
    }

    return true;
  } catch {
    logDeliveryFailure(event.eventId, "network_or_timeout");
    return false;
  }
};

module.exports = {
  createLoginEvent,
  reportLoginEvent,
};
