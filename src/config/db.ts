/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import dns from 'dns';

// Force IPv4 first DNS lookup to prevent Node 26+ SRV lookup timeouts on macOS/ISPs
try {
    dns.setDefaultResultOrder('ipv4first');
} catch (e) {
    // Ignore if not supported in older Node
}

dotenv.config();

const connectDB = async (): Promise<void> => {
    try {
        // Log current environment for debugging
        console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);

        let dbName = process.env.DB_NAME;

        // Auto-select DB name based on environment if not explicitly set
        if (!dbName) {
            if (process.env.NODE_ENV === 'production') {
                dbName = 'langos_prod';
            } else if (process.env.NODE_ENV === 'test') {
                dbName = 'langos_test';
            } else {
                dbName = 'langos_dev';
            }
        }

        const mongoUri = process.env.MONGO_URI || '';
        if (!mongoUri) {
            throw new Error("MONGO_URI is missing in server/.env file!");
        }

        const conn = await mongoose.connect(mongoUri, {
            dbName: dbName,
            serverSelectionTimeoutMS: 5000,
            family: 4 // Use IPv4 for Atlas connection
        });

        console.log(`MongoDB Connected: ${conn.connection.host}`);
        console.log(`Target Database: ${conn.connection.name}`); // Log actual DB name
    } catch (error) {
        console.error(`Error: ${(error as Error).message}`);
        process.exit(1);
    }
};

export default connectDB;
