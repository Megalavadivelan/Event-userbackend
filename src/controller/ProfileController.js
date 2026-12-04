const SignupModel = require("../model/SignupModel");
const fs = require("fs");
const path = require("path");
const uploadDirectory = require("../uploadDirectory");
const {
  AVATAR_TYPES,
  isValidProfileImage,
} = require("../utils/avatarValidation");

// ========================================
// GET PROFILE
// ========================================

const getProfile = async (req, res) => {
  try {
    const user =
      await SignupModel.findById(req.userId)
        .select("-password");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    res.status(200).json({
      success: true,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role || "user",
        phone: user.phone || "",
        location: user.location || "",
        profileImage: user.profileImage || "",
        avatarType: user.avatarType || "person",
        aboutMe: user.aboutMe || user.bio || "",
        bio: user.bio || user.aboutMe || "",
        createdAt: user.createdAt,
      },
    });

  } catch (error) {
    console.log(
      "GET PROFILE ERROR:",
      error
    );

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// ========================================
// UPDATE PROFILE
// ========================================

const updateProfile = async (req, res) => {
  try {
    if (req.params.id && req.params.id !== req.userId) {
      return res.status(403).json({
        success: false,
        message: "You can only update your own profile",
      });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const {
      name,
      email,
      phone,
      location,
      aboutMe,
      bio,
      profileImage,
      avatarType,
    } = body;
    const aboutMeValue = aboutMe !== undefined ? aboutMe : bio;

    if (
      (name !== undefined &&
        (typeof name !== "string" || !name.trim())) ||
      (email !== undefined &&
        (typeof email !== "string" ||
          !email.trim() ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))) ||
      (phone !== undefined && typeof phone !== "string") ||
      (location !== undefined && typeof location !== "string") ||
      (aboutMeValue !== undefined && typeof aboutMeValue !== "string") ||
      (profileImage !== undefined && !isValidProfileImage(profileImage)) ||
      (avatarType !== undefined && !AVATAR_TYPES.includes(avatarType))
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Profile fields must contain valid values, including a supported avatar image and avatar type.",
      });
    }

    if (
      name === undefined &&
      email === undefined &&
      phone === undefined &&
      location === undefined &&
      aboutMeValue === undefined &&
      profileImage === undefined &&
      avatarType === undefined
    ) {
      return res.status(400).json({
        success: false,
        message: "At least one profile field is required",
      });
    }

    const user =
      await SignupModel.findById(
        req.userId
      );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const normalizedEmail =
      typeof email === "string" ? email.trim().toLowerCase() : undefined;
    if (
      normalizedEmail &&
      (await SignupModel.exists({
        _id: { $ne: user._id },
        email: normalizedEmail,
      }))
    ) {
      return res.status(409).json({
        success: false,
        message: "Email address is already in use",
      });
    }

    if (name !== undefined) user.name = name.trim();
    if (normalizedEmail !== undefined) user.email = normalizedEmail;
    if (phone !== undefined) user.phone = phone.trim();
    if (location !== undefined) user.location = location.trim();
    if (profileImage !== undefined) user.profileImage = profileImage.trim();
    if (avatarType !== undefined) user.avatarType = avatarType;
    if (aboutMeValue !== undefined) {
      user.aboutMe = aboutMeValue.trim();
      user.bio = aboutMeValue.trim();
    }

    await user.save();

    res.status(200).json({
      success: true,
      message:
        "Profile updated successfully",

      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role || "user",
        phone: user.phone || "",
        location: user.location || "",
        profileImage: user.profileImage || "",
        avatarType: user.avatarType || "person",
        aboutMe: user.aboutMe || user.bio || "",
        bio: user.bio || user.aboutMe || "",
        createdAt: user.createdAt,
      },
    });

  } catch (error) {
    console.log(
      "UPDATE PROFILE ERROR:",
      error
    );

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Email address is already in use",
      });
    }

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// ========================================
// UPLOAD PROFILE IMAGE
// ========================================

const uploadProfileImage = async (
  req,
  res
) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select an image",
      });
    }

    const user =
      await SignupModel.findById(
        req.userId
      );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    if (user.profileImage) {
      const oldImagePath = path.join(
        uploadDirectory,
        path.basename(user.profileImage)
      );

      if (fs.existsSync(oldImagePath)) {
        fs.unlinkSync(oldImagePath);
      }
    }

    const imagePath = `/uploads/${req.file.filename}`;
    user.profileImage = imagePath;

    await user.save();

    res.status(200).json({
      success: true,
      message:
        "Profile picture updated successfully",

      profileImage: imagePath,
    });

  } catch (error) {
    console.log(
      "UPLOAD IMAGE ERROR:",
      error
    );

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


// ========================================
// DELETE PROFILE IMAGE
// ========================================

const deleteProfileImage = async (
  req,
  res
) => {
  try {
    const user =
      await SignupModel.findById(
        req.userId
      );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    if (user.profileImage) {
      const imagePath = path.join(
        uploadDirectory,
        path.basename(user.profileImage)
      );

      if (fs.existsSync(imagePath)) {
        fs.unlinkSync(imagePath);
      }
    }

    user.profileImage = "";

    await user.save();

    res.status(200).json({
      success: true,
      message:
        "Profile picture removed successfully",
    });

  } catch (error) {
    console.log(
      "DELETE IMAGE ERROR:",
      error
    );

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};


module.exports = {
  getProfile,
  updateProfile,
  uploadProfileImage,
  deleteProfileImage,
};