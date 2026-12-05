
const { OAuth2Client } = require("google-auth-library");
const SignupModel = require("../model/SignupModel");
const LoginHistoryModel = require("../model/LoginHistoryModel");
const jwt = require("jsonwebtoken");
const { reportLoginEvent } = require("../service/AdminSecurityEventService");

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const googleLogin = async (req, res) => {
  let eventReported = false;
  let eventUserId = null;
  let eventUserEmail = null;
  const reportEventOnce = async (loginStatus) => {
    if (eventReported) {
      return;
    }
    eventReported = true;

    try {
      await reportLoginEvent({
        request: req,
        userId: eventUserId,
        userEmail: eventUserEmail,
        loginStatus,
        loginMethod: "google",
      });
    } catch {
      console.error("Google login event reporting failed");
    }
  };

  try {
    const { credential } = req.body;

    if (!credential) {
      await reportEventOnce("failure");
      return res.status(400).json({
        success: false,
        message: "Google credential is required",
      });
    }

    if (!process.env.GOOGLE_CLIENT_ID || !process.env.JWT_SECRET) {
      await reportEventOnce("failure");
      return res.status(500).json({
        success: false,
        message: "Google authentication configuration is missing",
      });
    }

    // Verify Google ID token
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();

    if (!payload || !payload.email || !payload.email_verified) {
      await reportEventOnce("failure");
      return res.status(401).json({
        success: false,
        message: "Google account verification failed",
      });
    }

    const { sub: googleId, name, email, picture } = payload;
    const normalizedEmail = email.toLowerCase();
    eventUserEmail = normalizedEmail;

    // Find existing account
    let user = await SignupModel.findOne({
      email: normalizedEmail,
    });

    if (user) {
      eventUserId = user._id;
    }

    // Create account if it does not exist
    if (!user) {
      user = await SignupModel.create({
        name: name || "Google User",
        email: normalizedEmail,
        password: null,
        googleId,
        role: "user",
        profileImage: picture || "",
      });
      eventUserId = user._id;
    } else if (user.googleId !== googleId) {
      if (user.googleId) {
        await reportEventOnce("failure");
        return res.status(409).json({
          success: false,
          message: "This email is linked to another Google account",
        });
      }

      user.googleId = googleId;
      if (!user.profileImage && picture) {
        user.profileImage = picture;
      }
      await user.save();
    } else if (!user.profileImage && picture) {
      user.profileImage = picture;
      await user.save();
    }

    // Generate JWT
    const token = jwt.sign(
      {
        id: user._id,
        email: user.email,
        role: user.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "12h",
      }
    );

    // Save login history
    await LoginHistoryModel.create({
      userId: user._id,
      name: user.name,
      email: user.email,
      loginTime: new Date(),
      logoutTime: null,
      status: "Active",
    });

    await reportEventOnce("success");

    return res.status(200).json({
      success: true,
      message: "Google Login Successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        profileImage: user.profileImage || picture || "",
      },
    });
  } catch (error) {
    await reportEventOnce("failure");
    console.error("Google login failed");

    return res.status(401).json({
      success: false,
      message: "Google login failed. Please try again.",
    });
  }
};

module.exports = { googleLogin };
