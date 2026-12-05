const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const test = require("node:test");
const { OAuth2Client } = require("google-auth-library");
const LoginHistoryModel = require("../src/model/LoginHistoryModel");
const SignupModel = require("../src/model/SignupModel");
const { googleLogin } = require("../src/controller/GoogleAuthController");
const { loginuser } = require("../src/controller/LoginController");

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36";

const makeRequest = (body) => ({
  body,
  ip: "192.0.2.10",
  headers: { "user-agent": USER_AGENT },
});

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

const withAuthMocks = async (run, fetchImpl) => {
  const originalFindOne = SignupModel.findOne;
  const originalCreate = SignupModel.create;
  const originalHistoryCreate = LoginHistoryModel.create;
  const originalCompare = bcrypt.compare;
  const originalVerify = OAuth2Client.prototype.verifyIdToken;
  const originalFetch = global.fetch;
  const originalConsoleError = console.error;
  const previousEnv = {
    apiUrl: process.env.ADMIN_SECURITY_API_URL,
    sharedSecret: process.env.ADMIN_SECURITY_SHARED_SECRET,
    jwtSecret: process.env.JWT_SECRET,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
  };
  const requests = [];
  const logs = [];

  process.env.ADMIN_SECURITY_API_URL =
    "https://admin.example.invalid/security/login-events";
  process.env.ADMIN_SECURITY_SHARED_SECRET = "unit-test-shared-secret";
  process.env.JWT_SECRET = "unit-test-jwt-secret";
  process.env.GOOGLE_CLIENT_ID = "unit-test-google-client";
  SignupModel.findOne = async () => null;
  SignupModel.create = async (data) => ({ _id: "test-user-id", ...data });
  LoginHistoryModel.create = async () => ({});
  bcrypt.compare = async () => true;
  OAuth2Client.prototype.verifyIdToken = async () => ({
    getPayload: () => ({
      sub: "google-subject",
      email: "person@example.invalid",
      email_verified: true,
      name: "Test User",
    }),
  });
  global.fetch = async (url, options) => {
    requests.push({ url: String(url), options });
    return fetchImpl
      ? fetchImpl(url, options)
      : { ok: true, status: 202 };
  };
  console.error = (...args) => logs.push(args);

  try {
    await run({ requests, logs });
  } finally {
    SignupModel.findOne = originalFindOne;
    SignupModel.create = originalCreate;
    LoginHistoryModel.create = originalHistoryCreate;
    bcrypt.compare = originalCompare;
    OAuth2Client.prototype.verifyIdToken = originalVerify;
    global.fetch = originalFetch;
    console.error = originalConsoleError;
    const envValues = [
      ["ADMIN_SECURITY_API_URL", previousEnv.apiUrl],
      ["ADMIN_SECURITY_SHARED_SECRET", previousEnv.sharedSecret],
      ["JWT_SECRET", previousEnv.jwtSecret],
      ["GOOGLE_CLIENT_ID", previousEnv.googleClientId],
    ];
    for (const [name, value] of envValues) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  }
};

const eventAt = (requests, index, loginStatus, loginMethod) => {
  const request = requests[index];
  assert.ok(request);
  assert.equal(request.url, "https://admin.example.invalid/security/login-events");
  assert.equal(request.options.method, "POST");
  const event = JSON.parse(request.options.body);
  assert.equal(event.loginStatus, loginStatus);
  assert.equal(event.loginMethod, loginMethod);
  assert.equal(Object.keys(event).length, 10);
  assert.equal(event.ipAddress, "192.0.2.10");
  assert.equal(event.userAgent, USER_AGENT);
  assert.equal(event.device, "desktop");
  assert.equal(event.browser, "Chrome 123.0.0.0");
  assert.equal(Object.hasOwn(event, "password"), false);
  assert.equal(Object.hasOwn(event, "token"), false);
  assert.equal(Object.hasOwn(event, "credential"), false);
  return event;
};

const makeUser = (overrides = {}) => ({
  _id: "test-user-id",
  email: "person@example.invalid",
  name: "Test User",
  role: "user",
  googleId: "google-subject",
  profileImage: "",
  password: "stored-hash",
  save: async () => {},
  ...overrides,
});

test("password login attempts one event for each outcome", async (t) => {
  await t.test("missing credentials", async () => {
    await withAuthMocks(async ({ requests }) => {
      const response = makeResponse();
      await loginuser(makeRequest({ email: "", password: "" }), response);
      assert.equal(response.statusCode, 400);
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "failure", "password");
      assert.equal(event.userId, null);
      assert.equal(event.userEmail, null);
    });
  });

  await t.test("user not found", async () => {
    await withAuthMocks(async ({ requests }) => {
      SignupModel.findOne = async () => null;
      const response = makeResponse();
      await loginuser(
        makeRequest({ email: "Missing@Example.Invalid", password: "bad" }),
        response
      );
      assert.equal(response.statusCode, 400);
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "failure", "password");
      assert.equal(event.userId, null);
      assert.equal(event.userEmail, "missing@example.invalid");
    });
  });

  await t.test("incorrect password", async () => {
    await withAuthMocks(async ({ requests }) => {
      const user = makeUser();
      SignupModel.findOne = async () => user;
      bcrypt.compare = async () => false;
      const response = makeResponse();
      await loginuser(
        makeRequest({ email: user.email, password: "wrong-password" }),
        response
      );
      assert.equal(response.statusCode, 400);
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "failure", "password");
      assert.equal(event.userId, user._id);
      assert.equal(event.userEmail, user.email);
    });
  });

  await t.test("successful login", async () => {
    await withAuthMocks(async ({ requests }) => {
      const user = makeUser();
      SignupModel.findOne = async () => user;
      const response = makeResponse();
      await loginuser(
        makeRequest({ email: user.email, password: "correct-password" }),
        response
      );
      assert.equal(response.statusCode, 200);
      assert.equal(response.body.success, true);
      assert.equal(typeof response.body.token, "string");
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "success", "password");
      assert.equal(event.userId, user._id);
      assert.equal(event.userEmail, user.email);
    });
  });

  await t.test("unexpected authentication error", async () => {
    await withAuthMocks(async ({ requests }) => {
      SignupModel.findOne = async () => {
        throw new Error("database failure");
      };
      const response = makeResponse();
      await loginuser(
        makeRequest({ email: "person@example.invalid", password: "x" }),
        response
      );
      assert.equal(response.statusCode, 400);
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "failure", "password");
      assert.equal(event.userId, null);
      assert.equal(event.userEmail, "person@example.invalid");
    });
  });
});

