import { computeMatch } from '../services/matchService.js';

export async function getMatch(req, res, next) {
  try {
    const { poNumber } = req.params;
    if (!poNumber) {
      const err = new Error('poNumber is required');
      err.status = 400;
      throw err;
    }
    const result = await computeMatch(poNumber.trim());
    res.json(result);
  } catch (err) {
    next(err);
  }
}
