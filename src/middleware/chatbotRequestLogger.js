function chatbotRequestLogger(req, res, next) {
  const endpoint = `${req.baseUrl || "/chatbot"}${req.path}`;
  let responseMessage = "Response generated";
  const sendJson = res.json.bind(res);

  res.json = (body) => {
    if (res.statusCode >= 400 || body?.success === false) {
      responseMessage =
        typeof body?.message === "string" ? body.message : "Request failed";
    }

    return sendJson(body);
  };

  res.on("finish", () => {
    const finalResponseMessage =
      res.statusCode >= 400 && responseMessage === "Response generated"
        ? `HTTP ${res.statusCode}`
        : req.method === "OPTIONS" && res.statusCode < 400
          ? "CORS preflight completed"
          : responseMessage;
    console.info("Chatbot HTTP request:", {
      method: req.method,
      endpoint,
      status: res.statusCode,
      responseMessage: finalResponseMessage,
    });
  });

  next();
}

module.exports = chatbotRequestLogger;
