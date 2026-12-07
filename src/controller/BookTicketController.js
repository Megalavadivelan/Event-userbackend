
const mongoose = require("mongoose");
const BookTicketModel = require("../model/BookTicketModel");
const {
  sendBookingConfirmationEmail,
  sendBookingCancellationEmail,
} = require("../service/BookingConfirmationEmailService");
const {
  createBookingData,
  getBookingsData,
  getIndividualBookingData,
  getUserBookingsData,
  cancelBookingData,
} = require("../service/BookTicketService");

const createResendConfirmationHandler = (
  bookingModel = BookTicketModel,
  sendEmail = sendBookingConfirmationEmail
) => async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({
      success: false,
      message: "Authentication is required.",
      emailSent: false,
      emailError: null,
    });
  }

  const { bookingId } = req.params || {};
  if (!bookingId) {
    return res.status(400).json({
      success: false,
      message: "Booking ID is required.",
      emailSent: false,
      emailError: null,
    });
  }

  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid booking ID.",
      emailSent: false,
      emailError: null,
    });
  }

  let booking;
  try {
    booking = await bookingModel.findById(bookingId);
  } catch (error) {
    console.error("BOOKING LOOKUP ERROR:", {
      name: error instanceof Error ? error.name : "UnknownError",
      ...(typeof error?.code === "string" ? { code: error.code } : {}),
    });
    return res.status(500).json({
      success: false,
      message: "Unable to retrieve booking.",
      emailSent: false,
      emailError: null,
    });
  }

  if (!booking) {
    return res.status(404).json({
      success: false,
      message: "Booking not found.",
      emailSent: false,
      emailError: null,
    });
  }

  const isOwner = String(booking.userId) === String(req.userId);
  if (!isOwner && req.userRole !== "admin") {
    return res.status(403).json({
      success: false,
      message: "You are not authorized to resend this confirmation.",
      emailSent: false,
      emailError: null,
    });
  }

  try {
    await sendEmail(booking);
    return res.status(200).json({
      success: true,
      message: "Booking confirmation email sent.",
      emailSent: true,
      emailError: null,
    });
  } catch (error) {
    const errorCode = typeof error?.code === "string" ? error.code : "";
    console.error("BOOKING CONFIRMATION EMAIL ERROR:", {
      name: error instanceof Error ? error.name : "UnknownError",
      ...(errorCode ? { code: errorCode } : {}),
    });
    const emailError =
      errorCode === "MAIL_CONFIGURATION"
        ? "Email service is not configured."
        : errorCode === "MAIL_RECIPIENT_MISSING"
          ? "Booking owner email address is unavailable."
          : "Email provider failed to deliver the confirmation.";
    const statusCode =
      errorCode === "MAIL_CONFIGURATION"
        ? 503
        : errorCode === "MAIL_RECIPIENT_MISSING"
          ? 422
          : 502;

    return res.status(statusCode).json({
      success: false,
      message: "Booking exists, but the confirmation email could not be sent.",
      emailSent: false,
      emailError,
    });
  }
};

const resendBookingConfirmation = createResendConfirmationHandler();

// CREATE BOOKING
const createBookingHandler = (createData = createBookingData) =>
  async (req, res) => {
  try {
    const idempotencyKey =
      typeof req.get === "function"
        ? req.get("Idempotency-Key")
        : req.headers?.["idempotency-key"];
    const result = await createData(
      req.body,
      req.userId,
      { idempotencyKey }
    );

    const statusCode = result.success
      ? result.idempotentReplay
        ? 200
        : 201
      : [
            "TICKET_PRICE_UNAVAILABLE",
            "EVENT_CAPACITY_UNAVAILABLE",
          ].includes(result.code)
        ? 422
        : ["INSUFFICIENT_CAPACITY", "IDEMPOTENCY_KEY_REUSED"].includes(
              result.code
            )
          ? 409
          : ["EVENT_NOT_FOUND", "USER_NOT_FOUND"].includes(result.code)
            ? 404
            : result.code === "TRANSACTION_UNAVAILABLE"
              ? 503
              : 400;
    return res.status(statusCode).json(result);
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to create booking.",
    });
  }
};

const createBooking = createBookingHandler();

