import crypto from 'crypto';
import User, { type IUser } from '../models/User.js';

export const getOrSyncUser = async (clerkId: string): Promise<IUser> => {
    let user = await User.findOne({ googleId: clerkId });

    if (!user) {
        // Lazy sync/create
        console.log(`Creating new user for Clerk ID: ${clerkId}`);
        user = await User.create({
            googleId: clerkId,
            email: `${clerkId}@clerk.placeholder.com`, // We don't have email in auth() object easily
            displayName: 'New Learner',
            credits: 5,
            lessonsCompleted: 0,
            currentStreak: 1,
            lastLogin: new Date(),
            referralCode: crypto.randomBytes(4).toString('hex').toUpperCase()
        });
    }
    return user;
};
