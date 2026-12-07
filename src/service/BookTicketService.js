
const mongoose = require("mongoose");
const crypto = require("node:crypto");

const BookTicketModel = require("../model/BookTicketModel");
const SignupModel = require("../model/SignupModel");
const EventModel = require("../model/EventModel");
const {
  getIndiaDateKey,
  isValidEventDate,
} = require("../utils/eventExpiration");
const { processMockRefund } = require("./MockRefundService");

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

const runMongoTransaction = async (callback) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await callback(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const useSession = (query, session) => {
  return session && query && typeof query.session === "function"
    ? query.session(session)
    : query;
};

const findBookingByIdempotencyKey = async (
  bookingModel,
  userId,
  idempotencyKey,
  session
) => {
  let query = bookingModel.findOne({ userId, idempotencyKey });
  query = useSession(query, session);
  if (typeof query.select === "function") {
    query = query.select("+idempotencyKey +idempotencyPayloadHash");
  }
  return query;
};

const createQuantityOnlyBookingPayloadHash = (eventId, ticketCount) =>
  crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        eventId: String(eventId),
        numberOfTickets: ticketCount,
      })
    )
    .digest("hex");

const idempotencyResult = (booking, payloadHash, eventId, ticketCount) => {
  const sameLegacyTicketSelection =
    String(booking.eventId) === String(eventId) &&
    Number(booking.numberOfTickets) === ticketCount &&
    booking.idempotencyPayloadHash ===
      createQuantityOnlyBookingPayloadHash(eventId, ticketCount);
  if (
    booking.idempotencyPayloadHash !== payloadHash &&
    !sameLegacyTicketSelection
  ) {
    return {
      success: false,
      code: "IDEMPOTENCY_KEY_REUSED",
      message: "This Idempotency-Key was already used for a different booking request.",
    };
  }

  const publicBooking =
    typeof booking.toObject === "function"
      ? booking.toObject()
      : { ...booking };
  delete publicBooking.idempotencyKey;
  delete publicBooking.idempotencyPayloadHash;
  return {
    success: true,
    message: "Ticket booked successfully.",
    booking: publicBooking,
    idempotentReplay: true,
  };
};

const getConfirmedBookingCounts = async (
  bookingModel,
  eventId,
  session
) => {
  let aggregate = bookingModel.aggregate([
    {
      $match: {
        eventId: new mongoose.Types.ObjectId(String(eventId)),
        status: "Confirmed",
      },
    },
    {
      $group: {
        _id: null,
        ticketCount: { $sum: "$numberOfTickets" },
      },
    },
  ]);
  if (session && typeof aggregate.session === "function") {
    aggregate = aggregate.session(session);
  }
  const [result] = await aggregate;
  return Number(result?.ticketCount || 0);
};

const getHighestExistingSeatNumber = async (
  bookingModel,
  eventId,
  session
) => {
  let aggregate = bookingModel.aggregate([
    {
      $match: {
        eventId: new mongoose.Types.ObjectId(String(eventId)),
      },
    },
    { $unwind: "$attendees" },
    {
      $project: {
        sequence: {
          $convert: {
            input: {
              $arrayElemAt: [
                {
                  $split: [
                    { $ifNull: ["$attendees.seatNumber", ""] },
                    "-",
                  ],
                },
                1,
              ],
            },
            to: "int",
            onError: 0,
            onNull: 0,
          },
        },
      },
    },
    { $group: { _id: null, maxSequence: { $max: "$sequence" } } },
  ]);
  if (session && typeof aggregate.session === "function") {
    aggregate = aggregate.session(session);
  }
  const [result] = await aggregate;
  return Number(result?.maxSequence || 0);
};

const loadEventForBooking = async (eventModel, eventId, session) => {
  let query = eventModel.findById(eventId);
  query = useSession(query, session);
  if (typeof query.select === "function") {
    query = query.select(
      "+allocatedSeatCount +ticketInventoryInitialized +seatNumberSequence"
    );
  }
  if (typeof query.lean === "function") {
    query = query.lean();
  }
  return query;
};

