const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createOrganizerRequestHandler,
} = require("../src/controller/OrganizereqController");
const { createOrganizerRequestData } = require("../src/service/OrganizereqService");
const {
  createConfirmationEmail,
  getTransporterOptions,
} = require("../src/service/OrganizerRequestEmailService");

const requestData = {
  organizerName: "Alex Organizer",
  email: "alex@example.com",
  phone: "1234567890",
  eventName: "Community Festival",
  description: "A local community festival",
  eventDate: "2030-08-15",
  location: "City Park",
  expectedParticipants: 100,
  category: "Community",
  ticketFee: 0,
  estimatedBudget: null,
};

const savedRequest = () => ({
  _id: { toString: () => "507f1f77bcf86cd799439011" },
  email: requestData.email,
  organizerName: requestData.organizerName,
  createdAt: new Date("2030-08-15T10:00:00.000Z"),
  status: "Pending",
});

const response = () => ({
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

const createMockService = (overrides = {}) => ({
  async createOrganizerRequestData() {
    return {
      success: true,
      message: "Organizer request submitted successfully",
      request: savedRequest(),
      notificationEmailStatus: "pending",
      ...overrides.createResult,
    };
  },
  async claimNotificationEmail() {
    return true;
  },
  async setNotificationEmailStatus() {},
});

test("sends confirmation after saving and reports successful delivery", async () => {
  const callOrder = [];
  const service = createMockService();
  service.createOrganizerRequestData = async () => {
    callOrder.push("saved");
    return {
      success: true,
      message: "Organizer request submitted successfully",
      request: savedRequest(),
      notificationEmailStatus: "pending",
    };
  };
  service.claimNotificationEmail = async () => true;
  service.setNotificationEmailStatus = async (_id, status) => {
    assert.equal(status, "sent");
    callOrder.push("status-sent");
  };

  const handler = createOrganizerRequestHandler({
    organizerService: service,
    async sendConfirmationEmail(email) {
      assert.equal(email.to, "alex.account@example.com");
      assert.equal(email.emailAddress, "alex.account@example.com");
      assert.equal(email.organizerName, requestData.organizerName);
      assert.equal(email.submittedAt.toISOString(), "2030-08-15T10:00:00.000Z");
      assert.equal(email.status, "Pending");
      assert.equal(email.requestId, "507f1f77bcf86cd799439011");
      callOrder.push("email-sent");
    },
  });
  const res = response();

  await handler({
    body: requestData,
    userId: "user-1",
    userEmail: "alex.account@example.com",
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.notificationEmailSent, true);
  assert.deepEqual(callOrder, ["saved", "email-sent", "status-sent"]);
});

test("keeps the saved request successful when confirmation delivery fails", async (t) => {
  t.mock.method(console, "error", () => {});
  const statuses = [];
  const service = createMockService();
  service.setNotificationEmailStatus = async (_id, status) => {
    statuses.push(status);
  };
  const handler = createOrganizerRequestHandler({
    organizerService: service,
    async sendConfirmationEmail() {
      const error = new Error("SMTP unavailable");
      error.code = "EAUTH";
      throw error;
    },
  });
  const res = response();

  await handler({ body: requestData, userId: "user-1" }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.success, true);
  assert.equal(res.body.notificationEmailSent, false);
  assert.match(res.body.notificationEmailError, /Gmail authentication failed/);
  assert.deepEqual(statuses, ["failed"]);
});

test("does not send confirmation when saving the request fails", async (t) => {
  t.mock.method(console, "error", () => {});
  let emailSent = false;
  const handler = createOrganizerRequestHandler({
    organizerService: {
      async createOrganizerRequestData() {
        throw new Error("database unavailable");
      },
    },
    async sendConfirmationEmail() {
      emailSent = true;
    },
  });
  const res = response();

  await handler({ body: requestData, userId: "user-1" }, res);

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.success, false);
  assert.equal(emailSent, false);
});

test("does not send confirmation for request validation failures", async () => {
  let emailSent = false;
  const handler = createOrganizerRequestHandler({
    organizerService: {
      async createOrganizerRequestData() {
        return {
          success: false,
          statusCode: 400,
          message: "email must be valid",
        };
      },
    },
    async sendConfirmationEmail() {
      emailSent = true;
    },
  });
  const res = response();

  await handler({ body: requestData, userId: "user-1" }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(emailSent, false);
});

test("uses the same saved request for a repeated idempotency key", async () => {
  let storedRequest = null;
  let createCount = 0;
  const model = {
    findOne() {
      return {
        select() {
          return Promise.resolve(storedRequest);
        },
      };
    },
    async create(data) {
      createCount += 1;
      storedRequest = {
        ...data,
        _id: "507f1f77bcf86cd799439011",
        notificationEmailStatus: "pending",
      };
      return storedRequest;
    },
  };
  const userId = "507f1f77bcf86cd799439099";
  const first = await createOrganizerRequestData(
    requestData,
    userId,
    "retry-key-123456",
    model
  );
  const retry = await createOrganizerRequestData(
    requestData,
    userId,
    "retry-key-123456",
    model
  );
  const changedPayload = await createOrganizerRequestData(
    { ...requestData, eventName: "Different event" },
    userId,
    "retry-key-123456",
    model
  );

  assert.equal(first.success, true);
  assert.equal(retry.replayed, true);
  assert.equal(retry.request._id, first.request._id);
  assert.equal(changedPayload.statusCode, 409);
  assert.equal(createCount, 1);
});

test("defaults to Gmail SMTP and removes spaces from Gmail app passwords", () => {
  const options = getTransporterOptions({
    MAIL_USER: "organizer@gmail.com",
    MAIL_PASSWORD: "abcd efgh ijkl mnop",
  });

  assert.equal(options.host, "smtp.gmail.com");
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.equal(options.auth.user, "organizer@gmail.com");
  assert.equal(options.auth.pass, "abcdefghijklmnop");
  assert.equal(options.from, "organizer@gmail.com");
});

test("builds a personalized rocket-themed email and escapes the greeting", () => {
  const email = createConfirmationEmail({
    organizerName: "Alex <script>alert('x')</script>",
    emailAddress: "alex&team@example.com",
    submittedAt: "2030-08-15T10:00:00.000Z",
    status: "Pending",
  });

  assert.equal(
    email.subject,
    "Your Organizer Request Has Been Received – Eventora 🚀"
  );
  assert.match(email.text, /^Hello Alex <script>alert\('x'\)<\/script>,/);
  assert.match(email.text, /Email Address: alex&team@example\.com/);
  assert.match(email.text, /Request Submission Date: August 15, 2030/);
  assert.match(email.text, /Request Status: Pending Review/);
  assert.match(email.html, /Your Journey<br>Starts Here!/);
  assert.match(email.html, /#080611/);
  assert.match(email.html, /&#128640;/);
  assert.match(email.html, /Alex &lt;script&gt;alert\(&#39;x&#39;\)&lt;\/script&gt;/);
  assert.match(email.html, /alex&amp;team@example\.com/);
  assert.match(email.html, /Request Submission Date[\s\S]*August 15, 2030/);
  assert.match(email.html, /Request Status[\s\S]*Pending Review/);
  assert.doesNotMatch(email.html, /<script>alert/);
});
