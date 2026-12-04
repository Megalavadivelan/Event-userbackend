const CommentModel = require("../model/CommentModel");

const createCommentHandler = (model = CommentModel) => async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({
      success: false,
      message: "Authenticated user ID is required.",
    });
  }

  const body = req.body || {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const comment =
    typeof body.comment === "string" ? body.comment.trim() : "";
  const role = body.role;
  const errors = {};

  if (!name) {
    errors.name = "Name is required.";
  }

  if (
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    errors.email = "A valid email is required.";
  }

  if (role !== "user" && role !== "organizer") {
    errors.role = 'Role must be exactly "user" or "organizer".';
  }

  if (!comment) {
    errors.comment = "Comment is required.";
  } else {
    const wordCount = comment.split(/\s+/).length;
    if (wordCount > 100) {
      errors.comment = "Comment must contain no more than 100 words.";
    }
  }

  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed.",
      errors,
    });
  }

  try {
    const savedComment = await model.create({
      userId: req.userId,
      name,
      email: email.toLowerCase(),
      role,
      comment,
    });

    return res.status(201).json({
      success: true,
      comment: savedComment,
    });
  } catch (error) {
    console.error("COMMENT CREATE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create comment.",
    });
  }
};

module.exports = {
  createComment: createCommentHandler(),
  createCommentHandler,
};