const initializeTicketInventory = async (
  event,
  eventId,
  bookingModel,
  eventModel,
  session
) => {
  if (event.ticketInventoryInitialized === true) {
    return event;
  }

  const confirmedTicketCount = await getConfirmedBookingCounts(
    bookingModel,
    eventId,
    session
  );
  const highestExistingSeatNumber = await getHighestExistingSeatNumber(
    bookingModel,
    eventId,
    session
  );
  const previousSeatSequence = Number(event.seatNumberSequence || 0);
  const previousAllocatedCount = Number(event.allocatedSeatCount || 0);
  const seatNumberSequence = Math.max(
    highestExistingSeatNumber,
    previousSeatSequence,
    previousAllocatedCount
  );
  const result = await eventModel.updateOne(
    { _id: eventId, ticketInventoryInitialized: { $ne: true } },
    {
      $set: {
        allocatedSeatCount: confirmedTicketCount,
        ticketInventoryInitialized: true,
        seatNumberSequence,
      },
    },
    { session }
  );

  if (
    result.matchedCount === 0 ||
    (result.matchedCount === undefined && result.n === 0)
  ) {
    event.ticketInventoryInitialized = true;
    return event;
  }

  event.allocatedSeatCount = confirmedTicketCount;
  event.ticketInventoryInitialized = true;
  event.seatNumberSequence = seatNumberSequence;
  return event;
};

const createBookingPayloadHash = (eventId, ticketCount, attendees) => {
  const normalizedPayload = {
    eventId: String(eventId),
    numberOfTickets: ticketCount,
    attendees: attendees.map((attendee) => ({
      name: attendee.name.trim(),
      email: attendee.email.trim().toLowerCase(),
      phone: attendee.phone.trim(),
    })),
  };
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(normalizedPayload))
    .digest("hex");
};

const sanitizeBooking = (booking) => {
  const publicBooking =
    typeof booking.toObject === "function"
      ? booking.toObject()
      : { ...booking };
  delete publicBooking.idempotencyKey;
  delete publicBooking.idempotencyPayloadHash;
  return publicBooking;
};

// =====================================================
// CREATE BOOKING
// =====================================================

