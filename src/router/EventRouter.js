
const express = require("express");

const router = express.Router();

const eventController = require("../controller/EventController");

const upload = require("../middleware/upload");
const authMiddleware = require("../middleware/authmiddleware");
const roleMiddleware = require("../middleware/RoleMiddleware");

// =====================================================
// CREATE EVENT - ORGANIZER & ADMIN
// =====================================================

router.post(
  "/create",
  authMiddleware,
  roleMiddleware("organizer", "admin"),
  upload.single("image"),
  eventController.createEvent
);

// =====================================================
// GET UPCOMING EVENTS - PUBLIC
// =====================================================

router.get(
  "/getevents",
  eventController.getEvents
);

// =====================================================
// GET SINGLE EVENT - PUBLIC
// =====================================================

router.get(
  "/get/:id",
  eventController.getSingleEvent
);

router.get(
  "/availability/:id",
  authMiddleware,
  roleMiddleware("organizer", "admin"),
  eventController.getEventAvailability
);

// =====================================================
// UPDATE EVENT - ORGANIZER & ADMIN
// =====================================================

router.put(
  "/update/:id",
  authMiddleware,
  roleMiddleware("organizer", "admin"),
  upload.single("image"),
  eventController.updateEvent
);

// =====================================================
// DELETE EVENT - ADMIN ONLY
// =====================================================

router.delete(
  "/delete/:id",
  authMiddleware,
  roleMiddleware("admin"),
  eventController.deleteEvent
);

module.exports = router;
