/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response, type NextFunction } from 'express';
import { ClerkExpressWithAuth } from '@clerk/clerk-sdk-node';

// Loose middleware that attaches auth but doesn't throw automatically
// We manually check for userId
export const requireAuth: any = [
    ClerkExpressWithAuth(),
    (req: Request, res: Response, next: NextFunction) => {
        // @ts-ignore
        const auth = req.auth;

        if (!auth?.userId) {
            console.error("Strict Auth Check Failed: User not signed in.");
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }
        next();
    }
];
