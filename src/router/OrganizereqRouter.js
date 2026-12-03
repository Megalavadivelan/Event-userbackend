const express = require("express");

const router = express.Router();
const authMiddleware = require("../middleware/authmiddleware");

const {
  createOrganizerRequest,
  getOrganizerRequests,
  getIndividualOrganizerRequest,
  getMyOrganizerRequests,
  updateOrganizerRequest,
} = require("../controller/OrganizereqController");


// =====================================================
// POST
// =====================================================

router.post(
  "/create",
  authMiddleware,
  createOrganizerRequest
);

router.get(
  "/mine",
  authMiddleware,
  getMyOrganizerRequests
);

router.patch(
  "/:id",
  authMiddleware,
  updateOrganizerRequest
);


// =====================================================
// GET ALL
// =====================================================

router.get(
  "/getrequests",
  getOrganizerRequests
);


// =====================================================
// GET INDIVIDUAL
// =====================================================

router.get(
  "/getrequest/:id",
  getIndividualOrganizerRequest
);


module.exports = router;