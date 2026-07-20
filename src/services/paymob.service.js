import axios from "axios";
import crypto from "node:crypto";

const PAYMOB_BASE_URL = "https://accept.paymob.com/v1";

function getPaymobConfig() {
  const integrationId = Number(process.env.PAYMOB_INTEGRATION_ID);
  const requiredValues = {
    PAYMOB_API_KEY: process.env.PAYMOB_API_KEY,
    PAYMOB_PUBLIC_KEY: process.env.PAYMOB_PUBLIC_KEY,
    PAYMOB_INTEGRATION_ID: Number.isInteger(integrationId) ? integrationId : null,
  };
  const missing = Object.entries(requiredValues)
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missing.length) {
    throw new Error(`Missing Paymob configuration: ${missing.join(", ")}`);
  }

  return {
    apiKey: requiredValues.PAYMOB_API_KEY,
    publicKey: requiredValues.PAYMOB_PUBLIC_KEY,
    integrationId,
  };
}

export const initiatePayment = async ({
  amountCents,
  billingData,
  merchant_order_id,
  notificationUrl,
  redirectionUrl,
}) => {
  const config = getPaymobConfig();
  const { data } = await axios.post(
    `${PAYMOB_BASE_URL}/intention/`,
    {
      amount: Math.round(Number(amountCents)),
      currency: "EGP",
      payment_methods: [config.integrationId],
      merchant_order_id,
      notification_url: notificationUrl || process.env.PAYMOB_NOTIFICATION_URL,
      redirection_url: redirectionUrl || process.env.PAYMOB_REDIRECTION_URL,
      items: [],
      billing_data: {
        email: billingData.email,
        phone_number: billingData.phone_number,
        first_name: billingData.first_name,
        last_name: billingData.last_name,
      },
    },
    {
      headers: {
        Authorization: `Token ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      timeout: 20000,
    },
  );

  if (!data?.client_secret || !data?.intention_order_id) {
    throw new Error("Paymob returned an incomplete payment intention");
  }

  return {
    intentionId: data.id,
    clientSecret: data.client_secret,
    paymobOrderId: String(data.intention_order_id),
    paymentUrl: `https://accept.paymob.com/unifiedcheckout/?publicKey=${config.publicKey}&clientSecret=${data.client_secret}`,
  };
};

export const verifyHmac = (transaction, receivedHmac) => {
  const secret = process.env.PAYMOB_HMAC_SECRET;
  if (!secret || !transaction || !receivedHmac) return false;

  const fields = [
    transaction.amount_cents,
    transaction.created_at,
    transaction.currency,
    transaction.error_occured,
    transaction.has_parent_transaction,
    transaction.id,
    transaction.integration_id,
    transaction.is_3d_secure,
    transaction.is_auth,
    transaction.is_capture,
    transaction.is_refunded,
    transaction.is_standalone_payment,
    transaction.is_voided,
    transaction.order?.id,
    transaction.owner,
    transaction.pending,
    transaction.source_data?.pan,
    transaction.source_data?.sub_type,
    transaction.source_data?.type,
    transaction.success,
  ];

  const expected = crypto
    .createHmac("sha512", secret)
    .update(fields.map((field) => field ?? "").join(""))
    .digest("hex");
  const actual = String(receivedHmac).toLowerCase();

  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
};
