const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createGetUserBookingsHandler,
} = require("../src/controller/BookTicketController");
const { getUserBookingsData } = require("../src/service/BookTicketService");

const userId = "507f1f77bcf86cd799439011";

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

const makeBookingModel = (bookings) => {
  let filter;
  let sort;
  return {
    get filter() {
      return filter;
    },
    get sortOrder() {
      return sort;
    },
    find(query) {
      filter = query;
      return {
        sort(order) {
          sort = order;
          return this;
        },
        lean() {
          return Promise.resolve(bookings);
        },
      };
    },
  };
};

test("searches only the authenticated user's bookings with a trimmed escaped regex", async () => {
  const bookings = [{ eventName: "Escalator Fest" }];
  const bookingModel = makeBookingModel(bookings);
  const result = await getUserBookingsData(
    userId,
    "  Escalator.*  ",
    { bookingModel }
  );

  assert.equal(result.success, true);
  assert.equal(result.message, "User bookings fetched successfully.");
  assert.deepEqual(result.bookings, bookings);
  assert.deepEqual(bookingModel.filter, {
    userId,
    eventName: { $regex: "Escalator\\.\\*", $options: "i" },
  });
  assert.deepEqual(bookingModel.sortOrder, { createdAt: -1 });
});

test("returns all owned bookings when search is missing or whitespace", async () => {
  for (const search of [undefined, "   "]) {
    const bookingModel = makeBookingModel([]);
    const result = await getUserBookingsData(userId, search, { bookingModel });

    assert.equal(result.success, true);
    assert.deepEqual(result.bookings, []);
    assert.deepEqual(bookingModel.filter, { userId });
  }
});

test("rejects non-string search values instead of running a broad query", async () => {
  const bookingModel = makeBookingModel([]);
  const result = await getUserBookingsData(userId, ["Escalator"], {
    bookingModel,
  });

  assert.equal(result.success, false);
  assert.equal(result.message, "Search must be a string.");
  assert.equal(bookingModel.filter, undefined);
});

test("controller uses the verified user ID and supports search and legacy eventName query names", async () => {
  for (const query of [
    { search: "Escalator" },
    { eventName: "Escalator" },
  ]) {
    const response = makeResponse();
    let receivedUserId;
    let receivedSearch;
    const handler = createGetUserBookingsHandler(async (authenticatedUserId, search) => {
      receivedUserId = authenticatedUserId;
      receivedSearch = search;
      return {
        success: true,
        message: "User bookings fetched successfully.",
        bookings: [],
      };
    });

    await handler(
      {
        userId,
        params: { userId: "507f1f77bcf86cd799439099" },
        query,
      },
      response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(receivedUserId, userId);
    assert.equal(receivedSearch, "Escalator");
    assert.deepEqual(response.body.bookings, []);
  }
});
