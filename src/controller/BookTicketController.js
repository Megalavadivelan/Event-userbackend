
const mongoose = require("mongoose");
const BookTicketModel = require("../model/BookTicketModel");
const {
  sendBookingConfirmationEmail,
} = require("../service/BookingConfirmationEmailService");
const {
  createBookingData,
  getBookingsData,
  getIndividualBookingData,
  getUserBookingsData,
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
const createBooking = async (req, res) => {
  try {
    const result = await createBookingData(
      req.body,
      req.userId
    );

    return res.status(result.success ? 201 : 400).json(result);
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to create booking.",
    });
  }
};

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
const getUserBookings = async (req, res) => {
  try {
    const result = await getUserBookingsData(req.userId);

    return res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Unable to fetch user bookings.",
    });
  }
};

module.exports = {
  createBooking,
  getBookings,
  getIndividualBooking,
  getUserBookings,
  resendBookingConfirmation,
  createResendConfirmationHandler,
};
