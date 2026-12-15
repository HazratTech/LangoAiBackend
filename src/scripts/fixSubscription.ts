/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import User from '../models/User.js';

// Load env from one level up or root
dotenv.config({ path: path.join(process.cwd(), '.env') });

const fixSubscription = async () => {
    try {
        console.log("Connecting to DB...");
        await mongoose.connect(process.env.MONGO_URI || '', {
            dbName: process.env.DB_NAME || 'langos_dev'
        });

        // Find the most recent user or a specific one
        // We triggers this on the first user found or specific if known. 
        // For local dev, usually there's only 1 or we modify the last logged in.

        const user = await User.findOne({}).sort({ updatedAt: -1 });

        if (!user) {
            console.log("No user found.");
            return;
        }

        console.log(`Found user: ${user.email} (${user.displayName})`);

        // Update to Active Subscription
        const now = new Date();
        const expiry = new Date();
        expiry.setDate(expiry.getDate() + 30);

        user.tier = 'Tier1'; // Archmage
        user.subscriptionDate = now;
        user.subscriptionEndDate = expiry;
        user.autoRenew = true;

        await user.save();

        console.log("✅ User updated to Active Archmage Plan!");
        console.log("Auto-Renew: true");
        console.log("Expiry:", expiry);

    } catch (error) {
        console.error("Error:", error);
    } finally {
        await mongoose.disconnect();
    }
};

fixSubscription();
