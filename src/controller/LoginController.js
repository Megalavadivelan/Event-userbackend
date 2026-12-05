
const {
  loginUserdata,
  getUsersData,getIndividualUserData,
} = require("../service/LoginServices");
const { reportLoginEvent } = require("../service/AdminSecurityEventService");

// =====================================================
// POST LOGIN
// =====================================================

const loginuser = async (req, res) => {
  let eventReported = false;
  const reportEventOnce = async ({
    loginStatus,
    userId = null,
    userEmail = null,
  }) => {
    if (eventReported) {
      return;
    }
    eventReported = true;

    try {
      await reportLoginEvent({
        request: req,
        userId,
        userEmail,
        loginStatus,
        loginMethod: "password",
      });
    } catch {
      console.error("Password login event reporting failed");
    }
  };

  try {
    const result = await loginUserdata(req.body, reportEventOnce);

    if (!eventReported) {
      await reportEventOnce({
        loginStatus: result.success ? "success" : "failure",
        userId: result.user?.id || null,
        userEmail: result.user?.email || req.body?.email || null,
      });
    }

    if (result.success) {
      return res.status(200).json(result);
    }

    return res.status(400).json(result);

  } catch (error) {
    await reportEventOnce({
      loginStatus: "failure",
      userEmail: req.body?.email || null,
    });

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// =====================================================
// GET ALL USERS
// =====================================================

const getUsers = async (req, res) => {
  try {
    const result = await getUsersData();

    if (result.success) {
      return res.status(200).json(result);
    }

    return res.status(400).json(result);

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const getIndividualUser = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await getIndividualUserData(id);

    if (result.success) {
      return res.status(200).json(result);
    }

    return res.status(404).json(result);

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  loginuser,
  getUsers,
  getIndividualUser,
};

