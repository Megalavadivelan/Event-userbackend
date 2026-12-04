const mongoose = require("mongoose");
const crypto = require("crypto");
const OrganizereqModel = require("../model/OrganizereqModel");

const ORGANIZER_FIELDS = [
  "organizerName",
  "email",
  "phone",
  "eventName",
  "description",
  "eventDate",
  "location",
  "expectedParticipants",
  "category",
  "ticketFee",
  "estimatedBudget",
];

const isValidObjectId = (id) =>
  typeof id === "string" &&
  /^[a-f\d]{24}$/i.test(id) &&
  mongoose.Types.ObjectId.isValid(id);

const getAllowedFields = (body, rejectUnexpectedFields = true) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return null;
  }

  const unexpectedFields = Object.keys(body).filter(
    (field) => !ORGANIZER_FIELDS.includes(field)
  );
  if (rejectUnexpectedFields && unexpectedFields.length > 0) {
    return null;
  }

  return Object.fromEntries(
    Object.entries(body).filter(([field]) =>
      ORGANIZER_FIELDS.includes(field)
    )
  );
};

const normalizeAndValidateFields = (fields, { partial = false } = {}) => {
  const normalized = { ...fields };
  const requiredFields = ORGANIZER_FIELDS.filter(
    (field) => field !== "estimatedBudget"
  );

  if (!partial) {
    const missingField = requiredFields.find(
      (field) =>
        normalized[field] === undefined ||
        normalized[field] === null ||
        normalized[field] === ""
    );
    if (missingField) {
      return { error: `${missingField} is required` };
    }
  }

  for (const field of [
    "organizerName",
    "email",
    "phone",
    "eventName",
    "description",
    "location",
    "category",
  ]) {
    if (!(field in normalized)) {
      continue;
    }
    if (typeof normalized[field] !== "string" || !normalized[field].trim()) {
      return { error: `${field} must be a non-empty string` };
    }
    normalized[field] = normalized[field].trim();
  }

  if (
    normalized.email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email)
  ) {
    return { error: "email must be valid" };
  }

  if ("eventDate" in normalized) {
    const eventDate = new Date(normalized.eventDate);
    if (
      normalized.eventDate === null ||
      normalized.eventDate === "" ||
      Number.isNaN(eventDate.getTime())
    ) {
      return { error: "eventDate must be a valid date" };
    }
    normalized.eventDate = eventDate;
  }

  for (const field of [
    "expectedParticipants",
    "ticketFee",
    "estimatedBudget",
  ]) {
    if (!(field in normalized)) {
      continue;
    }

    if (
      field === "estimatedBudget" &&
      (normalized[field] === null || normalized[field] === "")
    ) {
      normalized[field] = null;
      continue;
    }

    if (normalized[field] === null || normalized[field] === "") {
      return { error: `${field} must be a valid number` };
    }

    const value = Number(normalized[field]);
    if (!Number.isFinite(value)) {
      return { error: `${field} must be a valid number` };
    }
    if (
      field === "expectedParticipants" &&
      (!Number.isInteger(value) || value <= 0)
    ) {
      return { error: "expectedParticipants must be a positive integer" };
    }
    if (field !== "expectedParticipants" && value < 0) {
      return { error: `${field} must not be negative` };
    }
    normalized[field] = value;
  }

  return { fields: normalized };
};

const getOwnerIdError = (authenticatedUserId) => {
  if (!isValidObjectId(authenticatedUserId)) {
    return {
      success: false,
      statusCode: 401,
      message: "Invalid authenticated user",
    };
  }
  return null;
};

const isBeforeToday = (date) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(date);
  eventDate.setHours(0, 0, 0, 0);
  return eventDate < today;
};

const getIdempotencyPayloadHash = (fields) => {
  const canonicalFields = Object.fromEntries(
    ORGANIZER_FIELDS.filter((field) => fields[field] !== undefined).map(
      (field) => [
        field,
        fields[field] instanceof Date
          ? fields[field].toISOString()
          : fields[field],
      ]
    )
  );

  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalFields))
    .digest("hex");
};

const findIdempotentRequest = async (
  organizerUserId,
  idempotencyKey,
  model = OrganizereqModel
) =>
  model
    .findOne({ organizerUserId, idempotencyKey })
    .select("+idempotencyPayloadHash +notificationEmailStatus");

const idempotencyReplayResult = (request, payloadHash) => {
  if (request.idempotencyPayloadHash !== payloadHash) {
    return {
      success: false,
      statusCode: 409,
      message: "Idempotency key was already used for a different request",
    };
  }

  return {
    success: true,
    statusCode: 200,
    replayed: true,
    notificationEmailStatus: request.notificationEmailStatus || "pending",
    message: "Organizer request submitted successfully",
    request,
  };
};

// *=====================================================*
// *POST ORGANIZER REQUEST*
// *=====================================================*

