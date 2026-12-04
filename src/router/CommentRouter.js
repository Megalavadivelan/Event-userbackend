const express = require("express");
const authMiddleware = require("../middleware/authmiddleware");
const requireBearerToken = require("../middleware/requireBearerToken");
const {
  createComment,
  getPublicComments,
} = require("../controller/CommentController");

const router = express.Router();

router.post("/create", requireBearerToken, authMiddleware, createComment);
router.get("/public", getPublicComments);

module.exports = router;
