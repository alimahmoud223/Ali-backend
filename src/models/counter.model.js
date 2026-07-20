import mongoose from "mongoose";

// Generic atomic counter collection — used to generate gap-free,
// race-condition-free sequential numbers (e.g. Order.orderNumber)
// without relying on "find the highest existing value and add one",
// which is not atomic and can produce duplicates under concurrent
// writes (two requests reading the same "current max" at once).
const counterSchema = new mongoose.Schema({
  _id:  { type: String, required: true }, // e.g. "orderNumber"
  seq:  { type: Number, default: 1000 },
});

const Counter = mongoose.model("Counter", counterSchema);

// Atomically increments and returns the next value for `name`.
// $inc + findOneAndUpdate is a single atomic operation in MongoDB, so
// two concurrent calls can never receive the same number.
export async function getNextSequence(name, session = null) {
  const counter = await Counter.findByIdAndUpdate(
    name,
    { $inc: { seq: 1 } },
    { new: true, upsert: true, session }
  );
  return counter.seq;
}

export default Counter;
