import { type Request, type Response } from 'express';
import Vocabulary from '../models/Vocabulary.js';

import User from '../models/User.js';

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
