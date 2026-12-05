
const express = require("express");

const router = express.Router();

const authMiddleware = require("../middleware/authmiddleware");
const roleMiddleware = require("../middleware/RoleMiddleware");

const {
  createBooking,
  getBookings,
  getIndividualBooking,
  getUserBookings,
  cancelBooking,
  resendBookingConfirmation,
} = require("../controller/BookTicketController");

// CREATE BOOKING - LOGIN REQUIRED
router.post(
  "/create",
  authMiddleware,
  createBooking
);

// GET ALL BOOKINGS - ADMIN ONLY
router.get(
  "/getbookings",
  authMiddleware,
  roleMiddleware("admin"),
  getBookings
);

// GET INDIVIDUAL BOOKING - OWNER OR ADMIN
router.get(
  "/getbooking/:id",
  authMiddleware,
  getIndividualBooking
);

// GET LOGGED-IN USER BOOKINGS
router.get(
  "/user/:userId",
  authMiddleware,
  getUserBookings
);

router.patch(
  "/cancel/:id",
  authMiddleware,
  cancelBooking
);

router.post(
  "/resend-confirmation",
  authMiddleware,
  resendBookingConfirmation
);

router.post(
  "/resend-confirmation/:bookingId",
  authMiddleware,
  resendBookingConfirmation
);

module.exports = router;
