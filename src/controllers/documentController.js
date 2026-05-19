import mongoose from 'mongoose';
import PO from '../models/PO.js';
import GRN from '../models/GRN.js';
import Invoice from '../models/Invoice.js';
import { parseDocument } from '../services/geminiService.js';
import { computeMatch } from '../services/matchService.js';

const MODEL_MAP = { po: PO, grn: GRN, invoice: Invoice };

function ensureField(obj, field, docType) {
  if (!obj[field]) {
    const err = new Error(`Gemini did not return required field "${field}" for ${docType}`);
    err.status = 422;
    throw err;
  }
}

export async function uploadDocument(req, res, next) {
  try {
    const { documentType } = req.body;
    if (!documentType || !MODEL_MAP[documentType]) {
      const err = new Error('documentType is required and must be one of: po, grn, invoice');
      err.status = 400;
      throw err;
    }
    if (!req.file) {
      const err = new Error('file is required (multipart/form-data field "file")');
      err.status = 400;
      throw err;
    }

    // 1. Parse with Gemini
    const parsed = await parseDocument(req.file.path, documentType);

    // 2. Validate the fields we need to link/store
    if (documentType === 'po') {
      ensureField(parsed, 'poNumber', 'po');
      ensureField(parsed, 'poDate', 'po');
    } else if (documentType === 'grn') {
      ensureField(parsed, 'grnNumber', 'grn');
      ensureField(parsed, 'poNumber', 'grn');
      ensureField(parsed, 'grnDate', 'grn');
    } else if (documentType === 'invoice') {
      ensureField(parsed, 'invoiceNumber', 'invoice');
      ensureField(parsed, 'poNumber', 'invoice');
      ensureField(parsed, 'invoiceDate', 'invoice');
    }

    const Model = MODEL_MAP[documentType];

    // 3. Persist. For PO we upsert by poNumber (only 1 PO per poNumber).
    // For GRN/Invoice we upsert by (grnNumber|invoiceNumber, poNumber) so re-uploads don't dupe.
    let doc;
    if (documentType === 'po') {
      doc = await Model.findOneAndUpdate(
        { poNumber: parsed.poNumber },
        { ...parsed, sourceFile: req.file.filename, raw: parsed },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    } else if (documentType === 'grn') {
      doc = await Model.findOneAndUpdate(
        { grnNumber: parsed.grnNumber, poNumber: parsed.poNumber },
        { ...parsed, sourceFile: req.file.filename, raw: parsed },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    } else {
      doc = await Model.findOneAndUpdate(
        { invoiceNumber: parsed.invoiceNumber, poNumber: parsed.poNumber },
        { ...parsed, sourceFile: req.file.filename, raw: parsed },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    // 4. Recompute the match for this poNumber (out-of-order safe — see README).
    const matchResult = await computeMatch(parsed.poNumber);

    res.status(201).json({
      documentType,
      documentId: doc._id,
      poNumber: parsed.poNumber,
      parsed: doc,
      matchResult,
    });
  } catch (err) {
    if (err.code === 11000) {
      err.status = 409;
      err.message = `Duplicate document: ${JSON.stringify(err.keyValue)}`;
    }
    next(err);
  }
}

export async function getDocument(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      const err = new Error('Invalid document id');
      err.status = 400;
      throw err;
    }

    // We don't know the type, so try each collection.
    const [po, grn, invoice] = await Promise.all([
      PO.findById(id).lean(),
      GRN.findById(id).lean(),
      Invoice.findById(id).lean(),
    ]);

    const found = po
      ? { documentType: 'po', document: po }
      : grn
        ? { documentType: 'grn', document: grn }
        : invoice
          ? { documentType: 'invoice', document: invoice }
          : null;

    if (!found) {
      const err = new Error('Document not found');
      err.status = 404;
      throw err;
    }

    res.json(found);
  } catch (err) {
    next(err);
  }
}
