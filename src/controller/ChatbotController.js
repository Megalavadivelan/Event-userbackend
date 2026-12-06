const {
  ChatbotServiceError,
  createChatbotService,
} = require("../service/ChatbotService");

const MAX_MESSAGE_LENGTH = 1000;
const MAX_HISTORY_ITEMS = 10;

function validateChatRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "A JSON request body is required.";
  }

  if (typeof body.message !== "string" || !body.message.trim()) {
    return "Message must be a non-empty string.";
  }

  if (body.message.length > MAX_MESSAGE_LENGTH) {
    return `Message must be no more than ${MAX_MESSAGE_LENGTH} characters.`;
  }

  if (body.history !== undefined && !Array.isArray(body.history)) {
    return "History must be an array.";
  }

  if ((body.history || []).length > MAX_HISTORY_ITEMS) {
    return `History must contain no more than ${MAX_HISTORY_ITEMS} messages.`;
  }

  for (const item of body.history || []) {
    if (
      !item ||
      typeof item !== "object" ||
      !["user", "assistant"].includes(item.role) ||
      typeof item.content !== "string" ||
      !item.content.trim() ||
      item.content.length > MAX_MESSAGE_LENGTH
    ) {
      return "Each history item must have a valid user or assistant role and message.";
    }

    if (
      item.eventIds !== undefined &&
      (item.role !== "assistant" ||
        !Array.isArray(item.eventIds) ||
        item.eventIds.length > 2 ||
        item.eventIds.some(
          (eventId) => typeof eventId !== "string" || eventId.length > 100
        ))
    ) {
      return "Assistant event context must contain no more than two valid event IDs.";
    }

    if (
      item.bookingIds !== undefined &&
      (item.role !== "assistant" ||
        !Array.isArray(item.bookingIds) ||
        item.bookingIds.length > 2 ||
        item.bookingIds.some(
          (bookingId) => typeof bookingId !== "string" || bookingId.length > 100
        ))
    ) {
      return "Assistant booking context must contain no more than two valid booking IDs.";
    }
  }

  if (
    body.timeZone !== undefined &&
    (typeof body.timeZone !== "string" || body.timeZone.length > 80)
  ) {
    return "Time zone must be a valid time-zone name.";
  }

  try {
    new Intl.DateTimeFormat("en-US", {
      timeZone: body.timeZone || "Asia/Kolkata",
    });
  } catch {
    return "Time zone must be a valid time-zone name.";
  }

  return "";
}

function createChatbotController(chatbotService = createChatbotService()) {
  return {
    async ask(req, res) {
      const validationError = validateChatRequest(req.body);

      if (validationError) {
        return res.status(400).json({
          success: false,
          message: validationError,
        });
      }

      try {
        const result = await chatbotService.ask({
          message: req.body.message.trim(),
          history: req.body.history || [],
          timeZone: req.body.timeZone || "Asia/Kolkata",
          userId: req.userId,
        });

        return res.status(200).json({
          success: true,
          answer: result.answer,
          events: result.events,
          options: result.options || [],
        });
      } catch (error) {
        if (error instanceof ChatbotServiceError) {
          console.error("Chatbot provider request failed:", {
            code: error.code,
            model: error.model,
            providerStatus: error.providerStatus,
            statusCode: error.statusCode,
          });

          return res.status(error.statusCode).json({
            success: false,
            message:
              error.statusCode === 503
                ? "The event assistant is temporarily unavailable."
                : "The event assistant could not process your request.",
          });
        }

        console.error("Chatbot request failed:", {
          name: error.name || "Error",
        });

        return res.status(500).json({
          success: false,
          message: "Could not load event information. Please try again.",
        });
      }
    },
  };
}

module.exports = {
  createChatbotController,
  validateChatRequest,
};
