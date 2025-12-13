import { type Request, type Response, type NextFunction } from 'express';

const ALLOWED_ORIGINS = [
    'http://localhost:3000', // Local Client
    'https://langos.top',    // Production Domain
    'https://www.langos.top'
];

export const enforceOrigin = (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const referer = req.headers.referer;

    // 1. Allow server-to-server (no origin) if strictly internal (optional)
    // But for a web-API, we usually expect an origin from browsers.
    // If you want to block Curl/Postman, block !origin.
    // We'll allow !origin ONLY for localhost testing/development convenience,
    // but in production, we might want to be stricter.

    // For now, if origin is present, it MUST be in the list.
    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
        return res.status(403).json({ error: 'Origin not allowed' });
    }

    // Optional: Check Referer for an extra layer (spoofable but helps)
    if (referer) {
        const refererDomain = new URL(referer).origin;
        if (!ALLOWED_ORIGINS.includes(refererDomain)) {
            return res.status(403).json({ error: 'Referer not allowed' });
        }
    }

    next();
};
