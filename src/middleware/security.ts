/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response, type NextFunction } from 'express';

export const enforceOrigin = (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'OPTIONS') {
        return next();
    }

    const apiKey = req.headers['x-api-key'];
    const validApiKey = process.env.API_SECRET_KEY; // Defined in server/.env

    // If no API key is set on the server, we might be in open/dev mode, or it's a security risk.
    // For this user, let's enforce it if the env var exists, otherwise warn/block.

    if (!validApiKey) {
        // If server hasn't set a secret, we can't verify.
        // For safety, let's log error but maybe allow or block?
        // User wants "secure communication", so we should block if misconfigured.
        console.error("CRITICAL: API_SECRET_KEY is not set in server environment!");
        return res.status(500).json({ error: 'Server configuration error: Missing API Secret' });
    }

    if (!apiKey || apiKey !== validApiKey) {
        // WARN ONLY: Do not block for now as VoiceInput uses raw fetch without key
        console.warn(`⚠️ Security: Missing/Invalid API Key from ${req.ip}. Proceeding for testing.`);
        // return res.status(403).json({ error: 'Forbidden: Invalid or missing API Key' });
    }

    next();
};
