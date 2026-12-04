const OrganizerService = require("../service/OrganizereqService");
const {
  sendOrganizerRequestConfirmation,
} = require("../service/OrganizerRequestEmailService");

const sendServiceError = (res, result, fallbackStatus = 400) =>
  res.status(result.statusCode || fallbackStatus).json(result);

const logNotificationFailure = (message, error) => {
  console.error(
    message,
    error instanceof Error ? error.name : "UnknownError"
  );
};

const getPublicRequest = (request) => {
  const publicRequest =
    request && typeof request.toObject === "function"
      ? request.toObject()
      : { ...request };

  delete publicRequest.idempotencyKey;
  delete publicRequest.idempotencyPayloadHash;
  delete publicRequest.notificationEmailStatus;
  delete publicRequest.notificationEmailAttemptedAt;
  delete publicRequest.notificationEmailSentAt;
  return publicRequest;
};

const createOrganizerRequestHandler = ({
  organizerService = OrganizerService,
  sendConfirmationEmail = sendOrganizerRequestConfirmation,
} = {}) => async (req, res) => {
  try {
    const idempotencyKey =
      typeof req.get === "function"
        ? req.get("Idempotency-Key")
        : req.headers?.["idempotency-key"];
    const result = await organizerService.createOrganizerRequestData(
      req.body,
      req.userId,
      idempotencyKey
    );

    if (!result.success) {
      return sendServiceError(res, result);
    }

    let notificationEmailSent = result.notificationEmailStatus === "sent";
    if (!notificationEmailSent) {
      let claimed = false;
      try {
        claimed = await organizerService.claimNotificationEmail(
          result.request._id
        );
      } catch (error) {
        logNotificationFailure(
          "ORGANIZER REQUEST EMAIL CLAIM ERROR:",
          error
        );
      }

      if (claimed) {
        try {
          await sendConfirmationEmail({
            to: result.request.email,
            requestId: result.request._id.toString(),
          });
          notificationEmailSent = true;
          try {
            await organizerService.setNotificationEmailStatus(
              result.request._id,
              "sent"
            );
          } catch (error) {
            logNotificationFailure(
              "ORGANIZER REQUEST EMAIL STATUS ERROR:",
              error
            );
          }
        } catch (error) {
          logNotificationFailure(
            "ORGANIZER REQUEST EMAIL DELIVERY ERROR:",
            error
          );
          try {
            await organizerService.setNotificationEmailStatus(
              result.request._id,
              "failed"
            );
          } catch (statusError) {
            logNotificationFailure(
              "ORGANIZER REQUEST EMAIL STATUS ERROR:",
              statusError
            );
          }
        }
      }
    }

    return res.status(result.replayed ? 200 : 201).json({
      success: true,
      message: result.message,
      request: getPublicRequest(result.request),
      notificationEmailSent,
    });
  } catch (error) {
    console.error(
      "ORGANIZER REQUEST CONTROLLER ERROR:",
      error instanceof Error ? error.name : "UnknownError"
    );
    return res.status(500).json({
      success: false,
      message: "Unable to create organizer request",
    });
  }
};

// =====================================================
// POST ORGANIZER REQUEST
// =====================================================

const createOrganizerRequest =
  createOrganizerRequestHandler();

const getMyOrganizerRequests = async (req, res) => {
  try {
    const result = await OrganizerService.getMyOrganizerRequestsData(
      req.userId
    );

    if (result.success) {
      return res.status(200).json(result);
    }

    return sendServiceError(res, result);
  } catch (error) {
    console.error("GET MY ORGANIZER REQUESTS CONTROLLER ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const updateOrganizerRequest = async (req, res) => {
  try {
    const result = await OrganizerService.updateOrganizerRequestData(
      req.params.id,
      req.body,
      req.userId
    );

    if (result.success) {
      return res.status(200).json(result);
    }

    return sendServiceError(res, result, 404);
  } catch (error) {
    console.error("UPDATE ORGANIZER REQUEST CONTROLLER ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// =====================================================
// GET ALL ORGANIZER REQUESTS
// =====================================================

const getOrganizerRequests = async (req, res) => {
  try {
    const result =
      await OrganizerService.getOrganizerRequestsData();

    if (result.success) {
      return res.status(200).json(result);
    }

    return res.status(400).json(result);

  } catch (error) {
    console.error(
      "GET ORGANIZER REQUESTS CONTROLLER ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// =====================================================
// GET INDIVIDUAL ORGANIZER REQUEST
// =====================================================

const getIndividualOrganizerRequest = async (req, res) => {
  try {
    const { id } = req.params;

    const result =
      await OrganizerService.getIndividualOrganizerRequestData(
        id
      );

    if (result.success) {
      return res.status(200).json(result);
    }

    return res.status(404).json(result);

  } catch (error) {
    console.error(
      "GET INDIVIDUAL ORGANIZER REQUEST CONTROLLER ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// =====================================================
// EXPORT
// =====================================================

module.exports = {
  createOrganizerRequest,
  createOrganizerRequestHandler,
  getOrganizerRequests,
  getIndividualOrganizerRequest,
  getMyOrganizerRequests,
  updateOrganizerRequest,
};