const createBookingData = async (
  body,
  authenticatedUserId,
  {
    bookingModel = BookTicketModel,
    userModel = SignupModel,
    eventModel = EventModel,
    idempotencyKey,
    runTransaction = runMongoTransaction,
  } = {}
) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(authenticatedUserId)) {
      return { success: false, message: "Invalid authenticated user ID." };
    }

    if (typeof idempotencyKey !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      return {
        success: false,
        code: "IDEMPOTENCY_KEY_INVALID",
        message: "A valid Idempotency-Key header is required.",
      };
    }

    const { eventId, numberOfTickets, attendees } = body || {};
    if (!eventId || numberOfTickets === undefined || !attendees) {
      return { success: false, message: "Required booking details are missing." };
    }

    if (!mongoose.Types.ObjectId.isValid(eventId)) {
      return { success: false, message: "Invalid event ID." };
    }

    const ticketCount = Number(numberOfTickets);

    if (!Number.isInteger(ticketCount) || ticketCount < 1 || ticketCount > 5) {
      return { success: false, message: "You can book maximum 5 tickets." };
    }

    if (!Array.isArray(attendees) || attendees.length !== ticketCount) {
      return {
        success: false,
        message: "Attendee details must match the number of tickets.",
      };
    }

    for (let i = 0; i < attendees.length; i++) {
      const attendee = attendees[i];

      if (
        !attendee ||
        typeof attendee.name !== "string" ||
        !attendee.name.trim() ||
        typeof attendee.email !== "string" ||
        !attendee.email.trim() ||
        typeof attendee.phone !== "string" ||
        !attendee.phone.trim()
      ) {
        return {
          success: false,
          message: `Name, email and phone are required for attendee ${i + 1}.`,
        };
      }

      const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailPattern.test(attendee.email.trim())) {
        return {
          success: false,
          message: `Invalid email for attendee ${i + 1}.`,
        };
      }

      const phonePattern = /^[6-9]\d{9}$/;
      if (!phonePattern.test(attendee.phone.trim())) {
        return {
          success: false,
          message: `Invalid phone number for attendee ${i + 1}.`,
        };
      }
    }

    const normalizedAttendees = attendees.map((attendee) => ({
      name: attendee.name.trim(),
      email: attendee.email.trim().toLowerCase(),
      phone: attendee.phone.trim(),
    }));
    const payloadHash = createBookingPayloadHash(
      eventId,
      ticketCount,
      normalizedAttendees
    );
    const userId = new mongoose.Types.ObjectId(String(authenticatedUserId));
    const priorBooking = await findBookingByIdempotencyKey(
      bookingModel,
      userId,
      idempotencyKey
    );
    if (priorBooking) {
      return idempotencyResult(
        priorBooking,
        payloadHash,
        eventId,
        ticketCount
      );
    }

    const user = await userModel.findById(userId);
    if (!user) {
      return {
        success: false,
        code: "USER_NOT_FOUND",
        message: "Authenticated user not found.",
      };
    }

    const result = await runTransaction(async (session) => {
      const existingBooking = await findBookingByIdempotencyKey(
        bookingModel,
        userId,
        idempotencyKey,
        session
      );
      if (existingBooking) {
        return idempotencyResult(
          existingBooking,
          payloadHash,
          eventId,
          ticketCount
        );
      }

      const event = await loadEventForBooking(eventModel, eventId, session);
      if (!event) {
        return {
          success: false,
          code: "EVENT_NOT_FOUND",
          message: "Event not found.",
        };
      }

      const priceConfigured =
        typeof event.ticketPrice === "number" &&
        Number.isFinite(event.ticketPrice) &&
        event.ticketPrice >= 0;
      if (!priceConfigured) {
        return {
          success: false,
          code: "TICKET_PRICE_UNAVAILABLE",
          message: "Ticket price is not configured for this event.",
          ticketPrice: null,
          priceConfigured: false,
        };
      }
      if (!Number.isInteger(event.tickets) || event.tickets < 0) {
        return {
          success: false,
          code: "EVENT_CAPACITY_UNAVAILABLE",
          message: "Ticket capacity is not configured for this event.",
        };
      }

      await initializeTicketInventory(
        event,
        eventId,
        bookingModel,
        eventModel,
        session
      );

      const allocationFilter = {
        _id: eventId,
        ticketInventoryInitialized: true,
        $expr: {
          $lte: [
            {
              $add: [
                { $ifNull: ["$allocatedSeatCount", 0] },
                ticketCount,
              ],
            },
            "$tickets",
          ],
        },
      };
      let allocationQuery = eventModel.findOneAndUpdate(
        allocationFilter,
        {
          $inc: {
            allocatedSeatCount: ticketCount,
            seatNumberSequence: ticketCount,
          },
        },
        { new: true, session }
      );
      if (typeof allocationQuery.select === "function") {
        allocationQuery = allocationQuery.select(
          "+allocatedSeatCount +seatNumberSequence"
        );
      }
      const allocatedEvent = await allocationQuery;
      if (!allocatedEvent) {
        const availableTickets = Math.max(
          0,
          Number(event.tickets) - Number(event.allocatedSeatCount || 0)
        );
        return {
          success: false,
          code: "INSUFFICIENT_CAPACITY",
          message:
            availableTickets === 0
              ? "Seats are not available. All tickets have been booked."
              : "Seats are not available. Not enough tickets remain.",
          availableTickets,
        };
      }

      const lastSeatNumber = Number(allocatedEvent.seatNumberSequence);
      if (!Number.isInteger(lastSeatNumber) || lastSeatNumber < ticketCount) {
        throw new Error("Unable to allocate unique seat numbers.");
      }
      const firstSeatNumber = lastSeatNumber - ticketCount + 1;
      const allocatedAttendees = normalizedAttendees.map(
        (attendee, index) => ({
          ...attendee,
          seatNumber: `S-${String(firstSeatNumber + index).padStart(4, "0")}`,
        })
      );
      const price = event.ticketPrice;
      const bookingData = {
        userId,
        userName: user.name,
        userEmail: user.email,
        eventId,
        eventName: event.name,
        eventDate: event.date ? new Date(event.date) : undefined,
        eventTime: event.time || "",
        eventLocation: event.location || event.venue || "",
        eventCategory: event.category || "Event",
        ticketPrice: price,
        numberOfTickets: ticketCount,
        attendees: allocatedAttendees,
        totalAmount: price * ticketCount,
        status: "Confirmed",
        idempotencyKey,
        idempotencyPayloadHash: payloadHash,
      };
      const createdBookings = await bookingModel.create(
        [bookingData],
        { session }
      );
      const booking = Array.isArray(createdBookings)
        ? createdBookings[0]
        : createdBookings;

      return {
        success: true,
        message: "Ticket booked successfully.",
        booking: sanitizeBooking(booking),
      };
    });

    return result;
  } catch (error) {
    if (error?.code === 11000) {
      const existingBooking = await findBookingByIdempotencyKey(
        bookingModel,
        authenticatedUserId,
        idempotencyKey
      );
      if (existingBooking) {
        const ticketCount = Number(body?.numberOfTickets);
        const normalizedAttendees = body.attendees.map((attendee) => ({
          name: attendee.name.trim(),
          email: attendee.email.trim().toLowerCase(),
          phone: attendee.phone.trim(),
        }));
        return idempotencyResult(
          existingBooking,
          createBookingPayloadHash(
            body?.eventId,
            ticketCount,
            normalizedAttendees
          ),
          body?.eventId,
          ticketCount
        );
      }
    }
    if (
      [20, 303].includes(Number(error?.code)) ||
      /Transaction numbers are only allowed|transactions are not supported|replica set/i.test(
        String(error?.message || "")
      )
    ) {
      return {
        success: false,
        code: "TRANSACTION_UNAVAILABLE",
        message:
          "Safe booking transactions are unavailable; no booking was created.",
      };
    }
    console.error("CREATE BOOKING ERROR:", error);
    return {
      success: false,
      code: "BOOKING_FAILED",
      message: "Unable to create booking. Please try again.",
    };
  }
};

