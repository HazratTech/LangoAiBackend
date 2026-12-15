/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response } from 'express';
import Vocabulary from '../models/Vocabulary.js';

import User from '../models/User.js';
import WordProgress from '../models/WordProgress.js';
import { getLanguageConfig, LANGUAGES } from '../config/languages.js';

export const getVocabulary = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Get Vocabulary List'
       #swagger.description = 'Fetch vocabulary items filtered by language and difficulty.'
       #swagger.parameters['language'] = { in: 'query', description: 'Target Language', required: true }
       #swagger.parameters['difficulty'] = { in: 'query', description: 'Difficulty Level', type: 'string' }
       #swagger.responses[200] = {
           description: "List of vocabulary items",
           schema: [{ word: "Gato", translation: "Cat", difficulty: "beginner" }]
       }
    */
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

        // Filter by Target Language AND Native Language (Translation, with fallback for untagged items)
        const query: any = {
            language,
            $or: [
                { nativeLanguage: nativeLang },
                { nativeLanguage: { $exists: false } }
            ]
        };
        if (difficulty) query.difficulty = difficulty;

        const vocab = await Vocabulary.find(query).limit(100).sort({ word: 1 });

        // === SCRIPT VALIDATION FILTER ===
        // Robustness: Ensure the *Translation* actually matches the *Native Language* script.
        // This cleans up "mixed" legacy data (e.g. English user seeing Bengali text).
        // === SCRIPT VALIDATION FILTER ===
        // Robustness: Ensure the *Translation* actually matches the *Native Language* script.
        const validVocab = vocab.filter(v => {
            const t = v.translation;
            if (!t) return false;

            const nativeConfig = getLanguageConfig(nativeLang);

            // 1. If Native Language has a specific script (e.g. Arabic, Bengali), enforce it.
            if (nativeConfig.isNonLatin && nativeConfig.scriptRegex) {
                const regex = new RegExp(nativeConfig.scriptRegex);
                return regex.test(t);
            }

            // 2. If Native Language is Latin (English/Spanish etc), ensure it does NOT contain other major scripts.
            // This prevents "mixed" data where an English user sees Bengali text as the translation.
            if (!nativeConfig.isNonLatin) {
                const foreignScripts = LANGUAGES
                    .filter(l => l.scriptRegex && l.isNonLatin)
                    .map(l => l.scriptRegex)
                    .join('|');

                if (foreignScripts && new RegExp(foreignScripts).test(t)) {
                    return false;
                }
            }

            return true;
        });

        res.status(200).json(validVocab);
    } catch (error) {
        console.error('Get Vocab Error:', error);
        res.status(500).json({ error: 'Failed to fetch vocabulary' });
    }
};

export const getDueReviews = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Get Due Reviews (SRS)'
       #swagger.description = 'Get vocabulary items due for Spaced Repetition review.'
       #swagger.responses[200] = {
           description: "List of due items",
           schema: [{ word: "Hola", nextReviewDate: "2023-10-10" }]
       }
    */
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
        let dueItems = await WordProgress.find({
            userId: user._id,
            language: language || user.targetLanguage || 'Spanish',
            nextReviewDate: { $lte: new Date() }
        }).limit(20).populate('vocabularyId');

        // Auto-seed if user has fewer than 5 due items to guarantee interactive flashcards
        if (dueItems.length < 5) {
            const targetLang = (language as string) || user.targetLanguage || 'Spanish';
            const nativeLang = user.nativeLanguage || 'English';

            // Find existing vocabulary IDs for this user
            const existingProgress = await WordProgress.find({
                userId: user._id,
                language: targetLang
            }).select('vocabularyId');
            const existingIds = existingProgress.map(p => p.vocabularyId);

            // Fetch available global vocab not yet tracked
            const newVocab = await Vocabulary.find({
                language: targetLang,
                $or: [
                    { nativeLanguage: nativeLang },
                    { nativeLanguage: { $exists: false } }
                ],
                _id: { $nin: existingIds }
            }).limit(10);

            if (newVocab.length > 0) {
                const newProgressDocs = newVocab.map(v => ({
                    userId: user._id,
                    vocabularyId: v._id,
                    word: v.word,
                    language: targetLang,
                    nextReviewDate: new Date(),
                    interval: 0,
                    easeFactor: 2.5,
                    streak: 0
                }));
                await WordProgress.insertMany(newProgressDocs);

                // Re-fetch due items with populated vocabulary
                dueItems = await WordProgress.find({
                    userId: user._id,
                    language: targetLang,
                    nextReviewDate: { $lte: new Date() }
                }).limit(20).populate('vocabularyId');
            }
        }

        res.status(200).json(dueItems);
    } catch (error) {
        console.error('Get Due Reviews Error:', error);
        res.status(500).json({ error: 'Failed to fetch reviews' });
    }
};

export const submitReview = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Submit SRS Review'
       #swagger.description = 'Submit a review result (again/hard/good/easy) to update the SRS schedule.'
       #swagger.requestBody = {
           required: true,
           content: {
               "application/json": {
                   schema: { $ref: "#/components/schemas/SubmitReviewRequest" }
               }
           }
       }
       #swagger.responses[200] = { description: "Review logged successfully" }
    */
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
