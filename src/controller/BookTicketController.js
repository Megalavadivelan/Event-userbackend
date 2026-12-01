
const {
  createBookingData,
  getBookingsData,
  getIndividualBookingData,
  getUserBookingsData,
} = require("../service/BookTicketService");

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
};