// =====================================================
// GET ALL BOOKINGS - ADMIN
// =====================================================

const getBookingsData = async () => {
  try {
    const bookings = await BookTicketModel.find({})
      .sort({ createdAt: -1 })
      .lean();

    return {
      success: true,
      message: "All bookings fetched successfully.",
      bookings,
    };
  } catch (error) {
    console.error("GET ALL BOOKINGS ERROR:", error);
    return { success: false, message: error.message };
  }
};

// =====================================================
// GET INDIVIDUAL BOOKING - OWNER OR ADMIN
// =====================================================

const getIndividualBookingData = async (id, userId, isAdmin) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return { success: false, message: "Invalid booking ID." };
    }

    const query = { _id: id };

    if (!isAdmin) {
      query.userId = userId;
    }

    const booking = await BookTicketModel.findOne(query).lean();

    if (!booking) {
      return { success: false, message: "Booking not found." };
    }

    return {
      success: true,
      message: "Booking fetched successfully.",
      booking,
    };
  } catch (error) {
    console.error("GET INDIVIDUAL BOOKING ERROR:", error);
    return { success: false, message: error.message };
  }
};

// =====================================================
// GET BOOKINGS OF LOGGED-IN USER
// =====================================================

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getUserBookingsData = async (
  userId,
  search,
  { bookingModel = BookTicketModel } = {}
) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return { success: false, message: "Invalid user ID." };
    }

    if (search !== undefined && typeof search !== "string") {
      return { success: false, message: "Search must be a string." };
    }

    const normalizedSearch = typeof search === "string" ? search.trim() : "";
    const query = { userId };
    if (normalizedSearch) {
      query.eventName = {
        $regex: escapeRegex(normalizedSearch),
        $options: "i",
      };
    }

    const bookings = await bookingModel.find(query)
      .sort({ createdAt: -1 })
      .lean();

    return {
      success: true,
      message: "User bookings fetched successfully.",
      bookings,
    };
  } catch (error) {
    console.error("GET USER BOOKINGS ERROR:", error);
    return { success: false, message: error.message };
  }
};

