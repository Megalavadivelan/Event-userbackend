const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const {
  createLoginEventPayload,
  reportLoginEvent,
} = require("../src/service/AdminSecurityEventService");

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36";

const withSenderMocks = async (run, fetchImpl) => {
  const originalFetch = global.fetch;
  const originalConsoleError = console.error;
  const previousApiUrl = process.env.ADMIN_SECURITY_API_URL;
  const previousSharedSecret = process.env.ADMIN_SECURITY_SHARED_SECRET;
  const calls = [];
  const logs = [];

  process.env.ADMIN_SECURITY_API_URL =
    "https://admin.example.invalid/security/login-events";
  process.env.ADMIN_SECURITY_SHARED_SECRET = "unit-test-shared-secret";
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return fetchImpl
      ? fetchImpl(url, options)
      : { ok: true, status: 202 };
  };
  console.error = (...args) => logs.push(args);

  try {
    await run({ calls, logs });
  } finally {
    global.fetch = originalFetch;
    console.error = originalConsoleError;
    if (previousApiUrl === undefined) {
      delete process.env.ADMIN_SECURITY_API_URL;
    } else {
      process.env.ADMIN_SECURITY_API_URL = previousApiUrl;
    }
    if (previousSharedSecret === undefined) {
      delete process.env.ADMIN_SECURITY_SHARED_SECRET;
    } else {
      process.env.ADMIN_SECURITY_SHARED_SECRET = previousSharedSecret;
    }
  }
};

test("sends the exact payload and signs the exact raw body", async () => {
  await withSenderMocks(async ({ calls }) => {
    const delivered = await reportLoginEvent({
      request: {
        ip: "192.0.2.10",
        headers: { "user-agent": USER_AGENT },
      },
      userId: "test-user-id",
      userEmail: "Person@Example.Invalid",
      loginStatus: "success",
      loginMethod: "password",
    });

    assert.equal(delivered, true);
    assert.equal(calls.length, 1);
    const [{ url, options }] = calls;
    assert.equal(
      url,
      "https://admin.example.invalid/security/login-events"
    );
    assert.equal(options.method, "POST");
    assert.equal(options.headers["Content-Type"], "application/json");

    const timestampHeader = options.headers["X-Event-Timestamp"];
    const signatureHeader = options.headers["X-Event-Signature"];
    const expectedSignature = crypto
      .createHmac("sha256", "unit-test-shared-secret")
      .update(
        `POST\n/security/login-events\n${timestampHeader}\n${options.body}`,
        "utf8"
      )
      .digest("hex");
    assert.match(timestampHeader, /^\d+$/);
    assert.equal(signatureHeader, `v1=${expectedSignature}`);

    const payload = JSON.parse(options.body);
    assert.deepEqual(Object.keys(payload), [
      "eventId",
      "userId",
      "userEmail",
      "loginStatus",
      "loginMethod",
      "timestamp",
      "ipAddress",
      "userAgent",
      "device",
      "browser",
    ]);
    assert.match(payload.eventId, /^[0-9a-f-]{36}$/i);
    const nextPayload = createLoginEventPayload({
      request: {
        ip: "192.0.2.10",
        headers: { "user-agent": USER_AGENT },
      },
      userId: null,
      userEmail: null,
      loginStatus: "failure",
      loginMethod: "password",
    });
    assert.notEqual(payload.eventId, nextPayload.eventId);
    assert.equal(payload.userId, "test-user-id");
    assert.equal(payload.userEmail, "person@example.invalid");
    assert.equal(payload.loginStatus, "success");
    assert.equal(payload.loginMethod, "password");
    assert.ok(Number.isFinite(Date.parse(payload.timestamp)));
    assert.equal(payload.ipAddress, "192.0.2.10");
    assert.equal(payload.userAgent, USER_AGENT);
    assert.equal(payload.device, "desktop");
    assert.equal(payload.browser, "Chrome 123.0.0.0");
    assert.equal(Object.hasOwn(payload, "password"), false);
    assert.equal(Object.hasOwn(payload, "token"), false);
    assert.equal(Object.hasOwn(payload, "credential"), false);
  });
});

test("missing or invalid request metadata is null and is not sent", async () => {
  await withSenderMocks(async ({ calls, logs }) => {
    const payload = createLoginEventPayload({
      request: {
        ip: "not-an-ip",
        headers: { "x-forwarded-for": "192.0.2.99" },
      },
      userId: null,
      userEmail: null,
      loginStatus: "failure",
      loginMethod: "google",
    });

    assert.deepEqual(Object.keys(payload), [
      "eventId",
      "userId",
      "userEmail",
      "loginStatus",
      "loginMethod",
      "timestamp",
      "ipAddress",
      "userAgent",
      "device",
      "browser",
    ]);
    assert.equal(payload.ipAddress, null);
    assert.equal(payload.userAgent, null);
    assert.equal(payload.device, null);
    assert.equal(payload.browser, null);

    assert.equal(
      await reportLoginEvent({
        request: {
          ip: "not-an-ip",
          headers: { "x-forwarded-for": "192.0.2.99" },
        },
        userId: null,
        userEmail: null,
        loginStatus: "failure",
        loginMethod: "google",
      }),
      false
    );
    assert.equal(calls.length, 0);
    assert.equal(logs.length, 1);
    assert.deepEqual(logs[0][1].fields.sort(), [
      "browser",
      "device",
      "ipAddress",
      "userAgent",
    ]);
  });
});

test("delivery rejection and network failure return false without retrying", async () => {
  await withSenderMocks(
    async ({ calls, logs }) => {
      const event = {
        request: {
          ip: "192.0.2.10",
          headers: { "user-agent": USER_AGENT },
        },
        userId: null,
        userEmail: null,
        loginStatus: "failure",
        loginMethod: "google",
      };

      assert.equal(await reportLoginEvent(event), false);
      assert.equal(calls.length, 1);
      assert.equal(logs.length, 1);
    },
    async () => ({ ok: false, status: 503 })
  );

  await withSenderMocks(
    async ({ calls, logs }) => {
      const result = await reportLoginEvent({
        request: {
          ip: "192.0.2.10",
          headers: { "user-agent": USER_AGENT },
        },
        userId: null,
        userEmail: null,
        loginStatus: "failure",
        loginMethod: "google",
      });

      assert.equal(result, false);
      assert.equal(calls.length, 1);
      assert.equal(logs.length, 1);
      assert.equal(JSON.stringify(logs).includes("unit-test-shared-secret"), false);
    },
    async () => {
      throw new Error("network failure");
    }
  );
});
