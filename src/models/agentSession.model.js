import mongoose from "mongoose";

const agentMessageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
  },
  { _id: false, timestamps: { createdAt: true, updatedAt: false } },
);

const agentSessionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    agentType: {
      type: String,
      enum: ["order", "menu"],
      required: true,
    },
    messages: {
      type: [agentMessageSchema],
      default: [],
    },
    // Server-issued draft awaiting confirmation before place_order actually
    // runs. The model can never write this directly - only prepare_order and
    // confirm_order tools touch it, and confirm_order checks the code
    // against what the server generated, not whatever the model claims.
    pendingOrder: {
      type: new mongoose.Schema(
        {
          confirmationCode: { type: String, required: true },
          customerName: { type: String, required: true },
          customerPhone: { type: String, required: true },
          address: { type: String, required: true },
          notes: { type: String, default: "" },
          totalAmount: { type: Number, required: true },
          expiresAt: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: undefined,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true },
);

// TTL index: MongoDB automatically deletes the document once expiresAt is in
// the past. expireAfterSeconds: 0 means "expire exactly at the stored date".
agentSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("AgentSession", agentSessionSchema);