// =====================================================
// CANCEL BOOKING - OWNER OR ADMIN
// =====================================================

const cancelBookingData = async (
  id,
  userId,
  isAdmin,
  options = {}
) => {
  try {
    const {
      bookingModel = BookTicketModel,
      eventModel = EventModel,
      now = () => new Date(),
      refundProcessor = processMockRefund,
      runTransaction = runMongoTransaction,
    } = options;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return {
        success: false,
        code: "INVALID_BOOKING_ID",
        message: "Invalid booking ID.",
      };
    }

    const ownerQuery = { _id: id };

    if (!isAdmin) {
      ownerQuery.userId = userId;
    }

    let bookingQuery = bookingModel.findOne(ownerQuery);
    if (typeof bookingQuery.select === "function") {
      bookingQuery = bookingQuery.select("+cancellationProcessing");
    }
    const booking = await bookingQuery;

    if (!booking) {
      return {
        success: false,
        code: "BOOKING_NOT_FOUND",
        message: "Booking not found.",
      };
    }

    if (booking.status === "Cancelled") {
      return {
        success: false,
        code: "BOOKING_ALREADY_CANCELLED",
        message: "Booking is already cancelled.",
      };
    }

    if (!["Confirmed", "Cancelled"].includes(booking.status)) {
      return {
        success: false,
        code: "BOOKING_NOT_CANCELLABLE",
        message: "This booking is not in a cancellable state.",
      };
    }

    const event = await eventModel
      .findById(booking.eventId)
      .select("date time status")
      .lean();
    if (!event || !isValidEventDate(event.date)) {
      return {
        success: false,
        code: "EVENT_DATE_UNAVAILABLE",
        message: "The event date cannot be verified; the booking was not cancelled.",
      };
    }

    const eventStatus = String(event.status || "").trim().toLowerCase();
    if (
      eventStatus === "completed" ||
      eventStatus === "complete" ||
      eventStatus === "ended"
    ) {
      return {
        success: false,
        code: "EVENT_COMPLETED",
        message: "The event has already taken place; the booking was not cancelled.",
      };
    }

    if (eventStatus === "ongoing") {
      return {
        success: false,
        code: "EVENT_ALREADY_STARTED",
        message: "The event is already in progress; the booking was not cancelled.",
      };
    }

    const currentTime = now();
    const todayDateKey = getIndiaDateKey(currentTime);
    if (event.date < todayDateKey) {
      return {
        success: false,
        code: "EVENT_COMPLETED",
        message: "The event has already taken place; the booking was not cancelled.",
      };
    }

    const [eventYear, eventMonth, eventDay] = event.date.split("-").map(Number);
    const deadline = new Date(
      Date.UTC(eventYear, eventMonth - 1, eventDay - 5)
    );
    const deadlineKey = `${deadline.getUTCFullYear()}-${String(
      deadline.getUTCMonth() + 1
    ).padStart(2, "0")}-${String(deadline.getUTCDate()).padStart(2, "0")}`;
    const remainingCancellationDays = Math.max(
      0,
      Math.round(
        (Date.parse(`${deadlineKey}T00:00:00.000Z`) -
          Date.parse(`${todayDateKey}T00:00:00.000Z`)) /
          86400000
      )
    );

    if (todayDateKey > deadlineKey) {
      return {
        success: false,
        code: "CANCELLATION_DEADLINE_PASSED",
        message:
          "The cancellation deadline has passed; the booking was not cancelled.",
        cancellationDeadline: deadlineKey,
        remainingCancellationDays: 0,
      };
    }

    const cancellationClaim = await bookingModel.findOneAndUpdate(
      {
        ...ownerQuery,
        status: "Confirmed",
        cancellationProcessing: { $ne: true },
      },
      {
        $set: {
          cancellationProcessing: true,
          refundStatus: "Processing",
        },
      },
      { new: true }
    );
    if (!cancellationClaim) {
      let latestBookingQuery = bookingModel.findOne(ownerQuery);
      if (typeof latestBookingQuery.select === "function") {
        latestBookingQuery = latestBookingQuery.select(
          "+cancellationProcessing"
        );
      }
      const latestBooking = await latestBookingQuery;
      if (!latestBooking) {
        return {
          success: false,
          code: "BOOKING_NOT_FOUND",
          message: "Booking not found.",
        };
      }
      if (latestBooking.status === "Cancelled") {
        return {
          success: false,
          code: "BOOKING_ALREADY_CANCELLED",
          message: "Booking is already cancelled.",
        };
      }
      if (latestBooking.cancellationProcessing) {
        return {
          success: false,
          code: "CANCELLATION_IN_PROGRESS",
          message: "Cancellation is already being processed.",
        };
      }
      return {
        success: false,
        code: "CANCELLATION_CONFLICT",
        message: "Booking changed while cancellation was being processed.",
      };
    }

    let refund;
    try {
      refund = await refundProcessor(cancellationClaim);
      if (
        refund?.success !== true ||
        !["Mock Refunded", "Not Applicable"].includes(refund.status) ||
        !Number.isFinite(refund.amount) ||
        refund.amount < 0 ||
        (refund.status === "Mock Refunded" &&
          (refund.amount === 0 || !refund.referenceId)) ||
        (refund.status === "Not Applicable" && refund.amount !== 0)
      ) {
        throw new Error("Refund processor did not confirm the refund.");
      }
    } catch (error) {
      if (typeof bookingModel.updateOne === "function") {
        try {
          await bookingModel.updateOne(
            {
              ...ownerQuery,
              status: "Confirmed",
              cancellationProcessing: true,
            },
            {
              $set: {
                refundStatus: "Failed",
                cancellationProcessing: false,
              },
            }
          );
        } catch (updateError) {
          console.error("REFUND FAILURE STATUS UPDATE FAILED:", {
            name:
              updateError instanceof Error
                ? updateError.name
                : "UnknownError",
          });
        }
      }
      console.error("BOOKING REFUND FAILED:", {
        code: typeof error?.code === "string" ? error.code : "REFUND_FAILED",
      });
      return {
        success: false,
        code: "REFUND_FAILED",
        message:
          "The mock refund could not be completed; the booking remains confirmed.",
      };
    }

    const cancellationDate = currentTime;
    const cancellationResult = await runTransaction(async (session) => {
      let currentBookingQuery = bookingModel.findOne(ownerQuery);
      currentBookingQuery = useSession(currentBookingQuery, session);
      if (typeof currentBookingQuery.select === "function") {
        currentBookingQuery = currentBookingQuery.select(
          "+cancellationProcessing"
        );
      }
      const currentBooking = await currentBookingQuery;
      if (!currentBooking) {
        return {
          success: false,
          code: "BOOKING_NOT_FOUND",
          message: "Booking not found.",
        };
      }
      if (currentBooking.status === "Cancelled") {
        return {
          success: false,
          code: "BOOKING_ALREADY_CANCELLED",
          message: "Booking is already cancelled.",
        };
      }
      if (
        currentBooking.status !== "Confirmed" ||
        currentBooking.cancellationProcessing !== true
      ) {
        return {
          success: false,
          code: currentBooking.cancellationProcessing
            ? "CANCELLATION_IN_PROGRESS"
            : "BOOKING_NOT_CANCELLABLE",
          message: currentBooking.cancellationProcessing
            ? "Cancellation is already being processed."
            : "This booking is not in a cancellable state.",
        };
      }

      const eventForInventory = await loadEventForBooking(
        eventModel,
        currentBooking.eventId,
        session
      );
      if (!eventForInventory) {
        return {
          success: false,
          code: "EVENT_DATE_UNAVAILABLE",
          message: "The event could not be verified; the booking was not cancelled.",
        };
      }
      await initializeTicketInventory(
        eventForInventory,
        currentBooking.eventId,
        bookingModel,
        eventModel,
        session
      );

      const ticketCount = Number(currentBooking.numberOfTickets);
      if (!Number.isInteger(ticketCount) || ticketCount < 1) {
        return {
          success: false,
          code: "BOOKING_TICKET_COUNT_INVALID",
          message: "The booking ticket quantity is invalid.",
        };
      }

      const updatedBooking = await bookingModel.findOneAndUpdate(
        {
          ...ownerQuery,
          status: "Confirmed",
          cancellationProcessing: true,
        },
        {
          $set: {
            status: "Cancelled",
            cancellationDate,
            refundStatus: refund.status,
            refundAmount: refund.amount,
            refundReferenceId: refund.referenceId || "",
            cancellationEmailStatus: "Not Sent",
            cancellationEmailSentAt: null,
            cancellationProcessing: false,
          },
        },
        { new: true, runValidators: true, session }
      );

      if (!updatedBooking) {
        const latestBooking = await bookingModel.findOne(ownerQuery);
        return latestBooking?.status === "Cancelled"
          ? {
              success: false,
              code: "BOOKING_ALREADY_CANCELLED",
              message: "Booking is already cancelled.",
            }
          : {
              success: false,
              code: "CANCELLATION_CONFLICT",
              message: "Booking changed while cancellation was being processed.",
            };
      }

      const releasedEvent = await eventModel.findOneAndUpdate(
        {
          _id: currentBooking.eventId,
          ticketInventoryInitialized: true,
          allocatedSeatCount: { $gte: ticketCount },
        },
        { $inc: { allocatedSeatCount: -ticketCount } },
        { new: true, session }
      );
      if (!releasedEvent) {
        const error = new Error("Ticket inventory could not be released.");
        error.code = "INVENTORY_RELEASE_FAILED";
        throw error;
      }

      return {
        success: true,
        message: "Booking cancelled successfully.",
        booking: updatedBooking,
      };
    });

    if (!cancellationResult.success) {
      return cancellationResult;
    }

    return {
      ...cancellationResult,
      refund: {
        status: refund.status,
        amount: refund.amount,
        referenceId: refund.referenceId || "",
        mode: "mock",
      },
      cancellationDate,
      cancellationDeadline: deadlineKey,
      remainingCancellationDays,
    };
  } catch (error) {
    console.error("CANCEL BOOKING ERROR:", {
      name: error instanceof Error ? error.name : "UnknownError",
      ...(typeof error?.code === "string" ? { code: error.code } : {}),
    });
    return {
      success: false,
      code: "CANCELLATION_FAILED",
      message: "Unable to cancel booking. Please try again.",
    };
  }
};

// =====================================================
// EXPORT
// =====================================================

module.exports = {
  createBookingData,
  getBookingsData,
  getIndividualBookingData,
  getUserBookingsData,
  cancelBookingData,
};
