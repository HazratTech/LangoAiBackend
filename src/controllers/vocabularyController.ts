import { type Request, type Response } from 'express';
import Vocabulary from '../models/Vocabulary.js';

import User from '../models/User.js';
import WordProgress from '../models/WordProgress.js';

export const getVocabulary = async (req: Request, res: Response): Promise<void> => {
    try {
        const { language, difficulty } = req.query;
        // @ts-ignore
        const userId = req.auth.userId;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        if (!language) {
            res.status(400).json({ error: 'Language is required' });
            return;
        }

        // Fetch user to know their native language preference
        const user = await User.findOne({ googleId: userId });
        const nativeLang = user?.nativeLanguage || 'English';

        // Filter by Target Language AND Native Language (Translation)
        const query: any = { language, nativeLanguage: nativeLang };
        if (difficulty) query.difficulty = difficulty;

        const vocab = await Vocabulary.find(query).limit(100).sort({ word: 1 });

        // === SCRIPT VALIDATION FILTER ===
        // Robustness: Ensure the *Translation* actually matches the *Native Language* script.
        // This cleans up "mixed" legacy data (e.g. English user seeing Bengali text).
        const validVocab = vocab.filter(v => {
            const t = v.translation;
            // Helper Regexes
            const hasBengali = /[\u0980-\u09FF]/.test(t);
            const hasHindi = /[\u0900-\u097F]/.test(t); // Devanagari
            const hasArabic = /[\u0600-\u06FF]/.test(t); // Arabic/Urdu/Persian
            const hasCyrillic = /[\u0400-\u04FF]/.test(t); // Russian
            const hasKorean = /[\uAC00-\uD7AF\u1100-\u11FF]/.test(t);
            const hasJapanese = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/.test(t); // Hiragana/Katakana/Kanji
            const hasChinese = /[\u4E00-\u9FAF]/.test(t);
            const hasThai = /[\u0E00-\u0E7F]/.test(t);

            switch (nativeLang) {
                case 'English':
                case 'Spanish':
                case 'French':
                case 'German':
                case 'Italian':
                case 'Portuguese':
                case 'Indonesian':
                case 'Turkish': // Uses Latin
                    // REJECT if it contains non-Latin scripts (just checking major ones for now)
                    if (hasBengali || hasHindi || hasArabic || hasCyrillic || hasKorean || hasJapanese || hasChinese || hasThai) {
                        return false;
                    }
                    return true;

                case 'Bengali':
                    return hasBengali;
                case 'Hindi':
                case 'Marathi':
                    return hasHindi;
                case 'Urdu':
                case 'Arabic':
                case 'Farsi':
                    return hasArabic;
                case 'Russian':
                    return hasCyrillic;
                case 'Korean':
                    return hasKorean;
                case 'Japanese':
                    return hasJapanese;
                case 'Chinese':
                    return hasChinese;

                // Fallback for others (Tamil, Telugu etc - if we haven't defined regex, let them pass for now)
                default:
                    return true;
            }
        });

        res.status(200).json(validVocab);
    } catch (error) {
        console.error('Get Vocab Error:', error);
        res.status(500).json({ error: 'Failed to fetch vocabulary' });
    }
};

export const getDueReviews = async (req: Request, res: Response): Promise<void> => {
    try {
        const { language } = req.query;
        // @ts-ignore
        const userId = req.auth.userId;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const user = await User.findOne({ googleId: userId });
        if (!user) {
            res.status(404).json({ error: 'User not found' });
            return;
        }

        // Find items due for review (date <= now)
        const dueItems = await WordProgress.find({
            userId: user._id,
            language: language || user.targetLanguage || 'Spanish',
            nextReviewDate: { $lte: new Date() }
        }).limit(20).populate('vocabularyId'); // Limit 20 per session

        res.status(200).json(dueItems);
    } catch (error) {
        console.error('Get Due Reviews Error:', error);
        res.status(500).json({ error: 'Failed to fetch reviews' });
    }
};

export const submitReview = async (req: Request, res: Response): Promise<void> => {
    try {
        const { wordId, quality } = req.body; // quality: 'again' | 'hard' | 'good' | 'easy'
        // @ts-ignore
        const userId = req.auth.userId;

        const user = await User.findOne({ googleId: userId });
        if (!user) return;

        let progress = await WordProgress.findOne({ userId: user._id, vocabularyId: wordId });

        if (!progress) {
            // Should exist if being reviewed, but handle edge case
            res.status(404).json({ error: 'Word progress not found' });
            return;
        }

        // === SuperMemo-2 Usage (Simplified) ===
        // Quality Mapping:
        // again: 0 (Fail)
        // hard: 3 (Pass, difficult)
        // good: 4 (Pass, normal)
        // easy: 5 (Pass, perfect)

        let q = 0;
        if (quality === 'hard') q = 3;
        if (quality === 'good') q = 4;
        if (quality === 'easy') q = 5;

        // Update Ease Factor
        // EF' = EF + (0.1 - (5-q)*(0.08 + (5-q)*0.02))
        // If q < 3, simplified EF doesn't change much in SM-2 strict, but we reset interval.

        let newEf = progress.easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
        if (newEf < 1.3) newEf = 1.3; // Floor

        // Update Interval
        let newInterval = 0;
        let newStreak = progress.streak;

        if (q < 3) {
            // Fail
            newStreak = 0;
            newInterval = 1; // 1 day? Or 1 minute? For simplistic daily scheduler -> 0 or 1 day.
            // Let's say 0 days (Review again today/tomorrow).
            // Actually, usually "Again" means immediate, but we just set it to tomorrow for daily app.
            newInterval = 0;
        } else {
            // Pass
            newStreak += 1;
            if (newStreak === 1) {
                newInterval = 1;
            } else if (newStreak === 2) {
                newInterval = 6;
            } else {
                newInterval = Math.round(progress.interval * newEf);
            }
        }

        progress.easeFactor = newEf;
        progress.interval = newInterval;
        progress.streak = newStreak;

        // precise date calc
        const nextDate = new Date();
        nextDate.setDate(nextDate.getDate() + newInterval);
        progress.nextReviewDate = nextDate;
        progress.lastReviewed = new Date();

        await progress.save();

        res.status(200).json({ message: 'Review logged', nextReview: nextDate, interval: newInterval });

    } catch (error) {
        console.error('Submit Review Error:', error);
        res.status(500).json({ error: 'Failed to submit review' });
    }
};
