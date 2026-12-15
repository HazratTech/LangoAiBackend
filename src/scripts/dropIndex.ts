/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.join(process.cwd(), '.env') });

const migrate = async () => {
    try {
        const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
        if (!uri) {
            throw new Error('MONGO_URI is not defined');
        }
        await mongoose.connect(uri, { dbName: process.env.DB_NAME || 'langos_dev' });
        console.log('Connected to MongoDB');

        const collection = mongoose.connection.collection('conversations');
        const indexes = await collection.indexes();
        console.log('Current Indexes:', indexes);

        const oldIndexName = 'userId_1_language_1';
        const oldIndexExists = indexes.some(idx => idx.name === oldIndexName);

        if (oldIndexExists) {
            console.log(`Dropping old index: ${oldIndexName}...`);
            await collection.dropIndex(oldIndexName);
            console.log('Dropped old index successfully.');
        } else {
            console.log('Old index not found. It might have strictly matched the name or already been dropped.');
            // Attempt to find it by key pattern if name differs
            const foundByIndex = indexes.find(idx => idx.key.userId === 1 && idx.key.language === 1 && !idx.key.nativeLanguage);
            if (foundByIndex && foundByIndex.name) {
                console.log(`Found index by key: ${foundByIndex.name}. Dropping...`);
                await collection.dropIndex(foundByIndex.name);
                console.log('Dropped successfully.');
            }
        }


        console.log('Migration complete.');
        process.exit(0);
    } catch (error) {
        console.error('Migration failed:', error);
        process.exit(1);
    }
};

migrate();
