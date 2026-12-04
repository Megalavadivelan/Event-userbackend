const assert = require("node:assert/strict");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const authMiddleware = require("../src/middleware/authmiddleware");
const {
  createResendConfirmationHandler,
} = require("../src/controller/BookTicketController");
const bookingRouter = require("../src/router/BookTicketRouter");
const {
  createBookingConfirmationEmail,
} = require("../src/service/BookingConfirmationEmailService");

process.env.JWT_SECRET = "booking-confirmation-test-secret";

const userId = "507f1f77bcf86cd799439011";
const bookingId = "507f1f77bcf86cd799439012";
const booking = {
  _id: bookingId,
  userId,
  userEmail: "owner@example.com",
  userName: "Booking Owner",
  eventName: "Eventora Live",
  eventDate: "2030-08-15T00:00:00.000Z",
  eventTime: "7:30 PM",
  eventLocation: "Moon Hall",
  numberOfTickets: 2,
  totalAmount: 1200,
  attendees: [{ name: "Alex One" }, { name: "Alex Two" }],
};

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

const tokenFor = (id = userId, role = "user") =>
  jwt.sign({ id, role }, process.env.JWT_SECRET);

const dispatch = async (handler, { token, id = bookingId, params } = {}) => {
  const req = {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    params: params === undefined ? { bookingId: id } : params,
  };
  const res = response();
  let handlerPromise;
  authMiddleware(req, res, () => {
    handlerPromise = handler(req, res);
  });
  if (handlerPromise) {
    await handlerPromise;
  }
  return { req, res };
};

test("registers authenticated POST routes for booking confirmation resends", () => {
  const resendRoutes = bookingRouter.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route)
    .filter((route) => route.path.startsWith("/resend-confirmation"));

  assert.deepEqual(
    resendRoutes.map((route) => route.path).sort(),
    ["/resend-confirmation", "/resend-confirmation/:bookingId"]
  );
  for (const route of resendRoutes) {
    assert.equal(route.methods.post, true);
    assert.equal(route.stack[0].handle, authMiddleware);
  }
});

test("sends confirmation for the authenticated booking owner", async () => {
  let lookedUpId;
  let emailedBooking;
  const handler = createResendConfirmationHandler(
    {
      async findById(id) {
        lookedUpId = id;
        return booking;
      },
    },
    async (savedBooking) => {
      emailedBooking = savedBooking;
    }
  );
  const { res } = await dispatch(handler, { token: tokenFor() });

  assert.equal(lookedUpId, bookingId);
  assert.equal(emailedBooking, booking);
  assert.equal(emailedBooking.userEmail, "owner@example.com");
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    success: true,
    message: "Booking confirmation email sent.",
    emailSent: true,
    emailError: null,
  });
});

test("allows an authenticated admin to resend an owner's confirmation", async () => {
  let emailWasSent = false;
  const handler = createResendConfirmationHandler(
    {
      async findById() {
        return booking;
      },
    },
    async (savedBooking) => {
      emailWasSent = savedBooking.userEmail === booking.userEmail;
    }
  );
  const { res } = await dispatch(handler, {
    token: tokenFor("507f1f77bcf86cd799439099", "admin"),
  });

  assert.equal(res.statusCode, 200);
  assert.equal(emailWasSent, true);
});

test("rejects an invalid booking ID without querying the database", async () => {
  const handler = createResendConfirmationHandler({
    findById() {
      assert.fail("Invalid IDs must not query the database");
    },
  });
  const { res } = await dispatch(handler, {
    token: tokenFor(),
    id: "not-a-booking-id",
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.emailSent, false);
  assert.equal(res.body.message, "Invalid booking ID.");
});

test("reports a missing booking ID as a validation error", async () => {
  const handler = createResendConfirmationHandler({
    findById() {
      assert.fail("Missing IDs must not query the database");
    },
  });
  const { res } = await dispatch(handler, {
    token: tokenFor(),
    params: {},
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.emailSent, false);
  assert.equal(res.body.message, "Booking ID is required.");
});

test("rejects a missing authentication token", async () => {
  const handler = createResendConfirmationHandler({
    findById() {
      assert.fail("Unauthenticated requests must not query the database");
    },
  });
  const { res } = await dispatch(handler);

  assert.equal(res.statusCode, 401);
  assert.equal(res.body.message, "Authorization token required");
});

test("returns 404 when the booking does not exist", async () => {
  const handler = createResendConfirmationHandler({
    async findById() {
      return null;
    },
  });
  const { res } = await dispatch(handler, { token: tokenFor() });

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.emailSent, false);
  assert.equal(res.body.emailError, null);
});

test("reports provider failure separately from route and booking errors", async () => {
  const handler = createResendConfirmationHandler(
    {
      async findById() {
        return booking;
      },
    },
    async () => {
      const error = new Error("provider unavailable");
      error.code = "ECONNECTION";
      throw error;
    }
  );
  const { res } = await dispatch(handler, { token: tokenFor() });

  assert.equal(res.statusCode, 502);
  assert.deepEqual(res.body, {
    success: false,
    message: "Booking exists, but the confirmation email could not be sent.",
    emailSent: false,
    emailError: "Email provider failed to deliver the confirmation.",
  });
});

test("does not resend a booking owned by a different user", async () => {
  let emailWasSent = false;
  const handler = createResendConfirmationHandler(
    {
      async findById() {
        return booking;
      },
    },
    async () => {
      emailWasSent = true;
    }
  );
  const { res } = await dispatch(handler, {
    token: tokenFor("507f1f77bcf86cd799439099"),
  });

  assert.equal(res.statusCode, 403);
  assert.equal(emailWasSent, false);
});

test("confirmation email includes stored booking details and escapes HTML", () => {
  const email = createBookingConfirmationEmail({
    ...booking,
    eventName: "Live <Event>",
    attendees: [{ name: "Alex & Sam" }],
  });

  assert.equal(email.subject, "Your Eventora booking is confirmed");
  assert.match(email.text, /Event: Live <Event>/);
  assert.match(email.text, /Booking ID: 507f1f77bcf86cd799439012/);
  assert.match(email.html, /Live &lt;Event&gt;/);
  assert.match(email.html, /Alex &amp; Sam/);
  assert.doesNotMatch(email.html, /Live <Event>/);
});
