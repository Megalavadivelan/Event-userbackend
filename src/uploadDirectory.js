const fs = require("fs");
const os = require("os");
const path = require("path");

const uploadDirectory = process.env.VERCEL
  ? path.join(os.tmpdir(), "uploads")
  : path.join(__dirname, "../uploads");

fs.mkdirSync(uploadDirectory, {
  recursive: true,
});

module.exports = uploadDirectory;
