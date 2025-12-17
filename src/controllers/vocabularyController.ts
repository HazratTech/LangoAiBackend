import { type Request, type Response } from 'express';
import Vocabulary from '../models/Vocabulary.js';

export const getVocabulary = async (req: Request, res: Response): Promise<void> => {
    try {
        const { language, difficulty } = req.query;

        if (!language) {
            res.status(400).json({ error: 'Language is required' });
            return;
        }

        const query: any = { language };
        if (difficulty) query.difficulty = difficulty;

        // Fetch random 50 words for practice? or all? 
        // User said "tab where use can practice these vocabularies"
        // Let's return all for now, maybe paginated later.

        const vocab = await Vocabulary.find(query).limit(100).sort({ word: 1 });

        res.status(200).json(vocab);
    } catch (error) {
        console.error('Get Vocab Error:', error);
        res.status(500).json({ error: 'Failed to fetch vocabulary' });
    }
};
