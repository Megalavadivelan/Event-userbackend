const CommentModel = require("../model/CommentModel");
const SignupModel = require("../model/SignupModel");
const {
  AVATAR_TYPES,
  isValidProfileImage,
} = require("../utils/avatarValidation");

const createCommentHandler = (
  model = CommentModel,
  userModel = SignupModel
) => async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({
      success: false,
      message: "Authenticated user ID is required.",
    });
  }

  const body = req.body || {};
  const submittedName = typeof body.name === "string" ? body.name.trim() : "";
  const submittedEmail =
    typeof body.email === "string" ? body.email.trim() : "";
  const comment =
    typeof body.comment === "string" ? body.comment.trim() : "";
  const role = body.role;
  const submittedProfileImage =
    body.profileImage === undefined ? "" : body.profileImage;
  const submittedAvatarType =
    body.avatarType === undefined ? "" : body.avatarType;
  const errors = {};

  if (!submittedName) {
    errors.name = "Name is required.";
  }

  if (
    typeof body.email !== "string" ||
    !submittedEmail ||
    submittedEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submittedEmail)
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

  if (!isValidProfileImage(submittedProfileImage)) {
    errors.profileImage =
      "Profile image must be a valid HTTP(S) URL, supported data URL, or uploaded image path no larger than 2 MB.";
  }

  if (
    submittedAvatarType !== "" &&
    !AVATAR_TYPES.includes(submittedAvatarType)
  ) {
    errors.avatarType = 'Avatar type must be "person", "boy", or "girl".';
  }

  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      success: false,
      message: "Validation failed.",
      errors,
    });
  }

  try {
    const savedUser = await userModel
      .findById(req.userId)
      .select("profileImage avatarType");
    const savedProfileImage =
      typeof savedUser?.profileImage === "string"
        ? savedUser.profileImage.trim()
        : "";
    const profileImage =
      savedProfileImage && isValidProfileImage(savedProfileImage)
        ? savedProfileImage
        : submittedProfileImage.trim();
    const avatarType = AVATAR_TYPES.includes(savedUser?.avatarType)
      ? savedUser.avatarType
      : AVATAR_TYPES.includes(submittedAvatarType)
        ? submittedAvatarType
        : "person";

    await model.create({
      userId: req.userId,
      name: submittedName,
      email: submittedEmail.toLowerCase(),
      role,
      comment,
      profileImage,
      avatarType,
    });

    return res.status(201).json({
      success: true,
    });
  } catch (error) {
    console.error("COMMENT CREATE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create comment.",
    });
  }
};

const getPublicCommentsHandler = (model = CommentModel) => async (req, res) => {
  try {
    const records = await model
      .find({})
      .select("_id name role comment profileImage avatarType createdAt")
      .sort({ createdAt: -1 })
      .lean();
    const comments = records.map((record) => ({
      _id: String(record._id),
      name: record.name || "",
      role: record.role,
      comment: record.comment || "",
      profileImage: record.profileImage || "",
      avatarType: AVATAR_TYPES.includes(record.avatarType)
        ? record.avatarType
        : "person",
      createdAt: record.createdAt
        ? new Date(record.createdAt).toISOString()
        : "",
    }));

    return res.status(200).json({
      success: true,
      comments,
    });
  } catch (error) {
    console.error("PUBLIC COMMENTS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch comments.",
    });
  }
};

module.exports = {
  createComment: createCommentHandler(),
  createCommentHandler,
  getPublicComments: getPublicCommentsHandler(),
  getPublicCommentsHandler,
};
