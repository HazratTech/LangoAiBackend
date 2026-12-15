/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import User from '../models/User.js';
import TokenLog from '../models/TokenLog.js';
import mongoose from 'mongoose';

export async function checkBalance(userId: string): Promise<number> {
    const user = await User.findOne({ googleId: userId });
    return user ? user.tokens : 0;
}

export async function deductTokens(userId: string, amount: number, action: string): Promise<boolean> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const user = await User.findOne({ googleId: userId }).session(session);
        if (!user) throw new Error('User not found');

        if (user.tokens < amount) {
            await session.abortTransaction();
            session.endSession();
            return false;
        }

        // Deduct tokens & Track Usage
        user.tokens -= amount;
        user.periodTokensUsed = (user.periodTokensUsed || 0) + amount;
        await user.save({ session });

        // Log transaction
        await TokenLog.create([{
            userId: user._id, // Use actual Mongo ID
            action,
            amount: -amount, // Negative for spending
            timestamp: new Date()
        }], { session });

        await session.commitTransaction();
        session.endSession();
        return true;

    } catch (error) {
        console.error('Error deducting tokens:', error);
        await session.abortTransaction();
        session.endSession();
        throw error;
    }
}

export async function addTokens(userId: string, amount: number, action: string): Promise<void> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const user = await User.findOne({ googleId: userId }).session(session);
        if (!user) throw new Error('User not found');

        user.tokens += amount;
        await user.save({ session });

        await TokenLog.create([{
            userId: user._id, // Use actual Mongo ID
            action,
            amount: amount, // Positive for earning
            timestamp: new Date()
        }], { session });

        await session.commitTransaction();
        session.endSession();
    } catch (error) {
        console.error('Error adding tokens:', error);
        await session.abortTransaction();
        session.endSession();
        throw error;
    }
}
