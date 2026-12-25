const { OAuth2Client } = require("google-auth-library");
const { HttpError } = require("./errors");

const audiences = () =>
  [
    ...(process.env.GOOGLE_CLIENT_IDS || "").split(","),
    process.env.googleClientId || "",
  ]
    .map((s) => s.trim())
    .filter(Boolean);

// Accepts either:
//  - idToken: what the Flutter/iOS/Android Google button gives you, or
//  - code:    the web "authorization code" flow (needs googleClientId + googleClientSecret).
const verifyGoogle = async ({ idToken, code }) => {
  const audience = audiences();
  if (!audience.length)
    throw new HttpError(500, "Google sign-in is not configured on the server");

  let token = idToken;
  if (!token && code) {
    try {
      const web = new OAuth2Client(
        process.env.googleClientId,
        process.env.googleClientSecret,
        "postmessage",
      );
      const { tokens } = await web.getToken(code);
      token = tokens.id_token;
    } catch (error) {
      console.log(error);
      console.log(error.message);

      throw new HttpError(401, "Invalid Google code");
    }
  }
  if (!token) throw new HttpError(400, "Google idToken or code is required");

  try {
    const ticket = await new OAuth2Client().verifyIdToken({
      idToken: token,
      audience,
    });
    const p = ticket.getPayload();
    return {
      sub: p.sub,
      email: String(p.email || "").toLowerCase(),
      emailVerified: p.email_verified === true,
      name: p.name || "",
      picture: p.picture || "",
    };
  } catch (error) {
    console.log(error);
    console.log(error.message);
    throw new HttpError(401, "Invalid Google token");
  }
};

module.exports = { verifyGoogle };
