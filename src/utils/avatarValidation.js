const AVATAR_TYPES = ["person", "boy", "girl"];
const MAX_PROFILE_IMAGE_BYTES = 2 * 1024 * 1024;

const isValidProfileImage = (value) => {
  if (typeof value !== "string") {
    return false;
  }

  const image = value.trim();
  if (!image) {
    return true;
  }

  if (Buffer.byteLength(image, "utf8") > MAX_PROFILE_IMAGE_BYTES) {
    return false;
  }

  if (image.startsWith("data:")) {
    const dataMatch = image.match(
      /^data:image\/(?:png|jpe?g|webp);base64,([A-Za-z0-9+/]+={0,2})$/i
    );

    if (!dataMatch) {
      return false;
    }

    const encodedData = dataMatch[1];
    const decodedData = Buffer.from(encodedData, "base64");
    const canonicalData = decodedData.toString("base64");

    return (
      decodedData.length > 0 &&
      decodedData.length <= MAX_PROFILE_IMAGE_BYTES &&
      (encodedData === canonicalData ||
        encodedData === canonicalData.replace(/=+$/, ""))
    );
  }

  if (/^\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(image)) {
    return true;
  }

  if (image.length > 2048 || !/^https?:\/\//i.test(image)) {
    return false;
  }

  try {
    const url = new URL(image);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      Boolean(url.hostname) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
};

module.exports = {
  AVATAR_TYPES,
  MAX_PROFILE_IMAGE_BYTES,
  isValidProfileImage,
};
