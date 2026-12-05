const crypto = require("node:crypto");
const { isIP } = require("node:net");

const LOGIN_EVENT_PATH = "/security/login-events";
const DELIVERY_TIMEOUT_MS = 2000;
const MAX_USER_AGENT_LENGTH = 1024;
const REQUIRED_METADATA_FIELDS = [
  "eventId",
  "loginStatus",
  "loginMethod",
  "timestamp",
  "ipAddress",
  "userAgent",
  "device",
  "browser",
];

const getIpAddress = (request) => {
  const candidates = [request?.ip, request?.socket?.remoteAddress];
  return (
    candidates.find(
      (candidate) =>
        typeof candidate === "string" && isIP(candidate.trim()) !== 0
    )?.trim() || null
  );
};

const getUserAgent = (request) => {
  const value =
    (typeof request?.get === "function" && request.get("user-agent")) ||
    request?.headers?.["user-agent"];

  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > MAX_USER_AGENT_LENGTH ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return null;
  }

  return value.trim();
};

const describeUserAgent = (userAgent) => {
  if (!userAgent) {
    return { device: null, browser: null };
  }

  const browserMatchers = [
    [/Edg(?:e|A|iOS)?\/([\d.]+)/i, "Edge"],
    [/OPR\/([\d.]+)/i, "Opera"],
    [/SamsungBrowser\/([\d.]+)/i, "Samsung Internet"],
    [/Firefox\/([\d.]+)/i, "Firefox"],
    [/FxiOS\/([\d.]+)/i, "Firefox"],
    [/CriOS\/([\d.]+)/i, "Chrome"],
    [/Chrome\/([\d.]+)/i, "Chrome"],
    [/Version\/([\d.]+).*Safari/i, "Safari"],
  ];

  let browser = null;
  for (const [pattern, name] of browserMatchers) {
    const match = userAgent.match(pattern);
    if (match) {
      browser = `${name} ${match[1]}`;
      break;
    }
  }

  let device = null;
  if (/iPad|Tablet/i.test(userAgent)) {
    device = "tablet";
  } else if (/iPhone|iPod|Android.*Mobile|Mobile/i.test(userAgent)) {
    device = "mobile";
  } else if (/Windows NT|Macintosh|X11|Linux x86_64/i.test(userAgent)) {
    device = "desktop";
  }

  return { device, browser };
};

const optionalString = (value, maxLength) => {
  if (typeof value === "string") {
    const normalized = value.trim();
    return normalized && normalized.length <= maxLength ? normalized : null;
  }

  if (value && typeof value.toString === "function") {
    const normalized = String(value).trim();
    return normalized && normalized.length <= maxLength ? normalized : null;
  }

  return null;
};

const createLoginEventPayload = ({
  request,
  userId = null,
  userEmail = null,
  loginStatus,
  loginMethod,
}) => {
  if (!["success", "failure"].includes(loginStatus)) {
    throw new TypeError("Invalid login status");
  }
  if (!["password", "google"].includes(loginMethod)) {
    throw new TypeError("Invalid login method");
  }

  const userAgent = getUserAgent(request);
  const { device, browser } = describeUserAgent(userAgent);
  const normalizedEmail = optionalString(userEmail, 320);

  return {
    eventId: crypto.randomUUID(),
    userId: optionalString(userId, 128),
    userEmail: normalizedEmail ? normalizedEmail.toLowerCase() : null,
    loginStatus,
    loginMethod,
    timestamp: new Date().toISOString(),
    ipAddress: getIpAddress(request),
    userAgent,
    device,
    browser,
  };
};

const getMissingMetadata = (payload) =>
  REQUIRED_METADATA_FIELDS.filter((field) => {
    const value = payload[field];
    return typeof value !== "string" || value.trim().length === 0;
  }).concat(isIP(payload.ipAddress || "") === 0 ? ["ipAddress"] : []);

const logDeliveryFailure = (eventId, reason, details = {}) => {
  console.error("Admin login event delivery failed", {
    eventId,
    reason,
    ...details,
  });
};

const reportLoginEvent = async (details) => {
  let payload;
  try {
    payload = createLoginEventPayload(details);
  } catch {
    logDeliveryFailure(null, "invalid_event_data");
    return false;
  }

  const missingMetadata = getMissingMetadata(payload);
  if (missingMetadata.length > 0) {
    logDeliveryFailure(payload.eventId, "missing_or_invalid_metadata", {
      fields: [...new Set(missingMetadata)],
    });
    return false;
  }

  const apiUrl = process.env.ADMIN_SECURITY_API_URL;
  const sharedSecret = process.env.ADMIN_SECURITY_SHARED_SECRET;
  if (!apiUrl || !sharedSecret) {
    logDeliveryFailure(payload.eventId, "missing_configuration");
    return false;
  }

  let endpoint;
  try {
    endpoint = new URL(LOGIN_EVENT_PATH, apiUrl);
  } catch {
    logDeliveryFailure(payload.eventId, "invalid_admin_api_url");
    return false;
  }

  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) {
    logDeliveryFailure(payload.eventId, "https_required");
    return false;
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const rawBody = JSON.stringify(payload);
  const signingInput = `POST\n${LOGIN_EVENT_PATH}\n${timestamp}\n${rawBody}`;
  const signature = crypto
    .createHmac("sha256", sharedSecret)
    .update(signingInput, "utf8")
    .digest("hex");

  try {
    const response = await fetch(endpoint.toString(), {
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
      logDeliveryFailure(payload.eventId, "admin_api_rejected_event", {
        statusCode: response.status,
      });
      return false;
    }

    return true;
  } catch {
    logDeliveryFailure(payload.eventId, "network_or_timeout");
    return false;
  }
};

module.exports = {
  createLoginEventPayload,
  reportLoginEvent,
};
