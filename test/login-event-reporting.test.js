const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const LoginHistoryModel = require("../src/model/LoginHistoryModel");
const SignupModel = require("../src/model/SignupModel");
const { loginuser } = require("../src/controller/LoginController");
const { googleLogin } = require("../src/controller/GoogleAuthController");
const { OAuth2Client } = require("google-auth-library");
const bcrypt = require("bcryptjs");

const makeResponse = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const withLoginEventEnvironment = async (run) => {
  const originalFetch = global.fetch;
  const previousBackendUrl = process.env.ADMIN_BACKEND_URL;
  const previousHmacSecret = process.env.LOGIN_EVENT_HMAC_SECRET;
  const requests = [];

  process.env.ADMIN_BACKEND_URL = "https://admin.example.test";
  process.env.LOGIN_EVENT_HMAC_SECRET = "test-hmac-secret";
  global.fetch = async (url, options) => {
    requests.push({ url: url.toString(), options });
    return { ok: true, status: 202 };
  };

  try {
    await run(requests);
  } finally {
    global.fetch = originalFetch;
    if (previousBackendUrl === undefined) {
      delete process.env.ADMIN_BACKEND_URL;
    } else {
      process.env.ADMIN_BACKEND_URL = previousBackendUrl;
    }
    if (previousHmacSecret === undefined) {
      delete process.env.LOGIN_EVENT_HMAC_SECRET;
    } else {
      process.env.LOGIN_EVENT_HMAC_SECRET = previousHmacSecret;
    }
  }
};

const assertSignedRequest = (
  request,
  expectedMethod,
  expectedStatus,
  expectedEmail = "test@example.com"
) => {
  assert.equal(
    request.url,
    "https://admin.example.test/security/login-events"
  );
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers["Content-Type"], "application/json");

  const event = JSON.parse(request.options.body);
  const timestamp = request.options.headers["X-Event-Timestamp"];
  const signature = request.options.headers["X-Event-Signature"];
  const expectedSignature = crypto
    .createHmac("sha256", "test-hmac-secret")
    .update(
      `POST\n/security/login-events\n${timestamp}\n${request.options.body}`,
      "utf8"
    )
    .digest("hex");

  assert.match(timestamp, /^\d+$/);
  assert.equal(signature, `v1=${expectedSignature}`);
  assert.match(event.eventId, /^[0-9a-f-]{36}$/i);
  assert.equal(event.loginMethod, expectedMethod);
  assert.equal(event.status, expectedStatus);
  assert.equal(event.userEmail, expectedEmail);
  assert.equal(event.ipAddress, "203.0.113.7");
  assert.equal(event.browser, "Chrome 123.0.0.0");
  assert.equal(event.device, "Mobile");
  assert.ok(Number.isFinite(Date.parse(event.occurredAt)));
  assert.equal(Object.hasOwn(event, "password"), false);
  assert.equal(Object.hasOwn(event, "token"), false);
  return event;
};

test("password login reports successful and failed outcomes with signed events", async () => {
  const originalFindOne = SignupModel.findOne;
  const originalHistoryCreate = LoginHistoryModel.create;
  const originalCompare = bcrypt.compare;
  const previousJwtSecret = process.env.JWT_SECRET;
  const user = {
    _id: { toString: () => "password-user-id" },
    email: "test@example.com",
    name: "Test User",
    role: "user",
    password: "stored-hash",
  };
  process.env.JWT_SECRET = "login-event-test-jwt-secret";
  SignupModel.findOne = async () => user;
  LoginHistoryModel.create = async () => ({});
  bcrypt.compare = async () => true;

  try {
    await withLoginEventEnvironment(async (requests) => {
      const request = {
        body: { email: " TEST@example.com ", password: "never-send-this" },
        ip: "203.0.113.7",
        headers: {
          "user-agent":
            "Mozilla/5.0 (Linux; Android 14; Mobile) Chrome/123.0.0.0",
        },
      };
      const successResponse = makeResponse();
      await loginuser(request, successResponse);

      assert.equal(successResponse.statusCode, 200);
      assert.equal(requests.length, 1);
      const successEvent = assertSignedRequest(
        requests[0],
        "password",
        "success"
      );
      assert.equal(successEvent.userId, "password-user-id");

      SignupModel.findOne = async () => null;
      const failureResponse = makeResponse();
      await loginuser(
        { ...request, body: { email: "test@example.com", password: "bad" } },
        failureResponse
      );

      assert.equal(failureResponse.statusCode, 400);
      assert.equal(requests.length, 2);
      const failureEvent = assertSignedRequest(
        requests[1],
        "password",
        "failure"
      );
      assert.equal(failureEvent.userId, null);
      assert.notEqual(successEvent.eventId, failureEvent.eventId);
    });
  } finally {
    SignupModel.findOne = originalFindOne;
    LoginHistoryModel.create = originalHistoryCreate;
    bcrypt.compare = originalCompare;
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousJwtSecret;
    }
  }
});

