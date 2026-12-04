const OrganizerService = require("../service/OrganizereqService");
const {
  sendOrganizerRequestConfirmation,
} = require("../service/OrganizerRequestEmailService");

const sendServiceError = (res, result, fallbackStatus = 400) =>
  res.status(result.statusCode || fallbackStatus).json(result);

const logNotificationFailure = (message, error) => {
  const details = {
    name: error instanceof Error ? error.name : "UnknownError",
  };
  if (typeof error?.code === "string") {
    details.code = error.code;
  }
  console.error(
    message,
    details
  );
};

const getNotificationFailureMessage = (error) => {
  switch (error?.code) {
    case "MAIL_CONFIGURATION":
      return "Request saved, but backend email settings are incomplete.";
    case "EAUTH":
      return "Request saved, but Gmail authentication failed. Use a Google App Password and check MAIL_USER.";
    case "ETIMEDOUT":
    case "ECONNECTION":
    case "ECONNREFUSED":
    case "ECONNRESET":
    case "ESOCKET":
      return "Request saved, but the SMTP connection failed. Check MAIL_HOST and MAIL_PORT.";
    case "MAIL_RECIPIENT_REJECTED":
      return "Request saved, but the recipient address was rejected by the mail provider.";
    case "MAIL_RECIPIENT_MISSING":
      return "Request saved, but the authenticated account email was unavailable.";
    default:
      return "Request saved, but the confirmation email could not be sent.";
  }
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
    let notificationEmailError;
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
        notificationEmailError =
          "Request saved, but email delivery could not be started.";
      }

      if (claimed) {
        try {
          await sendConfirmationEmail({
            to: req.userEmail,
            organizerName: result.request.organizerName,
            emailAddress: req.userEmail,
            submittedAt: result.request.createdAt,
            status: result.request.status,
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
          notificationEmailError = getNotificationFailureMessage(error);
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
      } else if (!notificationEmailError) {
        notificationEmailError =
          "The confirmation email is already being processed. Please check again shortly.";
      }
    }

    const responseBody = {
      success: true,
      message: result.message,
      request: getPublicRequest(result.request),
      notificationEmailSent,
    };
    if (notificationEmailError) {
      responseBody.notificationEmailError = notificationEmailError;
    }

    return res.status(result.replayed ? 200 : 201).json(responseBody);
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