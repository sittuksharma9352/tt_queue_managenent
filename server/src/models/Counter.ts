import { Schema, model, type ClientSession } from 'mongoose';

/** Atomic sequence generator: e.g. key "queue:<sessionId>" or "match:<sessionId>". */
const counterSchema = new Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false },
);

export const CounterModel = model('Counter', counterSchema);

export async function nextSequence(key: string, session?: ClientSession): Promise<number> {
  const doc = await CounterModel.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session },
  ).lean();
  return doc!.seq;
}
