import { GoogleGenerativeAI } from '@google/generative-ai';
import fs from 'node:fs/promises';
import path from 'node:path';

const SCHEMAS = {
  po: {
    description: 'Purchase Order',
    schema: {
      type: 'object',
      required: ['poNumber', 'poDate', 'items'],
      properties: {
        poNumber: { type: 'string', description: 'Purchase order number' },
        poDate: { type: 'string', description: 'PO date in YYYY-MM-DD format' },
        vendorName: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['quantity'],
            properties: {
              itemCode: { type: 'string', description: 'SKU or item code (string, no whitespace)' },
              sku: { type: 'string' },
              description: { type: 'string' },
              quantity: { type: 'number' },
              unitPrice: { type: 'number' },
              hsnCode: { type: 'string' },
            },
          },
        },
      },
    },
  },
  grn: {
    description: 'Goods Receipt Note',
    schema: {
      type: 'object',
      required: ['grnNumber', 'poNumber', 'grnDate', 'items'],
      properties: {
        grnNumber: { type: 'string' },
        poNumber: { type: 'string' },
        grnDate: { type: 'string', description: 'GRN date in YYYY-MM-DD format' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['receivedQuantity'],
            properties: {
              itemCode: { type: 'string' },
              sku: { type: 'string' },
              description: { type: 'string' },
              receivedQuantity: { type: 'number', description: 'Use the Received Qty / Recv Qty column' },
            },
          },
        },
      },
    },
  },
  invoice: {
    description: 'Tax Invoice',
    schema: {
      type: 'object',
      required: ['invoiceNumber', 'poNumber', 'invoiceDate', 'items'],
      properties: {
        invoiceNumber: { type: 'string' },
        poNumber: { type: 'string', description: 'Find under Customer Order No / PO No' },
        invoiceDate: { type: 'string', description: 'Invoice date in YYYY-MM-DD format' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['quantity'],
            properties: {
              itemCode: { type: 'string' },
              sku: { type: 'string' },
              description: { type: 'string' },
              quantity: { type: 'number' },
            },
          },
        },
      },
    },
  },
};

const MIME_TYPES = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function buildPrompt(documentType) {
  return [
    `You are a careful document-extraction engine. The attached file is a ${SCHEMAS[documentType].description}.`,
    `Extract the structured data into JSON that conforms to the response schema.`,
    `Important rules:`,
    `- Dates must be in ISO YYYY-MM-DD format. Many Indian invoices use DD/MM/YYYY or DD-MM-YYYY — convert correctly.`,
    `- Item codes / SKUs sometimes have stray whitespace or merged tokens (e.g. "FG-P-F-0503"). Keep them as a single string with no internal spaces.`,
    `- Quantities must be numeric. Strip units like "PKT", "KG", "Pieces".`,
    `- For Invoices and GRNs the poNumber appears as "Customer Order No", "PO No", or similar — extract just the code.`,
    `- If a field is missing in the document, omit it rather than inventing it.`,
    `- Return ONLY the JSON object, no markdown, no commentary.`,
  ].join('\n');
}

/**
 * Parse a document file using Gemini and return a structured JSON object.
 * @param {string} filePath - absolute path to the uploaded file
 * @param {'po'|'grn'|'invoice'} documentType
 * @returns {Promise<object>} parsed structured data
 */
export async function parseDocument(filePath, documentType) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set. See PREREQUISITES.md.');
  }
  if (!SCHEMAS[documentType]) {
    throw new Error(`Unsupported documentType: ${documentType}`);
  }

  const fileBuffer = await fs.readFile(filePath);
  const mimeType = getMimeType(filePath);

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: SCHEMAS[documentType].schema,
      temperature: 0,
    },
  });

  const result = await model.generateContent([
    { text: buildPrompt(documentType) },
    {
      inlineData: {
        data: fileBuffer.toString('base64'),
        mimeType,
      },
    },
  ]);

  const text = result.response.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`Gemini returned non-JSON output: ${text.slice(0, 300)}`);
  }

  return normalize(parsed, documentType);
}

/**
 * Light post-processing: ensure dates are valid Date objects, strings are trimmed,
 * and item codes are normalized (whitespace removed).
 */
function normalize(data, documentType) {
  const out = { ...data };

  if (out.poNumber) out.poNumber = String(out.poNumber).trim();
  if (out.grnNumber) out.grnNumber = String(out.grnNumber).trim();
  if (out.invoiceNumber) out.invoiceNumber = String(out.invoiceNumber).trim();
  if (out.vendorName) out.vendorName = String(out.vendorName).trim();

  const dateFields = ['poDate', 'grnDate', 'invoiceDate'];
  for (const f of dateFields) {
    if (out[f]) {
      const d = new Date(out[f]);
      if (isNaN(d.getTime())) {
        throw new Error(`Invalid ${f} returned by Gemini: ${out[f]}`);
      }
      out[f] = d;
    }
  }

  if (Array.isArray(out.items)) {
    out.items = out.items.map((item) => {
      const cleaned = { ...item };
      if (cleaned.itemCode) cleaned.itemCode = String(cleaned.itemCode).replace(/\s+/g, '').trim();
      if (cleaned.sku) cleaned.sku = String(cleaned.sku).replace(/\s+/g, '').trim();
      if (cleaned.description) cleaned.description = String(cleaned.description).trim();
      return cleaned;
    });
  }

  return out;
}
