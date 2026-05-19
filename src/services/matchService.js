import PO from '../models/PO.js';
import GRN from '../models/GRN.js';
import Invoice from '../models/Invoice.js';

/**
 * Item matching key.
 * --------------------
 * We use a normalized itemCode/sku as the primary key. Rationale: in every
 * realistic three-way-match scenario the buyer's PO carries an itemCode that
 * the vendor mirrors on GRN and Invoice. Descriptions are noisy (line breaks,
 * trailing weight, marketing copy), so they make a bad join key on their own.
 *
 * We fall back to a normalized description (lowercased, whitespace collapsed,
 * non-alphanumerics stripped) only when itemCode/sku is missing on a line —
 * this keeps the matcher useful even when one document omits codes.
 */
function itemKey(item) {
  const code = item.itemCode || item.sku;
  if (code) return `code:${String(code).replace(/\s+/g, '').toLowerCase()}`;
  if (item.description) {
    const norm = String(item.description)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .trim();
    if (norm) return `desc:${norm}`;
  }
  return null;
}

const REASONS = {
  GRN_QTY_EXCEEDS_PO_QTY: 'grn_qty_exceeds_po_qty',
  INVOICE_QTY_EXCEEDS_PO_QTY: 'invoice_qty_exceeds_po_qty',
  INVOICE_QTY_EXCEEDS_GRN_QTY: 'invoice_qty_exceeds_grn_qty',
  INVOICE_DATE_AFTER_PO_DATE: 'invoice_date_after_po_date',
  DUPLICATE_PO: 'duplicate_po',
  ITEM_MISSING_IN_PO: 'item_missing_in_po',
  ITEM_NOT_INVOICED: 'item_not_invoiced',
  ITEM_NOT_RECEIVED: 'item_not_received',
};

const STATUS = {
  MATCHED: 'matched',
  PARTIALLY_MATCHED: 'partially_matched',
  MISMATCH: 'mismatch',
  INSUFFICIENT_DOCUMENTS: 'insufficient_documents',
};

/**
 * Compute the current three-way match state for a poNumber.
 *
 * Works in any document arrival order — it only reads whatever exists in the DB.
 *
 * @param {string} poNumber
 * @returns {Promise<object>} { poNumber, status, documents, items, mismatches }
 */
