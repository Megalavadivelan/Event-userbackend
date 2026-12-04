const express = require("express");
const authMiddleware = require("../middleware/authmiddleware");
const { createComment } = require("../controller/CommentController");

const router = express.Router();

router.post("/create", authMiddleware, createComment);

module.exports = router;
