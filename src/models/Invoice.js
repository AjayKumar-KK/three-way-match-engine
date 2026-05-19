import mongoose from 'mongoose';

const invoiceItemSchema = new mongoose.Schema(
  {
    itemCode: { type: String, trim: true },
    sku: { type: String, trim: true },
    description: { type: String, trim: true },
    quantity: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, trim: true, index: true },
    poNumber: { type: String, required: true, trim: true, index: true },
    invoiceDate: { type: Date, required: true },
    items: { type: [invoiceItemSchema], default: [] },
    sourceFile: { type: String },
    raw: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

invoiceSchema.index({ invoiceNumber: 1, poNumber: 1 }, { unique: true });

export default mongoose.model('Invoice', invoiceSchema);