const createOrganizerRequestData = async (
  body,
  authenticatedUserId,
  idempotencyKey,
  model = OrganizereqModel
) => {
  const ownerError = getOwnerIdError(authenticatedUserId);
  if (ownerError) {
    return ownerError;
  }

  const fields = getAllowedFields(body, false);
  if (!fields) {
    return {
      success: false,
      statusCode: 400,
      message: "Request body contains invalid fields",
    };
  }

  const validation = normalizeAndValidateFields(fields);
  if (validation.error) {
    return {
      success: false,
      statusCode: 400,
      message: validation.error,
    };
  }

  const normalizedIdempotencyKey =
    typeof idempotencyKey === "string" ? idempotencyKey.trim() : "";
  if (
    normalizedIdempotencyKey &&
    !/^[A-Za-z0-9._:-]{8,128}$/.test(normalizedIdempotencyKey)
  ) {
    return {
      success: false,
      statusCode: 400,
      message: "Idempotency-Key must contain 8–128 valid characters",
    };
  }

  const payloadHash = getIdempotencyPayloadHash(validation.fields);
  if (normalizedIdempotencyKey) {
    const existingRequest = await findIdempotentRequest(
      authenticatedUserId,
      normalizedIdempotencyKey,
      model
    );
    if (existingRequest) {
      return idempotencyReplayResult(existingRequest, payloadHash);
    }
  }

  let request;
  try {
    request = await model.create({
      ...validation.fields,
      organizerUserId: authenticatedUserId,
      ...(normalizedIdempotencyKey
        ? {
            idempotencyKey: normalizedIdempotencyKey,
            idempotencyPayloadHash: payloadHash,
          }
        : {}),
    });
  } catch (error) {
    if (error.code === 11000 && normalizedIdempotencyKey) {
      const existingRequest = await findIdempotentRequest(
        authenticatedUserId,
        normalizedIdempotencyKey,
        model
      );
      if (existingRequest) {
        return idempotencyReplayResult(existingRequest, payloadHash);
      }
    }
    throw error;
  }

  return {
    success: true,
    message: "Organizer request submitted successfully",
    request,
    replayed: false,
    notificationEmailStatus: request.notificationEmailStatus || "pending",
  };
};

const claimNotificationEmail = async (
  requestId,
  model = OrganizereqModel
) => {
  const request = await model.findOneAndUpdate(
    {
      _id: requestId,
      notificationEmailStatus: { $in: ["pending", "failed"] },
    },
    {
      $set: {
        notificationEmailStatus: "sending",
        notificationEmailAttemptedAt: new Date(),
      },
    },
    { new: true, projection: { _id: 1 } }
  );

  return Boolean(request);
};

const setNotificationEmailStatus = async (
  requestId,
  status,
  model = OrganizereqModel
) => {
  if (!["sent", "failed"].includes(status)) {
    throw new Error("Invalid notification email status");
  }

  const update = {
    $set: { notificationEmailStatus: status },
  };

  if (status === "sent") {
    update.$set.notificationEmailSentAt = new Date();
  } else {
    update.$unset = { notificationEmailSentAt: 1 };
  }

  return model.updateOne({ _id: requestId }, update);
};

const getMyOrganizerRequestsData = async (authenticatedUserId) => {
  const ownerError = getOwnerIdError(authenticatedUserId);
  if (ownerError) {
    return ownerError;
  }

  const requests = await OrganizereqModel.find({
    organizerUserId: authenticatedUserId,
  })
    .sort({ createdAt: -1 })
    .lean();

  return {
    success: true,
    requests,
  };
};

const updateOrganizerRequestData = async (
  id,
  body,
  authenticatedUserId
) => {
  const ownerError = getOwnerIdError(authenticatedUserId);
  if (ownerError) {
    return ownerError;
  }
  if (!isValidObjectId(id)) {
    return {
      success: false,
      statusCode: 400,
      message: "Invalid organizer request ID",
    };
  }

  const fields = getAllowedFields(body);
  if (!fields || Object.keys(fields).length === 0) {
    return {
      success: false,
      statusCode: 400,
      message: "Provide valid organizer or event fields to update",
    };
  }

  const validation = normalizeAndValidateFields(fields, { partial: true });
  if (validation.error) {
    return {
      success: false,
      statusCode: 400,
      message: validation.error,
    };
  }

  const request = await OrganizereqModel.findById(id);
  if (!request) {
    return {
      success: false,
      statusCode: 404,
      message: "Organizer request not found",
    };
  }
  if (
    !request.organizerUserId ||
    request.organizerUserId.toString() !== authenticatedUserId
  ) {
    return {
      success: false,
      statusCode: 403,
      message: "You do not own this organizer request",
    };
  }

  const resultingEventDate =
    validation.fields.eventDate || request.eventDate;
  if (isBeforeToday(request.eventDate) || isBeforeToday(resultingEventDate)) {
    return {
      success: false,
      statusCode: 400,
      message: "Organizer requests with past event dates cannot be edited",
    };
  }

  Object.assign(request, validation.fields);
  const updatedRequest = await request.save();

  return {
    success: true,
    request: updatedRequest,
  };
};

// *=====================================================*
// *GET ALL ORGANIZER REQUESTS*
// *=====================================================*

const getOrganizerRequestsData = async () => {
  try {
    const requests = await OrganizereqModel.find({})
      .sort({ createdAt: -1 })
      .lean();

    return {
      success: true,
      message: "Organizer requests fetched successfully",
      requests: requests,
    };
  } catch (error) {
    console.error(
      "GET ORGANIZER REQUESTS ERROR:",
      error
    );

    return {
      success: false,
      message: error.message,
    };
  }
};

// *=====================================================*
// *GET INDIVIDUAL ORGANIZER REQUEST*
// *=====================================================*

const getIndividualOrganizerRequestData = async (id) => {
  try {
    const request = await OrganizereqModel
      .findById(id)
      .lean();

    if (!request) {
      return {
        success: false,
        message: "Organizer request not found",
      };
    }

    return {
      success: true,
      message: "Organizer request fetched successfully",
      request: request,
    };
  } catch (error) {
    console.error(
      "GET INDIVIDUAL ORGANIZER REQUEST ERROR:",
      error
    );

    return {
      success: false,
      message: error.message,
    };
  }
};

// *=====================================================*
// *EXPORT*
// *=====================================================*

module.exports = {
  createOrganizerRequestData,
  claimNotificationEmail,
  setNotificationEmailStatus,
  getOrganizerRequestsData,
  getIndividualOrganizerRequestData,
  getMyOrganizerRequestsData,
  updateOrganizerRequestData,
};
