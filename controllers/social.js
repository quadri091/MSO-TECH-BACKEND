const User = require("../models/user");
const Staff = require("../models/staff");
const { ROLES } = require("../config/constants");
const { HttpError } = require("../utils/errors");
const { verifyGoogle } = require("../utils/google");
const { verifyAppleIdentityToken } = require("../utils/apple");
const { signAccess } = require("../utils/token");
const { presentUser } = require("../utils/serialize");
const { assertAccess } = require("../middleware/auth");
const { str } = require("../utils/validate");

// Shared by Google and Apple. Customers only: staff must use their password.
const socialSignIn = async ({ provider, sub, email, emailVerified, name, picture }, req, res) => {
  const subField = provider === "google" ? "googleSub" : "appleSub";
  if (!sub) throw new HttpError(401, "Invalid sign-in token");

  if (email && (await Staff.exists({ email }))) {
    throw new HttpError(403, "Staff accounts sign in with email and password");
  }

  // 1) Same Google/Apple account as before. 2) Otherwise an existing account with this email.
  let user = await User.findOne({ [subField]: sub });
  let isNew = false;
  if (!user && email) user = await User.findOne({ email });

  if (user && user.role !== ROLES.CUSTOMER) {
    throw new HttpError(403, "This account signs in with email and password");
  }

  if (user && !user[subField]) {
    // Linking this provider to an account that was created another way.
    if (!email || !emailVerified) {
      throw new HttpError(403, `Your ${provider === "google" ? "Google" : "Apple"} email is not verified`);
    }
    if (!user.verified) {
      // Someone registered this email but never proved they own it. The provider just did,
      // so the provider's owner takes the account and the unproven password is dropped.
      user.password = undefined;
      user.verified = true;
    }
    user[subField] = sub;
  }

  if (!user) {
    if (!email) {
      throw new HttpError(
        400,
        "Apple did not share an email address. Remove this app under Apple ID > Sign in with Apple, then try again.",
      );
    }
    if (!emailVerified) throw new HttpError(403, "Your email is not verified with the provider");
    isNew = true;
    user = new User({
      email,
      userName: str(name, 80) || email.split("@")[0],
      profileImage: provider === "google" ? picture || "" : "",
      [subField]: sub,
      role: ROLES.CUSTOMER,
      verified: true,
    });
  }

  assertAccess(user);
  await user.save();
  if (isNew) req.app.get("io")?.to("admins").emit("customer:new", presentUser(user));

  res.json({
    message: "Login successful",
    data: { token: signAccess(user, "user"), role: user.role, user: presentUser(user), isNew },
  });
};

// Body: { idToken } from the mobile Google button, or { code } from the web flow.
const googleSignIn = async (req, res) => {
  const g = await verifyGoogle({ idToken: req.body.idToken, code: req.body.code });
  await socialSignIn({ provider: "google", ...g }, req, res);
};

// Body: { identityToken, fullName?: { givenName, familyName }, nonce? }
// Apple only sends the person's name the very first time, so the app must pass it along.
const appleSignIn = async (req, res) => {
  const a = await verifyAppleIdentityToken(req.body.identityToken, { nonce: req.body.nonce });
  const full = req.body.fullName || {};
  const name = [full.givenName, full.familyName].filter(Boolean).join(" ").trim();
  await socialSignIn(
    {
      provider: "apple",
      sub: a.sub,
      email: a.email,
      emailVerified: a.emailVerified,
      name,
      picture: "",
    },
    req,
    res,
  );
};

module.exports = { googleSignIn, appleSignIn, socialSignIn };
