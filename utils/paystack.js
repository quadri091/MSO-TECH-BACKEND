const axios = require("axios");
const crypto = require("crypto");

const api = () =>
  axios.create({
    baseURL: "https://api.paystack.co",
    headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
    timeout: 20000,
  });

const configured = () => Boolean(process.env.PAYSTACK_SECRET_KEY);

// Starts a payment on Paystack's side. The amount comes from OUR order, never from the app.
const initialize = async ({ email, amountNaira, reference, metadata }) => {
  const body = {
    email,
    amount: Math.round(amountNaira * 100), // Paystack works in kobo
    currency: "NGN",
    reference,
    metadata,
  };
  if (process.env.PAYSTACK_CALLBACK_URL) body.callback_url = process.env.PAYSTACK_CALLBACK_URL;
  const { data } = await api().post("/transaction/initialize", body);
  if (!data?.status) throw new Error(data?.message || "Paystack refused the request");
  return {
    authorizationUrl: data.data.authorization_url,
    accessCode: data.data.access_code,
    reference: data.data.reference,
  };
};

// Asks Paystack what really happened to a payment.
const verify = async (reference) => {
  try {
    const { data } = await api().get(`/transaction/verify/${encodeURIComponent(reference)}`);
    const tx = data?.data;
    if (!data?.status || !tx) return { ok: false, message: "Could not verify the payment" };
    return {
      ok: tx.status === "success",
      status: tx.status,
      amountKobo: Number(tx.amount),
      currency: tx.currency,
      email: (tx.customer?.email || "").toLowerCase(),
      reference: tx.reference,
      message: tx.status === "success" ? "ok" : `Payment ${tx.status}`,
    };
  } catch (error) {
    return { ok: false, message: "Could not reach Paystack to verify the payment" };
  }
};

// Paystack signs the raw webhook body with your secret key (HMAC SHA-512).
const validSignature = (rawBody, signature) => {
  if (!rawBody || !signature || !process.env.PAYSTACK_SECRET_KEY) return false;
  const expected = crypto
    .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY)
    .update(rawBody)
    .digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

module.exports = { configured, initialize, verify, validSignature };
