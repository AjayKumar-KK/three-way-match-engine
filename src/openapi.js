// OpenAPI 3.0 spec for the Three-Way Match Engine.
// Served as interactive Swagger UI at GET /docs by server.js.

export const openapiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Three-Way Match Engine',
    version: '1.0.0',
    description:
      'Upload PO, GRN, and Invoice documents. Each is parsed by Gemini, persisted to MongoDB, ' +
      'and continuously evaluated as a three-way match. Match state is derived on read, so the order ' +
      'of uploads does not matter.',
  },
  servers: [{ url: 'http://localhost:3000', description: 'Local dev' }],
  tags: [
    { name: 'Documents', description: 'Upload and fetch parsed documents' },
    { name: 'Match', description: 'Three-way match results by PO number' },
    { name: 'Health', description: 'Service status' },
  ],
  paths: {
    '/': {
      get: {
        tags: ['Health'],
        summary: 'Health check',
        responses: {
          200: {
            description: 'Service is up',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Health' },
              },
            },
          },
        },
      },
    },
    '/documents/upload': {
      post: {
        tags: ['Documents'],
        summary: 'Upload a PO, GRN, or Invoice document',
        description:
          'Accepts a PDF (or PNG/JPG) file, parses it with Gemini into a strict JSON schema, ' +
          'persists it, and recomputes the three-way match for the related poNumber.',
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['documentType', 'file'],
                properties: {
                  documentType: {
                    type: 'string',
                    enum: ['po', 'grn', 'invoice'],
                    description: 'Type of document being uploaded',
                  },
                  file: {
                    type: 'string',
                    format: 'binary',
                    description: 'PDF / PNG / JPG / JPEG / WEBP. Max 20 MB.',
                  },
                },
              },
            },
          },
        },
        responses: {
          201: {
            description: 'Parsed and stored',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UploadResponse' },
              },
            },
          },
          400: { $ref: '#/components/responses/Error' },
          422: { $ref: '#/components/responses/Error' },
        },
      },
    },
    '/documents/{id}': {
      get: {
        tags: ['Documents'],
        summary: 'Get a parsed document by id',
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
            description: 'MongoDB ObjectId returned by /documents/upload',
          },
        ],
        responses: {
          200: {
            description: 'Stored parsed document',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    documentType: { type: 'string', enum: ['po', 'grn', 'invoice'] },
                    document: { type: 'object', additionalProperties: true },
                  },
                },
              },
            },
          },
          404: { $ref: '#/components/responses/Error' },
        },
      },
    },
    '/match/{poNumber}': {
      get: {
        tags: ['Match'],
        summary: 'Get the latest three-way match state for a PO',
        parameters: [
          {
            name: 'poNumber',
            in: 'path',
            required: true,
            schema: { type: 'string' },
            example: 'CI4PO05788',
          },
        ],
        responses: {
          200: {
            description: 'Match state',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/MatchResult' },
              },
            },
          },
        },
      },
    },
  },
  components: {
    responses: {
      Error: {
        description: 'Error',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: { error: { type: 'string' } },
            },
          },
        },
      },
    },
    schemas: {
      Health: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          status: { type: 'string' },
          endpoints: { type: 'object', additionalProperties: { type: 'string' } },
          docs: { type: 'string' },
        },
      },
      UploadResponse: {
        type: 'object',
        properties: {
          documentType: { type: 'string', enum: ['po', 'grn', 'invoice'] },
          documentId: { type: 'string' },
          poNumber: { type: 'string' },
          parsed: { type: 'object', additionalProperties: true },
          matchResult: { $ref: '#/components/schemas/MatchResult' },
        },
      },
      MatchResult: {
        type: 'object',
        properties: {
          poNumber: { type: 'string' },
          status: {
            type: 'string',
            enum: ['matched', 'partially_matched', 'mismatch', 'insufficient_documents'],
          },
          documents: {
            type: 'object',
            properties: {
              po: { type: 'object', nullable: true, additionalProperties: true },
              grns: { type: 'array', items: { type: 'object', additionalProperties: true } },
              invoices: { type: 'array', items: { type: 'object', additionalProperties: true } },
            },
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                itemCode: { type: 'string', nullable: true },
                description: { type: 'string', nullable: true },
                poQty: { type: 'number' },
                grnQty: { type: 'number' },
                invoiceQty: { type: 'number' },
                status: {
                  type: 'string',
                  enum: ['matched', 'partially_matched', 'mismatch'],
                },
                reasons: { type: 'array', items: { type: 'string' } },
              },
            },
          },
          mismatches: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                reason: {
                  type: 'string',
                  enum: [
                    'grn_qty_exceeds_po_qty',
                    'invoice_qty_exceeds_po_qty',
                    'invoice_qty_exceeds_grn_qty',
                    'invoice_date_after_po_date',
                    'duplicate_po',
                    'item_missing_in_po',
                  ],
                },
              },
              additionalProperties: true,
            },
          },
          missing: {
            type: 'array',
            items: { type: 'string', enum: ['po', 'grn', 'invoice'] },
            nullable: true,
          },
          checkedAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
};

export default openapiSpec;
