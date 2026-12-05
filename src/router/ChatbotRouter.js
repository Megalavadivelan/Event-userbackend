const express = require("express");
const authMiddleware = require("../middleware/authmiddleware");
const { createChatbotController } = require("../controller/ChatbotController");

const router = express.Router();
const chatbotController = createChatbotController();

router.post("/ask", authMiddleware, chatbotController.ask);

module.exports = router;