// GET ALL BOOKINGS - ADMIN
const getBookings = async (req, res) => {
  try {
    const result = await getBookingsData();

    return res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to fetch bookings.",
    });
  }
};

// GET INDIVIDUAL BOOKING
const getIndividualBooking = async (req, res) => {
  try {
    const { id } = req.params;

    const isAdmin = req.userRole === "admin";

    const result = await getIndividualBookingData(
      id,
      req.userId,
      isAdmin
    );

    return res.status(result.success ? 200 : 404).json(result);
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to fetch booking.",
    });
  }
};

// GET LOGGED-IN USER BOOKINGS
const createGetUserBookingsHandler = (fetchData = getUserBookingsData) =>
  async (req, res) => {
    try {
      const query = req.query || {};
      const search =
        query.search !== undefined ? query.search : query.eventName;
      const result = await fetchData(req.userId, search);

      return res.status(result.success ? 200 : 400).json(result);
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: "Unable to fetch user bookings.",
      });
    }
  };

const getUserBookings = createGetUserBookingsHandler();

const createCancelBookingHandler = (
  {
    cancelData = cancelBookingData,
    bookingModel = BookTicketModel,
    sendCancellationEmail = sendBookingCancellationEmail,
  } = {}
) => async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({
      success: false,
      message: "Authentication is required.",
    });
  }

  try {
    const result = await cancelData(
      req.params.id,
      req.userId,
      false
    );
    if (!result.success) {
      const statusCode =
        result.code === "INVALID_BOOKING_ID"
          ? 400
          : result.code === "BOOKING_NOT_FOUND"
            ? 404
            : result.code === "EVENT_DATE_UNAVAILABLE"
              ? 422
              : result.code === "REFUND_FAILED"
                ? 502
                : [
                      "BOOKING_ALREADY_CANCELLED",
                      "BOOKING_NOT_CANCELLABLE",
                      "CANCELLATION_CONFLICT",
                      "CANCELLATION_DEADLINE_PASSED",
                      "CANCELLATION_IN_PROGRESS",
                      "EVENT_ALREADY_STARTED",
                      "EVENT_COMPLETED",
                    ].includes(result.code)
                  ? 409
                  : 500;
      return res.status(statusCode).json(result);
    }

    let emailSent = false;
    let emailError = null;
    const emailStatusUpdate = {
      cancellationEmailStatus: "Failed",
    };

    try {
      await sendCancellationEmail(result.booking);
      emailSent = true;
      emailStatusUpdate.cancellationEmailStatus = "Sent";
      emailStatusUpdate.cancellationEmailSentAt = new Date();
    } catch (error) {
      const errorCode = typeof error?.code === "string" ? error.code : "";
      console.error("BOOKING CANCELLATION EMAIL ERROR:", {
        name: error instanceof Error ? error.name : "UnknownError",
        ...(errorCode ? { code: errorCode } : {}),
      });
      emailError =
        errorCode === "MAIL_CONFIGURATION"
          ? "Email service is not configured."
          : errorCode === "MAIL_RECIPIENT_MISSING"
            ? "Booking email address is unavailable."
            : "Email provider failed to deliver the cancellation notice.";
    }

    try {
      await bookingModel.updateOne(
        { _id: result.booking._id, userId: req.userId },
        { $set: emailStatusUpdate }
      );
    } catch (error) {
      console.error("BOOKING CANCELLATION EMAIL STATUS UPDATE FAILED:", {
        name: error instanceof Error ? error.name : "UnknownError",
      });
    }

    result.booking.cancellationEmailStatus =
      emailStatusUpdate.cancellationEmailStatus;
    result.booking.cancellationEmailSentAt =
      emailStatusUpdate.cancellationEmailSentAt || null;

    return res.status(200).json({
      ...result,
      emailSent,
      emailError,
    });
  } catch (error) {
    console.error("CANCEL BOOKING REQUEST FAILED:", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return res.status(500).json({
      success: false,
      message: "Unable to cancel booking. Please try again.",
    });
  }
};

const cancelBooking = createCancelBookingHandler();

module.exports = {
  createBooking,
  createBookingHandler,
  getBookings,
  getIndividualBooking,
  getUserBookings,
  createGetUserBookingsHandler,
  cancelBooking,
  createCancelBookingHandler,
  resendBookingConfirmation,
  createResendConfirmationHandler,
};
