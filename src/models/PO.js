import mongoose from 'mongoose';

const poItemSchema = new mongoose.Schema(
  {
    itemCode: { type: String, trim: true },
    sku: { type: String, trim: true },
    description: { type: String, trim: true },
    quantity: { type: Number, required: true, min: 0 },
    unitPrice: { type: Number },
    hsnCode: { type: String, trim: true },
  },
  { _id: false }
);

const poSchema = new mongoose.Schema(
  {
    poNumber: { type: String, required: true, unique: true, trim: true, index: true },
    poDate: { type: Date, required: true },
    vendorName: { type: String, trim: true },
    items: { type: [poItemSchema], default: [] },
    sourceFile: { type: String },
    raw: { type: mongoose.Schema.Types.Mixed }, // full Gemini response for debugging
  },
  { timestamps: true }
);

export default mongoose.model('PO', poSchema);
