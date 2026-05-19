# Three-Way Match Engine

An AI-powered backend system for procurement document reconciliation using intelligent document parsing and item-level three-way matching.

The system processes:

- Purchase Orders (PO)
- Goods Receipt Notes (GRN)
- Invoices

Uploaded documents are parsed into structured JSON using the Gemini API, stored in MongoDB, and validated using procurement matching rules.

---

# Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js + Express |
| Database | MongoDB |
| ODM | Mongoose |
| AI Parsing | Google Gemini API |
| File Uploads | Multer |
| API Documentation | Swagger/OpenAPI |

---

# Approach

The system follows a document ingestion and reconciliation workflow.

Each uploaded procurement document is independently parsed using Gemini into structured JSON and stored in MongoDB. Documents are linked using `poNumber`, which allows the system to support out-of-order uploads.

The matching engine dynamically retrieves related documents and performs item-level validation across PO, GRN, and Invoice records.

---

# Data Model

Each document is stored in MongoDB as structured procurement data.

## Purchase Order (PO)

```json
{
  "documentType": "po",
  "poNumber": "PO12345",
  "poDate": "2026-05-19",
  "vendorName": "ABC Pvt Ltd",
  "items": [
    {
      "itemCode": "LP1001",
      "description": "Laptop",
      "quantity": 10
    }
  ]
}
```

## Goods Receipt Note (GRN)

```json
{
  "documentType": "grn",
  "grnNumber": "GRN9087",
  "poNumber": "PO12345",
  "grnDate": "2026-05-20",
  "items": [
    {
      "itemCode": "LP1001",
      "description": "Laptop",
      "receivedQuantity": 10
    }
  ]
}
```

## Invoice

```json
{
  "documentType": "invoice",
  "invoiceNumber": "INV4567",
  "poNumber": "PO12345",
  "invoiceDate": "2026-05-21",
  "items": [
    {
      "itemCode": "LP1001",
      "description": "Laptop",
      "quantity": 10
    }
  ]
}
```

---

# Parsing Flow

```text
Upload File
    ↓
Express Route
    ↓
Multer File Processing
    ↓
Gemini AI Extraction
    ↓
Structured JSON Generation
    ↓
MongoDB Storage
```

The Gemini API extracts:

- PO numbers
- Vendor details
- Dates
- Item codes/SKUs
- Descriptions
- Quantities

---

# Matching Logic

The project performs item-level three-way matching between:

```text
PO ↔ GRN ↔ Invoice
```

Items are matched using:

```text
itemCode / SKU
```

as the primary matching key because item codes remain consistent across procurement documents and reduce ambiguity during reconciliation.

## Validation Rules Implemented

1. GRN quantity must not exceed PO quantity

```text
GRN Qty ≤ PO Qty
```

2. Invoice quantity must not exceed total GRN quantity

```text
Invoice Qty ≤ Total GRN Qty
```

3. Invoice quantity must not exceed PO quantity

```text
Invoice Qty ≤ PO Qty
```

4. Invoice date validation against PO date

5. Item-level quantity validation

---

# Handling Out-of-Order Uploads

The order of document arrival does not matter.

Supported scenarios include:

- Invoice uploaded before PO
- GRN uploaded before Invoice
- PO uploaded last

Each document is stored independently in MongoDB and linked later using:

```text
poNumber
```

Whenever related documents become available, the matching engine recalculates the latest match state dynamically.

---

# Assumptions

- Uploaded documents contain a valid `poNumber`
- Procurement items can be linked using `itemCode/SKU`
- Uploaded files are readable PDFs/images
- Gemini extraction produces sufficiently structured output

---

# Tradeoffs

## Why Gemini API?

Gemini provides flexible document understanding without requiring a custom OCR training pipeline.

## Why MongoDB?

MongoDB supports flexible storage for semi-structured AI-parsed procurement data.

## Tradeoff Considerations

AI parsing accuracy depends on:

- document quality
- scan readability
- formatting consistency

---

# Improvements With More Time

Potential future improvements include:

- OCR fallback pipeline
- confidence scoring
- async job queues
- frontend dashboard
- Docker support
- authentication & RBAC
- audit logging
- cloud deployment
- retry mechanisms for AI extraction
- vector-based semantic matching

---

# API Usage Examples

## Swagger/OpenAPI

Swagger UI:

```text
http://localhost:3000/docs
```

OpenAPI JSON:

```text
http://localhost:3000/openapi.json
```

## Upload Document

```http
POST /documents/upload
```

### Form Data

| Key | Type |
|---|---|
| file | File |
| documentType | String (`po`, `grn`, `invoice`) |

## Get Parsed Document

```http
GET /documents/:id
```

## Get Three-Way Match Result

```http
GET /match/:poNumber
```

Returns:
- linked documents
- match state
- mismatch reasons

---

# Example Parsed JSON Output

```json
{
  "documentType": "grn",
  "grnNumber": "GRN9087",
  "poNumber": "PO12345",
  "grnDate": "2026-05-20",
  "items": [
    {
      "itemCode": "LP1001",
      "description": "Laptop",
      "receivedQuantity": 10
    }
  ]
}
```

---

# Example Outputs

## Parsed JSON Output

The following example shows a successfully parsed invoice document extracted using the Gemini API.

![Parsed JSON Output](assets/parsed-json-output.png)

---

## Three-Way Match Summary

The following example shows the overall procurement reconciliation result between PO, GRN, and Invoice documents.

![Match Summary](assets/three-way-match-result.png)

---

## Item-Level Match Result

The following example shows a successfully matched item during item-level validation.

![Match Result](assets/match-result.png)

---

## Item-Level Mismatch Result

The following example demonstrates mismatch detection when an item is missing in the PO document.

![Mismatch Result](assets/mismatch-result.png)
