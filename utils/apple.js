const crypto = require("crypto");
const { createRemoteJWKSet, jwtVerify } = require("jose");
const { HttpError } = require("./errors");

const APPLE_ISSUER = "https://appleid.apple.com";
let appleKeys;
const defaultKeys = () => {
  if (!appleKeys) appleKeys = createRemoteJWKSet(new URL(`${APPLE_ISSUER}/auth/keys`));
  return appleKeys;
};

const audiences = () =>
  (process.env.APPLE_CLIENT_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const asBool = (v) => v === true || v === "true";

// Verifies the identity token the iOS/Android/web "Sign in with Apple" button returns:
// signature (Apple's public keys), issuer, audience (your bundle/service ID) and expiry.
// `nonce` is optional; if the app sent one to Apple, pass the same raw value here.
// `keys` is only for tests.
const verifyAppleIdentityToken = async (identityToken, { nonce, keys } = {}) => {
  const audience = audiences();
  if (!audience.length) throw new HttpError(500, "Apple sign-in is not configured on the server");
  if (typeof identityToken !== "string" || !identityToken) {
    throw new HttpError(400, "Apple identity token is required");
  }

  let payload;
  try {
    ({ payload } = await jwtVerify(identityToken, keys || defaultKeys(), {
      issuer: APPLE_ISSUER,
      audience,
    }));
  } catch (error) {
    throw new HttpError(401, "Invalid Apple token");
  }

  if (nonce) {
    const hashed = crypto.createHash("sha256").update(String(nonce)).digest("hex");
    if (payload.nonce !== nonce && payload.nonce !== hashed) {
      throw new HttpError(401, "Apple sign-in could not be verified (nonce mismatch)");
    }
  }

  return {
    sub: payload.sub,
    // Apple may omit the email on later sign-ins; the sub is the permanent id.
    email: payload.email ? String(payload.email).toLowerCase() : "",
    emailVerified: asBool(payload.email_verified),
    isPrivateEmail: asBool(payload.is_private_email),
  };
};

module.exports = { verifyAppleIdentityToken };