test("Google login reports successful and failed outcomes without forwarding credentials", async () => {
  const originalFindOne = SignupModel.findOne;
  const originalHistoryCreate = LoginHistoryModel.create;
  const originalVerifyIdToken = OAuth2Client.prototype.verifyIdToken;
  const originalConsoleError = console.error;
  const previousJwtSecret = process.env.JWT_SECRET;
  const previousGoogleClientId = process.env.GOOGLE_CLIENT_ID;
  const user = {
    _id: { toString: () => "google-user-id" },
    email: "test@example.com",
    name: "Test User",
    role: "user",
    googleId: "google-subject",
    profileImage: "",
  };
  process.env.JWT_SECRET = "login-event-test-jwt-secret";
  process.env.GOOGLE_CLIENT_ID = "test-google-client";
  SignupModel.findOne = async () => user;
  LoginHistoryModel.create = async () => ({});
  console.error = () => {};
  OAuth2Client.prototype.verifyIdToken = async () => ({
    getPayload: () => ({
      sub: "google-subject",
      name: "Test User",
      email: "test@example.com",
      email_verified: true,
    }),
  });

  try {
    await withLoginEventEnvironment(async (requests) => {
      const request = {
        body: { credential: "sensitive-google-credential" },
        ip: "203.0.113.7",
        headers: {
          "user-agent":
            "Mozilla/5.0 (Linux; Android 14; Mobile) Chrome/123.0.0.0",
        },
      };
      const successResponse = makeResponse();
      await googleLogin(request, successResponse);

      assert.equal(successResponse.statusCode, 200);
      assert.equal(requests.length, 1);
      const successEvent = assertSignedRequest(
        requests[0],
        "google",
        "success"
      );
      assert.equal(successEvent.userId, "google-user-id");
      assert.equal(
        requests[0].options.body.includes("sensitive-google-credential"),
        false
      );

      OAuth2Client.prototype.verifyIdToken = async () => {
        throw new Error("credential verification failed");
      };
      const failureResponse = makeResponse();
      await googleLogin(request, failureResponse);

      assert.equal(failureResponse.statusCode, 401);
      assert.equal(requests.length, 2);
      const failureEvent = assertSignedRequest(
        requests[1],
        "google",
        "failure",
        ""
      );
      assert.equal(failureEvent.userId, null);
      assert.equal(failureEvent.userEmail, "");
      assert.equal(
        requests[1].options.body.includes("sensitive-google-credential"),
        false
      );
      assert.notEqual(successEvent.eventId, failureEvent.eventId);
    });
  } finally {
    SignupModel.findOne = originalFindOne;
    LoginHistoryModel.create = originalHistoryCreate;
    OAuth2Client.prototype.verifyIdToken = originalVerifyIdToken;
    console.error = originalConsoleError;
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousJwtSecret;
    }
    if (previousGoogleClientId === undefined) {
      delete process.env.GOOGLE_CLIENT_ID;
    } else {
      process.env.GOOGLE_CLIENT_ID = previousGoogleClientId;
    }
  }
});

test("Admin delivery errors do not fail password login", async () => {
  const originalFindOne = SignupModel.findOne;
  const originalHistoryCreate = LoginHistoryModel.create;
  const originalCompare = bcrypt.compare;
  const previousJwtSecret = process.env.JWT_SECRET;
  const previousBackendUrl = process.env.ADMIN_BACKEND_URL;
  const previousHmacSecret = process.env.LOGIN_EVENT_HMAC_SECRET;
  const originalFetch = global.fetch;
  const originalConsoleError = console.error;
  const user = {
    _id: { toString: () => "password-user-id" },
    email: "test@example.com",
    name: "Test User",
    role: "user",
    password: "stored-hash",
  };
  process.env.JWT_SECRET = "login-event-test-jwt-secret";
  process.env.ADMIN_BACKEND_URL = "https://admin.example.test";
  process.env.LOGIN_EVENT_HMAC_SECRET = "test-hmac-secret";
  SignupModel.findOne = async () => user;
  LoginHistoryModel.create = async () => ({});
  bcrypt.compare = async () => true;
  global.fetch = async () => {
    throw new Error("network failure including sensitive detail");
  };
  console.error = () => {};

  try {
    const response = makeResponse();
    await loginuser(
      {
        body: { email: "test@example.com", password: "must-not-be-logged" },
        ip: "203.0.113.7",
        headers: {},
      },
      response
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.success, true);
  } finally {
    SignupModel.findOne = originalFindOne;
    LoginHistoryModel.create = originalHistoryCreate;
    bcrypt.compare = originalCompare;
    global.fetch = originalFetch;
    console.error = originalConsoleError;
    if (previousJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousJwtSecret;
    }
    if (previousBackendUrl === undefined) {
      delete process.env.ADMIN_BACKEND_URL;
    } else {
      process.env.ADMIN_BACKEND_URL = previousBackendUrl;
    }
    if (previousHmacSecret === undefined) {
      delete process.env.LOGIN_EVENT_HMAC_SECRET;
    } else {
      process.env.LOGIN_EVENT_HMAC_SECRET = previousHmacSecret;
    }
  }
});
