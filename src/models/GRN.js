import mongoose from 'mongoose';

const grnItemSchema = new mongoose.Schema(
  {
    itemCode: { type: String, trim: true },
    sku: { type: String, trim: true },
    description: { type: String, trim: true },
    receivedQuantity: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const grnSchema = new mongoose.Schema(
  {
    grnNumber: { type: String, required: true, trim: true, index: true },
    poNumber: { type: String, required: true, trim: true, index: true },
    grnDate: { type: Date, required: true },
    items: { type: [grnItemSchema], default: [] },
    sourceFile: { type: String },
    raw: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

// A given grnNumber should be unique per poNumber
grnSchema.index({ grnNumber: 1, poNumber: 1 }, { unique: true });

export default mongoose.model('GRN', grnSchema);