export async function computeMatch(poNumber) {
  const [po, grns, invoices, poCount] = await Promise.all([
    PO.findOne({ poNumber }).lean(),
    GRN.find({ poNumber }).lean(),
    Invoice.find({ poNumber }).lean(),
    PO.countDocuments({ poNumber }),
  ]);

  const result = {
    poNumber,
    status: STATUS.INSUFFICIENT_DOCUMENTS,
    documents: {
      po: po ? { _id: po._id, poDate: po.poDate, vendorName: po.vendorName, itemCount: po.items.length } : null,
      grns: grns.map((g) => ({ _id: g._id, grnNumber: g.grnNumber, grnDate: g.grnDate, itemCount: g.items.length })),
      invoices: invoices.map((i) => ({ _id: i._id, invoiceNumber: i.invoiceNumber, invoiceDate: i.invoiceDate, itemCount: i.items.length })),
    },
    items: [],
    mismatches: [],
    checkedAt: new Date(),
  };

  // Document-level checks before we touch items
  if (poCount > 1) {
    result.mismatches.push({ reason: REASONS.DUPLICATE_PO, message: `${poCount} PO documents exist for ${poNumber}` });
  }

  if (!po || grns.length === 0 || invoices.length === 0) {
    const missing = [];
    if (!po) missing.push('po');
    if (grns.length === 0) missing.push('grn');
    if (invoices.length === 0) missing.push('invoice');
    result.status = STATUS.INSUFFICIENT_DOCUMENTS;
    result.missing = missing;
    return result;
  }

  // Document-level date check
  for (const inv of invoices) {
    if (inv.invoiceDate && po.poDate && new Date(inv.invoiceDate) > new Date(po.poDate)) {
      // Per the spec: "Invoice date must not be after PO date"
      // (This is unusual in normal procurement but is the rule the assignment states.)
      result.mismatches.push({
        reason: REASONS.INVOICE_DATE_AFTER_PO_DATE,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        poDate: po.poDate,
      });
    }
  }

  // Build per-item aggregates keyed by itemKey
  const poByKey = new Map();
  for (const it of po.items) {
    const k = itemKey(it);
    if (!k) continue;
    const existing = poByKey.get(k) || { key: k, poQty: 0, description: it.description, itemCode: it.itemCode || it.sku };
    existing.poQty += Number(it.quantity || 0);
    poByKey.set(k, existing);
  }

  const grnByKey = new Map();
  for (const g of grns) {
    for (const it of g.items) {
      const k = itemKey(it);
      if (!k) continue;
      const existing = grnByKey.get(k) || { key: k, grnQty: 0, description: it.description, itemCode: it.itemCode || it.sku };
      existing.grnQty += Number(it.receivedQuantity || 0);
      grnByKey.set(k, existing);
    }
  }

  const invoiceByKey = new Map();
  for (const inv of invoices) {
    for (const it of inv.items) {
      const k = itemKey(it);
      if (!k) continue;
      const existing = invoiceByKey.get(k) || { key: k, invoiceQty: 0, description: it.description, itemCode: it.itemCode || it.sku };
      existing.invoiceQty += Number(it.quantity || 0);
      invoiceByKey.set(k, existing);
    }
  }

  // Union of all keys we have seen — so we can flag items_missing_in_po
  const allKeys = new Set([...poByKey.keys(), ...grnByKey.keys(), ...invoiceByKey.keys()]);

  let itemMismatchCount = 0;
  let itemMatchCount = 0;

  for (const key of allKeys) {
    const poRow = poByKey.get(key);
    const grnRow = grnByKey.get(key);
    const invRow = invoiceByKey.get(key);

    const poQty = poRow ? poRow.poQty : 0;
    const grnQty = grnRow ? grnRow.grnQty : 0;
    const invoiceQty = invRow ? invRow.invoiceQty : 0;

    const itemReasons = [];

    if (!poRow) {
      // Item shows up on GRN/Invoice but not on PO — hard mismatch.
      itemReasons.push(REASONS.ITEM_MISSING_IN_PO);
    } else {
      if (grnQty > poQty) itemReasons.push(REASONS.GRN_QTY_EXCEEDS_PO_QTY);
      if (invoiceQty > poQty) itemReasons.push(REASONS.INVOICE_QTY_EXCEEDS_PO_QTY);
      if (invoiceQty > grnQty) itemReasons.push(REASONS.INVOICE_QTY_EXCEEDS_GRN_QTY);
      // Soft signals — useful diagnostics, do NOT make the whole match fail.
      if (grnQty > 0 && invoiceQty === 0) itemReasons.push(REASONS.ITEM_NOT_INVOICED);
      if (invoiceQty > 0 && grnQty === 0) itemReasons.push(REASONS.ITEM_NOT_RECEIVED);
    }

    const hardFail =
      itemReasons.includes(REASONS.GRN_QTY_EXCEEDS_PO_QTY) ||
      itemReasons.includes(REASONS.INVOICE_QTY_EXCEEDS_PO_QTY) ||
      itemReasons.includes(REASONS.INVOICE_QTY_EXCEEDS_GRN_QTY) ||
      itemReasons.includes(REASONS.ITEM_MISSING_IN_PO);

    const itemStatus = itemReasons.length === 0
      ? STATUS.MATCHED
      : hardFail
        ? STATUS.MISMATCH
        : STATUS.PARTIALLY_MATCHED;

    if (itemStatus === STATUS.MATCHED) itemMatchCount += 1;
    if (itemStatus === STATUS.MISMATCH) itemMismatchCount += 1;

    result.items.push({
      key,
      itemCode: (poRow || grnRow || invRow).itemCode || null,
      description: (poRow || grnRow || invRow).description || null,
      poQty,
      grnQty,
      invoiceQty,
      status: itemStatus,
      reasons: itemReasons,
    });

    for (const reason of itemReasons) {
      // Surface item-level mismatches at the top-level mismatches array too
      if ([REASONS.GRN_QTY_EXCEEDS_PO_QTY, REASONS.INVOICE_QTY_EXCEEDS_PO_QTY, REASONS.INVOICE_QTY_EXCEEDS_GRN_QTY, REASONS.ITEM_MISSING_IN_PO].includes(reason)) {
        result.mismatches.push({
          reason,
          itemKey: key,
          itemCode: (poRow || grnRow || invRow).itemCode || null,
          poQty,
          grnQty,
          invoiceQty,
        });
      }
    }
  }

  // Roll up overall status
  const hasHardMismatch = result.mismatches.some((m) =>
    [
      REASONS.GRN_QTY_EXCEEDS_PO_QTY,
      REASONS.INVOICE_QTY_EXCEEDS_PO_QTY,
      REASONS.INVOICE_QTY_EXCEEDS_GRN_QTY,
      REASONS.INVOICE_DATE_AFTER_PO_DATE,
      REASONS.DUPLICATE_PO,
      REASONS.ITEM_MISSING_IN_PO,
    ].includes(m.reason)
  );

  if (hasHardMismatch) {
    result.status = STATUS.MISMATCH;
  } else if (itemMatchCount === result.items.length && result.items.length > 0) {
    result.status = STATUS.MATCHED;
  } else {
    result.status = STATUS.PARTIALLY_MATCHED;
  }

  return result;
}

export { STATUS, REASONS, itemKey };
