import mongoose from "mongoose";

const orderLimitRequestSchema = new mongoose.Schema(
  {
    restaurant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Restaurant",
      required: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    requestedIncrease: {
      type: Number,
      required: true,
      validate: {
        validator: function (value) {
          return value > 0 && value % 100 === 0;
        },
        message: "Increase must be a positive multiple of 100",
      },
    },
    status: {
      type: String,
      enum: ["pending", "accepted", "rejected"],
      default: "pending",
    },
  },
  {
    timestamps: true,
  }
);

const OrderLimitRequest = mongoose.model("OrderLimitRequest", orderLimitRequestSchema);

export default OrderLimitRequest;