test("Google login attempts one success event", async () => {
  await withAuthMocks(async ({ requests }) => {
    const user = makeUser();
    SignupModel.findOne = async () => user;
    const response = makeResponse();
    await googleLogin(
      makeRequest({ credential: "mock-google-credential" }),
      response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.success, true);
    assert.equal(requests.length, 1);
    const event = eventAt(requests, 0, "success", "google");
    assert.equal(event.userId, user._id);
    assert.equal(event.userEmail, user.email);
    assert.equal(
      requests[0].options.body.includes("mock-google-credential"),
      false
    );
  });
});

test("Google failure paths each attempt no more than one failure event", async (t) => {
  await t.test("missing credential", async () => {
    await withAuthMocks(async ({ requests }) => {
      const response = makeResponse();
      await googleLogin(makeRequest({}), response);
      assert.equal(response.statusCode, 400);
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "failure", "google");
      assert.equal(event.userId, null);
      assert.equal(event.userEmail, null);
    });
  });

  await t.test("missing Google configuration", async () => {
    await withAuthMocks(async ({ requests }) => {
      delete process.env.GOOGLE_CLIENT_ID;
      const response = makeResponse();
      await googleLogin(
        makeRequest({ credential: "mock-google-credential" }),
        response
      );
      assert.equal(response.statusCode, 500);
      assert.equal(requests.length, 1);
      eventAt(requests, 0, "failure", "google");
    });
  });

  await t.test("rejected credential", async () => {
    await withAuthMocks(async ({ requests }) => {
      OAuth2Client.prototype.verifyIdToken = async () => {
        throw new Error("verification failure");
      };
      const response = makeResponse();
      await googleLogin(
        makeRequest({ credential: "rejected-mock-credential" }),
        response
      );
      assert.equal(response.statusCode, 401);
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "failure", "google");
      assert.equal(event.userId, null);
      assert.equal(event.userEmail, null);
    });
  });

  await t.test("unverified identity", async () => {
    await withAuthMocks(async ({ requests }) => {
      OAuth2Client.prototype.verifyIdToken = async () => ({
        getPayload: () => ({
          sub: "unverified-subject",
          email: "unverified@example.invalid",
          email_verified: false,
        }),
      });
      const response = makeResponse();
      await googleLogin(
        makeRequest({ credential: "unverified-mock-credential" }),
        response
      );
      assert.equal(response.statusCode, 401);
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "failure", "google");
      assert.equal(event.userId, null);
      assert.equal(event.userEmail, null);
    });
  });

  await t.test("linked-account conflict", async () => {
    await withAuthMocks(async ({ requests }) => {
      const user = makeUser({ googleId: "different-subject" });
      SignupModel.findOne = async () => user;
      const response = makeResponse();
      await googleLogin(
        makeRequest({ credential: "conflict-mock-credential" }),
        response
      );
      assert.equal(response.statusCode, 409);
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "failure", "google");
      assert.equal(event.userId, user._id);
      assert.equal(event.userEmail, user.email);
    });
  });

  await t.test("unexpected error after verified identity", async () => {
    await withAuthMocks(async ({ requests }) => {
      SignupModel.findOne = async () => {
        throw new Error("database failure");
      };
      const response = makeResponse();
      await googleLogin(
        makeRequest({ credential: "verified-mock-credential" }),
        response
      );
      assert.equal(response.statusCode, 401);
      assert.equal(requests.length, 1);
      const event = eventAt(requests, 0, "failure", "google");
      assert.equal(event.userId, null);
      assert.equal(event.userEmail, "person@example.invalid");
    });
  });
});

test("Admin delivery failures do not block successful password or Google login", async () => {
  await withAuthMocks(
    async ({ requests, logs }) => {
      const user = makeUser();
      SignupModel.findOne = async () => user;
      const passwordResponse = makeResponse();
      await loginuser(
        makeRequest({ email: user.email, password: "correct-password" }),
        passwordResponse
      );
      assert.equal(passwordResponse.statusCode, 200);
      assert.equal(passwordResponse.body.success, true);
      assert.equal(requests.length, 1);

      const googleResponse = makeResponse();
      await googleLogin(
        makeRequest({ credential: "mock-google-credential" }),
        googleResponse
      );
      assert.equal(googleResponse.statusCode, 200);
      assert.equal(googleResponse.body.success, true);
      assert.equal(requests.length, 2);
      assert.ok(logs.length >= 2);
    },
    async () => {
      throw new Error("mock network failure");
    }
  );
});
